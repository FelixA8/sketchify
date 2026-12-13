import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { restoreDocsTheme } from './appearance';
import { DocsThemeToggle } from './DocsThemeToggle';
import styles from './docs.module.css';

export default function DocsLayout({ children }: { children: ReactNode }) {
  return <div className={styles.docs} data-documentation="" suppressHydrationWarning>
    <script dangerouslySetInnerHTML={{ __html: restoreDocsTheme }} />
    <a className={styles.skipLink} href="#guide">Skip to guide</a>
    <header className={styles.topBar}>
      <div className={styles.headerInner}>
        <div className={styles.identity}>
          <Link className={styles.brand} href="/">
            <Image src="/sketchify-mark.png" alt="" width={34} height={34} unoptimized />Sketchify
          </Link>
          <Link className={styles.docsHome} href="/docs">Docs</Link>
        </div>
        <div className={styles.headerActions}>
          <DocsThemeToggle />
          <Link className={styles.openApp} href="/app" prefetch={false} aria-label="Open whiteboard">
            <span className={styles.openLabel}>Open whiteboard</span>
            <span className={styles.shortOpenLabel} aria-hidden="true">Whiteboard</span>
            <span className={styles.externalArrow} aria-hidden="true">↗</span>
          </Link>
        </div>
      </div>
    </header>
    {children}
  </div>;
}
