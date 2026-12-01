/**
 * KMUSIC 2.0 - API Client
 * Network services with in-memory caching, video lookup, and personalized recommendations.
 */

class KmusicApiClient {
  constructor() {
    this.cache = new Map();
    this.activeSearchAbort = null;
  }

  async getCharts() {
    if (this.cache.has('__charts__')) {
      return this.cache.get('__charts__');
    }
    try {
      const stored = localStorage.getItem('__kmusic_charts_cache__');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.tracks && parsed.tracks.length) {
          this.cache.set('__charts__', parsed);
          fetch('/api/charts').then(r => r.json()).then(fresh => {
            if (fresh && fresh.tracks && fresh.tracks.length) {
              this.cache.set('__charts__', fresh);
              localStorage.setItem('__kmusic_charts_cache__', JSON.stringify(fresh));
            }
          }).catch(() => {});
          return parsed;
        }
      }
    } catch {}

    const res = await fetch('/api/charts');
    if (!res.ok) throw new Error('Falha ao carregar paradas');
    const data = await res.json();
    if (!Array.isArray(data.tracks) || !data.tracks.length) {
      // Charts endpoint may be backed by a catalog with no mainstream hits.
      // Fall back to the multi-provider search so the home feed isn't blank.
      const searched = await this.search('music hits', 'songs', 30) || { tracks: [] };
      const tracks = Array.isArray(searched.tracks) ? searched.tracks : [];
      if (!tracks.length) return { tracks: [], artists: [], count: 0 };
      const seen = new Set();
      const artists = [];
      for (const track of tracks) {
        const name = String(track.artist || '').trim();
        if (!name || name === 'Artista Desconhecido' || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        artists.push({
          id: `ia-artist-${name.toLowerCase().replace(/\s+/g, '-')}`,
          name, avatar: track.artwork || '', type: 'artist'
        });
        if (artists.length >= 6) break;
      }
      const fallback = { tracks, artists, count: tracks.length };
      this.cache.set('__charts__', fallback);
      return fallback;
    }
    this.cache.set('__charts__', data);
    try {
      localStorage.setItem('__kmusic_charts_cache__', JSON.stringify(data));
    } catch {}
    return data;
  }

  async search(query, filter = 'songs', limit = 25) {
    const q = query.trim().toLowerCase();
    if (!q) return { tracks: [], artists: [] };

    const cacheKey = `search_${q}_${filter}`;
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey);
    }

    if (this.activeSearchAbort) {
      this.activeSearchAbort.abort();
    }
    this.activeSearchAbort = new AbortController();

    try {
      const url = `/api/search?q=${encodeURIComponent(q)}&filter=${filter}&limit=${limit}`;
      const res = await fetch(url, { signal: this.activeSearchAbort.signal });
      if (!res.ok) throw new Error('Erro na busca');
      const data = await res.json();
      this.cache.set(cacheKey, data);
      return data;
    } catch (err) {
      if (err.name === 'AbortError') return null;
      throw err;
    }
  }

  async getArtist(artistIdOrName) {
    const key = `artist_${artistIdOrName.toLowerCase()}`;
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }
    const res = await fetch(`/api/artist/${encodeURIComponent(artistIdOrName)}`);
    if (!res.ok) throw new Error('Artista não encontrado');
    const data = await res.json();
    this.cache.set(key, data);
    return data;
  }

  async getMusicVideo(track, signal) {
    if (!track || !track.title || !track.artist) {
      return { videoId: null, reason: 'Selecione uma música primeiro.' };
    }
    const key = `mv_${(track.videoId || '').toLowerCase()}_${track.title.toLowerCase()}_${track.artist.toLowerCase()}`;
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }
    const params = new URLSearchParams({
      videoId: track.videoId || '',
      title: track.title || '',
      artist: track.artist || '',
      duration: String(track.duration || 0),
    });
    const res = await fetch(`/api/music-video?${params.toString()}`, { signal });
    if (!res.ok) throw new Error('Consulta de clipe indisponível');
    const data = await res.json();
    if (data && data.videoId) {
      this.cache.set(key, data);
    }
    return data;
  }

  async getRecommendations({ seeds = [], followedArtists = [], excludeVideoIds = [], focusArtist = '', unheardOnly = true, forceRefresh = false } = {}) {
    const sig = JSON.stringify({
      s: seeds.slice(0, 6).map(t => t.videoId),
      f: focusArtist.toLowerCase(),
      u: Boolean(unheardOnly),
      ex: excludeVideoIds.length,
    });
    const cacheKey = `recs_${sig}`;
    if (!forceRefresh && this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey);
    }
    const res = await fetch('/api/recommendations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seeds: seeds.slice(0, 6).map(t => ({
          videoId: t.videoId,
          title: t.title || '',
          artist: t.artist || '',
        })),
        followedArtists: followedArtists.slice(0, 6),
        excludeVideoIds,
        focusArtist,
        unheardOnly,
      }),
    });
    if (res.status === 404) {
      const fallbackData = await this._fallbackClientRecommendations({
        seeds, followedArtists, excludeVideoIds, focusArtist, unheardOnly,
      });
      this.cache.set(cacheKey, fallbackData);
      return fallbackData;
    }
    if (!res.ok) throw new Error('Falha ao gerar recomendações');
    const data = await res.json();
    // The server only queries the free catalog (Jamendo). Mainstream artists
    // in the user's history produce zero candidates there, so fall back to the
    // multi-provider search instead of showing an empty recommendation panel.
    if (!data || !Array.isArray(data.tracks) || data.tracks.length === 0) {
      const fallbackData = await this._fallbackClientRecommendations({
        seeds, followedArtists, excludeVideoIds, focusArtist, unheardOnly,
      });
      this.cache.set(cacheKey, fallbackData);
      return fallbackData;
    }
    this.cache.set(cacheKey, data);
    return data;
  }

  async _fallbackClientRecommendations({ seeds = [], followedArtists = [], excludeVideoIds = [], focusArtist = '', unheardOnly = true }) {
    const seedArtists = [];
    const seenArt = new Set();
    seeds.forEach(s => {
      const primary = String(s.artist || '').split(',')[0].split('&')[0].trim();
      if (primary && !seenArt.has(primary.toLowerCase()) && primary.toLowerCase() !== 'desconhecido') {
        seenArt.add(primary.toLowerCase());
        seedArtists.push(primary);
      }
    });
    followedArtists.forEach(fa => {
      const name = String(fa?.name || fa || '').trim();
      if (name && !seenArt.has(name.toLowerCase())) {
        seenArt.add(name.toLowerCase());
        seedArtists.push(name);
      }
    });
    const topArtists = seedArtists.slice(0, 5);
    const activeSeeds = focusArtist
      ? seeds.filter(s => String(s.artist || '').toLowerCase().includes(focusArtist.toLowerCase()))
      : seeds;
    const queries = (activeSeeds.length ? activeSeeds : [{ title: focusArtist, artist: focusArtist }])
      .slice(0, 4)
      .map(s => ({
        q: `${String(s.artist || '').split(',')[0].trim()} mix`,
        artistOnly: String(s.artist || '').split(',')[0].trim(),
        seedTitle: s.title || s.artist || '',
        seedVid: s.videoId || '',
      }))
      .filter(item => item.artistOnly);

    const excludeSet = new Set(excludeVideoIds);
    seeds.forEach(s => { if (s.videoId) excludeSet.add(s.videoId); });

    const batches = await Promise.all(queries.map(async (item) => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(item.artistOnly)}&filter=songs&limit=12`);
        if (!res.ok) return [];
        const json = await res.json();
        return (json.tracks || []).map(tr => ({
          ...tr,
          recommendReason: item.seedVid ? `Porque você ouviu ${item.seedTitle}` : `No universo de ${item.artistOnly}`,
          seedArtist: item.artistOnly,
        }));
      } catch {
        return [];
      }
    }));

    const seenIds = new Set();
    const perArtistCount = {};
    const maxPerArtist = focusArtist ? 8 : 3;
    const merged = [];
    const maxLen = Math.max(0, ...batches.map(b => b.length));
    for (let idx = 0; idx < maxLen; idx++) {
      for (const batch of batches) {
        const tr = batch[idx];
        if (!tr || !tr.videoId || seenIds.has(tr.videoId)) continue;
        if (unheardOnly && excludeSet.has(tr.videoId)) continue;
        const artKey = String(tr.artist || '').split(',')[0].trim().toLowerCase();
        const cnt = perArtistCount[artKey] || 0;
        if (cnt >= maxPerArtist) continue;
        perArtistCount[artKey] = cnt + 1;
        seenIds.add(tr.videoId);
        merged.push(tr);
        if (merged.length >= 24) break;
      }
      if (merged.length >= 24) break;
    }

    return {
      tracks: merged,
      seedArtists: topArtists,
      count: merged.length,
      empty: merged.length === 0,
    };
  }

  async getLyrics(videoId, track = {}) {
    const params = new URLSearchParams({
      title: track.title || '', artist: track.artist || '', duration: String(track.duration || 0)
    });
    try {
      const res = await fetch(`/api/lyrics/${encodeURIComponent(videoId)}?${params}`);
      if (!res.ok) return { lyrics: '', syncedLyrics: '', error: `HTTP ${res.status}` };
      return await res.json();
    } catch {
      return { lyrics: '', syncedLyrics: '', error: 'Falha ao carregar letra' };
    }
  }

  async getNetworkInfo() {
    const res = await fetch('/api/network-info');
    if (!res.ok) return { localIp: '127.0.0.1', networkUrl: window.location.origin };
    return await res.json();
  }

  async importPlaylist(url) {
    const res = await fetch('/api/import-playlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error || 'Erro ao importar playlist');
    }
    return data.playlist;
  }

  prefetchTrack(videoId) {
    if (!videoId) return;
    fetch(`/api/prefetch/${videoId}`).catch(() => {});
  }

  async audioReady(videoId) {
    try {
      const res = await fetch(`/api/audio_ready/${encodeURIComponent(videoId)}`, { cache: 'no-store' });
      if (!res.ok) return { ready: false };
      return await res.json();
    } catch {
      return { ready: false };
    }
  }

  /**
   * The backend downloads each track to disk before serving it. Pointing an
   * <audio> element at a cold endpoint makes Android WebView abort the request
   * during the silent download window, so wait for the "ready" flag first.
   */
  async waitForAudioReady(videoId, { timeoutMs = 12000, intervalMs = 200, isCurrent = () => true, onTick = null } = {}) {
    const deadline = Date.now() + timeoutMs;
    let attempt = 0;
    while (Date.now() < deadline) {
      if (!isCurrent()) return { ready: false, cancelled: true };
      const state = await this.audioReady(videoId);
      if (state && state.ready) return { ready: true };
      if (state && state.blocked) {
        // Retrying cannot help: the source refused the extraction outright.
        return { ready: false, blocked: true, message: state.message || 'O YouTube bloqueou a extração deste áudio.' };
      }
      attempt += 1;
      if (typeof onTick === 'function') {
        try { onTick(attempt, state); } catch { /* noop */ }
      }
      if (!isCurrent()) return { ready: false, cancelled: true };
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    return { ready: false };
  }
}

window.kmusicApi = new KmusicApiClient();
