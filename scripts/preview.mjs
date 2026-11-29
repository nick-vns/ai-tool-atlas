#!/usr/bin/env node
/**
 * Serve the static export in out/ the way a static host would:
 *   /compare/            -> out/compare/index.html
 *   /compare             -> 308 redirect to /compare/ (trailingSlash: true)
 *   /catalog.json        -> out/catalog.json
 *   anything else        -> out/404.html with status 404
 * No dependencies; listens on 127.0.0.1:4173 by default (PORT / HOST override).
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? 'out');
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';

if (!existsSync(join(root, 'index.html'))) {
  console.error(`No static export found in ${root}. Run "npm run build" first.`);
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const isFile = (p) => existsSync(p) && statSync(p).isFile();

function resolveRequest(pathname) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  const target = resolve(root, safe);
  if (target !== root && !target.startsWith(root + sep)) return { status: 403 };
  if (isFile(target)) return { status: 200, file: target };
  if (existsSync(target) && statSync(target).isDirectory()) {
    if (!pathname.endsWith('/')) return { status: 308, location: `${pathname}/` };
    const index = join(target, 'index.html');
    if (isFile(index)) return { status: 200, file: index };
  }
  if (isFile(`${target}.html`)) return { status: 200, file: `${target}.html` };
  return { status: 404, file: join(root, '404.html') };
}

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let url;
  try {
    url = new URL(req.url ?? '/', 'http://localhost');
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  let result;
  try {
    result = resolveRequest(url.pathname);
  } catch {
    result = { status: 400 };
  }
  if (result.status === 308) {
    res.writeHead(308, { Location: result.location + url.search }).end();
    return;
  }
  if (!result.file || !isFile(result.file)) {
    res.writeHead(result.status === 200 ? 404 : result.status, { 'Content-Type': 'text/plain' }).end('Not found');
    return;
  }
  res.writeHead(result.status, {
    'Content-Type': TYPES[extname(result.file)] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(result.file).pipe(res);
});

server.listen(port, host, () => {
  console.log(`Serving ${root} at http://${host}:${port}/`);
});
