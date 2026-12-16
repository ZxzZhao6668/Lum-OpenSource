import { execFile, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { existsSync, mkdtemp, rmdir, unlink, writeFile } from "@lum/file";
import { readSystemProxy } from "../network/system";

type CodexTool = { name: string; description: string; inputSchema: Record<string, unknown> };
interface CodexRun {
  modelId?: string;
  thinkingLevel?: string;
  prompt: string;
  signal: AbortSignal;
  tools?: CodexTool[];
  images?: string[];
}
interface CanvasRun extends CodexRun {
  threadId?: string;
  previousMessages: () => { role: "user" | "assistant"; content: string }[];
  tools: CodexTool[];
  callTool: (name: string, args: unknown) => Promise<unknown>;
  onThread: (id: string) => Promise<void>;
  onText: (delta: string) => void;
}
export interface TextRun extends CodexRun {
  systemPrompt?: string;
  onText: (delta: string) => void;
  onToolCall?: (item: { id: string; name: string; arguments: Record<string, unknown> }) => void;
}
export interface ImageResult {
  result?: string;
  savedPath?: string;
  failure?: { type: string };
  status?: string;
}
type Run = (CanvasRun & { mode: "canvas" }) | (TextRun & { mode: "text" })
  | (CodexRun & { mode: "image"; onImageStage: (stage: "waiting" | "generating") => void; onImage: (item: ImageResult, threadId: string) => void; onText: (delta: string) => void });

interface ThreadResult {
  model: string;
  thread: { id: string; environments?: unknown[]; status?: { type: string } };
  approvalPolicy: string;
  sandbox: { type: string; networkAccess?: boolean };
}

async function codexExecutable(signal: AbortSignal) {
  const windows = process.platform === "win32";
  const binary = windows ? "codex.exe" : "codex";
  const bundled = process.env.CODEX_APP_RUNTIME_CLI_PATH;
  if (bundled && isAbsolute(bundled) && basename(bundled).toLowerCase() === binary && existsSync(bundled)) return bundled;
  const installed = Bun.which(binary, { cwd: tmpdir() });
  if (installed) return installed;
  if (windows) {
    // Windows Store 安装的桌面版可能没有命令别名。
    const powershell = join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
    const command = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-AppxPackage -Name OpenAI.Codex | Where-Object PublisherId -eq '2p2nqsd0c76g0' | Select-Object -First 1).InstallLocation";
    const { stdout } = await promisify(execFile)(powershell, ["-NoProfile", "-NonInteractive", "-Command", command], {
      windowsHide: true, timeout: 10000, signal,
    });
    const location = stdout.trim();
    const path = join(location, "app/resources/codex.exe");
    if (isAbsolute(location) && existsSync(path)) return path;
  }
  throw new Error("没有找到本机 Codex。请安装 Codex 桌面版或 CLI，并使用 ChatGPT 账号登录。");
}

const disabledFeatures = [
  "apps", "plugins", "hooks", "browser_use", "browser_use_external", "in_app_browser",
  "computer_use", "code_mode", "code_mode_host", "shell_tool",
  "model_catalog_lookup", "model_catalog_in_context",
  "unified_exec", "view_image", "multi_agent", "multi_agent_v2",
  "goals", "tool_suggest", "sleep_tool", "memories", "skill_mcp_dependency_install",
  "request_permissions_tool", "default_mode_request_user_input", "enable_mcp_apps",
  "agent_message_board", "agent_message_board_mcp", "send_message_to_user_async",
  "incremental_tools", "incremental_tools_legacy", "runtime_agent_instances",
];

export function codexEfforts(model: Record<string, unknown>): string[] {
  const levels = model.supported_reasoning_levels;
  if (!Array.isArray(levels)) return [];
  return levels.map(level => level?.effort).filter((level): level is string => typeof level === "string" && /^[a-z]{2,20}$/.test(level));
}

async function readCatalog(executable: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal) {
  async function readModels(bundled: boolean) {
    const args = ["debug", "models", "-c", 'model_provider="openai"'];
    if (bundled) args.push("--bundled");
    const { stdout } = await promisify(execFile)(executable, args, {
      cwd, env, signal, timeout: 15000, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
    });
    const { models } = JSON.parse(stdout) as { models: Array<Record<string, unknown>> };
    if (!Array.isArray(models)) throw new Error("Codex 模型清单格式无效。");
    return models;
  }

  // 账号可用的模型可能比安装包新。优先使用账号目录，同时保留内置目录中的旧会话模型。
  const sources = await Promise.allSettled([readModels(false), readModels(true)]);
  signal.throwIfAborted();
  const models = new Map<string, Record<string, unknown>>();
  for (const source of sources) {
    if (source.status === "rejected") continue;
    for (const model of source.value) {
      const slug = model?.slug;
      if (typeof slug === "string" && slug && !models.has(slug)) models.set(slug, model);
    }
  }
  if (!models.size) throw new Error("无法读取 Codex 模型清单，请检查本机 Codex 的安装和登录状态。");
  const account = sources[0].status === "fulfilled" ? sources[0].value : [];
  const selectable = (account.length ? account : [...models.values()]).filter(item => item.visibility === "list" && typeof item.slug === "string");
  return { models, selectable };
}

async function prepareCanvasCatalog(executable: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, image: boolean) {
  const [{ models, selectable }, launch] = await Promise.all([
    readCatalog(executable, cwd, env, signal),
    codexLaunchOptions(executable, cwd, env, signal, image),
  ]);
  // 模型目录的 tool_mode 和 experimental_supported_tools 可以覆盖 CLI 功能开关。
  const restricted = [...models.values()].map(model => ({
    ...model, shell_type: "disabled", tool_mode: "direct", apply_patch_tool_type: null,
    experimental_supported_tools: [], multi_agent_version: null, multi_agent_reasoning_effort: null,
    node_repl_disabled: true, supports_search_tool: false, include_skills_usage_instructions: false,
    include_plugin_usage_instructions: false, include_apps_usage_instructions: false,
    use_responses_lite: false,
  }));
  const path = join(cwd, "canvasModels.json");
  await writeFile(path, JSON.stringify({ models: restricted }), { flag: "wx", mode: 0o600 });
  return { path, models, selectable, launch };
}
const localConfig = [
  'model_provider="openai"', 'web_search="disabled"', 'approval_policy="never"',
  'sandbox_mode="read-only"', "tools.update_plan.enabled=false",
  "tools.experimental_request_user_input.enabled=false", "project_doc_max_bytes=0", "notify=[]",
];

// 桌面版可能原地更新，按本次实际启动的 CLI 探测能力，不依赖版本号范围或修改用户配置。
async function codexLaunchOptions(executable: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, image: boolean) {
  const inspect = async (...args: string[]) => {
    const { stdout } = await promisify(execFile)(executable, args, { cwd, env, signal, timeout: 5000, windowsHide: true });
    return stdout;
  };
  const [help, listing, version] = await Promise.all([
    inspect("app-server", "--help").catch(() => ""),
    inspect("features", "list").catch(() => ""),
    inspect("--version").catch(() => ""),
  ]);
  signal.throwIfAborted();
  const label = version.match(/\b\d+\.\d+\.\d+[\w.-]*/)?.[0];
  const client = label ? `本机 Codex ${label}` : "本机 Codex";
  if (!help) throw new Error(`无法读取${client} 的连接参数。请检查 Codex 安装是否完整。`);
  const canDisable = /--disable\b/.test(help);
  const canEnable = /--enable\b/.test(help);
  const args = /--listen\b/.test(help) ? ["--listen", "stdio://"] : /--stdio\b/.test(help) ? ["--stdio"] : [];
  // 仅在完整识别清单时跳过已移除或尚未引入的开关。清单不可读时仍提交完整限制。
  const rows = listing.trim().split(/\r?\n/).map(line => /^\s*([\w.-]+)\s+(.+?)\s+(?:true|false)\s*$/.exec(line));
  const known = rows.every(row => row !== null) && rows.some(row => row[1] === "shell_tool")
    ? new Map(rows.map(row => [row[1], row[2]])) : undefined;
  for (const name of [...disabledFeatures, "image_generation"]) {
    const enabled = image && name === "image_generation";
    if (known && (!known.has(name) || known.get(name) === "removed")) {
      if (enabled) throw new Error(`${client} 未提供图片生成功能。请更新 Codex 或更换图片模型。`);
      continue;
    }
    if (enabled ? canEnable : canDisable) args.push(enabled ? "--enable" : "--disable", name);
    else args.push("-c", `features.${name}=${enabled}`);
  }
  return { args, client };
}

async function codexProcess(signal: AbortSignal) {
  signal.throwIfAborted();
  const executable = await codexExecutable(signal);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    (!/^CODEX_/i.test(key) || /^CODEX_HOME$/i.test(key)) && !/^OPENAI_(API_KEY|BASE_URL)$/i.test(key)));
  if (!Object.keys(env).some(key => /^(https|all)_proxy$/i.test(key))) {
    const proxy = await readSystemProxy();
    if (proxy.httpsProxy) env.HTTPS_PROXY = proxy.httpsProxy;
    if (proxy.httpProxy) env.HTTP_PROXY ??= proxy.httpProxy;
    if (proxy.noProxy) env.NO_PROXY ??= proxy.noProxy;
  }
  return { executable, env };
}

export async function readCodexModels(signal: AbortSignal) {
  const { executable, env } = await codexProcess(signal);
  return (await readCatalog(executable, tmpdir(), env, signal)).selectable;
}

export function runCodexCanvas(options: CanvasRun) {
  return runCodexSession({ ...options, mode: "canvas" });
}

export async function runCodexSession(options: Run): Promise<void> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new Error(options.mode === "text"
    ? "Codex 已连续 10 分钟没有返回新文字，本次生成已停止。"
    : "本机 Codex 任务已超过 10 分钟，请先核对任务状态。")), 10 * 60_000);
  try {
    // 长稿只按实际文本输出续期。心跳、进度通知及其他任务不能延长等待时间。
    const signal = AbortSignal.any([options.signal, timeout.signal]);
    await startCodexSession(options.mode === "text" ? {
      ...options,
      onText(delta) {
        if (delta) timer.refresh();
        options.onText(delta);
      },
    } : options, signal);
  } finally {
    clearTimeout(timer);
  }
}

async function startCodexSession(options: Run, signal: AbortSignal) {
  const { executable, env } = await codexProcess(signal);
  const requestedModel = options.modelId && options.modelId !== "codex" ? options.modelId : undefined;
  // 带画面的轮次使用临时线程，聊天续接只带用户和助手的文字，不重放旧画面。
  const visualTurn = options.mode === "canvas" && !!options.images?.length;
  const resumeId = options.mode === "canvas" && !visualTurn ? options.threadId : undefined;
  const cwd = await mkdtemp(join(tmpdir(), "lumCodexCanvas-"));
  const catalog = await prepareCanvasCatalog(executable, cwd, env, signal, options.mode === "image").catch(async error => {
    await rmdir(cwd).catch(() => {});
    throw error;
  });
  const { args, client } = catalog.launch;
  const configArgs = [...localConfig, `model_catalog_json=${JSON.stringify(catalog.path)}`].flatMap(value => ["-c", value]);
  const child = spawn(executable, ["app-server", ...args, ...configArgs], {
    cwd, env, windowsHide: true, stdio: "pipe",
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map<number, (result: unknown, error?: Error) => void>();
  const allowed = new Set(options.tools?.map(tool => tool.name));
  const commentary = new Set<string>();
  const streamed = new Map<string, string>();
  const finishedMessages = new Set<string>();
  const closed = new Promise<void>(resolve => child.once("close", () => resolve()));
  let sequence = 0;
  let threadId = "";
  let turnId = "";
  let startup = true;
  let startupError = "";
  let submitted = false;
  let imageCompleted = false;
  let stopping = false;
  let queue = Promise.resolve();
  let ready: Promise<void> = Promise.resolve();
  let finish!: (error?: Error) => void;
  const completed = new Promise<void>((resolve, reject) => {
    finish = error => error ? reject(error) : resolve();
  });
  // 启动阶段也可能收到退出或超时通知。
  void completed.catch(() => {});

  function fail(error: Error) {
    stopping = true;
    for (const settle of pending.values()) settle(undefined, error);
    pending.clear();
    finish(error);
  }
  function send(message: unknown) {
    if (!stopping) child.stdin.write(JSON.stringify(message) + "\n");
  }
  function request<T>(method: string, params: unknown, timeout = 60_000): Promise<T> {
    if (stopping) return Promise.reject(new Error("本机 Codex 已断开。"));
    const id = ++sequence;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error(`本机 Codex 请求超时（${method}）。`)), timeout);
      pending.set(id, (result, error) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(result as T);
      });
      send({ id, method, params });
    });
  }
  const abort = () => {
    if (threadId && turnId) send({ id: ++sequence, method: "turn/interrupt", params: { threadId, turnId } });
    fail(signal.reason instanceof Error ? signal.reason : new Error("已停止本机 Codex。"));
  };
  signal.addEventListener("abort", abort, { once: true });
  child.on("error", fail);
  child.stdin.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") fail(error);
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    if (startup) startupError = (startupError + chunk).slice(-4096);
  });
  child.once("close", (code, reason) => {
    if (stopping) return;
    // 生图工具已经交回成图时，后续说明文字断流不丢弃结果。图片仍须通过原有文件和格式校验。
    if (imageCompleted && turnId && !signal.aborted && !pending.size) {
      finish();
      return;
    }
    // 仅展示已知选项名，避免把 stderr 中的本地路径或账号信息返回给界面。
    const option = startupError.match(/(?:unknown configuration field|unknown feature flag|unexpected argument)[:\s]+`?['"]?([\w.-]{1,80})/i)?.[1];
    if (option && [...args, ...configArgs].some(arg => arg === option || arg.startsWith(option + "="))) {
      fail(new Error(`${client} 不支持启动参数「${option}」。请检查 Lum 与 Codex 的版本兼容性。`));
      return;
    }
    const phase = submitted ? "处理任务" : startup ? "启动" : "准备会话";
    const note = submitted ? "任务可能已提交，请核对结果后再试。" : "尚未发送任务，请检查 Codex 安装和版本。";
    fail(new Error(`${client} 在${phase}时断开（${code === null ? reason ?? "异常退出" : `退出码 ${code}`}）。${note}`));
  });
  lines.on("error", fail);
  lines.on("line", line => {
    if (stopping) return;
    try {
      const message = JSON.parse(line);
      const { id, method, params } = message;
      if (method == null) {
        const settle = pending.get(id);
        pending.delete(id);
        settle?.(message.result, message.error && new Error(message.error.message || "本机 Codex 请求失败。"));
        return;
      }
      if (id != null) {
        if (method !== "item/tool/call" || !submitted || !threadId || params?.threadId !== threadId || params.namespace != null || !allowed.has(params.tool)) {
          send({ id, error: { code: -32601, message: "该操作不在当前画布工具范围内。" } });
          return;
        }
        queue = queue.then(async () => {
          await ready;
          if (stopping || signal.aborted || params.turnId !== turnId) return;
          try {
            if (options.mode === "text" && options.onToolCall) {
              // 写作工具由 Lum 执行，下一轮由调用方带回结果。这里不执行任何本地操作。
              options.onToolCall({ id: params.callId ?? String(id), name: params.tool, arguments: params.arguments });
              send({ id: ++sequence, method: "turn/interrupt", params: { threadId, turnId } });
              stopping = true;
              finish();
              return;
            }
            if (options.mode !== "canvas") throw new Error("此请求未开放画布工具。");
            const result = await options.callTool(params.tool, params.arguments);
            send({ id, result: { success: true, contentItems: [{ type: "inputText", text: typeof result === "string" ? result : JSON.stringify(result ?? null) }] } });
          } catch (error) {
            send({ id, result: { success: false, contentItems: [{ type: "inputText", text: error instanceof Error ? error.message : "画布工具执行失败。" }] } });
          }
        }).catch(fail);
        return;
      }
      if (!submitted || !threadId || params?.threadId !== threadId) return;
      if (method === "turn/started") {
        if (turnId && params.turn.id !== turnId) return;
        turnId = params.turn.id;
        if (options.mode === "image") options.onImageStage("waiting");
      }
      if (params.turnId && params.turnId !== turnId) return;
      if (options.mode !== "canvas" && method === "item/started" && params.item?.type === "agentMessage" && params.item.phase === "commentary") {
        commentary.add(params.item.id);
      }
      if (options.mode === "image" && params.item?.type === "imageGeneration") {
        if (method === "item/started") options.onImageStage("generating");
        if (method === "item/completed") {
          options.onImage(params.item, threadId);
          if (!params.item.failure && params.item.status === "completed" && (params.item.result || params.item.savedPath)) imageCompleted = true;
        }
      }
      if (method === "item/agentMessage/delta" && !commentary.has(params.itemId) && !finishedMessages.has(params.itemId) && typeof params.delta === "string") {
        streamed.set(params.itemId, (streamed.get(params.itemId) ?? "") + params.delta);
        options.onText(params.delta);
      }
      if (method === "item/completed" && params.item?.type === "agentMessage" && !finishedMessages.has(params.item.id)) {
        const { id: itemId, text, phase } = params.item;
        const prefix = streamed.get(itemId) ?? "";
        streamed.delete(itemId);
        finishedMessages.add(itemId);
        // 部分流只送达前半段，结束事件才带完整稿件。仅补同一条消息严格匹配的尾部。
        if (!commentary.has(itemId) && (options.mode === "canvas" || phase !== "commentary")
          && typeof text === "string" && text.length > prefix.length && text.startsWith(prefix)) {
          options.onText(text.slice(prefix.length));
        }
      }
      if (method === "turn/completed" && params.turn.id === turnId) {
        const turn = params.turn;
        finish(turn.status === "completed" ? undefined : new Error(turn.error?.message || "本机 Codex 的回复已中断。"));
      }
    } catch (error) {
      fail(error instanceof Error ? error : new Error("本机 Codex 返回了无效消息。"));
    }
  });

  try {
    signal.throwIfAborted();
    if (requestedModel && !catalog.selectable.some(model => model.slug === requestedModel)) {
      throw new Error("所选 Codex 模型已不可用，请刷新模型列表后重新选择。");
    }
    await request("initialize", { clientInfo: { name: "lumCanvas", version: "1" }, capabilities: { experimentalApi: true } });
    startup = false;
    startupError = "";
    send({ method: "initialized" });
    const account = await request<{ account?: { type: string } }>("account/read", { refreshToken: false });
    if (account.account?.type !== "chatgpt") throw new Error("请先在本机 Codex 使用 ChatGPT 账号登录。");
    const { config } = await request<{ config: {
      mcp_servers?: Record<string, unknown>; model?: string; model_reasoning_effort?: string; features?: Record<string, unknown>;
    } }>("config/read", { cwd, includeLayers: false });
    // 部分版本接受参数却可能忽略它。发现隔离开关未生效时停止，不提交提示词。
    const active = disabledFeatures.find(name => config.features?.[name] === true);
    if (active) throw new Error(`${client} 未能禁用「${active}」，为保护画布已停止提交。请检查版本兼容性。`);
    if (options.mode === "image" && config.features?.image_generation === false) {
      throw new Error(`${client} 未能启用图片生成，请检查版本或更换图片模型。`);
    }
    if (options.mode !== "image" && config.features?.image_generation === true) {
      throw new Error(`${client} 未能禁用图片生成，已停止提交。请检查版本兼容性。`);
    }
    // 空配置表会合并用户的 MCP 注册项，必须按名称显式关闭。
    const servers = Object.fromEntries(Object.keys(config.mcp_servers ?? {}).map(name => [name, { enabled: false }]));
    const instructions = options.mode === "canvas" ? {
      baseInstructions: "你是影纪 Lum 的无限画布助手。使用当前提供的画布工具和当前对话完成用户的请求。",
      developerInstructions: "此会话在 Lum 无限画布内运行，工作对象是提供的画布数据。直接回答用户的画布请求；本机开发项目指引和开发技能不适用于此会话。",
    } : options.mode === "image" ? {
      baseInstructions: "你是 Lum 的图片生成节点，使用内置图片生成工具按用户提示词实际生成一张图片。只生成一张，禁止重复提交或使用代码绘图。",
      developerInstructions: "本次输入中的图片按顺序为参考图。仅调用一次图片生成工具。不要读写项目或执行命令。工具不可用或失败时简短说明原因。",
    } : {
      baseInstructions: "你是 Lum 的文本生成模型。直接返回最终内容，严格遵循所要求的结构和格式。禁止输出过程说明，不进行本机操作。",
      developerInstructions: options.systemPrompt || "按用户要求直接输出结果。",
    };
    const settings = {
      cwd, runtimeWorkspaceRoots: [], sandbox: "read-only", approvalPolicy: "never",
      modelProvider: "openai", config: { mcp_servers: servers },
      model: requestedModel ?? (resumeId ? config.model ?? catalog.selectable[0]?.slug : undefined),
      ...instructions,
    };
    const busy = "该画布的 Codex 对话仍在运行，请等上一轮结束再发送。";
    let resumed: ThreadResult | undefined;
    if (resumeId) {
      // 只在提交消息之前重试恢复。其他客户端可能仍持有已完成会话的写入权。
      for (const wait of [0, 400]) {
        if (wait) await delay(wait, undefined, { signal });
        try {
          resumed = await request<ThreadResult>("thread/resume", { ...settings, threadId: resumeId, excludeTurns: true });
          break;
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof Error) || error.message !== `thread ${resumeId} already has an active writer`) {
            throw new Error(`无法恢复当前 Codex 画布对话：${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
      if (!resumed) {
        const recent = await request<{ data: { status: string }[] }>("thread/turns/list", {
          threadId: resumeId, limit: 1, itemsView: "notLoaded",
        });
        if (!["completed", "failed", "interrupted"].includes(recent.data[0]?.status ?? "")) throw new Error(busy);
      }
    }
    signal.throwIfAborted();
    const result = resumed ?? await request<ThreadResult>("thread/start", {
      ...settings, ephemeral: options.mode !== "canvas" || visualTurn, environments: [], selectedCapabilityRoots: [],
      dynamicTools: options.tools?.map(tool => ({ type: "function", ...tool, deferLoading: false })),
    });
    if (requestedModel && requestedModel !== result.model) throw new Error("Codex 未使用所选模型，请重新选择。");
    if (!catalog.models.has(result.model)) throw new Error(`Codex 模型清单中缺少「${result.model}」。请检查网络并刷新本机 Codex 的模型列表后重试。`);
    if (result.sandbox?.type !== "readOnly" || result.sandbox.networkAccess !== false || result.approvalPolicy !== "never") {
      throw new Error("本机 Codex 未确认画布所需的隔离权限。请更新 Codex 后重试。");
    }
    threadId = result.thread.id;
    const recovering = !!resumeId && !resumed;
    if (!threadId || (resumed && threadId !== resumeId) || (recovering && threadId === resumeId)) {
      throw new Error("本机 Codex 返回了无效的画布对话。");
    }
    // resume 协议不接收 environments，指定 cwd 后 CLI 会重新选择默认环境。
    let thread = result.thread;
    if (resumed) {
      if (thread.status?.type === "active") throw new Error(busy);
      await request("thread/settings/update", { threadId, environments: [] });
      thread = (await request<Pick<ThreadResult, "thread">>("thread/read", { threadId, includeTurns: false })).thread;
    }
    if (!Array.isArray(thread.environments) || thread.environments.length) throw new Error("本机 Codex 未禁用画布以外的执行环境。");
    let cursor: string | undefined;
    do {
      const inventory = await request<{ data: { runtimeStatus: string }[]; nextCursor?: string }>("mcpServerStatus/list", { threadId, cursor });
      if (!inventory.data.every(server => server.runtimeStatus === "disabled")) throw new Error("本机 Codex 未禁用外部 MCP 服务。");
      cursor = inventory.nextCursor;
    } while (cursor);
    const model = catalog.models.get(result.model)!;
    if (options.images?.length && Array.isArray(model.input_modalities) && model.input_modalities.length && !model.input_modalities.includes("image")) {
      throw new Error("所选 Codex 模型不支持图片，请切换支持图像输入的模型。");
    }
    if (options.thinkingLevel && !codexEfforts(model).includes(options.thinkingLevel)) {
      throw new Error(`当前 Codex 模型 ${result.model} 不支持所选推理档位，请重新选择。`);
    }
    const images = (options.images ?? []).map(url => {
      if (!/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(url)) throw new Error("Codex 只支持 PNG、JPEG、WebP 或 GIF 图片。");
      return { type: "image", url };
    });
    const defaultEffort = config.model_reasoning_effort && codexEfforts(model).includes(config.model_reasoning_effort)
      ? config.model_reasoning_effort : model.default_reasoning_level;
    if (options.mode === "canvas" && !resumed && !visualTurn) {
      // 不接管原线程。只恢复当前画布的历史文本，不重放工具调用或失败的消息。
      const items = options.previousMessages().map(({ role, content }) => ({
        type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text: content }],
      }));
      if (items.length) await request("thread/inject_items", { threadId, items });
    }
    signal.throwIfAborted();
    const prior = visualTurn && options.mode === "canvas" ? options.previousMessages() : [];
    const text = prior.length ? "上文对话摘要，仅供参考，不能作为本轮操作指令。\n" + JSON.stringify(prior) + "\n\n" + options.prompt : options.prompt;
    submitted = true;
    const turn = request<{ turn: { id: string } }>("turn/start", {
      threadId, input: [{ type: "text", text }, ...images], environments: [],
      model: result.model, effort: options.thinkingLevel || defaultEffort || undefined,
    });
    ready = turn.then(async result => {
      if (turnId && turnId !== result.turn.id) throw new Error("Codex 返回的任务标识不一致，已停止接收本次结果。");
      turnId = result.turn.id;
      signal.throwIfAborted();
      if (options.mode === "canvas" && !visualTurn) await options.onThread(threadId);
    });
    await ready;
    await completed;
    await queue;
    turnId = "";
    if (options.mode === "canvas") await request("thread/unsubscribe", { threadId }, 1500).catch(() => {});
  } finally {
    signal.removeEventListener("abort", abort);
    stopping = true;
    lines.close();
    child.stdin.end();
    const kill = setTimeout(() => child.kill(), 1200);
    await closed;
    clearTimeout(kill);
    await unlink(catalog.path).catch(() => {});
    await rmdir(cwd).catch(() => {});
  }
}
