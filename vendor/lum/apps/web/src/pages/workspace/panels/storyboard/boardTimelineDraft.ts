import { reactive, toRefs } from "vue";
import type { BoardShot } from "./boardProject";
import type { BoardFrame, BoardPace, frameFields, readFrameFields } from "./boardTimelineModel";

export type RewriteInput = { id: string; field: "all" | typeof frameFields[number]; instruction: string };

interface TimelineDraft {
  candidates: { rows:BoardFrame[]; pace:BoardPace; duration:number; baseline:string; fromPreview:boolean } | undefined;
  proposal: RewriteInput & { baseline: string; fields: Partial<ReturnType<typeof readFrameFields>> } | undefined;
  promptDraft: { text:string; baseline:string } | undefined;
  assetDraft: { ids:string[]; selected:string[]; missing:string[]; baseline:string } | undefined;
  rewriteInput: RewriteInput;
}
const drafts = new WeakMap<BoardShot,TimelineDraft>();
export function useBoardTimelineDraft(shot:BoardShot) {
  let draft=drafts.get(shot);
  if (!draft) {
    draft=reactive<TimelineDraft>({candidates:undefined,proposal:undefined,promptDraft:undefined,assetDraft:undefined,
      rewriteInput: { id: "", field: "all", instruction: "" } });
    drafts.set(shot,draft);
  }
  return toRefs(draft);
}
