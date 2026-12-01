import type { Metadata } from 'next';
import Image from 'next/image';
import { siteUrl } from '../site-url';
import { ThemeButton } from './ThemeButton';
import styles from './landing.module.css';

const title = 'Online Whiteboard for Hand-Drawn Diagrams | Sketchify';
const description = 'Draw flowcharts and hand-drawn diagrams with Sketchify. Open the whiteboard without an account, save in your browser, and export as PNG or SVG.';
const previewAlt = 'A hand-drawn release flowchart in the Sketchify editor. A review decision branches to publish the draft or revise it.';
const canonical = siteUrl('/online-whiteboard');
const socialImage = siteUrl('/whiteboard-preview/desktop-light.webp');
const editorUrl = 'https://trysketchify.vercel.app/';

export const metadata: Metadata = {
  title,
  description,
  robots: { index: true, follow: true },
  alternates: { canonical },
  openGraph: {
    title, description, type: 'website', siteName: 'Sketchify', url: canonical,
    images: socialImage ? [{ url: socialImage, width: 2320, height: 1248, alt: previewAlt }] : undefined,
  },
};

function OpenWhiteboard() {
  // A full navigation runs the editor's appearance bootstrap before rendering.
  // eslint-disable-next-line @next/next/no-html-link-for-pages
  return <a className={styles.cta} href="/">Open whiteboard</a>;
}

export default function OnlineWhiteboardPage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <Image unoptimized src="/sketchify-mark.png" width={36} height={36} alt="" />
          <span>Sketchify</span>
        </div>
        <nav className={styles.nav} aria-label="On this page">
          <a href="#drawing-tools">Drawing tools</a>
          <a href="#saving">Saving and export</a>
        </nav>
        <ThemeButton />
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="landing-title">
          <div className={styles.intro}>
            <h1 id="landing-title">An online whiteboard for <span>hand-drawn diagrams</span></h1>
            <p>Sketch a flowchart, map an idea, or work through a rough draft. Draw right in your browser without an account.</p>
            <OpenWhiteboard />
          </div>
          <figure className={styles.preview}>
            <iframe
              className={styles.previewFrame}
              src={editorUrl}
              title="Sketchify whiteboard editor"
              loading="lazy"
              allow="clipboard-read; clipboard-write"
            />
            <figcaption>
              <a href={editorUrl} target="_blank" rel="noopener noreferrer">Open the editor in a new tab</a>
            </figcaption>
          </figure>
        </section>

        <section className={styles.tools} id="drawing-tools">
          <h2>Flowcharts and rough sketches</h2>
          <dl>
            <div>
              <dt>Map a process</dt>
              <dd>Build flowcharts with shapes and connected arrows. Arrows stay attached as you move the shapes they connect.</dd>
            </div>
            <div>
              <dt>Work through an idea</dt>
              <dd>Draw freehand, add sticky notes, and organize sketches into pages and layers as your drawing grows.</dd>
            </div>
          </dl>
        </section>

        <section className={styles.saving} id="saving">
          <div>
            <h2>Your drawings stay in your browser</h2>
            <p>Sketchify saves changes in this browser so you can pick up where you left off. Download an editable <code>.sketchify</code> file for a backup or to keep working on another device. Export a PNG or SVG when you need an image to share.</p>
          </div>
          <OpenWhiteboard />
        </section>
      </main>
    </div>
  );
}
