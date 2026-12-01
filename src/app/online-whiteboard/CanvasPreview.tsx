'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DemoCanvas } from './DemoCanvas';
import { Icon } from '../../whiteboard/Icon';
import styles from './landing.module.css';

export function CanvasPreview({ children }: { children: ReactNode }) {
  const [Demo, setDemo] = useState<typeof DemoCanvas | null>(null);
  const [status, setStatus] = useState<'initial' | 'loading' | 'failed'>('initial');
  const startButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useLayoutEffect(() => {
    if (!Demo && returnFocus.current) {
      startButton.current?.focus({ preventScroll: true });
      returnFocus.current = false;
    }
  }, [Demo]);

  async function openDemo() {
    if (status === 'loading') return;
    setStatus('loading');
    try {
      const { DemoCanvas } = await import('./DemoCanvas');
      setDemo(() => DemoCanvas);
      setStatus('initial');
    } catch {
      setStatus('failed');
    }
  }

  return (
    <figure className={styles.preview} aria-label="Sketchify canvas preview">
      {Demo ? <Demo onClose={() => {
        returnFocus.current = true;
        setDemo(null);
      }} /> : <>
        <div className={styles.previewBar}>
          <span>Canvas preview</span>
          <button ref={startButton} className={styles.startDemo} type="button" aria-disabled={status === 'loading'} onClick={openDemo}>
            <Icon name="freedraw" />
            {status === 'loading' ? 'Loading canvas…' : 'Try drawing'}
          </button>
        </div>
        <div className={styles.previewFrame}>{children}</div>
        {status === 'failed' ? (
          <figcaption role="status">The canvas couldn’t load. Select Try drawing to retry.</figcaption>
        ) : <figcaption>A release workflow drawn in Sketchify</figcaption>}
      </>}
    </figure>
  );
}
