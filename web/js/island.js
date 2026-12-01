/**
 * KMUSIC Island — pill estilo Spotify / Dynamic Island.
 *
 * O WebView Median nao expoe navigator.mediaSession, entao a ilha vive dentro
 * da PWA e espelha o estado real do dock. Estado padrao: capsula minima com
 * capa + equalizer. Ao tocar, expansiona para capa + titulo + controles;
 * um toque no botao de seta abre o player expandido.
 */
(function () {
  const island = document.getElementById('kmusicIsland');
  if (!island) return;

  const el = {
    art: document.getElementById('islandArt'),
    artBig: document.getElementById('islandArtBig'),
    miniTitle: document.getElementById('islandMiniTitle'),
    title: document.getElementById('islandTitle'),
    artist: document.getElementById('islandArtist'),
    progress: document.getElementById('islandProgress'),
    play: document.getElementById('islandPlayBtn'),
    next: document.getElementById('islandNextBtn'),
    pill: document.getElementById('islandPill'),
    open: document.getElementById('islandOpenBtn'),
  };

  const dock = {
    cover: document.getElementById('dockCover'),
    title: document.getElementById('dockTitle'),
    artist: document.getElementById('dockArtist'),
    play: document.getElementById('dockPlayBtn'),
    next: document.getElementById('dockNextBtn'),
    full: document.getElementById('dockFullscreenBtn'),
    progress: document.getElementById('dockProgressBar'),
  };

  const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l12 8-12 8z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
  const PLACEHOLDER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' rx='10' fill='%231c1c21'/%3E%3C/svg%3E";

  let active = false;
  let expanded = false;

  function isPlaying() {
    const label = (dock.play?.getAttribute('aria-label') || '').toLowerCase();
    const html = dock.play?.innerHTML || '';
    return /pausar/.test(label) || /M6 4h4v16H6z/i.test(html);
  }

  function sync() {
    const t = (dock.title?.textContent || '').trim();
    active = Boolean(t) && t !== 'Selecione uma música';
    if (!active) {
      island.hidden = true;
      island.classList.remove('is-expanded', 'is-playing');
      document.body.classList.remove('island-active');
      expanded = false;
      return;
    }
    island.hidden = false;
    document.body.classList.add('island-active');
    island.classList.toggle('is-playing', isPlaying());

    if (el.miniTitle.textContent !== t) el.miniTitle.textContent = t;
    if (el.title.textContent !== t) el.title.textContent = t;
    const a = (dock.artist?.textContent || '').trim();
    if (el.artist.textContent !== a) el.artist.textContent = a || 'KMUSIC';

    const src = dock.cover?.getAttribute('src');
    if (src && src !== PLACEHOLDER) {
      if (el.art.getAttribute('src') !== src) el.art.setAttribute('src', src);
      if (el.artBig.getAttribute('src') !== src) el.artBig.setAttribute('src', src);
    }
    const playing = isPlaying();
    el.play.innerHTML = playing ? PAUSE : PLAY;
    el.play.setAttribute('aria-label', playing ? 'Pausar' : 'Reproduzir');
    const pct = Number(dock.progress?.value || 0);
    el.progress.style.transform = `scaleX(${Math.max(0, Math.min(100, pct)) / 100})`;
  }

  // Toque na capsula alterna compacto <-> expandido (motion suave via CSS).
  el.pill.addEventListener('click', () => {
    expanded = true;
    island.classList.add('is-expanded');
  });
  // Toque fora da ilha volta ao estado compacto.
  document.addEventListener('pointerdown', (e) => {
    if (expanded && !island.contains(e.target)) {
      expanded = false;
      island.classList.remove('is-expanded');
    }
  });
  el.play.addEventListener('click', () => dock.play?.click());
  el.next.addEventListener('click', () => dock.next?.click());
  el.open.addEventListener('click', () => dock.full?.click());

  const target = dock.title?.parentElement || document.body;
  const observer = new MutationObserver(sync);
  observer.observe(target, { subtree: true, childList: true, characterData: true, attributes: true });
  if (dock.play) observer.observe(dock.play, { attributes: true, childList: true, subtree: true });
  if (dock.progress) observer.observe(dock.progress, { attributes: true });

  setInterval(() => { if (active) sync(); }, 500);
  sync();
})();
