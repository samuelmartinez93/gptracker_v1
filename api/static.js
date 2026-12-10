/*
 * Sirve los archivos de site/ comprimidos con gzip.
 *
 * Por qué existe:
 * - El CDN de Vercel comprime con Brotli siempre que el navegador lo acepta, y
 *   Pingdom no reconoce Brotli («Compress components with gzip»). Esta función
 *   entrega gzip con su propia cabecera Content-Encoding.
 * - Fija la caché de cada tipo de archivo («Add Expires headers»).
 * - Negociación de contenido para agentes: si la petición prefiere
 *   `Accept: text/markdown`, las páginas se sirven en Markdown (archivo .md
 *   hermano del .html) con `Vary: Accept`. Los 404 también responden en Markdown.
 *
 * Las respuestas se guardan en el CDN de Vercel, que incluye Accept y
 * Accept-Encoding en la clave de caché, así que la función solo se ejecuta la
 * primera vez tras cada despliegue.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(process.cwd(), 'site');
const SITE_URL = 'https://gptrackerv1.vercel.app';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg'
};
// Formatos que ya vienen comprimidos (webp, png, jpg) no se vuelven a comprimir.
// .ico va en gzip porque, si no, el CDN de Vercel le aplica Brotli por su cuenta.
const COMPRESSIBLE = new Set(['.html', '.md', '.js', '.css', '.json', '.xml', '.txt', '.svg', '.ico']);
// Documentos sin versión en la URL: el navegador siempre los revalida
const DOCUMENTS = new Set(['.html', '.md', '.xml', '.txt']);
const YEAR = 31536000;

const MARKDOWN_404 = [
  '# 404 · Página no encontrada',
  '',
  'Te has salido de la pista: la dirección que has pedido no existe en GPTracker.',
  '',
  `- [Inicio](${SITE_URL}/): mapa y calendario de Grandes Premios de F1 y MotoGP`,
  `- [llms.txt](${SITE_URL}/llms.txt): guía para agentes y modelos de lenguaje`,
  `- [Mapa del sitio](${SITE_URL}/sitemap.xml): todas las páginas indexables`,
  ''
].join('\n');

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

function isFile(file) {
  try { return fs.statSync(file).isFile(); } catch (e) { return false; }
}

// Ruta pedida -> archivo dentro de site/ (o null). Admite URLs limpias: /about -> about.html
function resolve(rel) {
  rel = rel.replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep)) return null; // evita salir de site/ con ../
  if (isFile(file)) return file;
  if (!path.extname(file) && isFile(file + '.html')) return file + '.html';
  return null;
}

// Calidad (q) que el cliente da a cada tipo en la cabecera Accept
function acceptQ(accept, types) {
  let best = 0;
  String(accept || '').split(',').forEach(function (part) {
    const bits = part.trim().split(';');
    const type = bits[0].trim().toLowerCase();
    if (types.indexOf(type) === -1) return;
    let q = 1;
    bits.slice(1).forEach(function (p) {
      const kv = p.trim().split('=');
      if (kv[0] === 'q') q = parseFloat(kv[1]) || 0;
    });
    best = Math.max(best, q);
  });
  return best;
}

function prefersMarkdown(accept) {
  const md = acceptQ(accept, ['text/markdown', 'text/x-markdown']);
  const html = acceptQ(accept, ['text/html', 'application/xhtml+xml']);
  return md > 0 && md >= html;
}

function send(req, res, status, ext, body, extraHeaders) {
  const acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const canGzip = COMPRESSIBLE.has(ext);
  const headers = Object.assign({
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Vary': 'Accept-Encoding',
    'X-Content-Type-Options': 'nosniff'
  }, extraHeaders);
  Object.keys(headers).forEach(function (k) { res.setHeader(k, headers[k]); });

  let payload = body;
  if (canGzip && acceptsGzip) {
    payload = body.gzip || zlib.gzipSync(body.raw || body, { level: 9 });
    res.setHeader('Content-Encoding', 'gzip');
  } else {
    payload = body.raw || body;
    // Que el CDN no guarde la versión sin comprimir y se la dé a otros
    if (canGzip) res.setHeader('CDN-Cache-Control', 'no-store');
  }
  res.setHeader('Content-Length', payload.length);
  res.statusCode = status;
  res.end(req.method === 'HEAD' ? undefined : payload);
}

function notFound(req, res) {
  const accept = req.headers.accept || '';
  const headers = { 'Cache-Control': 'no-store', 'Vary': 'Accept, Accept-Encoding' };
  if (prefersMarkdown(accept)) {
    return send(req, res, 404, '.md', Buffer.from(MARKDOWN_404), headers);
  }
  const page404 = path.join(ROOT, '404.html');
  if ((!accept || acceptQ(accept, ['text/html', '*/*', 'text/*']) > 0) && isFile(page404)) {
    return send(req, res, 404, '.html', load(page404), headers);
  }
  return send(req, res, 404, '.txt', Buffer.from(MARKDOWN_404), headers);
}

module.exports = function (req, res) {
  let file = resolve(String((req.query && req.query.p) || ''));
  if (!file) return notFound(req, res);

  let ext = path.extname(file).toLowerCase();
  const headers = {};

  // Negociación de contenido: misma URL, HTML para navegadores y Markdown para agentes
  if (ext === '.html') {
    const mdFile = file.slice(0, -5) + '.md';
    const hasMd = isFile(mdFile);
    headers['Vary'] = 'Accept, Accept-Encoding';
    if (hasMd) {
      const mdUrl = '/' + path.relative(ROOT, mdFile).split(path.sep).join('/');
      headers['Link'] = `<${mdUrl}>; rel="alternate"; type="text/markdown"`;
    }
    if (hasMd && prefersMarkdown(req.headers.accept)) {
      file = mdFile;
      ext = '.md';
    }
  }

  if (DOCUMENTS.has(ext)) {
    // El navegador siempre pregunta; el CDN lo guarda hasta el siguiente despliegue
    headers['Cache-Control'] = 'public, max-age=0, must-revalidate';
    headers['CDN-Cache-Control'] = `public, max-age=${YEAR}`;
  } else {
    // js/, css/ e img/ se versionan con ?v=N en el HTML
    headers['Cache-Control'] = `public, max-age=${YEAR}, immutable`;
    headers['Expires'] = new Date(Date.now() + YEAR * 1000).toUTCString();
  }

  return send(req, res, 200, ext, load(file), headers);
};

// Exportado para los tests
module.exports.prefersMarkdown = prefersMarkdown;
