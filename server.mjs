import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { createShareHandler } from './lib/share-handler.mjs';
import { fileShareStore } from './lib/file-share-store.mjs';

const root = fileURLToPath(new URL('./out/', import.meta.url));
const port = Number(process.env.PORT || 3000);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml' };

function serveVideo(request, response, content) {
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
  if (!range || (!range[1] && !range[2])) {
    response.writeHead(200, { ...headers, 'Content-Length': content.length }).end(content);
    return;
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, content.length - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(content.length - 1, Number(range[2])) : content.length - 1;
  if (start > end) {
    response.writeHead(416, { ...headers, 'Content-Range': `bytes */${content.length}` }).end();
    return;
  }
  response.writeHead(206, {
    ...headers, 'Content-Range': `bytes ${start}-${end}/${content.length}`, 'Content-Length': end - start + 1,
  }).end(content.subarray(start, end + 1));
}

const share = createShareHandler(fileShareStore(process.env.SHARE_DIR || fileURLToPath(new URL('./.shares/', import.meta.url))));

async function serveShare(request, response) {
  const post = request.method === 'POST';
  const result = await share(new Request(new URL(request.url, 'http://localhost'), {
    method: request.method, headers: request.headers,
    ...(post ? { body: Readable.toWeb(request), duplex: 'half' } : {}),
  }));
  response.writeHead(result.status, Object.fromEntries(result.headers));
  response.end(Buffer.from(await result.arrayBuffer()));
}

const server = http.createServer(async (request, response) => {
  try {
    if (new URL(request.url, 'http://localhost').pathname === '/api/share') {
      await serveShare(request, response);
      return;
    }
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '');
    const asset = pathname === '' ? '/index.html' : extname(pathname) ? pathname : `${pathname}.html`;
    const path = resolve(root, `.${asset}`);
    if (!path.startsWith(root.endsWith(sep) ? root : root + sep) || /(?:^|\/)\./.test(pathname)) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    const content = await readFile(path);
    if (extname(path) === '.mp4') {
      serveVideo(request, response, content);
      return;
    }
    response.writeHead(200, { 'Content-Type': `${types[extname(path)] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    response.end(content);
  } catch {
    response.writeHead(404).end('Not found');
  }
});
server.on('error', error => { console.error(`Cannot start Sketchify: ${error.message}`); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log(`Sketchify is running at http://localhost:${port}`));
