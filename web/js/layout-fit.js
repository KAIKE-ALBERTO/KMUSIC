/* ============================================================================
   KMUSIC — LAYOUT FIT  (runtime device / host calibration)
   ----------------------------------------------------------------------------
   Runs BEFORE stylesheets are applied. Detects:
     1. HOST      -> apk (Median WebView) vs web (real browser)
     2. SIZE      -> xs / compact / regular / large / tablet  (CSS px)
     3. SHAPE     -> short / standard / tall  (height:width ratio)
     4. DENSITY   -> compact / regular / high  (devicePixelRatio)
     5. SAFE-AREA -> real insets; neutralizes Median's inflated 28px top

   It writes data-* attributes on <html> and CSS vars on :root.
   No IDs, handlers or app logic are touched — purely additive.
   ========================================================================== */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;

  /* ---- 1. HOST ----------------------------------------------------------- */
  var ua = navigator.userAgent || '';
  var isMedian = /Median/i.test(ua);
  var looksAndroid = /Android/i.test(ua);
  var looksBrowser = /Chrome/i.test(ua) && /Safari/i.test(ua) && /Mobile/i.test(ua);
  var isAndroidWebView = looksAndroid && !looksBrowser;
  var isAPK = isMedian || (isAndroidWebView && /wv|WebView/i.test(ua));
  var host = isAPK ? 'apk' : 'web';

  /* ---- 2. SIZE (CSS px, shorter side) ------------------------------------ */
  // CSS px from the layout viewport are what media queries see.
  // WebViews scale these (Moto G20 360dp -> ~408 CSS px), so thresholds
  // are calibrated against the rendered viewport, not physical dp.
  var vw = Math.round(Math.min(window.innerWidth || 0, window.innerHeight || 0));
  var size;
  // Thresholds in scaled CSS px (WebView renders ~408px for a 360dp phone).
  if (vw <= 340) size = 'xs';
  else if (vw <= 380) size = 'compact';
  else if (vw <= 435) size = 'regular';
  else if (vw < 600) size = 'large';
  else size = 'tablet';

  /* ---- 3+4. SHAPE & DENSITY --------------------------------------------- */
  // Use the same CSS-px viewport as the layout, so ratio matches media queries.
  var dpr = window.devicePixelRatio || 1;
  var iw = window.innerWidth || 0;
  var ih = window.innerHeight || 0;
  var vShort = Math.min(iw, ih);
  var vLong = Math.max(iw, ih);
  var ratio = vShort > 0 ? vLong / vShort : 1.8;
  var shape = ratio > 2.02 ? 'tall' : (ratio >= 1.7 ? 'standard' : 'short');
  var density = dpr >= 2.5 ? 'high' : (dpr >= 1.5 ? 'regular' : 'compact');

  /* ---- 5. REAL SAFE-AREA ------------------------------------------------- */
  var probe = doc.createElement('div');
  probe.style.cssText =
    'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;' +
    'padding-top:env(safe-area-inset-top,0px);' +
    'padding-bottom:env(safe-area-inset-bottom,0px);';
  (doc.body || root).appendChild(probe);
  var cs = window.getComputedStyle(probe);
  var rawTop = parseFloat(cs.paddingTop) || 0;
  var rawBottom = parseFloat(cs.paddingBottom) || 0;
  if (probe.parentNode) probe.parentNode.removeChild(probe);

  // Median inflates safe-area to 28px on devices with no real notch.
  // On APK, ignore any top inset that looks synthetic.
  var safeTop = (isAPK && rawTop >= 20) ? 0 : rawTop;
  var safeBottom = rawBottom;

  /* ---- 6. LAYOUT TOKENS PER PROFILE ------------------------------------- */
  var tabbarH = size === 'tablet' ? 68 : 62;
  var tileH, gridGap, sectionGap, chipPad;

  if (size === 'tablet') {
    tileH = 110; gridGap = 14; sectionGap = 28; chipPad = 14;
  } else if (size === 'xs') {
    tileH = 70; gridGap = 8; sectionGap = 20; chipPad = 8;
  } else if (size === 'compact') {
    tileH = 74; gridGap = 8; sectionGap = 20; chipPad = 8;
  } else if (shape === 'tall') {
    tileH = 78; gridGap = 9; sectionGap = 22; chipPad = 10;
  } else if (shape === 'short') {
    tileH = 72; gridGap = 8; sectionGap = 18; chipPad = 8;
  } else {
    tileH = 80; gridGap = 10; sectionGap = 24; chipPad = 12;
  }

  /* ---- 7. WRITE TO DOCUMENT -------------------------------------------- */
  root.setAttribute('data-km-host', host);
  root.setAttribute('data-km-size', size);
  root.setAttribute('data-km-shape', shape);
  root.setAttribute('data-km-density', density);

  var style = style || doc.createElement('style');
  style.id = 'km-layout-fit-vars';
  style.textContent =
    ':root{' +
    '--km-fit-safe-top:' + safeTop + 'px;' +
    '--km-fit-safe-bottom:' + safeBottom + 'px;' +
    '--km-fit-tabbar-h:' + tabbarH + 'px;' +
    '--km-fit-tile-h:' + tileH + 'px;' +
    '--km-fit-grid-gap:' + gridGap + 'px;' +
    '--km-fit-section-gap:' + sectionGap + 'px;' +
    '--km-fit-chip-pad:' + chipPad + 'px;' +
    '}';
  (doc.head || root).appendChild(style);
})();
