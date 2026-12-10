# GPTracker · Landing inicial (P01 Inicio)

Página de inicio de GPTracker basada en la Fase 03 (UX / Arquitectura) y en los mockups de la Fase 04 (V1 Inicio, V2 Vista previa, V3 Calendario, E1 Búsqueda sin resultados, E2 Clima no disponible).

HTML, CSS y JavaScript sin librerías ni frameworks, y sin fuentes web, para puntuar alto en PageSpeed Insights y Pingdom.

## Estructura

```
site/                                 La web
  index.html                          Inicio: mapa, vista previa, calendario y secciones de la landing.
                                      El CSS va dentro de <style> en el <head> (mobile first, breakpoints 600px y 900px)
  js/data.js                          Datos propios: circuitos y GPs (temporada 2027 de ejemplo)
  js/main.js                          Mapa, filtro, zoom, vista previa, calendario y buscador
  img/mapa-mundo.svg                  Mapa del mundo generado a partir de Natural Earth (dominio público)
  img/gptracker-logo-oscuro-*.webp    Logo para fondo oscuro a 166×40 (1x) y 332×80 (2x)
  img/gptracker-logo.png              Logo claro reducido (imagen para compartir en redes, og:image)
  img/favicon.svg                     Icono de la pestaña
  img/GPTracker_logo.png              Logo original (no se carga en la página)
  favicon.ico                         Icono para navegadores y herramientas que piden /favicon.ico
api/static.js                         Función de Vercel que sirve site/ con gzip y cabeceras de caché
vercel.json                           Envía todas las peticiones a api/static.js
```

El CSS está dentro del HTML a propósito: así no hay una petición extra que bloquee el renderizado, como recomienda PageSpeed Insights.

## Cómo verlo en local

Abre `site/index.html` en el navegador (funciona con doble clic) o sirve la carpeta `site/` con la extensión Live Server de VS Code.

## Despliegue en Vercel: compresión y caché

Por defecto, el CDN de Vercel comprime con **Brotli** siempre que el navegador lo acepta, y no se puede desactivar. Brotli es mejor que gzip, pero Pingdom no lo reconoce y marca «Compress components with gzip» aunque todo vaya comprimido.

Para sacar 100 en Pingdom, `api/static.js` sirve los archivos de `site/` así:

- **Compresión:** HTML, JS y SVG van comprimidos con **gzip** (`Content-Encoding: gzip`). WebP, PNG e ICO no, porque ya vienen comprimidos.
- **Caché de `js/` e `img/`:** un año en el navegador (`Cache-Control` y `Expires`), lo que resuelve «Add Expires headers».
- **Caché del HTML:** el navegador lo vuelve a pedir siempre. El CDN de Vercel lo guarda hasta el siguiente despliegue, así que la función solo se ejecuta una vez por archivo y el resto de visitas salen directamente del CDN.

**Importante:** si cambias un archivo de `js/` o `img/`, sube el número de versión donde se enlaza en `index.html` (`main.js?v=1` → `main.js?v=2`). Si no, quien ya haya visitado la web seguirá viendo la versión antigua.

### Comprobar que funciona tras desplegar

```bash
curl -sI -H "Accept-Encoding: gzip, deflate, br" https://gptrackerv1.vercel.app/ | grep -i content-encoding
# Debe responder: content-encoding: gzip
```

## Notas

- **Calendario:** las fechas de 2027 son provisionales, de ejemplo. Se editan en `site/js/data.js`.
- **Clima:** el clima actual de la vista previa se pide en tiempo real a [Open-Meteo](https://open-meteo.com/) (gratis y sin clave). Si falla, se muestra «No disponible» (estado E2).
- **Posición de los circuitos:** se calcula a partir de su latitud y longitud con la misma proyección del SVG (latitudes de 84 a −58).
- **Páginas pendientes:** `contacto.html` (P10) y `legal.html` (P11), enlazadas desde el pie, y la Ficha del GP (P04). El botón «Ver ficha del GP» de momento muestra un aviso. Cuando las crees, ponlas dentro de `site/`.
