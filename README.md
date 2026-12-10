# GPTracker · Landing inicial (P01 Inicio)

Página de inicio de GPTracker basada en la Fase 03 (UX / Arquitectura) y en los mockups de la Fase 04 (V1 Inicio, V2 Vista previa, V3 Calendario, E1 Búsqueda sin resultados, E2 Clima no disponible).

HTML, CSS y JavaScript sin librerías ni frameworks, y sin fuentes web, para puntuar alto en PageSpeed Insights.

## Estructura

```
index.html              Inicio: mapa, vista previa, calendario y secciones de la landing
css/styles.css          Estilos mobile first (breakpoints en 600px y 900px)
js/data.js              Datos propios: circuitos y GPs (temporada 2027 de ejemplo)
js/main.js              Mapa, filtro, zoom, vista previa, calendario y buscador
img/mapa-mundo.svg      Mapa del mundo generado a partir de Natural Earth (dominio público)
img/gptracker-logo*.png Logo reducido (versión clara y versión para fondo oscuro)
img/favicon.svg         Icono de la pestaña
img/GPTracker_logo.png  Logo original (no se carga en la página)
```

## Cómo verlo

Abre `index.html` en el navegador. Funciona también con doble clic (`file://`), pero para medir con PageSpeed o Lighthouse conviene servirlo, por ejemplo con la extensión Live Server de VS Code.

## Notas

- **Calendario:** las fechas de 2027 son provisionales, de ejemplo. Se editan en `js/data.js`.
- **Clima:** el clima actual de la vista previa se pide en tiempo real a [Open-Meteo](https://open-meteo.com/) (gratis y sin clave). Si falla, se muestra «No disponible» (estado E2).
- **Posición de los circuitos:** se calcula a partir de su latitud y longitud con la misma proyección del SVG (latitudes de 84 a −58).
- **Páginas pendientes:** `contacto.html` (P10) y `legal.html` (P11), enlazadas desde el pie, y la Ficha del GP (P04). El botón «Ver ficha del GP» de momento muestra un aviso.
