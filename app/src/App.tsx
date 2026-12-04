import { lazy, Suspense, useEffect, useState } from 'react';
import { currentProjectId } from './projects/projectIdentity';
import { getProject, type Project } from './projects/projectStore';
import { LaunchHome } from './projects/launchHome';
import { showToast } from './ui/toast';

const WorkspaceHost = lazy(async () => ({ default: (await import('./writing/WorkspaceHost')).WorkspaceHost }));
const ProjectHome = lazy(async () => ({ default: (await import('./projects/ProjectHome')).ProjectHome }));
const LumWorkspace = lazy(async () => ({ default: (await import('./canvas/LumWorkspace')).LumWorkspace }));

async function returnHome() {
  try {
    const { prepareWorkspaceNavigation } = await import('./canvas/productionBridge');
    await prepareWorkspaceNavigation('leave');
  }
  catch (error) { showToast(error instanceof Error ? error.message : '画布保存失败，已保留当前页面'); return; }
  location.assign('/');
}

function ProjectWorkspace({ id }: { id: string }) {
  const [project,setProject]=useState<Project>();const [error,setError]=useState('');
  useEffect(()=>{let active=true;void getProject(id).then(value=>{if(!active)return;if(!value||value.trashedAt)setError('项目不存在或已移入回收站，请返回首页恢复。');else setProject(value);}).catch(e=>{if(active)setError(String(e));});return()=>{active=false;};},[id]);
  if(error)return <div className="localPageBody" role="alert">{error} <a href="/">返回首页</a></div>;
  return project ? <WorkspaceHost projectKind={project.kind} projectName={project.name}/> : <p role="status">正在打开项目…</p>;
}
function AppRoute() {
  const view=new URLSearchParams(location.search).get('view');
  const [settingsOpen,setSettingsOpen]=useState(view==='settings');
  const [settingsMounted,setSettingsMounted]=useState(view==='settings');
  const openSettings=()=>{setSettingsMounted(true);setSettingsOpen(true);};
  if(view==='canvas')return <LumWorkspace standalone active settingsOpen={false} onHome={()=>void returnHome()} onSettingsClose={()=>{}}/>;
  if(currentProjectId)return <ProjectWorkspace id={currentProjectId}/>;
  return <>
    <div style={{height:'100%'}} inert={settingsOpen}>{view==='writing'?<ProjectHome onSettings={openSettings}/>:<LaunchHome onSettings={openSettings}/>}</div>
    {settingsMounted&&<LumWorkspace standalone active={false} settingsOpen={settingsOpen} onHome={()=>void returnHome()} onSettingsClose={()=>setSettingsOpen(false)}/>}
  </>;
}

export function App() {
  return <Suspense fallback={<p role="status" className="localStatus">正在打开工作区…</p>}><AppRoute /></Suspense>;
}
