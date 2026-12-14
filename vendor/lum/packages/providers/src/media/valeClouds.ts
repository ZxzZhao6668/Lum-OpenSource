const rules = [
  { type: "input", field: "apiKey", title: "ValeClouds API Key", value: "", props: { type: "password", showPassword: true, autocomplete: "off" } },
] as const;

const origin = "https://valeclouds.com";
const modelId = "midjourney-v8.2";
const nanoModelId = "gemini-nano-banana-2.1";
type Context = ProviderContext<{ apiKey: string }>;
type Payload = {
  data?: { url?: string; b64_json?: string }[];
  task_id?: string; status_url?: string; poll_url?: string; query_url?: string;
  status?: string; error?: unknown;
};

function failure(message: string) {
  return Object.assign(new Error(message), { code: "MEDIA_TASK_FAILED" });
}

function quality(size?: string) {
  if (!size || size === "标准" || size === "standard") return "standard";
  if (size === "高清" || size === "high") return "high";
  throw failure("Midjourney V8.2 的画质可选标准或高清");
}

function headers(context: Context) {
  const key = context.config.apiKey?.trim();
  if (!key) throw failure("请在媒体模型设置中填写 ValeClouds API Key");
  return { Authorization: `Bearer ${key}` };
}

async function referenceBytes(context: Context, input: MediaInput, maxMiB = 20) {
  const maxBytes = maxMiB * 1024 * 1024;
  let bytes: Buffer;
  let mime = input.mimeType || "";
  if (input.type === "url") {
    const response = await context.tool.fetch(input.url, { signal: context.signal });
    if (!response.ok) throw failure(`读取参考图失败（HTTP ${response.status}）`);
    if (Number(response.headers.get("content-length")) > maxBytes) throw failure(`参考图不能超过 ${maxMiB} MiB`);
    if (!response.body) throw failure("参考图文件为空");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > maxBytes) { await reader.cancel(); throw failure(`参考图不能超过 ${maxMiB} MiB`); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    bytes = Buffer.concat(chunks);
    mime ||= response.headers.get("content-type") || "";
  } else {
    bytes = input.type === "binary" ? Buffer.from(input.data) : Buffer.from(input.data.replace(/^data:[^,]*;base64,/i, ""), "base64");
  }
  if (!bytes.length || bytes.length > maxBytes) throw failure(`参考图须为非空图片且不超过 ${maxMiB} MiB`);
  mime = mime.split(";")[0]!.trim().toLowerCase();
  if (!/^image\/[a-z0-9.+-]+$/.test(mime)) throw failure("参考图缺少有效的图片类型");
  return { bytes, mime };
}

// Lum 的供应商沙箱提供 Buffer 和 Blob；在这里构造带二进制文件的 multipart 请求。
function multipart(fields: Record<string, string>, image: { bytes: Buffer; mime: string }) {
  let boundary = "LumValeClouds" + Date.now().toString(36);
  while (image.bytes.includes(boundary) || Object.values(fields).some(value => value.includes(boundary))) boundary += "x";
  const parts: Uint8Array[] = Object.entries(fields).map(([key, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  const ext = image.mime.split("/")[1]!.split("+")[0];
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="reference.${ext}"\r\nContent-Type: ${image.mime}\r\n\r\n`), image.bytes, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: "multipart/form-data; boundary=" + boundary };
}

async function readResponse<T = Payload>(context: Context, response: Response): Promise<T> {
  if (!response.ok) {
    const reason = context.tool.errorMessage(await response.text());
    throw new Error(`ValeClouds HTTP ${response.status}${reason ? "：" + reason : ""}`);
  }
  return await response.json() as T;
}

type GeminiImage = { mimeType?: string; mime_type?: string; data?: string };
type GeminiResult = {
  error?: unknown;
  promptFeedback?: { blockReason?: string };
  candidates?: {
    finishReason?: string;
    content?: { parts?: { inlineData?: GeminiImage; inline_data?: GeminiImage; thought?: boolean; text?: string }[] };
  }[];
};

async function generateNano(context: Context, request: ImageRequest): Promise<MediaAsset[]> {
  const auth = headers(context);
  if (!request.prompt?.trim() || [...request.prompt].length > 32000) throw failure("Nano Banana 2.1 的提示词须为 1–32000 个字符");
  if ((request.images?.length ?? 0) > 1 || request.mask) throw failure("Nano Banana 2.1 支持一张参考图，不支持蒙版");
  if ((request.n ?? 1) !== 1) throw failure("Nano Banana 2.1 每次请求生成一张");
  if (request.size && request.size !== "默认") throw failure("此模型仅提供默认输出分辨率");
  const ratio = request.ratio || "auto";
  if (!["auto", "1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"].includes(ratio)) throw failure("Nano Banana 2.1 不支持该画幅");
  const ref = request.images?.[0];
  const image = ref && await referenceBytes(context, ref, 30);
  const parts = [
    ...(image ? [{ inlineData: { mimeType: image.mime, data: image.bytes.toString("base64") } }] : []),
    { text: request.prompt },
  ];
  const body = {
    contents: [{ role: "user", parts }],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"], ...(ratio === "auto" ? {} : { imageConfig: { aspectRatio: ratio } }) },
  };
  const timeout = AbortSignal.timeout(600000);
  await context.reportProgress?.({ stage: "submitting" });
  const response = await context.tool.fetch(`${origin}/v1beta/models/${nanoModelId}:generateContent`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(body),
    redirect: "error", signal: context.signal ? AbortSignal.any([context.signal, timeout]) : timeout,
  });
  const result = await readResponse<GeminiResult>(context, response);
  if (result.error) throw new Error(context.tool.errorMessage(result.error) || "ValeClouds 返回了生图错误");
  const candidate = result.candidates?.[0];
  for (const part of candidate?.content?.parts ?? []) {
    const inline = part.inlineData ?? part.inline_data;
    const mimeType = inline?.mimeType ?? inline?.mime_type;
    if (part.thought || !inline?.data || !mimeType?.startsWith("image/")) continue;
    const bytes = Buffer.from(inline.data, "base64");
    if (bytes.length) return [{ type: "binary", mediaType: "image", data: bytes, mimeType }];
  }
  const reason = result.promptFeedback?.blockReason || candidate?.finishReason;
  throw failure(`Nano Banana 2.1 未返回图片${reason ? "（" + reason + "）" : ""}，请检查提示词和参考图。`);
}

function images(context: Context, result: Payload): MediaAsset[] {
  if (result.error || ["failed", "cancelled", "canceled", "rejected"].includes(String(result.status).toLowerCase())) {
    throw failure(context.tool.errorMessage(result) || "ValeClouds 生图失败");
  }
  if (!Array.isArray(result.data)) return [];
  return result.data.map(item => {
    if (typeof item.url === "string" && /^https?:\/\//i.test(item.url)) return { type: "url", mediaType: "image", url: item.url };
    if (typeof item.b64_json === "string" && item.b64_json.length) {
      const bytes = Buffer.from(item.b64_json, "base64");
      const mimeType = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ? "image/png"
        : bytes[0] === 255 && bytes[1] === 216 ? "image/jpeg"
        : bytes.toString("ascii", 8, 12) === "WEBP" ? "image/webp" : undefined;
      if (mimeType) return { type: "binary", mediaType: "image", data: bytes, mimeType };
    }
    throw new Error("ValeClouds 返回了无法读取的图片，请核对原请求");
  });
}

function queryUrl(value: string) {
  const url = new URL(value, origin);
  if (url.origin !== origin || url.username || url.password) throw new Error("ValeClouds 返回了无效的任务查询地址");
  return url.href;
}

async function poll(context: Context, address: string, taskId: string): Promise<MediaAsset[]> {
  const url = queryUrl(address);
  const timeout = AbortSignal.timeout(15 * 60 * 1000);
  const signal = context.signal ? AbortSignal.any([timeout, context.signal]) : timeout;
  while (true) {
    const response = await context.tool.fetch(url, { headers: headers(context), signal, redirect: "error" });
    const result = await readResponse(context, response);
    const output = images(context, result);
    if (output.length) return output;
    if (!["pending", "queued", "processing", "running", "in_progress", "submitted"].includes(String(result.status).toLowerCase())) {
      throw new Error(`任务 ${taskId} 未返回图片，请复查原任务`);
    }
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, 5000);
      signal.addEventListener("abort", abort, { once: true });
    });
  }
}

export default {
  id: "valeClouds",
  label: "ValeClouds",
  version: "1.1.0",
  readme: "两个模型共用 ValeClouds API Key。Midjourney V8.2 支持标准或高清画质，每批通常四张，最多一张 20 MiB 参考图。Gemini Nano Banana 2.1 每次一张，可选画幅，最多一张 30 MiB 参考图，提示词最多 32000 字符。权限和结算以当前账号为准。[接入文档](https://valeclouds.com/api-docs.html#quick-start)",
  rules,
  models: [{
    id: "midjourney-v8.2", label: "Midjourney V8.2", type: "image", mode: ["text", "singleImage"],
    imageSizes: ["标准", "高清"], imageRatios: ["1:1", "9:16", "16:9", "4:3", "3:4", "2:3", "3:2", "9:21", "21:9"], imageBatchMax: 4,
  }, {
    id: "gemini-nano-banana-2.1", label: "Gemini Nano Banana 2.1", type: "image", mode: ["text", "singleImage"],
    imageSizes: ["默认"], imageRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"], imageBatchMax: 1,
  }],
  async getPrice(request: ProviderPriceRequest) {
    if (request.type !== "image") return null;
    if (request.model === nanoModelId) return (request.n ?? 1) === 1 ? { price: "0.08 元", tips: "每张公开参考价；实际按账号分组和折扣结算。" } : null;
    if (request.model !== modelId) return null;
    return { price: quality(request.size) === "high" ? "约 1.20 元/批" : "约 0.80 元/批",
      tips: "模型广场公布的每批参考价，通常四张一批。最终按账户分组及折扣结算。" };
  },
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    if (request.model === nanoModelId) return generateNano(this, request);
    const auth = headers(this);
    if (request.model !== modelId) throw failure("所选 ValeClouds 模型无效");
    if (!request.prompt?.trim() || [...request.prompt].length > 1024) throw failure("提示词须为 1–1024 个字符");
    if ((request.images?.length ?? 0) > 1 || request.mask) throw failure("Midjourney V8.2 支持一张参考图，不支持蒙版");
    const ratio = request.ratio || "1:1";
    if (!["1:1", "9:16", "16:9", "4:3", "3:4", "2:3", "3:2", "9:21", "21:9"].includes(ratio)) throw failure("Midjourney V8.2 不支持该画幅");
    if (!Number.isInteger(request.n ?? 1) || (request.n ?? 1) < 1 || (request.n ?? 1) > 4) throw failure("一批最多四张");
    const fields = { model: modelId, prompt: request.prompt, aspect_ratio: ratio, quality: quality(request.size) };
    const ref = request.images?.[0];
    const input = ref ? multipart(fields, await referenceBytes(this, ref)) : { body: JSON.stringify(fields), contentType: "application/json" };
    await this.reportProgress?.({ stage: "submitting" });
    const response = await this.tool.fetch(origin + (ref ? "/v1/images/edits" : "/v1/images/generations"), {
      method: "POST", headers: { ...auth, "Content-Type": input.contentType }, body: input.body,
      redirect: "error", signal: this.signal ? AbortSignal.any([this.signal, AbortSignal.timeout(600000)]) : AbortSignal.timeout(600000),
    });
    const result = await readResponse(this, response);
    const output = images(this, result);
    if (output.length) return output;
    const id = result.task_id;
    const address = result.status_url || result.poll_url || result.query_url || response.headers.get("Location");
    if (!id || !address) throw new Error(id ? `ValeClouds 任务 ${id} 已提交但缺少查询地址，请核对原任务` : "ValeClouds 未返回图片或可查询的任务号，请核对原请求");
    const url = queryUrl(address);
    await this.saveTaskData?.({ taskId: id, queryUrl: url });
    await this.reportProgress?.({ stage: "accepted", externalTaskId: id });
    return poll(this, url, id);
  },
  async resumeTask(this: Context, data: ProviderTaskData) {
    if (typeof data.taskId !== "string" || typeof data.queryUrl !== "string") throw new Error("缺少 ValeClouds 原任务信息");
    return poll(this, data.queryUrl, data.taskId);
  },
} satisfies ProviderDefinition<typeof rules>;
