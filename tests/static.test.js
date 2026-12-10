/* Tests de api/static.js y de los archivos públicos de site/.
   Ejecutar con: npm test   (o: node --test tests/) */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PROJECT = path.join(__dirname, '..');
process.chdir(PROJECT); // la función lee site/ desde process.cwd(), como en Vercel
const handler = require('../api/static.js');
const SITE = path.join(PROJECT, 'site');
const BASE = 'https://gptrackerv1.vercel.app';

const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';

// Llama a la función como lo haría Vercel tras el rewrite (/ruta -> /api/static?p=ruta)
function request(p, headers, method) {
  const req = { method: method || 'GET', query: { p: p }, headers: Object.assign({ 'accept-encoding': 'gzip, deflate, br' }, headers || {}) };
  const res = {
    statusCode: 0, headers: {}, body: Buffer.alloc(0),
    setHeader(k, v) { this.headers[k.toLowerCase()] = String(v); },
    end(b) { this.body = b || Buffer.alloc(0); }
  };
  handler(req, res);
  res.text = function () {
    return (res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(res.body) : res.body).toString('utf8');
  };
  return res;
}

const read = (f) => fs.readFileSync(path.join(SITE, f), 'utf8');
const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '')
  .replace(/<(header|footer)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ').trim();

/* ---------- Compresión y caché (Pingdom) ---------- */
test('la portada se sirve en HTML con gzip y sin caché en el navegador', () => {
  const res = request('index.html', { accept: BROWSER_ACCEPT });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^text\/html/);
  assert.equal(res.headers['content-encoding'], 'gzip');
  assert.equal(res.headers['cache-control'], 'public, max-age=0, must-revalidate');
  assert.equal(res.text(), read('index.html'));
});

test('los recursos versionados tienen caché de un año y Expires', () => {
  for (const f of ['js/main.js', 'js/data.js', 'img/mapa-mundo.svg', 'css/pagina.css']) {
    const res = request(f);
    assert.equal(res.statusCode, 200, f);
    assert.equal(res.headers['cache-control'], 'public, max-age=31536000, immutable', f);
    assert.ok(res.headers.expires, f);
    assert.equal(res.headers['content-encoding'], 'gzip', f);
  }
});

test('las imágenes ya comprimidas (webp) no se comprimen otra vez', () => {
  const res = request('img/gptracker-logo-oscuro-166.webp');
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-encoding'], undefined);
});

test('sin Accept-Encoding gzip se sirve sin comprimir y el CDN no lo guarda', () => {
  const res = request('index.html', { 'accept-encoding': '' });
  assert.equal(res.headers['content-encoding'], undefined);
  assert.equal(res.headers['cdn-cache-control'], 'no-store');
});

/* ---------- Negociación de Markdown ---------- */
test('Accept: text/markdown en la portada devuelve Markdown con Vary: Accept', () => {
  const res = request('index.html', { accept: 'text/markdown' });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^text\/markdown/);
  assert.match(res.headers.vary, /\bAccept\b/);
  assert.match(res.headers.vary, /Accept-Encoding/);
  assert.equal(res.text(), read('index.md'));
  assert.ok(res.text().length > 100);
});

test('Accept: text/html en la portada sigue devolviendo HTML con Vary: Accept', () => {
  const res = request('index.html', { accept: 'text/html' });
  assert.match(res.headers['content-type'], /^text\/html/);
  assert.match(res.headers.vary, /\bAccept\b/);
  assert.match(res.headers.link, /<\/index\.md>; rel="alternate"; type="text\/markdown"/);
});

test('preferencia de Markdown según la cabecera Accept', () => {
  assert.equal(handler.prefersMarkdown('text/markdown'), true);
  assert.equal(handler.prefersMarkdown('text/markdown, text/html;q=0.9'), true);
  assert.equal(handler.prefersMarkdown('text/markdown;q=0.5, text/html'), false);
  assert.equal(handler.prefersMarkdown(BROWSER_ACCEPT), false);
  assert.equal(handler.prefersMarkdown('*/*'), false);
  assert.equal(handler.prefersMarkdown(''), false);
});

test('las páginas de confianza también negocian Markdown y tienen URL limpia', () => {
  for (const page of ['about', 'contact', 'privacy']) {
    const html = request(page, { accept: BROWSER_ACCEPT });
    assert.equal(html.statusCode, 200, page);
    assert.match(html.headers['content-type'], /^text\/html/, page);
    assert.equal(html.text(), read(page + '.html'), page);

    const md = request(page, { accept: 'text/markdown' });
    assert.match(md.headers['content-type'], /^text\/markdown/, page);
    assert.equal(md.text(), read(page + '.md'), page);

    assert.equal(request(page + '.html').statusCode, 200, page + '.html');
    assert.equal(request(page + '.md').statusCode, 200, page + '.md');
  }
});

/* ---------- 404 ---------- */
test('404 en Markdown para agentes, con enlaces a llms.txt y sitemap', () => {
  const res = request('__ora-404-probe', { accept: 'text/markdown' });
  assert.equal(res.statusCode, 404);
  assert.match(res.headers['content-type'], /^text\/markdown/);
  const body = res.text();
  assert.ok(body.length >= 20);
  assert.match(body, /llms\.txt/);
  assert.match(body, /sitemap\.xml/);
});

test('404 en HTML para navegadores y en texto para clientes sin Accept HTML', () => {
  const html = request('no-existe', { accept: BROWSER_ACCEPT });
  assert.equal(html.statusCode, 404);
  assert.match(html.headers['content-type'], /^text\/html/);
  assert.match(html.text(), /Te has salido de la pista/);

  const plain = request('no-existe', { accept: 'application/json' });
  assert.equal(plain.statusCode, 404);
  assert.match(plain.headers['content-type'], /^text\/plain/);
});

test('no se puede leer nada fuera de site/', () => {
  for (const p of ['../vercel.json', '../api/static.js', '..%2Fvercel.json', '/../package.json']) {
    assert.equal(request(p, { accept: 'text/html' }).statusCode, 404, p);
  }
});

test('HEAD devuelve cabeceras sin cuerpo', () => {
  const res = request('index.html', {}, 'HEAD');
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.length, 0);
});

/* ---------- Archivos para agentes y SEO ---------- */
test('llms.txt sigue el formato llmstxt.org e incluye «When to use»', () => {
  const res = request('llms.txt');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^text\/plain/);
  const txt = res.text();
  assert.match(txt, /^# GPTracker\n/);
  assert.match(txt, /\n> .+/);
  assert.match(txt, /\n## When to use GPTracker\n/);
  const links = txt.match(/^- \[[^\]]+\]\(https:\/\/[^)]+\)/gm) || [];
  assert.ok(links.length >= 4);
});

test('sitemap.xml es válido y cada URL existe', () => {
  const res = request('sitemap.xml');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^application\/xml/);
  const xml = res.text();
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const lastmods = [...xml.matchAll(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/g)];
  assert.equal(locs.length, 4);
  assert.equal(lastmods.length, locs.length);
  for (const loc of locs) {
    assert.ok(loc.startsWith(BASE + '/'), loc);
    assert.equal(request(loc.slice(BASE.length + 1), { accept: 'text/html' }).statusCode, 200, loc);
  }
});

test('robots.txt enlaza el sitemap', () => {
  assert.match(request('robots.txt').text(), /^Sitemap: https:\/\/gptrackerv1\.vercel\.app\/sitemap\.xml$/m);
});

test('la portada tiene canonical, lang, og:image, og:type y JSON-LD completo', () => {
  const html = read('index.html');
  assert.match(html, /<html lang="es">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/gptrackerv1\.vercel\.app\/">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/[^"]+">/);
  assert.match(html, /<meta property="og:type" content="website">/);

  const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(json, 'falta el JSON-LD');
  const graph = JSON.parse(json[1])['@graph'];
  const byType = (t) => graph.find((n) => n['@type'] === t);

  const org = byType('Organization');
  assert.ok(org.email && org.contactPoint.email && org.contactPoint.contactType);
  assert.equal(org.address['@type'], 'PostalAddress');
  assert.ok(org.address.addressLocality && org.address.addressCountry);

  const app = byType('WebApplication');
  assert.ok(app.name && app.description && app.url && app.offers);
  // Los términos de producto deben aparecer también en el texto de la página
  const pageText = html.toLowerCase();
  app.keywords.split(',').map((k) => k.trim().toLowerCase()).forEach((k) => {
    assert.ok(pageText.includes(k), 'keyword sin presencia en la página: ' + k);
  });
  assert.ok(byType('WebSite'));
});

test('las páginas de confianza tienen al menos 500 caracteres de contenido y canonical propio', () => {
  for (const page of ['about', 'contact', 'privacy']) {
    const html = read(page + '.html');
    assert.ok(visibleText(html).length >= 500, page + ': ' + visibleText(html).length);
    assert.match(html, new RegExp('<link rel="canonical" href="' + BASE + '/' + page + '">'));
    assert.ok(fs.existsSync(path.join(SITE, page + '.md')), page + '.md');
  }
});

test('el email de contacto es el mismo en todos los archivos', () => {
  const emails = new Set();
  for (const f of ['index.html', 'contact.html', 'contact.md', 'privacy.html', 'privacy.md']) {
    (read(f).match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []).forEach((e) => emails.add(e));
  }
  assert.deepEqual([...emails], ['gptracker@testprovisional.com']);
});

test('el mapa y el calendario no bloquean el scroll de la página', () => {
  // overscroll-behavior: contain impedía bajar a las secciones al deslizar sobre el mapa
  const css = read('index.html').match(/<style>([\s\S]*?)<\/style>/)[1];
  for (const sel of ['.map-viewport', '.view--calendar']) {
    const block = css.match(new RegExp(sel.replace('.', '\\.') + '\\s*\\{([^}]*)\\}'))[1];
    assert.doesNotMatch(block, /overscroll-behavior\s*:\s*(contain|none)/, sel);
  }
});

test('el resumen de index.md coincide con los datos del calendario', () => {
  global.window = {};
  require('../site/js/data.js');
  const gps = global.window.GPT_DATA.gps;
  const f1 = gps.filter((g) => g.series === 'f1').length;
  const motogp = gps.filter((g) => g.series === 'motogp').length;
  assert.match(read('index.md'), new RegExp(f1 + ' Grandes Premios de Fórmula 1 y ' + motogp + ' de MotoGP'));
});
