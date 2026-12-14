import {DataDB} from '../data/db';
import type {EpisodeEntry, EpisodeIndex} from '../episode/episodeManager';
import {projectDatabaseName} from '../projects/projectIdentity';
import {requireOpenableProject} from '../projects/projectStore';
import {createEpisodeDocument, readDocument, saveDocument, validateBlocks} from '../writing/documentStore';
import {editOutline, readOutline, scriptBlocks} from './writingBookText';

export type Chapter = {id:string; title:string; text:string; outline:string};
type Outline = {id:string; title:string; html:string};
type Outlines = {active:number; docs:Outline[]};
const indexKey = 'episode:ep_001';

function conflict(): never {
  const error = Error('本章已在其他窗口修改或归档，请保留本次编辑并重新载入。');
  error.name = 'WritingConflict';
  throw error;
}

async function withBook<T>(projectId:string, mode:'r'|'rw', action:(store:DataDB,index:EpisodeIndex)=>Promise<T>) {
  await requireOpenableProject(projectId);
  const store = new DataDB(projectDatabaseName(projectId));
  try {
    return await store.transaction(mode, store.docs, async () => {
      const row = await store.docs.get(indexKey);
      const index = row ? row.payload as EpisodeIndex : {
        collapsed:false, chapters:[{id:'ep_001', episodeId:'ep_001', title:'未分章草稿', draft:true}],
      };
      if (!index?.chapters?.length) throw Error('章节目录不可用，请检查项目原稿。');
      const ids = new Set<string>();
      for (const [i, chapter] of index.chapters.entries()) {
        chapter.episodeId ??= i === 0 ? 'ep_001' : chapter.id;
        if (!chapter.episodeId || /[:\s\0]/.test(chapter.episodeId) || ids.has(chapter.episodeId)) {
          throw Error('章节标识无效或重复，请检查项目原稿。');
        }
        ids.add(chapter.episodeId);
      }
      return action(store,index);
    });
  } finally { store.close(); }
}

// 同首页章节迁移规则。只在用户真正修改正文时写入原始备份和版本信息。
async function readChapter(store:DataDB, entry:EpisodeEntry) {
  const id = entry.episodeId;
  const marker = 'chapter:migrated:' + entry.id;
  const [body, outlines, migrated] = await store.docs.bulkGet(['script:' + id, 'outline:' + id, marker]);
  const blocks = body ? validateBlocks(body.payload) : [];
  const legacy = !migrated && entry.content?.trim() && !blocks.some(block => block.text.trim());
  const script = legacy ? entry.content! : blocks.map(block => block.text).join('\n');
  const state:Outlines = outlines ? outlines.payload as Outlines : {active:0,docs:[]};
  if (!Array.isArray(state?.docs)) throw Error('大纲文档格式异常，请检查原稿或从备份恢复。');
  const main = state.docs.findLast(doc => doc.title === '本章大纲' && doc.id !== 'world')
    ?? state.docs.find(doc => doc.id === 'outline') ?? state.docs.find(doc => doc.id !== 'world');
  const chapter:Chapter = {
    id, title:entry.title, text:script.replace(/\r\n?/g,'\n'),
    outline:main ? readOutline(main.html) : '',
  };
  return {chapter, state, main, marker, migrated, body};
}

export function readWritingBook(projectId:string):Promise<Chapter[]> {
  return withBook(projectId,'r', async (store,index) => {
    const rows:Chapter[] = [];
    for (const entry of index.chapters) rows.push((await readChapter(store,entry)).chapter);
    return rows;
  });
}

function same(a:Chapter,b:Chapter) {
  return a.title === b.title && a.text === b.text && a.outline === b.outline;
}

export function isWritingChapterCurrent(projectId:string, expected:Chapter):Promise<boolean> {
  return withBook(projectId,'r',async (store,index) => {
    const entry = index.chapters.find(ch => ch.episodeId === expected.id);
    return !!entry && same(expected,(await readChapter(store,entry)).chapter);
  });
}

export async function saveWritingBook(projectId:string, before:Chapter[], after:Chapter[]):Promise<void> {
  const original = new Map(before.map(ch => [ch.id,ch]));
  if (new Set(after.map(ch => ch.id)).size !== after.length || before.some((ch,i) => ch.id !== after[i]?.id)) {
    throw Error('章节顺序已变化，请重新载入稿件。');
  }
  const changes = after.filter(ch => !original.has(ch.id) || !same(ch, original.get(ch.id)!));
  if (!changes.length) return;
  await withBook(projectId,'rw',async (store,index) => {
    let indexChanged = false;
    for (const next of changes) {
      const prev = original.get(next.id);
      const id = next.id;
      if ((!prev || prev.title !== next.title) && (!next.title.trim() || next.title.length > 120)) {
        throw Error('章节标题需为 1—120 字。');
      }
      let entry = index.chapters.find(ch => ch.episodeId === id);
      if (!prev) {
        if (!/^(?:ep_)?[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) || entry
          || index.archived?.some(ch => ch.episodeId === id) || await store.docs.get('outline:' + id)) conflict();
        await createEpisodeDocument(id,store);
        entry = {id,episodeId:id,title:next.title,content:''};
        index.chapters.push(entry);
        index.collapsed = false;
        indexChanged = true;
      }
      if (!entry) conflict();
      const {chapter,state,main,marker,migrated,body} = await readChapter(store, entry);
      if (prev && !same(prev,chapter)) {
        if (same(next,chapter)) continue;
        conflict();
      }
      if (entry.title !== next.title) {
        entry.title = next.title;
        delete entry.draft;
        indexChanged = true;
      }
      if (next.text !== chapter.text) {
        const source = !body && id !== 'ep_001' ? await createEpisodeDocument(id,store) : await readDocument(id,store);
        const blocks = scriptBlocks(source.blocks, next.text);
        await saveDocument(id,blocks,source.revision,store);
        if (!migrated) {
          const migratedAt = Date.now();
          await store.docs.put({key:marker,updatedAt:migratedAt,payload:{
            migratedAt,...(entry.content?.trim() ? {preservedLegacyText:entry.content} : {}),
          }});
        }
      }
      if (!prev || next.outline !== chapter.outline) {
        const html = editOutline(main?.html ?? '',next.outline);
        if (main) main.html = html;
        else state.docs.push({id:'outline',title:'大纲',html});
        await store.docs.put({key:'outline:' + id,payload:state,updatedAt:Date.now()});
      }
    }
    if (indexChanged) await store.docs.put({key:indexKey,payload:index,updatedAt:Date.now()});
  });
}
