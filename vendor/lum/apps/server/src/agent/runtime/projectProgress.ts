import { z } from "zod";

export const projectProgressToolName = "reportProjectProgress";

const progressStep = z.strictObject({
  title: z.string().trim().min(1).max(160),
  status: z.enum(["pending", "inProgress", "completed", "blocked"]),
  note: z.string().trim().max(280).optional(),
});

export const projectProgressInput = z.strictObject({
  title: z.string().trim().min(1).max(160).describe("当前项目目标或任务范围"),
  steps: z.array(progressStep).min(1).max(24).describe("完整步骤清单，包括已完成、正在做、待办和阻塞项"),
  remainingMinutes: z.number().int().min(1).max(10080).optional().describe("有实际耗时依据时估计还需几分钟，否则省略"),
});

export const projectProgressSnapshot = projectProgressInput.omit({ remainingMinutes: true }).extend({
  runId: z.string().min(1).max(160),
  updatedAt: z.number().int().positive(),
  estimatedFinishAt: z.number().int().positive().optional(),
});

export type ProjectProgress = z.infer<typeof projectProgressSnapshot>;
