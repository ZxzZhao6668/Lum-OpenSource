import { Router } from "express";
import { once } from "node:events";
import { error } from "@/lib/responseFormat";
import { isLocalWorkspaceRequest } from "@/utils/workspace";
import { findLibTvMedia } from "@/utils/libtv/media";
import { detectMimeType } from "@/utils/media/priceReference";

const maxBytes = 96 * 1024 * 1024;
let transfers = 0;

export default Router().post("/", async (req, res) => {
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  if (!isLocalWorkspaceRequest(req)) return res.status(403).json(error("请从本机 Lum 读取素材。", null, 403));
  const source = typeof req.body?.token === "string" && findLibTvMedia(req.body.token);
  if (!source) return res.status(410).json(error("素材凭据已失效，请重新读取画布。", null, 410));
  if (transfers >= 12) return res.status(429).json(error("正在传输其他素材，请稍后重试。", null, 429));
  transfers++;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, 120000);
  res.once("close", abort);
  try {
    const upstream = await fetch(source.url, { redirect: "error", credentials: "omit", signal: controller.signal });
    if (upstream.status !== 200 || !upstream.body) throw new Error();
    const declared = (upstream.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const length = Number(upstream.headers.get("content-length"));
    if (length > maxBytes) return res.status(413).json(error("素材超过 96 MiB。", null, 413));
    const reader = upstream.body.getReader();
    let size = 0;
    let signature = Buffer.alloc(0);
    let started = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error();
      let bytes: Uint8Array = value;
      if (!started) {
        signature = Buffer.concat([signature, value]);
        if (signature.length < 16) continue;
        // 先确认文件签名；共享容器的音视频用途再参考响应头和文件扩展名。
        let mime = detectMimeType(signature, "");
        if (["video/mp4", "video/webm", "audio/ogg"].includes(mime)) {
          const path = new URL(source.url).pathname.toLowerCase();
          const audioHint = declared.startsWith("audio/") || /\.(m4a|m4b|weba|oga|opus)$/.test(path);
          const videoHint = declared.startsWith("video/") || /\.ogv$/.test(path);
          if (audioHint || videoHint) mime = detectMimeType(signature, audioHint ? "audio/" : "video/");
        }
        if (!mime.startsWith(source.kind + "/")) return res.status(415).json(error("素材内容与节点类型不符。", null, 415));
        res.set("Content-Type", mime);
        started = true;
        bytes = signature;
      }
      if (!res.write(bytes)) await once(res, "drain", { signal: controller.signal });
    }
    if (!started || (length > 0 && !upstream.headers.has("content-encoding") && size !== length)) throw new Error();
    res.end();
  } catch {
    if (!res.destroyed && !res.headersSent) res.status(502).json(error("无法完整读取 LibTV 素材，请重试。", null, 502));
    else if (!res.destroyed) res.destroy();
  } finally {
    clearTimeout(timer);
    res.off("close", abort);
    controller.abort();
    transfers--;
  }
});
