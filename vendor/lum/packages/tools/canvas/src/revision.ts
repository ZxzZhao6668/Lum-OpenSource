import { z } from "zod";

const id = z.string().min(1).max(256);
const content = z.string().max(40000);
export const canvasRevisionScope = z.strictObject({
  kind: z.enum(["canvas", "selection", "scene"]),
  nodeIds: z.array(id).max(20000),
  groupId: id.optional(),
  textRange: z.strictObject({ nodeId: id, field: z.enum(["text", "prompt"]), start: z.number().int().nonnegative(), end: z.number().int().positive(), original: content.min(1) })
    .refine(range => range.end - range.start === range.original.length, "选区长度已变化").optional(),
});
export type CanvasRevisionScope = z.infer<typeof canvasRevisionScope>;

const shotFields = z.strictObject({
  duration: z.number().positive().max(60).optional(), description: content.optional(),
  shotSize: content.optional(), lighting: content.optional(), sound: content.optional(),
  camera: content.optional(), imagePrompt: content.optional(), videoPrompt: content.optional(),
}).refine(fields => Object.keys(fields).length > 0, "请选择要修改的镜头字段");
const action = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("rename"), nodeId: id, label: z.string().trim().min(1).max(200) }),
  z.strictObject({ kind: z.literal("setPrompt"), nodeId: id, prompt: content }),
  z.strictObject({ kind: z.literal("setText"), nodeId: id, text: content }),
  z.strictObject({ kind: z.literal("replaceSelection"), nodeId: id, replacement: content }),
  z.strictObject({ kind: z.literal("updateShot"), nodeId: id, shotId: id, fields: shotFields }),
  z.strictObject({ kind: z.enum(["generateImage", "generateVideo", "generateAudio"]), nodeId: id }),
]);
export const canvasRevisionPlan = z.strictObject({ actions: z.array(action).min(1).max(128) });
export type CanvasRevisionAction = z.infer<typeof action>;
export const revisionReadNames = ["getCanvas", "findCanvasNodes", "getCanvasNodes", "getCanvasEdges", "getNodeTools"];

export function assertRevisionRequest(scope: CanvasRevisionScope, name: string, args: Record<string, unknown>) {
  if (revisionReadNames.includes(name)) return;
  if (name === "nodeTools" && args.name === "node:getShots" && scope.nodeIds.includes(String(args.nodeId))) return;
  if (name === "proposeCanvasRevision") {
    const { actions } = canvasRevisionPlan.parse(args);
    if (actions.every(item => scope.nodeIds.includes(item.nodeId) && (scope.textRange
      ? actions.length === 1 && item.nodeId === scope.textRange.nodeId && item.kind === "replaceSelection"
      : item.kind !== "replaceSelection"))) return;
  }
  throw new Error("操作超出本次画布修改范围。请使用已选目标提交修改预览。");
}
