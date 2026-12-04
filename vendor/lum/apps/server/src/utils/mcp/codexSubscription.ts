import { execFile, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { mkdtemp, rmdir, stat } from "@lum/file";

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
type RunOptions = {
  model?: string; instructions: string; input: RecordValue[]; imageGeneration?: boolean;
  outputSchema?: RecordValue; signal: AbortSignal;
  onItem?: (item: RecordValue, context: { threadId: string; cwd: string }) => void | Promise<void>;
};

// 先限字节再解码 JSONL，避免大图反复拼接，也限制异常输出占用的内存。
async function* readFrames(stdout: AsyncIterable<Buffer>, maxBytes: number) {
  let chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stdout) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start);
      const part = chunk.subarray(start, newline < 0 ? chunk.length : newline);
      size += part.length;
      if (size > maxBytes) throw new Error("Codex 单条响应超出大小限制");
      chunks.push(part);
      if (newline < 0) break;
      const line = Buffer.concat(chunks, size).toString("utf8");
      chunks = [];
      size = 0;
      if (line.trim()) yield record(JSON.parse(line));
      start = newline + 1;
    }
  }
  if (size) throw new Error("Codex 返回了不完整的协议消息");
}

export async function findCodexExecutable(signal: AbortSignal) {
  const command = Bun.which("codex", { cwd: tmpdir() });
  if (command) return command;
  // 商店安装的 Codex 桌面版附带官方 CLI，但 Lum 从开始菜单启动时不一定继承它的临时 PATH。
  if (process.platform === "win32" && process.env.SystemRoot) {
    const powershell = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
    const lookup = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); Get-AppxPackage -Name OpenAI.Codex | Where-Object PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' | Select-Object -First 1 -ExpandProperty InstallLocation";
    try {
      const { stdout } = await promisify(execFile)(powershell, ["-NoProfile", "-NonInteractive", "-Command", lookup],
        { windowsHide: true, encoding: "utf8", timeout: 8000, maxBuffer: 8192, signal });
      const root = stdout.trim();
      const binary = join(root, "app/resources/codex.exe");
      if (isAbsolute(root) && (await stat(binary)).isFile()) return binary;
    } catch { signal.throwIfAborted(); }
  }
  throw new Error("未找到 Codex CLI，请先安装并使用 ChatGPT 登录");
}

function openCodex(executable: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, imageGeneration: boolean, disabledServers: string[]) {
  const args = ["app-server", "--listen", "stdio://"];
  const config = (key: string, value: string) => args.push("-c", `${key}=${value}`);
  config("model_provider", '"openai"');
  config("chatgpt_base_url", '"https://chatgpt.com/backend-api/"');
  config("approval_policy", '"never"');
  config("sandbox_mode", '"read-only"');
  config("web_search", '"disabled"');
  config("notify", "[]");
  config("project_doc_max_bytes", "0");
  for (const feature of ["apps", "plugins", "hooks", "shell_tool", "unified_exec", "view_image", "multi_agent", "multi_agent_v2", "goals", "browser_use", "code_mode", "code_mode_host", "tool_suggest", "skill_search"]) {
    config(`features.${feature}`, "false");
  }
  config("features.image_generation", String(imageGeneration));
  for (const name of disabledServers) {
    if (!/^[\w-]+$/.test(name)) throw new Error("无法隔离当前 Codex MCP 服务名称");
    config(`mcp_servers.${name}.enabled`, "false");
  }
  signal.throwIfAborted();
  const child = spawn(executable, args, { cwd, env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  const closed = new Promise<void>(resolve => child.once("close", () => resolve()));
  let failure: Error | undefined;
  child.on("error", error => { failure = error; });
  child.stdin.on("error", error => { failure = error; });
  const frames = readFrames(child.stdout, (imageGeneration ? 140 : 12) * 1024 * 1024);
  const send = (value: unknown) => new Promise<void>((resolve, reject) => {
    if (child.stdin.destroyed) { reject(new Error("Codex 已断开")); return; }
    child.stdin.write(JSON.stringify(value) + "\n", error => error ? reject(error) : resolve());
  });
  const next = async () => {
    for (;;) {
      signal.throwIfAborted();
      const frame = await frames.next();
      signal.throwIfAborted();
      if (frame.done) throw failure ?? new Error("Codex app-server 已退出，请检查 CLI 版本和登录状态");
      if (!frame.value.method || frame.value.id === undefined) return frame.value;
      // 此桥没有审批、凭据提供或外部工具执行端。
      await send({ id: frame.value.id, error: { code: -32601, message: "This client does not offer this method" } });
    }
  };
  let nextId = 0;
  let activeTurn: RecordValue | undefined;
  const stop = () => {
    if (activeTurn && !child.stdin.destroyed) {
      void send({ id: ++nextId, method: "turn/interrupt", params: activeTurn }).catch(() => {});
      activeTurn = undefined;
      const timer = setTimeout(() => child.kill(), 200);
      timer.unref();
    } else child.kill();
  };
  signal.addEventListener("abort", stop, { once: true });
  const queued: RecordValue[] = [];
  const call = async (method: string, params: RecordValue) => {
    const id = ++nextId;
    await send({ id, method, params });
    for (;;) {
      const frame = await next();
      if (frame.id === id) {
        if (frame.error) throw new Error(`Codex 的 ${method} 请求失败：${String(record(frame.error).message ?? "").slice(0, 400)}`);
        return record(frame.result);
      }
      if (frame.method === "item/started" || frame.method === "item/completed" || frame.method === "turn/completed") queued.push(frame);
    }
  };
  return {
    call, next: async () => queued.shift() ?? await next(),
    async initialize() {
      await call("initialize", { clientInfo: { name: "lum_subscription", version: "1" }, capabilities: { experimentalApi: true } });
      await send({ method: "initialized" });
    },
    setTurn(turn?: { threadId: string; turnId: string }) { activeTurn = turn; },
    async close() {
      signal.removeEventListener("abort", stop);
      stop();
      await closed;
    },
  };
}

async function withSubscription(options: RunOptions | undefined, signal: AbortSignal) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(options ? 15 * 60000 : 20000)]);
  signal.throwIfAborted();
  const executable = await findCodexExecutable(signal);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(Path|SystemRoot|WINDIR|TEMP|TMP|PATHEXT|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|HOMEDRIVE|HOMEPATH|USER|USERNAME|LANG|LC_ALL|CODEX_HOME|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|SSL_CERT_FILE)$/i.test(name)));
  const cwd = await mkdtemp(join(tmpdir(), "lumCodex-"));
  let client: ReturnType<typeof openCodex> | undefined;
  let threadId = "";
  let turnId = "";
  try {
    // 配置表逐键合并，空 mcp_servers 不能覆盖用户配置。先读取有效的服务名，再显式关闭这些项。
    let disabled: string[] = [];
    for (let pass = 0; pass < 2; pass++) {
      client = openCodex(executable, cwd, env, signal, options ? !!options.imageGeneration : true, disabled);
      await client.initialize();
      const result = await client.call("config/read", { includeLayers: false, cwd });
      const config = record(result.config);
      if ((config.forced_login_method && config.forced_login_method !== "chatgpt") || config.model_provider !== "openai" || config.openai_base_url ||
        Object.hasOwn(record(config.model_providers), "openai") || config.chatgpt_base_url !== "https://chatgpt.com/backend-api/") {
        throw new Error("Codex 需要使用官方 OpenAI 提供方和 ChatGPT 登录");
      }
      disabled = Object.entries(record(config.mcp_servers)).filter(([, value]) => record(value).enabled !== false).map(([name]) => name);
      if (!disabled.length) break;
      if (pass) throw new Error("未能隔离 Codex 配置中的 MCP 工具，已停止");
      await client.close();
    }
    if (!client) throw new Error("未能启动 Codex");
    // 启动时强制不同的登录类型可能让 Codex 登出已有账号。先只读取账号类型，随后仅限制本轮。
    const result = await client.call("account/read", { refreshToken: false });
    if (record(result.account).type !== "chatgpt") throw new Error("请先运行 codex login 并选择使用 ChatGPT 账号登录");
    if (!options) {
      // 旧版 CLI 可能没有能力查询。账号认证仍然有效，生图只在得到肯定答复时开放。
      const capabilities = await client.call("modelProvider/capabilities/read", {}).catch(() => ({} as RecordValue));
      signal.throwIfAborted();
      return { text: "", imageGeneration: capabilities.imageGeneration === true };
    }
    const { thread, approvalPolicy, sandbox, modelProvider } = await client.call("thread/start", {
      cwd, ephemeral: true, modelProvider: "openai", ...(options.model ? { model: options.model } : {}),
      allowProviderModelFallback: false, approvalPolicy: "never", sandbox: "read-only", environments: [], selectedCapabilityRoots: [],
      baseInstructions: options.instructions, developerInstructions: options.instructions, dynamicTools: [],
      config: { forced_login_method: "chatgpt", web_search: "disabled" },
    });
    threadId = String(record(thread).id ?? "");
    if (!threadId || approvalPolicy !== "never" || modelProvider !== "openai" || record(sandbox).type !== "readOnly" || record(sandbox).networkAccess === true)
      throw new Error("Codex 未接受本次调用所需的只读隔离设置");
    const started = await client.call("turn/start", {
      threadId, input: options.input, environments: [], approvalPolicy: "never", sandboxPolicy: { type: "readOnly", networkAccess: false },
      ...(options.outputSchema ? { outputSchema: options.outputSchema } : {}),
    });
    turnId = String(record(started.turn).id ?? "");
    if (!turnId) throw new Error("Codex 没有返回轮次 ID");
    client.setTurn({ threadId, turnId });
    let text = "";
    let imageCall: unknown;
    let usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | undefined;
    for (;;) {
      const frame = await client.next();
      const params = record(frame.params);
      if (params.threadId !== threadId) continue;
      if (frame.method === "thread/tokenUsage/updated" && params.turnId === turnId) {
        const total = record(record(params.tokenUsage).total);
        if (typeof total.inputTokens === "number" && typeof total.outputTokens === "number" && typeof total.totalTokens === "number")
          usage = { prompt_tokens: total.inputTokens, completion_tokens: total.outputTokens, total_tokens: total.totalTokens };
      }
      if (frame.method === "item/started" && params.turnId === turnId) {
        const item = record(params.item);
        if (item.type === "imageGeneration" && options.imageGeneration) {
          if (imageCall !== undefined && imageCall !== item.id) throw new Error("本次订阅生图只允许一次生成");
          imageCall = item.id;
        } else if (!["agentMessage", "userMessage", "reasoning", "plan", "contextCompaction"].includes(String(item.type))) {
          throw new Error(`Codex 请求了本次未开放的能力：${String(item.type)}`);
        }
      }
      if (frame.method === "item/completed" && params.turnId === turnId) {
        const item = record(params.item);
        if (item.type === "agentMessage" && item.phase !== "commentary" && typeof item.text === "string") text = item.text;
        await options.onItem?.(item, { threadId, cwd });
        if (options.imageGeneration && item.type === "imageGeneration" && options.onItem) return { text };
      }
      if (frame.method === "turn/completed" && record(params.turn).id === turnId) {
        const turn = record(params.turn);
        turnId = "";
        client.setTurn();
        if (turn.status !== "completed") throw new Error(`Codex 未完成回复：${String(record(turn.error).message ?? turn.status).slice(0, 600)}`);
        return { text, usage };
      }
    }
  } finally {
    await client?.close();
    await rmdir(cwd).catch(error => { if (error.code !== "ENOTEMPTY" && error.code !== "EBUSY" && error.code !== "EPERM") throw error; });
  }
}

export async function checkCodexSubscription(signal: AbortSignal) {
  const result = await withSubscription(undefined, signal);
  return { imageGeneration: result.imageGeneration === true };
}
export function runCodexSubscription(options: RunOptions) { return withSubscription(options, options.signal); }
