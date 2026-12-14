import {useEffect, useState} from 'react';
import {defaultArt, localCanvasId, projectOptions} from './canvasProjects';
import {loadProjectCover} from './projectStore';
import './projectCover.css';

export function ProjectCover({id, artwork, className='galleryCover'}: {id:string; artwork?:number; className?:string}) {
  const [cover,setCover] = useState<string>();
  const art = artwork ?? projectOptions(id).artwork;
  useEffect(() => {
    if (id === localCanvasId || art !== undefined) return;
    let active = true;
    void loadProjectCover(id).then(image => { if (active) setCover(image); }).catch(() => {});
    return () => {active=false;};
  }, [id,art]);
  return <span className={className} aria-hidden="true">
    {cover && art === undefined ? <img src={cover} loading="lazy" decoding="async" alt="" onError={()=>setCover(undefined)} />
      : <span className="projectStill" data-art={art ?? defaultArt(id)} />}
  </span>;
}
