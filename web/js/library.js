/**
 * KMUSIC 2.0 — Library & Persistence Engine
 * Complete local storage management for liked songs, playlists, history, and followed artists.
 */

class KmusicLibrary {
  constructor() {
    this.STORAGE_KEYS = {
      LIKED: 'kmusic_liked_v2',
      DISLIKED: 'kmusic_disliked_v2',
      PLAYLISTS: 'kmusic_playlists_v2',
      HISTORY: 'kmusic_history_v2',
      SEARCHES: 'kmusic_recent_searches_v2',
      FOLLOWED: 'kmusic_followed_artists_v2'
    };

    this.likedTracks = this.load(this.STORAGE_KEYS.LIKED, []);
    this.dislikedTracks = this.load(this.STORAGE_KEYS.DISLIKED, []);
    this.playlists = this.load(this.STORAGE_KEYS.PLAYLISTS, []);
    this.history = this.load(this.STORAGE_KEYS.HISTORY, []);
    this.recentSearches = this.load(this.STORAGE_KEYS.SEARCHES, []);
    this.followedArtists = this.load(this.STORAGE_KEYS.FOLLOWED, []);

    this.listeners = new Set();
    this.accountMode = false;
  }

  load(key, fallback) {
    try {
      const data = localStorage.getItem(key);
      return data ? JSON.parse(data) : fallback;
    } catch {
      return fallback;
    }
  }

  save(key, data) {
    try {
      if (!this.accountMode) localStorage.setItem(key, JSON.stringify(data));
      this.emit('change', { key, data });
    } catch (e) {
      console.warn('LocalStorage error:', e);
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(type, payload) {
    this.listeners.forEach((fn) => {
      try { fn(type, payload); } catch (e) { console.error(e); }
    });
  }

  applyAccountLibrary(data) {
    this.accountMode = true;
    this.playlists = Array.isArray(data.playlists) ? data.playlists : [];
    this.likedTracks = Array.isArray(data.likedTracks) ? data.likedTracks : [];
    this.dislikedTracks = Array.isArray(data.dislikedTracks) ? data.dislikedTracks : [];
    this.history = Array.isArray(data.history) ? data.history : [];
    this.recentSearches = Array.isArray(data.recentSearches) ? data.recentSearches : [];
    this.followedArtists = Array.isArray(data.followedArtists) ? data.followedArtists : [];
    this.emit('loaded', {});
  }

  accountSnapshot() {
    return { playlists: this.playlists, likedTracks: this.likedTracks,
      likedTrackIds: this.likedTracks.map(track => String(track.videoId || track.id || '')),
      history: this.history, recentSearches: this.recentSearches,
      followedArtists: this.followedArtists };
  }

  // ─── Liked Tracks ────────────────────────────────────
  isLiked(videoId) {
    return this.likedTracks.some((t) => t.videoId === videoId);
  }

  // Compatibility with the web controller's public method names.
  isTrackLiked(videoId) { return this.isLiked(videoId); }
  toggleLikeTrack(track) { return this.toggleLike(track); }
  isTrackDisliked(videoId) { return this.isDisliked(videoId); }
  toggleDislikeTrack(track) { return this.toggleDislike(track); }
  isArtistFollowed(artistId) { return this.isFollowing(artistId); }
  toggleFollowArtist(artist) { return this.toggleFollow(artist); }
  getFollowedArtists() { return this.followedArtists; }

  toggleLike(track) {
    if (!track || !track.videoId) return false;
    const idx = this.likedTracks.findIndex((t) => t.videoId === track.videoId);
    let state = false;
    if (idx >= 0) {
      this.likedTracks.splice(idx, 1);
      state = false;
    } else {
      this.likedTracks.unshift({ ...track, addedAt: Date.now() });
      state = true;
    }
    this.save(this.STORAGE_KEYS.LIKED, this.likedTracks);
    return state;
  }

  isDisliked(videoId) {
    return this.dislikedTracks.some((t) => t.videoId === videoId);
  }

  toggleDislike(track) {
    if (!track || !track.videoId) return false;
    const idx = this.dislikedTracks.findIndex((t) => t.videoId === track.videoId);
    let state = false;
    if (idx >= 0) {
      this.dislikedTracks.splice(idx, 1);
      state = false;
    } else {
      this.dislikedTracks.unshift({ ...track, dislikedAt: Date.now() });
      state = true;
      // A track shouldn't be both liked and disliked.
      this.likedTracks = this.likedTracks.filter((t) => t.videoId !== track.videoId);
      this.save(this.STORAGE_KEYS.LIKED, this.likedTracks);
    }
    this.save(this.STORAGE_KEYS.DISLIKED, this.dislikedTracks);
    return state;
  }

  getLikedTracks() {
    return this.likedTracks;
  }

  // ─── Playlists Management ────────────────────────────
  createPlaylist(name, description = '') {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const newPlaylist = {
      id: `pl_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      name: trimmed,
      description: description.trim(),
      createdAt: Date.now(),
      tracks: []
    };
    this.playlists.unshift(newPlaylist);
    this.save(this.STORAGE_KEYS.PLAYLISTS, this.playlists);
    return newPlaylist;
  }

  renamePlaylist(playlistId, name) {
    const playlist = this.getPlaylist(playlistId);
    const clean = String(name || '').trim();
    if (!playlist || !clean) return false;
    playlist.name = clean.slice(0, 90);
    this.save(this.STORAGE_KEYS.PLAYLISTS, this.playlists);
    return true;
  }

  deletePlaylist(playlistId) {
    this.playlists = this.playlists.filter((p) => p.id !== playlistId);
    this.save(this.STORAGE_KEYS.PLAYLISTS, this.playlists);
  }

  addTrackToPlaylist(playlistId, track) {
    const pl = this.playlists.find((p) => p.id === playlistId);
    if (!pl) return false;
    if (!pl.tracks.some((t) => t.videoId === track.videoId)) {
      pl.tracks.push({ ...track, addedAt: Date.now() });
      this.save(this.STORAGE_KEYS.PLAYLISTS, this.playlists);
      return true;
    }
    return false;
  }

  removeTrackFromPlaylist(playlistId, videoId) {
    const pl = this.playlists.find((p) => p.id === playlistId);
    if (!pl) return false;
    pl.tracks = pl.tracks.filter((t) => t.videoId !== videoId);
    this.save(this.STORAGE_KEYS.PLAYLISTS, this.playlists);
    return true;
  }

  getPlaylists() {
    return this.playlists;
  }

  getPlaylist(playlistId) {
    return this.playlists.find((p) => p.id === playlistId) || null;
  }

  // ─── Real Playback History ───────────────────────────
  recordHistory(track) {
    if (!track || !track.videoId) return;
    // Remove if already present in recent slots to avoid duplicates
    this.history = this.history.filter((t) => t.videoId !== track.videoId);
    this.history.unshift({
      ...track,
      playedAt: Date.now()
    });
    // Keep last 100 played songs
    if (this.history.length > 100) {
      this.history = this.history.slice(0, 100);
    }
    this.save(this.STORAGE_KEYS.HISTORY, this.history);
  }

  getHistory() {
    return this.history;
  }

  clearHistory() {
    this.history = [];
    this.save(this.STORAGE_KEYS.HISTORY, this.history);
  }

  // ─── Followed Artists ────────────────────────────────
  isFollowing(artistId) {
    return this.followedArtists.some((a) => a.id === artistId);
  }

  toggleFollow(artist) {
    if (!artist || !artist.id) return false;
    const idx = this.followedArtists.findIndex((a) => a.id === artist.id);
    let state = false;
    if (idx >= 0) {
      this.followedArtists.splice(idx, 1);
      state = false;
    } else {
      this.followedArtists.push(artist);
      state = true;
    }
    this.save(this.STORAGE_KEYS.FOLLOWED, this.followedArtists);
    return state;
  }

  // ─── Recent Searches ─────────────────────────────────
  addRecentSearch(term) {
    const clean = term.trim();
    // Single-character queries are noise: they produce a useless chip and a
    // low-signal search. Keep only meaningful terms in the recent list.
    if (clean.length < 2) return;
    this.recentSearches = this.recentSearches.filter((s) => s.toLowerCase() !== clean.toLowerCase());
    this.recentSearches.unshift(clean);
    if (this.recentSearches.length > 12) {
      this.recentSearches = this.recentSearches.slice(0, 12);
    }
    this.save(this.STORAGE_KEYS.SEARCHES, this.recentSearches);
  }

  getRecentSearches() {
    return this.recentSearches;
  }
}

window.kmusicLibrary = new KmusicLibrary();
