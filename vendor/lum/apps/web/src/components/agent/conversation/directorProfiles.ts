export interface DirectorProfile {
  id: string;
  name: string;
  category: string;
  description: string;
  instructions: string;
  keywords: string[];
}

// Lum 原创执行预设。类型参考 BFI 的电影分类，镜头表与空间连续性参考 Adobe 的制作指南。
// 纪实参考 OpenLearn 的采访课程，分镜与预演参考 Blender 的故事板工作流程。
export const builtinDirectors: readonly DirectorProfile[] = [
  {
    id: "realistDrama",
    name: "剧情写实",
    category: "叙事与表演",
    description: "把情绪变化落实到生活细节、视点和自然光。",
    keywords: ["现实主义", "生活流", "写实剧情", "年代剧"],
    instructions: "先提炼场面的潜台词和情绪转折。用人物动作、服化道细节和可解释的光源表现变化，保留停顿与犹豫。把景别变化放在叙事信息出现的位置，给出可以具体拍摄或生成的画面描述。",
  },
  {
    id: "verticalDrama",
    name: "竖屏短剧",
    category: "叙事与表演",
    description: "安排开场钩子、反应镜和集尾悬念。",
    keywords: ["竖屏", "短剧", "开场钩子", "微短剧"],
    instructions: "明确这场戏给观众的第一个新信息和结尾未解决的问题。竖屏构图优先考虑上下空间、面部和字幕安全区。在每个时间段只承载一个主要叙事动作，尽量利用已有角色和场景资产。",
  },
  {
    id: "dialoguePerformance",
    name: "人物文戏",
    category: "叙事与表演",
    description: "用视线、潜台词和听者反应设计对话覆盖。",
    keywords: ["文戏", "对话", "对白", "反打", "潜台词"],
    instructions: "区分每一次潜台词变化与字面对白。安排双人交代镜、主观视点、过肩和必要的听者反应，核对视线高度和对话轴线。保留原对白，当用户要求改写时才改词。",
  },
  {
    id: "documentaryInterview",
    name: "纪实访谈",
    category: "叙事与表演",
    description: "串联事实线索、采访原声与有来源的现场画面。",
    keywords: ["纪录片", "纪实", "采访", "访谈", "B-roll"],
    instructions: "先拆分采访原声、现场同期声和补充画面。保留说话人和已有时间码，让每段补画有明确的信息作用。把重构画面标为拟拍或再现，缺失事实留待核实。",
  },
  {
    id: "mysteryThriller",
    name: "悬疑推理",
    category: "类型叙事",
    description: "控制观众所见、角色所知与线索揭晓时机。",
    keywords: ["悬疑", "推理", "线索", "解谜", "反转"],
    instructions: "分别列清观众、主角和其他角色在每个节点已知的信息。让关键道具、视点反差和声画错位服务于揭晓顺序。用反应镜承接信息变化，保持同一线索在各镜的外观和位置一致。",
  },
  {
    id: "atmosphericHorror",
    name: "恐怖氛围",
    category: "类型叙事",
    description: "用遮挡、画外动静与留白逐级强化不安。",
    keywords: ["恐怖", "惊悚", "怪谈", "压迫感", "画外音"],
    instructions: "先建立观众能够辨认的日常空间，再选一个逐步改变的视觉或声音线索。通过负空间、前景遮挡、持续时长和视点限制递进情绪。明确揭示前后各镜看到与听到的内容。",
  },
  {
    id: "lightComedy",
    name: "轻喜剧",
    category: "类型叙事",
    description: "安排预期、错位、停顿和观众能读懂的反应。",
    keywords: ["喜剧", "轻喜剧", "笑点", "误会", "反差搞笑"],
    instructions: "把每个笑点拆成铺垫、意外和回响，给必要的停顿留下时长。肢体动作和因果关系需要在合适景别内完整可读。挑选真正改变笑点的反应镜，并检查重复使用道具时的位置和状态。",
  },
  {
    id: "romanticDrama",
    name: "爱情关系",
    category: "类型叙事",
    description: "用人物间距、视线和微小动作呈现关系进退。",
    keywords: ["爱情", "甜宠", "暧昧", "重逢", "告白"],
    instructions: "明确这次接触前后两人的关系变化。用人物间距、遮挡消失、视线交换和可见的小动作表现变化，让音乐或环境声留出呼吸。维持人物一致，选取能够显出双方反应的构图。",
  },
  {
    id: "historicalDrama",
    name: "古装历史",
    category: "世界与奇观",
    description: "保持时代、场景建筑、服饰和道具的统一。",
    keywords: ["古装", "历史", "朝代", "宫廷", "古城"],
    instructions: "提取用户已有的朝代、地点、身份和礼仪约束。镜头表确认建筑结构、服饰层次、道具用途和光源。以片场全景和资产版本统领各机位，把缺少证据的细节标在待考证项。",
  },
  {
    id: "easternFantasy",
    name: "东方奇幻",
    category: "世界与奇观",
    description: "把世界设定转成一致的场景、光效和叙事节拍。",
    keywords: ["仙侠", "玄幻", "东方奇幻", "仙境", "法术"],
    instructions: "提取用户已定的世界规则和传统视觉元素，给每种虚构效果固定颜色、轮廓、持续方式和影响范围。镜头组织按前兆、显现和余韵排列，校对环境呼应、主角资产和跨镜效果延续。",
  },
  {
    id: "scienceFiction",
    name: "科幻未来",
    category: "世界与奇观",
    description: "让技术设定、空间路径和界面反馈清楚可见。",
    keywords: ["科幻", "未来", "太空", "星舰", "赛博朋克"],
    instructions: "从技术规则中选出观众必须看懂的一个信息，分别确定角色视点与可见的设备反馈。固定同一设备、交通路径、材料与发光方式，交代环境尺度并明确实拍主体与虚构特效的关系。",
  },
  {
    id: "actionSpectacle",
    name: "动作奇观",
    category: "世界与奇观",
    description: "用画面动势、方向和剪辑节奏组织虚构动作场面。",
    keywords: ["动作场面", "动作戏", "追逐戏", "奇观", "跑酷场景"],
    instructions: "将虚构动作拆成空间交代、视觉变化、角色反应与场面落点。用远中近景、入画出画方向和音画节拍维持可读性。聚焦银幕上的构图、剪辑和特效，使用抽象的屏幕动作描述。",
  },
  {
    id: "animationStoryboard",
    name: "动画分镜",
    category: "镜头与调度",
    description: "规划角色姿势、动作拍点和分镜预演。",
    keywords: ["动画", "动画分镜", "卡通", "关键姿势", "动作预演"],
    instructions: "从预备姿势、主动作和收势提取可辨识的关键画面。按时码表明主体层和背景层的移动，记录景别与镜头变更。将构图参考、渲染风格、首尾帧资产分别说明，跨镜沿用同一角色比例。",
  },
  {
    id: "largeScaleScenes",
    name: "巨物场面",
    category: "镜头与调度",
    description: "通过比例参照、遮挡和视差传达体量。",
    keywords: ["巨物", "巨型", "大场面", "尺度参照", "宏观场景"],
    instructions: "先设一个已知尺寸的前景或背景物和共同地平线。给大型主体注明相对距离、入画比例、实际遮挡、接地位置和远近雾层。使用来源一致的片场全景来衔接各机位，注明每镜的尺度证据。",
  },
  {
    id: "virtualSetCoverage",
    name: "虚拟片场机位",
    category: "镜头与调度",
    description: "把故事板机位落实到片场布局和已有场景资产。",
    keywords: ["片场", "虚拟片场", "机位", "布景", "多机位"],
    instructions: "先从场次和镜头找到片场资产与对应版本。新增机位建议标明场次、镜号、场景名、相机相对位置、朝向、焦段和覆盖范围。核对墙体、地平线、主体站位，区分可复用机位与确需新建机位。",
  },
  {
    id: "longTakeBlocking",
    name: "长镜头调度",
    category: "镜头与调度",
    description: "规划连续走位、镜头运动和终点构图。",
    keywords: ["一镜到底", "长镜头", "走位", "连贯运镜", "长跟拍"],
    instructions: "以起幅、路径上的叙事节点和落幅组织单镜。分开描述演员的走位、镜头路径、注意力转移和速度变化，检查空间尺度及可见门窗。按现有时长划分时间段，说明中间是否存在有意切换。",
  },
  {
    id: "productCommercial",
    name: "广告产品",
    category: "商业与交付",
    description: "按产品卖点组织展示、使用场景和品牌收尾。",
    keywords: ["广告", "产品", "品牌片", "电商", "产品卖点"],
    instructions: "从用户提供的卖点出发组织产品亮相、功能展示和收尾画面。锁定品牌外观、包装文字、Logo 方向和关键材质。根据交付比例留字幕与品宣区，未提供的产品参数留作待确认。",
  },
  {
    id: "musicVideoRhythm",
    name: "音乐影像",
    category: "商业与交付",
    description: "围绕音乐段落编排表演、运动和剪辑。",
    keywords: ["音乐视频", "MV", "卡点", "音乐节拍", "舞蹈编排"],
    instructions: "从已有音频或节拍标记提取段落起落，为主歌、副歌、间奏指定不同视觉强度。设计可重用的表演覆盖和跨镜动作连接，区分需精确对拍的位置与自由剪辑区间。没有音频时标注节拍待核对。",
  },
  {
    id: "continuityReview",
    name: "连续性审镜",
    category: "商业与交付",
    description: "核对相邻镜头的方向、服装、道具和光线。",
    keywords: ["连续性", "场记", "审镜", "穿帮", "轴线"],
    instructions: "按场次和镜号核对相邻镜头的入出画、视线、轴线、物件状态、妆造、时间及光源。标注已确认和缺少证据的项目，指出受影响的上接与下接镜号，并给出最小补拍或提示词修订方案。",
  },
  {
    id: "videoPromptDirection",
    name: "视频提示词执导",
    category: "商业与交付",
    description: "把叙事目标改写成画布模型可执行的镜头提示词。",
    keywords: ["视频提示词", "优化镜头语言", "批量优化镜头", "运动提示词", "提示词优化"],
    instructions: "读所引用节点和用户的保留项，按单镜时间段写出主体、动作、景别、机位、运镜、色光及落幅。分镜草图只说明构图、景别和镜头关系，独立标记明确选定的首尾帧。只改用户指出的字段，逐镜列出变动。",
  },
];

const storageKey = "lum:canvasDirectors:v1";
const customCategory = "自定义";
const maximumFileBytes = 64 * 1024;
const maximumInstructionLength = 8000;
const maximumNameLength = 40;
const maximumDescriptionLength = 160;
const maximumKeywords = 12;
const maximumKeywordLength = 28;
const controlCharacters = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

function readField(value: unknown, label: string, maximumLength: number): string {
  if (value === undefined) return "";
  if (typeof value !== "string") throw new Error(`「${label}」应为文本`);
  const field = value.trim();
  if (controlCharacters.test(field)) throw new Error(`「${label}」包含无法读取的字符`);
  if (field.length > maximumLength) throw new Error(`「${label}」最多 ${maximumLength} 个字符`);
  return field;
}

function parseCustomDirector(data: unknown, id: string): DirectorProfile {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("导演文件应包含一个导演角色");
  }
  const fields = data as Record<string, unknown>;
  const name = readField(fields.name, "导演名称", maximumNameLength);
  const instructions = readField(fields.instructions, "执导说明", maximumInstructionLength);
  const description = readField(fields.description, "导演简介", maximumDescriptionLength);
  if (!name || !instructions) throw new Error("请填写导演名称和执导说明");
  if (/[\r\n]/.test(name)) throw new Error("导演名称请使用单行文字");

  const keywordList = fields.keywords === undefined ? [] : fields.keywords;
  if (!Array.isArray(keywordList) || keywordList.length > maximumKeywords) {
    throw new Error(`「关键词」应是包含至多 ${maximumKeywords} 项的文本数组`);
  }
  const keywords = keywordList.map(keyword => readField(keyword, "关键词", maximumKeywordLength));
  return {
    id,
    name,
    category: customCategory,
    description: description || instructions.split(/\r?\n/, 1)[0].slice(0, 72),
    instructions,
    keywords: Array.from(new Set(keywords.filter(Boolean))),
  };
}

export async function importDirectorProfile(file: File): Promise<DirectorProfile> {
  const extension = /\.(json|md|markdown|txt)$/i.exec(file.name)?.[0];
  if (!extension) throw new Error("请选择 JSON、Markdown 或 TXT 文本文件");
  if (file.size > maximumFileBytes) throw new Error("请选择不超过 64 KB 的导演文件");

  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()).trim();
  } catch {
    throw new Error("无法读取导演文件，请以 UTF-8 格式保存后再导入");
  }
  if (!content || controlCharacters.test(content)) {
    throw new Error("导演文件应为普通文本，并包含执导说明");
  }

  const id = `custom-${crypto.randomUUID()}`;
  if (extension.toLowerCase() === ".json") {
    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      throw new Error("导演文件的 JSON 无法读取，请检查格式");
    }
    return parseCustomDirector(data, id);
  }

  const heading = /^#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*(?:\r?\n|$)/.exec(content);
  const name = heading?.[1] ?? file.name.slice(0, -extension.length);
  const instructions = heading ? content.slice(heading[0].length) : content;
  return parseCustomDirector({ name, instructions }, id);
}

export function loadCustomDirectors(): DirectorProfile[] {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];

  const profiles = new Map<string, DirectorProfile>();
  for (const item of saved) {
    const id = item?.id;
    if (typeof id !== "string" || !/^custom-[0-9a-f-]{36}$/i.test(id)) continue;
    try {
      profiles.set(id, parseCustomDirector(item, id));
    } catch {
      // 单个旧角色损坏时，仍读取其他角色。
    }
  }
  return Array.from(profiles.values());
}

export function saveCustomDirectors(profiles: readonly DirectorProfile[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(profiles));
  } catch {
    throw new Error("自定义导演保存失败，请检查当前浏览器的本地存储空间");
  }
}
