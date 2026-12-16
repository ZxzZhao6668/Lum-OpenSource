import { canvasOrigin } from '../runtimeConfig';
import { currentProjectId } from '../projects/projectIdentity';
import { createProject, listWritingProjectChoices, requireOpenableProject } from '../projects/projectStore';
import type { ArchivedChapter, Chapter } from './writingBook';

type Book = { projectId: string; token: string; chapters: Chapter[]; archived: ArchivedChapter[] };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function editedChapters(previous: Chapter[], value: unknown) {
  if (!Array.isArray(value) || value.length > 20000) throw Error('章节列表无效，请重新打开项目。');
  const result = new Map(previous.map(row => [row.id, row]));
  const seen = new Set<string>();
  for (const row of value) {
    if (!row || typeof row.id !== 'string' || seen.has(row.id) || (!result.has(row.id) && !uuid.test(row.id))
      || typeof row.title !== 'string' || typeof row.outline !== 'string' || typeof row.text !== 'string') {
      throw Error('章节内容无效，请先下载文稿备份。');
    }
    seen.add(row.id);
    result.set(row.id, {id:row.id, title:row.title, text:row.text, outline:row.outline});
  }
  return [...result.values()];
}

/** Keep the original snapshot in the owner of the database. A save can only
 * target the last book opened by this particular canvas frame. */
export function installWritingBookBridge(frame: () => Window | null | undefined) {
  let opened: Book | undefined;
  let disposed = false;
  let queue = Promise.resolve();
  let changes: BroadcastChannel | undefined;
  try {
    changes = new BroadcastChannel('lum:writingBook');
    changes.onmessage = ({data}) => {
      if (disposed || !opened || data?.projectId !== opened.projectId) return;
      frame()?.postMessage({type:'lum:writingBookChanged', projectId:opened.projectId}, canvasOrigin);
    };
  } catch { /* 没有跨窗口通知时，送入脚本前仍会读取数据库核对本章。 */ }
  function notify(projectId:string, episodeIds:string[]) {
    try {
      changes?.postMessage({projectId, episodeIds});
      window.dispatchEvent(new Event('dsh:content-updated'));
    } catch { /* 修改已提交，通知失败不影响保存结果。 */ }
  }
  const receive = (event: MessageEvent) => {
    const target = frame();
    if (!target || event.origin !== canvasOrigin || event.source !== target) return;
    const data = event.data;
    if (data?.type !== 'lum:writingBook' || typeof data.id !== 'string' || !uuid.test(data.id)) return;
    const respond = (result: object) => {
      if (!disposed && frame() === target) target.postMessage({type:'lum:writingReply', id:data.id, ...result}, canvasOrigin);
    };
    queue = queue.then(async () => {
      if (disposed || frame() !== target) return;
      if (data.action === 'list') {
        const projects = (await listWritingProjectChoices()).map(({id,name,kind}) => ({id,name,kind}));
        respond({projects, linked:currentProjectId});
        return;
      }
      const {readWritingBook, saveWritingBook, isWritingChapterCurrent, splitWritingChapter, moveWritingChapter} = await import('./writingBook');
      if (data.action === 'save' || data.action === 'verify' || data.action === 'split' ||
          data.action === 'archive' || data.action === 'restore') {
        if (!opened || opened.token !== data.token) throw Error('已切换写作项目，请下载未保存的文稿再重新载入。');
        const {projectId, chapters} = opened;
        if (data.action === 'archive' || data.action === 'restore') {
          if (typeof data.chapterId !== 'string') throw Error('请先选择章节。');
          const next = await moveWritingChapter(projectId,chapters,opened.archived,data.action,data.chapterId);
          opened = {...opened,...next};
          notify(projectId,[data.chapterId]);
          respond({saved:true,...next});
          return;
        }
        if (data.action === 'verify') {
          const expected = chapters.find(chapter => chapter.id === data.chapterId);
          respond({current: !!expected && await isWritingChapterCurrent(projectId, expected)});
          return;
        }
        if (data.action === 'split') {
          const next = await splitWritingChapter(projectId, chapters, data.chapterId, data.parts);
          opened.chapters = next;
          notify(projectId,data.parts.map((part:Chapter) => part.id));
          respond({saved:true, chapters:next});
          return;
        }
        const next = editedChapters(chapters, data.chapters);
        const episodeIds = next.filter((row,i) => row.title !== chapters[i]?.title || row.text !== chapters[i]?.text || row.outline !== chapters[i]?.outline).map(row => row.id);
        if (episodeIds.length) {
          await saveWritingBook(projectId, chapters, next);
          opened.chapters = next;
          notify(projectId,episodeIds);
        }
        respond({saved:true});
        return;
      }
      if (data.action !== 'open' && data.action !== 'create') return;
      if (data.action === 'open' && (typeof data.projectId !== 'string' || (data.projectId !== 'legacy' && !uuid.test(data.projectId)))) throw Error('项目编号无效。');
      if (data.action === 'create' && (typeof data.name !== 'string' || !['novel','script'].includes(data.kind))) throw Error('请填写项目名称并选择类型。');
      const project = data.action === 'create' ? await createProject(data.name, data.kind) : await requireOpenableProject(data.projectId);
      const {chapters,archived} = await readWritingBook(project.id);
      if (!chapters.length) throw Error('项目中没有可编辑的章节。');
      opened = {projectId:project.id, token:crypto.randomUUID(), chapters, archived};
      respond({...opened, name:project.name});
    }).catch(error => respond({
      problem:error instanceof Error ? error.message : '写作项目暂时不可用。',
      conflict:error instanceof Error && error.name === 'WritingConflict',
    }));
  };
  window.addEventListener('message', receive);
  return () => { disposed = true; changes?.close(); window.removeEventListener('message', receive); };
}
