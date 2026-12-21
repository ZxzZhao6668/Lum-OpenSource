import type { ShotDialogue } from "./shotData";

// 只把明确的栏目名当作普通标签，否则「悟空：……」会被误认为新栏目。
const fieldNames: [RegExp, string][] = [
  [/^(?:AUDIO_DIALOGUE|声音与(?:台词|对白|对话|表演)(?:描述)?|音效与对白)$/i, "混合音轨"],
  [/^(?:VISUAL_PURPOSE|COMPOSITION_DETAIL|MICRO_EXPRESSION|ACTION_PHYSICS|构图与细节|微表情神态|动作与物理|画面(?:内容|描述|构图|与动作|体现了什么)?|视觉(?:描述|细节)?|动作(?:描述)?|内容|场景(?:描述)?|描述|visuals?|action|description|scene)$/i, "画面"],
  [/^(?:台词|对白|对话|dialog(?:ue)?s?)$/i, "对白"],
  [/^(?:旁白|画外音|独白|narration|voice[ -]?over|V\.?O\.?)$/i, "旁白"],
  [/^(?:景别|镜头景别|shot\s*size|framing)$/i, "景别"],
  [/^(?:CAMERA_SPEC|摄影参数|镜头(?:参数|规格|焦段)?|焦距|焦段|光圈|摄影机|帧率|镜头焦距|lens|focal length|camera settings)$/i, "镜头参数"],
  [/^(?:CAMERA_MOVEMENT|机位(?:与运镜)?|运镜(?:方式|调度)?|镜头(?:运动|调度)|摄影机运动|camera(?: movement| angle)?|angle)$/i, "运镜"],
  [/^(?:LIGHTING_MATERIAL|光线|灯光|光照|光影(?:氛围|与材质(?:细节)?)?|布光|色温|氛围|lighting)$/i, "光影"],
  [/^(?:声音(?:设计)?|音效(?:设计)?|音乐|配乐|环境音|音响|声音与音乐|sound(?: design)?|audio|sfx|music)$/i, "声音"],
  [/^(?:CUT_TIMECODES|ASSETS|关联资产|切镜时码|备注|转场|切换|人物|角色|道具|出场人物|notes?|transition|characters?|props?)$/i, "备注"],
];

export function originalField(line: string) {
  const text = line.trim().replace(/^[-*•](?:\s+|(?=【))/, "").replace(/\*\*([^*\n]+?)\*\*/g, "$1");
  const bracket = /^[【\[]([^】\]]{1,64})[】\]]\s*[:：]?\s*(.*)$/u.exec(text);
  const match = bracket ?? /^([^：:]{1,48})\s*[:：]\s*(.*)$/u.exec(text);
  if (!match) return;
  const name = match[1]!.trim();
  const label = fieldNames.find(([pattern]) => pattern.test(name))?.[1];
  if (label || bracket) return { name, label: label ?? name, content: match[2]!.trim() };
}

/** 拆出明确标注说话人的引语，角色编号和表演提示跟随台词，避免混入环境声。 */
export function mixedAudio(content: string) {
  const dialogues: { value: ShotDialogue; text: string }[] = [];
  const sounds: string[] = [], performance: string[] = [];
  const speakers = /(?:\d{1,3}[:：]\d\d[:：]\d\d(?:\.\d+)?\s*)?(?:\[?CHR?[-_]\d+\]?\s*)?([（(][^()（）\n]{1,160}[）)])?\s*@?([\p{L}\d·]{1,40})\s*([（(][^()（）\n]{1,160}[）)])?\s*[:：]\s*((?:“[^”\n]+”|「[^」\n]+」|"[^"\n]+")(?:[、\s]*(?:“[^”\n]+”|「[^」\n]+」|"[^"\n]+"))*)/giu;
  let end = 0;
  for (const match of content.matchAll(speakers)) {
    const sound = content.slice(end, match.index).trim().replace(/^[；;\s]+|[；;\s]+$/g, "");
    if (sound) sounds.push(sound);
    const speaker = match[2]!;
    if (match[1] || match[3]) performance.push(speaker + (match[1] ?? "") + (match[3] ?? ""));
    // 连续引语保留原标点，防止拆分或重连导致台词改变。
    dialogues.push({ value: originalDialogue(speaker + "：" + match[4]!, /旁白|画外音/.test(speaker) ? "旁白" : "对白"), text: match[0].trim() });
    end = match.index + match[0].length;
  }
  const tail = content.slice(end).trim().replace(/^[；;\s]+/g, "");
  if (tail) sounds.push(tail);
  return { dialogues, sound: sounds.join("；"), performance };
}

export function originalDialogue(content: string, label: string): ShotDialogue {
  if (/旁白|画外音/.test(label)) return { kind: "narration", text: content };
  const spoken = /^([^：:\n]{1,60})[：:]\s*(.+)$/u.exec(content);
  if (!spoken || /\d$/.test(spoken[1]!) && /^\d/.test(spoken[2]!)) return { kind: "line", text: content };
  const words = spoken[2]!.trim();
  const quote = /^(?:“([\s\S]+)”|"([\s\S]+)"|「([\s\S]+)」)$/u.exec(words);
  return { kind: "line", speaker: spoken[1]!.trim(), text: quote?.slice(1).find(Boolean) ?? words };
}
