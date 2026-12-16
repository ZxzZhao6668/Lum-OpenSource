import type {DataDB} from '../data/db';
import {sceneRef,UNASSIGNED_SCENE} from '../script/sceneIdentity';
import type {ScriptBlock} from '../writing/documentStore';
import type {Chapter} from './writingBook';
import {scriptBlocks} from './writingBookText';

/** Consume the original blocks in order. A newline between blocks belongs to
 * the text as well, so a cut next to it may need a fresh empty boundary block. */
export function partitionScript(source:ScriptBlock[], parts:Chapter[]):ScriptBlock[][] {
  if (!source.some(block => block.text.trim())) return parts.map(part => scriptBlocks([],part.text));
  const blocks = source.map(block => ({...block,text:block.text.replace(/\r\n?/g,'\n')}));
  const used = new Set<string>();
  let pos = 0, offset = 0;
  return parts.map(part => {
    const rows:ScriptBlock[] = [];
    let remaining = part.text.length;
    while (true) {
      const block = blocks[pos];
      if (!block) throw Error('原稿段落与拆分预览不一致，请重新预览。');
      const text = block.text.slice(offset,offset + remaining);
      if (block.type === 'scene' && text && text !== block.text) throw Error('不能从场次标题中间拆分，请调整分界。');
      if ((text || !block.text) && !used.has(block.id)) {
        rows.push({...block,text});
        used.add(block.id);
      } else {
        rows.push({id:crypto.randomUUID(),type:text ? block.type : 'action',text});
      }
      offset += text.length;
      remaining -= text.length;
      if (!remaining) break;
      remaining--; // the implicit newline before the following block
      pos++;
      offset = 0;
    }
    if (rows.map(row => row.text).join('\n') !== part.text) throw Error('原稿换行与拆分预览不一致，请重新预览。');
    return rows;
  });
}

function unresolved():never {
  throw Error('原稿有无法确定归属的场次、分镜或素材关联。请先核对关联和分界，原稿未拆分。');
}

/** Like structuredTools.moveSceneAssets, but scoped to the book actually open
 * in the frame. saveDocument has already upgraded legacy scene references.
 * Any unresolved association aborts the enclosing docs transaction. */
export async function moveSplitReferences(store:DataDB, source:ScriptBlock[], parts:Chapter[], groups:ScriptBlock[][]) {
  const id = parts[0].id;
  const originals = new Map(source.map(block => [block.id,block.text.replace(/\r\n?/g,'\n')]));
  const blocks = new Map<string,string>();
  const scenes = new Map([[UNASSIGNED_SCENE,id]]);
  for (const [i,rows] of groups.entries()) {
    for (const row of rows) {
      if (originals.get(row.id) !== row.text) continue;
      blocks.set(row.id,parts[i].id);
      if (row.type === 'scene') scenes.set(sceneRef(row.id),parts[i].id);
    }
  }
  const updatedAt = Date.now();
  const save = (key:string,payload:unknown) => store.docs.put({key,payload,updatedAt});
  const [links,notes,views,canvas,board,production] = await store.docs.bulkGet([
    'entities:links:' + id,'scene:desc:' + id,'storyboard:' + id + ':views','scenes:canvas:' + id,
    'storyboard:' + id,'production:clips',
  ]);
  const record = (value:unknown):Record<string,unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) unresolved();
    return value as Record<string,unknown>;
  };
  async function regroup<T>(items:T[], owner:(item:T)=>string|undefined, write:(chapter:string,items:T[])=>Promise<string>) {
    const byChapter = new Map<string,T[]>([[id,[]]]);
    for (const item of items) {
      const target = owner(item) ?? unresolved();
      if (!byChapter.has(target)) byChapter.set(target,[]);
      byChapter.get(target)!.push(item);
    }
    if (byChapter.size > 1) {
      for (const [chapter,rows] of byChapter) await write(chapter,rows);
    }
  }
  for (const row of [links,notes,views,canvas]) {
    if (!row) continue;
    const data = record(row.payload);
    const entries = Object.entries(row === canvas ? record(data.nodes ?? {}) : data);
    const owners = row === links ? blocks : scenes;
    await regroup(entries,([key]) => owners.get(key),(chapter,values) => {
      const map = Object.fromEntries(values);
      const key = row === views ? 'storyboard:' + chapter + ':views' : row.key.slice(0,-id.length) + chapter;
      return save(key,row === canvas ? {...data,nodes:map} : map);
    });
  }
  const shotOwners = new Map<string,string>();
  if (board) {
    if (!Array.isArray(board.payload)) unresolved();
    await regroup(board.payload,value => {
      const shot = record(value);
      const owner = scenes.get(String(shot.sceneId)) ?? unresolved();
      if (typeof shot.id !== 'string' || shotOwners.has(shot.id)) unresolved();
      shotOwners.set(shot.id,owner);
      return owner;
    },(chapter,shots) => save('storyboard:' + chapter,shots));
  }
  if (production) {
    const data = record(production.payload);
    if (!Array.isArray(data.clips)) unresolved();
    const added = new Set(parts.slice(1).map(part => part.id));
    let changed = false;
    const clips = data.clips.map(value => {
      const clip = record(value);
      if (added.has(String(clip.episodeId))) unresolved();
      if (clip.episodeId !== id) return clip;
      const episodeId = scenes.get(String(clip.sceneId)) ?? unresolved();
      if (Array.isArray(clip.shotIds) && clip.shotIds.some(shotId => shotOwners.get(shotId) !== episodeId)) unresolved();
      if (episodeId === id) return clip;
      changed = true;
      return {...clip,episodeId,updatedAt};
    });
    if (changed) await save(production.key,{...data,clips});
  }
}
