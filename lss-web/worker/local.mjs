#!/usr/bin/env node
/*
 * Runs the same Worker code on your own computer (no Cloudflare needed), for development and demos:
 *   GEMINI_API_KEY=... ALLOWED_ORIGINS=http://localhost:8000 node worker/local.mjs
 * Then set AI_ENDPOINT to http://localhost:8787 in js/config.js and serve the site with `python3 -m http.server 8000`.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from './src/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ALLOWED_ORIGINS: 'http://localhost:8000', ...process.env };
const indexFile = env.INDEX_FILE || path.join(ROOT, 'data', 'rag-index.json');
const port = Number(env.PORT || 8787);

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : body });
  const response = await handle(request, env, { readIndex: async () => fs.readFileSync(indexFile, 'utf8') });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`Case generator listening on http://localhost:${port} (index: ${indexFile})`));
