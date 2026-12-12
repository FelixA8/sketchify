import type { Metadata } from 'next';
import ShareViewer from '../../../viewer/ShareViewer';
export const metadata: Metadata = { title: 'Sketchify | Shared drawing', referrer: 'no-referrer' };
export default function Page() { return <ShareViewer />; }
