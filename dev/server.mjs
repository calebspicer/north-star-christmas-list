// Local preview: node dev/server.mjs  ->  http://localhost:8787
// Serves Index.html and answers its API calls with the real Code.gs over an in-memory sheet.
// Env: PORT, FAMILY_CODE, LATENCY_MS (simulate Apps Script round trips).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createBackend, appDir } from './gas-shim.mjs';

const port = Number(process.env.PORT || 8787);
const latency = Number(process.env.LATENCY_MS || 0);
const backend = createBackend({ familyCode: process.env.FAMILY_CODE || null });

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let payload = {};
      try { payload = JSON.parse(body); } catch { payload = {}; }
      const out = JSON.stringify(backend.api(payload));
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(out);
      }, latency);
    });
    return;
  }
  if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?') || req.url.startsWith('/#'))) {
    const html = fs.readFileSync(path.join(appDir, 'Index.html'), 'utf8').replace(/const API_URL = '[^']*';/, "const API_URL = '/api';");
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  res.writeHead(404);
  res.end('Not found');
}).listen(port, () => console.log(`Preview on http://localhost:${port}`));
