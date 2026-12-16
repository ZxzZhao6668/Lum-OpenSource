import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { createProject, renameProject, trashProject } from './projectStore';
import { listCanvasProjects, localCanvasId, openCanvasProject, projectOptions, readPreference, rememberPreference, saveProjectOptions, stills, type CanvasProject, type CoverOptions } from './canvasProjects';
import { ProjectCover } from './projectCover';
import { HomeBackground, LaunchIntro, LumLogo } from './launchHome';
import './projectHome.css';

const paths = {
  plus:'M12 5v14M5 12h14', recent:'M12 7v5l3 2M3 11a9 9 0 1 1 2 7M3 5v6h6',
  all:'M4 5h6l2 2h8q1 0 1 1v10q0 1-1 1H4q-1 0-1-1V6q0-1 1-1Z',
  starred:'m12 3 2.85 5.8 6.4.9-4.63 4.5 1.09 6.36L12 17.55l-5.71 3.01 1.09-6.36-4.63-4.5 6.4-.9Z',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M10 2h4l.6 2.4 2 .9 2.2-1.1 2.1 3.5-1.8 1.8.2 2.3 2.2 1.5-1.3 4-2.6-.2-1.6 1.5-.3 2.6H8.4l-.5-2.6-1.7-1.5-2.5.2-1.3-4 2.2-1.5.2-2.3L3 7.7l2.1-3.5 2.3 1.1 2-.9Z',
  search:'M17 17l4 4M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  list:'M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10',
  sort:'M4 6h10m-10 6h7m-7 6h4M18 5v14m-4-4 4 4 4-4',
  arrow:'M4 12h15m-6-6 6 6-6 6', down:'m6 9 6 6 6-6', check:'m5 12 4 4L19 6',
  close:'M6 6l12 12M18 6 6 18', edit:'m15 5 4 4m-15 11 1-5L17 3a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L9 19Z',
  menu:'M5 12a.8.8 0 1 0 0 .1M12 12a.8.8 0 1 0 0 .1M19 12a.8.8 0 1 0 0 .1',
  restore:'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v3',
  art:'M3 4h18v16H3zM3 16l6-6 6 6 3-3 3 3M15 8h.01',
};
function Icon({name,size=18}:{name:keyof typeof paths;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
const sections = {all:'全部项目',starred:'我的收藏',trash:'回收站'};
type Section = keyof typeof sections;
type Card = CanvasProject & CoverOptions;
type Edit = {action:'create'} | {action:'edit'|'trash'|'restore';item:Card};
const sortNames = {recent:'最近打开', name:'项目名称'};
type Order = keyof typeof sortNames;
const message = (error:unknown) => error instanceof Error ? error.message : String(error);
function relative(time:number) {
  if(!time)return '尚未打开';
  const minutes = Math.max(0, Math.floor((Date.now()-time)/60000));
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return minutes + ' 分钟前';
  if (minutes < 1440) return Math.floor(minutes/60) + ' 小时前';
  if (minutes < 10080) return Math.floor(minutes/1440) + ' 天前';
  return new Date(time).toLocaleDateString('zh-CN');
}

function isProjectList() {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'projects' || view === 'writing';
}

export function ProjectHome({onSettings}:{onSettings:()=>void}) {
  const [projects, setProjects] = useState(isProjectList);
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onHistory = () => setProjects(isProjectList());
    window.addEventListener('popstate', onHistory);
    return () => window.removeEventListener('popstate', onHistory);
  }, []);
  useEffect(() => {
    if (shell.current) shell.current.scrollTop = 0;
  }, [projects]);

  // Keep the background video mounted when moving between the welcome and project pages.
  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    history.pushState(null, '', event.currentTarget.href);
    setProjects(isProjectList());
    requestAnimationFrame(() => shell.current?.querySelector('h1')?.focus({ preventScroll: true }));
  }

  return <div ref={shell} className={projects ? 'galleryShell' : 'galleryShell lumLaunchHome'}>
    <div className={projects ? 'canvasGallery' : 'lumLaunchScroll'}>
      <header className="galleryHeader">
        {projects
          ? <a href="/" className="galleryBrand" onClick={navigate} aria-label="返回首页" title="返回首页">
              <LumLogo /><span>返回首页</span>
            </a>
          : <span className="introWordmark">Lum · 影纪</span>}
        <HomeBackground />
        <button type="button" className="utility settingsLink" onClick={onSettings}>
          {projects && <Icon name="settings"/>}设置{!projects && <span aria-hidden="true">↗</span>}
        </button>
      </header>
      {projects ? <ProjectLibrary /> : <LaunchIntro onEnter={navigate} />}
    </div>
  </div>;
}

function ProjectLibrary() {
  const [cards,setCards] = useState<Card[]>([]);
  const [section,setSection] = useState<Section>('all');
  const [search,setSearch] = useState('');
  const [list,setList] = useState(()=>readPreference('lum:gallery:layout')==='list');
  const [order,setOrder] = useState<Order>(()=>readPreference('lum:gallery:sort')==='name'?'name':'recent');
  const [popup,setPopup] = useState('');
  const [editing,setEditing] = useState<Edit>();
  const [name,setName] = useState('');
  const [artwork,setArtwork] = useState<number>();
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const working = useRef(false);
  const request = useRef(0);
  const invalidateRequest = useCallback(() => ++request.current, []);
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const refresh = useCallback(async ()=>{
    const ticket = invalidateRequest();
    try {
      const entries = await listCanvasProjects(true);
      if(ticket === request.current) {
        setCards(entries.map(row=>({...row,...projectOptions(row.id)})));
        setError('');
      }
    } catch(e) { if (ticket === request.current) setError(message(e)); }
    finally { if(ticket===request.current)setLoading(false); }
  },[invalidateRequest]);
  useEffect(()=>{
    const read = () => {
      if (!working.current && !dialog.current?.open) void refresh();
    };
    read();
    window.addEventListener('focus',read);
    window.addEventListener('pageshow',read);
    return ()=>{invalidateRequest();window.removeEventListener('focus',read);window.removeEventListener('pageshow',read);};
  },[refresh,invalidateRequest]);
  useEffect(()=>{
    const outside = (e:Event)=>{if(!(e.target instanceof Element && e.target.closest('.galleryPop')))setPopup('');};
    const keys = (e:KeyboardEvent)=>{
      if (dialog.current?.open || searchBox.current?.closest('[inert]')) return;
      if (e.key==='Escape') setPopup('');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='f') {e.preventDefault();searchBox.current?.select();}
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',keys);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);document.removeEventListener('keydown',keys);};
  },[]);
  useEffect(()=>{
    if (editing) {dialog.current?.showModal();nameInput.current?.focus();nameInput.current?.select();}
    else dialog.current?.close();
  },[editing]);
  const active = cards.filter(item=>!item.trashedAt);
  const last = active[0];
  const filtered = cards.filter(item=>section==='trash'?item.trashedAt:!item.trashedAt && (section==='all'||item.starred));
  const visible = filtered.filter(item=>item.name.toLowerCase().includes(search.trim().toLowerCase()));
  if (order==='name') visible.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
  else if(section==='trash')visible.sort((a,b)=>(b.trashedAt||0)-(a.trashedAt||0));

  async function run(action:()=>Promise<void>) {
    if(working.current)return;
    working.current=true;setBusy(true);setError('');
    try { await action(); } catch(e) {setError(message(e));}
    finally {working.current=false;setBusy(false);}
  }
  const open = (item:Card)=>void run(()=>openCanvasProject(item.id));
  function begin(edit:Edit) {
    if (working.current) return;
    setPopup('');setError('');
    setName(edit.action==='create'?'':edit.item.name);
    setArtwork(edit.action==='create'?active.length%stills.length:edit.item.artwork);
    setEditing(edit);
  }
  function star(item:Card) {
    if (working.current) return;
    try {
      const options = {...projectOptions(item.id),starred:!item.starred};
      saveProjectOptions(item.id,options);
      setCards(rows=>rows.map(card=>card.id===item.id?{...card,...options}:card));
    } catch {setError('本地偏好无法保存，请检查浏览器存储。');}
  }
  async function save() {
    if (!editing) return;
    if (editing.action==='create') {
      const project = await createProject(name,'script');
      try {saveProjectOptions(project.id,{artwork});} catch { /* The new project is available without a cover. */ }
      setEditing(undefined);
      await refresh();
      await openCanvasProject(project.id);
      return;
    }
    const item = editing.item;
    if (editing.action==='edit') {
      if (item.id !== localCanvasId && name.trim()!==item.name) await renameProject(item.id,name,item.name);
      if (artwork !== item.artwork) saveProjectOptions(item.id,{...projectOptions(item.id),artwork});
    } else await trashProject(item.id,editing.action==='trash');
    setEditing(undefined);
    await refresh();
  }
  const action = editing?.action;
  const editLabel = action==='edit'?'编辑项目':action==='trash'?'移入回收站':action==='restore'?'恢复项目':'新建项目';
  const timeText = (item:Card)=>item.trashedAt?'移入回收站 · '+relative(item.trashedAt):item.openedAt?'打开于 '+relative(item.openedAt):'尚未打开';
  const switchLayout = (value:boolean)=>{setList(value);rememberPreference('lum:gallery:layout',value?'list':'grid');};
  return <>
    <main>
      <section className="galleryHero" aria-label="画布项目">
        <h1 tabIndex={-1}>画布项目</h1>
        <div className="heroActions">
          <button className="mainCta" type="button" disabled={busy} onClick={()=>begin({action:'create'})}><Icon name="plus" size={20}/>新建项目</button>
          {last && <button className="resume" type="button" disabled={busy} title={'打开 '+last.name} onClick={()=>open(last)}>
            <Icon name="recent" size={17}/><span>{last.openedAt?'继续创作':'打开'} · {last.name}</span><Icon name="arrow" size={16}/>
          </button>}
        </div>
      </section>
      <section className="galleryLibrary" aria-label="项目列表">
        <div className="galleryTools">
          <nav aria-label="项目分类">{(Object.keys(sections) as Section[]).map(key=>
            <button type="button" key={key} aria-pressed={section===key} onClick={()=>{setSection(key);setSearch('');setPopup('');}}>
              <Icon name={key} size={17}/>{sections[key]}{key===section && <span>{filtered.length}</span>}
            </button>)}
          </nav>
          <div className="galleryControls">
            <label className="gallerySearch"><Icon name="search" size={16}/><input ref={searchBox} type="search" aria-label="搜索项目" placeholder="搜索项目" value={search} onChange={event=>setSearch(event.target.value)}/></label>
            <div className="galleryPop">
              <button className="sortButton" type="button" aria-expanded={popup==='sort'} aria-label={'排序方式 · '+sortNames[order]} onClick={()=>setPopup(popup==='sort'?'':'sort')}>
                <Icon name="sort" size={17}/><span>{section==='trash' && order==='recent'?'最近移入':sortNames[order]}</span><Icon name="down" size={14}/>
              </button>
              {popup==='sort' && <div className="galleryMenu">{(Object.keys(sortNames) as Order[]).map(key=>
                <button key={key} type="button" onClick={()=>{setOrder(key);rememberPreference('lum:gallery:sort',key);setPopup('');}}>
                  {section==='trash' && key==='recent'?'最近移入':sortNames[key]}{order===key && <Icon name="check" size={16}/>}
                </button>)}</div>}
            </div>
            <div className="layoutChoice" role="group" aria-label="项目视图">
              <button type="button" aria-label="网格视图" title="网格视图" aria-pressed={!list} onClick={()=>switchLayout(false)}><Icon name="grid"/></button>
              <button type="button" aria-label="列表视图" title="列表视图" aria-pressed={list} onClick={()=>switchLayout(true)}><Icon name="list"/></button>
            </div>
          </div>
        </div>
        {error && !editing && <p role="alert" className="galleryError">{error} <button onClick={()=>void refresh()}>刷新项目</button></p>}
        {loading ? <p className="galleryEmpty" role="status">正在读取项目…</p> :
          <div className={'galleryItems'+(list?' asList':'')}>
            {visible.map(item=><article key={item.id} className="galleryItem" data-project-id={item.id}>
              <button type="button" className="openProject" disabled={busy || !!item.trashedAt} aria-label={'打开项目 '+item.name} onClick={()=>open(item)}>
                <ProjectCover id={item.id} artwork={item.artwork}/>
                <strong title={item.name}>{item.name}</strong>
                <span className="opened" title={item.openedAt?new Date(item.trashedAt || item.openedAt).toLocaleString('zh-CN'):undefined}>{timeText(item)}</span>
              </button>
              {item.trashedAt ? <button className="restore" disabled={busy} onClick={()=>begin({action:'restore',item})}><Icon name="restore" size={16}/>恢复</button> :
                <>
                  <button type="button" className="star" disabled={busy} aria-pressed={!!item.starred} aria-label={'收藏 '+item.name} title={item.starred?'取消收藏':'收藏'} onClick={()=>star(item)}><Icon name="starred" size={17}/></button>
                  <div className="galleryPop">
                    <button type="button" disabled={busy} aria-label={item.name+'的项目操作'} aria-expanded={item.id===popup} className="itemMore" onClick={()=>setPopup(popup===item.id?'':item.id)}><Icon name="menu" size={20}/></button>
                    {popup===item.id && <div className="galleryMenu">
                      <button type="button" onClick={()=>begin({action:'edit',item})}><Icon name={item.id===localCanvasId?'art':'edit'} size={16}/>{item.id===localCanvasId?'更换封面':'名称与封面'}</button>
                      {item.id!==localCanvasId && item.id!=='legacy' && <button type="button" className="danger" onClick={()=>begin({action:'trash',item})}><Icon name="trash" size={16}/>移入回收站</button>}
                    </div>}
                  </div>
                </>}
            </article>)}
            {section==='all' && !search && !list && visible.length<4 && <button type="button" disabled={busy} className="newTile" onClick={()=>begin({action:'create'})}><Icon name="plus" size={28}/>新建画布项目</button>}
          </div>}
        {!loading && !visible.length && (search || section!=='all') && <div className="galleryEmpty" role="status">
          <Icon name={search?'search':section} size={32}/>
          <strong>{search?'没有找到相关项目':section==='trash'?'回收站为空':'还没有收藏的项目'}</strong>
          {search?<button type="button" onClick={()=>setSearch('')}>清空搜索</button>:section==='starred'?<span>点击项目封面上的星标，即可在这里快速打开。</span>:null}
        </div>}
      </section>
    </main>
    <dialog className="galleryDialog" ref={dialog} aria-label={editLabel} onCancel={event=>{event.preventDefault();if(!busy){setError('');setEditing(undefined);}}}>
      <form onSubmit={event=>{event.preventDefault();void run(save);}}>
        <header><h2>{editLabel}</h2><button type="button" aria-label="关闭" disabled={busy} onClick={()=>{setEditing(undefined);setError('');}}><Icon name="close"/></button></header>
        {action==='trash' || action==='restore' ?
          <p>{action==='trash'?'将「'+name+'」移入回收站？画布和稿件都会保留，可在回收站中恢复。':'将「'+name+'」恢复到全部项目？'}</p> :
          <>
            <label>项目名称<input ref={nameInput} type="text" maxLength={120} required disabled={busy || (editing?.action==='edit'&&editing.item.id===localCanvasId)} placeholder="为画布项目取个名字" value={name} onChange={e=>setName(e.target.value)}/></label>
            <fieldset disabled={busy}><legend>项目封面</legend><div>
              {stills.map((label,i)=><button type="button" key={label} title={label} aria-label={label} aria-pressed={artwork===i}
                onClick={()=>setArtwork(i)}><span className="projectStill" data-art={i}/>{artwork===i && <Icon name="check" size={16}/>}</button>)}
            </div>
            {editing?.action==='edit' && <button className="defaultCover" type="button" aria-pressed={artwork===undefined} onClick={()=>setArtwork(undefined)}>使用原封面{artwork===undefined && <Icon name="check" size={14}/>}</button>}
            </fieldset>
          </>}
        {error && <p className="galleryError" role="alert">{error}</p>}
        <footer>
          <button type="button" className="cancel" disabled={busy} onClick={()=>{setEditing(undefined);setError('');}}>取消</button>
          <button type="submit" className={action==='trash'?'confirmTrash':'mainCta'} disabled={busy || !name.trim()}>{busy?'保存中…':action==='create'?'创建并打开':action==='edit'?'保存':editLabel}</button>
        </footer>
      </form>
    </dialog>
  </>;
}
