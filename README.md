# GPTracker · Landing inicial (P01 Inicio)

Página de inicio de GPTracker basada en la Fase 03 (UX / Arquitectura) y en los mockups de la Fase 04 (V1 Inicio, V2 Vista previa, V3 Calendario, E1 Búsqueda sin resultados, E2 Clima no disponible).

HTML, CSS y JavaScript sin librerías ni frameworks, y sin fuentes web. Objetivo: 100 en PageSpeed Insights (móvil y escritorio), Pingdom e Is Agentic.

## Estructura

```
site/                                 La web pública
  index.html                          Inicio: mapa, vista previa, calendario y secciones de la landing.
                                      CSS dentro de <style> (mobile first, breakpoints 600px y 900px)
  about.html   · about.md             Sobre el proyecto
  contact.html · contact.md           Contacto y sugerencias (#apoyar: apoya el proyecto)
  privacy.html · privacy.md           Privacidad y cookies
  index.md                            Versión Markdown de la portada (para agentes)
  404.html                            Página «Te has salido de la pista» (P12)
  llms.txt                            Guía para agentes (formato llmstxt.org) con «When to use»
  sitemap.xml · robots.txt            Mapa del sitio y reglas para buscadores
  css/pagina.css                      Estilos de las páginas de texto
  js/data.js                          Datos propios: circuitos y GPs (temporada 2027 de ejemplo)
  js/main.js                          Mapa, filtro, zoom, vista previa, calendario y buscador
  img/mapa-mundo.svg                  Mapa del mundo (Natural Earth, simplificado: 4,9 KB con gzip)
  img/gptracker-logo-oscuro-*.webp    Logo para fondo oscuro a 166×40 (1x) y 332×80 (2x)
  img/gptracker-logo.png              Logo claro (imagen para compartir en redes, og:image)
  img/favicon.svg · favicon.ico       Iconos
  img/GPTracker_logo.png              Logo original (no se carga en la página)
api/static.js                         Función de Vercel que sirve site/ (gzip, caché, Markdown, 404)
vercel.json                           Envía todas las peticiones a api/static.js
tests/static.test.js                  Tests de la función y de los archivos públicos
```

## Cómo verlo en local

Abre `site/index.html` en el navegador (funciona con doble clic) o sirve la carpeta `site/` con la extensión Live Server de VS Code.

## Tests

```bash
npm test
```

Usa el runner de tests que trae Node (18 o superior), sin dependencias. Comprueba:

- gzip y cabeceras de caché;
- negociación de Markdown y los 404 para navegadores y agentes;
- que no se pueda leer nada fuera de `site/`;
- `llms.txt`, `sitemap.xml`, `robots.txt` y el JSON-LD;
- la longitud de las páginas de confianza;
- que el resumen de `index.md` coincide con `js/data.js`.

Ejecútalo antes de cada `git push`.

## Cómo sirve la web `api/static.js`

- **Compresión gzip.** El CDN de Vercel usa Brotli y no se puede desactivar, pero Pingdom no reconoce Brotli («Compress components with gzip»). La función entrega HTML, JS, CSS, SVG, Markdown y XML comprimidos con gzip.
- **Caché.**
  - `js/`, `css/` e `img/`: un año en el navegador, con `Cache-Control` y `Expires`.
  - HTML, Markdown, XML y TXT: el navegador los revalida siempre; el CDN los guarda hasta el siguiente despliegue.
- **Markdown para agentes.** Con `Accept: text/markdown`, cada página se sirve desde su `.md` hermano, en la misma URL y con `Vary: Accept`. Los navegadores siguen recibiendo HTML. El CDN de Vercel incluye `Accept` en la clave de caché, así que cada versión se cachea por separado.
- **URL limpias.** `/about`, `/contact` y `/privacy` sirven sus `.html`.
- **404.** Responde en HTML (`404.html`), en Markdown (con enlaces a `llms.txt` y `sitemap.xml`) o en texto, según lo que pida el cliente.

## Al hacer cambios

- **Archivo de `js/`, `css/` o `img/`:** sube su versión donde se enlaza (`main.js?v=1` → `main.js?v=2`). Si no, quien ya visitó la web seguirá viendo la versión antigua.
- **Texto de una página:** actualiza también su `.md`. Los agentes leen el Markdown.
- **Página nueva:** créala dentro de `site/`, con su `.md`, su `<link rel="canonical">` y una entrada en `sitemap.xml` y `llms.txt`.
- **Calendario (`js/data.js`):** si cambia el número de GPs, actualiza la frase de `index.md`. El test avisa si no coincide.
- **Email de contacto:** `gptracker@testprovisional.com` es provisional. Para cambiarlo, búscalo y reemplázalo en `site/` (`index.html`, `contact.*` y `privacy.*`); el test comprueba que sea el mismo en todos.

### Comprobar tras desplegar

```bash
curl -sI -H "Accept-Encoding: gzip, deflate, br" https://gptrackerv1.vercel.app/ | grep -i content-encoding   # gzip
curl -sS -i -H "Accept: text/markdown" https://gptrackerv1.vercel.app/ | head -5                                # text/markdown
curl -sS -i -H "Accept: text/markdown" https://gptrackerv1.vercel.app/no-existe | head -5                       # 404 text/markdown
```

## Notas

- **Calendario:** las fechas de 2027 son provisionales, de ejemplo. Se editan en `site/js/data.js`.
- **Clima:** el clima actual de la vista previa se pide en tiempo real a [Open-Meteo](https://open-meteo.com/) (gratis y sin clave). Si falla, se muestra «No disponible» (estado E2).
- **Posición de los circuitos:** se calcula a partir de su latitud y longitud con la misma proyección del SVG (latitudes de 84 a −58).
- **Pendiente:** la Ficha del GP (P04). El botón «Ver ficha del GP» de momento muestra un aviso.
