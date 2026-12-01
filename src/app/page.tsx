import type { Metadata } from 'next';
import Whiteboard from '../whiteboard/Whiteboard';

export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

export default function Page() { return <Whiteboard />; }
