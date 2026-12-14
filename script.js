(function () {
  'use strict';

  // Footer year
  document.getElementById('year').textContent = new Date().getFullYear();

  // Mobile nav
  var toggle = document.getElementById('nav-toggle');
  var nav = document.getElementById('site-nav');
  toggle.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  nav.addEventListener('click', function (e) {
    if (e.target.tagName === 'A') {
      nav.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    }
  });

  // ---- Open strings: pluck to hear G, D, A, E ----
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var audio = null;

  /*KS*/
  // Plucked string model (Karplus-Strong): a burst of noise circulates in a
  // delay line one period long, losing a little high end on every pass, the
  // way a real string does after the finger lets go.
  function stringSamples(freq, sr) {
    var ring = 0.7 + 190 / freq;                 // seconds: low strings ring longer
    var n = Math.floor(sr * (ring + 0.25));
    var out = new Float32Array(n);
    var period = sr / freq;
    var L = Math.floor(period - 0.38);            // 0.38 = delay of the loss filter below
    var frac = period - 0.38 - L;
    if (frac < 0.1) { L -= 1; frac += 1; }
    var C = (1 - frac) / (1 + frac);             // allpass keeps the string in tune
    var rho = Math.pow(0.001, 1 / (freq * ring)); // per-pass loss for the chosen ring time
    var line = new Float32Array(L);
    var i, lp = 0, mean = 0, peak = 0;
    for (i = 0; i < L; i++) {                     // soft fingertip: darkened noise
      lp += 0.45 * ((Math.random() * 2 - 1) - lp);
      line[i] = lp;
    }
    var pos = Math.max(1, Math.round(L * 0.18)); // plucked near the fingerboard end
    var shaped = new Float32Array(L);
    for (i = 0; i < L; i++) { shaped[i] = line[i] - line[(i + L - pos) % L]; mean += shaped[i]; }
    mean /= L;
    for (i = 0; i < L; i++) { shaped[i] -= mean; peak = Math.max(peak, Math.abs(shaped[i])); }
    for (i = 0; i < L; i++) line[i] = shaped[i] / (peak || 1);
    var idx = 0, prev = 0, apX = 0, apY = 0, x, avg, y;
    var fade = Math.floor(sr * 0.06);
    for (i = 0; i < n; i++) {
      x = line[idx];
      avg = rho * (0.62 * x + 0.38 * prev);
      prev = x;
      y = C * avg + apX - C * apY;
      apX = avg; apY = y;
      line[idx] = y;
      out[i] = i > n - fade ? x * (n - i) / fade : x;
      idx = idx + 1 === L ? 0 : idx + 1;
    }
    return out;
  }
  /*KS-END*/

  var body = null;

  // The violin body: a few fixed resonances every note passes through.
  function violinBody() {
    if (body) return body;
    var input = audio.createBiquadFilter();
    input.type = 'highpass'; input.frequency.value = 170; input.Q.value = 0.7;
    var last = input;
    [[280, 4, 7], [470, 5, 6], [560, 6, 3], [1100, 2, 2], [2700, 1.4, 5]].forEach(function (r) {
      var f = audio.createBiquadFilter();
      f.type = 'peaking'; f.frequency.value = r[0]; f.Q.value = r[1]; f.gain.value = r[2];
      last.connect(f); last = f;
    });
    var top = audio.createBiquadFilter();
    top.type = 'lowpass'; top.frequency.value = 6500; top.Q.value = 0.5;
    var limit = audio.createDynamicsCompressor();
    limit.threshold.value = -10; limit.ratio.value = 6; limit.attack.value = 0.002;
    last.connect(top); top.connect(limit); limit.connect(audio.destination);
    body = input;
    return body;
  }

  // Real violin pizzicato, one recording per open string (University of Iowa
  // Musical Instrument Samples). "tune" nudges each take onto concert pitch.
  var samples = {
    196:    { url: 'assets/audio/pizz-g.mp3', tune: 196 / 194.1 },
    293.66: { url: 'assets/audio/pizz-d.mp3', tune: 293.66 / 291.6 },
    440:    { url: 'assets/audio/pizz-a.mp3', tune: 440 / 438.8 },
    659.25: { url: 'assets/audio/pizz-e.mp3', tune: 659.25 / 658.1 }
  };
  Object.keys(samples).forEach(function (k) {       // fetch early so the first pluck is instant
    var s = samples[k];
    if (!window.fetch) return;
    fetch(s.url).then(function (r) { return r.ok ? r.arrayBuffer() : null; })
      .then(function (bytes) { s.bytes = bytes; if (audio) decode(s); })
      .catch(function () {});
  });
  function decode(s) {
    if (!s.bytes || s.buffer || s.decoding) return;
    s.decoding = true;
    audio.decodeAudioData(s.bytes.slice(0), function (buf) { s.buffer = buf; }, function () {});
  }

  function pluckSound(freq) {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audio) {
      audio = new Ctx();
      Object.keys(samples).forEach(function (k) { decode(samples[k]); });
    }
    if (audio.state === 'suspended') audio.resume();
    var s = samples[freq];
    var src = audio.createBufferSource();
    var g = audio.createGain();
    if (s && s.buffer) {                              // the recording
      src.buffer = s.buffer;
      src.playbackRate.value = s.tune;
      g.gain.value = 0.9;
      src.connect(g); g.connect(audio.destination);
      src.start(0, 0.015);
      return;
    }
    if (s) decode(s);                                 // not ready yet: modelled string this once
    var data = stringSamples(freq, audio.sampleRate);
    var buf = audio.createBuffer(1, data.length, audio.sampleRate);
    buf.getChannelData(0).set(data);
    g.gain.value = 0.5;
    src.buffer = buf;
    src.connect(g); g.connect(violinBody());
    src.start();
  }

  var keyMap = {};
  document.querySelectorAll('.string').forEach(function (btn) {
    var path = btn.querySelector('path');
    var freq = parseFloat(btn.dataset.freq);
    path.style.strokeWidth = btn.dataset.w;
    var raf = null;

    function vibrate(amp, sound) {
      if (sound) pluckSound(freq);
      btn.classList.add('live');
      if (reduceMotion) {
        setTimeout(function () { btn.classList.remove('live'); }, 600);
        return;
      }
      cancelAnimationFrame(raf);
      var start = performance.now();
      // Visual wobble is slowed far below the real pitch so the eye can follow it,
      // but higher strings still shimmer faster than lower ones.
      var speed = 0.03 + freq / 16000;
      (function frame(t) {
        var dt = t - start;
        var decay = Math.exp(-dt / 520);
        var y = 22 + amp * decay * Math.cos(dt * speed) * 2;
        path.setAttribute('d', 'M0 22 Q500 ' + y.toFixed(2) + ' 1000 22');
        if (decay > 0.012) {
          raf = requestAnimationFrame(frame);
        } else {
          path.setAttribute('d', 'M0 22 Q500 22 1000 22');
          btn.classList.remove('live');
        }
      })(start);
    }

    btn.addEventListener('click', function () { vibrate(15, true); });
    btn.addEventListener('pointerenter', function (e) {
      // Dragging across with the button held strums; a plain hover only wobbles.
      if (e.buttons === 1) vibrate(15, true);
      else if (e.pointerType === 'mouse') vibrate(6, false);
    });
    btn.addEventListener('pointerdown', function (e) {
      if (btn.hasPointerCapture && btn.hasPointerCapture(e.pointerId)) btn.releasePointerCapture(e.pointerId);
    });
    keyMap[btn.dataset.note.toLowerCase()] = function () { vibrate(15, true); };
  });

  // Keyboard: G, D, A, E pluck the matching string (not while typing in a field)
  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    var t = e.target.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT') return;
    var fn = keyMap[e.key.toLowerCase()];
    if (fn) fn();
  });

  // ---- Violin anatomy hotspots ----
  var spots = document.querySelectorAll('.hotspot');
  var aTitle = document.getElementById('anatomy-title');
  var aText = document.getElementById('anatomy-text');
  spots.forEach(function (spot) {
    spot.addEventListener('click', function () {
      spots.forEach(function (o) { o.classList.remove('on'); o.setAttribute('aria-pressed', 'false'); });
      spot.classList.add('on');
      spot.setAttribute('aria-pressed', 'true');
      aTitle.textContent = spot.dataset.title;
      aText.textContent = spot.dataset.text;
    });
  });

  // ---- Hero photo: warm light follows the pointer ----
  var heroPhoto = document.querySelector('.hero-photo');
  if (heroPhoto && !reduceMotion) {
    heroPhoto.addEventListener('pointermove', function (e) {
      var r = heroPhoto.getBoundingClientRect();
      heroPhoto.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      heroPhoto.style.setProperty('--my', (e.clientY - r.top) + 'px');
      heroPhoto.classList.add('lit');
    });
    heroPhoto.addEventListener('pointerleave', function () { heroPhoto.classList.remove('lit'); });
  }

  // ---- Photo lightbox ----
  var box = document.getElementById('lightbox');
  if (box && box.showModal) {
    var boxImg = document.getElementById('lightbox-img');
    var boxCap = document.getElementById('lightbox-cap');
    document.querySelectorAll('.shot').forEach(function (shot) {
      shot.addEventListener('click', function () {
        boxImg.src = shot.dataset.full;
        boxImg.alt = shot.querySelector('img').alt;
        boxCap.textContent = shot.dataset.cap;
        box.showModal();
      });
    });
    document.getElementById('lightbox-close').addEventListener('click', function () { box.close(); });
    box.addEventListener('click', function (e) { if (e.target === box) box.close(); });
  }

  // ---- Violin size finder ----
  // Standard arm-length guide (neck to middle of palm, inches).
  var SIZES = [
    { min: 23.5, size: '4/4' },
    { min: 22, size: '3/4' },
    { min: 20, size: '1/2' },
    { min: 18.5, size: '1/4' },
    { min: 16.5, size: '1/8' },
    { min: 15, size: '1/10' },
    { min: 0, size: '1/16' }
  ];
  function sizeFor(inches) {
    for (var i = 0; i < SIZES.length; i++) {
      if (inches >= SIZES[i].min) return SIZES[i].size;
    }
    return '1/16';
  }
  var arm = document.getElementById('arm');
  var armOut = document.getElementById('arm-out');
  var sizeOut = document.getElementById('size-out');
  var scale = document.querySelectorAll('#size-scale li');
  function updateSize() {
    var v = parseFloat(arm.value);
    var s = sizeFor(v);
    armOut.textContent = v + ' in (' + Math.round(v * 2.54) + ' cm)';
    sizeOut.textContent = s === '4/4' ? '4/4 full size' : s;
    sizeOut.style.fontSize = s === '4/4' ? 'clamp(2.6rem, 5vw, 3.8rem)' : '';
    scale.forEach(function (li) { li.classList.toggle('on', li.textContent === s); });
  }
  arm.addEventListener('input', updateSize);
  updateSize();

})();
