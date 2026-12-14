import axios from "axios";
import type { ProjectProgress } from "@lum/server/agent/projectProgress";
import type useWorkspaceFiles from "@/lib/workspaceFiles";
import type { TextSnapshot } from "@/lib/workspaceFiles";
import { applyStoryboardOperations, prepareStoryboardOperations } from "./boardAgentOperations";
import { agentShotBoundaries, describeStoryboardAgentAssets, storyboardAgentAssets } from "./boardAgentStoryboard";
import type { BoardEpisode, BoardProject, BoardScene, BoardShot } from "./boardProject";
import type { BoardCrewDraft, BoardCrewItem } from "./boardCrewWorkflow";

type Files = ReturnType<typeof useWorkspaceFiles>;
export type CrewRow = {
  id: string; title: string; action: "insert" | "edit"; before?: string; after: string;
  review: BoardCrewItem["review"]; note: string; applied?: boolean; insertedShotId?: string;
};
export type CrewRecord = {
  version: 1; sceneName: string; progress: ProjectProgress;
  baseline?: string; draft?: BoardCrewDraft; rows: CrewRow[];
};

export function crewSource(project: BoardProject, scene: BoardScene, style = project.stylePrompt) {
  const options = storyboardAgentAssets(project);
  const selectable = new Set(options.map(asset => asset.id));
  const attached = new Set(scene.shots.flatMap(shot => [...shot.refs, shot.frames.first, shot.frames.last]).filter(Boolean));
  const supplied = [...options, ...project.assets.filter(asset => attached.has(asset.id) && !selectable.has(asset.id))];
  const assets = describeStoryboardAgentAssets(project, supplied).map(({ kind, ...asset }) => ({
    ...asset, category: kind ?? "reference", referenceOnly: !selectable.has(asset.id) || undefined,
  }));
  const input = {
    id: scene.id, name: scene.name, openingBlocking: scene.openingBlocking, style, ratio: project.ratio,
    shots: scene.shots.map(shot => ({
      id: shot.id, name: shot.name, duration: shot.duration, prompt: shot.prompt, imagePrompt: shot.imagePrompt,
      assetIds: shot.refs, frameAssetIds: { ...shot.frames }, boundaries: agentShotBoundaries(shot),
      segments: shot.segments.map(({ from, to, scene, shotSize, camera, dialogue, cut, note }) =>
        ({ from, to, scene, shotSize, camera, dialogue, cut, note })),
    })),
  };
  // 生成记录等状态更新不会让建议失效。提示词、时序和引用版本仍参与校验。
  const signature = JSON.stringify([input, scene.transition, supplied.map(({ id, path }) => [id, path]), assets]);
  return { scene: input, assets, signature };
}

export async function crewFingerprint(signature: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(signature));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function shotDescription(project: BoardProject, shot: BoardShot) {
  const refs = shot.refs.map(id => project.assets.find(item => item.id === id)?.name ?? id);
  return [shot.name + " · " + shot.duration + " 秒", shot.prompt && "视频运动提示词\n" + shot.prompt,
    shot.imagePrompt && "分镜图提示词\n" + shot.imagePrompt,
    refs.length && "引用素材\n" + refs.join("、"),
    ...shot.segments.map(frame => [frame.from + "–" + frame.to + " 秒",
      frame.shotSize, frame.scene, frame.camera && "运镜 " + frame.camera, frame.dialogue && "台词 " + frame.dialogue,
      frame.cut && "切换 " + frame.cut, frame.note].filter(Boolean).join("\n")),
  ].filter(Boolean).join("\n\n");
}

function prepareCrewActions(project: BoardProject, episode: BoardEpisode, sceneId: string, items: BoardCrewItem[]) {
  const actions = items.map(({ action }) => {
    if (action.type === "editShot") return { type: action.type, shotId: action.shotId, patch: action.patch };
    if (action.type === "insertShots" && action.shots.length === 1) return { type: action.type, sceneId, shots: action.shots };
    throw new Error("剧组建议包含不支持的分镜操作");
  });
  return prepareStoryboardOperations(project, episode, JSON.stringify({ actions }), sceneId);
}

export function crewRows(project: BoardProject, episode: BoardEpisode, scene: BoardScene, draft: BoardCrewDraft): CrewRow[] {
  return draft.items.map(item => {
    const edit = item.action.type === "editShot" ? item.action : undefined;
    const before = edit ? scene.shots.find(shot => shot.id === edit.shotId) : undefined;
    const title = before ? `${String(scene.shots.indexOf(before) + 1).padStart(2, "0")} 镜 · ${before.name}` : "新镜头";
    const row: CrewRow = { id: item.id, title, action: edit ? "edit" : "insert", before: before && shotDescription(project, before),
      after: "", review: item.review, note: item.note };
    try {
      const result = prepareCrewActions(project, episode, scene.id, [item]);
      const shots = result.scenes.find(entry => entry.id === scene.id)?.shots;
      const after = edit ? shots?.find(shot => shot.id === edit.shotId) : shots?.at(-1);
      if (!after || !result.reports.length) throw new Error("本条建议没有可应用的变化");
      if (!edit) row.title = after.name;
      row.after = shotDescription(project, after);
    } catch (cause) {
      row.review = "blocked";
      row.note = [row.note, cause instanceof Error ? cause.message : "分镜建议格式无法校验"].filter(Boolean).join("\n");
    }
    return row;
  });
}

export function applyCrewSelection(project: BoardProject, episode: BoardEpisode, scene: BoardScene, items: BoardCrewItem[], rows: CrewRow[]) {
  const result = prepareCrewActions(project, episode, scene.id, items);
  const next = result.scenes.find(item => item.id === scene.id);
  if (!next || !result.reports.length) throw new Error("所选建议没有可应用的变化");
  const known = new Set(scene.shots.map(shot => shot.id));
  const added = next.shots.filter(shot => !known.has(shot.id));
  const inserts = items.filter(item => item.action.type === "insertShots");
  if (inserts.length !== added.length) throw new Error("新增镜头的数量和所选建议不一致");
  const insertedIds = new Map(inserts.map((item, index) => [item.id, added[index]!.id]));
  const order = rows.flatMap(row => insertedIds.get(row.id) ?? row.insertedShotId ?? []);
  const shots = new Map(next.shots.map(shot => [shot.id, shot]));
  const tail = order.map(id => shots.get(id));
  if (tail.some(shot => !shot) || new Set(order).size !== order.length) throw new Error("已新增的镜头有变动，请重新协同");
  const ordered = new Set(order);
  next.shots = [...next.shots.filter(shot => !ordered.has(shot.id)), ...tail as BoardShot[]];
  const previous = scene.shots.map(shot => ({ ...shot }));
  const applied = JSON.parse(JSON.stringify(next.shots)) as BoardShot[];
  applyStoryboardOperations(episode, result.scenes);
  return { insertedIds, rollback: () => {
    const originals = new Map(previous.map(shot => [shot.id, shot]));
    const targets = new Map(applied.map(shot => [shot.id, shot]));
    // 保存期间若镜头又被手动编辑，只撤回仍等于本次写入的字段。
    const kept = scene.shots.filter(shot => {
      const target = targets.get(shot.id);
      if (!target) return true;
      const original = originals.get(shot.id);
      if (!original) return JSON.stringify(shot) !== JSON.stringify(target);
      const editable = ["name", "prompt", "duration", "segments", "refs", "pace"] as const;
      for (const field of editable) {
        if (JSON.stringify(original[field]) !== JSON.stringify(target[field]) && JSON.stringify(shot[field]) === JSON.stringify(target[field])) {
          Object.assign(shot, { [field]: original[field] });
        }
      }
      return true;
    });
    // 恢复本次新增排序之前的顺序，同时保留保存期间用户另行新增或移动的镜头。
    const originalOrder = applied.filter(shot => originals.has(shot.id)).map(shot => shot.id);
    const currentOrder = kept.filter(shot => originals.has(shot.id)).map(shot => shot.id);
    if (JSON.stringify(currentOrder) === JSON.stringify(originalOrder)) {
      const byId = new Map(kept.map(shot => [shot.id, shot]));
      const restored = previous.map(shot => byId.get(shot.id)!);
      scene.shots = kept.map(shot => originals.has(shot.id) ? restored.shift()! : shot);
    } else scene.shots = kept;
  } };
}

export function boardCrewStorage(files: Files, workId: string) {
  const directory = "assets/storyboardCrew";
  const snapshots = new Map<string, Pick<TextSnapshot, "encoding" | "revision">>();
  const pathFor = (key: string) => `${directory}/${encodeURIComponent(workId)}-${encodeURIComponent(key)}.json`;
  async function read(key: string) {
    let snapshot: TextSnapshot;
    try { snapshot = await files.readTextSnapshot(pathFor(key), { maxBytes: 2 * 1024 * 1024 }); }
    catch (cause) {
      if (axios.isAxiosError(cause) && cause.response?.status === 404) return;
      throw cause;
    }
    const record = JSON.parse(snapshot.text) as CrewRecord | null;
    if (record?.version !== 1 || typeof record.sceneName !== "string" || !Array.isArray(record.rows) || record.rows.length > 24 ||
        !record.rows.every(row => row && typeof row.id === "string" && ["pass", "warning", "blocked"].includes(row.review)) ||
        !Array.isArray(record.progress?.steps) || record.progress.steps.length !== 5 ||
        !record.progress.steps.every(step => step && ["pending", "inProgress", "completed", "blocked"].includes(step.status)) ||
        (record.rows.length > 0 && (!Array.isArray(record.draft?.items) || record.draft.items.length !== record.rows.length ||
          !record.draft.items.every(item => item && typeof item.id === "string" &&
            (item.action?.type === "editShot" || item.action?.type === "insertShots" && Array.isArray(item.action.shots)))))) {
      throw new Error("无法读取剧组协同记录");
    }
    snapshots.set(key, { encoding: snapshot.encoding, revision: snapshot.revision });
    return record;
  }
  async function write(key: string, record: CrewRecord) {
    const path = pathFor(key);
    const text = JSON.stringify(record);
    const snapshot = snapshots.get(key);
    if (snapshot) {
      const revision = await files.writeTextSnapshot(path, text, snapshot);
      snapshots.set(key, { encoding: snapshot.encoding, revision });
      return;
    }
    for (const folder of ["assets", directory]) {
      await files.mkdir(folder).catch(cause => {
        if (cause.response?.data?.data?.code !== "EEXIST") throw cause;
      });
    }
    await files.write(path, text, true);
    const created = await files.readTextSnapshot(path, { maxBytes: 2 * 1024 * 1024 });
    if (created.text !== text) throw new Error("剧组协同记录已在另一窗口修改");
    snapshots.set(key, { encoding: created.encoding, revision: created.revision });
  }
  return { read, write };
}
