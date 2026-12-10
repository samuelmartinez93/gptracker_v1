/*
 * Sirve los archivos de site/ comprimidos con gzip.
 *
 * Por qué existe: el CDN de Vercel comprime con Brotli siempre que el navegador
 * lo acepta, y Pingdom no reconoce Brotli («Compress components with gzip»).
 * Esta función entrega gzip con su propia cabecera Content-Encoding y fija la
 * caché de cada tipo de archivo («Add Expires headers»).
 * Las respuestas se guardan en el CDN de Vercel (s-maxage), así que la función
 * solo se ejecuta la primera vez tras cada despliegue.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(process.cwd(), 'site');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8'
};
// Formatos que ya vienen comprimidos (webp, png, jpg) no se vuelven a comprimir.
// .ico va en gzip porque, si no, el CDN de Vercel le aplica Brotli por su cuenta.
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.ico', '.txt']);
const YEAR = 31536000;

// Caché en memoria mientras la instancia de la función siga viva
const cache = new Map();

function load(file) {
  if (cache.has(file)) return cache.get(file);
  const raw = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  const entry = {
    ext,
    raw,
    gzip: COMPRESSIBLE.has(ext) ? zlib.gzipSync(raw, { level: 9 }) : null
  };
  cache.set(file, entry);
  return entry;
}

module.exports = (req, res) => {
  let rel = String(req.query.p || '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';

  // Evita salir de site/ con rutas tipo ../
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep)) return notFound(res);

  let entry;
  try {
    if (!fs.statSync(file).isFile()) return notFound(res);
    entry = load(file);
  } catch (e) {
    return notFound(res);
  }

  const isHtml = entry.ext === '.html';
  const acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const useGzip = entry.gzip && acceptsGzip;

  res.setHeader('Content-Type', TYPES[entry.ext] || 'application/octet-stream');
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (isHtml) {
    // El navegador siempre pregunta por el HTML; el CDN lo guarda hasta el siguiente despliegue
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.setHeader('CDN-Cache-Control', `public, max-age=${YEAR}`);
  } else {
    // js/ e img/ se versionan con ?v=N en index.html
    res.setHeader('Cache-Control', `public, max-age=${YEAR}, immutable`);
    res.setHeader('Expires', new Date(Date.now() + YEAR * 1000).toUTCString());
  }

  if (useGzip) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', entry.gzip.length);
    res.statusCode = 200;
    return res.end(req.method === 'HEAD' ? undefined : entry.gzip);
  }

  // Si el cliente no acepta gzip, que el CDN no guarde esta versión sin comprimir
  if (entry.gzip) res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Content-Length', entry.raw.length);
  res.statusCode = 200;
  return res.end(req.method === 'HEAD' ? undefined : entry.raw);
};

function notFound(res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('404 · Te has salido de la pista. Página no encontrada.');
}
