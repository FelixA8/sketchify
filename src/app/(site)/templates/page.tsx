import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { TEMPLATES } from '../../../templates';
import styles from '../landing.module.css';

const title = 'Whiteboard Templates | Sketchify';
const description = 'Start from an editable budget, calorie tracker, weekly sprint, or project roadmap. No account needed.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/templates' },
  openGraph: { title, description, type: 'website', url: '/templates', siteName: 'Sketchify' },
};

export default function TemplatesPage() {
  return (
    <div className={styles.site}>
      <header className={`${styles.shell} ${styles.header}`}>
        <Link className={styles.brand} href="/">
          <Image src="/sketchify-mark.png" alt="" width={37} height={37} unoptimized />
          Sketchify
        </Link>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/templates" aria-current="page">Templates</Link>
          <Link href="/docs">Docs</Link>
        </nav>
        <Link href="/app" prefetch={false} className={styles.headerButton}>Open whiteboard</Link>
      </header>

      <main className={`${styles.shell} ${styles.templates}`}>
        <h1>Start from a template</h1>
        <p>Each one opens as a new page you can edit. Your other pages stay as they are.</p>
        <ul className={styles.templateList}>
          {TEMPLATES.map(template => (
            <li key={template.id}>
              <Image src={`/templates/${template.id}.png`} alt={`Preview of the ${template.name} template`} width={1200} height={900} unoptimized />
              <h2>{template.name}</h2>
              <p>{template.description}</p>
              {/* A full load, so every click opens its own copy. */}
              <a className={styles.primaryButton} href={`/editor?template=${template.id}`} aria-label={`Use template: ${template.name}`}>Use template</a>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
