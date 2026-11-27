const express = require('express');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.disable('x-powered-by');

const COMPRESSIBLE_RE = /\.(html|js|css|json|svg|csv|txt|webmanifest)$/i;
const compressedCache = new Map();

function sendCompressedAsset(req, res, filePath) {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const encoding = acceptEncoding.includes('br')
    ? 'br'
    : acceptEncoding.includes('gzip')
      ? 'gzip'
      : '';
  if (!encoding) return false;

  try {
    const stat = fs.statSync(filePath);
    const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
    const isHtml = filePath.endsWith('.html');
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', isHtml ? 'no-cache' : 'public, max-age=300, must-revalidate');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return true;
    }

    const cacheKey = `${filePath}:${encoding}:${stat.mtimeMs}`;
    let payload = compressedCache.get(cacheKey);
    if (!payload) {
      const raw = fs.readFileSync(filePath);
      payload = encoding === 'br'
        ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
        : zlib.gzipSync(raw, { level: 6 });
      if (compressedCache.size > 32) compressedCache.clear();
      compressedCache.set(cacheKey, payload);
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentTypes = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.webmanifest': 'application/manifest+json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.csv': 'text/csv; charset=utf-8',
      '.txt': 'text/plain; charset=utf-8',
    };
    res.setHeader('Content-Type', contentTypes[ext] || 'application/octet-stream');
    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Vary', 'Accept-Encoding');
    res.send(payload);
    return true;
  } catch (_) {
    return false;
  }
}

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const cleanUrl = (req.path || '/').split('?')[0];
  const relPath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  if (!COMPRESSIBLE_RE.test(relPath)) return next();

  const fullPath = path.resolve(__dirname, relPath);
  if (!fullPath.startsWith(path.resolve(__dirname)) || !fs.existsSync(fullPath)) return next();
  if (fs.statSync(fullPath).isDirectory()) return next();

  if (sendCompressedAsset(req, res, fullPath)) return;
  next();
});

app.use(express.static(__dirname, {
  extensions: ['html'],
  index: 'index.html',
  etag: true,
  lastModified: true,
  setHeaders: (res, filePath) => {
    if (/\.(png|jpg|jpeg|webp|gif|ico|woff2?)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else if (/\.html$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
    }
  }
}));

app.get('/', (req, res) => {
  const indexPath = path.join(__dirname, 'index.html');
  if (sendCompressedAsset(req, res, indexPath)) return;
  res.sendFile(indexPath);
});

app.listen(PORT, HOST, () => {
  console.log(`KSG Tag Generator System running at http://${HOST}:${PORT}/`);
});