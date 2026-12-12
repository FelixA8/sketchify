import Image from 'next/image';
import { Icon } from '../../whiteboard/Icon';
import { DemoClip } from './DemoClip';
import styles from './landing.module.css';

export const repositoryUrl = 'https://github.com/FelixA8/sketchify';

export function FeatureSection() {
  return (
    <section className={`${styles.shell} ${styles.features}`} aria-label="About Sketchify">
      <ul className={styles.featureList} role="list">
        <li className={styles.feature}>
          <span className={`${styles.featureMarker} ${styles.githubMarker}`} aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
          </span>
          <h2>Open source</h2>
          <p>Read the code, report a bug, or make your own version. Sketchify is MIT licensed.</p>
          <div className={`${styles.featurePanel} ${styles.sourcePanel}`}>
            <div className={styles.sourceSheet}>
              <div className={styles.sourceHeader}>
                <span>FelixA8 / <strong>sketchify</strong></span>
                <a href={repositoryUrl}>View on GitHub</a>
              </div>
              <dl className={styles.sourceFiles}>
                <div><dt><Icon name="open" /><code>src/</code></dt><dd>Whiteboard source</dd></div>
                <div>
                  <dt>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6" /></svg>
                    <code>LICENSE</code>
                  </dt>
                  <dd>MIT license</dd>
                </div>
              </dl>
            </div>
          </div>
        </li>
        <li className={styles.feature}>
          <span className={styles.featureMarker} aria-hidden="true" />
          <h2>Free and easy to use</h2>
          <p>Open the whiteboard and start drawing. There’s no account to create. Try drawing a rectangle and an ellipse, then drag an arrow between them to connect them.</p>
          <DemoClip asset="first-sketch" label="drawing demo" alt="A rectangle and ellipse connected by an arrow on the Sketchify canvas." />
        </li>
        <li className={`${styles.feature} ${styles.pagesFeature}`}>
          <span className={styles.featureMarker} aria-hidden="true" />
          <div>
            <h2>Pages and tabs</h2>
            <p>Keep related drawings on separate pages in one project. Switch between them from the Pages sidebar and use Layers to find and organize objects on each page.</p>
          </div>
          <div className={`${styles.featurePanel} ${styles.pagesPreview}`}>
            <Image
              src="/examples/pages-and-tabs.webp"
              alt="Sketchify sidebar with Monthly Budget and Daily Calories pages. Daily Calories is selected, with Day 30 expanded in Layers."
              width={440}
              height={415}
              unoptimized
            />
          </div>
        </li>
        <li className={styles.feature}>
          <span className={styles.featureMarker} aria-hidden="true" />
          <h2>Saved on your device</h2>
          <p>Sketchify saves changes in this browser as you draw. In the main menu, choose <strong>Save to file</strong> to download an editable <strong>.sketchify</strong> backup.</p>
          <DemoClip asset="save-backup" label="backup demo" alt="The Sketchify main menu is open with Save to file visible." />
        </li>
      </ul>
    </section>
  );
}
