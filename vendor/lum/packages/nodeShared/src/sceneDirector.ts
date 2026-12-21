import { isSceneImage } from "./sceneStage";

export type DirectorPoint = { x: number; y: number };
export type DirectorMedia = { path: string; mimeType: string };
export type DirectorAsset = { id: string; name: string; image?: DirectorMedia; form?: "human" | "nonhuman" | "auto"; src?: string };
type Form = "human" | "nonhuman";
// 脚底、目标点和取景中心均以原图左上角为原点。关节相对脚底上方的本地正方形。
export type DirectorKey = DirectorPoint & {
  time: number; scale: number; depth: number; facing: number; gaze?: DirectorPoint; attack?: DirectorPoint;
  pose: string; joints: DirectorPoint[]; action: string; leftHand: string; rightHand: string;
  expression: string; interaction: string; hidden: boolean;
};
export type DirectorActor = { id: string; name: string; form: Form; assetId?: string; image?: DirectorMedia; keys: DirectorKey[] };
export type SceneDirecting = {
  version: 1; image: DirectorMedia; duration: number; actors: DirectorActor[];
  camera: (DirectorPoint & { time: number })[]; motion: string; note: string;
};

const humanPoses: Record<string, number[]> = {
  站立: [50,8,50,19,39,22,36,39,35,53,61,22,64,39,65,53,50,53,43,75,41,100,57,75,59,100],
  奔跑: [64,11,61,22,53,23,37,33,28,24,65,24,76,36,89,26,47,52,37,75,14,74,68,61,58,96],
  蹲伏: [61,33,55,43,46,45,54,61,66,68,65,46,76,61,84,74,36,70,25,76,32,100,61,73,58,100],
  挥击: [55,10,55,22,44,24,31,35,21,21,64,23,80,22,97,18,48,54,34,75,15,99,71,71,76,100],
  跳跃: [53,10,53,21,43,24,29,14,17,3,62,23,77,13,91,8,48,54,27,65,15,86,71,58,66,83],
  倒地: [10,86,21,88,24,84,39,76,54,79,26,91,42,97,56,96,54,89,73,77,92,92,76,93,98,95],
};
const animalPoses: Record<string, number[]> = {
  四足站立: [85,36,72,44,65,53,67,76,73,100,59,54,56,76,53,98,31,55,22,77,27,99,38,75,41,97,8,46],
  奔跑: [89,43,76,44,68,52,74,70,91,90,62,54,58,75,59,99,31,52,20,67,3,85,40,75,34,95,6,38],
  飞扑: [88,31,74,34,61,40,78,46,97,51,60,46,77,54,94,61,31,57,21,74,7,91,34,76,21,96,5,56],
  伏地: [84,76,69,76,64,82,74,93,93,96,58,85,68,97,86,99,33,84,22,93,42,97,43,95,56,97,9,91],
};
export function poseNames(form: Form) { return Object.keys(form === "human" ? humanPoses : animalPoses); }
export function poseJoints(form: Form, pose: string) {
  const list = form === "human" ? humanPoses : animalPoses;
  const values = (Object.hasOwn(list, pose) ? list[pose] : Object.values(list)[0])!;
  return Array.from({length: values.length / 2}, (_, i) => ({x: values[i*2]!, y: values[i*2+1]!}));
}
export function jointNames(form: Form) {
  return form === "human"
    ? ["头","颈","左肩","左肘","左手","右肩","右肘","右手","髋","左膝","左脚","右膝","右脚"]
    : ["头","颈","左肩","左前关节","左前足","右肩","右前关节","右前足","髋","左后关节","左后足","右后关节","右后足","尾"];
}
export function bonePairs(form: Form): [number,number][] {
  const pairs: [number,number][] = [[0,1],[1,2],[2,3],[3,4],[1,5],[5,6],[6,7],[1,8],[8,9],[9,10],[8,11],[11,12]];
  if (form === "nonhuman") pairs.push([8,13]);
  return pairs;
}
function media(image: DirectorMedia) { return {path:image.path, mimeType:image.mimeType}; }
export function newDirecting(image: DirectorMedia, duration=6): SceneDirecting {
  return {version:1,image:media(image),duration:Math.max(1,Math.min(300,duration)),actors:[],camera:[],motion:"",note:""};
}
export function directorKey(time: number,x=50,y=75,form: Form="human"): DirectorKey {
  const pose = poseNames(form)[0]!;
  return {time,x,y,scale: Math.max(3,Math.min(y,form==="human"?42:27)),depth:100-y,facing:0,pose,joints:poseJoints(form,pose),
    hidden:false,action:"",leftHand:"",rightHand:"",expression:"",interaction:""};
}
export function directorActor(asset?: DirectorAsset,x=50,y=75): DirectorActor {
  const form = asset?.form === "nonhuman" || (asset?.form!=="human" && /犬|狼|猫|马匹|神兽|猛虎|麒麟|幼猴|巨龙/.test(asset?.name ?? "")) ? "nonhuman" : "human";
  return {id:crypto.randomUUID(),name:asset?.name.slice(0,60) || "人物",form,assetId:asset?.id,
    image:asset?.image && media(asset.image),keys:[directorKey(0,x,y,form)]};
}
const isObject = (v: unknown): v is Record<string,unknown> => !!v && typeof v==="object" && !Array.isArray(v);
const numeric = (v: unknown,min=0,max=100): v is number => typeof v==="number" && Number.isFinite(v) && v>=min && v<=max;
function point(value: unknown): DirectorPoint | undefined {
  return isObject(value) && numeric(value.x) && numeric(value.y) ? {x:value.x,y:value.y} : undefined;
}
function keyFrame(raw: unknown, form:Form, duration:number) {
  const p=point(raw);
  if (!p || !isObject(raw) || !numeric(raw.time,0,duration) || !numeric(raw.scale,3,100) || !numeric(raw.depth) ||
      !numeric(raw.facing,-360,360) || typeof raw.hidden!=="boolean") return;
  const key = directorKey(raw.time,p.x,p.y,form);
  key.scale=raw.scale; key.depth=raw.depth; key.facing=raw.facing; key.hidden=raw.hidden;
  for (const field of ["action","leftHand","rightHand","interaction","expression","pose"] as const) {
    const text=raw[field];
    if(typeof text!=="string" || text.length>(field==="pose"?30:field==="action"||field==="interaction"?400:200)) return;
    key[field]=text;
  }
  if (!Array.isArray(raw.joints) || raw.joints.length!==key.joints.length) return;
  for(const [i,v] of raw.joints.entries()) {
    const joint=point(v);
    if (!joint) return;
    key.joints[i]=joint;
  }
  for (const target of ["attack","gaze"] as const) if(raw[target] != null) {
    const destination=point(raw[target]);
    if(!destination) return;
    key[target]=destination;
  }
  return key;
}
export function normalizeDirecting(value: unknown): SceneDirecting | undefined {
  if (!isObject(value) || value.version!==1 || !isSceneImage(value.image as DirectorMedia) || !numeric(value.duration,1,300) ||
    !Array.isArray(value.actors) || value.actors.length>24 || !Array.isArray(value.camera) || value.camera.length>64 ||
    typeof value.motion!=="string" || value.motion.length>1200 || typeof value.note!=="string" || value.note.length>1200) return;
  const plan=newDirecting(value.image as DirectorMedia,value.duration);
  plan.motion=value.motion; plan.note=value.note;
  for (const v of value.camera) {
    const p=point(v);
    if (!p || !isObject(v) || !numeric(v.time,0,value.duration) || v.time <= (plan.camera.at(-1)?.time ?? -1)) return;
    plan.camera.push({...p,time:v.time});
  }
  for (const a of value.actors) {
    if(!isObject(a) || typeof a.id!=="string" || !a.id || a.id.length>128 || plan.actors.some(other=>other.id===a.id) ||
       typeof a.name!=="string" || !a.name.trim() || a.name.length>60 || (a.form!=="human" && a.form!=="nonhuman") ||
       !Array.isArray(a.keys) || !a.keys.length || a.keys.length>64) return;
    const item:DirectorActor={id:a.id,name:a.name,form:a.form,keys:[]};
    if (typeof a.assetId==="string" && a.assetId.length<=600) item.assetId=a.assetId;
    if (a.image) {
      const image=a.image as DirectorMedia;
      if(!isSceneImage(image)) return;
      item.image=media(image);
    }
    for(const raw of a.keys) {
      const key=keyFrame(raw,item.form,plan.duration);
      if(!key || key.time <= (item.keys.at(-1)?.time ?? -1)) return;
      item.keys.push(key);
    }
    plan.actors.push(item);
  }
  return plan;
}
function span<T extends DirectorPoint & {time:number}>(timeline:T[],t:number) {
  const next=timeline.findIndex(p=>p.time>t);
  const a=timeline[next<0 ? timeline.length-1 : Math.max(0,next-1)]!, b=timeline[next] ?? a;
  const ratio=a.time===b.time?0:(t-a.time)/(b.time-a.time);
  const lerp=(x:number,y:number)=>x+(y-x)*ratio;
  const pair=(u:DirectorPoint,v:DirectorPoint)=>({x:lerp(u.x,v.x),y:lerp(u.y,v.y)});
  return {a,b,pair,lerp,ratio};
}
export function cameraAt(plan:SceneDirecting,time:number):DirectorPoint {
  if(!plan.camera.length) return {x:50,y:50};
  const {a,b,pair}=span(plan.camera,time);
  return pair(a,b);
}
export function actorAt(actor:DirectorActor,time:number):DirectorKey {
  const {a,b,pair,lerp,ratio}=span(actor.keys,time);
  const facing=(a.facing+(((b.facing-a.facing+900)%360)-180)*ratio+720)%360;
  return {...a,...pair(a,b),time,hidden:time<a.time||a.hidden,scale:lerp(a.scale,b.scale),depth:lerp(a.depth,b.depth),facing,
    gaze:a.gaze && pair(a.gaze,b.gaze ?? a.gaze),attack:a.attack && pair(a.attack,b.attack ?? a.attack),
    joints:a.joints.map((j,i)=>pair(j,b.joints[i] ?? j))};
}

const rounded=(n:number)=>Math.round(n*100)/100;
const xy=(p:DirectorPoint)=>"("+rounded(p.x)+"%, "+rounded(p.y)+"%)";
function actorDescription(actor:DirectorActor,k:DirectorKey) {
  if(k.hidden) return "画外";
  const detail=k.pose==="自定义" ? "局部关节点（以脚底上方等高正方形的左上角为原点）"+
    jointNames(actor.form).map((name,i)=>name+xy(k.joints[i]!)).join(" ") : "";
  return ["落点"+xy(k),"占画高"+rounded(k.scale)+"%",k.depth<33?"前景":k.depth<66?"中景":"远景",
    "朝向"+rounded(k.facing)+"°",k.pose,detail,k.gaze&&"看向"+xy(k.gaze),k.attack&&"攻击目标"+xy(k.attack),
    k.action,k.leftHand&&"左侧肢体 "+k.leftHand,k.rightHand&&"右侧肢体 "+k.rightHand,k.expression,k.interaction].filter(Boolean).join("，");
}
export function directionPrompt(plan:SceneDirecting,time?:number) {
  const t=time==null?undefined:Math.max(0,Math.min(plan.duration,time));
  const lines:string[]=[];
  for(const actor of plan.actors) {
    const name=actor.name+(actor.form==="nonhuman"?"（非人形，按物种原型）":"");
    if(t!=null) {
      const k=actorAt(actor,t);
      if(!k.hidden) lines.push(name+" · "+actorDescription(actor,k));
    } else if(actor.keys.some(key=>!key.hidden)) {
      const route=actor.keys.map(k=>rounded(k.time)+"秒 "+actorDescription(actor,k));
      if(actor.keys[0]!.time>0) route.unshift("0秒 画外");
      lines.push(name+" · "+route.join(" → "));
    }
  }
  if(!lines.length && plan.actors.length) lines.push("本时刻空镜，角色均在画外。");
  if(plan.camera.length) lines.push("取景中心 "+(t==null?plan.camera.map(p=>rounded(p.time)+"秒 "+xy(p)).join(" → "):xy(cameraAt(plan,t))));
  if(t==null && plan.motion.trim()) lines.push("摄影机运动 "+plan.motion.trim());
  if(plan.note.trim()) lines.push(plan.note.trim());
  return lines.length ? ["【场景调度 · "+(t==null?rounded(plan.duration)+"秒":rounded(t)+"秒定格")+"】",
    "按原场景图落位，左上为原点，向右和向下为正，朝向从正右顺时针计。近景遮挡远景，保留实景透视与接触阴影。成片禁止绘制任何标记、骨架、轨迹或文字。",...lines].join("\n") : "";
}
export function retimeDirecting(plan:SceneDirecting,duration:number) {
  if(duration===plan.duration) return plan;
  const scale=duration/plan.duration;
  const timed=<T extends {time:number}>(key:T)=>({...key,time:Math.min(duration,key.time*scale)});
  return {...plan,duration,camera:plan.camera.map(timed),actors:plan.actors.map(a=>({...a,keys:a.keys.map(timed)}))};
}
