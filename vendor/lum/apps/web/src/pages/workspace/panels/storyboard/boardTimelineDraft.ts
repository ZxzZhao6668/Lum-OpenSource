import { reactive, toRefs } from "vue";
import type { BoardShot } from "./boardProject";
import type { BoardFrame, BoardPace, readFrameFields } from "./boardTimelineModel";

interface TimelineDraft {
  candidates: { rows:BoardFrame[]; pace:BoardPace; duration:number; baseline:string; fromPreview:boolean } | undefined;
  proposal: { id:string; baseline:string; fields:ReturnType<typeof readFrameFields> } | undefined;
  promptDraft: { text:string; baseline:string } | undefined;
  assetDraft: { ids:string[]; selected:string[]; missing:string[]; baseline:string } | undefined;
  direction:string;
}
const drafts = new WeakMap<BoardShot,TimelineDraft>();
export function useBoardTimelineDraft(shot:BoardShot) {
  let draft=drafts.get(shot);
  if (!draft) {
    draft=reactive<TimelineDraft>({candidates:undefined,proposal:undefined,promptDraft:undefined,assetDraft:undefined,direction:""});
    drafts.set(shot,draft);
  }
  return toRefs(draft);
}
