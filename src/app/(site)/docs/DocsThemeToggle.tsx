'use client';

import { useLayoutEffect, useRef } from 'react';
import { Icon } from '../../../whiteboard/Icon';
import { docsThemeKey } from './appearance';
import styles from './docs.module.css';

export function DocsThemeToggle() {
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const docs = button.current?.closest<HTMLElement>('[data-documentation]');
    try {
      const theme = localStorage.getItem(docsThemeKey);
      if (docs && (theme === 'light' || theme === 'dark')) docs.dataset.docsTheme = theme;
    } catch {}
  }, []);

  return <button type="button" className={styles.themeToggle} ref={button} onClick={event => {
    const docs = event.currentTarget.closest<HTMLElement>('[data-documentation]');
    if (!docs) return;
    const current = docs.dataset.docsTheme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const theme = current === 'light' ? 'dark' : 'light';
    docs.dataset.docsTheme = theme;
    try { localStorage.setItem(docsThemeKey, theme); } catch {}
  }}>
    <span className={styles.darkAction}><Icon name="moon" /><span className={styles.visuallyHidden}>Switch to dark mode</span></span>
    <span className={styles.lightAction}><Icon name="sun" /><span className={styles.visuallyHidden}>Switch to light mode</span></span>
  </button>;
}
