import corpus from './laper-public.json';
import {loadDoc} from '../data/db';
import {modal,node,action} from '../ui/localUi';
export const publicAutoPrompt=corpus.autoPrompt;
export async function openPublicPrompts(fill:(text:string)=>void){const kind=(await loadDoc<{kind:string}>('project:meta'))?.kind??'script';
 // The supplied merged translation corpus also contains cinema wording under
 // novel keys. Only verified writing categories are exposed in this workspace.
 const groups=Object.entries(kind==='novel'?corpus.starters.novel:corpus.starters.script).filter(([key])=>kind!=='novel'||['opening','plot','world'].includes(key));const {dialog,body}=modal('写作提示库');body.append(node('p','来自 Laper 公开客户端的写作起步提示。点击填入对话，发送前可以修改。','localMuted'));const category=node('select');category.setAttribute('aria-label','提示分类');for(const [key,group]of groups){const o=node('option',group.label);o.value=key;category.append(o);}const list=node('div','','localGrid');const render=()=>{list.replaceChildren();for(const prompt of groups.find(([key])=>key===category.value)?.[1].prompts??[])list.append(action(prompt,()=>{fill(prompt);dialog.close();}));};category.onchange=render;body.append(category,list);render();}
