'use client';
import { useEffect, useState } from 'react';
import { fontFamily, fontsForExport } from '../fonts';
import { loadImages } from '../images';
import { openShare, parseShareHash } from '../share';
import { readShare, type SharedDrawing, type SharedPage } from '../share-payload';
import { svgDocument } from '../whiteboard/files';
import styles from './viewer.module.css';

async function loadDrawing(hash: string) {
  const link = parseShareHash(hash);
  if (!link) throw new Error('This link is incomplete. Ask for the full link, including everything after the # sign.');
  const response = await fetch(`/api/share?id=${link.id}`);
  if (response.status === 404) throw new Error('This shared drawing does not exist.');
  if (!response.ok) throw new Error('Could not load the drawing. Try again later.');
  try { return readShare(await openShare(new Uint8Array(await response.arrayBuffer()), link.key)); }
  catch { throw new Error('Could not decrypt this drawing. The link may be altered or cut off.'); }
}

// Rendered as an image, so nothing inside a shared drawing can run script.
async function renderPage(page: SharedPage) {
  const texts = page.elements.filter(element => element.type === 'text');
  await Promise.all(texts.map(element => document.fonts.load(`32px ${fontFamily(element.fontFamily)}`, element.text || 'a')));
  await loadImages(page.elements);
  const fonts = await fontsForExport(page.elements);
  const ctx = document.createElement('canvas').getContext('2d')!;
  return URL.createObjectURL(new Blob([svgDocument(page.elements, page.background, ctx, fonts)], { type: 'image/svg+xml' }));
}

export default function ShareViewer() {
  const [drawing, setDrawing] = useState<SharedDrawing | null>(null), [error, setError] = useState('');
  const [index, setIndex] = useState(0), [image, setImage] = useState(''), [fit, setFit] = useState(true);

  useEffect(() => {
    let request = 0;
    const load = () => {
      const current = ++request;
      setDrawing(null); setError(''); setIndex(0); setImage('');
      loadDrawing(window.location.hash).then(
        result => { if (current === request) setDrawing(result); },
        (reason: Error) => { if (current === request) setError(reason.message); });
    };
    load();
    window.addEventListener('hashchange', load);
    return () => { request++; window.removeEventListener('hashchange', load); };
  }, []);

  const page = drawing?.pages[index];
  useEffect(() => {
    if (!page?.elements.length) return;
    let url = '', stale = false;
    renderPage(page).then(
      result => { if (stale) URL.revokeObjectURL(result); else setImage(url = result); },
      () => { if (!stale) setError('Could not render this drawing.'); });
    return () => { stale = true; setImage(''); if (url) URL.revokeObjectURL(url); };
  }, [page]);

  return <main className={styles.viewer}>
    <header className={styles.header}>
      <h1>{drawing?.name ?? 'Shared drawing'}</h1>
      <span>View only</span>
      {drawing && drawing.pages.length > 1 && <nav aria-label="Pages">{drawing.pages.map((item, i) =>
        <button key={i} className="action-button" aria-pressed={i === index} onClick={() => setIndex(i)}>{item.name}</button>)}</nav>}
      <button className="action-button" onClick={() => setFit(!fit)}>{fit ? 'Actual size' : 'Fit to screen'}</button>
    </header>
    <div className={styles.stage} style={{ background: page?.background }}>
      {error ? <p role="alert">{error}</p>
        : !page ? <p role="status">Decrypting…</p>
          : !page.elements.length ? <p>This page is empty.</p>
            // eslint-disable-next-line @next/next/no-img-element
            : image ? <img className={fit ? styles.fit : undefined} src={image} alt={`Shared drawing, ${page.name}`} /> : <p role="status">Rendering…</p>}
    </div>
  </main>;
}
