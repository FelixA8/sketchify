'use client';

import Image from 'next/image';
import { useState } from 'react';
import styles from './landing.module.css';

const previewAlt = 'A hand-drawn flowchart. An idea goes to a first draft, then feedback sends it to sharing or revision.';

export function CanvasPreview() {
  const [live, setLive] = useState(false);

  return (
    <figure className={styles.board}>
      <figcaption className={styles.boardHeader}>
        <span>{live ? 'Your whiteboard' : 'A little launch plan'}</span>
        <noscript><style>{`.${styles.site} .${styles.previewButton}{display:none}`}</style></noscript>
        <button type="button" className={styles.previewButton} aria-expanded={live} aria-controls="canvas-preview" onClick={() => setLive(!live)}>
          {live ? 'Show example' : 'Try drawing here'}
        </button>
      </figcaption>
      <div id="canvas-preview" className={styles.boardCanvas}>
        {live
          ? <iframe src="/editor" title="Sketchify whiteboard editor" className={styles.editorFrame} tabIndex={-1} />
          : <Image src="/examples/launch-plan.webp" alt={previewAlt} width={1200} height={828} unoptimized preload />}
      </div>
    </figure>
  );
}
