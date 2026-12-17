import type { Metadata, Viewport } from 'next';
import { siteIcons, siteOrigin } from '../site-metadata';
import styles from './landing.module.css';

export const metadata: Metadata = { metadataBase: siteOrigin, icons: siteIcons };
export const viewport: Viewport = { themeColor: '#ffffff' };

const restoreObjectLink = `function openSavedObject() {
  if (location.hash.startsWith('#object=')) location.replace('/editor' + location.search + location.hash);
}
openSavedObject();
addEventListener('hashchange', openSavedObject);`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={styles.landingDocument}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: restoreObjectLink }} />
      </head>
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
