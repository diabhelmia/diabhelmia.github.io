/* One audio layer for the whole game: one context, one mixer, one mute, one player. */
(function () {
  'use strict';
  let ctx = null, master = null, buses = {}, muted = false;
  const buffers = {}, failed = {}, lastPlay = {}, playing = {};

  function make() {
    if (ctx) return ctx;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ctx = null; return null; }
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
    buses.sfx = ctx.createGain(); buses.sfx.gain.value = 0.5; buses.sfx.connect(master);
    buses.voice = ctx.createGain(); buses.voice.gain.value = 1.0; buses.voice.connect(master);
    buses.music = ctx.createGain(); buses.music.gain.value = 0.35; buses.music.connect(master);
    return ctx;
  }
  function unlock() {
    const c = make();
    if (c && c.state === 'suspended') { try { c.resume(); } catch (e) {} }
    return c;
  }
  // every sound the game can make, loaded once before the match
  const MANIFEST = { goal: 'audio/goal.mp3',
    hit1: 'audio/hit1.mp3', hit2: 'audio/hit2.mp3', hit3: 'audio/hit3.mp3', deal1: 'audio/deal1.mp3', deal2: 'audio/deal2.mp3' };
  function preload() {
    const c = make(); if (!c) return Promise.resolve(false);
    const jobs = Object.keys(MANIFEST).map(function (k) {
      return fetch(MANIFEST[k]).then(function (r) { return r.arrayBuffer(); })
        .then(function (ab) { return new Promise(function (res, rej) { c.decodeAudioData(ab, res, rej); }); })
        .then(function (buf) { buffers[k] = buf; })
        .catch(function () { failed[k] = true; });
    });
    return Promise.all(jobs).then(function () { return Object.keys(MANIFEST).every(function (k) { return !!buffers[k]; }); });
  }
  function play(name, opts) {
    opts = opts || {};
    const c = make(); if (!c) return false;
    if (c.state === 'suspended') { try { c.resume(); } catch (e) {} }
    const now = c.currentTime;
    const gap = opts.gap === undefined ? 0.06 : opts.gap;
    if (lastPlay[name] && now - lastPlay[name] < gap) return false;   // never stack the same sound
    if (opts.one && playing[name]) return false;                       // one voice per name
    if (!buffers[name]) return false;
    const src = c.createBufferSource(); src.buffer = buffers[name];
    const g = c.createGain(); g.gain.value = opts.gain === undefined ? 1 : opts.gain;
    src.connect(g); g.connect(buses[opts.bus || 'sfx'] || buses.sfx);
    src.onended = function () { playing[name] = false; };
    playing[name] = true; lastPlay[name] = now;
    src.start(now);
    return true;
  }
  function setMuted(v) {
    muted = !!v;
    if (master) { try { master.gain.value = muted ? 0 : 0.9; } catch (e) {} }
  }
  window.AudioBus = {
    unlock: unlock, preload: preload, play: play, setMuted: setMuted,
    get muted() { return muted; },
    get state() { return ctx ? ctx.state : 'none'; },
    ctx: make,
    dest: function (bus) { make(); return (buses[bus] || buses.sfx); },
    loaded: function (n) { return !!buffers[n]; }
  };
})();
