import { nodeTools, z } from "@lum/nodes-scaffold/runtime";
import { episodeDesignPrompt, episodeSeconds, type ScriptDocument } from "@lum/node-shared/scriptDocument";
import { adoptDraft, draftSchema, extractAssets, restoreVersion, saveDraft, setPlan, snapshotEpisode, studioSource } from "./studio";

const episodeId = z.string().min(1);
const seconds = z.number().int().min(1).max(3600);

export function registerStudioTools(read: () => ScriptDocument, save: () => Promise<void>) {
  function getEpisode(id: string) {
    const document = read();
    const episode = document.episodes.find(item => item.id === id);
    if (!episode) throw new Error("找不到本集，请用 getScript 读取最新集 ID。");
    return { document, episode };
  }
  nodeTools.register({
    name: "setScriptPlan",
    description: "修改全剧计划集数 episodes、默认每集分钟数 episodeMinutes 或指定一集的秒数 durationSeconds（须带 episodeId，传 null 恢复默认）。不增删正文。",
    parameters: z.strictObject({
      episodes: z.number().int().min(1).max(100).optional(), episodeMinutes: z.number().min(1).max(60).optional(),
      episodeId: episodeId.optional(), durationSeconds: seconds.nullable().optional(),
    }),
    async execute(input) {
      const document = read();
      if ((input.durationSeconds === undefined) !== (input.episodeId === undefined)) throw new Error("episodeId 和 durationSeconds 应同时提供。");
      const episode = input.episodeId ? getEpisode(input.episodeId).episode : undefined;
      if (input.episodes !== undefined || input.episodeMinutes !== undefined) {
        setPlan(document, input.episodes ?? document.setup?.episodes ?? Math.min(100, document.episodes.length || 5), input.episodeMinutes ?? document.setup?.episodeMinutes ?? 3);
      } else if (!episode) throw new Error("请指定计划集数、默认时长或单集时长。");
      if (episode) episode.durationSeconds = input.durationSeconds ?? undefined;
      await save();
      return { episodes: document.setup?.episodes, episodeMinutes: document.setup?.episodeMinutes, durationSeconds: episodeSeconds(document, episode) };
    },
  });
  nodeTools.register({
    name: "getEpisodeStudio",
    description: "按 getScript 的 episodeId 读取本集正文、时长、已采用设计、候选稿、来源标记和历史目录。指定 versionId 可读旧稿。",
    parameters: z.strictObject({ episodeId, versionId: z.string().optional() }),
    execute({ episodeId, versionId }) {
      const { document, episode } = getEpisode(episodeId);
      const { versions = [], ...current } = episode;
      const version = versions.find(item => item.id === versionId);
      if (versionId && !version) throw new Error("找不到指定的版本。");
      const source = studioSource(document, episode);
      return {
        ...current, source, seconds: episodeSeconds(document, episode), designActive: !!episodeDesignPrompt(episode),
        draftActive: episode.draft?.source === source, version,
        versions: versions.map(({ id, title, savedAt, content }) => ({ id, title, savedAt, characters: content.length })),
      };
    },
  });
  nodeTools.register({
    name: "saveEpisodeDraft",
    description: "保存编剧设计候选稿，正文不变。用 getEpisodeStudio 的 source；已有候选稿时须附 previousId（draft.id）。protect 强制保留原稿，polish 精修、adapt 改编须传完整 content。beats 按情绪节拍排序。",
    parameters: draftSchema.extend({ episodeId, source: z.string(), previousId: z.string().optional() }),
    async execute({ episodeId, source, previousId, design, content }) {
      const { document, episode } = getEpisode(episodeId);
      const draftId = saveDraft(document, episode, source, previousId, { design, content });
      await save();
      return { episodeId, draftId, adopted: false };
    },
  });
  nodeTools.register({
    name: "adoptEpisodeDraft",
    description: "确认采用指定 draftId 的设计和候选正文，先备份旧版本。仅在用户确定采用后调用。原稿保护模式只采用设计。",
    parameters: z.strictObject({ episodeId, draftId: z.string() }),
    async execute({ episodeId, draftId }) {
      const { document, episode } = getEpisode(episodeId);
      adoptDraft(document, episode, draftId);
      await save();
      return { episodeId, adopted: true };
    },
  });
  nodeTools.register({
    name: "saveEpisodeVersion",
    description: "创建本集当前正文、时长和已采用设计的历史快照。",
    parameters: z.strictObject({ episodeId }),
    async execute({ episodeId }) {
      const versionId = snapshotEpisode(getEpisode(episodeId).episode);
      await save();
      return { episodeId, versionId };
    },
  });
  nodeTools.register({
    name: "restoreEpisodeVersion",
    description: "按历史目录的 versionId 回退本集，先自动保存当前版本。source 取自 getEpisodeStudio。",
    parameters: z.strictObject({ episodeId, versionId: z.string(), source: z.string() }),
    async execute({ episodeId, versionId, source }) {
      const { document, episode } = getEpisode(episodeId);
      if (source !== studioSource(document, episode)) throw new Error("本集已变更，请重新读取。");
      restoreVersion(episode, versionId);
      await save();
      return { episodeId, restored: versionId };
    },
  });
  nodeTools.register({
    name: "extractEpisodeAssets",
    description: "把本集已采用设计中的人物、场景和道具追加到对应清单，保留同名已有条目。不会自动出图。",
    parameters: z.strictObject({ episodeId }),
    async execute({ episodeId }) {
      const { document, episode } = getEpisode(episodeId);
      const added = extractAssets(document, episode);
      if (added.length) await save();
      return { added };
    },
  });
}
