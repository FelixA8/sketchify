// Vercel Function. Needs a private Vercel Blob store connected to the project.
import { get, put } from '@vercel/blob';
import { createShareHandler } from '../lib/share-handler.mjs';

const handle = createShareHandler({
  async put(id, bytes) {
    await put(`shares/${id}`, bytes, { access: 'private', addRandomSuffix: false, contentType: 'application/octet-stream' });
  },
  async get(id) {
    const result = await get(`shares/${id}`, { access: 'private' });
    return result?.statusCode === 200 ? new Uint8Array(await new Response(result.stream).arrayBuffer()) : null;
  },
});

export const GET = handle;
export const POST = handle;
