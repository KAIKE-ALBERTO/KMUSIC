/**
 * KMUSIC 2.0 - Main Application Controller & UI Orchestrator
 * Synchronized Audio/Video Stage (YouTube Music style), Diagonal Mute State,
 * Accurate Artist Durations, and History-Driven Personalized Recommendations.
 */

(function () {
  'use strict';

  const api = window.kmusicApi;
  const player = window.kmusicPlayer;
  const library = window.kmusicLibrary;

  const desktop = window.kmusicDesktop;
  const discordDialog = document.getElementById('discordPresenceDialog');
  if (desktop?.onDiscordSettings && discordDialog) {
    const clientId = document.getElementById('discordClientId');
    const enabled = document.getElementById('discordPresenceEnabled');
    const status = document.getElementById('discordPresenceStatus');
    let statusTimer;
    const statusText = {
      disabled: 'Compartilhamento desligado.',
      connecting: 'Conectando ao Discord…',
      waiting: 'Aguardando o Discord. Abra o aplicativo para Windows.',
      ready: 'Conectado. A atividade aparece enquanto uma faixa toca.',
      error: 'O Discord recusou a atividade. Confira o Application ID e a privacidade de atividade.'
    };
    function showStatus(result) {
      if (result) status.textContent = result.error || statusText[result.status];
    }
    desktop.onDiscordSettings(async () => {
      const result = await desktop.getDiscordPresence();
      if (!result || discordDialog.open) return;
      clientId.value = result.clientId;
      enabled.checked = result.enabled;
      showStatus(result);
      discordDialog.showModal();
      statusTimer = setInterval(async () => {
        const current = await desktop.getDiscordPresence().catch(() => null);
        if (discordDialog.open) showStatus(current);
      }, 2500);
    });
    document.getElementById('discordPresenceForm').addEventListener('submit', async event => {
      event.preventDefault();
      const result = await desktop.saveDiscordPresence({ clientId: clientId.value, enabled: enabled.checked })
        .catch(() => ({ error: 'Não foi possível salvar as preferências.' }));
      showStatus(result);
    });
    document.getElementById('discordPresenceClose').addEventListener('click', () => discordDialog.close());
    discordDialog.addEventListener('close', () => clearInterval(statusTimer));
  }

  // Native media controls (Electron main -> preload -> page): media keys via
  // globalShortcut, tray actions, OS media sessions and custom global shortcuts
  // all funnel through here into the player transport.
  window.kmusicDesktop?.onMediaControl?.((action) => {
    if (window.kmusicPlayer?.handleMediaControlAction) {
      window.kmusicPlayer.handleMediaControlAction(action);
    }
  });

  // Deep links from the Electron desktop app arrive via the preload bridge as
  // `kmusic://play/<videoId>` -> main -> IPC -> this page. Play the track.
  window.kmusicDesktop?.onDeepLink?.((data) => {
    const videoId = data?.videoId;
    if (!videoId) return;
    window.kmusicPlayer?.playTrack?.({
      videoId,
      title: data.title || 'Música',
      artist: data.artist || 'KMUSIC',
      artwork: data.artwork || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      duration: Number(data.duration) || 0
    });
  });

  // Auto-update available (Electron main -> preload -> this page).
  window.kmusicDesktop?.onUpdateAvailable?.((data) => {
    if (!data?.version) return;
    const toast = document.createElement('div');
    toast.style.cssText = 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:99999;background:#1c1f27;color:#e8eaf0;padding:12px 16px;border-radius:12px;font-size:13px;box-shadow:0 10px 40px rgba(0,0,0,.55);display:flex;gap:12px;align-items:center;font-family:inherit;';
    toast.innerHTML =
      `<b style="display:block">KMusic ${data.version} está disponível</b>` +
      `Uma nova versão foi encontrada.`;
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.textContent = 'Abrir release';
    openBtn.style.cssText = 'background:#7c5cff;color:#fff;border:none;padding:6px 12px;border-radius:8px;cursor:pointer;font-size:12px;font-family:inherit;';
    openBtn.addEventListener('click', () => {
      window.kmusicDesktop?.openExternal?.(data.downloadUrl);
      toast.remove();
    });
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'OK';
    closeBtn.style.cssText = 'background:transparent;color:#9aa0aa;border:1px solid #3a3f4a;padding:6px 12px;border-radius:8px;cursor:pointer;font-size:12px;font-family:inherit;';
    closeBtn.addEventListener('click', () => toast.remove());
    toast.appendChild(openBtn);
    toast.appendChild(closeBtn);
    document.body.appendChild(toast);
  });

  /**
   * The Android WebView wrapper draws edge-to-edge but reports no CSS safe-area
   * inset, so the topbar slid under the status bar. Measure the real inset and
   * fall back to a minimum clearance in that case.
   */
  function applySafeAreaInsets() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;' +
      'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);' +
      'visibility:hidden;pointer-events:none;';
    document.body.appendChild(probe);
    const style = getComputedStyle(probe);
    const top = parseFloat(style.paddingTop) || 0;
    const bottom = parseFloat(style.paddingBottom) || 0;
    probe.remove();

    const webview = /\bwv\b/i.test(navigator.userAgent);
    const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches
      || window.matchMedia?.('(display-mode: fullscreen)')?.matches
      || window.navigator.standalone === true;
    const root = document.documentElement;

    if (top > 0) root.style.setProperty('--kmusic-safe-top', `${top}px`);
    else if (webview || standalone) root.style.setProperty('--kmusic-safe-top', '28px');

    if (bottom > 0) root.style.setProperty('--kmusic-safe-bottom', `${bottom}px`);
  }

  applySafeAreaInsets();
  window.addEventListener('resize', applySafeAreaInsets);
  window.addEventListener('orientationchange', applySafeAreaInsets);

  // DOM Elements
  const searchInput = document.getElementById('globalSearchInput');
  const searchClearBtn = document.getElementById('searchClearBtn');
  const mainContent = document.getElementById('mainScrollArea');
  const ambientAura = document.getElementById('ambientAura');

  // Views
  const viewHome = document.getElementById('viewHome');
  const viewSearch = document.getElementById('viewSearch');
  const viewArtist = document.getElementById('viewArtist');
  const viewLibrary = document.getElementById('viewLibrary');
  const viewPlaylistDetail = document.getElementById('viewPlaylistDetail');

  // Home Filter & Recommendations Elements
  const homeQuickGrid = document.getElementById('homeQuickGrid');
  const forYouSection = document.getElementById('forYouSection');
  const forYouHeading = document.getElementById('forYouHeading');
  const forYouSubtext = document.getElementById('forYouSubtext');
  const forYouTracksGrid = document.getElementById('forYouTracksGrid');
  const homeSeedChips = document.getElementById('homeSeedChips');
  const refreshRecsBtn = document.getElementById('refreshRecsBtn');
  const homeChartsSection = document.getElementById('homeChartsSection');
  const homeArtistsSection = document.getElementById('homeArtistsSection');

  // Dock Player Elements
  const dockCover = document.getElementById('dockCover');
  const dockTitle = document.getElementById('dockTitle');
  const dockArtist = document.getElementById('dockArtist');
  const dockLikeBtn = document.getElementById('dockLikeBtn');
  const dockPlayBtn = document.getElementById('dockPlayBtn');
  const dockPrevBtn = document.getElementById('dockPrevBtn');
  const dockNextBtn = document.getElementById('dockNextBtn');
  const dockShuffleBtn = document.getElementById('dockShuffleBtn');
  const dockRepeatBtn = document.getElementById('dockRepeatBtn');
  const dockProgress = document.getElementById('dockProgressBar');
  const dockCurrentTime = document.getElementById('dockCurrentTime');
  const dockTotalTime = document.getElementById('dockTotalTime');
  const dockVolume = document.getElementById('dockVolumeSlider');
  const dockMuteBtn = document.getElementById('dockMuteBtn');
  const dockVideoBtn = document.getElementById('dockVideoBtn');
  const dockQueueBtn = document.getElementById('dockQueueBtn');
  const dockFullscreenBtn = document.getElementById('dockFullscreenBtn');

  // Modals & Drawers
  const queueDrawer = document.getElementById('queueDrawer');
  const queueOverlay = document.getElementById('queueOverlay');
  const queueList = document.getElementById('queueList');
  const queueClearBtn = document.getElementById('queueClearBtn');

  // Immersive Player & Synchronized Video Stage Elements
  const immersiveOverlay = document.getElementById('immersiveOverlay');
  const immLayoutSplit = document.getElementById('immLayoutSplit');
  const immCloseBtn = document.getElementById('immCloseBtn');
  const immModeAudioBtn = document.getElementById('immModeAudioBtn');
  const immModeVideoBtn = document.getElementById('immModeVideoBtn');
  const immCinemaBtn = document.getElementById('immCinemaBtn');
  const immCoverFrame = document.getElementById('immCoverFrame');
  const immCover = document.getElementById('immCover');
  const immVideoStage = document.getElementById('immVideoStage');
  const immSyncVideo = document.getElementById('immSyncVideo');
  const immFallbackEmbed = document.getElementById('immFallbackEmbed');
  const immTitle = document.getElementById('immTitle');
  const immArtist = document.getElementById('immArtist');
  const immLyrics = document.getElementById('immLyrics');
  const immPlayBtn = document.getElementById('immPlayBtn');
  const immPrevBtn = document.getElementById('immPrevBtn');
  const immNextBtn = document.getElementById('immNextBtn');
  const immMuteBtn = document.getElementById('immMuteBtn');
  const immProgress = document.getElementById('immProgressBar');
  const immCurrentTime = document.getElementById('immCurrentTime');
  const immTotalTime = document.getElementById('immTotalTime');
  const immVideoBtn = document.getElementById('immVideoBtn');
  const immVideoBtnLabel = document.getElementById('immVideoBtnLabel');

  const playlistModal = document.getElementById('playlistModal');
  const qrModal = document.getElementById('qrModal');
  const importModal = document.getElementById('importModal');

  let currentView = 'home';
  let activeHomeFilter = 'all'; // 'all' | 'for-you' | 'unheard' | 'artist:<Name>'
  let searchTimer = null;
  let currentArtistData = null;
  let activePlaylistId = null;

  // Synchronized Video State
  // Android WebView only decodes one media element reliably at a time, so phones
  // start in audio-only mode. Users can still switch to the clip manually.
  const MEDIA_MODE_KEY = 'kmusic_media_mode';
  const MEDIA_MODE_CHOICE_KEY = 'kmusic_media_mode_chosen';

  function detectMediaMode() {
    let stored = null;
    let chosen = false;
    try {
      stored = localStorage.getItem(MEDIA_MODE_KEY);
      chosen = localStorage.getItem(MEDIA_MODE_CHOICE_KEY) === '1';
    } catch { /* storage may be disabled */ }
    if (chosen) return stored === 'audio' ? 'audio' : 'video';

    const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;
    const mobileAgent = /Android|iPhone|iPad|iPod|Mobile|median/i.test(navigator.userAgent || '');
    return coarsePointer || mobileAgent ? 'audio' : 'video';
  }

  let immMediaMode = detectMediaMode(); // 'video' | 'audio'
  let cinemaMode = false;
  let clipLookupToken = 0;
  let clipLookupController;
  let clipLoadTimer;
  const embedOrigin = 'https://www.youtube-nocookie.com';
  let activeClip = null; // { forVideoId, clipVideoId, streamUrl, duration, usingEmbed }

  // Warm stream cache on hover/touch
  const warmedTracks = new Set();
  function warmTrack(event) {
    const card = event.target?.closest?.('.music-card[data-video-id]');
    const videoId = card?.dataset.videoId;
    if (!videoId || warmedTracks.has(videoId) || warmedTracks.size > 120) return;
    warmedTracks.add(videoId);
    window.kmusicApi?.prefetchTrack?.(videoId);
  }
  document.addEventListener('pointerover', warmTrack, { passive: true });
  document.addEventListener('touchstart', warmTrack, { passive: true });

  // Global Escape handler for accessible modals/drawers
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.getElementById('clipLinkDialog')?.open) return;
    if (importModal?.classList.contains('open')) { window.closeImportPlaylistModal(); return; }
    if (playlistModal?.classList.contains('open')) { window.closePlaylistModal(); return; }
    if (qrModal?.classList.contains('open')) { window.closeQrModal(); return; }
    if (queueDrawer?.classList.contains('open')) {
      setQueueOpen(false);
      return;
    }
    if (immersiveOverlay?.classList.contains('open')) {
      closeImmersivePlayer();
    }
  });

  // Helper: Resolve track object from any active cache or library
  function resolveTrackById(videoId) {
    if (!videoId) return null;
    if (player.currentTrack && player.currentTrack.videoId === videoId) return player.currentTrack;
    const pools = [
      window.FOR_YOU_CACHE,
      window.CHARTS_CACHE,
      window.SEARCH_CACHE_TRACKS,
      currentArtistData?.songs,
      library.getLikedTracks(),
      library.getHistory(),
      ...(library.getPlaylists() || []).map(p => p.tracks || []),
    ];
    for (const pool of pools) {
      if (!Array.isArray(pool)) continue;
      const hit = pool.find(t => t && t.videoId === videoId);
      if (hit) return hit;
    }
    return null;
  }

  // ──────────────────────────────────────────────────────────
  // 1. Navigation & Routing
  // ──────────────────────────────────────────────────────────

  function switchView(target) {
    [viewHome, viewSearch, viewArtist, viewLibrary, viewPlaylistDetail].forEach(v => {
      if (v) v.style.display = 'none';
    });

    document.querySelectorAll('.nav-link, .mobile-tab').forEach(btn => {
      const selected = btn.dataset.view === target;
      btn.classList.toggle('active', selected);
      if (selected) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    const previousView = currentView;
    currentView = target;
    updateSidebarPlaylistSelection();
    if (target === 'home' && previousView === 'search' && searchInput) {
      clearTimeout(searchTimer);
      searchInput.value = '';
      if (searchClearBtn) searchClearBtn.style.display = 'none';
    }
    if (target === 'home' && viewHome) {
      viewHome.style.display = 'block';
    } else if (target === 'search' && viewSearch) {
      viewSearch.style.display = 'block';
      if (!searchInput?.value.trim()) renderSearchLanding();
      searchInput?.focus();
    } else if (target === 'artist' && viewArtist) {
      viewArtist.style.display = 'block';
    } else if (target === 'library' && viewLibrary) {
      viewLibrary.style.display = 'block';
      renderLibraryView();
    } else if (target === 'playlist' && viewPlaylistDetail) {
      viewPlaylistDetail.style.display = 'block';
    }

    if (mainContent) mainContent.scrollTop = 0;
  }

  window.navigateView = switchView;

  // ──────────────────────────────────────────────────────────
  // 2. Personalized Recommendations & Home Filter Engine
  // ──────────────────────────────────────────────────────────

  function getListeningProfile() {
    const liked = library.getLikedTracks() || [];
    const history = library.getHistory() || [];
    const followed = library.getFollowedArtists() || [];

    // Interleave recent history and liked tracks for balanced seeds
    const seeds = [];
    const seen = new Set();
    const maxLen = Math.max(history.length, liked.length);
    for (let i = 0; i < maxLen && seeds.length < 8; i++) {
      if (history[i] && history[i].videoId && !seen.has(history[i].videoId)) {
        seen.add(history[i].videoId);
        seeds.push(history[i]);
      }
      if (liked[i] && liked[i].videoId && !seen.has(liked[i].videoId)) {
        seen.add(liked[i].videoId);
        seeds.push(liked[i]);
      }
    }

    const excludeSet = new Set([
      ...history.map(t => t.videoId).filter(Boolean),
      ...liked.map(t => t.videoId).filter(Boolean),
    ]);

    return {
      seeds,
      followedArtists: followed,
      excludeVideoIds: [...excludeSet],
      hasSignals: seeds.length > 0 || followed.length > 0,
    };
  }

  function renderSeedArtistChips(seedArtists = []) {
    if (!homeSeedChips) return;
    const clean = seedArtists.filter(Boolean).slice(0, 4);
    homeSeedChips.innerHTML = clean.map(artist => {
      const filterId = `artist:${artist}`;
      const isSelected = activeHomeFilter === filterId;
      return `<button type="button" class="home-filter-chip seed-artist-chip ${isSelected ? 'active' : ''}" data-home-filter="${escapeHtml(filterId)}" aria-pressed="${isSelected}">Estilo ${escapeHtml(artist)}</button>`;
    }).join('');

    homeSeedChips.querySelectorAll('.seed-artist-chip').forEach(btn => {
      btn.addEventListener('click', () => applyHomeFilter(btn.dataset.homeFilter || 'all'));
    });
  }

  function updateHomeFilterVisibility() {
    const isAll = activeHomeFilter === 'all';
    if (homeQuickGrid) homeQuickGrid.style.display = isAll ? '' : 'none';
    if (homeChartsSection) homeChartsSection.style.display = isAll ? '' : 'none';
    if (homeArtistsSection) homeArtistsSection.style.display = isAll ? '' : 'none';
    if (forYouSection) forYouSection.style.display = '';

    document.querySelectorAll('.home-filter-bar [data-home-filter]').forEach(btn => {
      const active = btn.dataset.homeFilter === activeHomeFilter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  let recsRequestId = 0;
  async function loadPersonalizedRecommendations({ forceRefresh = false } = {}) {
    if (!forYouTracksGrid || !forYouSection) return;
    const profile = getListeningProfile();

    // Update section titles according to selected filter
    if (activeHomeFilter.startsWith('artist:')) {
      const artistName = activeHomeFilter.slice(7);
      if (forYouHeading) forYouHeading.textContent = `Sugestões no universo de ${artistName}`;
      if (forYouSubtext) forYouSubtext.textContent = `Faixas próximas ao que você escutou de ${artistName}`;
    } else if (activeHomeFilter === 'unheard') {
      if (forYouHeading) forYouHeading.textContent = 'Descobertas inéditas para você';
      if (forYouSubtext) forYouSubtext.textContent = 'Músicas fora do seu histórico alinhadas ao que você já escutou';
    } else {
      if (forYouHeading) forYouHeading.textContent = 'Para o seu gosto';
      if (forYouSubtext) forYouSubtext.textContent = 'Possíveis músicas que você vai curtir com base no seu histórico';
    }

    if (!profile.hasSignals) {
      renderSeedArtistChips([]);
      if (activeHomeFilter === 'all') {
        forYouSection.style.display = 'none';
      } else {
        forYouSection.style.display = '';
        forYouTracksGrid.innerHTML = `
          <div class="recs-empty-state">
            <p class="recs-empty-title">Seu filtro personalizado ganha vida conforme você escuta.</p>
            <p class="recs-empty-desc">Toque qualquer música por pelo menos 5 segundos ou marque faixas com coração para gerarmos recomendações baseadas no seu gosto real.</p>
            <button type="button" class="btn-primary-glass" onclick="window.resetHomeFilterToAll()">Ver músicas em alta</button>
          </div>
        `;
      }
      return;
    }

    forYouSection.style.display = '';
    const reqId = ++recsRequestId;
    const focusArtist = activeHomeFilter.startsWith('artist:') ? activeHomeFilter.slice(7) : '';
    const unheardOnly = activeHomeFilter === 'unheard' || activeHomeFilter === 'all' || activeHomeFilter === 'for-you';

    if (forceRefresh || !window.FOR_YOU_CACHE?.length) {
      forYouTracksGrid.innerHTML = Array(activeHomeFilter === 'all' ? 6 : 12).fill(0).map(() => `
        <div class="music-card skeleton-card">
          <div class="music-card-cover-wrap skeleton-box"></div>
          <div class="skeleton-line" style="width: 80%; height: 14px; margin-bottom: 6px;"></div>
          <div class="skeleton-line" style="width: 55%; height: 12px;"></div>
        </div>
      `).join('');
    }

    try {
      const data = await api.getRecommendations({
        seeds: profile.seeds,
        followedArtists: profile.followedArtists,
        excludeVideoIds: activeHomeFilter === 'for-you' ? [] : profile.excludeVideoIds,
        focusArtist,
        unheardOnly: activeHomeFilter === 'for-you' ? false : unheardOnly,
        forceRefresh,
      });
      if (reqId !== recsRequestId) return;

      if (Array.isArray(data.seedArtists) && data.seedArtists.length) {
        renderSeedArtistChips(data.seedArtists);
      }

      const recTracks = data.tracks || [];
      window.FOR_YOU_CACHE = recTracks;
      const visibleTracks = activeHomeFilter === 'all' ? recTracks.slice(0, 8) : recTracks;

      if (!visibleTracks.length) {
        forYouTracksGrid.innerHTML = `
          <div class="recs-empty-state">
            <p class="recs-empty-title">Nenhuma sugestão inédita encontrada para este recorte.</p>
            <p class="recs-empty-desc">Experimente atualizar ou alternar para o mix completo do seu perfil.</p>
            <button type="button" class="btn-primary-glass" onclick="window.selectForYouMix()">Ver mix completo</button>
          </div>
        `;
        return;
      }

      renderTrackCards('forYouTracksGrid', visibleTracks, { showReason: true });
    } catch (err) {
      console.error('[Recommendations Error]', err);
      if (reqId === recsRequestId) {
        forYouTracksGrid.innerHTML = `
          <div class="search-feedback" role="alert">
            Não foi possível calcular as recomendações agora. Tente clicar em Atualizar.
          </div>
        `;
      }
    }
  }

  function applyHomeFilter(filterId) {
    activeHomeFilter = filterId || 'all';
    updateHomeFilterVisibility();
    loadPersonalizedRecommendations({ forceRefresh: false });
  }

  window.resetHomeFilterToAll = () => applyHomeFilter('all');
  window.selectForYouMix = () => applyHomeFilter('for-you');

  document.querySelectorAll('.home-filter-bar > [data-home-filter]').forEach(btn => {
    btn.addEventListener('click', () => applyHomeFilter(btn.dataset.homeFilter || 'all'));
  });

  if (refreshRecsBtn) {
    refreshRecsBtn.addEventListener('click', () => {
      loadPersonalizedRecommendations({ forceRefresh: true });
    });
  }

  // React automatically when user account loads or listening history/likes update
  let recsRefreshDebounce = null;
  library.subscribe((event, payload) => {
    if (event === 'loaded') {
      loadPersonalizedRecommendations({ forceRefresh: true });
      return;
    }
    if (event === 'change' && (payload?.key === library.STORAGE_KEYS.HISTORY || payload?.key === library.STORAGE_KEYS.LIKED || payload?.key === library.STORAGE_KEYS.FOLLOWED)) {
      clearTimeout(recsRefreshDebounce);
      recsRefreshDebounce = setTimeout(() => {
        loadPersonalizedRecommendations({ forceRefresh: true });
      }, 900);
    }
  });

  // ──────────────────────────────────────────────────────────
  // 3. Initial Data Loading (Dashboard)
  // ──────────────────────────────────────────────────────────

  function renderSkeletonCards() {
    if (homeQuickGrid && !homeQuickGrid.children.length) {
      homeQuickGrid.innerHTML = Array(6).fill(0).map(() => `
        <div class="quick-card skeleton-card">
          <div class="skeleton-thumb"></div>
          <div class="quick-card-info">
            <div class="skeleton-line" style="width: 70%; height: 14px;"></div>
            <div class="skeleton-line" style="width: 40%; height: 11px; margin-top: 6px;"></div>
          </div>
        </div>
      `).join('');
    }

    const tracksGrid = document.getElementById('homeTracksGrid');
    if (tracksGrid && !tracksGrid.children.length) {
      tracksGrid.innerHTML = Array(12).fill(0).map(() => `
        <div class="music-card skeleton-card">
          <div class="music-card-cover-wrap skeleton-box"></div>
          <div class="skeleton-line" style="width: 80%; height: 14px; margin-bottom: 6px;"></div>
          <div class="skeleton-line" style="width: 50%; height: 12px;"></div>
        </div>
      `).join('');
    }
  }

  async function loadDashboard() {
    renderSkeletonCards();
    loadPersonalizedRecommendations({ forceRefresh: false });

    try {
      const data = await api.getCharts();
      const tracks = data.tracks || [];
      const artists = data.artists || [];

      if (homeQuickGrid) {
        homeQuickGrid.innerHTML = tracks.slice(0, 6).map((track, i) => `
          <div class="quick-card" role="button" tabindex="0" onclick="playTrackFromList('charts', ${i})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();playTrackFromList('charts', ${i});}">
            <img src="${escapeHtml(track.artwork)}" alt="${escapeHtml(track.title)}" width="68" height="68" class="quick-card-img" referrerpolicy="no-referrer" onerror="this.src='https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg'">
            <div class="quick-card-info">
              <span class="quick-card-title">${escapeHtml(track.title)}</span>
              <span class="quick-card-artist">${escapeHtml(track.artist)}</span>
            </div>
            <span class="quick-play-btn" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"/></svg>
            </span>
          </div>
        `).join('');
      }

      if (currentView === 'search' && !searchInput?.value.trim()) renderSearchLanding();
      window.CHARTS_CACHE = tracks;
      renderTrackCards('homeTracksGrid', tracks);
      renderArtistCards('homeArtistsGrid', artists);
    } catch (err) {
      console.error('[Dashboard Error]', err);
    }
  }

  // ──────────────────────────────────────────────────────────
  // 4. Track & Artist Card Renderers
  // ──────────────────────────────────────────────────────────

  function renderTrackCards(containerId, tracks, options = {}) {
    const el = document.getElementById(containerId);
    if (!el) return;

    if (!tracks || !tracks.length) {
      el.innerHTML = '<div class="empty-state"><p>Nenhuma música encontrada.</p></div>';
      return;
    }

    el.innerHTML = tracks.map((track) => {
      const isLiked = library.isTrackLiked(track.videoId);
      const durText = formatTrackDuration(track, '');
      const reasonHtml = options.showReason && track.recommendReason
        ? `<span class="music-card-reason" title="${escapeHtml(track.recommendReason)}">${escapeHtml(track.recommendReason)}</span>`
        : '';

      return `
        <div class="music-card" role="button" tabindex="0" data-video-id="${escapeHtml(track.videoId)}" onclick="handleCardPlay(event, ${JSON.stringify(track).replace(/"/g, '&quot;')})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();handleCardPlay(event, ${JSON.stringify(track).replace(/"/g, '&quot;')});}">
          <div class="music-card-cover-wrap">
            <img src="${escapeHtml(track.artwork)}" alt="${escapeHtml(track.title)}" width="200" height="200" loading="lazy" class="music-card-cover" referrerpolicy="no-referrer" onerror="this.src='https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg'">
            ${durText ? `<span class="card-duration-pill">${escapeHtml(durText)}</span>` : ''}
            <span class="card-floating-play" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="#19131a"><polygon points="7 4 19 12 7 20 7 4"/></svg>
            </span>
          </div>
          <div class="music-card-meta">
            <h4 class="music-card-title" title="${escapeHtml(track.title)}">${escapeHtml(track.title)}</h4>
            <p class="music-card-artist">
              <span class="artist-clickable" onclick="event.stopPropagation(); openArtistChannel('${escapeJsSingle(track.artistId || track.artist)}')">${escapeHtml(track.artist)}</span>
            </p>
            ${reasonHtml}
          </div>
          <div class="music-card-actions" onclick="event.stopPropagation()">
            <button type="button" class="icon-btn heart-btn ${isLiked ? 'active' : ''}" onclick="toggleLike(event, '${escapeJsSingle(track.videoId)}')" title="${isLiked ? 'Remover das curtidas' : 'Curtir faixa'}" aria-label="${isLiked ? 'Remover das curtidas' : 'Curtir faixa'}">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="${isLiked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
            </button>
            <button type="button" class="icon-btn" onclick="openAddToPlaylistModal(event, '${escapeJsSingle(track.videoId)}')" title="Adicionar à playlist" aria-label="Adicionar à playlist">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderArtistCards(containerId, artists) {
    const el = document.getElementById(containerId);
    if (!el) return;

    if (!artists || !artists.length) {
      el.innerHTML = '<div class="empty-state"><p>Nenhum artista encontrado.</p></div>';
      return;
    }

    el.innerHTML = artists.map(artist => `
      <div class="artist-card" role="button" tabindex="0" onclick="openArtistChannel('${escapeJsSingle(artist.id || artist.name)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openArtistChannel('${escapeJsSingle(artist.id || artist.name)}');}">
        <div class="artist-avatar-wrap">
          <img src="${artist.avatar}" alt="${escapeHtml(artist.name)}" width="100" height="100" loading="lazy" class="artist-avatar" referrerpolicy="no-referrer" onerror="this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=400'">
        </div>
        <h4 class="artist-card-name">${escapeHtml(artist.name)}</h4>
        <span class="artist-card-tag">Artista</span>
      </div>
    `).join('');
  }

  window.handleCardPlay = function(e, track) {
    if (e.target.closest('.music-card-actions') || e.target.closest('.artist-clickable')) return;
    const containerId = e.currentTarget?.parentElement?.id || e.target.closest('.music-cards-grid')?.id;
    let list = [];
    if (containerId === 'forYouTracksGrid') list = window.FOR_YOU_CACHE || [];
    else if (containerId === 'homeTracksGrid') list = window.CHARTS_CACHE || [];
    else if (containerId === 'searchResultsGrid') list = window.SEARCH_CACHE_TRACKS || [];
    else if (containerId === 'playlistDetailTracks') list = library.getPlaylist(activePlaylistId)?.tracks || [];
    else if (containerId === 'libTabContent') {
      const activeTab = [...document.querySelectorAll('.lib-tab')].find(t => t.classList.contains('active'))?.dataset.tab;
      list = activeTab === 'history' ? library.getHistory() : library.getLikedTracks();
    }
    const index = list.findIndex(t => t.videoId === track.videoId);
    if (index >= 0) player.setQueue(list, index);
    else player.playTrack(track);
  };

  window.playTrackFromList = function(listType, index) {
    let list = [];
    if (listType === 'charts') list = window.CHARTS_CACHE || [];
    else if (listType === 'foryou') list = window.FOR_YOU_CACHE || [];
    else if (listType === 'search') list = window.SEARCH_CACHE_TRACKS || [];
    else if (listType === 'artist') list = currentArtistData ? currentArtistData.songs : [];

    if (list.length && list[index]) {
      player.setQueue(list, index);
    }
  };

  // ──────────────────────────────────────────────────────────
  // 5. Real-Time Search
  // ──────────────────────────────────────────────────────────

  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const q = e.target.value.trim();
      if (searchClearBtn) searchClearBtn.style.display = q ? 'flex' : 'none';

      clearTimeout(searchTimer);
      if (!q) {
        // Invalidate in-flight searches: a pending debounce or a slow response
        // would otherwise re-show the old results over the landing panel.
        searchRequestId++;
        if (currentView === 'search') renderSearchLanding();
        return;
      }

      searchTimer = setTimeout(() => {
        executeSearch(q);
      }, 160);
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        clearTimeout(searchTimer);
        const q = searchInput.value.trim();
        if (q) executeSearch(q);
      }
    });
  }

  if (searchClearBtn) {
    searchClearBtn.addEventListener('click', () => {
      clearTimeout(searchTimer);
      searchRequestId++;
      searchInput.value = '';
      searchClearBtn.style.display = 'none';
      switchView('search');
    });
  }

  function renderSearchLanding() {
    const landing = document.getElementById('searchLanding');
    if (!landing) return;
    landing.hidden = false;
    const songs = (window.FOR_YOU_CACHE?.length ? window.FOR_YOU_CACHE : (window.CHARTS_CACHE || [])).slice(0, 6);
    const listSource = window.FOR_YOU_CACHE?.length ? 'foryou' : 'charts';
    const previous = library.getRecentSearches().slice(0, 6);
    const terms = previous.length ? previous : ['Música brasileira', 'Pop', 'Rock', 'Eletrônica', 'Indie'];
    window.KMUSIC_SEARCH_TERMS = terms;

    const searchIconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
    const playIconSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"/></svg>';

    landing.innerHTML = '<h2>Descubra sua próxima música</h2><p>Suas pesquisas recentes e sugestões personalizadas ficam aqui.</p>' +
      '<div class="search-suggestions">' + terms.map((term, i) =>
        '<button type="button" class="search-suggestion" onclick="kmusicSearchSuggestion(' + i + ')">' +
        '<span class="suggestion-icon" aria-hidden="true">' + searchIconSvg + '</span>' + escapeHtml(term) + '</button>').join('') + '</div>' +
      (songs.length ? '<h3>Sugestões para ouvir agora</h3><div class="landing-tracks">' +
        songs.map((track, i) => '<button type="button" class="landing-track" onclick="playTrackFromList(\'' + listSource + '\',' + i + ')">' +
          '<img src="' + escapeHtml(track.artwork || '') + '" alt="" width="53" height="53" loading="lazy">' +
          '<span><strong>' + escapeHtml(track.title || '') + '</strong><small>' + escapeHtml(track.artist || '') + '</small></span>' +
          '<b aria-hidden="true">' + playIconSvg + '</b></button>').join('') + '</div>' : '');

    const grid = document.getElementById('searchResultsGrid');
    if (grid?.parentElement) grid.parentElement.style.display = 'none';
    const title = document.getElementById('searchQueryTitle');
    if (title?.parentElement) title.parentElement.style.display = 'none';
    const artists = document.getElementById('searchArtistsRow');
    if (artists) artists.style.display = 'none';
  }

  window.kmusicSearchSuggestion = function(index) {
    const term = window.KMUSIC_SEARCH_TERMS?.[index];
    if (!term) return;
    if (searchInput) searchInput.value = term;
    if (searchClearBtn) searchClearBtn.style.display = 'flex';
    executeSearch(term);
  };

  let searchRequestId = 0;
  async function executeSearch(query) {
    const requestId = ++searchRequestId;
    const landing = document.getElementById('searchLanding');
    if (landing) landing.hidden = true;
    const grid = document.getElementById('searchResultsGrid');
    if (grid?.parentElement) grid.parentElement.style.display = '';
    const titleNode = document.getElementById('searchQueryTitle');
    if (titleNode?.parentElement) titleNode.parentElement.style.display = '';
    switchView('search');
    const titleEl = document.getElementById('searchQueryTitle');
    if (titleEl) titleEl.textContent = `Resultados para "${query}"`;
    if (grid) grid.innerHTML = '<div class="search-feedback" role="status"><span class="search-spinner" aria-hidden="true"></span> Buscando músicas e artistas...</div>';
    const artistsLoading = document.getElementById('searchArtistsRow');
    if (artistsLoading) artistsLoading.style.display = 'none';

    try {
      const data = await api.search(query, 'songs', 30);
      if (requestId !== searchRequestId || currentView !== 'search' || !data) return;
      window.SEARCH_CACHE_TRACKS = data.tracks || [];

      renderTrackCards('searchResultsGrid', data.tracks || []);
      // Hide the songs block entirely when there are no matches, so artists
      // don't sit below an empty "Músicas" heading.
      const songsSection = grid?.parentElement;
      if (songsSection) songsSection.style.display = (data.tracks && data.tracks.length) ? '' : 'none';

      const artistsSection = document.getElementById('searchArtistsRow');
      if (artistsSection) {
        if (data.artists && data.artists.length) {
          artistsSection.style.display = 'block';
          renderArtistCards('searchArtistsGrid', data.artists);
        } else {
          artistsSection.style.display = 'none';
        }
      }

      library.addRecentSearch(query);
    } catch (err) {
      console.error('[Search Error]', err);
      if (requestId === searchRequestId && grid) {
        grid.innerHTML = '<div class="search-feedback" role="alert">Não conseguimos carregar os resultados. Verifique a conexão e tente pesquisar novamente.</div>';
      }
    }
  }

  // ──────────────────────────────────────────────────────────
  // 6. Artist Channel View (Accurate Durations & Clean Subs)
  // ──────────────────────────────────────────────────────────

  window.openArtistChannel = async function(artistIdOrName) {
    if (!artistIdOrName) return;
    switchView('artist');

    const heroName = document.getElementById('artistHeroName');
    const heroSubs = document.getElementById('artistHeroSubs');
    const heroAvatar = document.getElementById('artistHeroAvatar');
    const heroBanner = document.getElementById('artistHeroBanner');
    const followBtn = document.getElementById('artistFollowBtn');
    const songsTable = document.getElementById('artistSongsTable');
    const discogEl = document.getElementById('artistAlbumsGrid');

    if (heroName) heroName.textContent = 'Carregando artista...';
    if (heroSubs) heroSubs.textContent = '';
    if (songsTable) {
      songsTable.innerHTML = '<div class="search-feedback" role="status"><span class="search-spinner" aria-hidden="true"></span> Carregando músicas e durações reais...</div>';
    }
    if (discogEl) discogEl.innerHTML = '';

    try {
      const data = await api.getArtist(artistIdOrName);
      currentArtistData = data;
      const songs = data.songs || [];

      if (heroName) heroName.textContent = data.name;
      if (heroSubs) {
        const cleanSubs = String(data.subscribers || '').trim();
        heroSubs.textContent = (cleanSubs && cleanSubs !== '0')
          ? `${cleanSubs} ouvintes ou inscritos`
          : (songs.length ? `${songs.length} ${songs.length === 1 ? 'faixa disponível' : 'faixas disponíveis'}` : 'Canal do artista');
      }
      if (heroAvatar) {
        heroAvatar.src = data.avatar;
        heroAvatar.alt = data.name || 'Artista';
      }
      if (heroBanner) {
        heroBanner.style.backgroundImage = `linear-gradient(to bottom, rgba(13,16,23,0.32), var(--bg-canvas)), url('${data.avatar}')`;
      }

      const isFollowing = library.isArtistFollowed(data.id);
      if (followBtn) {
        followBtn.classList.toggle('following', isFollowing);
        followBtn.textContent = isFollowing ? 'Seguindo' : 'Seguir';
        followBtn.onclick = () => {
          const newState = library.toggleFollowArtist(data);
          followBtn.classList.toggle('following', newState);
          followBtn.textContent = newState ? 'Seguindo' : 'Seguir';
        };
      }

      if (songsTable) {
        if (!songs.length) {
          songsTable.innerHTML = '<p class="empty-text">Nenhuma faixa encontrada para este artista.</p>';
        } else {
          songsTable.innerHTML = `
            <div class="songs-table-header">
              <span class="col-num">#</span>
              <span class="col-title">Título</span>
              <span class="col-album">Álbum</span>
              <span class="col-time">Duração</span>
              <span class="col-actions"></span>
            </div>
            ${songs.map((s, idx) => {
              const isLiked = library.isTrackLiked(s.videoId);
              const durationDisplay = formatTrackDuration(s, '--:--');
              return `
                <div class="song-table-row" role="button" tabindex="0" onclick="playTrackFromList('artist', ${idx})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();playTrackFromList('artist', ${idx});}">
                  <span class="col-num">${idx + 1}</span>
                  <div class="col-title-wrap">
                    <img src="${s.artwork}" alt="" width="42" height="42" loading="lazy" class="row-thumb" referrerpolicy="no-referrer" onerror="this.src='https://i.ytimg.com/vi/${s.videoId}/hqdefault.jpg'">
                    <div class="row-meta">
                      <span class="row-name">${escapeHtml(s.title)}</span>
                      <span class="row-artist">${escapeHtml(s.artist)}</span>
                    </div>
                  </div>
                  <span class="col-album">${escapeHtml(s.album || 'Single')}</span>
                  <span class="col-time" data-dur-vid="${escapeHtml(s.videoId)}">${escapeHtml(durationDisplay)}</span>
                  <div class="col-actions" onclick="event.stopPropagation()">
                    <button type="button" class="icon-btn ${isLiked ? 'active' : ''}" onclick="toggleLike(event, '${escapeJsSingle(s.videoId)}')" title="${isLiked ? 'Remover das curtidas' : 'Curtir faixa'}" aria-label="${isLiked ? 'Remover das curtidas' : 'Curtir faixa'}">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="${isLiked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
                    </button>
                    <button type="button" class="icon-btn" onclick="openAddToPlaylistModal(event, '${escapeJsSingle(s.videoId)}')" title="Adicionar à playlist" aria-label="Adicionar à playlist">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          `;
          hydrateMissingArtistDurations(data.name, songs);
        }
      }

      const allReleases = [...(data.albums || []), ...(data.singles || [])];
      if (discogEl && allReleases.length) {
        discogEl.innerHTML = allReleases.map(alb => {
          const thumb = alb.thumbnails && alb.thumbnails.length ? alb.thumbnails[alb.thumbnails.length - 1].url : data.avatar;
          return `
            <div class="album-card">
              <img src="${thumb}" alt="${escapeHtml(alb.title)}" width="160" height="160" loading="lazy" class="album-card-cover" referrerpolicy="no-referrer">
              <h5 class="album-card-title">${escapeHtml(alb.title)}</h5>
              <span class="album-card-year">${escapeHtml(String(alb.year || 'Álbum'))}</span>
            </div>
          `;
        }).join('');
      }
    } catch (err) {
      console.error('[Artist Channel Error]', err);
      if (songsTable) {
        songsTable.innerHTML = '<div class="search-feedback" role="alert">Não foi possível carregar as músicas deste artista agora.</div>';
      }
    }
  };

  async function hydrateMissingArtistDurations(artistName, songs) {
    const missing = (songs || []).filter(s => s && s.videoId && !(Number(s.duration) > 0) && (!s.durationStr || s.durationStr === '0:00'));
    if (!missing.length) return;

    // Step 1: Match from fast song search endpoint
    try {
      const searchData = await api.search(artistName, 'songs', 25);
      const byVid = new Map((searchData?.tracks || []).map(t => [t.videoId, t]));
      missing.forEach(s => {
        const match = byVid.get(s.videoId);
        if (match && (Number(match.duration) > 0 || (match.durationStr && match.durationStr !== '0:00'))) {
          s.duration = Number(match.duration) || s.duration;
          s.durationStr = match.durationStr || formatTime(s.duration);
          const cell = document.querySelector(`.col-time[data-dur-vid="${CSS.escape(s.videoId)}"]`);
          if (cell) cell.textContent = formatTrackDuration(s, '--:--');
        }
      });
    } catch {}

    // Step 2: For any track still missing duration, probe stream audio metadata cleanly
    const stillMissing = missing.filter(s => !(Number(s.duration) > 0) && (!s.durationStr || s.durationStr === '0:00'));
    stillMissing.slice(0, 8).forEach(s => {
      const probe = new Audio();
      probe.preload = 'metadata';
      probe.src = `/stream_audio/${encodeURIComponent(s.videoId)}`;
      const cleanup = () => {
        probe.removeAttribute('src');
        probe.load();
      };
      probe.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          s.duration = Math.round(probe.duration);
          s.durationStr = formatTime(s.duration);
          const cell = document.querySelector(`.col-time[data-dur-vid="${CSS.escape(s.videoId)}"]`);
          if (cell) cell.textContent = s.durationStr;
        }
        cleanup();
      }, { once: true });
      probe.addEventListener('error', cleanup, { once: true });
    });
  }

  // ──────────────────────────────────────────────────────────
  // 7. Library Management (Liked, Playlists, History)
  // ──────────────────────────────────────────────────────────

  function renderLibraryView() {
    const tabs = document.querySelectorAll('.lib-tab');
    tabs.forEach(tab => {
      tab.onclick = () => {
        tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        loadLibraryTab(tab.dataset.tab);
      };
    });

    const activeTab = [...tabs].find(t => t.classList.contains('active'));
    loadLibraryTab(activeTab?.dataset.tab || 'playlists');
  }

  function loadLibraryTab(tabName) {
    const content = document.getElementById('libTabContent');
    if (!content) return;

    if (tabName === 'liked') {
      const liked = library.getLikedTracks();
      if (!liked.length) {
        content.innerHTML = '<div class="empty-state"><p>Nenhuma música curtida ainda. Toque no coração em qualquer faixa para salvá-la aqui e refinar suas recomendações.</p></div>';
      } else {
        renderTrackCards('libTabContent', liked);
      }
    } else if (tabName === 'playlists') {
      const playlists = library.getPlaylists();
      content.innerHTML = `
        <div class="playlists-toolbar">
          <button type="button" class="btn-primary-glass" onclick="openCreatePlaylistModal()">+ Criar Playlist</button>
        </div>
        <div class="playlists-grid">
          ${playlists.map(p => `
            <div class="playlist-card" onclick="openPlaylistDetail('${escapeJsSingle(p.id)}')">
              <div class="playlist-cover-grid">
                ${p.tracks.slice(0, 4).map(t => `<img src="${escapeHtml(t.artwork)}" alt="" width="90" height="90" loading="lazy" referrerpolicy="no-referrer">`).join('') || '<div class="cover-empty"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>'}
              </div>
              <h4 class="playlist-title">${escapeHtml(p.name)}</h4>
              <div class="playlist-card-actions" onclick="event.stopPropagation()">
                <button type="button" class="playlist-action" onclick="editPlaylistName('${escapeJsSingle(p.id)}')">Editar</button>
                <button type="button" class="playlist-action danger" onclick="removePlaylist('${escapeJsSingle(p.id)}')">Excluir</button>
              </div>
              <p class="playlist-count">${p.tracks.length} ${p.tracks.length === 1 ? 'música' : 'músicas'}</p>
            </div>
          `).join('')}
        </div>
      `;
    } else if (tabName === 'history') {
      const history = library.getHistory();
      if (!history.length) {
        content.innerHTML = '<div class="empty-state"><p>Seu histórico aparecerá depois de ouvir uma música por alguns segundos.</p></div>';
      } else {
        const playSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"/></svg>';
        content.innerHTML = '<div class="history-list">' + history.map((track, i) => {
          const when = track.playedAt ? new Date(track.playedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'Reproduzida recentemente';
          const dur = formatTrackDuration(track, '');
          return '<button type="button" class="history-track" onclick="playHistoryTrack(' + i + ')">' +
            '<span class="history-position">' + (i + 1) + '</span>' +
            '<img src="' + escapeHtml(track.artwork || '') + '" alt="" width="56" height="56" loading="lazy">' +
            '<span class="history-text"><strong>' + escapeHtml(track.title || 'Música') + '</strong><small>' +
            escapeHtml(track.artist || 'Artista') + (dur ? ' · ' + escapeHtml(dur) : '') + ' · ' + when + '</small></span>' +
            '<span class="history-play" aria-hidden="true">' + playSvg + '</span></button>';
        }).join('') + '</div>';
      }
    } else if (tabName === 'artists') {
      const artists = library.getFollowedArtists();
      if (!artists.length) {
        content.innerHTML = '<div class="empty-state"><p>Nenhum artista seguido no momento. Siga seus artistas favoritos para acompanhar seus lançamentos e refinar o filtro Para você.</p></div>';
      } else {
        renderArtistCards('libTabContent', artists);
      }
    }
  }

  window.playHistoryTrack = function(index) {
    const history = library.getHistory();
    if (history[index]) player.setQueue(history, index);
  };

  window.editPlaylistName = function(playlistId) {
    const playlist = library.getPlaylist(playlistId);
    if (!playlist) return;
    const name = prompt('Novo nome da playlist:', playlist.name);
    if (name === null) return;
    if (!name.trim()) { alert('Escolha um nome válido.'); return; }
    library.renamePlaylist(playlistId, name);
    if (currentView === 'playlist') openPlaylistDetail(playlistId);
    else loadLibraryTab('playlists');
  };

  window.removePlaylist = function(playlistId) {
    const playlist = library.getPlaylist(playlistId);
    if (!playlist || document.getElementById('deletePlaylistDialog')) return;
    const returnFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.id = 'deletePlaylistDialog';
    dialog.className = 'create-playlist-dialog';
    dialog.setAttribute('aria-labelledby', 'deletePlaylistTitle');
    dialog.setAttribute('aria-describedby', 'deletePlaylistDescription');
    dialog.innerHTML = `
      <form>
        <h2 id="deletePlaylistTitle">Excluir playlist?</h2>
        <p id="deletePlaylistDescription">A playlist <strong id="deletePlaylistName"></strong> será excluída da sua biblioteca. Esta ação não pode ser desfeita.</p>
        <div class="modal-actions">
          <button type="button" class="btn-text-subtle" id="cancelDeletePlaylist" autofocus>Cancelar</button>
          <button type="submit" class="btn-primary-glass" style="background:#ffb4ab;color:#4b1111">Excluir playlist</button>
        </div>
      </form>`;
    dialog.querySelector('#deletePlaylistName').textContent = '“' + playlist.name + '”';
    dialog.querySelector('#cancelDeletePlaylist').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (returnFocus?.isConnected) returnFocus.focus();
      else document.querySelector('.library-create-button')?.focus();
    });
    dialog.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      if (library.getPlaylist(playlistId)) library.deletePlaylist(playlistId);
      if (currentView === 'playlist') switchView('library');
      document.querySelectorAll('.lib-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'playlists'));
      loadLibraryTab('playlists');
      dialog.close();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector('#cancelDeletePlaylist').focus();
  };

  const sidebarPlaylists = document.getElementById('sidebarPlaylists');

  function updateSidebarPlaylistSelection() {
    sidebarPlaylists?.querySelectorAll('button[data-playlist-id]').forEach(button => {
      if (currentView === 'playlist' && button.dataset.playlistId === String(activePlaylistId)) {
        button.setAttribute('aria-current', 'page');
      } else {
        button.removeAttribute('aria-current');
      }
    });
  }

  function renderSidebarPlaylists() {
    if (!sidebarPlaylists) return;
    const playlists = library.getPlaylists();
    sidebarPlaylists.innerHTML = playlists.length ? playlists.map(playlist => {
      const name = escapeHtml(playlist.name || 'Playlist');
      const count = playlist.tracks?.length || 0;
      return '<li><button type="button" class="sidebar-playlist" data-playlist-id="' +
        escapeHtml(String(playlist.id)) + '" title="' + name + '">' +
        '<span class="sidebar-playlist-icon" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h15M4 11h15M4 16h9"/><path d="m16 16 4 3-4 3z"/></svg></span>' +
        '<span class="sidebar-playlist-details"><span class="sidebar-playlist-name">' + name +
        '</span><span class="sidebar-playlist-count">' + count + (count === 1 ? ' faixa' : ' faixas') +
        '</span></span></button></li>';
    }).join('') : '<li class="sidebar-playlists-empty">Crie ou importe uma playlist para encontrá-la aqui.</li>';
    updateSidebarPlaylistSelection();
  }

  sidebarPlaylists?.addEventListener('click', event => {
    const button = event.target.closest('button[data-playlist-id]');
    if (button) window.openPlaylistDetail(button.dataset.playlistId);
  });

  library.subscribe((event, payload) => {
    if (event === 'loaded' || (event === 'change' && payload?.key === library.STORAGE_KEYS.PLAYLISTS)) {
      renderSidebarPlaylists();
    }
  });

  window.openPlaylistDetail = function(playlistId) {
    activePlaylistId = playlistId;
    const p = library.getPlaylists().find(x => x.id === playlistId);
    if (!p) return;

    switchView('playlist');
    document.getElementById('playlistDetailTitle').textContent = p.name;
    document.getElementById('playlistDetailDesc').textContent = p.description || `${p.tracks.length} faixas`;
    renderTrackCards('playlistDetailTracks', p.tracks);

    const renameBtn = document.getElementById('playlistRenameBtn');
    const deleteBtn = document.getElementById('playlistDeleteBtn');
    if (renameBtn) renameBtn.onclick = () => window.editPlaylistName(playlistId);
    if (deleteBtn) deleteBtn.onclick = () => window.removePlaylist(playlistId);
    const playAllBtn = document.getElementById('playlistPlayAllBtn');
    if (playAllBtn) {
      playAllBtn.onclick = () => {
        if (p.tracks.length) player.setQueue(p.tracks, 0);
      };
    }
  };

  window.toggleLike = function(e, videoId) {
    e.stopPropagation();
    const trackToSave = resolveTrackById(videoId);
    if (!trackToSave) return;

    const liked = library.toggleLikeTrack(trackToSave);
    const target = e.currentTarget;
    if (target) {
      target.classList.toggle('active', liked);
      const svg = target.querySelector('svg');
      if (svg) svg.setAttribute('fill', liked ? 'currentColor' : 'none');
    }
    if (player.currentTrack && player.currentTrack.videoId === videoId && dockLikeBtn) {
      dockLikeBtn.classList.toggle('active', liked);
      const svg = dockLikeBtn.querySelector('svg');
      if (svg) svg.setAttribute('fill', liked ? 'currentColor' : 'none');
    }
  };

  // ──────────────────────────────────────────────────────────
  // 8. Synchronized Video Stage Engine (YouTube Music Style)
  // ──────────────────────────────────────────────────────────

  let embedReportedTime = 0;
  let lastEmbedSeekStamp = 0;

  window.addEventListener('message', (event) => {
    if (!activeClip?.usingEmbed) return;
    const frame = immFallbackEmbed?.querySelector('iframe');
    if (event.source !== frame?.contentWindow || event.origin !== embedOrigin || typeof event.data !== 'string') return;
    try {
      const msg = JSON.parse(event.data);
      if (msg?.event === 'onError') {
        markClipUnavailable(player.currentTrack, 'Este clipe não permite reprodução aqui.');
        return;
      }
      if (msg?.event === 'onReady' || msg?.event === 'infoDelivery') {
        if (clipLoadTimer) {
          clearTimeout(clipLoadTimer);
          clipLoadTimer = null;
          syncVideoPlayState(!player.audio.paused);
        }
      }
      if (msg?.event === 'infoDelivery' && msg?.info && typeof msg.info.currentTime === 'number') {
        embedReportedTime = msg.info.currentTime;
      }
    } catch {}
  });

  function postEmbedCommand(func, args = []) {
    const iframe = immFallbackEmbed?.querySelector('iframe');
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), embedOrigin);
  }

  function clampVideoTargetTime(audioSeconds) {
    const sec = Math.max(0, (Number(audioSeconds) || 0) + (activeClip?.offset || 0));
    if (immSyncVideo && Number.isFinite(immSyncVideo.duration) && immSyncVideo.duration > 1) {
      return Math.min(sec, Math.max(0, immSyncVideo.duration - 0.25));
    }
    if (activeClip?.duration > 1) {
      return Math.min(sec, Math.max(0, activeClip.duration - 0.25));
    }
    return sec;
  }

  function syncVideoTime(forceSnap = false, explicitAudioTime = undefined) {
    if (immMediaMode !== 'video' || !activeClip || activeClip.forVideoId !== player.currentTrack?.videoId) return;
    const audioTime = explicitAudioTime !== undefined ? explicitAudioTime : (player.audio.currentTime || 0);
    const target = clampVideoTargetTime(audioTime);

    if (activeClip.usingEmbed) {
      if (activeClip.waitingForOffset) {
        if (audioTime + activeClip.offset < 0) return;
        syncVideoPlayState(!player.audio.paused);
        return;
      }
      if (audioTime + (activeClip.offset || 0) < 0) {
        syncVideoPlayState(!player.audio.paused);
        return;
      }
      const nowMs = Date.now();
      if (forceSnap) {
        postEmbedCommand('mute');
        postEmbedCommand('seekTo', [target, true]);
        embedReportedTime = target;
        lastEmbedSeekStamp = nowMs;
      } else if (!player.audio.paused && nowMs - lastEmbedSeekStamp > 1800 && Math.abs(embedReportedTime - target) > 0.75) {
        postEmbedCommand('mute');
        postEmbedCommand('seekTo', [target, true]);
        embedReportedTime = target;
        lastEmbedSeekStamp = nowMs;
      }
      return;
    }

    if (!immSyncVideo || immSyncVideo.readyState < 1) return;
    if (forceSnap) {
      try {
        immSyncVideo.playbackRate = 1.0;
        immSyncVideo.currentTime = target;
      } catch {}
      return;
    }

    if (immSyncVideo.seeking) return;
    const drift = immSyncVideo.currentTime - target;
    const absDrift = Math.abs(drift);
    if (absDrift > 0.45) {
      try {
        immSyncVideo.playbackRate = 1.0;
        immSyncVideo.currentTime = target;
      } catch {}
    } else if (absDrift > 0.12 && !player.audio.paused) {
      immSyncVideo.playbackRate = drift > 0 ? 0.96 : 1.04;
    } else if (immSyncVideo.playbackRate !== 1.0) {
      immSyncVideo.playbackRate = 1.0;
    }
  }

  function syncVideoPlayState(shouldPlay) {
    if (immMediaMode !== 'video' || !activeClip || activeClip.forVideoId !== player.currentTrack?.videoId) return;

    if (activeClip.usingEmbed) {
      postEmbedCommand('mute');
      activeClip.waitingForOffset = player.audio.currentTime + (activeClip.offset || 0) < 0;
      if (shouldPlay && !activeClip.waitingForOffset) {
        postEmbedCommand('seekTo', [clampVideoTargetTime(player.audio.currentTime), true]);
        postEmbedCommand('playVideo');
      } else {
        postEmbedCommand('pauseVideo');
      }
      return;
    }

    if (!immSyncVideo || !immSyncVideo.src) return;
    immSyncVideo.muted = true;
    if (shouldPlay) {
      syncVideoTime(true);
      immSyncVideo.play().catch(() => {});
    } else {
      immSyncVideo.pause();
    }
  }

  function teardownVideoElements() {
    clearTimeout(clipLoadTimer);
    clipLoadTimer = null;
    if (immSyncVideo) {
      try { immSyncVideo.pause(); } catch {}
      immSyncVideo.removeAttribute('src');
      try { immSyncVideo.load(); } catch {}
      immSyncVideo.hidden = false;
    }
    if (immFallbackEmbed) {
      immFallbackEmbed.replaceChildren();
      immFallbackEmbed.hidden = true;
    }
    setClipNote('');
    // Reset embed sync bookkeeping so a new track can't inherit stale timing.
    embedReportedTime = 0;
    lastEmbedSeekStamp = 0;
  }

  function setClipNote(message) {
    const note = document.getElementById('immClipNote');
    if (!note) return;
    if (message) {
      note.textContent = message;
      note.hidden = false;
    } else {
      note.textContent = '';
      note.hidden = true;
    }
  }

  function activateEmbedFallback(clipVideoId, trackTitle) {
    if (!immFallbackEmbed || !clipVideoId) return;
    if (immSyncVideo) {
      immSyncVideo.pause();
      immSyncVideo.hidden = true;
    }
    clearTimeout(clipLoadTimer);
    activeClip.usingEmbed = true;
    const clip = activeClip;
    const startSec = Math.floor(clampVideoTargetTime(player.audio.currentTime || 0));
    const frame = document.createElement('iframe');
    frame.title = 'Clipe sincronizado: ' + (trackTitle || 'KMUSIC');
    frame.width = '640';
    frame.height = '360';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = `${embedOrigin}/embed/${clipVideoId}?enablejsapi=1&autoplay=${player.audio.paused || player.audio.currentTime + (clip.offset || 0) < 0 ? 0 : 1}&mute=1&controls=0&disablekb=1&rel=0&playsinline=1&start=${startSec}&origin=${encodeURIComponent(window.location.origin)}`;
    frame.addEventListener('load', () => {
      if (activeClip !== clip) return;
      frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1 }), embedOrigin);
      postEmbedCommand('addEventListener', ['onError']);
      syncVideoPlayState(!player.audio.paused);
    });
    immFallbackEmbed.replaceChildren(frame);
    immFallbackEmbed.hidden = false;
    clipLoadTimer = setTimeout(() => {
      if (activeClip === clip) markClipUnavailable(player.currentTrack, 'O clipe demorou para carregar.');
    }, 12000);
  }

  const clipLinkButton = document.getElementById('immLinkClipBtn');
  const clipLinkDialog = document.getElementById('clipLinkDialog');
  const clipLinkUrl = document.getElementById('clipLinkUrl');
  const clipLinkOffset = document.getElementById('clipLinkOffset');
  const clipLinkError = document.getElementById('clipLinkError');
  const removeClipLink = document.getElementById('removeClipLink');
  let clipLinkEditing;

  function clipLinkKey(track) {
    return 'kmusic_clip_v1:' + (player.storageKey || 'guest') + ':' + track.videoId;
  }

  function getClipLink(key) {
    try {
      const link = JSON.parse(localStorage.getItem(key));
      return /^[A-Za-z0-9_-]{11}$/.test(link?.videoId || '') &&
        Number.isFinite(link?.offset) && Math.abs(link.offset) <= 120 ? link : null;
    } catch {
      return null;
    }
  }

  function parseClipLink(input) {
    try {
      const url = new URL(input);
      if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
      if (url.hostname === 'youtu.be') return /^\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1];
      if (!['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com',
        'www.youtube-nocookie.com'].includes(url.hostname)) return null;
      const id = url.pathname === '/watch' ? url.searchParams.get('v')
        : /^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1];
      return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
    } catch {
      return null;
    }
  }

  clipLinkButton?.addEventListener('click', () => {
    const track = player.currentTrack;
    if (!track?.videoId) return;
    const key = clipLinkKey(track);
    const link = getClipLink(key);
    clipLinkEditing = { track, key };
    document.getElementById('clipLinkTrack').textContent = track.title;
    clipLinkUrl.value = link ? 'https://www.youtube.com/watch?v=' + link.videoId : '';
    clipLinkOffset.value = link?.offset || 0;
    clipLinkError.textContent = '';
    removeClipLink.hidden = !link;
    if (!clipLinkDialog.open) clipLinkDialog.showModal();
  });

  function saveClipLink(link) {
    if (!clipLinkEditing) return;
    const { track, key } = clipLinkEditing;
    try {
      if (link) localStorage.setItem(key, JSON.stringify(link));
      else localStorage.removeItem(key);
    } catch {
      clipLinkError.textContent = 'Não foi possível salvar a alteração neste dispositivo.';
      return;
    }
    clipLinkDialog.close();
    if (player.currentTrack === track && clipLinkKey(track) === key) {
      if (link && immMediaMode !== 'video') setMediaMode('video');
      else prepareSyncedVideoForTrack(track);
    }
  }

  document.getElementById('clipLinkForm')?.addEventListener('submit', event => {
    event.preventDefault();
    const videoId = parseClipLink(clipLinkUrl.value.trim());
    const offset = Number(clipLinkOffset.value);
    if (!videoId || !Number.isFinite(offset) || Math.abs(offset) > 120) {
      clipLinkError.textContent = 'Informe um link de vídeo do YouTube e um ajuste entre −120 e +120 segundos.';
      return;
    }
    saveClipLink({ videoId, offset });
  });
  removeClipLink?.addEventListener('click', () => saveClipLink(null));
  document.getElementById('cancelClipLink')?.addEventListener('click', () => clipLinkDialog.close());
  clipLinkDialog?.addEventListener('close', () => { clipLinkEditing = null; });

  function updateStageModeUI() {
    const isVideo = immMediaMode === 'video';
    if (immModeAudioBtn) {
      immModeAudioBtn.classList.toggle('active', !isVideo);
      immModeAudioBtn.setAttribute('aria-selected', String(!isVideo));
    }
    if (immModeVideoBtn) {
      immModeVideoBtn.classList.toggle('active', isVideo);
      immModeVideoBtn.setAttribute('aria-selected', String(isVideo));
    }
    if (immVideoBtn) {
      immVideoBtn.classList.toggle('active', isVideo);
    }
    if (immVideoBtnLabel) {
      immVideoBtnLabel.textContent = isVideo ? 'Clipe ativo' : 'Ver clipe';
    }
    if (dockVideoBtn) {
      dockVideoBtn.classList.toggle('active', isVideo && Boolean(immersiveOverlay?.classList.contains('open')));
    }

    const track = player.currentTrack;
    if (clipLinkButton) {
      clipLinkButton.hidden = !isVideo || !track?.videoId;
      clipLinkButton.textContent = track?.videoId && getClipLink(clipLinkKey(track)) ? 'Editar clipe' : 'Vincular clipe';
    }
    const canShowVideoBox = isVideo && activeClip && activeClip.clipVideoId;
    if (immCinemaBtn) immCinemaBtn.disabled = !canShowVideoBox;
    if (immCoverFrame) immCoverFrame.hidden = Boolean(canShowVideoBox);
    if (immVideoStage) immVideoStage.hidden = !canShowVideoBox;
    if (immLayoutSplit) immLayoutSplit.classList.toggle('video-active', Boolean(canShowVideoBox));

    if (isVideo && !canShowVideoBox) {
      setClipNote(activeClip?.message || 'Procurando clipe…');
    } else {
      setClipNote('');
    }
  }

  function markClipUnavailable(track, message) {
    activeClip = { forVideoId: track?.videoId, message };
    teardownVideoElements();
    updateStageModeUI();
  }

  function resetClip() {
    clipLookupToken += 1;
    clipLookupController?.abort();
    clipLookupController = null;
    activeClip = null;
    teardownVideoElements();
  }

  async function prepareSyncedVideoForTrack(track) {
    resetClip();
    updateStageModeUI();

    if (!track?.videoId || immMediaMode !== 'video' || !immersiveOverlay?.classList.contains('open')) return;
    const link = getClipLink(clipLinkKey(track));
    if (link) {
      activeClip = { forVideoId: track.videoId, clipVideoId: link.videoId, offset: link.offset };
      updateStageModeUI();
      activateEmbedFallback(link.videoId, track.title);
      return;
    }
    const token = clipLookupToken;
    const controller = new AbortController();
    clipLookupController = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);

    // Show subtle loading hint while keeping album cover visible until video frames are ready
    try {
      const result = await api.getMusicVideo(track, controller.signal);
      if (token !== clipLookupToken || player.currentTrack?.videoId !== track.videoId) return;

      if (!result || !/^[A-Za-z0-9_-]{11}$/.test(result.videoId || '')) {
        if (track.source === 'youtube_music' && /^[A-Za-z0-9_-]{11}$/.test(track.videoId)) {
          activeClip = { forVideoId: track.videoId, clipVideoId: track.videoId, duration: track.duration };
          updateStageModeUI();
          activateEmbedFallback(track.videoId, track.title);
        } else {
          markClipUnavailable(track, 'Clipe indisponível para esta faixa.');
        }
        return;
      }

      activeClip = {
        forVideoId: track.videoId,
        clipVideoId: result.videoId,
        streamUrl: result.streamUrl || `/stream_video/${result.videoId}`,
        duration: Number(result.duration) || 0,
        usingEmbed: false,
      };

      updateStageModeUI();

      if (immSyncVideo) {
        immSyncVideo.hidden = false;
        immSyncVideo.muted = true;
        immSyncVideo.src = activeClip.streamUrl;
        immSyncVideo.load();
        clipLoadTimer = setTimeout(() => {
          if (token === clipLookupToken) activateEmbedFallback(result.videoId, track.title);
        }, 10000);
      }
    } catch {
      if (token === clipLookupToken) markClipUnavailable(track, 'Não foi possível carregar o clipe.');
    } finally {
      clearTimeout(timeout);
      if (clipLookupController === controller) clipLookupController = null;
    }
  }

  if (immSyncVideo) {
    immSyncVideo.addEventListener('loadedmetadata', () => {
      if (!activeClip?.clipVideoId || activeClip.usingEmbed || immMediaMode !== 'video') return;
      clearTimeout(clipLoadTimer);
      clipLoadTimer = null;
      syncVideoTime(true);
      if (!player.audio.paused) {
        immSyncVideo.play().catch(() => {});
      }
    });

    immSyncVideo.addEventListener('error', () => {
      if (!immSyncVideo.error || !activeClip?.clipVideoId || activeClip.usingEmbed) return;
      activateEmbedFallback(activeClip.clipVideoId, player.currentTrack?.title);
    });


  }

  if (immVideoStage) {
    immVideoStage.addEventListener('click', (e) => {
      if (e.target.closest('button') || e.target.closest('a')) return;
      player.togglePlay();
    });
  }

  function setMediaMode(mode) {
    immMediaMode = mode === 'audio' ? 'audio' : 'video';
    try {
      localStorage.setItem(MEDIA_MODE_KEY, immMediaMode);
      localStorage.setItem(MEDIA_MODE_CHOICE_KEY, '1');
    } catch { /* storage may be disabled */ }

    if (immMediaMode === 'audio') {
      resetClip();
      updateStageModeUI();
    } else {
      if (activeClip && activeClip.forVideoId === player.currentTrack?.videoId && activeClip.clipVideoId) {
        updateStageModeUI();
        syncVideoTime(true);
        syncVideoPlayState(!player.audio.paused);
      } else if (player.currentTrack) {
        prepareSyncedVideoForTrack(player.currentTrack);
      } else {
        updateStageModeUI();
      }
    }
  }

  if (immModeAudioBtn) immModeAudioBtn.addEventListener('click', () => setMediaMode('audio'));
  if (immModeVideoBtn) immModeVideoBtn.addEventListener('click', () => setMediaMode('video'));
  if (immVideoBtn) {
    immVideoBtn.addEventListener('click', () => {
      setMediaMode(immMediaMode === 'video' ? 'audio' : 'video');
    });
  }

  if (immCinemaBtn) {
    immCinemaBtn.addEventListener('click', () => {
      cinemaMode = !cinemaMode;
      immCinemaBtn.classList.toggle('active', cinemaMode);
      immCinemaBtn.setAttribute('aria-pressed', String(cinemaMode));
      if (immLayoutSplit) immLayoutSplit.classList.toggle('cinema-expanded', cinemaMode);
      if (cinemaMode && immMediaMode !== 'video') {
        setMediaMode('video');
      }
    });
  }

  let immersiveTrigger;

  function showImmersivePlayer(forceVideo = false, trigger) {
    if (!immersiveOverlay) return;
    immersiveTrigger = trigger;
    immersiveOverlay.classList.add('open');
    immCloseBtn?.focus();
    if (forceVideo && immMediaMode !== 'video') {
      setMediaMode('video');
    } else {
      updateStageModeUI();
      if (immMediaMode === 'video') {
        if (activeClip && activeClip.forVideoId === player.currentTrack?.videoId && activeClip.clipVideoId) {
          syncVideoTime(true);
          syncVideoPlayState(!player.audio.paused);
        } else if (player.currentTrack) {
          prepareSyncedVideoForTrack(player.currentTrack);
        }
      }
    }
  }

  function closeImmersivePlayer() {
    resetClip();
    if (immersiveOverlay) immersiveOverlay.classList.remove('open');
    immersiveTrigger?.focus();
    updateStageModeUI();
  }

  if (dockFullscreenBtn) dockFullscreenBtn.addEventListener('click', () => showImmersivePlayer(false, dockFullscreenBtn));
  if (dockCover) dockCover.addEventListener('click', () => showImmersivePlayer(false, dockCover));
  if (dockVideoBtn) dockVideoBtn.addEventListener('click', () => showImmersivePlayer(true, dockVideoBtn));
  const mobileLyricsBtn = document.getElementById('mobileLyricsBtn');
  if (mobileLyricsBtn) mobileLyricsBtn.addEventListener('click', () => showImmersivePlayer(false, mobileLyricsBtn));
  if (immCloseBtn) immCloseBtn.addEventListener('click', closeImmersivePlayer);

  // ──────────────────────────────────────────────────────────
  // 9. Dock, Mute Slash & Immersive Player Synchronization
  // ──────────────────────────────────────────────────────────

  function updateMuteButtonsUI({ muted, volume }) {
    const isMuted = Boolean(muted || volume === 0);
    [dockMuteBtn, immMuteBtn].forEach(btn => {
      if (!btn) return;
      btn.classList.toggle('muted', isMuted);
      btn.classList.toggle('is-muted', isMuted);
      btn.setAttribute('aria-pressed', String(isMuted));
      const label = isMuted ? 'Ativar som' : 'Silenciar áudio';
      btn.title = label;
      btn.setAttribute('aria-label', label);
    });
    if (dockVolume) {
      dockVolume.value = isMuted ? 0 : volume;
    }
  }

  player.on('muteChange', updateMuteButtonsUI);

  if (dockMuteBtn) {
    dockMuteBtn.addEventListener('click', () => {
      player.toggleMute();
    });
  }

  if (immMuteBtn) {
    immMuteBtn.addEventListener('click', () => {
      player.toggleMute();
    });
  }

  if (dockVolume) {
    dockVolume.addEventListener('input', (e) => {
      player.setVolume(parseFloat(e.target.value));
    });
  }

  player.on('trackChange', (track) => {
    if (!track) return;

    if (dockTitle) dockTitle.textContent = track.title;
    if (dockArtist) dockArtist.textContent = track.artist;
    if (dockCover) {
      dockCover.src = track.artwork;
      dockCover.onerror = () => { dockCover.src = `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`; };
    }

    if (ambientAura) {
      ambientAura.style.background = `radial-gradient(circle at 50% 100%, rgba(246, 178, 142, 0.16) 0%, rgba(13, 16, 23, 0) 70%), url('${escapeHtml(track.artwork)}') center/cover no-repeat`;
    }

    const isLiked = library.isTrackLiked(track.videoId);
    if (dockLikeBtn) {
      dockLikeBtn.classList.toggle('active', isLiked);
      const svg = dockLikeBtn.querySelector('svg');
      if (svg) svg.setAttribute('fill', isLiked ? 'currentColor' : 'none');
    }

    if (immTitle) immTitle.textContent = track.title;
    if (immArtist) immArtist.textContent = track.artist;
    if (immCover) {
      immCover.src = track.artwork;
      immCover.onerror = () => { immCover.src = `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`; };
    }

    loadLyrics(track);
    prepareSyncedVideoForTrack(track);
    publishNowPlaying(false);
    if (queueDrawer?.classList.contains('open')) renderQueueDrawer();
  });

  let discordRoomInvite = null;
  window.addEventListener('kmusic-room-share', event => {
    discordRoomInvite = event.detail;
    publishNowPlaying(!player.audio.paused && !player.audio.ended);
  });

  function publishNowPlaying(playing) {
    const track = player.currentTrack;
    if (!track || !window.kmusicDesktop?.sendNowPlaying) return;
    window.kmusicDesktop.sendNowPlaying({
      title: track.title,
      artist: track.artist,
      artwork: track.artwork,
      position: player.audio.currentTime,
      duration: player.getDuration(),
      roomInvite: discordRoomInvite,
      playing,
      canNext: player.currentIndex + 1 < player.queue.length || player.repeatMode === 'all' ||
        (player.isShuffle && player.queue.length > 1),
      canPrevious: true
    });
  }

  for (const event of ['queuechange', 'shufflechange', 'repeatchange']) {
    player.on(event, () => {
      if (player.audio.src) publishNowPlaying(!player.audio.paused);
    });
  }
  player.on('stopped', () => window.kmusicDesktop?.sendNowPlaying?.({}));
  for (const event of ['playing', 'seeked', 'ended']) {
    player.audio.addEventListener(event, () => publishNowPlaying(!player.audio.paused && !player.audio.ended));
  }

  player.on('play', () => {
    updatePlayPauseIcons(true);
    syncVideoPlayState(true);
    setDockStatus('');
    publishNowPlaying(true);
  });

  player.on('pause', () => {
    updatePlayPauseIcons(false);
    syncVideoPlayState(false);
    publishNowPlaying(false);
  });

  player.on('buffering', (active) => {
    document.querySelector('.dock-player-glass')?.classList.toggle('buffering', Boolean(active));
    if (active) {
      syncVideoPlayState(false);
    } else if (!player.audio.paused) {
      syncVideoPlayState(true);
    }
  });

  const dockStatus = document.getElementById('dockStatus');
  function setDockStatus(message) {
    if (!dockStatus) return;
    if (message) {
      dockStatus.textContent = message;
      dockStatus.hidden = false;
    } else {
      dockStatus.hidden = true;
      dockStatus.textContent = '';
    }
  }

  player.on('preparing', (active, attempt) => {
    if (active) {
      const secs = Number(attempt) || 0;
      setDockStatus(secs > 1 ? `Preparando áudio… ${secs}s` : 'Preparando áudio…');
    } else if (dockStatus?.textContent?.startsWith('Preparando áudio')) {
      // The server-side resolver finished; if the <audio> element still has no
      // data, keep a truthful "Carregando" message until canplay fires.
      if (player.audio && player.audio.readyState < 2) setDockStatus('Carregando áudio…');
      else setDockStatus('');
    }
  });

  player.audio?.addEventListener('canplay', () => {
    if (dockStatus?.textContent?.startsWith('Carregando')) setDockStatus('');
  });
  // Safety net: nunca deixar "Carregando" para sempre. O timer é cancelado
  // assim que o áudio sai do buffering ou a faixa muda, para que um timer
  // antigo não sobrescreva o status da música nova.
  let staleLoadTimer = null;
  const clearStaleLoadTimer = () => {
    if (staleLoadTimer) clearTimeout(staleLoadTimer);
    staleLoadTimer = null;
  };
  player.on('buffering', (active) => {
    clearStaleLoadTimer();
    if (!active && player.audio && player.audio.readyState < 2 &&
        dockStatus?.textContent?.startsWith('Carregando')) {
      staleLoadTimer = setTimeout(() => {
        staleLoadTimer = null;
        if (player.audio && player.audio.readyState < 2 &&
            dockStatus?.textContent?.startsWith('Carregando')) {
          setDockStatus('Áudio indisponível. Toque em ▶ para tentar de novo.');
        }
      }, 15000);
    }
  });
  player.on('trackchange', clearStaleLoadTimer);

  player.on('retrying', () => setDockStatus('Tentando carregar de novo…'));

  player.on('blocked', (message) => {
    document.querySelector('.dock-player-glass')?.classList.remove('buffering');
    setDockStatus(message || 'Este vídeo está bloqueado pelo YouTube. Escolha outra música.');
  });

  player.on('error', () => {
    setDockStatus('Não foi possível tocar esta faixa. Toque em ▶ para tentar de novo.');
  });

  player.on('seek', (targetTime) => {
    syncVideoTime(true, targetTime);
    updateSyncedLyrics(targetTime);
  });

  player.on('timeUpdate', ({ currentTime, duration, progress }) => {
    updateSyncedLyrics(currentTime);
    syncVideoTime(false, currentTime);

    if (dockProgress) dockProgress.value = progress;
    if (dockCurrentTime) dockCurrentTime.textContent = formatTime(currentTime);
    if (dockTotalTime) dockTotalTime.textContent = duration > 0 ? formatTime(duration) : '--:--';

    if (immProgress) immProgress.value = progress;
    if (immCurrentTime) immCurrentTime.textContent = formatTime(currentTime);
    if (immTotalTime) immTotalTime.textContent = duration > 0 ? formatTime(duration) : '--:--';

  });

  function updatePlayPauseIcons(isPlaying) {
    const playSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"/></svg>';
    const pauseSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';

    if (dockPlayBtn) dockPlayBtn.innerHTML = isPlaying ? pauseSvg : playSvg;
    if (immPlayBtn) immPlayBtn.innerHTML = isPlaying ? pauseSvg : playSvg;
  }

  if (dockPlayBtn) dockPlayBtn.addEventListener('click', () => player.togglePlay());
  if (dockPrevBtn) dockPrevBtn.addEventListener('click', () => player.prev());
  if (dockNextBtn) dockNextBtn.addEventListener('click', () => player.next());

  if (immPlayBtn) immPlayBtn.addEventListener('click', () => player.togglePlay());
  if (immPrevBtn) immPrevBtn.addEventListener('click', () => player.prev());
  if (immNextBtn) immNextBtn.addEventListener('click', () => player.next());

  function syncShuffleUI(active) {
    if (!dockShuffleBtn) return;
    dockShuffleBtn.classList.toggle('active', Boolean(active));
    dockShuffleBtn.title = active ? 'Ordem aleatória ativada' : 'Ordem aleatória desligada';
    dockShuffleBtn.setAttribute('aria-pressed', String(Boolean(active)));
  }

  function syncRepeatUI(mode) {
    if (!dockRepeatBtn) return;
    dockRepeatBtn.classList.toggle('active', mode !== 'off');
    const labels = { off: 'Repetição desligada', all: 'Repetir playlist', one: 'Repetir esta música' };
    dockRepeatBtn.title = labels[mode];
    dockRepeatBtn.setAttribute('aria-label', labels[mode]);
    dockRepeatBtn.setAttribute('aria-pressed', String(mode !== 'off'));
    const badge = dockRepeatBtn.querySelector('.repeat-one-marker');
    if (badge) badge.hidden = mode !== 'one';
  }

  // Native controls (global shortcuts / tray) change player state without a
  // dock click, so keep the dock UI in sync with the emitted events.
  player.on('shufflechange', syncShuffleUI);
  player.on('repeatchange', syncRepeatUI);

  if (dockShuffleBtn) {
    dockShuffleBtn.addEventListener('click', () => syncShuffleUI(player.toggleShuffle()));
  }

  if (dockRepeatBtn) {
    dockRepeatBtn.addEventListener('click', () => syncRepeatUI(player.cycleRepeatMode()));
  }

  if (dockLikeBtn) {
    dockLikeBtn.addEventListener('click', (e) => {
      if (player.currentTrack) {
        window.toggleLike(e, player.currentTrack.videoId);
      }
    });
  }

  if (dockProgress) {
    dockProgress.addEventListener('input', (e) => {
      player.seekPercent(parseFloat(e.target.value));
    });
  }

  if (immProgress) {
    immProgress.addEventListener('input', (e) => {
      player.seekPercent(parseFloat(e.target.value));
    });
  }

  // ──────────────────────────────────────────────────────────
  // 10. Queue Drawer & Synchronized Lyrics
  // ──────────────────────────────────────────────────────────

  const queueMobileOpen = document.getElementById('queueMobileOpen');
  const queueCloseBtn = document.getElementById('queueCloseBtn');
  let queueTrigger;

  function setQueueOpen(open, trigger) {
    queueDrawer?.classList.toggle('open', open);
    queueOverlay?.classList.toggle('open', open);
    [dockQueueBtn, queueMobileOpen].forEach(btn => btn?.setAttribute('aria-expanded', String(open)));
    if (open) {
      renderQueueDrawer();
      queueTrigger = trigger || dockQueueBtn;
      queueCloseBtn?.focus();
    } else {
      queueTrigger?.focus();
    }
  }

  for (const trigger of [dockQueueBtn, queueMobileOpen]) {
    trigger?.addEventListener('click', () => setQueueOpen(!queueDrawer?.classList.contains('open'), trigger));
  }
  queueCloseBtn?.addEventListener('click', () => setQueueOpen(false));
  queueOverlay?.addEventListener('click', () => setQueueOpen(false));

  if (queueClearBtn) {
    queueClearBtn.addEventListener('click', () => {
      player.clearQueue();
      renderQueueDrawer();
    });
  }

  function renderQueueDrawer() {
    if (!queueList) return;
    const q = player.queue;
    if (!q || !q.length) {
      queueList.innerHTML = '<p class="empty-text">A fila de reprodução está vazia.</p>';
      return;
    }

    queueList.innerHTML = q.map((track, idx) => {
      const isCurrent = idx === player.currentIndex;
      return `
        <div class="queue-item ${isCurrent ? 'current' : ''}">
          <button type="button" class="queue-track-btn" onclick="window.kmusicPlayer.jumpToQueueIndex(${idx})">
          <img src="${escapeHtml(track.artwork)}" alt="" width="38" height="38" loading="lazy" class="queue-thumb" referrerpolicy="no-referrer">
          <div class="queue-info">
            <span class="queue-title">${escapeHtml(track.title)}</span>
            <span class="queue-artist">${escapeHtml(track.artist)}</span>
          </div>
          </button>
          <button type="button" class="queue-remove-btn" onclick=" window.kmusicPlayer.removeFromQueue(${idx}); window.kmusicRenderQueue();" title="Remover da fila" aria-label="Remover da fila">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      `;
    }).join('');
  }

  window.kmusicRenderQueue = renderQueueDrawer;

  let lyricsRequestId = 0;
  let timedLyricLines = [];
  let currentLyricLineIndex = -1;

  function parseTimedLyrics(lrc) {
    const lines = [];
    for (const row of String(lrc || '').split(/\r?\n/)) {
      const matches = [...row.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      if (!matches.length) continue;
      const words = row.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim();
      if (!words) continue;
      for (const match of matches) {
        const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
        lines.push({ at: Number(match[1]) * 60 + Number(match[2]) + fraction, text: words });
      }
    }
    return lines.sort((a, b) => a.at - b.at);
  }

  function updateSyncedLyrics(seconds) {
    if (!immLyrics || !timedLyricLines.length) return;
    let index = -1;
    for (let i = 0; i < timedLyricLines.length; i++) {
      if (timedLyricLines[i].at <= seconds) index = i;
      else break;
    }

    const lines = immLyrics.querySelectorAll('.lyric-line');
    if (!lines.length) return;

    if (index !== currentLyricLineIndex) {
      currentLyricLineIndex = index;
      lines.forEach((line, i) => {
        const isCurrent = i === index;
        const isPassed = i < index;
        line.classList.toggle('active', isCurrent);
        line.classList.toggle('passed', isPassed);
        if (isPassed) {
          line.style.setProperty('--line-progress', '100%');
        } else if (!isCurrent) {
          line.style.setProperty('--line-progress', '0%');
        }
      });

      if (index >= 0 && lines[index]) {
        const line = lines[index];
        // Center the active singing line smoothly around ~38% of the viewport height
        const targetScroll = Math.max(0, line.offsetTop - immLyrics.offsetTop - (immLyrics.clientHeight * 0.38));
        immLyrics.scrollTo({ top: targetScroll, behavior: 'smooth' });
      }
    }

    // Spotify-style live voice sweep tracking: calculate lyric line progress as the voice sings
    if (index >= 0 && lines[index]) {
      const currentLine = timedLyricLines[index];
      const nextLine = timedLyricLines[index + 1];
      const lineStart = currentLine.at;
      const lineEnd = nextLine ? nextLine.at : (lineStart + 4.2);
      const lineDuration = Math.max(0.6, lineEnd - lineStart);
      const elapsed = Math.max(0, seconds - lineStart);
      const progressPercent = Math.min(100, Math.max(0, (elapsed / lineDuration) * 100));
      lines[index].style.setProperty('--line-progress', `${progressPercent.toFixed(1)}%`);
    }
  }

  window.seekToLyricLine = function(seconds) {
    player.seek(Number(seconds) || 0);
    if (player.audio.paused) player.play();
  };

  async function loadLyrics(track) {
    if (!immLyrics || !track?.videoId) return;
    const requestId = ++lyricsRequestId;
    timedLyricLines = [];
    currentLyricLineIndex = -1;
    immLyrics.innerHTML = '<p class="lyrics-loading">Procurando letra sincronizada...</p>';
    try {
      const data = await api.getLyrics(track.videoId, track);
      if (requestId !== lyricsRequestId) return;
      timedLyricLines = parseTimedLyrics(data?.syncedLyrics);
      if (timedLyricLines.length) {
        immLyrics.innerHTML = timedLyricLines.map(line =>
          `<button type="button" class="lyric-line lyric-line-btn" onclick="window.seekToLyricLine(${line.at})">${escapeHtml(line.text)}</button>`
        ).join('');
        updateSyncedLyrics(player.audio.currentTime || 0);
        return;
      }
      const value = typeof data?.lyrics === 'string' ? data.lyrics.trim() : '';
      const unavailable = !value || /^letra (n[aã]o dispon[ií]vel|indispon[ií]vel)/i.test(value);
      if (unavailable) {
        immLyrics.innerHTML = '<p class="lyrics-none">Letra indisponível para esta faixa.</p>';
      } else {
        const paragraphs = value.split(/\r?\n\r?\n/).map(block => {
          const lines = block.split(/\r?\n/).map(l => escapeHtml(l.trim())).filter(Boolean).join('<br>');
          return `<div class="lyric-plain-block">${lines}</div>`;
        }).join('');
        immLyrics.innerHTML = `<div class="lyrics-plain-flow">${paragraphs}</div>`;
      }
    } catch {
      if (requestId === lyricsRequestId) immLyrics.innerHTML = '<p class="lyrics-none">Não foi possível carregar a letra desta faixa.</p>';
    }
  }

  // ──────────────────────────────────────────────────────────
  // 11. QR Code, Playlist Modals & Importer
  // ──────────────────────────────────────────────────────────

  window.openQrModal = async function() {
    if (!qrModal) return;
    try {
      const info = await api.getNetworkInfo();
      const qrImg = document.getElementById('qrCodeImage');
      const lanUrlText = document.getElementById('lanUrlText');
      if (lanUrlText) lanUrlText.textContent = info.networkUrl;
      if (qrImg) {
        qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(info.networkUrl)}&bgcolor=08090d&color=ffffff&margin=10`;
      }
      qrModal.classList.add('open');
    } catch (e) {
      console.error(e);
    }
  };

  window.closeQrModal = function() {
    if (qrModal) qrModal.classList.remove('open');
  };

  const createDialog = document.getElementById('createPlaylistDialog');
  const createForm = document.getElementById('createPlaylistForm');
  const createName = document.getElementById('createPlaylistName');
  const createError = document.getElementById('createPlaylistError');
  let pendingPlaylistTrack = null;
  let playlistReturnFocus = null;
  window.openCreatePlaylistModal = function(videoId = null) {
    pendingPlaylistTrack = typeof videoId === 'string' ? videoId : null;
    playlistReturnFocus = document.activeElement;
    createForm.reset();
    createError.textContent = '';
    createDialog.showModal();
    createName.focus();
  };
  document.getElementById('cancelCreatePlaylist').addEventListener('click', () => createDialog.close());
  createDialog.addEventListener('click', e => { if (e.target === createDialog) createDialog.close(); });
  createDialog.addEventListener('close', () => { pendingPlaylistTrack = null; playlistReturnFocus?.focus(); });
  createForm.addEventListener('submit', e => {
    e.preventDefault();
    const name = createName.value.trim();
    if (!name || name.length > 80) {
      createError.textContent = 'Digite um nome de 1 a 80 caracteres.';
      createName.focus();
      return;
    }
    const playlist = library.createPlaylist(name);
    if (!playlist) { createError.textContent = 'Não foi possível criar a playlist.'; return; }
    if (pendingPlaylistTrack) {
      const track = resolveTrackById(pendingPlaylistTrack);
      if (track) library.addTrackToPlaylist(playlist.id, track);
    }
    createDialog.close();
    switchView('library');
    document.querySelectorAll('.lib-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === 'playlists'));
    loadLibraryTab('playlists');
  });

  window.openAddToPlaylistModal = function(e, videoId) {
    e.stopPropagation();
    const playlists = library.getPlaylists();
    if (!playlists.length) {
      window.openCreatePlaylistModal(videoId);
      return;
    }

    const modalList = document.getElementById('playlistModalList');
    if (modalList && playlistModal) {
      modalList.innerHTML = playlists.map(p => `
        <button type="button" class="playlist-modal-item" onclick="addTrackToSpecificPlaylist('${escapeJsSingle(p.id)}', '${escapeJsSingle(videoId)}')">
          <span>${escapeHtml(p.name)}</span>
          <span class="count">${p.tracks.length} faixas</span>
        </button>
      `).join('');
      playlistModal.classList.add('open');
    }
  };

  window.closePlaylistModal = function() {
    if (playlistModal) playlistModal.classList.remove('open');
  };

  window.addTrackToSpecificPlaylist = function(playlistId, videoId) {
    const track = resolveTrackById(videoId);
    if (track) {
      library.addTrackToPlaylist(playlistId, track);
      window.closePlaylistModal();
      alert('Música adicionada à playlist!');
    }
  };

  const importUrlInput = document.getElementById('importPlaylistUrl');
  const importLoadingState = document.getElementById('importLoadingState');
  const importLoadingText = document.getElementById('importLoadingText');
  const btnConfirmImport = document.getElementById('btnConfirmImport');
  const importDestinationSelect = document.getElementById('importDestinationSelect');
  const importNewPlaylistName = document.getElementById('importNewPlaylistName');

  function refreshImportDestinations() {
    if (!importDestinationSelect) return;
    const options = library.getPlaylists().map(pl =>
      `<option value="${escapeHtml(pl.id)}">Adicionar a ${escapeHtml(pl.name)} (${pl.tracks.length} músicas)</option>`);
    importDestinationSelect.innerHTML = '<option value="new">Criar nova playlist</option>' + options.join('');
    importDestinationSelect.value = 'new';
    if (importNewPlaylistName) importNewPlaylistName.style.display = 'block';
  }
  if (importDestinationSelect) importDestinationSelect.addEventListener('change', () => {
    if (importNewPlaylistName) importNewPlaylistName.style.display = importDestinationSelect.value === 'new' ? 'block' : 'none';
  });

  window.openImportPlaylistModal = function() {
    if (importModal) {
      if (importUrlInput) importUrlInput.value = '';
      if (importNewPlaylistName) importNewPlaylistName.value = '';
      refreshImportDestinations();
      if (importLoadingState) importLoadingState.style.display = 'none';
      if (btnConfirmImport) btnConfirmImport.disabled = false;
      importModal.classList.add('open');
      if (importUrlInput) setTimeout(() => importUrlInput.focus(), 100);
    }
  };

  window.closeImportPlaylistModal = function() {
    if (importModal) importModal.classList.remove('open');
  };

  window.executePlaylistImport = async function() {
    const url = importUrlInput ? importUrlInput.value.trim() : '';
    if (!url) {
      alert('Por favor, cole o link da playlist do Spotify ou YouTube Music.');
      return;
    }

    try {
      if (importLoadingState) importLoadingState.style.display = 'block';
      if (importLoadingText) importLoadingText.textContent = 'Conectando à playlist e convertendo faixas...';
      if (btnConfirmImport) btnConfirmImport.disabled = true;

      const imported = await api.importPlaylist(url);

      if (!imported || !Array.isArray(imported.tracks) || !imported.tracks.length) {
        throw new Error('Nenhuma faixa foi encontrada. Verifique se a playlist é pública.');
      }
      const existingCopy = library.getPlaylists().find(pl => imported.tracks.every(t =>
        t.videoId && pl.tracks.some(saved => saved.videoId === t.videoId)));
      if (existingCopy) {
        window.closeImportPlaylistModal();
        window.openPlaylistDetail(existingCopy.id);
        alert('Esta playlist já foi importada e não possui músicas novas.');
        return;
      }
      const destinationId = importDestinationSelect?.value || 'new';
      let destination = destinationId === 'new' ? null : library.getPlaylist(destinationId);
      if (!destination) {
        destination = library.createPlaylist(importNewPlaylistName?.value.trim() || imported.name || 'Playlist importada', imported.description || '');
      }
      if (!destination) throw new Error('Não foi possível criar a playlist.');
      let count = 0;
      for (const track of imported.tracks) {
        if (library.addTrackToPlaylist(destination.id, track)) count++;
      }
      window.closeImportPlaylistModal();
      window.openPlaylistDetail(destination.id);
      alert(count ? `${count} músicas adicionadas a ${destination.name}.` : 'Essas músicas já estavam na playlist.');
    } catch (err) {
      alert(`Falha ao clonar playlist: ${err.message}`);
    } finally {
      if (importLoadingState) importLoadingState.style.display = 'none';
      if (btnConfirmImport) btnConfirmImport.disabled = false;
    }
  };

  // ──────────────────────────────────────────────────────────
  // Helpers
  // ──────────────────────────────────────────────────────────

  function formatTime(seconds) {
    const num = Number(seconds);
    if (!Number.isFinite(num) || num <= 0) return '0:00';
    const total = Math.floor(num);
    if (total >= 3600) {
      const h = Math.floor(total / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
    }
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function formatTrackDuration(track, fallback = '--:--') {
    if (!track) return fallback;
    const secs = Number(track.duration);
    if (Number.isFinite(secs) && secs > 0) {
      return formatTime(secs);
    }
    const str = String(track.durationStr || '').trim();
    if (str && str !== '0:00' && str !== '00:00') {
      return str;
    }
    return fallback;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function escapeJsSingle(str) {
    if (!str) return '';
    return escapeHtml(String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n'));
  }

  // ──────────────────────────────────────────────────────────
  // Boot & Initialization
  // ──────────────────────────────────────────────────────────

  document.addEventListener('DOMContentLoaded', () => {
    updateMuteButtonsUI({ muted: player.isMuted, volume: player.audio.volume });
    updateStageModeUI();
    updateHomeFilterVisibility();
    renderSidebarPlaylists();
    switchView('home');
    loadDashboard();
  });

})();