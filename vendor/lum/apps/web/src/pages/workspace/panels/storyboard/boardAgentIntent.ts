import type { AgentAssetScope } from "./boardAgentAssets";
import type { BoardAgentScope } from "./boardAgentContext";
import type { StoryboardDirection } from "./boardAgentStoryboard";

export type BoardAgentIntent =
  | { kind: "auto" | "compose" | "script" | "prompt" | "chat" }
  | { kind: "direct"; mode: StoryboardDirection }
  | { kind: "crew" | "crewReview" | "crewStatus" }
  | { kind: "extract"; source: "work" | "pasted" | "previous"; scope: AgentAssetScope; text?: string }
  | { kind: "batchGenerate" | "batchPrompt"; scope: AgentAssetScope };

const assetWords = /资产|角色|人物|妆造|场景|片场|机位|道具/u;
const promptWords = /提示词|生图文案|生图描述|资产描述/u;
const editWords = /修改|重写|调整|优化|编写|撰写|完善|补充|更新|改|统一|(?:全部|所有|都)要|换成|生成|写成/u;
const groupWords = /批量|全部|所有|每[个项条套]|一并|一起|统一|全作品|通通|都/u;
const extractionWords = /提取|抽取|识别|找出/u;
const negativeAction = /不要|不用|不必|无需|先不|暂不|先别|别再|不想|不是|停止|取消|禁止|^(?:请)?别|不(?:再|能|会)?(?:批量)?(?:生成|生图|出图|提取|抽取)/u;
const asking = /怎么|如何|为什么|能否|是否|能不能|可不可以|区别|教程|方法|意思|步骤|多少钱|什么|哪(?:些|个|种)|多少张|模型支持|失败原因|[？?]/u;
const directRequest = /请|帮我|麻烦|给我|替我|^把|^将|^给/u;

function requestClause(text: string) {
  if (!text || negativeAction.test(text)) return false;
  if (/^(?:你|Agent|系统)?\s*(?:刚才|上次|之前|上[一两](?:轮|次)|刚刚|已经|这次)(?:你|已|已经)?(?:批量)?(?:生成|出图|生图|提取|抽取)/iu.test(text)) return false;
  if (!directRequest.test(text) && /(?:每次|老是|经常|总是|反复).{0,12}(?:提取|抽取|生成|出图|生图)/u.test(text)) return false;
  if (/怎么|如何|为什么|区别|教程|方法|意思|步骤|多少钱|失败原因/u.test(text)) return false;
  return !(asking.test(text) || /(?:吗|么|可以不)$/u.test(text)) || directRequest.test(text);
}

function assetScope(text: string, target: BoardAgentScope): AgentAssetScope {
  const kinds: AgentAssetScope[] = [];
  if (/角色|人物|妆造/u.test(text)) kinds.push("character");
  if (/场景|片场|机位/u.test(text)) kinds.push("scene");
  if (/道具/u.test(text)) kinds.push("prop");
  if (kinds.length === 3 || /(?:全部|所有|各类|全类型)\s*(?:类型的?)?资产/u.test(text)) return "all";
  if (kinds.length === 1) return kinds[0]!;
  return target.kind === "shot" ? "all" : target.kind;
}

function extractionInstruction(text: string, target: BoardAgentScope) {
  const action = text.match(extractionWords);
  if (!action || !requestClause(text) || !assetWords.test(text)) return;
  const start = action.index ?? 0;
  const prefix = text.slice(0, start).trim();
  if (prefix && !directRequest.test(prefix) &&
      !/^(?:从|按|根据|依据|用|针对|基于|重新|再次|自动|批量|先|现在|只|直接|我想|我要|全作品|当前作品|本作品|本项目|角色(?:资产)?|场景(?:资产)?|片场(?:资产)?|道具(?:资产)?|资产)/u.test(prefix)) return;
  const subject = text.slice(start + action[0].length);
  if (/^\s*(?:出(?:来)?)?的/u.test(subject) || /^.{0,24}(?:完成后|之后|以后|后再)/u.test(subject)) return;
  // ACT: 首尾指令只供识别意图。引用的剧本正文保持原样交给提取逻辑。
  const scope = assetScope(assetWords.test(subject) ? subject : text, target);
  const previous = /(?:上次|之前|刚才|前面|上一段|那段)(?:发的|给的|提交的|的)?\s*(?:剧本|文案|正文|文本)/u.test(text);
  return { scope, previous };
}

function extractIntent(input: string, target: BoardAgentScope): Extract<BoardAgentIntent, { kind: "extract" }> | undefined {
  const lines = input.split(/\r?\n/u);
  const first = lines[0]!.trim(), last = lines.at(-1)!.trim();
  const header = first.match(/^(.{1,140}?)[：:]\s*(.*)$/u);
  if (header) {
    const instruction = extractionInstruction(header[1]!, target);
    if (instruction) {
      const text = [header[2]!, ...lines.slice(1)].join("\n").trim();
      if (text && !/^(?:只|仅|务必|要求|优先|请|不要|别|全部|所有|保留)/u.test(text)) {
        return { kind: "extract", source: "pasted", scope: instruction.scope, text };
      }
      return { kind: "extract", source: instruction.previous ? "previous" : "work", scope: instruction.scope };
    }
  }
  const instruction = first.length <= 180 ? extractionInstruction(first, target) : undefined;
  if (instruction) {
    const text = lines.slice(1).join("\n").trim();
    if (text) return { kind: "extract", source: "pasted", scope: instruction.scope, text };
    return { kind: "extract", source: instruction.previous ? "previous" : "work", scope: instruction.scope };
  }
  const footer = lines.length > 1 && last.length <= 180 ? extractionInstruction(last, target) : undefined;
  const text = footer ? lines.slice(0, -1).join("\n").trim() : "";
  if (footer && text) return { kind: "extract", source: "pasted", scope: footer.scope, text };
}

function asksForImages(text: string, target: BoardAgentScope) {
  if (/视频|分镜脚本|分镜提示词/u.test(text)) return false;
  if (/(?:生成|重做|重画|制作|补齐|补上).{0,20}(?:图片|图像|参考图|资产图|定妆图|场景图)(?!\s*(?:的|用的?|所用的?)?(?:提示词|文案|描述))/u.test(text)) {
    return target.kind !== "shot" || assetWords.test(text);
  }
  if (promptWords.test(text)) return false;
  if (/批量(?:生成|出图|生图|重画)|(?:开始|现在|直接|一键|批量|帮我|给我)\s*(?:生图|出图)/u.test(text)) {
    return target.kind !== "shot" || /图片|配图|资产|角色|道具|出图|生图/u.test(text);
  }
  if (/(?:生成|重做|重画|制作).{0,20}[一二两三四1-4]\s*张|(?:图片|图像|资产图|定妆图|场景图).{0,20}(?:生成|重做|重画|补齐)/u.test(text)) {
    return target.kind !== "shot" || assetWords.test(text);
  }
  return target.kind !== "shot" && /^(?:生图|出图|开始生成)[。！!]?$/u.test(text);
}

function storyboardDirection(clause: string): StoryboardDirection | undefined {
  const instruction = clause.replace(/^(?:(?:请|帮我|麻烦|给我|替我)\s*)+/u, "");
  const namedMode = /^(?:(?:用|使用|采用|开启|切换到|进入|按|以)\s*)?(?:动作导演|故事导演|导演模式|(?:玄幻|写实)动作(?:导演)?)(?:模式)?(?:\s*$|\s*[：:]|\s*(?:帮我|来)?\s*(?:拆|做|写|改|优化|设计|规划|分析|评估|生成|整理|安排|处理))/u;
  const actionStoryboard = /^(?:把|将|设计|拆|编写|生成|制作|改成|做成).{0,30}(?:玄幻|写实)动作(?:分镜|镜头)/u;
  if (!namedMode.test(instruction) && !actionStoryboard.test(instruction)) return;
  const fantasy = /玄幻动作/u.test(instruction), realistic = /写实动作/u.test(instruction);
  if (fantasy !== realistic) return fantasy ? "fantasyAction" : "realisticAction";
  return fantasy || /动作导演/u.test(instruction) ? "action" : "story";
}

export function resolveBoardAgentIntent(input: string, target: BoardAgentScope): BoardAgentIntent {
  const text = input.trim();
  if (target.kind === "shot") {
    const head = text.split(/[，,。！!\n]/u)[0]!.trim();
    const command = head.replace(/^(?:(?:请|帮我|麻烦|给我)\s*)+/u, "");
    if (/^(?:(?:查看|看下|打开|显示|继续)\s*)?(?:剧组协同|影视协同|影视剧组|单场协同|剧组)\s*(?:的\s*)?(?:进度|状态|记录)[？?]?$/u.test(command)) return { kind: "crewStatus" };
    if (/^(?:(?:查看|打开|继续)\s*)?(?:(?:剧组|逐镜|分镜)\s*)?审阅(?:分镜建议|剧组建议|结果|草稿)?$/u.test(command)) return { kind: "crewReview" };
    if (requestClause(command.split(/[：:]/u)[0]!) &&
      /^(?:(?:用|使用|启动|开启|运行|发起|让)\s*)?(?:剧组协同|影视协同|单场协同|影视剧组)(?:\s*$|\s*[：:]|\s*(?:来|帮我|处理|设计|分析|做|拆|写|优化|调整|审查|整理|检查))/u.test(command)) return { kind: "crew" };
  }
  const extraction = extractIntent(text, target);
  if (extraction) return extraction;

  const inputClauses = text.slice(0, 800).split(/[，,。；;！!\r\n]/u).map(clause => clause.trim());
  const focusedClauses = inputClauses.map(clause =>
    clause.split(/\s*(?:但是|但|同时|并且)\s*(?=不要|不用|无需|别|不必)/u)[0]!,
  ).filter(requestClause);
  if (target.kind === "shot") {
    for (const clause of focusedClauses) {
      const mode = storyboardDirection(clause);
      if (mode) return { kind: "direct", mode };
    }
  }

  const optimization = focusedClauses.find(clause => /优化|润色|精修/u.test(clause) && (
    target.kind === "shot"
      ? /资产|妆造|道具|定妆/u.test(clause) && (promptWords.test(clause) || /\bLIRA\b/iu.test(clause))
      : promptWords.test(clause) || /\bLIRA\b/iu.test(clause) ||
        assetWords.test(clause) && !/图片|图像|参考图|道具图|定妆照|定妆图|场景图/u.test(clause)
  ));
  if (optimization) {
    const scope = assetScope(optimization, target);
    return groupWords.test(optimization) || !target.id || target.kind !== scope
      ? { kind: "batchPrompt", scope } : { kind: "prompt" };
  }

  const clauses = inputClauses.filter(requestClause);
  const generating = clauses.find(clause => asksForImages(clause, target));
  if (generating && (!asking.test(text) || directRequest.test(generating))) {
    return { kind: "batchGenerate", scope: assetScope(generating, target) };
  }

  const editing = clauses.find(clause => editWords.test(clause) && (promptWords.test(clause) ||
    target.kind !== "shot" && !!target.id && /^(?:改得|再写)/u.test(clause)));
  if (editing && (target.kind !== "shot" || assetWords.test(editing))) {
    if (groupWords.test(editing) || !target.id || target.kind === "shot") {
      return { kind: "batchPrompt", scope: assetScope(editing, target) };
    }
    return { kind: "prompt" };
  }

  if (target.kind !== "shot") {
    return target.id && clauses.some(clause => /^(?:把|请|帮我|再)?(?:改成|改得|调整成|写得|写细|润色|优化|重写|补充|加上|换成)/u.test(clause))
      ? { kind: "prompt" } : { kind: "chat" };
  }
  if (clauses.some(clause => /(?:整理|优化|重排)\s*(?:一下)?\s*(?:当前|这一|此)\s*(?:条)?分镜/u.test(clause))) return { kind: "compose" };
  if (clauses.some(clause => /剧本转分镜|(?:剧本|文案).{0,16}(?:拆成|转成|转为|生成).{0,8}分镜|生成场次和分镜/u.test(clause))) return { kind: "script" };
  if (target.id && clauses.some(clause => /提示词草稿|草拟.{0,12}提示词/u.test(clause))) return { kind: "prompt" };
  return { kind: "auto" };
}
