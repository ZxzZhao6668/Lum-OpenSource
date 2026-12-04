import { concatImagePrompt, concatVideoPrompt, dialogueText, normalizeShotDocument, type ShotDocument } from "@lum/node-shot-script/shotData";
import { resolveTracks, shotConstraint } from "@lum/node-shot-script/shotBlocking";
import { gridFrameBlocking, gridFrames, gridShotDuration, gridTransitionLabel, gridViewLabel } from "@lum/node-shot-script/storyboardGrid";
import { prepareScriptAssets, type AssetEntry } from "./boardAssetCatalog";
import { createBoardShot, isBoardAssetPath, type BoardAsset, type BoardProject, type BoardScene } from "./boardProject";

export type BoardImport = {
  scenes: BoardScene[];
  assets: BoardAsset[];
  assetCatalog?: AssetEntry[];
  script?: { assetCount: number; addedAssets: number; imageAssets: number };
  shortDramaTitle?: string;
};

function sourceTime(milliseconds: number) {
  const minutes = String(Math.floor(milliseconds / 60000)).padStart(2, "0");
  const seconds = ((milliseconds % 60000) / 1000).toFixed(3).padStart(6, "0");
  return `${minutes}:${seconds}`;
}

export function importShortDramaDocument(raw: unknown, source: { sourcePath: string; subtitlePath: string }): BoardImport {
  if (!raw || typeof raw !== "object") throw new Error("短剧拆解结果格式无效");
  const document = raw as Record<string, unknown>;
  if (document.version !== 1 || typeof document.title !== "string" || !document.title.trim()
    || !isBoardAssetPath(document.sourcePath) || !Array.isArray(document.scenes) || !document.scenes.length || document.scenes.length > 100) {
    throw new Error("短剧拆解结果缺少有效的来源或场次");
  }
  if (!isBoardAssetPath(document.subtitlePath) || document.sourcePath !== source.sourcePath || document.subtitlePath !== source.subtitlePath) {
    throw new Error("拆解草稿和当前视频或字幕不一致，请在逐帧拉片节点重新保存");
  }
  let shotCount = 0;
  let previousEndMs = 0;
  const scenes = document.scenes.map((rawScene: unknown): BoardScene => {
    const scene = rawScene as Record<string, unknown> | null;
    if (!scene || typeof scene.name !== "string" || !scene.name.trim() || !Array.isArray(scene.shots)
      || !scene.shots.length || (shotCount += scene.shots.length) > 300) throw new Error("短剧拆解的场次或镜头数量无效");
    const shots = scene.shots.map((rawShot: unknown, index: number) => {
      const item = rawShot as Record<string, unknown> | null;
      if (!item || typeof item.name !== "string" || !item.name.trim() || typeof item.prompt !== "string"
        || (item.dialogue !== undefined && typeof item.dialogue !== "string")) throw new Error("短剧拆解的镜头内容无效");
      const { startMs, endMs } = item;
      if (typeof startMs !== "number" || typeof endMs !== "number" || !Number.isSafeInteger(startMs)
        || !Number.isSafeInteger(endMs) || startMs < previousEndMs || endMs <= startMs || endMs - startMs > 120000) {
        throw new Error(`${item.name}的原片时间范围无效`);
      }
      previousEndMs = endMs;
      const shot = createBoardShot(item.name.trim());
      shot.duration = (endMs - startMs) / 1000;
      shot.prompt = item.prompt.trim();
      const imagePrompt = shot.prompt.split("\n").filter(line => !/^\s*运镜[：:]/.test(line)).join("\n").trim();
      if (imagePrompt) shot.imagePrompt = imagePrompt;
      shot.segments = [{
        id: crypto.randomUUID(), from: 0, to: shot.duration, scene: "", camera: "",
        dialogue: (item.dialogue as string | undefined)?.trim() ?? "",
        cut: index ? "切换" : "起始",
        note: `原片 ${sourceTime(startMs)}–${sourceTime(endMs)}`,
      }];
      return shot;
    });
    return { id: crypto.randomUUID(), name: scene.name.trim(), shots };
  });
  return { scenes, assets: [], shortDramaTitle: document.title.trim() };
}

export function importShotDocument(raw: unknown, project: BoardProject, label: string): BoardImport {
  const doc = normalizeShotDocument(raw);
  if (!doc.shots.length) throw Error("此脚本还没有镜头");
  const { assets, assetCatalog, references, names, addedCount } = prepareScriptAssets(project, doc.assets);
  const result: BoardImport = { scenes: [], assets, assetCatalog,
    script: { assetCount: doc.assets.length, addedAssets: addedCount, imageAssets: references.size } };
  const scriptNames = new Map<string, string>();
  for (const asset of doc.assets) {
    const name = names.get(asset);
    if (name && !scriptNames.has(asset.name)) scriptNames.set(asset.name, name);
  }
  const sortedNames = [...scriptNames.keys()].sort((a, b) => b.length - a.length);
  const rewrite = (value: string) => value.split("@").map((part, index) => {
    if (!index) return part;
    const source = sortedNames.find(name => part.startsWith(name));
    return "@" + (source ? scriptNames.get(source)! + part.slice(source.length) : part);
  }).join("");
  const knownAssets = [...project.assets, ...assets];
  const canonicalNames = [...new Set(names.values())].sort((a, b) => b.length - a.length);
  const referencesByName = new Map([...references.values()].map(asset => [asset.name, asset.id]));

  function importKeyframe(name: string, path: string, mimeType: string) {
    if (!isBoardAssetPath(path) || !/^image\/[a-z0-9.+-]+$/i.test(mimeType)) throw Error("脚本关键帧图片路径或格式无效：" + name);
    const prior = knownAssets.find(asset => asset.kind === "reference" && asset.path === path && asset.name === name && asset.mimeType === mimeType);
    if (prior) return prior.id;
    const asset = { id: crypto.randomUUID(), name, path, mimeType, kind: "reference" as const };
    assets.push(asset);
    knownAssets.push(asset);
    return asset.id;
  }

  let previousScene: string | undefined;
  for (const [index, source] of doc.shots.entries()) {
    const stage = doc.blocking?.shots[source.id];
    const stageScene = doc.blocking?.scenes.find(scene => scene.id === stage?.sceneId);
    if (!result.scenes.length || previousScene !== stageScene?.id) {
      previousScene = stageScene?.id;
      const openingBlocking = importedOpeningBlocking(doc, source.id);
      result.scenes.push({ id: crypto.randomUUID(), name: stageScene?.name || doc.episodeTitle || label, shots: [],
        ...(openingBlocking && { openingBlocking: rewrite(openingBlocking) }) });
    }
    const shot = createBoardShot("镜头 " + (index + 1));
    shot.duration = gridShotDuration(source);
    const blocking = doc.blocking && shotConstraint(doc.blocking, doc.shots, source.id);
    shot.prompt = rewrite([source.videoPrompt.trim() || concatVideoPrompt(source, doc), blocking?.video].filter(Boolean).join("\n"));
    shot.imagePrompt = rewrite([source.imagePrompt.trim() || concatImagePrompt(source, doc), !doc.grid ? blocking?.image : ""].filter(Boolean).join("\n"));
    const description = rewrite(source.description);
    const dialogue = rewrite(dialogueText(source));
    if (doc.grid) {
      const frames = gridFrames(source, doc.grid);
      if (frames.length > 120) throw Error(shot.name + "超过 120 个分镜格，请先在脚本节点精简分段。");
      shot.segments = frames.map((frame, i) => ({
        id: crypto.randomUUID(), from: frame.from, to: frame.to, scene: rewrite(frame.action) || description,
        shotSize: frame.shotSize, camera: [frame.camera || (frame.view !== "main" ? gridViewLabel(frame.view) : ""), frame.movement].filter(Boolean).join(" · "),
        dialogue: i === 0 ? dialogue : "", cut: gridTransitionLabel(frame.transition),
        note: rewrite([frame.focalLength && "焦距 " + frame.focalLength, frame.aperture && "光圈 " + frame.aperture,
          gridFrameBlocking(doc.blocking, doc.shots, source, frame)].filter(Boolean).join(" · ")),
      }));
    } else {
      shot.segments = [{ id: crypto.randomUUID(), from: 0, to: shot.duration, scene: description,
        shotSize: source.shotSize, camera: source.camera, dialogue, cut: "起始" }];
    }
    const referenceText = [shot.prompt, shot.imagePrompt, description, ...shot.segments.flatMap(frame => [frame.scene, frame.note])].join("\n");
    const referencedIds = referenceText.split("@").slice(1).flatMap(part => {
      const name = canonicalNames.find(candidate => part.startsWith(candidate));
      const id = name && referencesByName.get(name);
      return id ? [id] : [];
    });
    shot.refs = [...new Set(referencedIds)];
    if (shot.refs.length > 64) throw Error(shot.name + "超过 64 个引用素材，请先精简脚本引用。");
    if (stage?.startFrame) shot.frames.first = importKeyframe(shot.name + "首帧", stage.startFrame.url, stage.startFrame.mimeType);
    if (stage?.endFrame) shot.frames.last = importKeyframe(shot.name + "尾帧", stage.endFrame.url, stage.endFrame.mimeType);
    result.scenes.at(-1)!.shots.push(shot);
  }
  return result;
}

function importedOpeningBlocking(doc: ShotDocument, shotId: string) {
  // 镜头节点仅在「确认并同步」后将走位写入脚本文档。
  const plan = doc.blocking;
  const scene = plan?.scenes.find(item => item.id === plan.shots[shotId]?.sceneId);
  if (!plan || !scene) return;
  const visible = resolveTracks(plan, doc.shots, shotId).filter(track => track.route.visible);
  if (!visible.length) return;
  const coordinate = ({ x, y }: { x: number; y: number }) => `（${Math.round(x * 10) / 10}，${Math.round(y * 10) / 10}）`;
  return [
    "场地俯视坐标按西到东、北到南各 0 至 100。",
    ...(scene.marks.length ? ["地标：" + scene.marks.map(mark => mark.name + coordinate(mark.at)).join("、") + "。"] : []),
    ...visible.map(({ actor, route, points }) => {
      const facing = scene.actors.find(item => item.id === route.facing)?.name ??
        scene.marks.find(item => item.id === route.facing)?.name ?? route.facing;
      return `${actor.name}位于${coordinate(points[0]!)}${facing ? "，面向" + facing : ""}。`;
    }),
  ].join("\n");
}

export function parseImportedScenes(raw: unknown, assets: BoardAsset[]) {
  if (!raw || typeof raw !== "object" || !("scenes" in raw) || !Array.isArray(raw.scenes) || !raw.scenes.length || raw.scenes.length > 100)
    throw Error("文本模型未返回有效场景");
  let shotCount = 0;
  return raw.scenes.map((scene: unknown): BoardScene => {
    if (!scene || typeof scene !== "object" || !("name" in scene) || typeof scene.name !== "string" || !scene.name.trim()
      || !("shots" in scene) || !Array.isArray(scene.shots) || !scene.shots.length || (shotCount += scene.shots.length) > 300)
      throw Error("模型返回的场景或镜头数量无效");
    return { id: crypto.randomUUID(), name: scene.name.trim(), shots: scene.shots.map((item: unknown) => {
      if (!item || typeof item !== "object" || !("name" in item) || typeof item.name !== "string" || !item.name.trim()
        || !("prompt" in item) || typeof item.prompt !== "string" || !item.prompt.trim() || !("duration" in item)
        || typeof item.duration !== "number" || !Number.isFinite(item.duration) || item.duration <= 0 || item.duration > 60) throw Error("模型返回的镜头名称、时长或提示词无效");
      const shot = createBoardShot(item.name.trim());
      shot.prompt = item.prompt.trim();
      shot.duration = item.duration;
      shot.refs = mentionedBoardAssetIds(shot.prompt, assets);
      return shot;
    }) };
  });
}

export function mentionedBoardAssetIds(text: string, assets: BoardAsset[]) {
  const names = new Map<string, BoardAsset[]>();
  for (const asset of assets) names.set(asset.name, [...(names.get(asset.name) ?? []), asset]);
  const matches = [...names.keys()].filter(Boolean).sort((a,b) => b.length - a.length);
  const selected = new Set<string>();
  for (const part of text.split("@").slice(1)) {
    const name = matches.find(n => part.startsWith(n));
    const items = name && names.get(name);
    if (items && items.length === 1) selected.add(items[0]!.id);
  }
  return [...selected];
}
