import { listWritingProjectChoices, openProject, type Project } from './projectStore';

export const localCanvasId = 'localProject';
export const localCanvasOpenedKey = 'lum:localCanvasOpenedAt';
export const stills = ['雾江', '沙丘', '海岸', '雨夜'];
export type CanvasProject = Pick<Project, 'id' | 'name' | 'openedAt' | 'trashedAt'>;
export type CoverOptions = { starred?: boolean; artwork?: number };

export function readPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function rememberPreference(key: string, value: string) {
  try { localStorage.setItem(key,value); } catch { /* Preferences are optional. */ }
}
export function projectOptions(id: string): CoverOptions {
  try {
    const options = JSON.parse(readPreference('lum:gallery:' + id) || '{}');
    return {starred:options.starred === true, artwork:Number.isInteger(options.artwork) && stills[options.artwork] ? options.artwork : undefined};
  } catch { return {}; }
}
export function saveProjectOptions(id: string, options: CoverOptions) {
  localStorage.setItem('lum:gallery:' + id,JSON.stringify(options));
}
export function defaultArt(id: string) {
  if (id === localCanvasId || id === 'legacy') return 0;
  let code = 0;
  for (const letter of id) code = (31 * code + letter.charCodeAt(0)) >>> 0;
  return code % stills.length;
}

export async function listCanvasProjects(includeTrash = false): Promise<CanvasProject[]> {
  const rows = await listWritingProjectChoices(includeTrash);
  const last = Number(readPreference(localCanvasOpenedKey)) || 0;
  const result: CanvasProject[] = rows.map(project => ({
    id:project.id, name:project.name, trashedAt:project.trashedAt,
    openedAt:Math.max(project.openedAt || project.createdAt, project.id === 'legacy' ? last : 0),
  }));
  // The legacy database and the default canvas share one workspace on disk.
  if (!result.some(p => p.id === 'legacy' && !p.trashedAt)) result.push({id:localCanvasId,name:'本地画布',openedAt:last});
  return result.sort((a,b)=>b.openedAt-a.openedAt);
}

export async function openCanvasProject(id: string) {
  if (id === localCanvasId) location.assign('/?view=canvas');
  else await openProject(id,'canvas');
}
