import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { readFile, rm, writeAtomic } from "@lum/file";
import { z } from "zod";
import conf from "@/utils/conf";

const region = z.enum(["cn-beijing", "cn-guangzhou", "cn-shanghai", "cn-hongkong", "ap-southeast-1", "ap-southeast-3"]);
const bucket = z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, "TOS 桶名应为 3–63 位小写字母、数字或短横线，且不能以短横线开头或结尾");
const prefix = z.string().max(1024).transform(value => value.replace(/^\/+|\/+$/g, "")).refine(value =>
  value.isWellFormed() && Buffer.byteLength(value) <= 954 && !/[\\\x00-\x1f\x7f]/.test(value) &&
  (!value || value.split("/").every(part => part && part !== "." && part !== "..")), "TOS 目录前缀无效");
const accessKeyId = z.string().max(512).regex(/^[A-Za-z0-9_-]+$/, "TOS Access Key ID 格式无效");
const secretAccessKey = z.string().max(1024).regex(/^[\x21-\x7e]+$/, "TOS Secret Access Key 格式无效");
const destination = z.object({ region, bucket, prefix });
export const tosSettingsSchema = destination.extend({ accessKeyId, secretAccessKey });
export type TosSettings = z.infer<typeof tosSettingsSchema>;

const edit = destination.extend({ accessKeyId: accessKeyId.optional(), secretAccessKey: secretAccessKey.optional() }).strict();
const inputSchema = z.union([z.strictObject({ clear: z.literal(true) }), edit]);
const stored = destination.extend({ keyId: z.uuid(), sealed: z.base64().min(40) });
type Stored = z.infer<typeof stored>;
const file = join(dirname(conf.path), "tosStorage.json");
const service = "Lum.TOS";
let saveQueue = Promise.resolve();

function unavailable() {
  return Object.assign(new Error("无法读取 TOS 配置或系统凭据库，请解锁本机凭据库或重新填写密钥"), { status: 503 });
}

async function readRecord(allowInvalid = false) {
  const json = await readFile(file, "utf8").catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "ENOENT") throw err;
    return undefined;
  });
  if (json === undefined) return;
  try { return stored.parse(JSON.parse(json)); }
  catch {
    if (!allowInvalid) throw unavailable();
  }
}

function publicSettings(record?: Stored) {
  return { region: record?.region ?? "", bucket: record?.bucket ?? "", prefix: record?.prefix ?? "", configured: !!record };
}

export async function getPublicTosSettings() {
  return publicSettings(await readRecord(true));
}

async function vaultKey(name: string, create: boolean) {
  try {
    const location = { service, name };
    const saved = await Bun.secrets.get(location);
    const existing = saved && Buffer.from(saved, "base64");
    if (existing && existing.length === 32) return existing;
    if (create) {
      const key = randomBytes(32);
      await Bun.secrets.set({ ...location, value: key.toString("base64") });
      return key;
    }
  } catch { /* 系统凭据库异常统一脱敏 */ }
  throw unavailable();
}

function binding({ region, bucket, prefix }: z.infer<typeof destination>) {
  return Buffer.from(JSON.stringify([region, bucket, prefix]));
}

async function openSettings(record: Stored) {
  try {
    const packed = Buffer.from(record.sealed, "base64");
    const cipher = createDecipheriv("aes-256-gcm", await vaultKey(record.keyId, false), packed.subarray(0, 12));
    cipher.setAAD(binding(record));
    cipher.setAuthTag(packed.subarray(12, 28));
    const plain = Buffer.concat([cipher.update(packed.subarray(28)), cipher.final()]);
    return tosSettingsSchema.parse({ ...JSON.parse(plain.toString("utf8")), ...destination.parse(record) });
  } catch { throw unavailable(); }
}

export async function getTosSettings(): Promise<TosSettings | undefined> {
  const record = await readRecord();
  return record && openSettings(record);
}

async function save(input: z.infer<typeof inputSchema>) {
  const previous = await readRecord("clear" in input || !!(input.accessKeyId && input.secretAccessKey));
  if ("clear" in input) {
    await rm(file, { force: true });
    // 密文已移除。系统凭据库中仅有随机包装密钥，清理失败无需恢复已经清除的配置。
    if (previous) await Bun.secrets.delete({ service, name: previous.keyId }).catch(() => {});
    return publicSettings();
  }

  const retained = previous && (!input.accessKeyId || !input.secretAccessKey) ? await openSettings(previous) : undefined;
  const credentials = { accessKeyId: input.accessKeyId ?? retained?.accessKeyId, secretAccessKey: input.secretAccessKey ?? retained?.secretAccessKey };
  if (!credentials.accessKeyId || !credentials.secretAccessKey) throw Object.assign(new Error("首次配置须填写 TOS Access Key ID 和 Secret Access Key"), { status: 400 });
  const target = destination.parse(input);
  const keyId = previous?.keyId ?? randomUUID();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await vaultKey(keyId, true), iv);
  cipher.setAAD(binding(target));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(credentials), "utf8"), cipher.final()]);
  const sealed = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
  const record = { ...target, keyId, sealed };
  try { await writeAtomic(file, JSON.stringify(record), { mode: 0o600 }); }
  catch (err) {
    if (!previous) await Bun.secrets.delete({ service, name: keyId }).catch(() => {});
    throw err;
  }
  return publicSettings(record);
}

export function saveTosSettings(body: unknown) {
  const result = inputSchema.safeParse(body);
  if (!result.success) throw Object.assign(new Error("TOS 配置格式无效，请检查地域、桶名、目录前缀和密钥"), { status: 400 });
  const saving = saveQueue.then(() => save(result.data));
  saveQueue = saving.then(() => {}, () => {});
  return saving;
}
