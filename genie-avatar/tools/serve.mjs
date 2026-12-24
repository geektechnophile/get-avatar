// Small static server for the built app: node tools/serve.mjs [port]
import { createReadStream, statSync } from 'node:fs'; import { createServer } from 'node:http'; import { extname, join, normalize } from 'node:path'; import { fileURLToPath } from 'node:url';
const D = fileURLToPath(new URL('../out', import.meta.url)), port = Number(process.argv[2] ?? process.env.PORT ?? 4180), T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
createServer((q, r) => {
  let p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (p.endsWith('/')) p += 'index.html'; const f = join(D, p); let s; try { s = f.startsWith(D) && statSync(f); } catch { s = null; }
  if (!s || !s.isFile()) { r.writeHead(404, { 'content-type': 'text/plain' }); r.end('Not found'); return; }
  r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': p.includes('/_next/static/') ? 'public, max-age=31536000, immutable' : 'no-cache' }); if (q.method === 'HEAD') r.end(); else createReadStream(f).pipe(r);
}).listen(port, '0.0.0.0', () => console.log(`http://localhost:${port}`));
