/* GPTracker · Inicio (P01) — mapa, vista previa, calendario y buscador.
   JavaScript sin dependencias. Los datos vienen de js/data.js. */
(function () {
  'use strict';

  var DATA = window.GPT_DATA;
  if (!DATA) return;

  var CIRCUITS = DATA.circuits;
  var GPS = DATA.gps.slice().sort(function (a, b) { return a.start < b.start ? -1 : 1; });
  var SERIES_LABEL = { f1: 'F1', motogp: 'MotoGP' };
  var MONTHS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
  var MONTHS_LONG = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  var DAY = 86400000;

  // Proyección del mapa (debe coincidir con img/mapa-mundo.svg)
  var LAT_N = 84, LAT_S = -58;

  var state = { filter: 'ambas', view: 'mapa', hidePast: false, selected: null };
  var weatherCache = {};

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  /* ---------- Utilidades de fechas ---------- */
  function parseDate(iso) {
    var p = iso.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function today() {
    var d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function formatRange(gp) {
    var s = parseDate(gp.start), e = parseDate(gp.end);
    if (s.getMonth() === e.getMonth()) return pad(s.getDate()) + '–' + pad(e.getDate()) + ' ' + MONTHS[s.getMonth()];
    return pad(s.getDate()) + ' ' + MONTHS[s.getMonth()] + ' – ' + pad(e.getDate()) + ' ' + MONTHS[e.getMonth()];
  }
  function status(gp) {
    var t = today();
    if (parseDate(gp.end) < t) return 'past';
    if (parseDate(gp.start) <= t) return 'live';
    return 'upcoming';
  }
  function daysTo(gp) { return Math.round((parseDate(gp.start) - today()) / DAY); }

  /* ---------- Datos filtrados ---------- */
  function isVisible(gp) { return state.filter === 'ambas' || gp.series === state.filter; }
  function visibleGps() { return GPS.filter(isVisible); }
  function nextGp(list) {
    for (var i = 0; i < list.length; i++) if (status(list[i]) !== 'past') return list[i];
    return null;
  }
  function gpById(id) { for (var i = 0; i < GPS.length; i++) if (GPS[i].id === id) return GPS[i]; return null; }
  function gpsAtCircuit(circuitId, onlyVisible) {
    return GPS.filter(function (g) { return g.circuit === circuitId && (!onlyVisible || isVisible(g)); });
  }
  // GP más relevante de un circuito: el próximo, o el último celebrado
  function bestGpAt(circuitId) {
    var list = gpsAtCircuit(circuitId, true);
    if (!list.length) list = gpsAtCircuit(circuitId, false);
    return nextGp(list) || list[list.length - 1];
  }

  function position(c) {
    return {
      x: (c.lon + 180) / 360,
      y: (LAT_N - c.lat) / (LAT_N - LAT_S)
    };
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* ---------- Toast ---------- */
  var toastTimer;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 2800);
  }

  /* ==========================================================================
     Mapa
     ========================================================================== */
  var markersEl = $('#map-markers');
  var viewport = $('#map-viewport');
  var canvas = $('#map-canvas');

  function renderMarkers() {
    var byCircuit = {};
    visibleGps().forEach(function (gp) {
      (byCircuit[gp.circuit] = byCircuit[gp.circuit] || []).push(gp);
    });

    var html = '';
    Object.keys(byCircuit).forEach(function (cid) {
      var c = CIRCUITS[cid];
      var list = byCircuit[cid];
      var series = {};
      list.forEach(function (g) { series[g.series] = true; });
      var kind = series.f1 && series.motogp ? 'ambas' : (series.f1 ? 'f1' : 'motogp');
      var pos = position(c);
      var names = list.map(function (g) { return g.name + ' (' + SERIES_LABEL[g.series] + ')'; }).join(', ');
      html += '<button type="button" class="marker marker--' + kind + (state.selected === cid ? ' is-selected' : '') +
        '" data-circuit="' + cid + '" style="left:' + (pos.x * 100).toFixed(2) + '%;top:' + (pos.y * 100).toFixed(2) + '%"' +
        ' aria-label="' + escapeHtml(c.name + ', ' + c.country + ': ' + names) + '">' +
        '<span class="marker__tip" aria-hidden="true">' + escapeHtml(c.city) + '</span></button>';
    });
    markersEl.innerHTML = html;
  }

  markersEl.addEventListener('click', function (e) {
    var btn = e.target.closest('.marker');
    if (!btn) return;
    var gp = bestGpAt(btn.getAttribute('data-circuit'));
    if (gp) openPreview(gp.id);
  });

  function centerOn(circuitId, smooth) {
    var c = CIRCUITS[circuitId];
    if (!c) return;
    var pos = position(c);
    var x = canvas.offsetLeft + pos.x * canvas.offsetWidth;
    var y = canvas.offsetTop + pos.y * canvas.offsetHeight;
    viewport.scrollTo({
      left: x - viewport.clientWidth / 2,
      top: y - viewport.clientHeight / 2,
      behavior: smooth ? 'smooth' : 'auto'
    });
  }

  // Arrastrar el mapa con el ratón (en táctil ya funciona el scroll nativo)
  (function enableDrag() {
    var start = null, moved = false;
    viewport.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
      moved = false;
    });
    window.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) > 5) { moved = true; viewport.classList.add('is-dragging'); }
      if (moved) { viewport.scrollLeft = start.left - dx; viewport.scrollTop = start.top - dy; }
    });
    window.addEventListener('pointerup', function () {
      start = null;
      viewport.classList.remove('is-dragging');
    });
    viewport.addEventListener('click', function (e) {
      if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; }
    }, true);
  })();

  // Zoom con botones: mantiene centrado el punto que se estaba viendo
  var ZOOMS = [1, 1.6, 2.5, 4];
  var zoomIndex = 0;
  function setZoom(index) {
    index = Math.max(0, Math.min(ZOOMS.length - 1, index));
    var cx = (viewport.scrollLeft + viewport.clientWidth / 2 - canvas.offsetLeft) / canvas.offsetWidth;
    var cy = (viewport.scrollTop + viewport.clientHeight / 2 - canvas.offsetTop) / canvas.offsetHeight;
    zoomIndex = index;
    canvas.style.setProperty('--zoom', ZOOMS[index]);
    viewport.scrollLeft = canvas.offsetLeft + cx * canvas.offsetWidth - viewport.clientWidth / 2;
    viewport.scrollTop = canvas.offsetTop + cy * canvas.offsetHeight - viewport.clientHeight / 2;
    $('[data-zoom="1"]').disabled = index === ZOOMS.length - 1;
    $('[data-zoom="-1"]').disabled = index === 0;
  }
  $$('[data-zoom]').forEach(function (b) {
    b.addEventListener('click', function () { setZoom(zoomIndex + Number(b.getAttribute('data-zoom'))); });
  });
  $('[data-zoom="-1"]').disabled = true;

  /* ---------- Tarjeta Próximo GP ---------- */
  function renderNextGp() {
    var gp = nextGp(visibleGps());
    var card = $('#next-gp');
    if (!gp) {
      $('#next-gp-name').textContent = 'La temporada ha terminado';
      $('#next-gp-meta').textContent = 'Pronto publicaremos el calendario del año que viene.';
      $('#next-gp-count').hidden = true;
      card.removeAttribute('data-gp');
      return;
    }
    var c = CIRCUITS[gp.circuit];
    var st = status(gp);
    $('#next-gp-name').textContent = gp.name;
    $('#next-gp-meta').textContent = c.city + ' · ' + SERIES_LABEL[gp.series] + ' · ' + formatRange(gp);
    var count = $('#next-gp-count');
    count.hidden = false;
    if (st === 'live') {
      count.innerHTML = '<b>YA</b><small>en curso</small>';
    } else {
      var d = daysTo(gp);
      count.innerHTML = '<b>' + d + '</b><small>' + (d === 1 ? 'día' : 'días') + '</small>';
    }
    card.setAttribute('data-gp', gp.id);
  }

  $('#next-gp').addEventListener('click', function () {
    var id = this.getAttribute('data-gp');
    if (id) { setView('mapa'); openPreview(id, true); }
  });

  /* ==========================================================================
     Vista previa del GP (V2)
     ========================================================================== */
  var preview = $('#preview');
  var lastFocus = null;

  function openPreview(gpId, center) {
    var gp = gpById(gpId);
    if (!gp) return;
    var c = CIRCUITS[gp.circuit];
    var st = status(gp);

    if (!preview.hidden && state.selected === gp.circuit && preview.getAttribute('data-gp') === gpId) return;
    if (preview.hidden) lastFocus = document.activeElement;

    state.selected = gp.circuit;
    preview.setAttribute('data-gp', gpId);
    renderMarkers();

    $('#preview-title').textContent = gp.name;
    $('#preview-place').textContent = c.name + ' · ' + c.city + ' (' + c.country + ')';
    $('#preview-chips').innerHTML =
      '<span class="chip chip--' + gp.series + '">' + SERIES_LABEL[gp.series] + '</span>' +
      '<span class="chip">' + formatRange(gp) + '</span>';

    // Faltan / estado
    if (st === 'upcoming') {
      var d = daysTo(gp);
      $('#tile-count-label').textContent = 'Faltan';
      $('#tile-count').textContent = d;
      $('#tile-count-sub').textContent = d === 1 ? 'día' : 'días';
    } else {
      $('#tile-count-label').textContent = 'Estado';
      $('#tile-count').textContent = st === 'live' ? 'En curso' : 'Celebrado';
      $('#tile-count-sub').textContent = st === 'live' ? 'este fin de semana' : formatRange(gp);
    }

    // Moneda
    $('#tile-currency').textContent = c.currency[0];
    $('#tile-currency-sub').textContent = c.currency[1];

    // Otros GPs en el mismo circuito
    var others = gpsAtCircuit(gp.circuit, false).filter(function (g) { return g.id !== gp.id; });
    var more = $('#preview-more');
    if (others.length) {
      $('#preview-more-list').innerHTML = others.map(function (g) {
        return '<li><button type="button" data-gp="' + g.id + '">' + escapeHtml(g.name) +
          ' <span>' + SERIES_LABEL[g.series] + ' · ' + formatRange(g) + '</span></button></li>';
      }).join('');
      more.hidden = false;
    } else {
      more.hidden = true;
    }

    preview.hidden = false;
    loadWeather(gp.circuit);
    if (center) centerOn(gp.circuit, true);
    $('#preview-close').focus({ preventScroll: true });
  }

  function closePreview() {
    if (preview.hidden) return;
    preview.hidden = true;
    state.selected = null;
    renderMarkers();
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }

  $('#preview-close').addEventListener('click', closePreview);
  $('#preview-more-list').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-gp]');
    if (b) openPreview(b.getAttribute('data-gp'));
  });
  $('#preview-cta').addEventListener('click', function () {
    toast('La ficha completa del GP llegará muy pronto');
  });

  /* ---------- Clima actual (Open-Meteo, sin clave) ---------- */
  var WMO = [
    [[0], 'Despejado'], [[1], 'Poco nuboso'], [[2], 'Parcialmente nublado'], [[3], 'Nublado'],
    [[45, 48], 'Niebla'], [[51, 53, 55, 56, 57], 'Llovizna'], [[61, 63, 65, 66, 67], 'Lluvia'],
    [[71, 73, 75, 77], 'Nieve'], [[80, 81, 82], 'Chubascos'], [[85, 86], 'Chubascos de nieve'],
    [[95, 96, 99], 'Tormenta']
  ];
  function weatherLabel(code) {
    for (var i = 0; i < WMO.length; i++) if (WMO[i][0].indexOf(code) !== -1) return WMO[i][1];
    return '';
  }

  function showWeather(data) {
    var tile = $('#tile-weather').parentNode;
    if (!data) {
      tile.classList.add('is-error');
      $('#tile-weather').textContent = 'No disponible';
      $('#tile-weather-sub').textContent = 'Inténtalo más tarde';
      return;
    }
    tile.classList.remove('is-error');
    $('#tile-weather').textContent = Math.round(data.temp) + '°C';
    $('#tile-weather-sub').textContent = weatherLabel(data.code);
  }

  function loadWeather(circuitId) {
    var cached = weatherCache[circuitId];
    if (cached && Date.now() - cached.time < 10 * 60 * 1000) { showWeather(cached.data); return; }

    $('#tile-weather').parentNode.classList.remove('is-error');
    $('#tile-weather').textContent = '…';
    $('#tile-weather-sub').textContent = 'Cargando';

    var c = CIRCUITS[circuitId];
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + c.lat + '&longitude=' + c.lon +
      '&current=temperature_2m,weather_code&timezone=auto';
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 6000);

    fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (json) {
        var data = { temp: json.current.temperature_2m, code: json.current.weather_code };
        weatherCache[circuitId] = { time: Date.now(), data: data };
        if (state.selected === circuitId) showWeather(data);
      })
      .catch(function () { if (state.selected === circuitId) showWeather(null); })
      .then(function () { clearTimeout(timer); });
  }

  /* ==========================================================================
     Calendario (V3)
     ========================================================================== */
  function renderCalendar() {
    $('#calendar-season').textContent = DATA.season;
    var next = nextGp(visibleGps());
    var list = visibleGps().filter(function (g) { return !(state.hidePast && status(g) === 'past'); });
    var out = $('#calendar-list');

    if (!list.length) {
      out.innerHTML = '<p class="cal-empty">No hay Grandes Premios con estos filtros.</p>';
      return;
    }

    var html = '', month = -1;
    list.forEach(function (gp) {
      var s = parseDate(gp.start);
      if (s.getMonth() !== month) {
        if (month !== -1) html += '</div>';
        month = s.getMonth();
        html += '<h3 class="cal-month">' + MONTHS_LONG[month] + '</h3><div class="cal-list">';
      }
      var c = CIRCUITS[gp.circuit];
      var st = status(gp);
      var badge = '';
      if (st === 'past') badge = '<span class="badge">Celebrado</span>';
      else if (st === 'live') badge = '<span class="badge badge--live">Este finde</span>';
      else if (next && gp.id === next.id) badge = '<span class="badge badge--next">Próximo</span>';

      html += '<button type="button" class="cal-item cal-item--' + gp.series + (st === 'past' ? ' is-past' : '') + '" data-gp="' + gp.id + '">' +
        '<span class="cal-date">' + formatRange(gp).replace(' ', '<small>').replace(/$/, '</small>') + '</span>' +
        '<span><span class="cal-name">' + escapeHtml(gp.name) + '</span>' +
        '<span class="cal-meta">' + escapeHtml(c.city) + ' · ' + SERIES_LABEL[gp.series] + '</span></span>' +
        badge + '</button>';
    });
    html += '</div>';
    out.innerHTML = html;
  }

  $('#calendar-list').addEventListener('click', function (e) {
    var b = e.target.closest('.cal-item');
    if (!b) return;
    setView('mapa');
    openPreview(b.getAttribute('data-gp'), true);
  });

  $('#hide-past').addEventListener('change', function () {
    state.hidePast = this.checked;
    renderCalendar();
  });

  /* ==========================================================================
     Vistas, filtro y navegación
     ========================================================================== */
  var explore = $('#explorar');

  function setView(view) {
    state.view = view;
    $('#view-mapa').hidden = view !== 'mapa';
    $('#view-calendario').hidden = view !== 'calendario';
    $$('[data-view]').forEach(function (b) {
      var on = b.getAttribute('data-view') === view;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on);
    });
    var top = explore.getBoundingClientRect().top;
    if (top < -40 || top > window.innerHeight / 2) explore.scrollIntoView({ block: 'start' });
  }

  $$('[data-view]').forEach(function (b) {
    b.addEventListener('click', function () { setView(b.getAttribute('data-view')); });
  });

  function setFilter(filter) {
    state.filter = filter;
    $$('[data-filter]').forEach(function (b) {
      var on = b.getAttribute('data-filter') === filter;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on);
    });
    // Si la vista previa abierta ya no encaja con el filtro, se cierra
    var open = preview.hidden ? null : gpById(preview.getAttribute('data-gp'));
    if (open && !isVisible(open)) {
      var alt = gpsAtCircuit(open.circuit, true);
      if (alt.length) openPreview((nextGp(alt) || alt[0]).id); else closePreview();
    }
    renderMarkers();
    renderNextGp();
    renderCalendar();
  }

  $$('[data-filter]').forEach(function (b) {
    b.addEventListener('click', function () { setFilter(b.getAttribute('data-filter')); });
  });

  // Menú hamburguesa
  var menu = $('#mobile-menu');
  var menuToggle = $('#menu-toggle');
  function toggleMenu(open) {
    menu.hidden = !open;
    menuToggle.setAttribute('aria-expanded', open);
    menuToggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    if (open) toggleSearch(false);
  }
  menuToggle.addEventListener('click', function () { toggleMenu(menu.hidden); });
  menu.addEventListener('click', function (e) {
    var item = e.target.closest('a, button');
    if (!item) return;
    var v = item.getAttribute('data-view-link');
    if (v) { setView(v); explore.scrollIntoView({ block: 'start' }); }
    toggleMenu(false);
  });

  /* ==========================================================================
     Buscador (con estado E1 · sin resultados)
     ========================================================================== */
  var searchBox = $('#search');
  var input = $('#search-input');
  var results = $('#search-results');
  var listbox = $('#search-listbox');
  var emptyMsg = $('#search-empty-msg');
  var emptyActions = $('#search-empty-actions');
  var searchToggle = $('#search-toggle');
  var activeIndex = -1;

  function norm(s) {
    return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  }

  // Índice: un registro por circuito con sus términos de búsqueda
  var INDEX = Object.keys(CIRCUITS).map(function (cid) {
    var c = CIRCUITS[cid];
    var gpNames = gpsAtCircuit(cid, false).map(function (g) { return g.name; })
      .filter(function (n, i, arr) { return arr.indexOf(n) === i; });
    return {
      id: cid,
      title: c.name,
      sub: c.city + ', ' + c.country + ' · ' + gpNames.join(' / '),
      terms: [c.name, c.city, c.country].concat(gpNames).map(norm)
    };
  });

  function levenshtein(a, b) {
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  function suggestion(q) {
    var best = null, bestD = Infinity;
    INDEX.forEach(function (item) {
      item.terms.forEach(function (t) {
        // compara con el término completo y con cada palabra
        [t].concat(t.split(/\s+/)).forEach(function (w) {
          var d = levenshtein(q, w);
          if (d < bestD) { bestD = d; best = item; }
        });
      });
    });
    return bestD <= Math.max(2, Math.floor(q.length / 3)) ? best : null;
  }

  function optionHtml(m, i) {
    return '<div role="option" id="search-opt-' + i + '" aria-selected="false" data-circuit="' + m.id + '">' +
      escapeHtml(m.title) + '<small>' + escapeHtml(m.sub) + '</small></div>';
  }

  function closeResults() {
    results.hidden = true;
    activeIndex = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function renderResults() {
    var q = norm(input.value);
    activeIndex = -1;
    input.removeAttribute('aria-activedescendant');
    if (!q) { closeResults(); return; }

    var matches = INDEX.filter(function (item) {
      return item.terms.some(function (t) { return t.indexOf(q) !== -1; });
    }).slice(0, 8);
    var empty = !matches.length;
    var s = empty ? suggestion(q) : null;
    var options = empty ? (s ? [s] : []) : matches;

    // Estado E1: búsqueda sin resultados
    emptyMsg.hidden = !empty;
    $('#search-suggest-label').hidden = !s;
    emptyActions.hidden = !empty;
    listbox.innerHTML = options.map(optionHtml).join('');
    listbox.hidden = !options.length;

    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function selectCircuit(cid) {
    var gp = bestGpAt(cid);
    if (gp && !isVisible(gp)) setFilter('ambas');
    gp = bestGpAt(cid);
    input.value = '';
    closeResults();
    toggleSearch(false);
    setView('mapa');
    if (gp) openPreview(gp.id, true);
  }

  input.addEventListener('input', renderResults);
  input.addEventListener('keydown', function (e) {
    var opts = $$('[role="option"]', listbox);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (results.hidden || !opts.length) return;
      e.preventDefault();
      activeIndex = (activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      opts.forEach(function (o, i) { o.setAttribute('aria-selected', i === activeIndex); });
      input.setAttribute('aria-activedescendant', opts[activeIndex].id);
      opts[activeIndex].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      var pick = opts[activeIndex] || opts[0];
      if (pick && !results.hidden) selectCircuit(pick.getAttribute('data-circuit'));
    } else if (e.key === 'Escape') {
      closeResults();
    }
  });
  results.addEventListener('click', function (e) {
    var opt = e.target.closest('[role="option"]');
    if (opt) { selectCircuit(opt.getAttribute('data-circuit')); return; }
    var b = e.target.closest('[data-action]');
    if (!b) return;
    input.value = '';
    closeResults();
    if (b.getAttribute('data-action') === 'calendar') { toggleSearch(false); setView('calendario'); }
    else input.focus();
  });

  function toggleSearch(open) {
    searchBox.classList.toggle('is-open', open);
    searchToggle.setAttribute('aria-expanded', open);
    if (open) { menu.hidden = true; menuToggle.setAttribute('aria-expanded', 'false'); input.focus(); }
  }
  searchToggle.addEventListener('click', function () { toggleSearch(!searchBox.classList.contains('is-open')); });

  // Cerrar desplegables al pulsar fuera o con Escape
  document.addEventListener('click', function (e) {
    if (!searchBox.contains(e.target) && e.target !== searchToggle && !searchToggle.contains(e.target)) {
      closeResults();
    }
    if (!menu.hidden && !menu.contains(e.target) && !menuToggle.contains(e.target)) toggleMenu(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!menu.hidden) toggleMenu(false);
    else if (searchBox.classList.contains('is-open')) toggleSearch(false);
    else closePreview();
  });

  /* ---------- Inicio ---------- */
  renderMarkers();
  renderNextGp();
  renderCalendar();

  // En móvil el mapa es más ancho que la pantalla: se centra en Europa
  requestAnimationFrame(function () {
    if (canvas.offsetWidth > viewport.clientWidth + 1) {
      var pos = position({ lon: 8, lat: 42 });
      viewport.scrollLeft = canvas.offsetLeft + pos.x * canvas.offsetWidth - viewport.clientWidth / 2;
      viewport.scrollTop = canvas.offsetTop + pos.y * canvas.offsetHeight - viewport.clientHeight / 2;
    }
  });
})();
