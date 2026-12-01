/* ============================================================================
   KMUSIC — DOCK UNIFY  (bottom bar: player + navigation in one surface)
   ----------------------------------------------------------------------------
   The original markup has .dock-player-glass as a sibling that floats on top
   of .mobile-tabbar, which hides the 4 navigation buttons. This script moves
   the existing dock element INTO the tabbar at boot, preserving every ID,
   handler and listener (element is relocated, never recreated).
   Runs after all app scripts, on DOMContentLoaded / load.
   ========================================================================== */
(function () {
  'use strict';

  var dock = document.querySelector('.dock-player-glass');
  var originalParent = dock ? dock.parentNode : null;

  function unify() {
    var bar = document.querySelector('.mobile-tabbar');
    if (!bar || !dock) return;

    // On desktop/web the mobile tabbar is display:none. Moving the dock into
    // it hid the player completely (and left the layout padding empty). Keep
    // the floating footer there, and restore it if a resize unified it.
    if (window.getComputedStyle(bar).display === 'none') {
      if (dock.parentNode === bar && originalParent) {
        originalParent.appendChild(dock);
        document.documentElement.removeAttribute('data-km-dock');
      }
      return;
    }
    if (dock.parentNode === bar) return; // already unified

    // Build a row wrapper for the 4 nav tabs (no IDs/handlers changed).
    var row = bar.querySelector('.km-tab-row');
    if (!row) {
      row = document.createElement('div');
      row.className = 'km-tab-row';
      var tabs = [].slice.call(bar.querySelectorAll('.mobile-tab'));
      tabs.forEach(function (t) { row.appendChild(t); });
      bar.appendChild(row);
    }

    // Dock goes first (player on top), then the tab row.
    bar.insertBefore(dock, row);
    document.documentElement.setAttribute('data-km-dock', 'unified');

    // Tapping the track title expands the full player. The cover already has
    // a handler in app.js, so we forward a synthetic click to it (no new logic).
    var title = dock.querySelector('.dock-title') || dock.querySelector('#dockTitle');
    var cover = dock.querySelector('.dock-cover') || dock.querySelector('#dockCover');
    if (title && cover && !title.dataset.kmExpand) {
      title.dataset.kmExpand = '1';
      title.style.cursor = 'pointer';
      title.addEventListener('click', function () { cover.click(); });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', unify);
  } else {
    unify();
  }
  // Safety net: some wrappers inject markup after DOMContentLoaded.
  window.addEventListener('load', unify);
  window.matchMedia('(max-width: 768px)').addEventListener('change', unify);

  /* Append a compact "Continue ouvindo" row under the charts grid, using
     tracks already cached by app.js — no new network calls, no handlers changed. */
  function addContinueRow() {
    var grid = document.getElementById('homeTracksGrid');
    if (!grid || grid.dataset.kmContinue) return;
    var tracks = window.CHARTS_CACHE || [];
    if (!tracks.length) return;
    grid.dataset.kmContinue = '1';

    var section = document.createElement('section');
    section.className = 'section-block km-continue-section';
    var heading = document.createElement('h2');
    heading.className = 'section-heading';
    heading.textContent = 'Continue ouvindo';
    var row = document.createElement('div');
    row.className = 'km-continue-row';

    tracks.slice(6, 14).forEach(function (t) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'km-continue-item';
      btn.setAttribute('role', 'button');
      btn.addEventListener('click', function () {
        if (typeof window.playTrackFromList === 'function') {
          window.playTrackFromList('charts', tracks.indexOf(t));
        }
      });
      var img = document.createElement('img');
      img.src = t.artwork || '';
      img.alt = '';
      img.loading = 'lazy';
      var meta = document.createElement('span');
      var strong = document.createElement('strong');
      strong.textContent = t.title || '';
      var small = document.createElement('small');
      small.textContent = t.artist || '';
      meta.appendChild(strong); meta.appendChild(small);
      btn.appendChild(img); btn.appendChild(meta);
      row.appendChild(btn);
    });

    section.appendChild(heading);
    section.appendChild(row);
    grid.parentNode.insertBefore(section, grid.nextSibling);
  }

  window.addEventListener('load', function () { setTimeout(addContinueRow, 1200); });
})();
