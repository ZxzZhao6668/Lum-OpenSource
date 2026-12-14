import { useEffect, useRef, useState, type MouseEventHandler } from 'react';
import './launchHome.css';

const backgroundVideo = import.meta.env.VITE_LUM_HOME_VIDEO;
const backgroundPoster = import.meta.env.VITE_LUM_HOME_POSTER;
const playbackKey = 'lum:homeVideoPaused:v1';
function initialPaused() {
  try { const saved = localStorage.getItem(playbackKey); if (saved !== null) return saved === '1'; } catch { /* Storage is optional. */ }
  // The desktop background is an independently controlled video, not a UI effect.
  return import.meta.env.VITE_LUM_DESKTOP !== '1' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function LumLogo() {
  return <img src="/brand/lumLogo.png" alt="Lum 影纪" draggable={false} />;
}

export function LaunchIntro({ onEnter }: { onEnter: MouseEventHandler<HTMLAnchorElement> }) {
  return <>
    <main className="lumLaunchContent">
      <div className="lumLaunchBrand"><LumLogo /></div>
      <h1 tabIndex={-1}>Lum · 影纪：让想象先成为画面</h1>
      <p className="lumLaunchEnglish" lang="en">Lum — Trace the light, record the scene</p>
      <a href="/?view=projects" className="lumLaunchEntry" aria-label="进入画布项目" onClick={onEnter}>
        <span className="lumLaunchIcon" aria-hidden="true">
          <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.4">
            <rect x="3" y="5" width="10" height="10" rx="3" />
            <rect x="19" y="17" width="10" height="10" rx="3" />
            <path d="M13 10h4a7 7 0 0 1 7 7M19 22h-4a7 7 0 0 1-7-7" />
          </svg>
        </span>
        <div>
          <h2>进入画布项目</h2>
          <p>新建项目，或继续上次的创作。</p>
          <small>工作流 · 故事板 · 写作 · 文档</small>
        </div>
        <span className="lumLaunchArrow" aria-hidden="true">↗</span>
      </a>
    </main>
    <footer>记录灵感的光，创造自己的影纪。</footer>
  </>;
}

export function HomeBackground() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(initialPaused);
  const [playing, setPlaying] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || videoFailed) return;
    let disposed = false;
    const update = () => {
      if (paused || document.hidden) { video.pause(); return; }
      void video.play().catch((error: unknown) => {
        // A hidden page or an effect cleanup can cancel an in-flight play request.
        if (!disposed && error instanceof DOMException && error.name !== 'AbortError') setPaused(true);
      });
    };
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', update);
      video.pause();
    };
  }, [paused, videoFailed]);

  function togglePlayback() {
    const next = videoFailed ? false : playing;
    if (videoFailed) { setVideoFailed(false); videoRef.current?.load(); }
    setPaused(next);
    try { localStorage.setItem(playbackKey, next ? '1' : '0'); } catch { /* Playback still works. */ }
  }

  const label = videoFailed ? '重试背景' : playing ? '暂停背景' : '播放背景';
  return <>
    <div className="lumLaunchBackdrop" aria-hidden="true" style={backgroundPoster ? { backgroundImage: `url("${backgroundPoster}")` } : undefined}>
      {backgroundVideo && <video ref={videoRef} className={videoFailed ? 'lumLaunchVideoFailed' : undefined}
        src={backgroundVideo} poster={backgroundPoster}
        muted loop playsInline preload="metadata" disablePictureInPicture tabIndex={-1}
        onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onError={() => { setVideoFailed(true); setPlaying(false); }} />}
    </div>
    {backgroundVideo && <button type="button" className="utility homePlayback" aria-label={label + '视频'}
      title={videoFailed ? '视频暂不可用，点击重新加载' : label + '视频'} onClick={togglePlayback}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={playing ? 'M6 5h4v14H6zm8 0h4v14h-4z' : 'M6 4l14 8-14 8z'} />
      </svg>
      <span>{label}</span>
    </button>}
  </>;
}
