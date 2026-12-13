import Image from 'next/image';
import Link from 'next/link';
import { pageMetadata } from '../site-metadata';
import { useCases, getUseCasePath, getUseCaseTitle } from '../use-cases';
import { CanvasPreview } from './CanvasPreview';
import { FeatureSection, repositoryUrl } from './FeatureSection';
import styles from './landing.module.css';

export const metadata = pageMetadata({
  title: 'Online Whiteboard for Hand-Drawn Diagrams | Sketchify',
  description: 'Draw hand-drawn flowcharts, wireframes, and notes in your browser without an account. Keep your work on your device and export as PNG or SVG.',
  path: '/',
  image: { url: '/examples/launch-plan-social.png', alt: 'A sample flowchart drawn in Sketchify' },
});

export default function HomePage() {
  return (
    <div className={styles.site}>
      <header className={`${styles.shell} ${styles.header}`}>
        <a className={styles.brand} href="#top">
          <Image src="/sketchify-mark.png" alt="" width={37} height={37} unoptimized />
          Sketchify
        </a>
        <nav className={styles.nav} aria-label="Main navigation">
          <a href="#drawing-tools">Drawing tools</a>
          <Link href="/templates">Templates</Link>
          <Link href="/docs">Docs</Link>
          <a href="#contacts">Contacts</a>
        </nav>
        <Link href="/app" prefetch={false} className={styles.headerButton}>Open whiteboard</Link>
      </header>

      <main id="top">
        <section className={`${styles.shell} ${styles.hero}`} aria-labelledby="page-title">
          <div className={styles.intro}>
            <h1 id="page-title">An online whiteboard for <span>hand-drawn</span> diagrams</h1>
            <p>Sketch a flowchart, lay out a wireframe, or get an idea out of your head. Your drawings stay in your browser.</p>
            <div className={styles.heroAction}>
              <Link href="/app" prefetch={false} className={styles.primaryButton}>Open whiteboard</Link>
              <a className={styles.secondaryButton} href={repositoryUrl}>View on GitHub</a>
              <span>No account needed</span>
            </div>
          </div>
          <CanvasPreview />
        </section>

        <section className={`${styles.shell} ${styles.tools}`} id="drawing-tools" aria-labelledby="tools-title">
          <h2 id="tools-title">What are you drawing?</h2>
          <div className={styles.toolsList}>
            <article>
              <span className={`${styles.toolMark} ${styles.flowMark}`} aria-hidden="true" />
              <h3>Flowcharts</h3>
              <p>Connect steps and decisions with arrows that stay attached when you move a shape.</p>
            </article>
            <article>
              <span className={`${styles.toolMark} ${styles.wireMark}`} aria-hidden="true" />
              <h3>Wireframes</h3>
              <p>Block out a screen with shapes and text. Keep variations organized in pages and layers.</p>
            </article>
            <article>
              <span className={`${styles.toolMark} ${styles.noteMark}`} aria-hidden="true" />
              <h3>Ideas and notes</h3>
              <p>Draw freehand, move sticky notes around, and leave yourself room to change your mind.</p>
            </article>
          </div>
        </section>

        <section className={`${styles.shell} ${styles.saving}`} id="saving" aria-labelledby="saving-title">
          <div>
            <h2 id="saving-title">Take your drawing with you</h2>
            <p>Sketchify saves changes in this browser. Download an editable project file for a backup or export a PNG or SVG to share.</p>
          </div>
          <a className={styles.example} href="/examples/launch-plan.sketchify" download>
            <span>Download the example</span>
            <code>launch-plan.sketchify</code>
          </a>
        </section>

        <FeatureSection />

        <section className={`${styles.shell} ${styles.useCaseFooter} ${styles.homeUseCases}`} aria-labelledby="use-cases-title">
          <h2 id="use-cases-title">More ways to use Sketchify</h2>
          <nav aria-labelledby="use-cases-title">
            {useCases.map(entry => (
              <Link key={entry.slug} href={getUseCasePath(entry.slug)}>{getUseCaseTitle(entry)}</Link>
            ))}
          </nav>
        </section>
      </main>

      <footer id="contacts" className={`${styles.shell} ${styles.footer}`}>
        <a className={styles.brand} href="#top">
          <Image src="/sketchify-mark.png" alt="" width={29} height={29} unoptimized />
          Sketchify
        </a>
        <nav className={styles.footerNav} aria-label="Footer navigation">
          <div>
            <h2>Whiteboard</h2>
            <ul>
              <li><Link href="/app" prefetch={false}>Open whiteboard</Link></li>
              <li><a href="#drawing-tools">Drawing tools</a></li>
              <li><Link href="/templates">Templates</Link></li>
            </ul>
          </div>
          <div>
            <h2>Resources</h2>
            <ul>
              <li><Link href="/docs">Documentation</Link></li>
              <li><a href={repositoryUrl}>GitHub repository</a></li>
              <li><a href="/examples/launch-plan.sketchify" download>Editable example</a></li>
            </ul>
          </div>
          <div>
            <h2>Contact</h2>
            <ul>
              <li><a href="https://www.linkedin.com/in/felix-anderson/">LinkedIn</a></li>
              <li><a href="https://github.com/FelixA8">GitHub profile</a></li>
            </ul>
          </div>
          <div>
            <h2>Credits</h2>
            <ul>
              <li><a href="https://github.com/excalidraw/excalidraw">Excalidraw renderer</a></li>
              <li><a href="https://www.typeui.sh/design-skills/doodle">TypeUI Doodle</a></li>
            </ul>
          </div>
        </nav>
      </footer>
    </div>
  );
}
