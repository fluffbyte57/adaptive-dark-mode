(() => {
  const root = document.documentElement;
  if (!root || !/html/.test(document.contentType)) return;

  const isTop = window === window.top;
  const FLIP_CSS = '[data-adm="flip"]{filter:invert(1) hue-rotate(180deg)!important}' +
    '[data-adm="top"]{filter:invert(1) hue-rotate(180deg) contrast(.87)!important}';
  // The browser draws these above the page, where the page's filter does not reach them.
  const TOP_LAYER = ':modal, :popover-open, :fullscreen';
  const MEDIA = new Set(['IMG', 'VIDEO', 'IFRAME', 'CANVAS', 'EMBED', 'OBJECT']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'BR']);

  let settings = { enabled: true, brightness: 1, sites: {} };
  let active = false;
  let pageIsDark = false;

  // Frames follow the setting of the site they are embedded in.
  function siteKey() {
    const chain = location.ancestorOrigins;
    const origin = chain && chain.length ? chain[chain.length - 1] : location.href;
    try { return new URL(origin).hostname || 'local-files'; } catch { return 'local-files'; }
  }

  /* ---------- colours ---------- */

  const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const colours = new Map();

  // Any CSS colour (rgb, oklch, lab...) -> { l: lightness 0..1, a: alpha 0..1 }
  function parse(css) {
    let c = colours.get(css);
    if (!c) {
      pixel.clearRect(0, 0, 1, 1);
      pixel.fillStyle = '#000';
      pixel.fillStyle = css;
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
      c = { l: (0.299 * r + 0.587 * g + 0.114 * b) / 255, a: a / 255 };
      if (colours.size > 5000) colours.clear();
      colours.set(css, c);
    }
    return c;
  }

  // Lightness of an element's own background, 'image' for pictures, null if see-through.
  function background(style) {
    const image = style.backgroundImage;
    if (image.includes('url(')) return 'image';
    if (image.includes('gradient(')) {
      const stops = (image.match(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)/g) || [])
        .map(parse).filter(c => c.a > 0.5);
      if (stops.length) return stops.reduce((sum, c) => sum + c.l, 0) / stops.length;
    }
    const c = parse(style.backgroundColor);
    return c.a > 0.5 ? c.l : null;
  }

  /* ---------- is this page already dark? ---------- */

  function canvasIsDark() {
    const scheme = getComputedStyle(root).colorScheme;
    return /dark/.test(scheme) && (!/light/.test(scheme) || matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function detectDark() {
    const body = document.body;
    if (!body) return false;

    // 1. What is behind a grid of points on screen?
    let dark = 0, total = 0, sawBackground = false;
    for (let i = 1; i <= 6; i++) for (let j = 1; j <= 6; j++) {
      let vote = null;
      for (const el of document.elementsFromPoint(innerWidth * i / 7, innerHeight * j / 7)) {
        if (MEDIA.has(el.tagName)) { vote = 'image'; break; }
        vote = background(getComputedStyle(el));
        if (vote !== null) break;
      }
      if (vote === 'image') continue;
      if (vote !== null) sawBackground = true;
      total++;
      if (vote === null ? canvasIsDark() : vote < 0.4) dark++;
    }

    // 2. Is the text across the whole page mostly light?
    let light = 0, chars = 0, seen = 0;
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (seen < 600 && walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      const length = Math.min(walker.currentNode.data.trim().length, 200);
      if (!length || !parent || SKIP.has(parent.tagName)) continue;
      seen++;
      chars += length;
      if (parse(getComputedStyle(parent).color).l > 0.6) light += length;
    }

    const textScore = chars ? light / chars : null;
    // A see-through frame has no background of its own, so only its text tells us anything.
    if (!isTop && !sawBackground && textScore !== null) return textScore > 0.5;
    if (!total) return textScore !== null ? textScore > 0.5 : canvasIsDark();
    return (textScore === null ? dark / total : (dark / total + textScore) / 2) > 0.5;
  }

  /* ---------- pictures ---------- */

  const sampled = new WeakMap();
  const scratch = new OffscreenCanvas(24, 24).getContext('2d', { willReadFrequently: true });

  // Black-on-transparent logos and paper-white canvases should be darkened like text.
  function shouldInvertPicture(el) {
    if (el.tagName === 'IMG') {
      const src = el.currentSrc || el.src;
      if (/\.svg($|[?#])|^data:image\/svg/i.test(src)) return true;
      if (!el.complete || !el.naturalWidth) return false;
      const known = sampled.get(el);
      if (known && known.src === src) return known.result;
      const result = sample(el, (seeThrough, l) => seeThrough > 0.15 && l < 0.3);
      sampled.set(el, { src, result });
      return result;
    }
    if (el.tagName === 'CANVAS') return sample(el, (seeThrough, l) => seeThrough > 0.5 || l > 0.7);
    return false;
  }

  function sample(el, test) {
    try {
      scratch.clearRect(0, 0, 24, 24);
      scratch.drawImage(el, 0, 0, 24, 24);
      const d = scratch.getImageData(0, 0, 24, 24).data;
      let clear = 0, l = 0, solid = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 40) { clear++; continue; }
        solid++;
        l += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
      }
      return test(clear / (d.length / 4), solid ? l / solid : 1);
    } catch {
      return false; // picture from another site: browsers do not allow reading it
    }
  }

  /* ---------- walk the page and mark what needs flipping back ---------- */

  const shadowRoots = new WeakSet();
  let shadowSheet;

  function shadowOf(el) {
    if (!(el instanceof HTMLElement)) return null;
    try { return chrome.dom.openOrClosedShadowRoot(el); } catch { return el.shadowRoot; }
  }

  function scan() {
    if (!active || !document.body) return;
    const marks = [];

    const visit = (el, inverted) => {
      if (SKIP.has(el.tagName)) return;
      const old = el.getAttribute('data-adm');
      let flip = false;
      const onTop = el.matches(TOP_LAYER);
      if (onTop) inverted = false;

      if (MEDIA.has(el.tagName)) {
        flip = inverted && !shouldInvertPicture(el);
        marks.push([el, old, flip ? 'flip' : 'keep']);
        return;
      }
      if (!(el instanceof SVGElement)) {
        const style = getComputedStyle(el);
        if (style.display === 'none') return;
        const bg = background(style);
        const hasOwnFilter = old !== 'flip' && old !== 'top' && style.filter !== 'none';
        if (bg !== null && !hasOwnFilter) {
          const { offsetWidth: w, offsetHeight: h } = el;
          if (bg === 'image') {
            flip = inverted && w > 48 && h > 48 &&
              (!el.textContent.trim() || parse(style.color).l > 0.6);
          } else if (onTop || (w >= 200 && h >= 32)) {
            flip = inverted ? bg < 0.3 : bg > 0.7;
          }
        }
      }
      if (flip || old) marks.push([el, old, flip ? (onTop ? 'top' : 'flip') : null]);
      if (flip) inverted = !inverted;

      if (el instanceof SVGElement) return;
      const shadow = shadowOf(el);
      if (shadow) {
        if (!shadowRoots.has(shadow)) {
          shadowRoots.add(shadow);
          shadowSheet ||= new CSSStyleSheet();
          shadowSheet.replaceSync(FLIP_CSS);
          shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, shadowSheet];
          observe(shadow);
        }
        for (const child of shadow.children) visit(child, inverted);
      }
      for (const child of el.children) visit(child, inverted);
    };

    for (const child of document.body.children) visit(child, true);

    for (const [el, old, value] of marks) {
      if (old === value) continue;
      if (value) el.setAttribute('data-adm', value);
      else el.removeAttribute('data-adm');
    }
  }

  function clearMarks(scope) {
    for (const el of scope.querySelectorAll('*')) {
      el.removeAttribute('data-adm');
      const shadow = shadowOf(el);
      if (shadow) clearMarks(shadow);
    }
  }

  /* ---------- keep up with page changes ---------- */

  let timer = 0, lastCost = 0;
  function scanSoon() {
    if (!active || timer) return;
    // Heavy pages are rescanned less often so they stay smooth.
    timer = setTimeout(() => {
      timer = 0;
      const start = performance.now();
      if (signature() !== lastSignature) evaluate();
      else scan();
      lastCost = performance.now() - start;
    }, Math.min(1500, Math.max(150, lastCost * 15)));
  }

  const observer = new MutationObserver(() => {
    if (active) scanSoon();
    else if (watching && signature() !== lastSignature) evaluate();
  });
  function observe(target) {
    observer.observe(target, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'src', 'data-theme', 'hidden', 'open']
    });
  }

  /* ---------- turning it on and off ---------- */

  // Changes when the site switches its own theme.
  let lastSignature = '', watching = false;
  function signature() {
    if (!document.body) return '';
    const hadCanvas = root.hasAttribute('data-adm-canvas');
    if (hadCanvas) root.removeAttribute('data-adm-canvas');
    const h = getComputedStyle(root), b = getComputedStyle(document.body);
    const result = [h.backgroundColor, b.backgroundColor, b.color, h.colorScheme].join('|');
    if (hadCanvas) root.setAttribute('data-adm-canvas', '');
    return result;
  }

  function evaluate() {
    root.removeAttribute('data-adm-canvas');
    if (root.getAttribute('data-adm-root') === 'wait') root.removeAttribute('data-adm-root');

    const mode = settings.sites[siteKey()] || 'auto';
    const allowed = settings.enabled && mode !== 'off';
    watching = allowed;
    lastSignature = signature();
    pageIsDark = allowed && detectDark();
    const next = allowed && (!pageIsDark || (isTop && mode === 'on'));

    if (next) {
      root.style.setProperty('--adm-brightness', settings.brightness);
      root.setAttribute('data-adm-root', isTop ? 'page' : 'frame');
      // With no background of its own the page shows the browser's white, which a filter can't reach.
      if (document.body && background(getComputedStyle(root)) === null &&
          background(getComputedStyle(document.body)) === null) root.setAttribute('data-adm-canvas', '');
      active = true;
      scan();
    } else {
      const was = active;
      active = false;
      root.removeAttribute('data-adm-root');
      root.style.removeProperty('--adm-brightness');
      if (was) clearMarks(document);
    }
  }

  async function start() {
    settings = { ...settings, ...(await chrome.storage.local.get(settings)) };
    chrome.storage.onChanged.addListener(changes => {
      for (const key in changes) if (key in settings) settings[key] = changes[key].newValue;
      if (changes.brightness && Object.keys(changes).length === 1) {
        if (active) root.style.setProperty('--adm-brightness', settings.brightness);
      } else evaluate();
    });
    observe(root);

    if (document.readyState === 'loading') {
      if (isTop && settings.enabled && settings.sites[siteKey()] !== 'off') root.setAttribute('data-adm-root', 'wait');
      let decided = false;
      const first = () => { if (!decided) { decided = true; evaluate(); } };
      document.addEventListener('DOMContentLoaded', () => { decided = true; evaluate(); });
      setTimeout(first, 800);
    } else evaluate();

    // Late stylesheets and app-style pages can change the answer shortly after loading.
    const settle = () => { evaluate(); setTimeout(evaluate, 1500); };
    if (document.readyState === 'complete') settle();
    else addEventListener('load', settle, { once: true });
    document.addEventListener('load', e => { if (MEDIA.has(e.target.tagName)) scanSoon(); }, true);
    for (const type of ['fullscreenchange', 'toggle']) document.addEventListener(type, scan, true);
  }

  if (isTop) chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message === 'status') reply({ active, pageIsDark });
  });

  start();
})();
