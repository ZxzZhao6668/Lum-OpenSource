import { canvasOrigin, lumBridgeType } from '../runtimeConfig';
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./lumWorkspace.css";
import { currentProjectId } from "../projects/projectIdentity";
import { getProject, renameProject } from "../projects/projectStore";
import {WritingManuscriptsPanel} from './WritingManuscriptsPanel';
import {installWritingBookBridge} from './writingBookBridge';
import {installAdoptionBridge} from './adoptionBridge';
import {produceWritingScene, requestedScene, sceneReference, sceneUrl} from './sceneProduction';
import {prepareWorkspaceNavigation} from './productionBridge';
import {showToast} from '../ui/toast';
import {installProjectSetupBridge} from './projectSetupBridge';
import {installStoryGridBridge} from './storyGridBridge';
import {installPrevisSkillBridge} from '../skills/previsBridge';
import { CanvasProjectSwitcher, type CanvasProjectSwitcherHandle, type CoordinateProjectSwitch } from './CanvasProjectSwitcher';

const origin = canvasOrigin;

/** 设置与画布共用原版实例，隐藏而不卸载，避免中断后台任务。 */
export function LumWorkspace({ active, settingsOpen, onSettingsClose, onHome, onStoryboard, standalone = false, projectName, initialPanel = 'canvas', prepareProjectSwitch }: {
  active: boolean; settingsOpen: boolean; onSettingsClose: () => void; onHome: () => void; onStoryboard?: () => void; standalone?: boolean;
  projectName?: string;
  initialPanel?: 'canvas' | 'storyboard' | 'writing';
  prepareProjectSwitch?: CoordinateProjectSwitch;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const workspaceBody = useRef<HTMLDivElement>(null);
  const projectSwitcher = useRef<CanvasProjectSwitcherHandle>(null);
  const canvasToolsMounted = useRef(false);
  const [toolsReady, setToolsReady] = useState(false);
  const [sourceScene] = useState(() => initialPanel === 'canvas' ? requestedScene() : undefined);
  const [entry] = useState(() => {
    const params = new URLSearchParams({ project:currentProjectId && currentProjectId !== 'legacy' ? currentProjectId : 'localProject' });
    const episode = new URLSearchParams(location.search).get('episode');
    if (initialPanel === 'writing' && episode && /^[\w.-]{1,150}$/.test(episode)) params.set('episode',episode);
    return params;
  });
  const [sceneResult, setSceneResult] = useState<{ error?: string }>();
  const sceneRun = useRef<Promise<Awaited<ReturnType<typeof produceWritingScene>>>>(undefined);
  const [initialTheme] = useState(() => document.documentElement.dataset.lumTheme || 'lime');
  useEffect(()=>installPrevisSkillBridge(()=>frame.current?.contentWindow),[]);
  useEffect(()=>installAdoptionBridge(()=>frame.current?.contentWindow),[]);
  useEffect(()=>installProjectSetupBridge(()=>frame.current?.contentWindow),[]);
  useEffect(()=>installStoryGridBridge(()=>frame.current),[]);
  useLayoutEffect(() => installWritingBookBridge(() => frame.current?.contentWindow), []);
  const [connection,setConnection]=useState<'loading'|'ready'|'error'>('loading');
  const [settingsState,setSettingsState]=useState({open:settingsOpen,ready:false});
  if(settingsState.open!==settingsOpen)setSettingsState({open:settingsOpen,ready:false});
  const settingsReady=settingsOpen&&settingsState.open&&settingsState.ready;
  const [stageEditorOpen,setStageEditorOpen]=useState(false);
  const stageFullscreen=active&&stageEditorOpen&&!settingsOpen;
  const [attempt,setAttempt]=useState(0);
  const [connectionNoticeDismissed,setConnectionNoticeDismissed]=useState(false);
  const reconnectButton=useRef<HTMLButtonElement>(null);
  const [materialsOpen,setMaterialsOpen]=useState(false);
  const canvasAvailable = active && !settingsOpen && !stageFullscreen;
  const materialsVisible = canvasAvailable && materialsOpen;
  const scenePending = !!sourceScene && active && toolsReady && connection === 'ready' && !sceneResult;
  const sceneError = sceneResult?.error;
  const [displayName, setDisplayName] = useState(projectName || (currentProjectId ? '当前项目' : '本地画布'));
  useEffect(() => {
    const timer = setTimeout(() => setConnection(current => current === 'ready' ? current : 'error'), 12000);
    return () => clearTimeout(timer);
  }, [attempt]);
  const reconnect = () => {
    canvasToolsMounted.current = false;
    setToolsReady(false);
    sceneRun.current = undefined;
    setSceneResult(undefined);
    setMaterialsOpen(false);
    setConnection('loading');
    setConnectionNoticeDismissed(false);
    setSettingsState({open:settingsOpen,ready:false});
    setAttempt(current => current + 1);
  };
  useEffect(()=>{if(connectionNoticeDismissed&&connection==='error')reconnectButton.current?.focus();},[connectionNoticeDismissed,connection]);
  useEffect(() => {
    if (materialsVisible) workspaceBody.current?.querySelector<HTMLButtonElement>('.materialClose')?.focus();
  }, [materialsVisible]);
  function focusProjectTools() {
    if (canvasToolsMounted.current) frame.current?.contentWindow?.postMessage({ type: 'lum:focusProjectTools' }, origin);
  }
  function closeMaterials() {
    setMaterialsOpen(false);
    focusProjectTools();
  }
  const latest = useRef({ settingsOpen, onSettingsClose, onHome, onStoryboard, active, canvasAvailable, connection, displayName, materialsVisible });
  useLayoutEffect(() => {
    latest.current = { settingsOpen, onSettingsClose, onHome, onStoryboard, active, canvasAvailable, connection, displayName, materialsVisible };
  }, [settingsOpen, onSettingsClose, onHome, onStoryboard, active, canvasAvailable, connection, displayName, materialsVisible]);
  function syncProjectTools() {
    if (!canvasToolsMounted.current) return;
    const { displayName, onStoryboard, materialsVisible } = latest.current;
    frame.current?.contentWindow?.postMessage({
      type: 'lum:projectToolsContext', projectName: displayName, canOpenStoryboard: !!onStoryboard, materialsOpen: materialsVisible,
    }, origin);
  }
  const syncCanvasActive = () => {
    const { active, settingsOpen } = latest.current;
    frame.current?.contentWindow?.postMessage({ type: "laper:canvasActive", active: active && !settingsOpen }, origin);
  };
  const nameRevision = useRef(0);
  const syncName = () => {
    const target = frame.current?.contentWindow;
    if (!target) return;
    const revision = ++nameRevision.current;
    if (!currentProjectId) {
      target.postMessage({type:'laper:projectName',name:'本地画布',editable:false},origin);
      return;
    }
    void getProject(currentProjectId).then(project => {
      if (!project || revision !== nameRevision.current || frame.current?.contentWindow !== target) return;
      setDisplayName(project.name);
      target.postMessage({type:'laper:projectName',name:project.name,editable:!project.trashedAt},origin);
    }).catch(() => showToast('暂时无法读取项目名称，请检查项目是否可用'));
  };
  const syncSettings = () => {
    const target = frame.current?.contentWindow;
    if (!target || latest.current.connection !== 'ready') return;
    target.postMessage({ type: 'lum:appearanceRequest' }, origin);
    target.postMessage({ type: "laper:settings", open: latest.current.settingsOpen }, origin);
    syncName();
  };
  useLayoutEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      const type = lumBridgeType(event.data?.type);
      if (type === 'lum:renameProject' && event.ports[0]) {
        const port = event.ports[0];
        const { name, previousName, projectId } = event.data;
        if (!currentProjectId || projectId !== entry.get('project') || !latest.current.active ||
          typeof previousName !== 'string' || typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
          port.postMessage({error:'请在当前项目输入 1 至 120 字的名称'});
          port.close();
          return;
        }
        nameRevision.current++;
        void renameProject(currentProjectId,name,previousName).then(() => {
          port.postMessage({name:name.trim()});
          window.dispatchEvent(new Event('dsh:project-renamed'));
        }, error => {
          port.postMessage({error:error instanceof Error ? error.message : '项目改名失败'});
          syncName();
        }).finally(() => port.close());
        return;
      }
      if (type === "lum:workspaceReady" && frame.current) {
        frame.current.dataset.workspaceReady = event.data.ready === true ? 'true' : 'false';
      }
      if (type === "lum:ready") {
        // 画布自行刷新时，连接状态未变，也要重新同步宿主状态。
        if (latest.current.connection === 'ready') {
          syncCanvasActive();
          syncSettings();
        } else setConnection('ready');
      }
      if (type === "lum:settingsClosed") latest.current.onSettingsClose();
      if (type === "lum:settingsOpened" && latest.current.settingsOpen) setSettingsState({open:true,ready:true});
      if (type === "lum:home") latest.current.onHome();
      if (type === 'lum:returnWritingScene' && latest.current.canvasAvailable) {
        const source = sceneReference(event.data.scene?.episodeId, event.data.scene?.sceneBlockId);
        if (source && event.data.scene.projectId === source.projectId) {
          void prepareWorkspaceNavigation('leave', true).then(() => location.assign(sceneUrl('writing', source))).catch(error => showToast(String(error)));
        }
      }
      if (type === "lum:stagePresentation" && typeof event.data.open === 'boolean') setStageEditorOpen(event.data.open);
      if (type === 'lum:projectToolsMounted' && typeof event.data.visible === 'boolean') {
        canvasToolsMounted.current = event.data.visible;
        setToolsReady(event.data.visible);
        if (event.data.visible) syncProjectTools();
        else setMaterialsOpen(false);
      }
      if (type !== 'lum:projectToolsAction' || !canvasToolsMounted.current) return;
      const current = latest.current;
      if (!current.canvasAvailable || current.connection !== 'ready') return;
      const iframe = frame.current?.getBoundingClientRect();
      switch (event.data.action) {
        case 'projects':
          if (iframe && typeof event.data.anchorBottom === 'number' && Number.isFinite(event.data.anchorBottom)) {
            projectSwitcher.current?.open(iframe.top + Math.max(0, Math.min(iframe.height, event.data.anchorBottom)) + 8);
          }
          break;
        case 'home': current.onHome(); break;
        case 'manuscripts': setMaterialsOpen(open => !open); break;
        case 'storyboard': current.onStoryboard?.(); break;
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  useLayoutEffect(() => {
    if (connection === 'ready') syncCanvasActive();
  }, [active, settingsOpen, connection]);
  useEffect(() => {
    if (!sourceScene || !scenePending) return;
    let live = true;
    sceneRun.current ??= produceWritingScene(sourceScene);
    void sceneRun.current.then(result => {
      if (!live) return;
      if (result.conflicts.length) showToast('已定位场次分组，保留画布中手动修改的素材：' + result.conflicts.join('、'));
      setSceneResult({});
    }).catch(error => { if (live) setSceneResult({ error: error instanceof Error ? error.message : String(error) }); });
    return () => { live = false; };
  }, [sourceScene, scenePending]);
  useEffect(syncProjectTools, [displayName, onStoryboard, materialsVisible]);
  useEffect(syncSettings, [settingsOpen, connection]);
  useEffect(() => {
    if (active && connection === 'ready' && !standalone) frame.current?.contentWindow?.postMessage({type:'laper:workspacePanel',panel:'canvas'},origin);
  }, [active,connection,standalone]);
  useEffect(() => { window.addEventListener('dsh:project-renamed',syncSettings); return()=>window.removeEventListener('dsh:project-renamed',syncSettings); },[]);
  return (
    <section className={`dsh-lum-workspace dsh-toonflow-workspace${settingsOpen ? " is-settings" : ""}${standalone ? " is-standalone" : ""}${stageFullscreen ? " is-stage-fullscreen" : ""}`} data-connection={connection} data-settings-ready={settingsReady} hidden={!active && !settingsOpen} aria-label={settingsOpen?'Lum 设置':'Lum 画布工作区'}>
      {settingsOpen && <header className="dsh-lum-header dsh-toonflow-header">
        <button type="button" onClick={onSettingsClose}>← 关闭设置</button>
        <span>项目设置</span>
        {connection==='error'&&connectionNoticeDismissed&&<button ref={reconnectButton} type="button" onClick={reconnect}>重新连接画布</button>}
      </header>}
      {canvasAvailable && <CanvasProjectSwitcher projectName={displayName} ready={connection === 'ready'} prepareSwitch={prepareProjectSwitch} control={projectSwitcher} onClose={focusProjectTools} />}
      {canvasAvailable && connection==='error' && connectionNoticeDismissed && <div className="canvasRecoveryActions">
        <button className="canvasRecoveryButton" ref={reconnectButton} type="button" onClick={reconnect}>重新连接画布</button>
        <button className="canvasRecoveryButton" type="button" onClick={onHome}>返回首页</button>
      </div>}
      {connection!=='ready'&&!connectionNoticeDismissed&&<div className="canvasConnectionNotice" role="group" aria-label="画布连接提示" onKeyDown={event=>{if(event.key==='Escape'&&connection==='error'){event.preventDefault();event.stopPropagation();setConnectionNoticeDismissed(true);}}}>
        <span role="status" aria-live="polite">{connection==='loading'?'正在连接本地画布…':import.meta.env.VITE_LUM_DESKTOP==='1'?'画布连接未就绪，请重新连接；如仍失败，请退出后重新打开 Lum。':'未连接到画布服务，请运行“启动Lum.cmd”。'}</span>
        {connection==='error'&&<div className="canvasConnectionActions"><button type="button" onClick={reconnect}>重新连接</button>{canvasAvailable&&<button type="button" onClick={onHome}>返回首页</button>}<button type="button" aria-label="关闭连接提示" onClick={()=>setConnectionNoticeDismissed(true)}>关闭提示</button></div>}
      </div>}
      <div className="productionWorkspaceBody" ref={workspaceBody}>
        {canvasAvailable && (scenePending || sceneError) && <div className="canvasConnectionNotice" role="status">
          {sceneError || '正在定位场次并同步关联资料…'}
          {sceneError && <button type="button" onClick={() => { sceneRun.current = undefined; setSceneResult(undefined); }}>重新定位场次</button>}
        </div>}
        {materialsVisible && <WritingManuscriptsPanel ready={connection==='ready'} close={closeMaterials} />}
        <iframe ref={frame} onLoad={() => setStageEditorOpen(false)}
          key={attempt}
          data-production-frame="true"
          title="Lum 画布"
          src={`${origin}/?${entry}&lumTheme=${encodeURIComponent(initialTheme)}#/embeddedWorkspace?panel=${initialPanel}`}
          allow="clipboard-read; clipboard-write; microphone; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    </section>
  );
}

