import { isIP } from "node:net";
import { z } from "zod";
import { readBounded } from "@/lib/readBounded";
import { t } from "@/lib/i18n";
import conf from "@/utils/conf";

const origin = "https://api.a7w.cn";
const maxResponseBytes = 2 * 1024 * 1024;
export const apiKeySchema = z.string().trim().min(1).max(16384).regex(/^[\x21-\x7e]+$/);
export const modelIdSchema = z.string().trim().min(1).max(512);
export const taskIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

const usageSchema = z.object({
  days: z.number().int().positive(),
  calls: z.number().int().nonnegative(),
  chargedPoints: z.number().nonnegative(),
  refundedPoints: z.number().nonnegative(),
  netPoints: z.number(),
});

const taskSchema = z.object({
  task_id: taskIdSchema,
  model: modelIdSchema,
  status: z.enum(["pending", "processing", "completed", "failed", "cancelled"]),
  created_at: z.iso.datetime({ offset: true }).nullish(),
  completed_at: z.iso.datetime({ offset: true }).nullish(),
  usage: z.object({ points_cost: z.number().nonnegative().nullish() }).nullish(),
  result: z.unknown(),
});

function fail(message: string, status = 502): never {
  throw Object.assign(new Error(message), { status });
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) fail(t`A7W 返回的数据格式无效`);
  return parsed.data;
}

function succeeded<T>(schema: z.ZodType<T>, value: unknown): T {
  return parse(z.object({ code: z.literal(1), data: schema }), value).data;
}

async function readA7w(path: string, apiKey?: string): Promise<unknown> {
  const url = new URL(path, origin);
  if (url.origin !== origin) fail(t`A7W 请求地址无效`);
  const timeout = AbortSignal.timeout(15000);
  const headers = { Accept: "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
  const networkError = () => timeout.aborted
    ? fail(t`A7W 查询超时，请重试`, 504) : fail(t`无法连接到 A7W，请检查网络连接`);
  const response = await fetch(url, { headers, signal: timeout, redirect: "error" }).catch(networkError);
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > maxResponseBytes) {
    void response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) fail(t`A7W 拒绝访问，请核对 API Key 和账号权限`, response.status);
    if (response.status === 404) fail(t`A7W 未找到请求的资源`, 404);
    if (response.status === 429) fail(t`A7W 查询过于频繁，请稍后重试`, 429);
    if (!response.ok) fail(t`A7W 查询失败（HTTP ${response.status}）`);
    fail(t`A7W 返回的数据为空或超过大小限制`);
  }
  const bytes = await readBounded(response.body, maxResponseBytes, "").catch(error => {
    if (error?.status === 413) fail(t`A7W 返回的数据为空或超过大小限制`);
    return networkError();
  });
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { return fail(t`A7W 返回的数据格式无效`); }
}

export function savedApiKey() {
  const configs = conf.get("settings", {}).mediaProviderConfigs as Record<string, { apiKey?: unknown }> | undefined;
  return apiKeySchema.safeParse(configs?.a7w?.apiKey).data;
}

function accountData<T>(schema: z.ZodType<T>, value: unknown): T {
  // ACT: A7W 账单服务线上直接返回字段，文档中的开放 API 版本带 code/data。
  const envelope = z.object({ code: z.unknown() }).safeParse(value).data;
  return envelope?.code === undefined ? parse(schema, value) : succeeded(schema, value);
}

export async function verify(apiKey: string) {
  const result = accountData(z.object({ available_points: z.number() }), await readA7w("/api/v1/user/balance", apiKey));
  return { balance: result.available_points };
}

export async function overview(days: 1 | 7 | 30) {
  const apiKey = savedApiKey();
  if (!apiKey) return { bound: false, balance: null, usage: null, usageUnavailable: false };
  // A7W 的 /api/v1/user/usage 属于上游账号；自有账单使用站内 /user/usage。
  const [account, statistics] = await Promise.allSettled([
    verify(apiKey),
    readA7w(`/user/usage?days=${days}`, apiKey).then(value => accountData(usageSchema, value)),
  ]);
  if (account.status === "rejected") throw account.reason;
  const usage = statistics.status === "fulfilled" && statistics.value.days === days ? statistics.value : null;
  return { bound: true, balance: account.value.balance, usage, usageUnavailable: usage === null };
}

export async function models() {
  const apiKey = savedApiKey();
  if (!apiKey) return { bound: false, models: [] };
  const schema = z.object({
    object: z.literal("list"),
    data: z.array(z.object({ id: modelIdSchema, owned_by: z.string().max(256) })),
  });
  const { data } = parse(schema, await readA7w("/api/v1/models", apiKey));
  return { bound: true, models: data.map(({ id, owned_by }) => ({ id, channel: owned_by })) };
}

export async function price(modelId: string) {
  const query = new URLSearchParams({ type: "model", model: modelId });
  const value = await readA7w(`/api/v1/pricing?${query}`);
  if (z.object({ code: z.literal(0), data: z.null() }).safeParse(value).success) return { modelId, points: null };
  const points = z.number().nonnegative().nullish();
  const schema = z.object({
    code: z.literal(1), currency: z.string(),
    data: z.object({ model: modelIdSchema, available: z.boolean(), points, fixedPoints: points }),
  });
  const result = parse(schema, value);
  if (result.data.model !== modelId) fail(t`A7W 返回的价格与查询模型不一致`);
  return {
    modelId,
    points: result.currency === "points" && result.data.available ? result.data.fixedPoints ?? result.data.points ?? null : null,
  };
}

function resultVideoUrl(result: unknown) {
  const value = z.object({ video_url: z.string().max(8192) }).safeParse(result).data?.video_url;
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || isIP(hostname) || !hostname.includes(".")
    || !z.hostname().safeParse(hostname).success || /\.(?:local|localhost|internal|invalid|test|lan)$/.test(hostname)) return null;
  return url.href;
}

export async function task(taskId: string) {
  const apiKey = savedApiKey();
  if (!apiKey) fail(t`请先绑定 A7W API Key`, 401);
  const value = succeeded(taskSchema, await readA7w(`/api/v1/tasks/${encodeURIComponent(taskId)}`, apiKey));
  if (value.task_id !== taskId) fail(t`A7W 返回的任务与查询 ID 不一致`);
  return {
    taskId, model: value.model, status: value.status, createdAt: value.created_at ?? null,
    completedAt: value.completed_at ?? null, points: value.usage?.points_cost ?? null,
    videoUrl: value.status === "completed" ? resultVideoUrl(value.result) : null,
  };
}
