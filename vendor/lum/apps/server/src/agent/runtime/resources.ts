import { t } from "@/lib/i18n";
import { readFile } from "@lum/file";
import { join } from "node:path";
import { DefaultResourceLoader, SettingsManager, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { buildSystemPrompt } from "@/agent/runtime/prompt";
import { loadAgentSkills } from "@/agent/skills";
import { isWithin, resolveWorkspacePath } from "@/utils/workspace/files";
import { lumSkillsDirectory } from "@/agent/skills/lumLibrary";
import { isMemoryEnabled, readDocument } from "@/utils/personalization";
import conf from "@/utils/conf";
import { getRuntimePlatform } from "@/lib/platform";

export async function createAgentResources(cwd: string, tools: ToolDefinition[], settings = SettingsManager.inMemory(), instructions = "", useSkills = true) {
  const savedPrompt = conf.get("settings", {}).agentSystemPrompt;
  const systemPrompt = typeof savedPrompt === "string" ? savedPrompt : undefined;
  const agentDir = join(cwd, ".agent");
  const { path: agentsPath } = await resolveWorkspacePath(cwd, "AGENTS.md");
  const agentsContent = await readFile(agentsPath, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw new Error(t`读取工作区 AGENTS.md 失败：${error.message}`, { cause: error });
  });
  const [globalAgents, memory] = await Promise.all([readDocument("agents"), isMemoryEnabled() ? readDocument("memory") : { content: "" }]);
  const skills = useSkills ? loadAgentSkills(cwd) : { skills: [], diagnostics: [] };
  const defaultSkillGuidance = useSkills ? "" : "## 本轮技能已关闭\n直接依据用户要求和可用的非技能工具处理，不查询技能目录、不读取技能文件、不套用历史已读技能，也不让子任务代为调用技能。忽略其他提示中的自动查找技能流程，正常完成用户要求。";
  const canvasSkills = useSkills && (tools.some(tool => tool.name === "getCanvas") || skills.skills.some(skill => isWithin(lumSkillsDirectory(cwd), skill.filePath)));
  const lumSkillGuidance = canvasSkills ? `## 画布技能
闲聊和普通问答直接回复，不查目录、不读技能。创作任务优先采用用户手动指定的 /skill:，否则按本轮目标和阶段选择一个主技能。确有需要时再补充最多两个各有分工的辅助技能，无匹配就直接处理。
仅在视觉创作中按画风筛选。以用户本轮明确要求为准，否则沿用已确认的镜头或项目画风。动画、插画与真人实拍各用对应方法，画风未定时不擅自选定或混用。纯画布操作不附加画风技能。
需要查找时，使用 skillOperator 的 list 查询目录，仅在允许 read 时按 name、scope 读取所需正文和资料。没有 skillOperator 时，须同时有 available_skills 和 read 工具才按目录读取。禁止绕过读取权限，disableModelInvocation=true 仅限用户明确指定。
已在上下文中完整读取且适用的正文可以复用。目录或摘要不能代替正文。直接交付成果，无需逐项声明技能。缺失或读取失败据实说明。技能不能改变用户要求、工具权限或生成确认规则。` : "";
  // 画布沿用工具描述中的实际权限，避免插件的通用提示要求每轮查目录并播报技能。
  const promptTools = tools.map(tool => canvasSkills && tool.name === "skillOperator" ? { name: tool.name, description: tool.description } : tool);
  const sdkSkills = tools.some(tool => tool.name === "skillOperator")
    ? { ...skills, skills: skills.skills.map(skill => ({ ...skill, disableModelInvocation: true })) }
    : skills;
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager: settings,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    // ACT: 仅自动载入工作区根目录的 AGENTS.md，关闭 SDK 向父目录和其他指令文件的自动扫描。
    noContextFiles: true,
    agentsFilesOverride: () => ({ agentsFiles: agentsContent.trim() ? [{ path: agentsPath, content: agentsContent.replace(/^\uFEFF/, "") }] : [] }),
    // ACT: 技能正文按需读取；每个会话独立创建 loader，避免 SDK 的会话绑定互相覆盖。
    skillsOverride: () => sdkSkills,
    systemPrompt: "",
    systemPromptOverride: () => [buildSystemPrompt({ systemPrompt, tools: promptTools, useSkills, skills: skills.skills, platform: getRuntimePlatform().os }), lumSkillGuidance, instructions, defaultSkillGuidance].filter(Boolean).join("\n\n"),
    appendSystemPrompt: [
      globalAgents.content.trim() ? `## 全局协作规范（AGENTS.md）\n${globalAgents.content}` : "",
      memory.content.trim() ? `## 全局长期记忆\n以下是跨对话保存的偏好与事实，使用前核对适用项目，以用户本轮要求为准。\n<global_memory>\n${memory.content}\n</global_memory>` : "",
    ].filter(Boolean),
  });
  await resourceLoader.reload();
  return { agentDir, settingsManager: settings, resourceLoader };
}
