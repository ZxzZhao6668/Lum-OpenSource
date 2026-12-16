import type { Shot, ShotDocument } from "./shotData";
import { directionError, directionKeys, promptSource, shotStamp } from "./shotDirection";

type DirectionBatchEntry = { id: string; version: string; saved: boolean };
export type DirectionBatch = { entries: DirectionBatchEntry[]; notes: string };
export type DirectionBatchMode = "all" | "missing" | "resume";

export function normalizeDirectionBatch(raw: unknown, shots: Shot[]) {
  if (!raw || typeof raw !== "object" || !("entries" in raw) || !Array.isArray(raw.entries)) return;
  const ids = new Set(shots.map(shot => shot.id));
  const entries: DirectionBatchEntry[] = [];
  for (const item of raw.entries.slice(0, shots.length)) {
    if (item && typeof item.version === "string" && item.version.length <= 64 &&
        typeof item.saved === "boolean" && ids.delete(item.id)) {
      entries.push({ id: item.id, version: item.version, saved: item.saved });
    }
  }
  const notes = "notes" in raw && typeof raw.notes === "string" ? raw.notes.slice(0, 1000) : "";
  return entries.length ? { entries, notes } : undefined;
}

// 按镜头身份与内容跟踪本批，单独采用相邻镜头不会让其余草稿失效。
export function batchVersion(shot: Shot, doc: ShotDocument) {
  return shotStamp([shot.id, promptSource(shot, doc), shot.direction, shot.directionDraft,
    directionKeys.filter(key => shot.directionLocks?.includes(key))]);
}

export function batchShots(doc: ShotDocument) {
  const entries = new Map(doc.directionBatch?.entries.map(item => [item.id, item]));
  const ready: Shot[] = [], pending: Shot[] = [];
  if (!entries.size) return { ready, pending, stale: 0 };
  for (const shot of doc.shots) {
    const entry = entries.get(shot.id);
    if (!entry || !shot.description.trim() || entry.version !== batchVersion(shot, doc)) continue;
    if (!entry.saved) pending.push(shot);
    else if (shot.directionDraft && !directionError(shot.directionDraft, shot.duration)) ready.push(shot);
  }
  return { ready, pending, stale: entries.size - ready.length - pending.length };
}
