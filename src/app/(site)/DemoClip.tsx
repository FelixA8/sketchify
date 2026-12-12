'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './landing.module.css';

const mobilePreview = '(max-width: 540px)';

export function DemoClip({ asset, label, alt }: {
  asset: string;
  label: string;
  alt: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const pausedByVisitor = useRef(false);
  const [visibleVideo, setVisibleVideo] = useState(false);
  const [status, setStatus] = useState<'ready' | 'playing' | 'unavailable'>('ready');

  const play = useCallback(() => {
    const video = player.current;
    if (!video || video.error) return;
    if (!video.getAttribute('src')) {
      const suffix = matchMedia(mobilePreview).matches ? '-mobile' : '';
      video.src = `/examples/${asset}${suffix}.mp4`;
    }
    video.muted = true;
    void video.play().catch(() => {
      if (video.error) setStatus('unavailable');
    });
  }, [asset]);

  useEffect(() => {
    const element = panel.current;
    const video = player.current;
    if (!element || !video) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let inView = false;
    const syncPlayback = () => {
      if (!inView) video.pause();
      else if (!motion.matches && !pausedByVisitor.current) play();
    };
    const onMotionChange = () => {
      if (motion.matches) video.pause();
      else syncPlayback();
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= 0.4;
      syncPlayback();
    }, { threshold: 0.4 });
    observer.observe(element);
    motion.addEventListener('change', onMotionChange);
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', onMotionChange);
      video.pause();
    };
  }, [play]);

  function togglePlayback() {
    const video = player.current;
    if (!video) return;
    pausedByVisitor.current = !video.paused;
    if (pausedByVisitor.current) video.pause();
    else play();
  }

  const action = status === 'playing' ? 'Pause' : 'Play';
  return (
    <div ref={panel} className={`${styles.featurePanel} ${styles.demoPanel}`}>
      <div className={styles.demoMedia}>
        <picture hidden={visibleVideo}>
          <source media={mobilePreview} srcSet={`/examples/${asset}-mobile.webp`} width={420} height={420} />
          <Image src={`/examples/${asset}.webp`} alt={alt} width={900} height={420} unoptimized />
        </picture>
        <video
          ref={player} id={`demo-${asset}`} muted playsInline loop preload="none" aria-hidden="true"
          className={visibleVideo ? styles.activeVideo : undefined}
          onPlaying={() => { setVisibleVideo(true); setStatus('playing'); }}
          onPause={event => { if (!event.currentTarget.error) setStatus('ready'); }}
          onError={() => { setVisibleVideo(false); setStatus('unavailable'); }}
        />
      </div>
      <div className={styles.demoControls}>
        {status === 'unavailable' ? <span role="status">Video unavailable</span> : (
          <button type="button" onClick={togglePlayback} aria-controls={`demo-${asset}`}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              {status === 'playing' ? <path d="M6 4h3v12H6zm5 0h3v12h-3z" /> : <path d="m7 4 9 6-9 6z" />}
            </svg>
            {action} {label}
          </button>
        )}
      </div>
      <noscript><style>{`.${styles.demoControls}{display:none}`}</style></noscript>
    </div>
  );
}
