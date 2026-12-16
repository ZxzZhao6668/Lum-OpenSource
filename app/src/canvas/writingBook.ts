import {DataDB} from '../data/db';
import type {EpisodeEntry, EpisodeIndex} from '../episode/episodeManager';
import {projectDatabaseName} from '../projects/projectIdentity';
import {requireOpenableProject} from '../projects/projectStore';
import {createEpisodeDocument, readDocument, saveDocument, validateBlocks} from '../writing/documentStore';
import {editOutline, readOutline, scriptBlocks} from './writingBookText';
import {partitionScript, moveSplitReferences} from './writingBookSplit';

export type Chapter = {id:string; title:string; text:string; outline:string};
export type ArchivedChapter = {id:string; title:string; at:number};
type ArchivedEntry = EpisodeEntry & {archivedAt?:number; archivedPosition?:number};
type BookIndex = Omit<EpisodeIndex,'archived'> & {archived?:ArchivedEntry[]};
type Outline = {id:string; title:string; html:string};
type Outlines = {active:number; docs:Outline[]};
const indexKey = 'episode:ep_001';

function conflict(): never {
  const error = Error('本章已在其他窗口修改或归档，请保留本次编辑并重新载入。');
  error.name = 'WritingConflict';
  throw error;
}

async function withBook<T>(projectId:string, mode:'r'|'rw', action:(store:DataDB,index:BookIndex)=>Promise<T>) {
  await requireOpenableProject(projectId);
  const store = new DataDB(projectDatabaseName(projectId));
  try {
    return await store.transaction(mode, store.docs, async () => {
      const row = await store.docs.get(indexKey);
      const index:BookIndex = row ? row.payload as BookIndex : {
        collapsed:false, chapters:[{id:'ep_001', episodeId:'ep_001', title:'未分章草稿', draft:true}],
      };
      if (!Array.isArray(index?.chapters) || !index.chapters.length || !Array.isArray(index.archived ?? [])) {
        throw Error('章节目录不可用，请检查项目原稿。');
      }
      const ids = new Set<string>();
      const archived = index.archived ?? [];
      const firstArchived = archived.some(entry => (entry.episodeId ?? entry.id) === 'ep_001');
      for (const [i, chapter] of [...index.chapters,...archived].entries()) {
        chapter.episodeId ??= i === 0 && !firstArchived ? 'ep_001' : chapter.id;
        if (typeof chapter.episodeId !== 'string' || !chapter.episodeId || /[:\s\0]/.test(chapter.episodeId) || ids.has(chapter.episodeId)) {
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

function archiveList(index:BookIndex):ArchivedChapter[] {
  return (index.archived ?? []).map(row => ({id:row.episodeId,title:row.title,at:row.archivedAt ?? 0}));
}

async function snapshot(store:DataDB,index:BookIndex) {
  const chapters:Chapter[] = [];
  // 大目录分批读取，缩短恢复时占用写事务的时间，按原目录顺序返回。
  for (let i = 0; i < index.chapters.length; i += 48) {
    const rows = await Promise.all(index.chapters.slice(i,i+48).map(entry => readChapter(store,entry)));
    chapters.push(...rows.map(row => row.chapter));
  }
  return {chapters,archived:archiveList(index)};
}

export function readWritingBook(projectId:string) {
  return withBook(projectId,'r',snapshot);
}

function same(a:Chapter,b:Chapter) {
  return a.title === b.title && a.text === b.text && a.outline === b.outline;
}

function checkOrder(index:BookIndex, before:Chapter[]) {
  if (index.chapters.length !== before.length || index.chapters.some((row,i) => row.episodeId !== before[i].id)) conflict();
}

// 原位按包含回收站的完整目录计算，相邻章节按任意先后恢复都能回到原顺序。
function fullPosition(index:BookIndex, activePosition:number) {
  const slots = (index.archived ?? []).flatMap(entry => entry.archivedPosition ?? []).sort((a,b) => a - b);
  let position = activePosition;
  for (const slot of slots) {
    if (slot > position) break;
    position++;
  }
  return position;
}

export function moveWritingChapter(projectId:string, before:Chapter[], previousArchive:ArchivedChapter[],
  action:'archive'|'restore', chapterId:unknown) {
  return withBook(projectId,'rw',async (store,index) => {
    checkOrder(index,before);
    const archived = index.archived ??= [];
    if (archived.length !== previousArchive.length || archiveList(index).some((row,i) =>
      row.id !== previousArchive[i].id || row.at !== previousArchive[i].at || row.title !== previousArchive[i].title)) conflict();
    if (action === 'archive') {
      const position = index.chapters.findIndex(row => row.episodeId === chapterId);
      if (position < 0) conflict();
      if (index.chapters.length === 1) throw Error('至少需要保留一集，请先新建一集。');
      const entry = index.chapters[position];
      if (!same(before[position],(await readChapter(store,entry)).chapter)) conflict();
      const archivedPosition = fullPosition(index,position);
      index.chapters.splice(position,1);
      archived.push({...entry,archivedPosition,archivedAt:Date.now()});
    } else {
      const found = archived.findIndex(row => row.episodeId === chapterId);
      if (found < 0) conflict();
      if (index.chapters.length >= 20000) throw Error('恢复后目录不能超过 2 万章。');
      const [{archivedPosition,archivedAt:_,...entry}] = archived.splice(found,1);
      // 旧版仅保留了归档内容，没有原位信息，沿用旧版的末尾恢复规则。
      const position = archivedPosition == null ? index.chapters.length :
        archivedPosition - archived.filter(row => row.archivedPosition != null && row.archivedPosition < archivedPosition).length;
      index.chapters.splice(Math.max(0,position),0,entry);
      index.collapsed = false;
    }
    const next = await snapshot(store,index);
    await store.docs.put({key:indexKey,payload:index,updatedAt:Date.now()});
    return next;
  });
}

export function isWritingChapterCurrent(projectId:string, expected:Chapter):Promise<boolean> {
  return withBook(projectId,'r',async (store,index) => {
    const entry = index.chapters.find(ch => ch.episodeId === expected.id);
    return !!entry && same(expected,(await readChapter(store,entry)).chapter);
  });
}

/** The frame confirms cuts, never arbitrary document edits or a new directory. */
export async function splitWritingChapter(projectId:string, before:Chapter[], chapterId:unknown, value:unknown):Promise<Chapter[]> {
  const at = before.findIndex(ch => ch.id === chapterId);
  const previous = before[at];
  if (!previous) conflict();
  if (!Array.isArray(value) || value.length < 2 || value.length > 300) throw Error('每次可拆成 2 至 300 章。');
  if (before.length + value.length - 1 > 20000) throw Error('拆分后目录不能超过 2 万章。');
  const ids = new Set<string>();
  const parts:Chapter[] = value.map((part,i) => {
    if (!part || typeof part.id !== 'string' || (i === 0 ? part.id !== previous.id :
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(part.id))) throw Error('拆分章节标识无效。');
    if (typeof part.title !== 'string' || !part.title.trim() || part.title.length > 120) throw Error('章节标题需为 1—120 字。');
    if (typeof part.text !== 'string' || !part.text.trim()) throw Error('拆分后每章都需要有正文。');
    if (i > 0) ids.add(part.id.toLowerCase());
    return {id:part.id,title:part.title,text:part.text,outline:i === 0 ? previous.outline : ''};
  });
  if (ids.size !== parts.length - 1 || parts.map(part => part.text).join('') !== previous.text) {
    throw Error('拆分方案与原稿不符，请重新预览。');
  }
  return withBook(projectId,'rw',async (store,index) => {
    checkOrder(index,before);
    const entry = index.chapters[at];
    const {chapter,body,marker,migrated} = await readChapter(store,entry);
    if (!same(previous,chapter)) conflict();
    if ([...index.chapters,...(index.archived ?? [])].some(row => ids.has(row.id.toLowerCase()) || ids.has(row.episodeId?.toLowerCase()))) conflict();
    // Also reject orphaned documents or scene records with a proposed ID.
    const keys = await store.docs.toCollection().primaryKeys();
    if (keys.some(key => key.split(':').some(token => ids.has(token.toLowerCase())))) conflict();
    const source = !body && chapter.id !== 'ep_001' ? await createEpisodeDocument(chapter.id,store) : await readDocument(chapter.id,store);
    const groups = partitionScript(source.blocks,parts);
    const added:EpisodeEntry[] = [];
    for (const [i,part] of parts.entries()) {
      const doc = i === 0 ? source : await createEpisodeDocument(part.id,store);
      await saveDocument(part.id,groups[i],doc.revision,store);
      if (i === 0) continue;
      added.push({id:part.id,episodeId:part.id,title:part.title,content:''});
      await store.docs.add({key:'outline:' + part.id,updatedAt:Date.now(),
        payload:{active:0,docs:[{id:'outline',title:'大纲',html:'<p></p>'}]}});
    }
    await moveSplitReferences(store,source.blocks,parts,groups);
    if (!migrated) {
      const migratedAt = Date.now();
      await store.docs.add({key:marker,updatedAt:migratedAt,payload:{
        migratedAt,...(entry.content?.trim() ? {preservedLegacyText:entry.content} : {}),
      }});
    }
    entry.title = parts[0].title;
    delete entry.draft;
    const position = fullPosition(index,at);
    for (const row of index.archived ?? []) {
      if (row.archivedPosition != null && row.archivedPosition > position) row.archivedPosition += added.length;
    }
    index.chapters.splice(at + 1,0,...added);
    index.collapsed = false;
    await store.docs.put({key:indexKey,payload:index,updatedAt:Date.now()});
    return [...before.slice(0,at),...parts,...before.slice(at + 1)];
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
    checkOrder(index,before);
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
          || index.chapters.some(ch => ch.id === id) || index.archived?.some(ch => ch.episodeId === id || ch.id === id)
          || await store.docs.get('outline:' + id)) conflict();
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
