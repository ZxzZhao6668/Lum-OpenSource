import { lazy, Suspense, useEffect, useState } from 'react';
import { currentProjectId } from './projects/projectIdentity';
import { requireOpenableProject, type Project } from './projects/projectStore';
import { ProjectHome } from './projects/ProjectHome';
import { showToast } from './ui/toast';

const LumWorkspace = lazy(async () => ({ default: (await import('./canvas/LumWorkspace')).LumWorkspace }));

async function returnHome() {
  try {
    const { prepareWorkspaceNavigation } = await import('./canvas/productionBridge');
    await prepareWorkspaceNavigation('leave');
  }
  catch (error) {
    showToast(error instanceof Error ? error.message : '画布保存失败，已保留当前页面');
    return;
  }
  location.assign('/?view=projects');
}

type StartPanel = 'writing' | 'storyboard' | 'canvas';

function ProjectWorkspace({ id, panel }: { id: string; panel: StartPanel }) {
  const [project, setProject] = useState<Project>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void requireOpenableProject(id).then(value => {
      if (active) setProject(value);
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : String(e)); });
    return () => { active = false; };
  }, [id]);

  if (error) return <div className="localPageBody" role="alert">{error} <a href="/?view=projects">返回画布项目</a></div>;
  if (!project) return <p role="status" className="localStatus">正在打开项目…</p>;
  return <LumWorkspace standalone active settingsOpen={false} projectName={project.name} initialPanel={panel}
    onHome={returnHome} onSettingsClose={() => {}} />;
}

function AppRoute() {
  const query = new URLSearchParams(location.search);
  const view = query.get('view');
  const requested = query.get('panel');
  // Old manuscript bookmarks open the writing tab within the same canvas project.
  const writing = requested === 'writing' || view === 'writing' || (!view && !requested && currentProjectId);
  const panel: StartPanel = requested === 'storyboard' ? 'storyboard' : writing ? 'writing' : 'canvas';
  const [settingsOpen, setSettingsOpen] = useState(view === 'settings');
  const [settingsMounted, setSettingsMounted] = useState(view === 'settings');
  const openSettings = () => { setSettingsMounted(true); setSettingsOpen(true); };

  if (currentProjectId) return <ProjectWorkspace id={currentProjectId} panel={panel} />;
  if (view === 'canvas') {
    return <LumWorkspace standalone active initialPanel={panel} settingsOpen={false}
      onHome={returnHome} onSettingsClose={() => {}} />;
  }
  return <>
    <div style={{ height: '100%' }} inert={settingsOpen}><ProjectHome onSettings={openSettings} /></div>
    {settingsMounted && <LumWorkspace standalone active={false} settingsOpen={settingsOpen}
      onHome={returnHome} onSettingsClose={() => setSettingsOpen(false)} />}
  </>;
}

export function App() {
  return <Suspense fallback={<p role="status" className="localStatus">正在打开工作区…</p>}><AppRoute /></Suspense>;
}
