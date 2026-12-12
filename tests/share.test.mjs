import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openShare, parseShareHash, sealShare, shareLink, ShareTooLargeError } from '../src/share.ts';
import { readShare, sharePayload } from '../src/share-payload.ts';
import { createElement } from '../src/scene.ts';
import { createShareHandler, MAX_SHARE_BYTES } from '../lib/share-handler.mjs';
import { fileShareStore } from '../lib/file-share-store.mjs';

test('sealed drawings open only with their key and reject tampering', async () => {
  const drawing = { secret: 'launch plan' };
  const first = await sealShare(drawing), second = await sealShare(drawing);
  assert.equal(first.key.length, 22);
  assert.notEqual(first.key, second.key);
  assert.equal(Buffer.from(first.bytes).includes('launch plan'), false);
  assert.deepEqual(await openShare(first.bytes, first.key), drawing);
  await assert.rejects(openShare(first.bytes, second.key));
  const altered = first.bytes.slice(); altered[altered.length - 1] ^= 1;
  await assert.rejects(openShare(altered, first.key));
});

test('drawings over the upload limit are refused before upload', async () => {
  const noise = Array.from({ length: 6 * 1024 * 1024 / 65536 }, () =>
    Buffer.from(crypto.getRandomValues(new Uint8Array(65536))).toString('base64')).join('');
  await assert.rejects(sealShare(noise), ShareTooLargeError);
});

test('the key is carried in the URL fragment only', () => {
  const id = 'a'.repeat(22), key = 'b'.repeat(22), url = new URL(shareLink('https://example.com', id, key));
  assert.equal(url.pathname + url.search, '/view');
  assert.deepEqual(parseShareHash(url.hash), { id, key });
  assert.equal(parseShareHash(`#json=${id}`), null);
});

test('hidden elements, object links and lock state are not shared', () => {
  const shown = { ...createElement('rectangle', 0, 0), link: 'https://private.example', locked: true };
  const hidden = createElement('ellipse', 0, 0);
  const pages = [{ id: 'p', name: 'Page 1', background: '#ffffff', pan: { x: 0, y: 0 }, zoom: 1,
    elements: [shown, hidden], layers: { [`e:${hidden.id}`]: { hidden: true } } }];
  const payload = sharePayload('Plan', pages, {});
  assert.deepEqual(payload.pages[0].elements.map(element => element.id), [shown.id]);
  assert.equal(JSON.stringify(payload).includes('private.example'), false);
  assert.equal('locked' in payload.pages[0].elements[0], false);
  assert.equal(readShare(payload).pages[0].elements.length, 1);
  assert.throws(() => readShare({ type: 'sketchify' }));
});

test('the share endpoint stores ciphertext under unguessable ids', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sketchify-share-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const handle = createShareHandler(fileShareStore(directory));
  const post = (body, type = 'application/octet-stream') => handle(new Request('http://localhost/api/share', { method: 'POST', headers: { 'Content-Type': type }, body }));
  const get = id => handle(new Request(`http://localhost/api/share?id=${encodeURIComponent(id)}`));

  const created = await post(new Uint8Array([1, 2, 3]));
  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.match(id, /^[\w-]{22}$/);
  assert.deepEqual([...new Uint8Array(await (await get(id)).arrayBuffer())], [1, 2, 3]);
  for (const bad of ['', '../package.json', 'a'.repeat(22)]) assert.equal((await get(bad)).status, 404);
  assert.equal((await post(new Uint8Array(MAX_SHARE_BYTES + 1))).status, 413);
  assert.equal((await post(new Uint8Array())).status, 400);
  assert.equal((await post('{}', 'text/plain')).status, 415);
  assert.equal((await handle(new Request('http://localhost/api/share', { method: 'DELETE' }))).status, 405);
});
