import { useNodeAi, type NodeAiModel } from "@lum/nodes-scaffold/nodeAi";
import { defaultTextModel } from "./groupNodeModels";
import { actorAt, directorActor, directorKey, normalizeDirecting, poseJoints, poseNames,
  type DirectorAsset, type DirectorActor, type SceneDirecting } from "./sceneDirector";

const system = [
  "你是剧组走位指导。先观察原场景图，保持地形和透视，脚底在可站立面上。只安排本镜要求的演员，原图、剧本、角色资料只供参考。",
  "返回单个 JSON 对象，actors 数组只列要新增或修改的角色。已存在的演员必须用传入 id，未改演员和其他镜头将原样保留。新增角色优先带准确 assetId。不能返回路径、链接或文件指令。",
  "每人返回 name、form(human或nonhuman)、keys（递增的秒数关键帧，首帧前在画外）。每个关键帧提供 time、x、y、scale、depth、facing、pose、action、hidden，可选 gaze 与 attack（各为{x,y}）、leftHand、rightHand、expression、interaction。单人不超过16帧。",
  "脚底位置和目标点按左上为原点的原图百分比，右和下为正。scale 为占画高3至100，depth 为0近100远，facing 朝右0度按顺时针增加。保持入画身份、视线、遮挡和动作连续。禁止将非人形画成人。",
  "可选 camera 为 [{time,x,y}] 取景中心，motion 为运镜说明，note 为调度说明。不要擅自改动时长。"
].join("\n");

function parseSuggestion(text:string,plan:SceneDirecting,assets:DirectorAsset[]) {
  const value=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""));
  if(!value || !Array.isArray(value.actors) || value.actors.length>24) throw Error("未返回有效调度，已保留原内容");
  const next=normalizeDirecting(plan);
  if(!next) throw Error("现有调度包含无效位置，请先调整");
  const seen=new Set<string>();
  for(const item of value.actors) {
    if(!item || !Array.isArray(item.keys) || !item.keys.length || item.keys.length>64) throw Error("角色关键帧无效");
    const name=typeof item.name==="string"?item.name.trim():"";
    const named=next.actors.filter(a=>a.name===name);
    const current=next.actors.find(a=>a.id===item.id) ?? (named.length===1?named[0]:undefined);
    const choices=assets.filter(asset=>asset.name===name);
    const asset=assets.find(a=>a.id===item.assetId) ?? (choices.length===1?choices[0]:undefined);
    const actor:DirectorActor=current ?? directorActor(asset);
    if (!current && !asset) {
      if(!name || choices.length>1 || named.length>1) throw Error("未能唯一确认角色，请先在调度台绑定角色");
      actor.name=name;
    }
    if(!current && asset?.form!=="human" && asset?.form!=="nonhuman" && item.form==="nonhuman") actor.form="nonhuman";
    if(seen.has(actor.id)) throw Error("重复的角色调度，请重试");
    seen.add(actor.id);
    const keys=item.keys.map((k:Record<string,unknown>)=>{
      if(!k || typeof k.time!=="number" || typeof k.x!=="number" || typeof k.y!=="number") throw Error("调度帧缺少时间或坐标");
      const base=current ? actorAt(current,k.time) : directorKey(k.time,k.x,k.y,actor.form);
      const pose=typeof k.pose==="string" && poseNames(actor.form).includes(k.pose) ? k.pose : base.pose;
      return {...base,...k,pose,hidden:k.hidden ?? base.hidden,joints:pose===base.pose?base.joints:poseJoints(actor.form,pose)};
    });
    actor.keys=keys;
    if(!current) next.actors.push(actor);
  }
  if(value.camera!=null) next.camera=value.camera;
  if(value.motion!=null) next.motion=value.motion;
  if(value.note!=null) next.note=value.note;
  const result=normalizeDirecting(next);
  if(!result) throw Error("AI 给出的时间、坐标或数量超出范围，未改动调度");
  return result;
}

export function useSceneDirector(assets:()=>DirectorAsset[],context:()=>string,directory:()=>string|Promise<string>,
  selected?:()=>NodeAiModel|undefined,thinking?:()=>string|undefined) {
  const ai=useNodeAi("场景调度 · 分析原图");
  async function analyze(plan:SceneDirecting,request:string,signal:AbortSignal) {
    const work=await directory();
    const roles=assets().slice(0,150), source=context();
    const model=selected?.() ?? defaultTextModel(await ai.getModels(signal));
    if(!model) throw Error("请先选择支持看图的语言模型，或在设置中指定默认语言模型");
    const {image,duration,actors,camera,motion,note}=plan;
    const result=await ai.generate({
      directory:work,providerId:model.providerId,modelId:model.modelId,thinkingLevel:thinking?.(),signal,
      systemPrompt:system,requireComplete:true,requireImageReferences:true,
      references:[{dataType:"IMAGE",value:{url:image.path,mimeType:image.mimeType}}],
      prompt:JSON.stringify({duration,request,context:source.slice(0,6000),
        assets:roles.map(({id,name,form})=>({id,name,form})),
        poses:{human:poseNames("human"),nonhuman:poseNames("nonhuman")},
        actors:actors.map(({id,name,form,assetId,keys})=>({id,name,form,assetId,keys:keys.map(({joints,...key})=>key)})),camera,motion,note})
    });
    signal.throwIfAborted();
    if(work!==await directory() || context()!==source) throw Error("场景已变化，请重新分析");
    try { return parseSuggestion(result.text,plan,roles); }
    catch(error){ if(error instanceof SyntaxError) throw Error("模型未返回完整的调度数据，原内容已保留"); throw error; }
  }
  return {analyze};
}
