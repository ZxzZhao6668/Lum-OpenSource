import { randomUUID } from "node:crypto";

type MediaSource = { kind: string; url: string; expires: number };
const sources = new Map<string, MediaSource>();
const ticketLifetime = 30 * 60 * 1000;

export function registerLibTvMedia(kind: string, candidate: unknown): string | undefined {
  if (!["image", "video", "audio"].includes(kind) || typeof candidate !== "string" || candidate.length > 8192) return;
  let url: URL;
  try { url = new URL(candidate); } catch { return; }
  if (url.origin !== "https://libtv-res.liblib.art" || url.username || url.password || url.hash) return;
  const now = Date.now();
  for (const [token, source] of sources) {
    if (source.expires > now && sources.size < 8192) break;
    sources.delete(token);
  }
  const token = randomUUID();
  sources.set(token, { kind, url: url.href, expires: now + ticketLifetime });
  return token;
}

export function findLibTvMedia(token: string) {
  const source = sources.get(token);
  if (source && source.expires > Date.now()) return source;
  sources.delete(token);
}
