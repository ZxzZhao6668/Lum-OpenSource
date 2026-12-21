import { computed, inject, provide, ref, shallowReactive, watch, onScopeDispose, type Ref, type InjectionKey } from "vue";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import { useNodeAi, type NodeImageRequest, type NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { isBoardAssetPath, type BoardProject } from "./boardProject";
import { adoptedRecord, assetReferenceName, newAssetEntry, setCameraCapture, type AssetEntry, type AssetRecord, type AssetMedia, type CameraCapture } from "./boardAssetCatalog";
import { attachCameraGuide, markCameraImage, splitCharacterSheet, validateLookSheet } from "./boardAssetImages";
import { assetDirection, castPlan, isolateAssetStyle, createAssetImageRequest, newAssetGenerationRecord, prepareDirectedImage, type AssetImageSettings } from "./boardAssetRequest";

export async function finishAssetRecord(directory:string,project:BoardProject,e:AssetEntry,record:AssetRecord,image:AssetMedia,imported=false) {
  const present = () => project.assetCatalog?.some(entry => entry.id === e.id && (imported || entry.records.some(item => item.id === record.id)));
  if (!present()) return;
  const files=useWorkspaceFiles(directory);
  const checkStudio=record.standard==="whiteStudio";
  const character=record.layout==="characterSheet"?await splitCharacterSheet(files,image,checkStudio,record.sheetOrientation):undefined;
  if (e.kind === "look") await validateLookSheet(files, image, checkStudio);
  if (!present()) return;
  const kind=e.kind==="look"?"character":e.kind==="camera"?"scene":e.kind;
  const asset = { ...image, id: crypto.randomUUID(), kind, name: assetReferenceName(project, e, 0, true) };
  if (character) {
    const catalog=project.assetCatalog!;
    let look=catalog.find(item=>item.parentId===e.id && item.kind==="look" && item.id===e.defaultChildId);
    if(!look){
      look=newAssetEntry("look","默认",e.id);
      catalog.push(look);e.defaultChildId=look.id;
    }
    const lookAsset = { ...image, id: crypto.randomUUID(), kind: "character" as const, name: assetReferenceName(project, look, 0, true) };
    project.assets.push(lookAsset);
    const lookRecord:AssetRecord={id:crypto.randomUUID(),at:record.at,state:"ready",prompt:record.prompt,image:character.look,sheet:image,
      sheetOrientation:record.sheetOrientation ?? "landscape",ids:[lookAsset.id]};
    look.records.unshift(lookRecord);look.adopted ||= lookRecord.id;
    record.sheet=image;
  }
  project.assets.push(asset);
  record.image=character?.portrait??image;record.ids=[asset.id];record.state="ready";delete record.message;
  if(imported)e.records.unshift(record);
  e.adopted ||= record.id;
}

type RunJob = (entry: AssetEntry, record: AssetRecord, request?: NodeImageRequest) => Promise<void>;
type AssetBatchSettings = AssetImageSettings & { regenerateIds?: string[] };
type AssetBatchResult = { done: number; skipped: number; failed: Array<{ name: string; error: string }> };
const cameraBatchConcurrency = 2;

type AssetJobs = {
  run: RunJob;
  prepare: (entry: AssetEntry, model: NodeMediaModel, settings: AssetImageSettings) => ReturnType<typeof prepareDirectedImage>;
  generateImages: (entry: AssetEntry, model: NodeMediaModel, settings: AssetImageSettings) => Promise<AssetRecord[]>;
  isCameraQueued: (entryId: string) => boolean;
  isTracking: (recordId: string) => boolean;
  startCameraBatch: (entries: AssetEntry[], model: NodeMediaModel, settings: AssetImageSettings, pendingSave: Promise<void>) => Promise<AssetBatchResult>;
  batch: {
    running: Readonly<Ref<boolean>>;
    start: (entries: AssetEntry[], model: NodeMediaModel, settings?: AssetBatchSettings) => Promise<AssetBatchResult>;
  };
};
const assetJobsKey: InjectionKey<AssetJobs> = Symbol("boardAssetJobs");
export function useAssetJobs() {
  const jobs = inject(assetJobsKey);
  if (!jobs) throw new Error("资产任务需要故事板工作区");
  return jobs;
}
export function useAssetBatch() { return useAssetJobs().batch; }

export function provideAssetJobs(directory:string,project:Ref<BoardProject|null>,persist:()=>Promise<void>){
  const film = useFilmMemory();
  const ai=useNodeAi("资产中心"),running=shallowReactive(new Map<string,Promise<void>>());
  const generatingEntries = shallowReactive(new Set<string>());
  const reservedCameras = shallowReactive(new Set<string>());
  const isCameraQueued = (entryId: string) => reservedCameras.has(entryId);
  const cameraQueue: Array<() => void> = [];
  let activeCameraJobs = 0;
  const batchRunning = ref(false);
  let live=true;
  onScopeDispose(()=>{live=false;});
  const run:RunJob=(entry,record,request)=>{
    const existing=running.get(record.id);
    if(existing)return existing;
    const work=project.value;
    if(!work)return Promise.reject(Error("分镜作品尚未打开"));
    const promise=execute(work,entry,record,request).finally(()=>running.delete(record.id));
    running.set(record.id,promise);
    return promise;
  };
  function prepare(entry: AssetEntry, model: NodeMediaModel, settings: AssetImageSettings) {
    const work = project.value;
    if (!work) throw new Error("分镜作品尚未打开");
    const target = "asset:" + entry.id;
    const request = createAssetImageRequest(work, entry, model, directory, settings, film.art(target));
    const clean = isolateAssetStyle(work, entry);
    const camera = entry.kind === "camera" && !castPlan(entry) ? entry.capture : undefined;
    return prepareDirectedImage(request, model, camera ? assetDirection(entry) : undefined,
      clean ? prompt => film.appendAsset(prompt, model.modelId, target, entry.kind === "character" || entry.kind === "look" ? "character" : "scene")
        : film.append, entry.name + "\n" + entry.prompt, target, false, camera);
  }
  async function generateImages(entry: AssetEntry, model: NodeMediaModel, settings: AssetImageSettings, ownsCameraReservation = false) {
    const work = project.value;
    const current = work?.assetCatalog?.find(item => item.id === entry.id);
    if (!live || !work || !current) throw new Error("资产已移除或分镜作品已切换");
    if (!ownsCameraReservation && isCameraQueued(current.id)) throw new Error("此机位已排队生图");
    if (generatingEntries.has(current.id) || current.records.some(record => record.state === "pending")) {
      throw new Error("此资产已有等待结果的任务");
    }
    const count = settings.count ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > 4) throw new Error("生图数量应为 1 到 4 张");
    const { request, guide, detail } = prepare(current, model, settings);
    const camera = current.kind === "camera" && !castPlan(current) ? current.capture : undefined;
    const overview = () => adoptedRecord(work.assetCatalog?.find(item => item.id === current.parentId));
    const original = camera && JSON.stringify(camera);
    const sceneMode = current.sceneMode;
    const submitted: AssetRecord[] = [];
    const failures: string[] = [];
    generatingEntries.add(current.id);
    try {
      if (guide) await attachCameraGuide(request, guide);
      if (camera) {
        const source = overview();
        if (!source?.image || source.id !== camera.source) throw new Error("片场总览已变化，请重新确认取景");
        // 旧版只保存了整幅标记图。按当时的机位和原图重建本次引用，保留已采用的历史版本。
        const local = camera.crop && camera.overviewAspect ? camera :
          { ...camera, ...await markCameraImage(useWorkspaceFiles(directory), source.image, camera) };
        if (!live || project.value !== work || current.capture !== camera || original !== JSON.stringify(current.capture) ||
            current.sceneMode !== sceneMode || castPlan(current) || overview()?.id !== camera.source) {
          throw new Error("片场取景已变化，请重新确认");
        }
        if (local !== camera) setCameraCapture(current, local);
        request.images = [local.marked, ...(request.images?.slice(1) ?? [])];
        if (detail) {
          if (!local.crop) throw new Error("缺少选区细节图，请重新取景");
          request.images.push(local.crop);
        }
      }
      // ACT: 每张图独立提交及恢复，后续图片仅在即将提交时进入生成记录。
      const planned = Array.from({ length: count }, () => newAssetGenerationRecord(current, request.prompt));
      for (const next of planned) {
        if (!live || project.value !== work || !work.assetCatalog?.includes(current)) {
          throw new Error("资产已移除或分镜作品已切换");
        }
        next.at = new Date().toISOString();
        current.records.unshift(next);
        const record = current.records[0]!;
        submitted.push(record);
        try {
          await run(current, record, request);
        } catch (cause) {
          if (count === 1) throw cause;
          const message = cause instanceof Error ? cause.message : String(cause);
          const issue = record.state === "ready" ? "保存失败" : "未完成";
          failures.push(`第 ${submitted.length} 张${issue}（${message}）`);
          if (record.state !== "failed") break;
        }
      }
      if (failures.length) {
        const ready = submitted.filter(record => record.state === "ready").length;
        const remaining = count - submitted.length;
        const next = submitted.some(record => record.state === "pending")
          ? "可在生成记录中查询待完成的图片。"
          : "";
        const unsent = remaining ? `剩余 ${remaining} 张尚未提交。` : "";
        throw new Error(`已生成 ${ready}/${count} 张。${failures.join("。")}。${next}${unsent}`);
      }
      return submitted;
    } finally {
      generatingEntries.delete(current.id);
    }
  }
  function createBatchJob(work: BoardProject, model: NodeMediaModel, settings: AssetBatchSettings | undefined, result: AssetBatchResult) {
    const { regenerateIds, ...generationSettings } = settings ?? {};
    const regenerate = new Set(regenerateIds);
    return async (entryId: string, queuedCapture?: CameraCapture) => {
      const entry = live && project.value === work ? work.assetCatalog?.find(candidate => candidate.id === entryId) : undefined;
      const parent = entry?.parentId ? work.assetCatalog?.find(candidate => candidate.id === entry.parentId) : undefined;
      if (!entry || (!queuedCapture && isCameraQueued(entry.id)) || generatingEntries.has(entry.id) || entry.records.some(record =>
        record.state === "pending" || (record.state === "ready" && !regenerate.has(entry.id))) ||
        (entry.kind === "camera" && (!entry.capture || entry.capture.source !== adoptedRecord(parent)?.id)) ||
        (queuedCapture && (entry.capture?.source !== queuedCapture.source || entry.capture.marked.path !== queuedCapture.marked.path))) {
        result.skipped++;
        return;
      }
      try {
        const records = await generateImages(entry, model, generationSettings, !!queuedCapture);
        if (records.some(record => record.state === "ready")) result.done++;
        else result.skipped++;
      } catch (cause) {
        const name = parent ? parent.name + " · " + entry.name : entry.name;
        result.failed.push({ name, error: cause instanceof Error ? cause.message : String(cause) });
      }
    };
  }
  async function start(entries: AssetEntry[], model: NodeMediaModel, settings?: AssetBatchSettings): Promise<AssetBatchResult> {
    const work = project.value;
    if (!live || !work) throw new Error("分镜作品尚未打开");
    if (batchRunning.value) throw new Error("已有一组资产正在批量生成");
    const unique = [...new Map(entries.map(item => [item.id, item])).values()];
    // 角色和片场总览会提供子资产所需的参考，必须先处理。
    const ordered = [...unique.filter(item => !item.parentId), ...unique.filter(item => item.parentId)];
    const result: AssetBatchResult = { done: 0, skipped: 0, failed: [] };
    const generate = createBatchJob(work, model, settings, result);
    batchRunning.value = true;
    try {
      for (const item of ordered) await generate(item.id);
      return result;
    } finally {
      batchRunning.value = false;
    }
  }
  function drainCameraQueue() {
    while (activeCameraJobs < cameraBatchConcurrency && cameraQueue.length) cameraQueue.shift()!();
  }
  function enqueueCameraJob(job: () => Promise<void>) {
    return new Promise<void>((resolve, reject) => {
      cameraQueue.push(() => {
        activeCameraJobs++;
        void job().finally(() => {
          activeCameraJobs--;
          drainCameraQueue();
        }).then(resolve, reject);
      });
      drainCameraQueue();
    });
  }
  async function startCameraBatch(entries: AssetEntry[], model: NodeMediaModel, settings: AssetImageSettings, pendingSave: Promise<void>): Promise<AssetBatchResult> {
    const work = project.value;
    if (!live || !work) {
      await pendingSave;
      throw new Error("分镜作品尚未打开");
    }
    const result: AssetBatchResult = { done: 0, skipped: 0, failed: [] };
    const reserved = new Map<string, CameraCapture>();
    for (const entry of new Map(entries.map(item => [item.id, item])).values()) {
      if (entry.kind !== "camera" || !entry.capture || isCameraQueued(entry.id) || generatingEntries.has(entry.id)) {
        result.skipped++;
        continue;
      }
      reservedCameras.add(entry.id);
      reserved.set(entry.id, entry.capture);
    }
    try {
      await pendingSave;
    } catch (cause) {
      for (const id of reserved.keys()) reservedCameras.delete(id);
      throw cause;
    }

    const generate = createBatchJob(work, model, settings, result);
    await Promise.all([...reserved].map(async ([id, capture]) => {
      try { await enqueueCameraJob(() => generate(id, capture)); }
      finally { reservedCameras.delete(id); }
    }));
    return result;
  }
  async function execute(work:BoardProject,entry:AssetEntry,record:AssetRecord,request?:NodeImageRequest){
    let terminal=false,received=false,started=false;
    try{
      if(request)await persist();
      if(!live || project.value!==work || !work.assetCatalog?.some(item=>item.id===entry.id && item.records.some(r=>r.id===record.id)))return;
      started=true;
      const options={taskId:record.id,activityTitle:"资产中心 · "+entry.name,onStatus:(s:{state?:string;resumable?:boolean;result?:unknown})=>{terminal=!!s.result && !(s.state==="interrupted" && s.resumable);}};
      const results=request?await ai.generateImage(request,undefined,options):await ai.resumeMedia(directory,record.id,undefined,options);
      if(!live || project.value!==work)return;
      received=true;
      const image=results.find(r=>r.mediaType==="image" && r.mimeType.startsWith("image/") && isBoardAssetPath(r.path));
      if(!image)throw Error("模型未返回有效的项目图片");
      record.image={path:image.path,mimeType:image.mimeType};
      await finishAssetRecord(directory,work,entry,record,record.image);
      if(live && project.value===work)await persist();
    }catch(cause){
      if(live && project.value===work && record.state==="pending"){
        record.message=cause instanceof Error?cause.message:String(cause);
        if(!started || terminal || received || (cause as {mediaTaskRejected?:boolean})?.mediaTaskRejected) record.state="failed";
        await persist();
      }
      throw cause;
    }
  }
  // 仅在真正打开作品时恢复磁盘中的任务，切换资产/机位不会发起第二次请求。
  watch(project,work=>{
    if(work)for(const entry of work.assetCatalog??[])for(const r of entry.records)
      if(r.state==="pending")void run(entry,r).catch(()=>{});
  },{immediate:true});
  provide(assetJobsKey,{run,prepare,generateImages,isCameraQueued,isTracking:id=>running.has(id),startCameraBatch,batch:{running:batchRunning,start}});
  return computed(() => batchRunning.value || reservedCameras.size > 0 || generatingEntries.size > 0 || running.size > 0);
}
