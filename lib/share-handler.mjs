// Stores and returns opaque ciphertext. It never receives a decryption key.
import { randomBytes } from 'node:crypto';

export const MAX_SHARE_BYTES = 4 * 1024 * 1024;
const ID = /^[\w-]{22}$/;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (status, body) => Response.json(body, { status, headers });

async function readLimited(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > MAX_SHARE_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** store: { put(id, bytes), get(id) -> bytes | null } */
export function createShareHandler(store) {
  return async function handle(request) {
    try {
      if (request.method === 'POST') {
        if (request.headers.get('content-type') !== 'application/octet-stream') return reply(415, { error: 'Unsupported content type.' });
        const bytes = await readLimited(request);
        if (!bytes) return reply(413, { error: 'Drawing is too large to share.' });
        if (!bytes.length) return reply(400, { error: 'Empty upload.' });
        const id = randomBytes(16).toString('base64url');
        await store.put(id, bytes);
        return reply(201, { id });
      }
      if (request.method === 'GET') {
        const id = new URL(request.url).searchParams.get('id') ?? '';
        const bytes = ID.test(id) ? await store.get(id) : null;
        if (!bytes) return reply(404, { error: 'Shared drawing not found.' });
        return new Response(bytes, { headers: { ...headers, 'Content-Type': 'application/octet-stream' } });
      }
      return reply(405, { error: 'Method not allowed.' });
    } catch (error) {
      console.error('Share request failed:', error);
      return reply(500, { error: 'Sharing is unavailable.' });
    }
  };
}
