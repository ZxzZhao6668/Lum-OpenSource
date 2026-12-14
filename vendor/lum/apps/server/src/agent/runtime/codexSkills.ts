import { parseFrontmatter } from "@earendil-works/pi-coding-agent";
import type { SkillContext } from "@lum/tools-scaffold/runtime";
import { artStyles } from "@lum/node-shared/artStyle";
import { createSkillContext } from "@/agent/skills";
import { lumSkillsDirectory } from "@/agent/skills/lumLibrary";
import { readProjectArt } from "@/utils/filmMemory";
import { isWithin } from "@/utils/workspace/files";

type Skill = ReturnType<SkillContext["list"]>[number];

// 同一意图按媒介只选一组方法。未指定动画技能的检查项与叙事方法可跨媒介使用。
const directionSkills: [RegExp, string, string?][] = [
  [/穿帮|穿模/, "cineGoof"],
  [/连戏|接戏|跳轴|越轴|镜头连续性|前后(?:镜|衔接|连续性)|检查.{0,12}(?:连续性|接缝)|(?:镜头|画面|动作|道具|服装).{0,5}(?:不连贯|接不上|前后不一)/, "cineContinuity"],
  [/ai\s*(?:感|味|痕迹)|塑料感|磨皮过度|检查.{0,10}真实感|像(?:游戏|假人)|(?:视频|画面|成片|人物).{0,6}(?:太假|很假|有点假|不真实|不够真实)/, "cineRealism"],
  [/(?:人物|角色|面部|人脸|五官|长相|造型).{0,6}(?:不?一致|串脸|变脸|走样|漂移|前后不同)|串脸/, "cineIdentity", "turnaround"],
  [/微表情|眼神戏|(?:表情|眼神).{0,5}(?:设计|幅度|不自然|自然点|自然一|僵|呆|机械|生硬|假|空洞|不够自然)/, "cineExpression", "keyframing"],
  [/(?:动作|走路|步伐).{0,5}(?:节奏|设计|幅度|延迟|分解|僵|不自然|自然点|自然一|不够自然|生硬|机械|不流畅|卡顿)|设计.{0,6}动作|关键姿势|跟随动作|重心转移|挤压拉伸|脚底打滑/, "cineRhythm", "keyframing"],
  [/对白表演|试读.{0,6}(?:节奏|对白)|对白节奏|台词停顿|口型.{0,4}(?:不同步|对不上)/, "cineDialogue"],
  [/表演(?:指导|导演|节拍)|演员调度|动作(?:和|与|、)表情|表情(?:和|与|、)动作|(?:人物|角色)(?:太|很)?僵硬|(?:表演|演技).{0,4}(?:僵硬|生硬|不自然|太假|浮夸)/, "cineAct", "keyframing"],
  [/剧情片导演|剧情片调度|文戏调度|潜台词|(?:剧情|情节|故事|剧本).{0,6}(?:不够精彩|不精彩|平淡|平庸|无聊|没看点|没意思|拖沓|缺乏|没有冲突|不吸引人|没张力)/, "cineDrama"],
  [/正反打|越肩反打/, "cineReverse", "animatic"],
  [/空间调度|走位设计|安排.{0,8}走位|人物站位/, "cineSpace", "animatic"],
  [/首尾帧.{0,6}(?:过渡|接续|衔接|视频)|尾帧接力/, "cineKeyframes"],
  [/多镜头.{0,8}(?:视频|提示词)|视频.{0,6}多镜头/, "cineMultiShot", "animatic"],
  [/图生视频|静图动起来|让.{0,6}(?:图|照片)动起来/, "cineAnimate", "animation"],
  [/(?:角色|人物)(?:设定|设计(?!灯光|动作|表情|走位|站位)|定妆|建模|造型|原画|资产|图)|定妆(?:照|图|设计)|设计.{0,6}(?:人物|角色)(?!动作|表情|走位|站位)|人设图|立绘|三视图|转面图|表情表/, "cineCasting", "turnaround"],
  [/服化道|妆造设计/, "cineWardrobe", "turnaround"],
  [/材质|着色|贴图|渲染质感|高光闪烁/, "cineMaterial", "shading"],
  [/场景(?:设计|美术|原画|资产|图|布置)|环境原画|背景(?:设计|原画|绘制)|片场设计|设计.{0,8}(?:场景|背景|片场)/, "cineSet", "backdrop"],
  [/光影设计|灯光|布光|打光|光位|光线分析|分析.{0,5}光线|色彩脚本|明暗设计/, "cineLight", "lighting"],
  [/构图|主体占比|视线留白/, "cineComposition", "animatic"],
  [/电影感|摄影指导|摄影方案|镜头语言|运镜|景别|焦段|机位设计|镜头.{0,4}(?:不自然|太晃|生硬|太呆板)/, "cinePhotography", "animatic"],
  [/电影级?分镜|分镜设计|(?:设计|制作|做|创建|画|拆|生成|改编|改成|转为|转成|改为|整理成).{0,8}分镜|分镜脚本|镜头设计|设计.{0,8}镜头|动态试映|故事板/, "cineBoard", "animatic"],
  [/商业大片导演|宏大场面|巨物压迫感|大片调度/, "cineScale", "animation"],
  [/真人电影导演|真人电影调度|实拍导演|真人电影版|整体调度|动画导演|动画短片/, "cineDirect", "animation"],
];

const productionSkills: [RegExp, string][] = [
  [/v1\.1\.8|旧版分集|旧版流程/, "v118workflow"],
  [/(?:移动|整理|添加|创建|连接|删除|改名|重命名|排列|对齐|布局).{0,8}(?:节点|画布)|节点连线|搭建画布/, "canvas"],
  [/批量(?:生成|制作|创建|分镜|出图|拆分镜)|补跑|风格变体|(?:优化|修改|润色|改写).{0,6}提示词/, "canvasMediaBatch"],
  [/(?:写|创作|改编|生成|编辑|修改|完善|优化).{0,8}(?:剧本(?!改编)|人物小传|分场)|剧本(?:创作|改编(?!成|为|的))|续写|改写台词|写脚本/, "scriptWriting"],
  [/制作(?:一部|短剧|短片|视频)|视频制作(?:工作流|流程)|完整制作|从.{1,30}到成片|继续制作/, "workflow"],
];

async function matchArt(cwd: string, text: string) {
  // 先看改编目标，再看原文。排除否定的媒介和「移动画布」等普通操作。
  const normalized = text.replace(/\s+/g, "").replace(/三维/g, "3d").replace(/二维/g, "2d")
    .replace(/三渲二/g, "3d转2d").replace(/粘土/g, "黏土")
    .replace(/(?:不(?:想要|要|用|是)|别|避免|非)(?:用|做成|采用)?(?:真人|实拍|(?:[23]d|二次元|动漫|国漫|卡通)?动画|动漫|国漫|卡通|[23]d)/g, "");
  const target = normalized.split(/改(?:为|成|编成)|转(?:为|成|换成)|换成|做成/).at(-1)!;
  for (const source of new Set([target, normalized])) {
    const preset = artStyles.find(item => source.includes(item.name.toLowerCase().replace(/\s+/g, "")));
    if (preset) return preset;
    if (/真人|实拍|实景摄影/.test(source)) return artStyles.find(item => item.id === "live");
    if (/3d(?!打印)/.test(source)) return { name: "3D 动画", animated: true };
    if (/2d|手绘动画/.test(source)) return { name: "2D 动画", animated: true };
    const animation = /动漫|国漫|二次元|赛璐璐|卡通|定格动画|黏土|动画(?!布)/.exec(source);
    if (animation) return { name: animation[0], animated: true };
  }
  const projectArt = await readProjectArt(cwd);
  return artStyles.find(item => item.id === projectArt);
}

async function matchSkills(cwd: string, skills: Skill[], prompt: string, manualName?: string) {
  // 快捷任务附在原稿之后，节点引用中的随机 ID 可能碰巧含有 2d 或 3d。
  const input = prompt.replace(/\{\{mention:[^{}\n]{1,128}\}\}/g, " ");
  const text = (input.length > 4000 ? input.slice(0, 2000) + "\n" + input.slice(-2000) : input).toLowerCase();
  if (manualName) {
    const item = skills.find(skill => skill.name === manualName);
    if (!item) throw new Error("所选技能已停用或移除，请在输入框键入 / 选择技能");
    return { chosen: [item], style: (await matchArt(cwd, text))?.name };
  }
  const candidates = skills.filter(skill => !skill.disableModelInvocation);
  const project = candidates.filter(skill => isWithin(lumSkillsDirectory(cwd), skill.filePath)).map(skill => ({
    skill, title: /^Lum · (.+?)：/.exec(skill.description)?.[1]?.toLowerCase() ?? "",
  }));
  const named = project.filter(item => item.title.length >= 2 && text.includes(item.title)).sort((a, b) => b.title.length - a.title.length);
  if (named.length) {
    const chosen = named[0]!.title === named[1]?.title ? [] : [named[0]!.skill];
    return { chosen, style: (await matchArt(cwd, text))?.name };
  }

  const review = /审片|检查|排查|查看|看看|核对|核查|分析|诊断|质检|审阅|审查|穿帮|连戏|仅预览|只读|只(?:要|给)建议|生成失败|没出图/.test(text)
    || /(?:不(?:执行|需要|要)?|别)(?:批量|提交|生成|写|改|制作|操作|动(?:画布|剧本))/.test(text);
  const production = !review && productionSkills.find(([pattern]) => pattern.test(text))?.[1];
  // 复合要求按原文中的先后顺序处理，防止规则表的顺序挤掉用户先提出的问题。
  const matches = directionSkills.map(([pattern, live, animated]) => ({ index: text.search(pattern), live, animated }))
    .filter(item => item.index >= 0).sort((a, b) => a.index - b.index);
  const directing = /导演|风格设计|美术风格|视频提示词|分镜|表演|人设|(?:做|生成|创作|设计|改为|改成|转成).{0,10}(?:动画(?!布)|动漫|卡通|国漫|二次元|真人电影|实拍短片)/.test(text);
  const style = matches.length || directing || /审片/.test(text) || (production && production !== "canvas") ? await matchArt(cwd, text) : undefined;
  const names = new Set<string>();
  const animationOnly = production === "workflow" && style?.animated && !/完整制作|到成片|继续制作/.test(text);
  if (production && !animationOnly) names.add(production);
  for (const { live, animated } of matches) names.add(style?.animated && animated ? animated : live);
  if (/审片/.test(text)) names.add("cineGoof");
  if (!matches.length && !review && style && (directing || production === "workflow")) {
    if (style.animated && /分镜/.test(text)) names.add("animatic");
    else if (style.animated && /表演/.test(text)) names.add("keyframing");
    else if (style.animated && /人设/.test(text)) names.add("turnaround");
    else if (style.animated) names.add("animation");
    else if (/真人电影|实拍短片/.test(text)) names.add("cineDirect");
  }
  // 补充方法排在用户直接提出的问题之后，不以宽泛的制作流程填满名额。
  if (names.has("cineGoof") || /(?:角色|人物).{0,5}前后不一/.test(text)) names.add("cineContinuity");
  if (names.has("cineRhythm") || names.has("cineExpression")) names.add("cineAct");
  if (style?.animated && /塑料感/.test(text)) names.add("shading");
  if (!style?.animated && names.has("cinePhotography") && /电影感/.test(text)) names.add("cineComposition");
  if (!names.size && !review && /(?:写|生成|制作|创建|出).{0,8}(?:提示词|分镜图|镜头视频)/.test(text)) names.add("canvasMediaBatch");
  const chosen: Skill[] = [];
  for (const name of names) {
    const item = candidates.find(skill => skill.scope === "global" && skill.name === name);
    if (item) chosen.push(item);
    if (chosen.length === 3) break;
  }
  if (chosen.length || !project.length) return { chosen, style: style?.name };
  const words = new Set<string>();
  for (const { segment, isWordLike } of new Intl.Segmenter("zh", { granularity: "word" }).segment(text)) {
    if (isWordLike && segment.length > 1 && !/^(帮我|请你|一个|这个|当前|内容|使用|根据|生成|制作|画布|项目|需要|进行|可以|一下)$/.test(segment)) words.add(segment);
    if (words.size >= 64) break;
  }
  const ranked = project.map(({ skill, title }) => {
    const description = skill.description.toLowerCase();
    let score = 0;
    for (const word of words) score += title.includes(word) ? 2 : description.includes(word) ? 1 : 0;
    return { skill, score };
  }).sort((a, b) => b.score - a.score);
  return { chosen: ranked[0]!.score >= 2 && ranked[0]!.score !== ranked[1]?.score ? [ranked[0]!.skill] : [], style: style?.name };
}

export async function readCodexSkill(cwd: string, prompt: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const manual = /^\/skill:(\S+)(?:\s+([\s\S]*))?$/.exec(prompt);
  if (prompt.startsWith("/skill:") && !manual) throw new Error("请在输入框键入 / 选择技能");
  const request = manual ? manual[2]?.trim() || "请按所选技能开始，先确认所需材料。" : prompt;
  const context = createSkillContext(cwd);
  // 与菜单共用作用域过滤，停用全局技能不会屏蔽工作区同名项。
  let available: Skill[];
  try {
    available = context.list();
  } catch (error) {
    signal.throwIfAborted();
    if (manual) throw error;
    return;
  }
  const { chosen, style } = await matchSkills(cwd, available, request, manual?.[1]);
  signal.throwIfAborted();
  const skills = [];
  let remaining = 60000;
  for (const item of chosen) {
    try {
      const { content } = await context.read({ name: item.name, scope: item.scope }, signal);
      signal.throwIfAborted();
      const parsed = parseFrontmatter(content);
      const body = parsed.body.trim();
      if (!body || body.length > remaining) {
        if (manual) throw new Error("所选技能正文为空或超过 60000 字符，请调整技能或在输入框键入 / 选择技能");
        continue;
      }
      const { metadata } = parsed.frontmatter;
      const displayName = metadata && typeof metadata === "object" && "displayName" in metadata && typeof metadata.displayName === "string"
        ? metadata.displayName.trim().slice(0, 140) : item.name;
      skills.push({ name: item.name, displayName: displayName || item.name, body });
      remaining -= body.length;
      if (!remaining) break;
    } catch (error) {
      // 自动匹配只提供参考。个别文件失效时仍保留其余项，不吞掉手动选择或取消错误。
      signal.throwIfAborted();
      if (manual) throw error;
    }
  }
  if (skills.length) return { manual: !!manual, request, skills, style };
}
