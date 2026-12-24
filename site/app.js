/* Darling landing: petals, terminal typing, cursor glow, scroll reveal. */
(function () {
  'use strict';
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

  /* ---- Terminal boot log ---- */
  (function () {
    var body = document.getElementById('consoleBody');
    if (!body) return;
    var lines = [
      '<span class="pr">~/darling</span>  $ start --all',
      '<span class="ok">[ok]</span>   hub selfbot ........... online',
      '<span class="ok">[ok]</span>   hub bots .............. online',
      '<span class="ok">[ok]</span>   gestion (180 cmds) .... online',
      '<span class="wait">[..]</span>   lien mobile ........... chiffre E2E',
      '<span class="ok">[ok]</span>   themes vivants ........ 7 charges',
      '<span class="hb">&#10084; heart.exe</span> ................ running'
    ];
    var html = lines.map(function (l) { return '<span class="l">' + l + '</span>'; }).join('\n');
    body.innerHTML = html;
    var els = body.querySelectorAll('.l');
    if (reduce) {
      els.forEach(function (el) { el.classList.add('show'); });
      els[els.length - 1].insertAdjacentHTML('beforeend', '<span class="cur"></span>');
      return;
    }
    var i = 0;
    (function step() {
      if (i >= els.length) {
        els[els.length - 1].insertAdjacentHTML('beforeend', '<span class="cur"></span>');
        return;
      }
      els[i].classList.add('show');
      i++;
      setTimeout(step, 340 + Math.random() * 180);
    })();
  })();
})();
