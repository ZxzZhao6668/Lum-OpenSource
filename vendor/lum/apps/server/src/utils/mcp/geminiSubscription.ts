import { spawn } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { scheduler } from "node:timers/promises";
import { mkdtemp, rmdir, stat } from "@lum/file";
import { z } from "zod";
import { getRuntimePlatform } from "@/lib/platform";
import { childProxyEnvironment } from "@/utils/network";

type JsonObject = Record<string, unknown>;
const record = (value: unknown): JsonObject => value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
const records = (value: unknown): JsonObject[] => Array.isArray(value) ? value.map(record) : [];
const promptInput = z.object({ prompt: z.string().trim().min(1).max(100_000) });
const needsLogin = "请用个人 Google 账户登录 Antigravity，并确认该账户订阅了 Google AI Plus、Pro 或 Ultra。";
const needsPlan = "Google 返回的方案不在 Lum 支持的个人 Google AI Plus、Pro 或 Ultra 订阅范围内。请核对 Antigravity 的登录账户和方案。";
const planUnavailable = "Google 暂未返回完整的订阅方案信息。请稍后点击「重新检测」；若持续出现，请检查 Lum 的网络设置。";
const needsModel = "Antigravity 尚未列出此订阅可调用的 Gemini 模型。";
const unavailable = "未检测到 Google Antigravity CLI。请从 Google 官方下载，安装后重新检测。";
const unsupported = "请更新 Google Antigravity CLI，然后重新检测。需要支持会话级设置和订阅方案信息的 ACP 客户端。";
const connectionFailure = "Antigravity 无法连接 Google 服务。请在 Lum「设置 → 网络设置」核对代理，确认网络可访问 Google，再重试。";
const proxyFailure = "无法应用 Lum 的网络设置。请检查系统代理或自定义代理配置，再重试。";
const sessionSettings = {
  toolPermission: "strict", agentMode: "", useG1Credits: false, enableTerminalSandbox: true, allowNonWorkspaceAccess: false,
  modelProvider: "", disableSlashCommands: true,
  permissions: { deny: ["read_file(*)", "write_file(*)", "command(*)", "unsandboxed(*)", "read_url(*)", "execute_url(*)", "download_url(*)", "mcp(*)"] },
};

export function defaultGeminiExecutable() {
  return process.platform === "win32"
    ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "agy", "bin", "agy.exe")
    : join(homedir(), ".local", "bin", "agy");
}

export function canInstallGemini() {
  return process.platform === "win32" && process.arch === "x64" && !getRuntimePlatform().mobile;
}

// 此标记仅代表已识别的官方客户端可以尝试调用原生生图；账号授权及实际出图须看本次调用结果。
export function canAttemptGeminiImage(info: JsonObject) {
  const agent = record(info.agentInfo);
  const version = typeof agent.version === "string" && /^(\d+)\.(\d+)\.(\d+)$/.exec(agent.version);
  if (agent.name !== "Antigravity ACP Server" || !version) return false;
  const [major, minor, patch] = version.slice(1).map(Number) as [number, number, number];
  return major > 1 || major === 1 && (minor > 5 || minor === 5 && patch >= 22);
}

export async function findGeminiExecutable() {
  const defaultPath = defaultGeminiExecutable();
  return Bun.which("agy") || await stat(defaultPath).then(file => file.isFile() ? defaultPath : null, error => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  });
}

function openClient(executable: string, cwd: string, signal: AbortSignal, image: boolean, proxy: Record<string, string>) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(?:Path|SystemRoot|WINDIR|PATHEXT|TEMP|TMP|HOME|HOMEDRIVE|HOMEPATH|USERPROFILE|LOCALAPPDATA|APPDATA|USER|USERNAME|LANG|LC_ALL|DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS|SSL_CERT_FILE)$/i.test(key)));
  const child = spawn(executable, ["--settings", JSON.stringify(sessionSettings), "acp", "--sandbox", "--disable-telemetry", "--include-default-customizations=false"], {
    cwd, env: { ...env, ...proxy }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true, signal,
  });
  const closed = new Promise<void>(resolve => child.once("close", () => resolve()));
  let failure: Error | undefined;
  child.on("error", error => { failure = error; });
  child.stdin.on("error", error => { failure = error; });
  let totalBytes = 0;
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  child.stdout.on("data", (chunk: Buffer) => {
    totalBytes += chunk.length;
    if (totalBytes > (image ? 140 : 12) * 1024 * 1024) {
      failure = new Error("Antigravity 响应超过大小限制");
      lines.close();
      child.kill();
    }
  });
  const iterator = lines[Symbol.asyncIterator]();
  const send = (message: JsonObject) => new Promise<void>((resolve, reject) => {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n", error => error ? reject(error) : resolve());
  });
  let requestId = 0;
  const call = async (method: string, params: JsonObject, notice?: (frame: JsonObject) => void) => {
    const id = ++requestId;
    await send({ id, method, params });
    for (;;) {
      signal.throwIfAborted();
      const next = await iterator.next();
      signal.throwIfAborted();
      if (failure) throw failure;
      if (next.done) throw new Error(unsupported);
      if (!next.value.trim()) continue;
      const frame = record(JSON.parse(next.value));
      if (frame.method && frame.id !== undefined) {
        if (frame.method === "session/request_permission") {
          await send({ id: frame.id, result: { outcome: { outcome: "cancelled" } } });
        } else {
          await send({ id: frame.id, error: { code: -32601, message: "Client method unavailable" } });
        }
      } else if (frame.id === id) {
        if (frame.error) {
          const { code, message, data } = record(frame.error);
          // 上游错误有时带回 OAuth URL 或含认证的代理地址，只输出本地提示。
          const reasons = [message, data, record(data).message, record(data).details].filter(value => typeof value === "string").join(" ");
          if (/dial tcp|proxyconnect tcp|i\/o timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH|no such host|TLS handshake timeout|network is unreachable/i.test(reasons)) {
            throw new Error(connectionFailure);
          }
          throw Object.assign(new Error(code === -32000 ? needsLogin : `Antigravity 请求失败（${method}）`), { acpCode: code });
        }
        return record(frame.result);
      } else if (notice && frame.method) notice(frame);
    }
  };
  return {
    signal,
    call,
    async close() {
      lines.close();
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 500);
      try { await closed; } finally { clearTimeout(timer); }
    },
  };
}

type AcpClient = ReturnType<typeof openClient>;
async function withClient<T>(executable: string, signal: AbortSignal, run: (client: AcpClient, cwd: string, initInfo: JsonObject) => Promise<T>, image = false) {
  signal.throwIfAborted();
  const cwd = await mkdtemp(join(tmpdir(), "lumGemini-"));
  let client: AcpClient | undefined;
  try {
    const proxy = await childProxyEnvironment().catch(() => { throw new Error(proxyFailure); });
    signal.throwIfAborted();
    client = openClient(executable, cwd, signal, image, proxy);
    const info = await client.call("initialize", { protocolVersion: 1, clientInfo: { name: "lum", version: "1" }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
    const capabilities = record(record(record(info.agentCapabilities)._meta).antigravity);
    if (info.protocolVersion !== 1 || capabilities.tier !== true || !records(info.authMethods).some(method => method.id === "oauth-personal")) throw new Error(unsupported);
    return await run(client, cwd, info);
  } finally {
    await client?.close();
    await rmdir(cwd).catch(error => { if (!["ENOTEMPTY", "EBUSY", "EPERM"].includes(error.code)) throw error; });
  }
}

function selectGemini(session: JsonObject) {
  const config = records(session.configOptions).find(option => option.category === "model" && option.type === "select");
  const options = config ? records(config.options).flatMap(option => Array.isArray(option.options) ? records(option.options) : [option]) : [];
  const legacy = record(session.models);
  const models = config ? options.map(option => ({ id: option.value, name: option.name })) : records(legacy.availableModels).map(option => ({ id: option.modelId, name: option.name }));
  const available = models.filter(item => typeof item.id === "string" && typeof item.name === "string" && /^gemini(?:\s|[-_.]\d)/i.test(item.name));
  const current = config ? config.currentValue : legacy.currentModelId;
  const chosen = available.find(item => item.id === current) ?? available[0];
  if (!chosen || typeof chosen.id !== "string") throw new Error(needsModel);
  return { id: chosen.id, current, configId: typeof config?.id === "string" ? config.id : undefined };
}

async function withSession<T>(client: AcpClient, cwd: string, run: (sessionId: string, session: JsonObject) => Promise<T>) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await scheduler.wait(650, { signal: client.signal });
    client.signal.throwIfAborted();
    const session = await client.call("session/new", { cwd, mcpServers: [] });
    if (typeof session.sessionId !== "string") throw new Error(unsupported);
    const sessionId = session.sessionId;
    try {
      const tier = record(record(record(session._meta).antigravity).tier);
      const name = typeof tier.name === "string" ? tier.name.trim() : "";
      // 官方客户端可能在订阅查询断线时返回空元数据。只重查尚未发出提示词的空会话。
      if (!name && !tier.id) continue;
      if (!name) throw new Error(planUnavailable);
      if (!/^Google AI (Plus|Pro|Ultra)(?:\s+\([^)]+\))?$/i.test(name)) throw new Error(needsPlan);
      const model = selectGemini(session);
      if (model.id !== model.current) {
        if (model.configId) await client.call("session/set_config_option", { sessionId, configId: model.configId, value: model.id });
        else await client.call("session/set_model", { sessionId, modelId: model.id });
      }
      return await run(sessionId, session);
    } finally {
      await client.call("session/close", { sessionId }).catch(() => {});
    }
  }
  throw new Error(planUnavailable);
}

export async function checkGeminiSubscription(signal: AbortSignal): Promise<{
  installed: boolean; authenticated: boolean | null; chat: boolean; image: boolean; detail: string; canInstall?: boolean;
}> {
  signal.throwIfAborted();
  const executable = await findGeminiExecutable();
  if (!executable) return { installed: false, authenticated: null, chat: false, image: false, canInstall: canInstallGemini(), detail: Bun.which("gemini") ? "旧版 Gemini CLI 已停止服务个人订阅。请安装 Google Antigravity CLI。" : unavailable };
  try {
    const image = await withClient(executable, AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      (client, cwd, info) => withSession(client, cwd, async () => canAttemptGeminiImage(info)));
    return { installed: true, authenticated: true, chat: true, image, detail: "已识别个人 Google AI 订阅，可接入 Gemini 文本对话。" };
  } catch (error) {
    signal.throwIfAborted();
    const detail = error instanceof Error ? error.message : unsupported;
    const loggedOut = record(error).acpCode === -32000;
    const knownSession = detail === needsPlan || detail === planUnavailable || detail === needsModel;
    const knownDetail = knownSession || detail === connectionFailure || detail === proxyFailure;
    return { installed: true, authenticated: loggedOut ? false : knownSession ? true : null, chat: false, image: false, detail: loggedOut ? needsLogin : knownDetail ? detail : unsupported };
  }
}

export async function loginGeminiSubscription(signal: AbortSignal): Promise<void> {
  const executable = await findGeminiExecutable();
  if (!executable) throw new Error(unavailable);
  await withClient(executable, AbortSignal.any([signal, AbortSignal.timeout(5 * 60_000)]), async client => {
    await client.call("authenticate", { methodId: "oauth-personal" });
  });
}

export async function withGeminiSubscriptionSession<T>(signal: AbortSignal,
  run: (client: AcpClient, cwd: string, sessionId: string, sessionInfo: JsonObject, initInfo: JsonObject) => Promise<T>, image = false) {
  const executable = await findGeminiExecutable();
  if (!executable) throw new Error(unavailable);
  return withClient(executable, AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)]), (client, cwd, initInfo) =>
    withSession(client, cwd, (sessionId, sessionInfo) => run(client, cwd, sessionId, sessionInfo, initInfo)), image);
}

export async function geminiSubscriptionChat(args: Record<string, unknown>, signal: AbortSignal) {
  const { prompt } = promptInput.parse(args);
  return withGeminiSubscriptionSession(signal, async (client, _cwd, sessionId) => {
    let text = "";
    const result = await client.call("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] }, frame => {
      const params = record(frame.params);
      if (frame.method !== "session/update" || params.sessionId !== sessionId) return;
      const update = record(params.update);
      const content = record(update.content);
      if (update.sessionUpdate === "agent_message_chunk" && content.type === "text" && typeof content.text === "string") text += content.text;
    });
    if (result.stopReason !== "end_turn" || !text.trim()) throw new Error("Gemini 未返回完整的文本回复，请核对账户额度和模型状态。");
    return { content: [{ type: "text" as const, text }] };
  });
}
