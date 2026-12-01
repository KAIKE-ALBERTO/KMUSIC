/* ============================================================================
   KMUSIC — PLAYBACK KEEPALIVE
   ----------------------------------------------------------------------------
   Best-effort screen wake lock while audio is playing. Keeps the WebView
   awake on Android so the <audio> element keeps streaming with the screen
   off / app in background. NOTE: full background playback + media
   notification require a native MediaSession in the APK wrapper (not exposed
   by Median WebView) — this module only does what JS can do.
   ========================================================================== */
(function () {
  'use strict';

  var wakeLock = null;
  var player = null;
  var initialized = false;

  function acquire() {
    if (!('wakeLock' in navigator)) return;
    if (wakeLock) return;
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { /* denied or unsupported — ignore */ });
  }

  function release() {
    if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
  }

  function isPlaying() {
    return !!(player && player.audio && !player.audio.paused && !player.audio.ended);
  }

  function sync() {
    if (isPlaying()) acquire(); else release();
  }

  function init() {
    if (initialized) return;
    initialized = true;
    player = window.kmusicPlayer;
    if (!player || !player.audio) return;
    var a = player.audio;
    a.addEventListener('play', sync);
    a.addEventListener('playing', sync);
    a.addEventListener('pause', sync);
    a.addEventListener('ended', sync);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') sync();
    });
    window.addEventListener('focus', sync);
    sync();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  window.addEventListener('load', init);
})();
