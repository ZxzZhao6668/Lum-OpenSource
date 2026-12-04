import { z } from "zod";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { projectProgressInput, projectProgressSnapshot, projectProgressToolName } from "@/agent/runtime/projectProgress";

export function createProjectProgressTool(runId: string): ToolDefinition {
  return {
    name: projectProgressToolName,
    label: "更新任务进度",
    description: "在当前 Lum Agent 对话中实时显示项目任务清单与完成时间估计。记录进度不代表已经执行其他操作。",
    promptGuidelines: [
      "收到需要多个步骤的项目执行任务时，先用 reportProjectProgress 记录有意义的步骤，并在阶段完成、发生阻塞或范围变化时更新整张清单。普通问答不用此工具。",
      "仅将已经取得实际结果的步骤标为 completed。提交给模型或后台后仍在等待的步骤标为 inProgress，等用户确认的步骤标为 blocked 并说明原因。继续同一项目时保留仍适用的已完成步骤和待办。",
      "有实际耗时或可信任务报价时才填 remainingMinutes，没有依据或正在等待用户决定时省略。结束前更新实际状态，保留未完成项。",
    ],
    parameters: z.toJSONSchema(projectProgressInput),
    executionMode: "sequential",
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const { title, steps, remainingMinutes } = projectProgressInput.parse(params);
      const updatedAt = Date.now();
      const mayEstimate = steps.some(step => step.status !== "completed") && !steps.some(step => step.status === "blocked");
      const progress = projectProgressSnapshot.parse({
        title, steps, runId, updatedAt,
        estimatedFinishAt: mayEstimate && remainingMinutes !== undefined ? updatedAt + remainingMinutes * 60000 : undefined,
      });
      return { content: [{ type: "text", text: JSON.stringify(progress) }], details: {} };
    },
  };
}
