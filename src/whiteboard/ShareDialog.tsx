import { useState } from 'react';
import { sealShare, shareLink, ShareTooLargeError } from '../share';
import { sharePayload } from '../share-payload';
import { useBoard } from './context';
import { projectPages } from './project';

export function ShareDialog() {
  const { state: s, run } = useBoard();
  const [busy, setBusy] = useState(false), [link, setLink] = useState(''), [message, setMessage] = useState('');

  async function upload(name: string, pages: ReturnType<typeof projectPages>, ctx: CanvasRenderingContext2D) {
    try {
      const { key, bytes } = await sealShare(sharePayload(name, pages, ctx));
      const response = await fetch('/api/share', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
      if (response.status === 413) throw new ShareTooLargeError();
      if (!response.ok) throw new Error('Upload failed.');
      const { id } = await response.json() as { id: string };
      setLink(shareLink(window.location.origin, id, key));
    } catch (error) {
      setMessage(error instanceof ShareTooLargeError
        ? 'This drawing is too large to share. Remove or shrink some images.'
        : 'Could not create the link. Check your connection and try again.');
    } finally { setBusy(false); }
  }
  const create = () => { setBusy(true); setMessage(''); run(a => { void upload(s.name, projectPages(s), a.ctx); }); };
  const copy = () => navigator.clipboard.writeText(link).then(() => setMessage('Link copied.'), () => setMessage('Select the link and copy it.'));

  return <>
    <p>Uploads an encrypted snapshot of {s.pages.length > 1 ? 'all pages' : 'this drawing'}. The key stays in the link, so the server cannot read it. Anyone with the full link can view and copy the drawing, and the link cannot be revoked.</p>
    {link && <label className="field-label">Read-only link<input id="share-link" readOnly value={link} onFocus={event => event.currentTarget.select()} /></label>}
    <p role="status">{message}</p>
    <div className="dialog-actions">
      {link
        ? <button className="action-button primary" onClick={() => void copy()}>Copy link</button>
        : <button className="action-button primary" disabled={busy} onClick={create}>{busy ? 'Encrypting…' : 'Create link'}</button>}
    </div>
  </>;
}
