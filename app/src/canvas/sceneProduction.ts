import { db, loadDoc, saveDoc } from '../data/db';
import { currentProjectId } from '../projects/projectIdentity';
import { collectProductionMaterials, expandMaterialSelection, readProductionSnapshot } from './productionMaterials';
import { sendProductionMaterials } from './productionBridge';

export interface WritingScene { projectId: string; episodeId: string; sceneBlockId: string }

export function sceneReference(episodeId: unknown, sceneBlockId: unknown): WritingScene | undefined {
  if (!currentProjectId || typeof episodeId !== 'string' || typeof sceneBlockId !== 'string' ||
      ![episodeId, sceneBlockId].every(id => /^[\w.-]{1,150}$/.test(id))) return;
  return { projectId: currentProjectId === 'legacy' ? 'localProject' : currentProjectId, episodeId, sceneBlockId };
}

export function sceneUrl(view: 'writing' | 'canvas', scene: WritingScene) {
  return '/?' + new URLSearchParams({ project: currentProjectId!, view, episode: scene.episodeId, scene: scene.sceneBlockId });
}

export function requestedScene() {
  const params = new URLSearchParams(location.search);
  return sceneReference(params.get('episode'), params.get('scene'));
}

export async function produceWritingScene(scene: WritingScene) {
  const key = 'production:scene:' + JSON.stringify([scene.episodeId, scene.sceneBlockId]);
  return navigator.locks.request(scene.projectId + ':' + key, async () => {
    const catalog = await db.transaction('r', db.docs, db.entities, async () => {
      const snapshot = await readProductionSnapshot(scene.episodeId);
      const items = await collectProductionMaterials(snapshot);
      const source = items.find(item => item.key === `scene:${scene.episodeId}:${scene.sceneBlockId}`);
      if (!source) throw Error('来源场次已移除或归档，请返回写作选择场次');
      const descriptions = await loadDoc<Record<string, string>>('scene:desc:' + scene.episodeId);
      const description = descriptions?.['block:' + scene.sceneBlockId];
      if (description) source.text += '\n\n' + description;
      const assets = expandMaterialSelection(items, [source.key]).filter(item => item.kind === 'entity');
      return [source, ...assets];
    });
    const canvasId = await loadDoc<string>(key) ?? undefined;
    return sendProductionMaterials(catalog, undefined, { scene, canvasId, onBound: id => saveDoc(key, id) });
  });
}
