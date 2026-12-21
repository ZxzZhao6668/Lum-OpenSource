import { concatImagePrompt, concatVideoPrompt, dialogueText, mentionedAssets, normalizeShotDocument, type ShotDocument } from "@lum/node-shot-script/shotData";
import { resolveTracks, shotConstraint } from "@lum/node-shot-script/shotBlocking";
import { directionError, directionText, promptSource, shotStamp, type ShotDirection } from "@lum/node-shot-script/shotDirection";
import type { SceneDirecting } from "@lum/node-shared/sceneDirector";
import type { BoardFrame } from "./boardTimelineModel";
import { gridFrameBlocking, gridFrames, gridShotDuration, gridTransitionLabel, gridViewLabel } from "@lum/node-shot-script/storyboardGrid";
import { createAssetFamily, prepareScriptAssets, type AssetEntry, type AssetRecord } from "./boardAssetCatalog";
import { createBoardShot, isBoardAssetPath, type BoardAsset, type BoardProject, type BoardScene } from "./boardProject";
import { originalBoardFrames, originalClipIdentity, originalShotTemplates } from "./boardOriginalFrames";
import { makeScriptSource } from "./boardScriptSync";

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

// 默认提示词已包含导演设计，自填提示词只补充尚未写入的内容。
function withDirection(prompt: string, direction: string) {
  if (!direction || prompt.includes(direction)) return prompt;
  const existing = new Set(prompt.split("\n").map(line => line.trim()));
  const extra = direction.split("\n").filter(line => line.trim() && !existing.has(line.trim()));
  return [prompt, ...extra].filter(Boolean).join("\n");
}

// 原稿与分镜格已有时间轴。保留它们的边界并按动作节拍细分，台词和转场只在原格起点出现一次。
function importDirectionBeats(frames: BoardFrame[], direction: ShotDirection, duration: number, name: string, rewrite: (text: string) => string) {
  if (!direction.beats.length) return frames;
  const issue = directionError(direction, duration);
  if (issue) throw Error(name + " 的导演节拍无效，" + issue + "。请在脚本节点校正后再同步。");
  const result: BoardFrame[] = [];
  let beatIndex = 0;
  for (const frame of frames) {
    let from = frame.from;
    while (from < frame.to) {
      const beat = direction.beats[beatIndex];
      if (!beat) throw Error(name + " 的导演节拍没有覆盖原有分段。");
      const beatEnd = beatIndex === direction.beats.length - 1 ? duration : beat.to;
      const to = Math.min(frame.to, beatEnd);
      if (to <= from) throw Error(name + " 的导演节拍出现空段，请在脚本节点校正。");
      const opening = from === frame.from;
      const note = withDirection(frame.note ?? "", beat.sound.trim() ? "节拍声音：" + rewrite(beat.sound) : "");
      result.push({
        ...frame, from, to,
        ...(opening ? {} : { id: crypto.randomUUID(), dialogue: "", cut: "延续" }),
        scene: withDirection(frame.scene, rewrite(beat.acting)),
        camera: withDirection(frame.camera, rewrite(beat.camera)),
        ...(note && { note }),
      });
      if (result.length > 120) throw Error(name + " 的原分段与导演节拍合并后超过 120 格，请在脚本节点精简。");
      if (to === beatEnd) beatIndex++;
      from = to;
    }
  }
  return result;
}

export function importShotDocument(raw: unknown, project: BoardProject, label: string, origin?: { canvasPath: string; nodeId: string }): BoardImport {
  const doc = normalizeShotDocument(raw);
  if (!doc.shots.length) throw Error("此脚本还没有镜头");
  const templates = originalShotTemplates(doc);
  const removed = new Set(doc.writingSync?.removed?.map(shot => shot.id));
  // 写作设定可能跨越全剧。按本集镜头的资产表、场次和明确的 @ 引用收集，其余由「同步资产中心」单独添加。
  const inUse = new Map<string, string[]>();
  if (doc.writingSync) {
    for (const shot of doc.shots) {
      if (removed.has(shot.id)) continue;
      const assigned = [...(shot.originalAssets ?? [])];
      if (shot.originalScene && doc.assets.some(asset => asset.kind === "scene" && asset.name === shot.originalScene)) {
        assigned.push(shot.originalScene);
      }
      const text = [shot.description, shot.videoPrompt, shot.imagePrompt, directionText(shot.direction), dialogueText(shot)].join("\n");
      inUse.set(shot.id, mentionedAssets(text, doc.assets, assigned).map(asset => asset.name));
    }
  }
  const used = new Set([...inUse.values()].flat());
  const catalog = doc.writingSync ? doc.assets.filter(asset => used.has(asset.name)) : doc.assets;
  const { assets, assetCatalog, references, names, addedCount } = prepareScriptAssets(project, catalog);
  const script = { assetCount: catalog.length, addedAssets: addedCount, imageAssets: references.size };
  const result: BoardImport = { scenes: [], assets, assetCatalog, script };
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
  const sceneNames = new Set(catalog.filter(asset => asset.kind === "scene").map(asset => names.get(asset)!));
  const countedImages = new Set(referencesByName.keys());

  // 调度按来源镜头独立存版。即使两个镜头共用底图，也不能相互改写人物走位。
  function importDirecting(plan: SceneDirecting, shotKey: string, name: string) {
    if (!isBoardAssetPath(plan.image.path)) throw Error("脚本调度原图路径无效：" + name);
    const key = JSON.stringify([origin?.canvasPath, origin?.nodeId ?? label, shotKey]);
    const stamp = shotStamp([plan]);
    if (!sceneNames.has(name)) { sceneNames.add(name); script.assetCount++; }
    if (!countedImages.has(name)) { countedImages.add(name); script.imageAssets++; }
    let entry = assetCatalog.find(item => item.kind === "scene" && item.name === name);
    if (!entry) {
      const family = createAssetFamily("scene", name);
      entry = family[0]!;
      assetCatalog.push(...family);
      script.addedAssets++;
    }
    const existing = entry.records.find(record => record.scriptDirecting?.key === key && record.scriptDirecting.stamp === stamp &&
      record.directing && record.image?.path === plan.image.path && record.image.mimeType === plan.image.mimeType);
    const prior = existing && knownAssets.find(asset => asset.id === existing.ids[0]);
    if (prior) return prior;
    const asset: BoardAsset = { ...plan.image, id: crypto.randomUUID(), name, kind: "scene" };
    const record: AssetRecord = { id: crypto.randomUUID(), at: "", state: "ready", prompt: entry.prompt,
      image: { ...plan.image }, ids: [asset.id], directing: plan, scriptDirecting: { key, stamp } };
    // 预览时不能改写原项目的记录或切换用户已采用的版本。
    assetCatalog[assetCatalog.indexOf(entry)] = { ...entry, records: [record, ...entry.records], adopted: entry.adopted ?? record.id };
    assets.push(asset);
    knownAssets.push(asset);
    return asset;
  }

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
    // 写作已撤下的镜头仅保留在原有节点和已导入的集，不再向新集追加。
    if (removed.has(source.id)) continue;
    if (source.promptSource && (source.imagePrompt || source.videoPrompt) && source.promptSource !== promptSource(source,doc)) {
      throw Error("第 " + (index+1) + " 镜已改稿，请在脚本的「合成提示词」中重新合成或核对后沿用。");
    }
    const stage = doc.blocking?.shots[source.id];
    const stageScene = doc.blocking?.scenes.find(scene => scene.id === stage?.sceneId);
    const clip = doc.mode === "original" ? originalClipIdentity(source) : undefined;
    // 旧稿沿用首次绑定的来源键。新稿用节点的稳定 ID，避免插镜后仅按 CLIP 编号套用素材。
    const key = doc.writingSync ? doc.writingSync.legacyKeys?.[source.id] ?? source.id : clip?.key ?? source.id;
    const template = doc.writingSync ? templates.get(source.id) : clip && templates.get(clip.key);
    const sourceScene = source.originalScene || template?.originalScene;
    const sceneKey = stageScene?.id ?? sourceScene;
    if (!result.scenes.length || previousScene !== sceneKey) {
      previousScene = sceneKey;
      const openingBlocking = importedOpeningBlocking(doc, source.id);
      result.scenes.push({ id: crypto.randomUUID(), name: stageScene?.name || sourceScene || doc.episodeTitle || label, shots: [],
        ...(openingBlocking && { openingBlocking: rewrite(openingBlocking) }) });
    }
    const originalFrames = doc.mode === "original" && !doc.grid ? originalBoardFrames(source, template, rewrite, doc.style) : undefined;
    const shot = createBoardShot(clip?.header ?? "镜头 " + (index + 1));
    shot.duration = gridShotDuration(source);
    // 原图调度由分镜、视频按当前版本和时间读取。静态文本只保留旧俯视走位或反打规则。
    const plan = stage?.directing ? undefined : doc.blocking;
    const blocking = plan && shotConstraint(plan, doc.shots, source.id);
    const videoPrompt = originalFrames && template?.videoPrompt === source.videoPrompt ? doc.style
      : source.videoPrompt.trim() || concatVideoPrompt(source, doc);
    const imagePrompt = originalFrames && template?.imagePrompt === source.imagePrompt ? doc.style
      : source.imagePrompt.trim() || concatImagePrompt(source, doc);
    const direction = source.direction;
    shot.prompt = rewrite([withDirection(videoPrompt, directionText(direction)), blocking?.video].filter(Boolean).join("\n"));
    shot.imagePrompt = rewrite([withDirection(imagePrompt, directionText(direction, true)), !doc.grid ? blocking?.image : ""].filter(Boolean).join("\n"));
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
          gridFrameBlocking(plan, doc.shots, source, frame)].filter(Boolean).join(" · ")),
      }));
    } else if (originalFrames) {
      shot.segments = originalFrames;
    } else {
      const note = rewrite([source.lens && "镜头参数：" + source.lens, source.lighting && "光影：" + source.lighting,
        source.sound && "声音设计：" + source.sound].filter(Boolean).join("\n"));
      shot.segments = [{ id: crypto.randomUUID(), from: 0, to: shot.duration, scene: description,
        shotSize: source.shotSize, camera: source.camera, dialogue, cut: "起始", ...(note && { note }) }];
    }
    // 原稿自动提取的节拍已在原格内，避免把画面、声音和运镜写两遍。手改节拍仍可细分时间轴。
    const originalBeats = originalFrames && template?.direction && JSON.stringify(direction?.beats) === JSON.stringify(template.direction.beats);
    if (direction && !originalBeats) shot.segments = importDirectionBeats(shot.segments, direction, shot.duration, shot.name, rewrite);
    const referenceText = [shot.prompt, shot.imagePrompt, description, ...shot.segments.flatMap(frame => [frame.scene, frame.camera, frame.dialogue, frame.note])].join("\n");
    const linkedNames = new Set((inUse.get(source.id) ?? source.originalAssets ?? []).map(name => scriptNames.get(name) ?? name));
    for (const part of referenceText.split("@").slice(1)) {
      const name = canonicalNames.find(candidate => part.startsWith(candidate));
      if (name) linkedNames.add(name);
    }
    let plate: BoardAsset | undefined;
    if (stage?.directing) {
      const scene = [sourceScene, stageScene?.name].map(name => name && (scriptNames.get(name) ?? name))
        .find(name => name && sceneNames.has(name)) ?? [...linkedNames].find(name => sceneNames.has(name));
      const name = scene || (stageScene?.name || sourceScene || shot.name + " 调度").replaceAll("@", "").trim() || "场景调度";
      plate = importDirecting(stage.directing, key, name);
      shot.directedAsset = plate.id;
      linkedNames.add(plate.name);
    }
    if (linkedNames.size) shot.scriptAssets = [...linkedNames];
    shot.refs = [...new Set([...linkedNames].flatMap(name => {
      const id = plate?.name === name ? plate.id : referencesByName.get(name);
      return id ? [id] : [];
    }))];
    if (shot.refs.length > 64) throw Error(shot.name + "超过 64 个引用素材，请先精简脚本引用。");
    if (stage?.startFrame) shot.frames.first = importKeyframe(shot.name + "首帧", stage.startFrame.url, stage.startFrame.mimeType);
    if (stage?.endFrame) shot.frames.last = importKeyframe(shot.name + "尾帧", stage.endFrame.url, stage.endFrame.mimeType);
    if (origin) {
      shot.scriptSource = makeScriptSource({ canvasPath: origin.canvasPath, nodeId: origin.nodeId }, key, shot);
    }
    result.scenes.at(-1)!.shots.push(shot);
  }
  if (!result.scenes.length) throw Error("当前拍摄稿没有可同步的镜头，请检查脚本中保留的旧镜。");
  return result;
}

function importedOpeningBlocking(doc: ShotDocument, shotId: string) {
  // 镜头节点仅在「确认并同步」后将走位写入脚本文档。
  const plan = doc.blocking;
  const scene = plan?.scenes.find(item => item.id === plan.shots[shotId]?.sceneId);
  if (!plan || !scene || plan.shots[shotId]?.directing) return;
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
