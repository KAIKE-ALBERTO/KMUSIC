/**
 * KMUSIC 2.0 - Audio Playback Engine
 * Queue management, MediaSession integration, mute/volume events, shuffle, repeat, and seek.
 */

// 1x1 silent WAV used to unlock media playback on the first user gesture.
// Android WebView and iOS Safari block media play() until the document has an
// activation; priming once keeps every later transition working.
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

class KmusicAudioPlayer {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.volume = 0.9;
    this.audio.setAttribute('playsinline', '');
    this.audio.setAttribute('webkit-playsinline', '');
    this.lastVolume = 0.9;

    this.playlist = [];
    this.currentIndex = -1;
    this.currentTrack = null;

    this.isShuffle = false;
    this.repeatMode = 'off'; // 'off' | 'all' | 'one'
    this.historyLogged = false;

    this.unlocked = false;
    this.pendingGesturePlay = false;
    this.retryCount = 0;
    this.loadToken = 0;
    this.stallTimer = null;
    this.lastFailureToken = -1;
    this.lastFailureAt = 0;

    this.listeners = new Set();
    this.setupAudioEvents();
    this.setupMediaSession();
    this.setupGestureUnlock();
    this.storageKey = null;
    this.pendingSeek = null;
    this.lastSavedAt = 0;
    window.addEventListener?.('pagehide', () => this.savePlayback());
    this.subscribe((event) => {
      if (event === 'timeupdate' && Date.now() - this.lastSavedAt < 3000) return;
      if (['timeupdate', 'trackchange', 'queuechange', 'playstate', 'seek', 'mutechange', 'shufflechange', 'repeatchange'].includes(event)) this.savePlayback();
    });
  }

  /**
   * Maps a native transport control action (from Electron main -> preload ->
   * page) to the player transport: play/pause, next, prev, stop, shuffle,
   * repeat, mute, volume, like/dislike.
   */
  handleMediaControlAction(action) {
    if (typeof action !== 'string') return false;

    switch (action) {
      case 'play':
        this.play();
        return true;
      case 'pause':
        this.pause();
        return true;
      case 'playPause':
        this.togglePlay();
        return true;
      case 'next':
        this.next();
        return true;
      case 'prev':
        this.prev();
        return true;
      case 'stop':
        this.stop();
        return true;
      case 'shuffle':
        this.toggleShuffle();
        return true;
      case 'repeat':
        this.cycleRepeatMode();
        return true;
      case 'mute':
        this.toggleMute();
        return true;
      case 'volumeUp':
        this.setVolume((Number(this.audio.volume) || 0) + 0.05);
        return true;
      case 'volumeDown':
        this.setVolume(Math.max(0, (Number(this.audio.volume) || 0) - 0.05));
        return true;
      case 'like':
      case 'dislike': {
        const track = this.currentTrack;
        if (!track) return false;
        if (action === 'like') {
          // The like toggle lives in the web controller (library + dock UI).
          document.querySelector('#dockLikeBtn')?.click();
        } else {
          window.kmusicLibrary?.toggleDislikeTrack?.(track);
        }
        return true;
      }
      default:
        return false;
    }
  }

  /**
   * Prime the media element on the first real interaction so later JS-driven
   * play() calls are not rejected with NotAllowedError inside a WebView.
   */
  setupGestureUnlock() {
    const unlock = () => {
      this.unlocked = true;
      try {
        const probe = new Audio(SILENT_WAV);
        probe.volume = 0.01;
        const priming = probe.play();
        if (priming && typeof priming.catch === 'function') priming.catch(() => {});
        setTimeout(() => {
          try { probe.pause(); probe.removeAttribute('src'); } catch { /* noop */ }
        }, 150);
      } catch { /* noop */ }

      if (this.pendingGesturePlay) {
        this.pendingGesturePlay = false;
        if (this.currentTrack) this.startStream(this.currentTrack, this.loadToken);
        else if (this.playlist.length) this.playIndex(0);
      }
      ['pointerdown', 'touchstart', 'click', 'keydown'].forEach((type) => {
        document.removeEventListener(type, unlock, true);
      });
    };
    ['pointerdown', 'touchstart', 'click', 'keydown'].forEach((type) => {
      document.addEventListener(type, unlock, { capture: true, passive: true });
    });
  }


  savePlayback() {
    if (this.roomGuest || !this.storageKey || !this.currentTrack) return;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({
        version: 1, queue: this.playlist.slice(0, 500), track: this.currentTrack,
        position: this.pendingSeek ?? this.audio.currentTime,
        volume: this.audio.volume, muted: this.audio.muted,
        shuffle: this.isShuffle, repeat: this.repeatMode
      }));
      this.lastSavedAt = Date.now();
    } catch { /* Playback remains available when storage is full or disabled. */ }
  }

  restorePlayback(userId) {
    this.savePlayback();
    this.storageKey = null;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.playlist = []; this.currentIndex = -1; this.currentTrack = null;
    this.pendingSeek = null;
    if (userId == null) return;
    this.storageKey = 'kmusic_playback_v1_' + String(userId);
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || 'null');
      const valid = track => track && typeof track.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(track.videoId);
      if (!saved || saved.version !== 1 || !valid(saved.track)) return;
      this.playlist = (Array.isArray(saved.queue) ? saved.queue : []).filter(valid).slice(0, 500);
      this.currentIndex = this.playlist.findIndex(t => t.videoId === saved.track.videoId);
      if (this.currentIndex < 0) { this.playlist.unshift(saved.track); this.currentIndex = 0; }
      this.currentTrack = this.playlist[this.currentIndex];
      this.pendingSeek = Math.max(0, Math.min(86400, Number(saved.position) || 0));
      this.audio.volume = Math.max(0, Math.min(1, Number(saved.volume) || 0));
      this.audio.muted = Boolean(saved.muted);
      this.isShuffle = Boolean(saved.shuffle);
      this.repeatMode = ['off', 'all', 'one'].includes(saved.repeat) ? saved.repeat : 'off';
      // Do not attach the source yet: a cold <audio src> keeps a request open
      // while the backend caches the track. Warm the cache and attach on play.
      if (this.currentTrack && window.kmusicApi?.prefetchTrack) {
        window.kmusicApi.prefetchTrack(this.currentTrack.videoId);
      }
      this.updateMediaSessionMetadata(this.currentTrack);
      this.emit('trackchange', this.currentTrack);
      this.emit('queuechange', this.playlist);
      this.emit('playstate', false);
      this.emit('timeupdate', {currentTime: this.pendingSeek || 0, duration: this.getDuration(), progress: this.getDuration() ? (this.pendingSeek || 0) / this.getDuration() * 100 : 0});
    } catch { /* Ignore a damaged saved session. */ }
  }

  setupAudioEvents() {
    this.audio.addEventListener('timeupdate', () => {
      const duration = this.getDuration();
      this.emit('timeupdate', {
        currentTime: this.audio.currentTime,
        duration,
        progress: duration ? (this.audio.currentTime / duration) * 100 : 0
      });

      // Log to history after 5 seconds of actual playback
      if (!this.historyLogged && this.audio.currentTime > 5 && this.currentTrack) {
        this.historyLogged = true;
        if (window.kmusicLibrary) {
          const enriched = duration > 0 && !this.currentTrack.duration
            ? { ...this.currentTrack, duration: Math.round(duration) }
            : this.currentTrack;
          window.kmusicLibrary.recordHistory(enriched);
        }
      }

      this.updateMediaSessionPositionState();
    });

    const metadataChanged = () => {
      const realDur = Number(this.audio.duration);
      if (this.pendingSeek !== null && Number.isFinite(realDur) && realDur > 0) {
        const target = Math.min(this.pendingSeek, Math.max(0, realDur - 0.1));
        this.pendingSeek = null;
        this.audio.currentTime = target;
      }
      if (this.currentTrack && Number.isFinite(realDur) && realDur > 0 && !this.currentTrack.duration) {
        this.currentTrack.duration = Math.round(realDur);
      }
      this.emitTiming();
    };
    this.audio.addEventListener('loadedmetadata', () => { metadataChanged(); this.syncRoomPosition(true); });
    this.audio.addEventListener('durationchange', metadataChanged);
    this.audio.addEventListener('seeked', () => {
      this.emitTiming();
      this.emit('seek', this.audio.currentTime);
      this.updateMediaSessionPositionState();
    });
    this.audio.addEventListener('volumechange', () => {
      this.emit('mutechange', {
        muted: this.isMuted,
        volume: this.audio.volume,
      });
    });
    this.audio.addEventListener('playing', () => {
      // Telemetria de Time-to-First-Audio (sem dados pessoais).
      if (this._ttfaStart) {
        const ms = Math.round(performance.now() - this._ttfaStart);
        this._ttfaStart = null;
        try {
          navigator.sendBeacon?.('/api/ttfa', new Blob([String(ms)], {type:'text/plain'}));
        } catch (_) {}
        console.info('[KMUSIC] TTFA', ms, 'ms');
      }
      this.clearStallTimer();
      this.retryCount = 0;
      this.emit('buffering', false);
    });
    this.audio.addEventListener('canplay', () => this.clearStallTimer());
    this.audio.addEventListener('waiting', () => this.emit('buffering', true));
    this.audio.addEventListener('stalled', () => this.emit('buffering', true));

    this.audio.addEventListener('play', () => {
      this.emit('playstate', true);
      if ('mediaSession' in navigator) {
        try { navigator.mediaSession.playbackState = 'playing'; } catch {}
        this.updateMediaSessionPositionState();
      }
    });
    this.audio.addEventListener('pause', () => {
      this.emit('playstate', false);
      if ('mediaSession' in navigator) {
        try { navigator.mediaSession.playbackState = 'paused'; } catch {}
        this.updateMediaSessionPositionState();
      }
    });
    this.audio.addEventListener('ended', () => this.handleTrackEnded());
    this.audio.addEventListener('error', (e) => {
      console.warn('Playback error:', this.audio.error || e);
      this.handlePlayFailure(this.audio.error || e, this.currentTrack, this.loadToken);
    });
  }

  clearStallTimer() {
    if (this.stallTimer) {
      clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
  }

  /**
   * Android WebView aborts media requests that stay silent for too long. If the
   * element has not produced frames shortly after being asked to play, force a
   * retry instead of hanging forever on a cold backend extraction.
   */
  armStallTimer(track, token) {
    this.clearStallTimer();
    // The source is only attached once the backend reports the track on disk, so
    // serving should start almost immediately; anything silent past this window
    // means the request is stuck.
    this.stallTimer = setTimeout(() => {
      if (token !== this.loadToken) return;
      if (!this.audio.paused || this.audio.readyState >= 3) return;
      console.warn('Playback stalled, retrying stream');
      this.handlePlayFailure(new Error('stalled'), track, token);
    }, 20000);
  }

  handlePlayFailure(err, track, token) {
    if (token !== this.loadToken) return;

    // Both the media `error` event and the rejected play() promise report the
    // same failure; only react once per attempt.
    const now = Date.now();
    if (this.lastFailureToken === token && now - this.lastFailureAt < 600) return;
    this.lastFailureToken = token;
    this.lastFailureAt = now;

    const name = err && err.name ? err.name : '';
    this.emit('buffering', false);

    if (name === 'NotAllowedError') {
      this.pendingGesturePlay = true;
      this.emit('gesturerequired', true);
      return;
    }

    if (!track) return;

    if (this.retryCount < 3) {
      this.retryCount += 1;
      const attempt = this.retryCount;
      this.emit('retrying', err);
      setTimeout(() => {
        if (token !== this.loadToken) return;
        this.startStream(track, token);
      }, 500 * attempt);
      return;
    }

    this.emit('error', err);
  }

  get isMuted() {
    return Boolean(this.audio.muted || this.audio.volume === 0);
  }

  getDuration() {
    const duration = Number(this.audio.duration);
    return Number.isFinite(duration) && duration > 0 ? duration : Math.max(0, Number(this.currentTrack?.duration) || 0);
  }

  emitTiming() {
    const currentTime = Math.max(0, Number(this.audio.currentTime) || 0);
    const duration = this.getDuration();
    this.emit('timeupdate', { currentTime, duration, progress: duration ? (currentTime / duration) * 100 : 0 });
  }

  setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => this.play());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => this.prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.next());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details?.seekTime === 'number') this.seek(details.seekTime);
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        this.seek(Math.max(0, this.audio.currentTime - ((details && details.seekOffset) || 10)));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        this.seek(Math.min(this.getDuration(), this.audio.currentTime + ((details && details.seekOffset) || 10)));
      });
      navigator.mediaSession.setActionHandler('stop', () => this.stop());
    } catch {
      // Some handlers may be unsupported on this platform.
    }
  }

  updateMediaSessionPositionState() {
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
    try {
      const duration = this.getDuration();
      if (!(duration > 0) || !Number.isFinite(duration)) return;
      const position = Math.max(0, Math.min(Number(this.audio.currentTime) || 0, duration));
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this.audio.playbackRate || 1,
        position
      });
    } catch {
      // Position state is best-effort.
    }
  }

  updateMediaSessionMetadata(track) {
    if (!('mediaSession' in navigator) || !track) return;
    try {
      const metadata = {
        title: track.title || 'KMUSIC',
        artist: track.artist || 'KMUSIC',
        album: track.album || 'KMUSIC'
      };
      // MediaMetadata rejects an empty/undefined artwork src, which used to
      // abort playTrack() for deep-linked/minimal track objects.
      const artwork = track.artwork && /^(https?:\/\/|\/(?!\/))/.test(track.artwork)
        ? track.artwork : '/assets/icon-512.png';
      if (window.location?.href) {
        metadata.artwork = [{ src: new URL(artwork, window.location.href).href }];
      }
      navigator.mediaSession.metadata = new MediaMetadata(metadata);
    } catch {
      // Malformed metadata must never break playback.
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event, data, extra) {
    this.listeners.forEach((fn) => {
      try { fn(event, data, extra); } catch (e) { console.error(e); }
    });
  }

  on(name, callback) {
    const events = {
      trackChange: 'trackchange',
      play: 'playstate',
      pause: 'playstate',
      timeUpdate: 'timeupdate',
      muteChange: 'mutechange',
      seek: 'seek',
    };
    return this.subscribe((event, data) => {
      if (event !== (events[name] || name)) return;
      if (name === 'play' && data !== true) return;
      if (name === 'pause' && data !== false) return;
      callback(data);
    });
  }

  get queue() { return this.playlist; }
  setQueue(tracks, startIndex = 0) { this.loadPlaylist(tracks, startIndex); }
  seekPercent(percent) { this.seekRatio(Math.max(0, Math.min(100, Number(percent) || 0)) / 100); }
  cycleRepeatMode() { return this.cycleRepeat(); }
  jumpToQueueIndex(index) { return this.playIndex(index); }

  clearQueue() {
    if (this.roomGuest && !this.applyingRoom) return;
    if (this.currentTrack) {
      this.playlist = [this.currentTrack];
      this.currentIndex = 0;
    } else {
      this.playlist = [];
      this.currentIndex = -1;
    }
    this.emit('queuechange', this.playlist);
  }

  toggleMute() {
    if (this.isMuted) {
      this.audio.muted = false;
      if (this.audio.volume === 0) {
        this.audio.volume = this.lastVolume > 0.02 ? this.lastVolume : 0.85;
      }
    } else {
      if (this.audio.volume > 0.02) {
        this.lastVolume = this.audio.volume;
      }
      this.audio.muted = true;
    }
    this.emit('mutechange', { muted: this.isMuted, volume: this.audio.volume });
    return this.isMuted;
  }

  loadPlaylist(tracks, startIndex = 0) {
    if (this.roomGuest && !this.applyingRoom) return;
    this.playlist = [...tracks];
    this.emit('queuechange', this.playlist);
    this.playIndex(startIndex);
  }

  playTrack(track) {
    if (this.roomGuest && !this.applyingRoom) return;
    this.playlist = [track];
    this.playIndex(0);
  }

  addToQueue(track) {
    if (this.roomGuest && !this.applyingRoom) return;
    this.playlist.push(track);
    this.emit('queuechange', this.playlist);
  }

  removeFromQueue(index) {
    if (this.roomGuest && !this.applyingRoom) return;
    if (index >= 0 && index < this.playlist.length) {
      this.playlist.splice(index, 1);
      if (this.currentIndex >= this.playlist.length) {
        this.currentIndex = this.playlist.length - 1;
      }
      this.emit('queuechange', this.playlist);
    }
  }

  playIndex(index) {
    if (this.roomGuest && !this.applyingRoom) return;
    if (index < 0 || index >= this.playlist.length) return;
    this._ttfaStart = performance.now();
    this.currentIndex = index;
    const track = this.playlist[index];
    const token = ++this.loadToken;
    this.clearStallTimer();
    this.resetAudioSource();
    this.currentTrack = track;
    this.historyLogged = false;
    this.pendingSeek = null;
    this.retryCount = 0;

    this.updateMediaSessionMetadata(track);
    this.emit('trackchange', track);
    this.emitTiming();
    this.emit('buffering', true);

    // Warm the backend extractor in parallel: the first play of a cold track has
    // to run yt-dlp server-side, and a media element sitting silent for that long
    // is aborted by Android WebView.
    if (window.kmusicApi?.prefetchTrack) window.kmusicApi.prefetchTrack(track.videoId);

    this.startStream(track, token);

    if (index + 1 < this.playlist.length && window.kmusicApi?.prefetchTrack) {
      window.kmusicApi.prefetchTrack(this.playlist[index + 1].videoId);
    }
  }

  startStream(track, token) {
    if (!track || token !== this.loadToken) return;
    this.clearStallTimer();
    this.emit('buffering', true);

    const api = window.kmusicApi;
    if (api && typeof api.waitForAudioReady === 'function') {
      this.emit('preparing', true);
      api.waitForAudioReady(track.videoId, {
        timeoutMs: 9000,
        intervalMs: 200,
        isCurrent: () => token === this.loadToken,
        onTick: (attempt) => {
          if (token === this.loadToken) this.emit('preparing', true, attempt);
        },
      }).then((result) => {
        if (token !== this.loadToken) return;
        this.emit('preparing', false);
        const ready = result && result.ready;
        const blocked = result && result.blocked;
        if (blocked) {
          // YouTube refused this video for the server — don't hammer /stream_audio.
          this.emit('buffering', false);
          this.emit('blocked', result.message || 'Este vídeo está bloqueado pelo YouTube.');
          return;
        }
        if (!ready) console.warn('Audio still preparing after the wait window; attaching anyway');
        this.attachStream(track, token);
      }).catch((err) => {
        // Sem este catch, uma rejeição deixava o player preso em 'preparing'.
        if (token !== this.loadToken) return;
        this.emit('preparing', false);
        this.emit('buffering', false);
        this.handlePlayFailure(err || new Error('Falha ao preparar o áudio'), track, token);
      });
      return;
    }

    this.attachStream(track, token);
  }

  attachStream(track, token) {
    if (!track || token !== this.loadToken) return;
    const suffix = this.retryCount
      ? `?retry=${this.retryCount}&t=${Date.now()}`
      : `?t=${Date.now()}`;
    this.audio.src = `/stream_audio/${encodeURIComponent(track.videoId)}${suffix}`;
    this.audio.load();
    this.emit('buffering', true);
    if (this.roomGuest && !this.roomPlayback?.playing) return;
    this.armStallTimer(track, token);

    const attempt = this.audio.play();
    if (attempt && typeof attempt.catch === 'function') {
      attempt.catch((err) => this.handlePlayFailure(err, track, token));
    }
  }

  togglePlay() {
    if (this.roomGuest && !this.applyingRoom) return;
    if (!this.audio.src) {
      if (this.currentTrack) {
        const token = ++this.loadToken;
        this.startStream(this.currentTrack, token);
        return;
      }
      if (this.playlist.length) this.playIndex(0);
      return;
    }
    if (this.audio.paused) {
      this.play();
    } else {
      this.audio.pause();
    }
  }

  play() {
    if (this.roomGuest && !this.applyingRoom) return;
    if (!this.audio.paused || !this.audio.src) return;
    const track = this.currentTrack;
    const token = this.loadToken;
    const attempt = this.audio.play();
    if (attempt && typeof attempt.catch === 'function') {
      attempt.catch((err) => this.handlePlayFailure(err, track, token));
    }
  }
  pause() {
    if (this.roomGuest && !this.applyingRoom) return;
    if (!this.audio.paused) this.audio.pause();
  }

  setRoomGuest(enabled) {
    if (Boolean(this.roomGuest) === enabled) return;
    if (enabled) this.stop();
    this.roomGuest = enabled;
    this.roomPlayback = null;
  }

  applyRoomPlayback(state, getPosition) {
    if (!this.roomGuest) return;
    const previous = this.roomPlayback;
    this.roomPlayback = { ...state, getPosition };
    this.applyingRoom = true;
    try {
      if (!state.track) {
        if (previous?.track) this.stop();
        return;
      }
      const changed = this.currentTrack?.videoId !== state.track.videoId;
      if (changed || (!this.audio.src && state.playing && !previous?.playing)) {
        this.playTrack({ ...state.track, artwork: '/assets/kmusic-mark.svg' });
      } else if (state.playing && this.audio.src && this.audio.paused && !this.audio.ended) {
        this.play();
      } else if (!state.playing) {
        this.pause();
      }
      this.syncRoomPosition();
    } finally {
      this.applyingRoom = false;
    }
  }

  syncRoomPosition(force = false) {
    const room = this.roomPlayback;
    const duration = this.audio.duration;
    if (!this.roomGuest || !room?.track || room.track.videoId !== this.currentTrack?.videoId ||
        !Number.isFinite(duration) || duration <= 0) return;
    const target = Math.min(Math.max(0, duration - 0.1), Math.max(0, room.getPosition()));
    if (force || Math.abs(this.audio.currentTime - target) > 1.25) this.audio.currentTime = target;
  }

  resetAudioSource() {
    if (!this.audio.src) return;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  stop() {
    if (this.roomGuest && !this.applyingRoom) return;
    this.loadToken += 1;
    this.clearStallTimer();
    this.pendingGesturePlay = false;
    this.resetAudioSource();
    this.emitTiming();
    this.emit('preparing', false);
    this.emit('buffering', false);
    this.emit('stopped');
    return true;
  }

  next() {
    if (this.roomGuest && !this.applyingRoom) return;
    if (this.isShuffle && this.playlist.length > 1) {
      let rand = Math.floor(Math.random() * this.playlist.length);
      while (rand === this.currentIndex) {
        rand = Math.floor(Math.random() * this.playlist.length);
      }
      this.playIndex(rand);
    } else if (this.currentIndex + 1 < this.playlist.length) {
      this.playIndex(this.currentIndex + 1);
    } else if (this.repeatMode === 'all' && this.playlist.length) {
      this.playIndex(0);
    }
  }

  prev() {
    if (this.roomGuest && !this.applyingRoom) return;
    if (this.audio.currentTime > 3) {
      this.seek(0);
    } else if (this.currentIndex > 0) {
      this.playIndex(this.currentIndex - 1);
    }
  }

  seek(seconds) {
    if (this.roomGuest && !this.applyingRoom) return;
    const dur = this.getDuration();
    if (dur > 0) {
      const target = Math.max(0, Math.min(seconds, dur));
      this.audio.currentTime = target;
      this.emit('seek', target);
    }
  }

  seekRatio(ratio) {
    const dur = this.getDuration();
    if (dur > 0) {
      this.seek(ratio * dur);
    }
  }

  setVolume(val) {
    const clean = Math.max(0, Math.min(1, parseFloat(val) || 0));
    this.audio.volume = clean;
    if (clean > 0.02) {
      this.lastVolume = clean;
      if (this.audio.muted) {
        this.audio.muted = false;
      }
    } else if (clean === 0) {
      this.audio.muted = true;
    }
    this.emit('mutechange', { muted: this.isMuted, volume: this.audio.volume });
  }

  toggleShuffle() {
    this.isShuffle = !this.isShuffle;
    this.emit('shufflechange', this.isShuffle);
    return this.isShuffle;
  }

  cycleRepeat() {
    if (this.repeatMode === 'off') this.repeatMode = 'all';
    else if (this.repeatMode === 'all') this.repeatMode = 'one';
    else this.repeatMode = 'off';

    this.emit('repeatchange', this.repeatMode);
    return this.repeatMode;
  }

  handleTrackEnded() {
    if (this.roomGuest && !this.applyingRoom) return;
    if (this.repeatMode === 'one') {
      this.seek(0);
      this.audio.play();
    } else {
      this.next();
    }
  }
}

window.kmusicPlayer = new KmusicAudioPlayer();