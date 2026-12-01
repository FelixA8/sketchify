'use client';

import { applyAppearance } from '../../appearance';
import { Icon } from '../../whiteboard/Icon';
import styles from './landing.module.css';

export function ThemeButton() {
  return (
    <button className={styles.themeButton} type="button" onClick={() => {
      const dark = document.documentElement.classList.contains('dark');
      applyAppearance(dark ? 'light' : 'dark', undefined);
    }}>
      <span className={styles.lightPreview}><Icon name="moon" /><span>Switch to dark theme</span></span>
      <span className={styles.darkPreview}><Icon name="sun" /><span>Switch to light theme</span></span>
    </button>
  );
}
