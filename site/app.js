/* Darling landing: petals, terminal typing, cursor glow, scroll reveal. */
(function () {
  'use strict';
  document.documentElement.classList.remove('no-js');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- Scroll reveal ---- */
  (function () {
    var items = document.querySelectorAll('.reveal');
    if (reduce || !('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    items.forEach(function (el) { io.observe(el); });
  })();

  /* ---- Falling petals ---- */
  (function () {
    if (reduce) return;
    var host = document.getElementById('petals');
    if (!host) return;
    var N = window.innerWidth < 640 ? 9 : 16;
    for (var i = 0; i < N; i++) {
      var p = document.createElement('span');
      p.className = 'petal';
      var size = 7 + Math.random() * 9;
      var dur = 9 + Math.random() * 12;
      p.style.left = (Math.random() * 100) + 'vw';
      p.style.width = p.style.height = size + 'px';
      p.style.setProperty('--drift', (Math.random() * 180 - 80).toFixed(0) + 'px');
      p.style.animationDuration = dur + 's';
      p.style.animationDelay = (-Math.random() * dur) + 's';
      p.style.opacity = (0.45 + Math.random() * 0.4).toFixed(2);
      host.appendChild(p);
    }
  })();

  /* ---- Cursor glow ---- */
  (function () {
    if (reduce || window.matchMedia('(pointer: coarse)').matches) return;
    var glow = document.getElementById('cursorGlow');
    if (!glow) return;
    var x = window.innerWidth / 2, y = window.innerHeight / 2, tx = x, ty = y, raf = null;
    document.addEventListener('mousemove', function (e) {
      tx = e.clientX; ty = e.clientY;
      if (!document.body.classList.contains('has-cursor')) document.body.classList.add('has-cursor');
      if (!raf) raf = requestAnimationFrame(tick);
    });
    function tick() {
      raf = null;
      x += (tx - x) * 0.18; y += (ty - y) * 0.18;
      glow.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      if (Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5) raf = requestAnimationFrame(tick);
    }
  })();

  /* ---- one voice at a time ---- */
  var audios = document.querySelectorAll('audio');
  audios.forEach(function (a) {
    a.addEventListener('play', function () { audios.forEach(function (b) { if (b !== a) b.pause(); }); });
  });

  /* ---- theme picker ---- */
  var frame = document.getElementById('themeFrame'), shot = document.getElementById('themeShot');
  var picks = document.querySelectorAll('[data-theme]');
  picks.forEach(function (b) {
    b.addEventListener('click', function () {
      picks.forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      shot.src = './img/home-' + b.dataset.theme + '.webp';
      shot.alt = 'Darling, ' + b.querySelector('b').textContent;
      frame.style.setProperty('--tint', b.dataset.tint);
    });
  });

  /* ---- language (French is the page itself) ---- */
  var texts = document.querySelectorAll('[data-en]'), alts = document.querySelectorAll('[data-en-alt]');
  texts.forEach(function (el) { el.dataset.fr = el.innerHTML; });
  alts.forEach(function (el) { el.dataset.frAlt = el.alt; });
  var btn = document.getElementById('lang'), release = null, lang;
  try { lang = localStorage.getItem('darling.lang'); } catch (e) { /* private mode */ }
  if (lang !== 'fr' && lang !== 'en') lang = /^fr/i.test(navigator.language || 'fr') ? 'fr' : 'en';
  function apply() {
    var en = lang === 'en';
    document.documentElement.lang = lang;
    texts.forEach(function (el) { el.innerHTML = en ? el.dataset.en : el.dataset.fr; });
    alts.forEach(function (el) { el.alt = en ? el.dataset.enAlt : el.dataset.frAlt; });
    btn.textContent = en ? 'FR' : 'EN';
    btn.setAttribute('aria-label', en ? 'Passer en français' : 'Switch to English');
    download();
  }
  btn.hidden = false;
  btn.addEventListener('click', function () {
    lang = lang === 'en' ? 'fr' : 'en';
    try { localStorage.setItem('darling.lang', lang); } catch (e) { /* private mode */ }
    apply();
  });

  /* ---- direct download from the latest release ---- */
  function system() {
    var ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    if (/Windows/.test(ua)) return 'win';
    if (/Linux/.test(ua)) return 'linux';
    return null;
  }
  function download() {
    var os = system(), en = lang === 'en';
    var names = { win: 'Windows', linux: 'Linux', android: 'Android', ios: 'iPhone' };
    var files = {};
    if (release) release.assets.forEach(function (a) {
      var k = /-x64\.exe$/.test(a.name) ? 'win' : /\.AppImage$/.test(a.name) ? 'linux' : /\.apk$/.test(a.name) ? 'android' : null;
      if (k) files[k] = a.browser_download_url;
    });
    document.querySelectorAll('[data-asset]').forEach(function (el) { if (files[el.dataset.asset]) el.href = files[el.dataset.asset]; });
    document.querySelectorAll('[data-dl]').forEach(function (el) {
      var url = os === 'ios' ? './app/' : files[os];
      if (url) el.href = url;
      if (os) el.textContent = os === 'ios' ? (en ? 'Open on iPhone' : 'Ouvrir sur iPhone') : (en ? 'Download for ' : 'Télécharger pour ') + names[os];
    });
    if (release) document.querySelectorAll('[data-dl-info]').forEach(function (el) {
      var date = new Date(release.published_at).toLocaleDateString(en ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
      el.textContent = 'Version ' + release.tag_name.replace(/^v/, '') + (en ? ', released ' : ', publiée le ') + date;
    });
  }
  apply();
  fetch('https://api.github.com/repos/KDA-sparkle/darling/releases/latest')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { if (d && d.assets) { release = d; download(); } })
    .catch(function () { /* the links keep pointing to the releases page */ });
})();
