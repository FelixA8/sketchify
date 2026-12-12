// End-to-end encrypted read-only snapshots. The key only ever lives in the URL fragment,
// which browsers do not send to servers.
// Layout: [version byte][12-byte IV][AES-128-GCM ciphertext of deflated JSON]
export const MAX_SHARE_BYTES = 4 * 1024 * 1024;
const MAX_PLAIN_BYTES = 64 * 1024 * 1024;
const VERSION = 1;
const IV_BYTES = 12;
const HASH = /^#json=([\w-]{22}),([\w-]{22})$/;

export class ShareTooLargeError extends Error {}

async function transform(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, limit: number) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new ShareTooLargeError('This drawing is too large.'); }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

const importKey = (key: string, usage: KeyUsage) =>
  crypto.subtle.importKey('jwk', { kty: 'oct', k: key, alg: 'A128GCM' }, 'AES-GCM', false, [usage]);

export async function sealShare(payload: unknown) {
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  if (plain.length > MAX_PLAIN_BYTES) throw new ShareTooLargeError('This drawing is too large.');
  const compressed = await transform(plain, new CompressionStream('deflate'), MAX_PLAIN_BYTES);
  const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 128 }, true, ['encrypt']);
  const key = (await crypto.subtle.exportKey('jwk', generated)).k!;
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, generated, compressed));
  const bytes = new Uint8Array(1 + IV_BYTES + encrypted.length);
  bytes[0] = VERSION; bytes.set(iv, 1); bytes.set(encrypted, 1 + IV_BYTES);
  if (bytes.length > MAX_SHARE_BYTES) throw new ShareTooLargeError('This drawing is too large to share.');
  return { key, bytes };
}

/** Throws when the key is wrong or the stored bytes were altered. */
export async function openShare(bytes: Uint8Array<ArrayBuffer>, key: string): Promise<unknown> {
  if (bytes[0] !== VERSION) throw new Error('Unsupported share format.');
  const compressed = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(1, 1 + IV_BYTES) },
    await importKey(key, 'decrypt'),
    bytes.subarray(1 + IV_BYTES),
  );
  const plain = await transform(new Uint8Array(compressed), new DecompressionStream('deflate'), MAX_PLAIN_BYTES);
  return JSON.parse(new TextDecoder().decode(plain));
}

export const shareLink = (origin: string, id: string, key: string) => `${origin}/view#json=${id},${key}`;

export function parseShareHash(hash: string) {
  const match = HASH.exec(hash);
  return match ? { id: match[1], key: match[2] } : null;
}
