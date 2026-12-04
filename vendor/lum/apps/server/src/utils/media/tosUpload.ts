import { createHash, createHmac } from "node:crypto";
import type { LocalEnhancementSource } from "./enhancementFiles";
import { tosSettingsSchema, type TosSettings } from "./tosSettings";

type TosVideoSource = Pick<LocalEnhancementSource, "metadata" | "upload">;

const videoExtensions = new Map([
  ["video/mp4", "mp4"],
  ["video/quicktime", "mov"],
  ["video/webm", "webm"],
]);

function encodeTosComponent(text: string) {
  return encodeURIComponent(text).replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
}

// 火山 TOS V4 预签名规则：https://docs.volcengine.com/docs/torch-object-storage/url-contains-a-signature?lang=zh
function signTosObject(settings: TosSettings, key: string, method: "PUT" | "GET", now: Date) {
  const host = `${settings.bucket}.tos-${settings.region}.volces.com`;
  const path = "/" + key.split("/").map(encodeTosComponent).join("/");
  const timestamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const date = timestamp.slice(0, 8);
  const algorithm = "TOS4-HMAC-SHA256";
  const scope = `${date}/${settings.region}/tos/request`;
  const signedHeaders = method === "PUT" ? "host;x-tos-acl" : "host";
  const headers = method === "PUT" ? `host:${host}\nx-tos-acl:private\n` : `host:${host}\n`;
  const query = [
    `X-Tos-Algorithm=${algorithm}`,
    `X-Tos-Credential=${encodeTosComponent(`${settings.accessKeyId}/${scope}`)}`,
    `X-Tos-Date=${timestamp}`,
    `X-Tos-Expires=${method === "PUT" ? 3600 : 86400}`,
    `X-Tos-SignedHeaders=${encodeTosComponent(signedHeaders)}`,
  ].join("&");
  const canonical = [method, path, query, headers, signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = [algorithm, timestamp, scope, createHash("sha256").update(canonical).digest("hex")].join("\n");
  let signingKey: Buffer = Buffer.from(settings.secretAccessKey);
  for (const part of [date, settings.region, "tos", "request"]) {
    signingKey = createHmac("sha256", signingKey).update(part).digest();
  }
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  return `https://${host}${path}?${query}&X-Tos-Signature=${signature}`;
}

export async function uploadTosVideo(settings: TosSettings, source: TosVideoSource, signal?: AbortSignal): Promise<string> {
  function checkCancellation() {
    if (signal?.aborted) throw new DOMException("TOS 原片上传已取消", "AbortError");
  }
  checkCancellation();
  const parsed = tosSettingsSchema.safeParse(settings);
  if (!parsed.success) throw new Error("请检查火山引擎 TOS 的地域、存储桶、目录和密钥配置");
  const { sha256, mimeType } = source.metadata;
  const extension = videoExtensions.get(mimeType);
  if (!extension || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error("TOS 上传需要已校验的原片格式和内容摘要");
  const key = [parsed.data.prefix, `${sha256}.${extension}`].filter(Boolean).join("/");
  try {
    await source.upload(signTosObject(parsed.data, key, "PUT", new Date()), undefined, "private");
  } catch (error) {
    checkCancellation();
    const status = error instanceof Error && /^增强上传未完成（HTTP (\d{3})）$/.exec(error.message);
    throw new Error(status ? `TOS 原片上传失败（HTTP ${status[1]}），请检查地域、存储桶和写入权限`
      : "TOS 原片上传失败，请检查原片是否已变化、网络连接及存储配置");
  }
  checkCancellation();
  return signTosObject(parsed.data, key, "GET", new Date());
}
