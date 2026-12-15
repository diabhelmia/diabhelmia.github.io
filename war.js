/* Artillery duel: two characters, aim with angle and power, a shell that flies an arc,
   damage, and turns. Everything here is deterministic: the same angle, power and wind
   always give the same path, which is what lets two phones play it over a slow link. */
(function (root) {
  'use strict';
  const VERSION = '1.11';

  const W = 1150, H = 1300;                 // logical world
  const GRAV = 760;
  const WEAPONS = [
    { id: 'shell',  name: 'قذيفة', dmg: 22, rad: 72,  spd: 1.00, grav: 1.00, r: 11 },
    { id: 'bomb',   name: 'قنبلة', dmg: 34, rad: 100, spd: 0.98, grav: 1.00, r: 14 },
    { id: 'rocket', name: 'صاروخ', dmg: 20, rad: 64,  spd: 0.55, grav: 0.30, r: 9  }
  ];

  // four fighters, two boys and two girls, each with its own face, not just a repaint
  const CHARS = [
    { id: 'fat',   name: 'كبير',  g: 'm', body: 'fat',   col: '#6FC08D', colD: '#3B7C55', hair: '#2B4A63', feat: 'moustache' },
    { id: 'tall',  name: 'نظارة', g: 'm', body: 'tall',  col: '#6FA8DC', colD: '#356694', hair: '#3A2E22', feat: 'glasses'   },
    { id: 'curly', name: 'كيرلي', g: 'f', body: 'curly', col: '#E08CCB', colD: '#A24E92', hair: '#4A2C3C', feat: 'curls'     },
    { id: 'braid', name: 'ضفيرة', g: 'f', body: 'braid', col: '#F09A5A', colD: '#A9552A', hair: '#2E1F16', feat: 'braid'     }
  ];
  function charById(id) { for (let i = 0; i < CHARS.length; i++) if (CHARS[i].id === id) return CHARS[i]; return CHARS[0]; }

  const S = {
    open: false, cvs: null, ctx: null, dpr: 1,
    t: 0, last: 0, raf: 0,
    phase: 'aim',                            // aim | fly | boom | over
    turn: 'p',                               // p = player, b = bot
    wind: 0,
    weapon: 0, matchWeapon: 0, botWeapon: 0,
    shots: { p: 0, b: 0 },
    hp: { p: 100, b: 100 },
    aim: { ang: 45, pow: 55, drag: false, sx: 0, sy: 0 },
    shell: null,
    parts: [],
    flash: 0, shake: 0, banner: '', bannerT: 0,
    face: { p: 'idle', b: 'idle' }, faceT: { p: 0, b: 0 },
    knock: { p: 0, b: 0 }, scorch: [], rings: [], smoke: [],
    myChar: 'fat', peerChar: 'curly', turnT: 20,
    pos: { p: 110, b: 1010 }, moveLeft: 120, moveMax: 120,
    terrain: null,
    dmg: [],
    scale: 1, ox: 0, oy: 0
  };

  // ---------- ground ----------
  const MAPS = [
    { id: 'hill', name: 'التلّة', prop: 'tree',
      sky: ['#1F5E86', '#5FA3C0', '#A8CFD6', '#DCEBD8'], far: '#6E93A6', mid: '#4F8A6E',
      g1: '#5C9450', g2: '#3E6E3C', g3: '#27462A', edge: 'rgba(198,232,160,.85)', tuft: 'rgba(150,205,120,.75)',
      sun: '#FFF6C8', h0: 960, a1: 62, p1: 260, a2: 30, p2: 97 },
    { id: 'desert', name: 'الصحرا', prop: 'cactus',
      sky: ['#3E6FA8', '#8FB6CC', '#E4D6B4', '#F3E4C0'], far: '#C9A97A', mid: '#D9BC8A',
      g1: '#E3C48C', g2: '#C9A468', g3: '#9C7A48', edge: 'rgba(255,236,190,.9)', tuft: 'rgba(214,186,128,.8)',
      sun: '#FFF1C0', h0: 968, a1: 34, p1: 340, a2: 16, p2: 130 },
    { id: 'snow', name: 'الجبل', prop: 'pine',
      sky: ['#2E5C86', '#7FA8C4', '#C7DCE8', '#EFF6FA'], far: '#8FA9BC', mid: '#AEC4D2',
      g1: '#EAF4F8', g2: '#C6D8E2', g3: '#9FB6C4', edge: 'rgba(255,255,255,.95)', tuft: 'rgba(220,236,244,.9)',
      sun: '#FFFFFF', h0: 950, a1: 86, p1: 230, a2: 40, p2: 84 },
    { id: 'city', name: 'المدينة', prop: 'building',
      sky: ['#26365C', '#5A6E9E', '#B79AA8', '#F0C9A8'], far: '#4A5A78', mid: '#3A4661',
      g1: '#6B7280', g2: '#4E5561', g3: '#343A45', edge: 'rgba(210,220,235,.7)', tuft: 'rgba(160,170,190,.55)',
      sun: '#FFD9A0', h0: 966, a1: 30, p1: 300, a2: 14, p2: 110 }
  ];
  function rnd2(seed) {                    // small deterministic generator for the terrain
    let t = seed >>> 0;
    return function () { t = (t * 1664525 + 1013904223) >>> 0; return t / 4294967296; };
  }
  function makeTerrain(mapIdx, seed) {
    const M = MAPS[mapIdx] || MAPS[0];
    const r = rnd2(seed || 1);
    return { map: mapIdx, h0: M.h0, a1: M.a1 * (0.7 + r() * 0.6), p1: M.p1 * (0.8 + r() * 0.5), f1: r() * 6.28,
             a2: M.a2 * (0.6 + r() * 0.8), p2: M.p2 * (0.8 + r() * 0.5), f2: r() * 6.28 };
  }
  function terrain() { if (!S.terrain) S.terrain = makeTerrain(0, 7); return S.terrain; }
  function rocksFor(t) {
    const r = rnd2((Math.round(t.f1 * 1000) + Math.round(t.f2 * 1000) + Math.round(t.a1 * 10) + Math.round(t.p1 * 10)) >>> 0);
    const n = 2 + Math.floor(r() * 3);
    const out = [];
    for (let i = 0; i < n; i++) {
      const x = 200 + r() * 780;
      out.push({ x: Math.round(x), r: 20 + Math.round(r() * 16) });
    }
    out.sort(function (a, b) { return a.x - b.x; });
    return out;
  }
  function rocks() {
    if (!S.terrain._rocks) S.terrain._rocks = rocksFor(S.terrain);
    return S.terrain._rocks;
  }
  function mapNow() { return MAPS[(terrain().map) | 0] || MAPS[0]; }
  function groundY(x) {
    const t = terrain();
    return t.h0 + t.a1 * Math.sin(x / t.p1 + t.f1) + t.a2 * Math.sin(x / t.p2 + t.f2);
  }
  const START_X = { p: 110, b: 1010 };
  function charPos(who) {
    const x = (S.pos && S.pos[who] !== undefined) ? S.pos[who] : START_X[who];
    return { x: x, y: groundY(x) };
  }

  // ---------- economy: coins and xp for this game ----------
  const STORE_KEY = 'madf3ya.v1';
  const STORE_OLD = 'puck.v1';
  const WEAPON_META = [
    { id: 'shell',  lvl: 1, price: 0   },
    { id: 'bomb',   lvl: 3, price: 350 },
    { id: 'rocket', lvl: 5, price: 800 }
  ];
  // every character is free and unlocked from the start
  const CHAR_META = [
    { id: 'fat',   lvl: 1, price: 0 },
    { id: 'tall',  lvl: 1, price: 0 },
    { id: 'curly', lvl: 1, price: 0 },
    { id: 'braid', lvl: 1, price: 0 }
  ];
  // Any store written by an older build has to be carried over, whatever it was called.
  // Nothing may ever overwrite a wallet with a fresh empty one: the merge keeps the bigger
  // coins, xp, gems and the union of everything owned.
  function mergeStore(a, b) {
    if (!a) return b;
    if (!b) return a;
    const out = {};
    Object.keys(a).forEach(function (k) { out[k] = a[k]; });
    Object.keys(b).forEach(function (k) { if (out[k] === undefined) out[k] = b[k]; });
    ['coins', 'xp', 'gems'].forEach(function (k) {
      const x = a[k] || 0, y = b[k] || 0;
      if (x || y) out[k] = Math.max(x, y);
    });
    out.owner = !!(a.owner || b.owner);
    const wa = a.war || {}, wb = b.war || {}, wm = {};
    Object.keys(wa).forEach(function (k) { wm[k] = wa[k]; });
    Object.keys(wb).forEach(function (k) { if (wm[k] === undefined) wm[k] = wb[k]; });
    const un = function (p, q) { return (p || []).concat(q || []).filter(function (v, i, arr) { return arr.indexOf(v) === i; }); };
    wm.owned = un(wa.owned, wb.owned);
    wm.chars = un(wa.chars, wb.chars);
    if (wa.record || wb.record) wm.record = { w: Math.max((wa.record || {}).w || 0, (wb.record || {}).w || 0), l: Math.max((wa.record || {}).l || 0, (wb.record || {}).l || 0) };
    out.war = wm;
    return out;
  }
  function findOldStore() {
    let best = null;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k === STORE_KEY || k === 'madf3ya.owner') continue;
        let v = null;
        try { v = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { continue; }
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
        if (!('coins' in v) && !('xp' in v) && !('war' in v) && !('gems' in v)) continue;
        best = mergeStore(best, v);
      }
    } catch (e) {}
    return best;
  }
  function loadStore() {
    try {
      let raw = localStorage.getItem(STORE_KEY);
      if (!raw) {
        raw = localStorage.getItem(STORE_OLD);
        if (raw) localStorage.setItem(STORE_KEY, raw);
      }
      let cur = null;
      try { cur = JSON.parse(raw || 'null'); } catch (e) { cur = null; }
      // a fresh empty store (written by a first run of a newer build) must still pick up an
      // older wallet that is sitting on the device
      if (!cur || (!cur.coins && !cur.xp && !cur.gems)) {
        const found = findOldStore();
        if (found) {
          cur = mergeStore(found, cur || {});
          localStorage.setItem(STORE_KEY, JSON.stringify(cur));
        }
      }
      return cur || {};
    } catch (e) { return {}; }
  }
  function saveStore(o) { try { localStorage.setItem(STORE_KEY, JSON.stringify(o)); } catch (e) {} }
  function st() {
    const s = loadStore();
    s.war = s.war || {};
    const w = s.war;
    w.owned = w.owned || ['shell'];
    w.chars = w.chars || CHARS.map(function (c) { return c.id; });
    w.record = w.record || { w: 0, l: 0 };
    w.history = w.history || [];
    w.xp = w.xp || 0;
    return s;
  }
  // the xp curve this game levels up on
  function levelInfoW() {
    let xp = loadStore().xp || 0, lv = 1, need = 120;
    while (xp >= need && lv < 40) { xp -= need; lv++; need = Math.round(need * 1.4); }
    return { lv: lv, into: xp, need: need };
  }
  function lvlNow() { return levelInfoW().lv; }
  function coinsNow() { return loadStore().coins || 0; }
  // one gate for every level requirement in the game: the owner skips it, always, including
  // for anything added later
  function unlockedAt(lvl) { return isOwner() || lvlNow() >= (lvl || 1); }
  function weaponUnlocked(i) { const m = WEAPON_META[i]; if (!m) return false; if (isOwner()) return true; const w = st().war; return w.owned.indexOf(m.id) >= 0 || unlockedAt(m.lvl); }
  function charUnlocked(id) { return !!charById(id); }

  // ---------- shop, profile, level chip, emotes ----------
  // the weapons drawn as they look in play, not as coloured dots
  const WICON = {
    shell:
      '<svg viewBox="0 0 40 40" width="34" height="34">' +
      '<defs><linearGradient id="wgA" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#C9A227"/><stop offset=".5" stop-color="#F2D06B"/><stop offset="1" stop-color="#9A7A16"/>' +
      '</linearGradient></defs>' +
      '<ellipse cx="20" cy="34" rx="11" ry="3.4" fill="rgba(0,0,0,.28)"/>' +
      '<path d="M20 4c6 0 9.5 4.2 9.5 9.6V29c0 2.6-4.3 4.2-9.5 4.2S10.5 31.6 10.5 29V13.6C10.5 8.2 14 4 20 4z" fill="url(#wgA)" stroke="#5E4A0B" stroke-width="1.6"/>' +
      '<path d="M15.4 9.6c1.6-2 4-3 6.6-3" stroke="#FFF3C4" stroke-width="2.2" stroke-linecap="round" opacity=".85"/>' +
      '<path d="M11.4 17.6h17.2M11.4 24.6h17.2" stroke="#8A6B12" stroke-width="1.8"/>' +
      '<rect x="14.6" y="20.2" width="10.8" height="2.6" rx="1.3" fill="#6B520D"/>' +
      '<circle cx="20" cy="30.4" r="2.4" fill="#6B520D"/><circle cx="20" cy="30.4" r="1.1" fill="#F2D06B"/>' +
      '</svg>',
    bomb:
      '<svg viewBox="0 0 40 40" width="34" height="34">' +
      '<ellipse cx="19" cy="35" rx="12" ry="3.2" fill="rgba(0,0,0,.3)"/>' +
      '<circle cx="18" cy="24" r="12" fill="#39434C" stroke="#0B0F12" stroke-width="1.6"/>' +
      '<path d="M18 12a12 12 0 0 0-11 7.5a12 12 0 0 1 18-3.5a12 12 0 0 1 5 8a12 12 0 0 0-12-12z" fill="#6B7883"/>' +
      '<circle cx="13.4" cy="18.6" r="3.2" fill="#9AA7B2" opacity=".8"/>' +
      '<path d="M13 17.5c1.6-2.6 4.2-4.2 7.2-4.6" stroke="#AEBAC4" stroke-width="2.6" stroke-linecap="round" opacity=".55"/>' +
      '<rect x="14.5" y="19" width="7" height="9" rx="1.6" fill="#F5F7F9" opacity=".92"/>' +
      '<path d="M16.2 21.4v4.4M19.8 21.4v4.4" stroke="#20262B" stroke-width="1.4"/>' +
      '<path d="M22.5 13.4c2.2-2.4 4.6-2.6 6.4-.6" stroke="#B9772B" stroke-width="2.6" fill="none" stroke-linecap="round"/>' +
      '<path d="M28.9 12.8c1.6 1.4 3 1 3.6-.6" stroke="#8A5A1E" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
      '<circle cx="33" cy="10.4" r="3.2" fill="#F5B301"/><circle cx="33" cy="10.4" r="1.5" fill="#FFF3C4"/>' +
      '<path d="M33 4.6l.9 2.2M37.4 7l-1.8 1.2M38 12.4l-2.3-.4" stroke="#FFD75E" stroke-width="1.5" stroke-linecap="round"/>' +
      '</svg>',
    rocket:
      '<svg viewBox="0 0 40 40" width="34" height="34">' +
      '<defs><linearGradient id="wgC" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="#DCE3E8"/><stop offset="1" stop-color="#9AA6AE"/>' +
      '</linearGradient></defs>' +
      '<path d="M6.6 30.4l7.4-2.6 2.2 2.2-2.6 7.4-3-3-3.4-.6z" fill="#F0A02A" opacity=".95"/>' +
      '<path d="M10.4 26.6l3 3" stroke="#C0492E" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="M22.6 6.4c4.6-4.6 9-4.2 11 0 4.2 2 4.6 6.4 0 11L18.4 32.6l-11-11z" fill="url(#wgC)" stroke="#4A555D" stroke-width="1.6"/>' +
      '<circle cx="26.4" cy="13.6" r="4.2" fill="#2E6B8C" stroke="#1B3D4F" stroke-width="1.4"/>' +
      '<path d="M24.4 12c.8-1 2.2-1.4 3.4-.8" stroke="#BFE6F5" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M18.4 32.6l-3.6 1.4 1.4-3.6M13.2 27.4l-3.6 1.4 1.4-3.6" fill="#C0492E"/>' +
      '<path d="M11.6 20.4l-4.6-1 2-3.6 4.2 1.6zM19.6 28.4l1 4.6 3.6-2-1.6-4.2z" fill="#C0492E" stroke="#8A2F1C" stroke-width="1.2"/>' +
      '</svg>'
  };
  const ICONS = {
    heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11z" fill="#E0455E"/></svg>',
    laugh: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#F5B301"/><path d="M7 13a5 5 0 0 0 10 0z" fill="#2B1A12"/><circle cx="9" cy="9" r="1.4" fill="#2B1A12"/><circle cx="15" cy="9" r="1.4" fill="#2B1A12"/></svg>',
    fire:  '<svg viewBox="0 0 24 24"><path d="M12 2c3 5 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 3-7 1 2 2 2 3 3 1-2 1-4 0-7z" fill="#E2703A"/></svg>',
    angry: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#C0492E"/><path d="M6 9l5 2M18 9l-5 2" stroke="#2B1A12" stroke-width="2" stroke-linecap="round"/><path d="M8 16a4 4 0 0 0 8 0" stroke="#2B1A12" stroke-width="2" fill="none" stroke-linecap="round"/></svg>'
  };
  function refreshChip() {
    const lv = lvlNow();
    const n = document.getElementById('war-lvl-n');
    if (n) n.textContent = lv;
    const ava = document.getElementById('war-ava');
    if (ava) { try { portrait(ava, (st().war && st().war.char) || S.myChar || 'cat'); } catch (e) {} }
    const vv = document.querySelector('#war-home .ver');
    if (vv) vv.textContent = 'v' + VERSION;
    const hc = document.getElementById('war-home-coins');
    if (hc) hc.textContent = isOwner() ? '∞' : (st().coins || 0);
    const hg = document.getElementById('war-home-gems');
    if (hg) hg.textContent = (st().gems || 0);
    const hl = document.getElementById('war-home-lv');
    if (hl) hl.textContent = lv;
    const al = document.getElementById('war-ava-lv');
    if (al) al.textContent = lv;
    const rl = document.getElementById('war-res-lv');
    if (rl) rl.textContent = lv;
    const bar = document.querySelector('#war-xp i');
    if (bar) {
      const li = levelInfoW();
      bar.style.width = Math.max(6, Math.min(100, Math.round(li.into / li.need * 100))) + '%';
    }
  }
  function renderShop() {
    const box = document.getElementById('war-shop-list');
    if (!box) return;
    const s = st(), w = s.war, coins = s.coins || 0, lv = lvlNow();
    const owner = isOwner();
    const tc = document.getElementById('war-shop-coins'); if (tc) tc.textContent = owner ? '∞' : coins;
    const tl = document.getElementById('war-shop-lv'); if (tl) tl.textContent = lv;
    const tab = S.shopTab || 'w';
    let html = '';
    if (tab === 'w') {
      WEAPONS.forEach(function (wp, i) {
        const meta = WEAPON_META[i];
        const own = isOwner() || w.owned.indexOf(meta.id) >= 0;
        const can = unlockedAt(meta.lvl);
        html += '<div class="scard ' + (own ? 'ownedcard' : (can ? '' : 'lockedcard')) + '">' +
          (own ? '<div class="ok">✓</div>' : '') +
          '<div class="ic">' + (WICON[wp.id] || ICONS.fire) + '</div>' +
          '<div class="nm">' + wp.name + '</div>' +
          '<div class="st"><span>ضرر <b>' + wp.dmg + '</b></span><span>نطاق <b>' + wp.rad + '</b></span></div>' +
          (own ? '<button class="ownedb" disabled>مملوك</button>' :
           can ? '<button class="buy" data-buy="w:' + i + '">' + meta.price + ' كوين</button>' :
                 '<button class="lockedb" disabled>لفل ' + meta.lvl + '</button>') + '</div>';
      });
    } else {
      CHARS.forEach(function (CH) {
        const meta = CHAR_META.filter(function (m) { return m.id === CH.id; })[0] || { lvl: 1, price: 0 };
        const own = isOwner() || w.chars.indexOf(CH.id) >= 0;
        const can = unlockedAt(meta.lvl);
        const isMine = s.war && s.war.char === CH.id;
        html += '<div class="scard ' + (own ? 'ownedcard' : (can ? '' : 'lockedcard')) + '">' +
          (own ? '<div class="ok">✓</div>' : '') +
          '<div class="ic pwide"><canvas data-char="' + CH.id + '" width="320" height="320" style="width:100%;height:auto;display:block"></canvas></div>' +
          '<div class="nm">' + CH.name + '</div>' +
          '<div class="st"><span>' + (CH.g === 'f' ? 'بنت' : 'ولد') + '</span>' +
            (meta.lvl > 1 ? '<span>لفل <b>' + meta.lvl + '</b></span>' : '<span>متاح</span>') + '</div>' +
          (own ? '<button class="ownedb" disabled>' + (isMine ? 'مختار' : 'مملوك') + '</button>' :
           can ? '<button class="buy" data-buy="c:' + CH.id + '">' + meta.price + ' كوين</button>' :
                 '<button class="lockedb" disabled>لفل ' + meta.lvl + '</button>') + '</div>';
      });
    }
    box.innerHTML = html;
    box.querySelectorAll('canvas[data-char]').forEach(function (cv) { portrait(cv, cv.getAttribute('data-char')); });
    if (!box.querySelector('.shop-code')) {
      const row = document.createElement('div');
      row.className = 'shop-code';
      row.innerHTML = '<input id="war-code-in2" placeholder="كود" autocomplete="off" autocapitalize="off" spellcheck="false">' +
                      '<button id="war-code-go">تفعيل</button>';
      box.appendChild(row);
      row.querySelector('#war-code-go').addEventListener('click', function () {
        const inp = row.querySelector('#war-code-in2');
        if (tryShopCode(inp.value)) { inp.value = ''; }
      });
      row.querySelector('#war-code-in2').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { if (tryShopCode(this.value)) this.value = ''; }
      });
    }
    box.querySelectorAll('button[data-buy]').forEach(function (b) {
      b.addEventListener('click', function () { buy(b.getAttribute('data-buy')); });
    });
    document.querySelectorAll('.shop-tabs .tab').forEach(function (t) {
      t.classList.toggle('on', t.getAttribute('data-tab') === tab);
      t.onclick = function () { S.shopTab = t.getAttribute('data-tab'); renderShop(); };
    });
    refreshChip();
  }
  function buy(key) {
    const s = st(), w = s.war;
    const parts = key.split(':'), kind = parts[0], id = parts[1];
    let price = 0, name = '';
    if (kind === 'w') {
      const meta = WEAPON_META[+id]; price = meta.price; name = WEAPONS[+id].name;
      if (w.owned.indexOf(meta.id) >= 0) return;
      if (!s.owner && (s.coins || 0) < price) { toast('مش معاك كوينز كفاية'); return; }
      s.coins = (s.coins || 0) - price; w.owned.push(meta.id);
    } else {
      const meta = CHAR_META.filter(function (m) { return m.id === id; })[0]; price = meta.price;
      name = (CHARS.filter(function (c) { return c.id === id; })[0] || {}).name || '';
      if (w.chars.indexOf(id) >= 0) return;
      if (!s.owner && (s.coins || 0) < price) { toast('مش معاك كوينز كفاية'); return; }
      s.coins = (s.coins || 0) - price; w.chars.push(id);
    }
    saveStore(s);
    toast('اشتريت ' + name);
    renderShop();
  }
  function toast(t) {
    const el = document.getElementById('war-banner');
    if (!el) return;
    S.banner = t; S.bannerT = 1.4; hud();
  }
  function renderProfile() {
    const box = document.getElementById('war-prof-body');
    if (!box) return;
    const s = st(), w = s.war, lv = lvlNow();
    const li = levelInfoW();
    const rec = w.record;
    const played = rec.w + rec.l;
    const pct = played ? Math.round(rec.w / played * 100) : 0;
    let html = '<div class="wrow"><div class="nm">لفل ' + lv + '<div class="sub">' + li.into + ' / ' + li.need + ' XP للمستوى الجاي</div></div>' +
      '<div class="ic">' + ICONS.heart + '</div></div>' +
      '<div class="wrow"><div class="nm">' + (s.coins || 0) + ' كوين<div class="sub">رصيدك</div></div><div class="ic">' + ICONS.laugh + '</div></div>' +
      '<div class="wrow"><div class="nm">' + rec.w + ' فوز · ' + rec.l + ' خسارة<div class="sub">' + (played ? ('كسبت ' + pct + '% من ' + played + ' ماتش') : 'لسه ما لعبتش') + '</div></div><div class="ic">' + ICONS.fire + '</div></div>' +
      '<div style="text-align:center;font-size:11.5px;font-weight:800;color:#8FA6B0;margin-top:8px">مدفعية · الإصدار ' + VERSION + '</div>';
    if (w.history.length) {
      html += '<h3 style="margin-top:14px">آخر الماتشات</h3>';
      w.history.slice(0, 8).forEach(function (m) {
        html += '<div class="wrow"><div class="nm" style="color:' + (m.w ? '#6FD39A' : '#E88C7D') + '">' + (m.w ? 'فوز' : 'خسارة') +
          '<div class="sub">' + (m.nm || 'الخصم') + '</div></div><div style="font-weight:900;direction:ltr">' + m.me + ' - ' + m.op + '</div></div>';
      });
    }
    box.innerHTML = html;
    refreshChip();
  }
  function awardMatch(win) {
    const s = st(), w = s.war;
    const coins = win ? 120 : 45, xp = win ? 40 : 15;
    s.coins = (s.coins || 0) + coins;
    s.xp = (s.xp || 0) + xp;
    if (win) w.record.w++; else w.record.l++;
    w.history.unshift({ w: win ? 1 : 0, me: S.hp.b, op: S.hp.p, nm: (S.peerName || 'البوت'), d: Date.now() });
    if (w.history.length > 20) w.history.length = 20;
    saveStore(s);
    bumpMission('played', 1);
    if (win) bumpMission('wins', 1);
    if (S.online) bumpMission('online', 1);
    return { coins: coins, xp: xp };
  }
  // ---------- missions: three simple goals, progress kept in the same local store ----------
  const MISSIONS = [
    { id: 'wins3',   key: 'wins',   goal: 3,  gems: 1, nm: 'اكسب ٣ ماتشات' },
    { id: 'heads5',  key: 'heads',  goal: 5,  gems: 1, nm: 'اضرب ٥ رؤوس' },
    { id: 'played5', key: 'played', goal: 5,  gems: 1, nm: 'العب ٥ ماتشات' },
    { id: 'shots20', key: 'shots',  goal: 20, gems: 1, nm: 'اضرب ٢٠ قذيفة' },
    { id: 'online1', key: 'online', goal: 1,  gems: 1, nm: 'العب ماتش أونلاين' }
  ];
  function missionState() {
    const s = st();
    if (!s.missions) s.missions = { wins: 0, heads: 0, played: 0, shots: 0, online: 0, claimed: {} };
    const m = s.missions;
    if (!m.claimed) m.claimed = {};
    return { s: s, m: m };
  }
  function bumpMission(key, by) {
    const q = missionState();
    q.m[key] = (q.m[key] || 0) + (by || 1);
    saveStore(q.s);
    return claimMissions();
  }
  // every finished mission pays out once
  function claimMissions() {
    const q = missionState();
    let paid = 0;
    MISSIONS.forEach(function (M) {
      if (!q.m.claimed[M.id] && (q.m[M.key] || 0) >= M.goal) {
        q.m.claimed[M.id] = 1; q.s.gems = (q.s.gems || 0) + M.gems; paid += M.gems;
      }
    });
    if (paid) { saveStore(q.s); refreshChip(); toast('مهمة خلصت: +' + paid + ' ماسة'); }
    return paid;
  }
  function renderMissions() {
    const box = document.getElementById('war-mis-list');
    if (!box) return;
    const q = missionState();
    let html = '';
    MISSIONS.forEach(function (M) {
      const done = !!q.m.claimed[M.id];
      const n = Math.min(M.goal, q.m[M.key] || 0);
      const pct = Math.round(n / M.goal * 100);
      html += '<div class="mrow' + (done ? ' done' : '') + '">' +
        '<div class="mtop"><span class="mnm">' + M.nm + '</span>' +
        '<span class="mcoin">+' + M.gems + ' ماسة</span></div>' +
        '<div class="mbar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="mfoot"><span>' + n + ' / ' + M.goal + '</span>' +
        (done ? '<span class="mdone">خلصت ✓</span>' : '') + '</div></div>';
    });
    box.innerHTML = html;
  }

  function buildEmotes() {
    const bar = document.getElementById('war-emotes');
    if (!bar || bar.childElementCount) return;
    ['heart', 'laugh', 'fire', 'angry'].forEach(function (k) {
      const b = document.createElement('button');
      b.innerHTML = ICONS[k];
      b.addEventListener('click', function () { sendEmote(k); });
      bar.appendChild(b);
    });
  }
  function sendEmote(k) {
    S.emote = { who: 'p', k: k, t: 0 };
    if (S.net && S.net.publish) { try { S.net.publish(S.topic, { t: 'em', k: k }); } catch (e) {} }
  }

  // ---------- sound ----------
  let NOISE = null, chargeOsc = null, chargeGain = null;
  function ac() { try { return (root.AudioBus && root.AudioBus.ctx()) || null; } catch (e) { return null; } }
  function out(a) { try { return (root.AudioBus && root.AudioBus.dest('sfx')) || a.destination; } catch (e) { return a.destination; } }
  function noiseBuf(a) {
    if (NOISE && NOISE.sampleRate === a.sampleRate) return NOISE;
    const n = Math.floor(a.sampleRate * 0.8);
    NOISE = a.createBuffer(1, n, a.sampleRate);
    const d = NOISE.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    return NOISE;
  }
  function tone(f0, f1, dur, type, vol, delay, dest) {
    const a = ac(); if (!a) return;
    const t = a.currentTime + (delay || 0);
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.15, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || out(a));
    o.start(t); o.stop(t + dur + 0.03);
  }
  function noise(dur, vol, f0, f1, q) {
    const a = ac(); if (!a) return;
    const t = a.currentTime;
    const src = a.createBufferSource(); src.buffer = noiseBuf(a);
    const bp = a.createBiquadFilter(); bp.type = 'lowpass';
    bp.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) bp.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    bp.Q.value = q || 1;
    const g = a.createGain();
    g.gain.setValueAtTime(vol || 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g); g.connect(out(a));
    src.start(t); src.stop(t + dur + 0.02);
  }
  // a launch has to be soft on the ear: short, low-passed, quiet, and never a square wave
  // a short, soft boom: low sine that falls away fast, a whisper of low-passed noise,
  // nothing sharp and nothing near full scale, so it never clips
  function sndBoom(i) {
    const a = ac(); if (!a) return;
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 0.5;
    lp.connect(out(a));
    const heavy = i === 1 ? 1 : (i === 2 ? 0.7 : 0.85);
    tone(110, 42, 0.34 * heavy + 0.12, 'sine', 0.13 * heavy, 0, lp);
    tone(74, 40, 0.26, 'sine', 0.07 * heavy, 0.01, lp);
    noise(0.16, 0.06 * heavy, 500, 120, 0.7);
  }
  // the hit itself: a thud plus a crack, louder and heavier the more damage it did
  function sndImpact(dmg) {
    const k = Math.max(0.25, Math.min(1, dmg / 34));
    tone(190 - k * 60, 48, 0.18 + k * 0.12, 'sine', 0.22 + k * 0.25);
    noise(0.10 + k * 0.10, 0.20 + k * 0.35, 3400, 600, 1.1);
    tone(1200, 300, 0.07, 'square', 0.05 + k * 0.07, 0.01);
  }
  function sndEnd(win) {
    const notes = win ? [523, 659, 784, 1046] : [392, 330, 262];
    notes.forEach(function (f, i) { tone(f, f, 0.22, 'triangle', 0.16, i * 0.13); });
  }

  // ---------- layout ----------
  function resize() {
    const c = S.cvs;
    const w = c.clientWidth, h = c.clientHeight;
    S.dpr = Math.min(root.devicePixelRatio || 1, 2.5);
    c.width = Math.round(w * S.dpr); c.height = Math.round(h * S.dpr);
    const s = Math.min(w / W, h / H);
    S.scale = s; S.ox = (w - W * s) / 2; S.oy = (h - H * s) / 2;
  }
  function toWorld(px, py) {
    const r = S.cvs.getBoundingClientRect();
    return { x: (px - r.left - S.ox) / S.scale, y: (py - r.top - S.oy) / S.scale };
  }

  // ---------- helpers ----------
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function muzzle(who) {
    const p = charPos(who);
    return { x: p.x + (who === 'p' ? 26 : -26), y: p.y - 96 };
  }
  // tuned so the full-power shell lands at 1031 px: the 720 px between the two fighters is
  // 70% of that, so a hit needs a real angle and power, not a straight poke
  function speedOf(pow, w) { return (260 + pow * 6.25) * w.spd; }
  function launch(who, ang, pow, w) {
    const m = muzzle(who);
    const a = ang * Math.PI / 180;
    const v = speedOf(pow, w);
    return { x: m.x, y: m.y, vx: Math.cos(a) * v * (who === 'p' ? 1 : -1), vy: -Math.sin(a) * v,
             w: WEAPONS.indexOf(w), who: who, t: 0 };
  }
  function step(s, dt) {
    const w = WEAPONS[s.w];
    s.vy += GRAV * w.grav * dt;
    s.vx += S.wind * 2.0 * dt;           // the number on screen times two: wind has to be felt
    s.x += s.vx * dt; s.y += s.vy * dt; s.t += dt;
    return s;
  }

  // ---------- damage ----------
  function boom(x, y, w) {
    S.flash = 1; S.shake = 1;
    sndBoom(WEAPONS.indexOf(w));
    // the hit leaves something behind: a scorch on the ground, smoke, and dust
    S.scorch.push({ x: x, y: groundY(x), r: w.rad * 0.55, t: 0 });
    if (S.scorch.length > 6) S.scorch.shift();
    S.rings.push({ x: x, y: y, t: 0, r: w.rad });
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(80, 520);
      S.parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, life: rnd(0.3, 0.9), t: 0,
                     r: rnd(2, 7), c: i % 4 === 0 ? '#FFF3C4' : (i % 3 ? '#F0A24A' : '#E2703A') });
    }
    for (let i = 0; i < 10; i++) {
      S.smoke.push({ x: x + rnd(-30, 30), y: y + rnd(-20, 10), vx: rnd(-40, 40), vy: rnd(-90, -30),
                     r: rnd(18, 40), life: rnd(0.7, 1.4), t: 0 });
    }
    for (let i = 0; i < 12; i++) {                       // dust off the ground
      const gx = clamp(x + rnd(-70, 70), 10, W - 10);
      S.parts.push({ x: gx, y: groundY(gx) - 4, vx: rnd(-160, 160), vy: rnd(-260, -60),
                     life: rnd(0.4, 0.9), t: 0, r: rnd(3, 8), c: 'rgba(196,180,140,.9)' });
    }
    let anyone = false;
    ['p', 'b'].forEach(function (who) {
      const p = charPos(who);
      // the fighter is a tall body, not a point: measure to the nearest spot on it
      const topY = p.y - 185, botY = p.y - 8;
      const cy2 = Math.max(topY, Math.min(botY, y));
      const d = Math.hypot(p.x - x, cy2 - y);
      if (d < w.rad + 16) {
        // where it landed on the body decides the damage: head, body or legs
        const rel = (y - p.y);                  // negative is higher up the body
        const zone = rel < -120 ? 'head' : (rel < -50 ? 'body' : 'legs');
        const mult = zone === 'head' ? 1.5 : (zone === 'body' ? 1 : 0.7);
        if (zone === 'head' && who === 'b') bumpMission('heads', 1);
        const dmg = Math.round(w.dmg * (1 - d / w.rad * 0.65) * mult);
        S.hp[who] = Math.max(0, S.hp[who] - dmg);
        if (who === 'p') sndSay(HIT_SAY); else sndSay(DEAL_SAY);
        S.dmg.push({ x: p.x, y: p.y - 150, v: dmg, t: 0, z: zone });
        sndImpact(dmg);
        face(who, 'hurt', 1.4);
        S.knock[who] = (p.x < x ? -1 : 1) * Math.min(1, 40 / Math.max(20, d)) * 34;
        anyone = true;
      }
    });
    hud();
    if (anyone) {
      const other = S.hp.p === S.hp.b ? null : null;
      const shooter = (S.turn === 'p' ? 'p' : 'b');
      if (S.hp[shooter === 'p' ? 'b' : 'p'] < 100) face(shooter, 'happy', 1.6);
    }
  }
  function face(who, kind, secs) { S.face[who] = kind; S.faceT[who] = secs; }
  function pickBotWeapon() {
    const ok = []; WEAPONS.forEach(function (wp, i) { if (weaponUnlocked(i)) ok.push(i); });
    return ok.length ? ok[Math.floor(Math.random() * ok.length)] : 0;
  }

  // ---------- speech: the fighters talk ----------
  // The lines the user approved. One is picked at random per hit so it never sounds looped.
  const HIT_SAY = ['hit1', 'hit2', 'hit3'];   // your fighter gets hit
  const DEAL_SAY = ['deal1', 'deal2'];        // you land a hit
  let voiceLoaded = false;
  function preloadVoice() {
    if (voiceLoaded) return; voiceLoaded = true;
    try { if (root.AudioBus) root.AudioBus.preload(); } catch (e) {}
  }
  function sndSay(list) {
    try {
      if (!root.AudioBus || !list.length) return;
      const name = list[Math.floor(Math.random() * list.length)];
      root.AudioBus.play(name, { bus: 'voice', gap: 1.2 });
    } catch (e) {}
  }

  // ---------- turn flow ----------
  function afterShot() {
    if (!S.online) { nextTurn(); return; }
    if (S.role === 'host') {
      // the host is the referee: it already played the shot locally, so the damage stands and
      // it only has to hand the turn over and tell the guest the new state
      S.turn = S.turn === 'p' ? 'b' : 'p';
      S.turnT = 20; S.wind = Math.round(rnd(-40, 40)); S.phase = 'aim';
      if (S.hp.p <= 0 || S.hp.b <= 0) { S.phase = 'over'; sndEnd(S.hp.b <= 0); awardMatch(S.hp.b <= 0); hud(); }
      netSend(stateMsg());
      hud();
    } else {
      // the guest waits for the host's word: it never decides a turn or a score on its own
      S.phase = 'aim';
      hud();
    }
  }
  function nextTurn() {
    if (S.hp.p <= 0 || S.hp.b <= 0) {
      S.phase = 'over'; sndEnd(S.hp.b <= 0);
      const reward = awardMatch(S.hp.b <= 0);
      banner(S.hp.b <= 0 ? 'كسبت! 🏆' : 'خسرت');
      const rc = document.getElementById('war-reward');
      if (rc) rc.textContent = '+' + reward.coins + ' كوين · +' + reward.xp + ' XP';
      hud(); refreshChip();
      return;
    }
    if (S.shots.p >= 8 && S.shots.b >= 8) { S.phase = 'over'; banner(S.hp.p === S.hp.b ? 'تعادل' : (S.hp.p > S.hp.b ? 'كسبت! 🏆' : 'خسرت')); return; }
    S.turn = S.turn === 'p' ? 'b' : 'p';
    S.turnT = 20;
    S.moveLeft = S.moveMax;                            // twenty seconds a turn, then it passes
    S.wind = Math.round(rnd(-40, 40));
    S.phase = 'aim';
    banner(S.turn === 'p' ? 'دورك' : 'دور الخصم');
    if (S.turn === 'b' && !S.online) setTimeout(botTurn, 900);
  }
  function banner(t) { S.banner = t; S.bannerT = 1.6; hud(); }

  const GAME_URL = 'https://diabhelmia.github.io/';
  /* owner unlock: the code itself is not written here, only a salted hash of it */
  const OWNER_SALT = 'mdf3ya', OWNER_H = 444455952;
  function h32(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
  }
  // ownership is kept in two places: the game store and its own key, so neither a store reset
  // nor a version change can ever make the owner type the code again
  const OWNER_KEY = 'madf3ya.owner';
  function isOwner() {
    try { if (localStorage.getItem(OWNER_KEY) === '1') return true; } catch (e) {}
    const s = st();
    if (s && s.owner) { try { localStorage.setItem(OWNER_KEY, '1'); } catch (e) {} return true; }
    return false;
  }
  function activateOwner() {
    const s = st();
    s.owner = true;
    try { localStorage.setItem(OWNER_KEY, '1'); } catch (e) {}
    s.coins = 999999;
    s.gems = 9999;
    s.xp = 500000;
    s.war = s.war || {};
    s.war.owned = WEAPON_META.map(function (m) { return m.id; });
    s.war.chars = CHARS.map(function (c) { return c.id; });
    saveStore(s);
    refreshChip(); renderShop(); hud();
    toast('أهلاً بيك يا صاحب اللعبة');
  }
  // the shop code: case sensitive, kept only as a salted hash
  const SHOP_H = 1214401100;
  function tryShopCode(v) {
    if (h32(OWNER_SALT + String(v || '').trim()) === SHOP_H) { activateOwner(); return true; }
    toast('كود غلط');
    return false;
  }
  function tryOwner(v) {
    if (h32(OWNER_SALT + String(v || '').trim().toLowerCase()) === OWNER_H) { activateOwner(); return true; }
    toast('كود غلط');
    return false;
  }
  function copyText(t) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).then(function () { toast('اتنسخ، ابعته لصاحبك'); },
          function () { legacyCopy(t); });
        return;
      }
    } catch (e) {}
    legacyCopy(t);
  }
  function legacyCopy(t) {
    try {
      const ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      toast(ok ? 'اتنسخ، ابعته لصاحبك' : t);
    } catch (e) { toast(t); }
  }
  // Sharing has to work inside the Android app, where the web share sheet does not exist.
  // 1) the app's own chooser (WhatsApp and everything else) 2) wa.me 3) copy the whole message.
  function doShare(text, url, title) {
    const full = text + (url ? '\n' + url : '');
    try {
      if (root.Android && typeof root.Android.share === 'function') {
        root.Android.share(full);
        copyText(full);
        return;
      }
    } catch (e) {}
    try {
      if (navigator.share) {
        const data = { title: title || 'مدفعية', text: text };
        if (url) data.url = url;
        if (!navigator.canShare || navigator.canShare(data)) {
          navigator.share(data).catch(function () { copyText(full); });
          return;
        }
      }
    } catch (e) {}
    try {
      const wa = 'https://wa.me/?text=' + encodeURIComponent(full);
      const win = root.open(wa, '_blank');
      if (win) { copyText(full); return; }
    } catch (e) {}
    copyText(full);
  }
  function roomMsg(code) {
    return 'العب معايا مدفعية\nكود الغرفة: ' + code + '\nافتح اللينك ده وهتدخل الغرفة على طول:\n' +
      GAME_URL + '?room=' + code;
  }
  function shareRoom() {
    const code = S.room || '';
    if (!code) { toast('اعمل غرفة الأول'); return; }
    doShare(roomMsg(code), '', 'مدفعية — غرفة ' + code);
  }
  function shareGame() {
    doShare('العب مدفعية معايا', GAME_URL, 'مدفعية');
  }
  function shareResult() {
    const won = S.hp.b <= 0;
    const them = S.online ? 'صاحبك' : 'الخصم';
    const txt = (won ? 'كسبت ' + them : 'خسرت من ' + them) + ' في مدفعية\n' +
      'نتيجة ' + Math.round(S.hp.p) + ' - ' + Math.round(S.hp.b) + '\n' + GAME_URL;
    doShare(txt, GAME_URL, 'مدفعية');
  }
  function walk(dir) {
    if (S.phase !== 'aim' || S.turn !== 'p' || S.moveLeft <= 0) return;
    const step = Math.min(15, S.moveLeft);
    const me = S.pos.p, them = S.pos.b;
    let nx = me + dir * step;
    nx = clamp(nx, 70, W - 70);
    if (Math.abs(nx - them) < 200) { toast('قربت أوي من الخصم'); return; }
    S.pos.p = nx;
    S.moveLeft -= Math.abs(nx - me);
    hud();
  }
  // undo the shot before it leaves: the aim goes back to the starting angle and power
  function cancelAim() {
    if (S.phase !== 'aim' || S.turn !== 'p') return;
    S.aim.cancel = true;
    S.aim.drag = false;
    S.aim.px = null; S.aim.py = null;
    S.aim.ang = 45; S.aim.pow = 55;
    hud();
    toast('اتلغت، صوّب من الأول');
  }

  function fire() {
    if (S.phase !== 'aim' || S.turn !== 'p') return;
    if (!weaponUnlocked(S.weapon)) { toast('السلاح ده مقفول'); return; }
    const w = WEAPONS[S.weapon];
    S.shots.p++;
    bumpMission('shots', 1);
    S.shell = launch('p', S.aim.ang, S.aim.pow, w);
    S.phase = 'fly';
    if (S.online) netSend({ t: 'shot', ang: Math.round(S.aim.ang * 10) / 10, pow: Math.round(S.aim.pow), w: S.weapon, x: Math.round(S.pos.p) });
    hud();
  }

  // three bot levels: the same aim solver, a wider or narrower miss and a coarser or finer search
  const DIFF = {
    easy: { nm: 'سهل',  err: 190, astep: 8, pstep: 12 },
    mid:  { nm: 'متوسط', err: 62,  astep: 4, pstep: 6 },
    hard: { nm: 'صعب',  err: 16,  astep: 2, pstep: 3 }
  };
  function diffNow() {
    let k = 'mid';
    try { k = localStorage.getItem('war.diff') || 'mid'; } catch (e) {}
    return DIFF[k] ? k : 'mid';
  }
  function setDiff(k) {
    if (!DIFF[k]) return;
    try { localStorage.setItem('war.diff', k); } catch (e) {}
    paintDiff();
  }
  function paintDiff() {
    const k = diffNow();
    document.querySelectorAll('#war-diff .df').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-d') === k);
    });
  }

  // the bot: solve the arc, then miss by a little so it is beatable
  function botTurn() {
    if (S.phase === 'over' || !S.open || S.online) return;
    const w = WEAPONS[S.botWeapon | 0] || WEAPONS[0];
    const from = muzzle('b'), to = charPos('p');
    const D = DIFF[diffNow()];
    const err = rnd(-D.err, D.err);
    let best = { ang: 45, pow: 60, score: 1e9 };
    for (let ang = 15; ang <= 75; ang += D.astep) {
      for (let pow = 30; pow <= 100; pow += D.pstep) {
        const s = launch('b', ang, pow, w);
        let x = s.x, y = s.y, vx = s.vx, vy = s.vy, hit = null;
        for (let i = 0; i < 900 && !hit; i++) {
          vy += GRAV * w.grav / 120; vx += S.wind * 2.0 / 120;
          x += vx / 120; y += vy / 120;
          if (y > groundY(x)) hit = { x: x, y: y };
          if (x < 0 || x > W) break;
        }
        if (!hit) continue;
        const d = Math.hypot(hit.x - (to.x + err), hit.y - to.y);
        if (d < best.score) best = { ang: ang, pow: pow, score: d };
      }
    }
    S.aim.ang = best.ang; S.aim.pow = best.pow;
    S.shots.b++;
    S.shell = launch('b', best.ang, best.pow, w);
    S.phase = 'fly';
    hud();
  }

  // ---------- drawing ----------
  function draw() {
    const c = S.ctx, dpr = S.dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = S.cvs.clientWidth, h = S.cvs.clientHeight;
    c.clearRect(0, 0, w, h);
    const sh = S.shake * 9;
    c.save();
    c.translate(S.ox + (Math.random() - 0.5) * sh, S.oy + (Math.random() - 0.5) * sh);
    c.scale(S.scale, S.scale);

    // ---- sky ----
    const MP = mapNow();
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, MP.sky[0]); sky.addColorStop(0.35, MP.sky[1]); sky.addColorStop(0.7, MP.sky[2]); sky.addColorStop(1, MP.sky[3]);
    c.fillStyle = sky; c.fillRect(0, 0, W, H);

    // sun with a soft glow
    const sx = 760, sy = 210;
    const glow = c.createRadialGradient(sx, sy, 20, sx, sy, 260);
    glow.addColorStop(0, MP.sun); glow.addColorStop(1, 'rgba(255,246,200,0)');
    c.fillStyle = glow; c.beginPath(); c.arc(sx, sy, 260, 0, Math.PI * 2); c.fill();
    c.fillStyle = MP.sun; c.beginPath(); c.arc(sx, sy, 52, 0, Math.PI * 2); c.fill();

    // clouds: soft stacked ellipses, drifting slowly
    function cloud(cx, cy, k, alpha) {
      c.globalAlpha = alpha;
      c.fillStyle = '#FFFFFF';
      [[0, 0, 62], [-52, 12, 44], [54, 10, 48], [-18, -22, 40], [26, -18, 34]].forEach(function (e) {
        c.beginPath(); c.ellipse(cx + e[0] * k, cy + e[1] * k, e[2] * k, e[2] * k * 0.62, 0, 0, Math.PI * 2); c.fill();
      });
      c.globalAlpha = 1;
    }
    const drift = (S.t * 6) % (W + 400);
    cloud(((300 + drift) % (W + 400)) - 200, 250, 1.0, .75);
    cloud(((820 + drift * 0.6) % (W + 400)) - 200, 150, 0.75, .55);
    cloud(((120 + drift * 0.8) % (W + 400)) - 200, 400, 0.9, .40);

    // ---- far mountains ----
    c.fillStyle = MP.far;
    c.beginPath(); c.moveTo(0, H);
    const FA = MP.id === 'city' ? 0.25 : 1;
    for (let x = 0; x <= W; x += 10) c.lineTo(x, 700 + FA * (150 * Math.sin(x / 380 + 1.2) + 70 * Math.sin(x / 150 + 0.4)));
    c.lineTo(W, H); c.closePath(); c.fill();

    // ---- mid hills ----
    c.fillStyle = MP.mid;
    c.beginPath(); c.moveTo(0, H);
    for (let x = 0; x <= W; x += 10) c.lineTo(x, 880 + 0.7 * (80 * Math.sin(x / 300 + 2.4) + 34 * Math.sin(x / 120 + 1)));
    c.lineTo(W, H); c.closePath(); c.fill();

    // trees on the mid hills
    function tree(tx, ty, k) {
      c.fillStyle = '#3E5B45';
      c.fillRect(tx - 6 * k, ty - 40 * k, 12 * k, 42 * k);
      c.fillStyle = '#3F7C57';
      [[0, -58, 34], [-24, -44, 26], [24, -44, 26]].forEach(function (e) {
        c.beginPath(); c.arc(tx + e[0] * k, ty + e[1] * k, e[2] * k, 0, Math.PI * 2); c.fill();
      });
      c.fillStyle = 'rgba(255,255,255,.12)';
      c.beginPath(); c.arc(tx - 8 * k, ty - 62 * k, 16 * k, 0, Math.PI * 2); c.fill();
    }
    function cactus(cx, cy, k) {
      c.fillStyle = '#3F7C57';
      c.fillRect(cx - 7 * k, cy - 52 * k, 14 * k, 54 * k);
      c.fillRect(cx - 24 * k, cy - 36 * k, 10 * k, 22 * k);
      c.fillRect(cx - 24 * k, cy - 20 * k, 20 * k, 9 * k);
      c.fillRect(cx + 14 * k, cy - 44 * k, 10 * k, 24 * k);
      c.fillRect(cx + 4 * k, cy - 28 * k, 20 * k, 9 * k);
    }
    function pine(cx, cy, k) {
      c.fillStyle = '#2F4A55';
      c.fillRect(cx - 5 * k, cy - 34 * k, 10 * k, 36 * k);
      c.fillStyle = '#2E6B5E';
      [[-30, -30], [-38, -52], [-44, -74]].forEach(function (e) {
        c.beginPath(); c.moveTo(cx, cy + e[1] * k);
        c.lineTo(cx - 30 * k, cy + e[0] * k); c.lineTo(cx + 30 * k, cy + e[0] * k); c.closePath(); c.fill();
      });
      c.fillStyle = 'rgba(255,255,255,.75)';
      c.beginPath(); c.moveTo(cx, cy - 88 * k); c.lineTo(cx - 16 * k, cy - 70 * k);
      c.lineTo(cx + 16 * k, cy - 70 * k); c.closePath(); c.fill();
    }
    function block(cx, cy, k, hh, ww) {
      c.fillStyle = '#2C3648';
      c.fillRect(cx - ww * k / 2, cy - hh * k, ww * k, hh * k);
      c.fillStyle = 'rgba(255,214,150,.75)';
      for (let yy = cy - hh * k + 10; yy < cy - 8; yy += 16) {
        for (let xx = cx - ww * k / 2 + 6; xx < cx + ww * k / 2 - 8; xx += 14) {
          if ((Math.round(xx) + Math.round(yy)) % 3) continue;
          c.fillRect(xx, yy, 6, 7);
        }
      }
    }
    if (MP.prop === 'tree') { tree(70, 930, .9); tree(320, 905, .7); tree(700, 918, .8); tree(940, 935, .95); }
    else if (MP.prop === 'cactus') { cactus(120, 940, .9); cactus(620, 930, .8); cactus(1010, 946, 1); }
    else if (MP.prop === 'pine') { pine(140, 936, .85); pine(520, 924, .7); pine(980, 940, .9); }
    else { block(150, 940, 1, 150, 70); block(360, 948, 1, 210, 80); block(640, 944, 1, 170, 64); block(920, 950, 1, 230, 84); }

    // rocks
    c.fillStyle = MP.id === 'snow' ? '#8FA6B4' : (MP.id === 'desert' ? '#B08B5C' : '#6B7A72');
    [[180, 948, 26, 14], [560, 940, 20, 11], [860, 952, 30, 16]].forEach(function (r) {
      c.beginPath(); c.ellipse(r[0], r[1], r[2], r[3], 0, 0, Math.PI * 2); c.fill();
    });

    // ---- the ground the fighters stand on ----
    const gr = c.createLinearGradient(0, 900, 0, H);
    gr.addColorStop(0, MP.g1); gr.addColorStop(0.45, MP.g2); gr.addColorStop(1, MP.g3);
    c.fillStyle = gr;
    c.beginPath(); c.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) c.lineTo(x, groundY(x));
    c.lineTo(W, H); c.closePath(); c.fill();
    // bright edge of the turf
    c.strokeStyle = MP.edge; c.lineWidth = 6; c.beginPath();
    for (let x = 0; x <= W; x += 8) { const y = groundY(x); if (x === 0) c.moveTo(x, y); else c.lineTo(x, y); }
    c.stroke();
    // grass tufts and pebbles along the line
    for (let x = 12; x < W; x += 46) {
      const y = groundY(x);
      c.strokeStyle = MP.tuft; c.lineWidth = 3;
      c.beginPath(); c.moveTo(x, y - 2); c.lineTo(x - 6, y - 18); c.stroke();
      c.beginPath(); c.moveTo(x + 4, y - 2); c.lineTo(x + 9, y - 15); c.stroke();
    }
    for (let x = 30; x < W; x += 97) {
      const y = groundY(x);
      c.fillStyle = 'rgba(120,130,110,.55)';
      c.beginPath(); c.ellipse(x, y + 14, 9, 5, 0, 0, Math.PI * 2); c.fill();
    }

    // ---- rocks standing in the way ----
    rocks().forEach(function (o) {
      const gy = groundY(o.x);
      c.fillStyle = 'rgba(0,0,0,.22)';
      c.beginPath(); c.ellipse(o.x + 4, gy + 4, o.r * 1.15, o.r * 0.34, 0, 0, Math.PI * 2); c.fill();
      const rg = c.createLinearGradient(o.x, gy - o.r * 1.8, o.x, gy + 6);
      rg.addColorStop(0, '#9AA6AC'); rg.addColorStop(0.55, '#6C777E'); rg.addColorStop(1, '#3F484E');
      c.fillStyle = rg;
      c.beginPath();
      c.moveTo(o.x - o.r, gy + 2);
      c.lineTo(o.x - o.r * 0.75, gy - o.r * 1.15);
      c.lineTo(o.x - o.r * 0.1, gy - o.r * 1.7);
      c.lineTo(o.x + o.r * 0.6, gy - o.r * 1.25);
      c.lineTo(o.x + o.r, gy + 2);
      c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,255,255,.18)';
      c.beginPath(); c.moveTo(o.x - o.r * 0.6, gy - o.r * 1.05);
      c.lineTo(o.x - o.r * 0.1, gy - o.r * 1.6); c.lineTo(o.x + o.r * 0.15, gy - o.r * 1.1);
      c.closePath(); c.fill();
    });

    // scorch marks stay on the ground
    S.scorch.forEach(function (s2) {
      c.globalAlpha = Math.min(0.5, 0.5 - s2.t * 0.01);
      c.fillStyle = '#1E2418';
      c.beginPath(); c.ellipse(s2.x, s2.y + 4, s2.r, s2.r * 0.34, 0, 0, Math.PI * 2); c.fill();
    });
    c.globalAlpha = 1;

    // characters
    drawChar(c, 'p', '#3E8E5A', '#2A5F3C');
    drawChar(c, 'b', '#C0492E', '#8A2F1C');

    // aim line + power arc (only on the player's turn, only while aiming)
    if (S.phase === 'aim' && S.turn === 'p') drawAim(c);

    // shell
    if (S.shell) {
      const s = S.shell, w = WEAPONS[s.w];
      c.save();
      c.translate(s.x, s.y);
      if (w.id === 'rocket') {
        const a = Math.atan2(s.vy, s.vx);
        c.rotate(a);
        c.fillStyle = '#E6E9EC'; c.fillRect(-16, -5, 30, 10);
        c.fillStyle = '#E2703A'; c.beginPath(); c.moveTo(16, -6); c.lineTo(26, 0); c.lineTo(16, 6); c.fill();
      } else {
        c.fillStyle = w.id === 'bomb' ? '#2B2B2B' : '#3A3A3A';
        c.beginPath(); c.arc(0, 0, w.r, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,255,255,.35)';
        c.beginPath(); c.arc(-w.r * 0.3, -w.r * 0.3, w.r * 0.32, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }

    // explosion ring
    S.rings.forEach(function (r) {
      const k = r.t / 0.45;
      c.globalAlpha = Math.max(0, 0.75 * (1 - k));
      c.strokeStyle = '#FFD79A'; c.lineWidth = 7 * (1 - k) + 1;
      c.beginPath(); c.arc(r.x, r.y, r.r * (0.4 + k * 1.5), 0, Math.PI * 2); c.stroke();
    });
    c.globalAlpha = 1;

    // smoke
    S.smoke.forEach(function (m) {
      c.globalAlpha = Math.max(0, 0.42 * (1 - m.t / m.life));
      c.fillStyle = '#6B6B63';
      c.beginPath(); c.arc(m.x, m.y, m.r, 0, Math.PI * 2); c.fill();
    });
    c.globalAlpha = 1;

    // particles
    S.parts.forEach(function (p) {
      c.globalAlpha = Math.max(0, 1 - p.t / p.life);
      c.fillStyle = p.c;
      c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
    });
    c.globalAlpha = 1;

    // damage numbers
    S.dmg.forEach(function (d) {
      c.globalAlpha = Math.max(0, 1 - d.t / 1.2);
      const head = d.z === 'head', legs = d.z === 'legs';
      c.fillStyle = head ? '#FFD75E' : (legs ? '#BFD6E0' : '#FFFFFF');
      c.font = '900 ' + (head ? 56 : (legs ? 38 : 46)) + 'px system-ui';
      c.textAlign = 'center';
      c.fillText('-' + d.v, d.x, d.y - d.t * 60);
      if (head || legs) {
        c.font = '900 22px system-ui';
        c.fillText(head ? 'في الراس ×1.5' : 'في الرجل ×0.7', d.x, d.y - d.t * 60 + 24);
      }
    });
    c.globalAlpha = 1;

    // wind arrow on the ground
    c.save();
    c.translate(W / 2, 1230);
    c.globalAlpha = .55;
    c.strokeStyle = '#FFF'; c.lineWidth = 5; c.beginPath();
    const wl = Math.abs(S.wind) * 1.1;
    c.moveTo(-wl / 2 * Math.sign(S.wind || 1), 0); c.lineTo(wl / 2 * Math.sign(S.wind || 1), 0);
    c.stroke();
    c.restore();

    // white flash on explosion
    if (S.flash > 0) { c.fillStyle = 'rgba(255,255,255,' + (S.flash * 0.5) + ')'; c.fillRect(0, 0, W, H); }
    c.restore();
  }

  function drawChar(c, who) {
    const base = charPos(who);
    const kx = S.knock[who] || 0;
    const CH = charById(who === 'p' ? S.myChar : S.peerChar);
    const dir = who === 'p' ? 1 : -1;
    drawFighter(c, CH, base.x + kx, base.y, dir, S.face[who], S.t,
      (S.phase === 'aim' && S.turn === who) ? S.aim.ang : 38, true);
    // an emote pops above the head for a couple of seconds
    if (S.emote && S.emote.who === who) {
      const k = S.emote.t;
      const lift = Math.min(1, k * 6) * 26;
      c.save();
      c.globalAlpha = Math.max(0, Math.min(1, 2.2 - k));
      c.translate(base.x, base.y - 250 - lift);
      c.fillStyle = '#FFFFFF'; c.strokeStyle = '#1B2A33'; c.lineWidth = 4;
      c.beginPath(); c.arc(0, 0, 40, 0, Math.PI * 2); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(-10, 34); c.lineTo(2, 56); c.lineTo(14, 34); c.closePath(); c.fill(); c.stroke();
      const path = { heart: 'M0 12 C-14 2 -20 -8 -12 -14 C-6 -18 0 -12 0 -8 C0 -12 6 -18 12 -14 C20 -8 14 2 0 12 Z',
                     laugh: 'M-14 -2 A14 14 0 0 0 14 -2 Z',
                     fire: 'M0 -18 C8 -6 14 -4 14 4 A14 14 0 0 1 -14 4 C-14 -2 -6 -4 -2 -12 C-1 -8 0 -6 2 -4 C4 -8 2 -14 0 -18 Z',
                     angry: 'M-12 -6 L-2 -2 M12 -6 L2 -2 M-8 8 A8 8 0 0 0 8 8' }[S.emote.k] || '';
      c.save(); c.scale(1.25, 1.25);
      c.fillStyle = S.emote.k === 'heart' ? '#E0455E' : (S.emote.k === 'laugh' ? '#F5B301' : (S.emote.k === 'fire' ? '#E2703A' : '#C0492E'));
      c.strokeStyle = '#1B2A33'; c.lineWidth = 3;
      if (S.emote.k === 'angry') { c.beginPath(); c.moveTo(-12, -6); c.lineTo(-2, -2); c.moveTo(12, -6); c.lineTo(2, -2); c.moveTo(-8, 8); c.quadraticCurveTo(0, 14, 8, 8); c.stroke(); }
      else { c.beginPath(); c.fill(new Path2D(path)); }
      c.restore();
      c.restore();
    }
  }

  // one fighter, drawn the same way on the field and in the picker: big head, small chunky
  // body, thick dark lines, flat light colours
  function drawFighter(c, CH, x, y, dir, face, t, aimAng, withCannon) {
    const col = CH.col, colD = CH.colD, hair = CH.hair || colD;
    const breathe = Math.sin(t * 2.4 + (dir > 0 ? 0 : 1.7)) * 2;
    const LW = 6;
    c.save();
    c.lineJoin = 'round'; c.lineCap = 'round';

    // shadow
    c.fillStyle = 'rgba(0,0,0,.20)';
    c.beginPath(); c.ellipse(x, y + 4, 54, 15, 0, 0, Math.PI * 2); c.fill();

    // every fighter is exactly the same size: same head, same body width and height, so no
    // character is a bigger target than another. Only face, hair and clothes differ.
    const headY = y - 136, headR = 56, bodyTop = y - 100, bodyBot = y - 8;

    // legs and shoes
    c.strokeStyle = '#22303A'; c.lineWidth = LW + 6;
    c.beginPath(); c.moveTo(x - 18, bodyBot); c.lineTo(x - 22, y - 14); c.stroke();
    c.beginPath(); c.moveTo(x + 18, bodyBot); c.lineTo(x + 22, y - 14); c.stroke();
    c.fillStyle = '#2B3A46'; c.strokeStyle = '#1B2A33'; c.lineWidth = 4;
    [[-22, 1], [22, 1]].forEach(function (f) {
      const sx2 = x + (f[0] < 0 ? -24 : 20);
      c.beginPath(); c.roundRect(sx2, y - 16, 34, 16, 8); c.fill(); c.stroke();
    });

    // body
    c.fillStyle = col; c.strokeStyle = '#1B2A33'; c.lineWidth = LW;
    c.beginPath();
    c.ellipse(x, (bodyTop + bodyBot) / 2, 52, 54, 0, 0, Math.PI * 2);
    c.fill(); c.stroke();

    // clothes: a vest panel with buttons, a belt, and a collar
    const midY = (bodyTop + bodyBot) / 2;
    c.fillStyle = 'rgba(255,255,255,.30)';
    c.beginPath();
    c.roundRect(x - 18, bodyTop + 12, 36, (bodyBot - bodyTop) * 0.55, 14);
    c.fill();
    c.strokeStyle = '#1B2A33'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(x - 24, midY + 14); c.lineTo(x + 24, midY + 14); c.stroke();
    c.fillStyle = '#F5B301';
    c.beginPath(); c.roundRect(x - 8, midY + 8, 16, 12, 4); c.fill(); c.stroke();
    // collar
    c.fillStyle = 'rgba(255,255,255,.55)';
    c.beginPath(); c.moveTo(x - 18, bodyTop + 4); c.lineTo(x, bodyTop + 22); c.lineTo(x + 18, bodyTop + 4); c.closePath(); c.fill();

    // arms
    const armY = bodyTop + (bodyBot - bodyTop) * 0.35;
    const mx = x + dir * 50;
    c.strokeStyle = colD; c.lineWidth = 18; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x + dir * 22, armY); c.lineTo(mx, armY + 20); c.stroke();
    // glove
    c.fillStyle = '#2B3A46'; c.strokeStyle = '#1B2A33'; c.lineWidth = 4;
    c.beginPath(); c.arc(mx, armY + 22, 13, 0, Math.PI * 2); c.fill(); c.stroke();
    // the other arm, waving
    c.strokeStyle = colD; c.lineWidth = 16;
    c.beginPath(); c.moveTo(x - dir * 22, armY);
    c.lineTo(x - dir * 46, armY - 16 + Math.sin(t * 3) * 7); c.stroke();
    c.fillStyle = '#2B3A46'; c.strokeStyle = '#1B2A33'; c.lineWidth = 4;
    c.beginPath(); c.arc(x - dir * 46, armY - 16 + Math.sin(t * 3) * 7, 11, 0, Math.PI * 2); c.fill(); c.stroke();

    // the cannon, with a stock, two bands and a muzzle ring
    if (withCannon) {
      const bl = 88, br = 15;
      c.save();
      c.translate(mx + dir * 6, armY + 22);
      c.rotate(dir > 0 ? -aimAng * Math.PI / 180 : aimAng * Math.PI / 180);
      // stock
      c.fillStyle = '#7A4A22'; c.strokeStyle = '#3A2412'; c.lineWidth = 4;
      c.beginPath(); c.roundRect(dir > 0 ? -34 : bl - 22, -br * 0.75, 40, br * 1.5, 8); c.fill(); c.stroke();
      // barrel
      c.fillStyle = '#39424A'; c.strokeStyle = '#1B2228'; c.lineWidth = 4;
      c.beginPath(); c.roundRect(dir > 0 ? -6 : -bl + 6, -br, bl, br * 2, br * 0.7); c.fill(); c.stroke();
      // bands
      c.fillStyle = '#6E7C86';
      for (let i = 1; i <= 2; i++) {
        const bx = dir > 0 ? (-6 + bl * i / 3) : (-bl + 6 + bl * i / 3);
        c.beginPath(); c.roundRect(bx - 5, -br - 3, 10, br * 2 + 6, 4); c.fill();
      }
      // muzzle ring
      c.fillStyle = '#20262B'; c.strokeStyle = '#12181C'; c.lineWidth = 3;
      c.beginPath(); c.roundRect(dir > 0 ? bl - 24 : -bl + 2, -br - 5, 24, br * 2 + 10, 7); c.fill(); c.stroke();
      // little sight
      c.fillStyle = '#F5B301';
      c.beginPath(); c.roundRect(dir > 0 ? bl * 0.45 : -bl * 0.45, -br - 12, 9, 9, 2); c.fill();
      c.restore();
    }

    // head
    const hg = c.createRadialGradient(x - 18, headY - 22, 8, x, headY, headR);
    hg.addColorStop(0, '#FFFFFF'); hg.addColorStop(0.30, col); hg.addColorStop(1, colD);
    c.fillStyle = hg; c.strokeStyle = '#22303A'; c.lineWidth = LW;
    c.beginPath(); c.arc(x, headY, headR, 0, Math.PI * 2); c.fill(); c.stroke();

    // hair per character
    c.fillStyle = hair;
    if (CH.feat === 'curls') {                                  // a big curly halo
      const rr = headR * 0.66;
      for (let i = 0; i < 7; i++) {
        const a = -Math.PI * 0.95 + i * (Math.PI * 1.25 / 6);
        c.beginPath(); c.arc(x + Math.cos(a) * headR * 0.92, headY + Math.sin(a) * headR * 0.92, rr, 0, Math.PI * 2); c.fill();
      }
    } else if (CH.feat === 'braid') {                           // a long braid down one side
      c.beginPath(); c.arc(x, headY - headR * 0.55, headR * 0.86, Math.PI, 0); c.fill();
      for (let i = 0; i < 5; i++) {
        c.beginPath(); c.arc(x - dir * (headR * 0.95), headY + i * 22, 15 - i * 1.4, 0, Math.PI * 2); c.fill();
      }
    } else if (CH.feat === 'glasses') {                         // short side parting
      c.beginPath(); c.arc(x, headY - headR * 0.42, headR * 0.9, Math.PI * 1.05, Math.PI * 1.95); c.fill();
    } else {                                                    // flat cap
      c.beginPath(); c.arc(x, headY - headR * 0.30, headR * 0.98, Math.PI, 0); c.fill();
      c.beginPath(); c.ellipse(x + dir * headR * 0.55, headY - headR * 0.28, headR * 0.55, 12, 0, 0, Math.PI * 2); c.fill();
    }

    // eyes
    const eyeY = headY - 6, eyeDX = headR * 0.36, eyeR = headR * 0.30;
    [-eyeDX, eyeDX].forEach(function (dx) {
      if (face === 'happy') {
        c.strokeStyle = '#20262B'; c.lineWidth = 6;
        c.beginPath(); c.arc(x + dx, eyeY + 4, eyeR * 0.75, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
      } else if (face === 'hurt') {
        c.strokeStyle = '#20262B'; c.lineWidth = 6;
        c.beginPath(); c.moveTo(x + dx - 9, eyeY - 9); c.lineTo(x + dx + 9, eyeY + 9); c.stroke();
        c.beginPath(); c.moveTo(x + dx + 9, eyeY - 9); c.lineTo(x + dx - 9, eyeY + 9); c.stroke();
      } else {
        c.fillStyle = '#fff';
        c.beginPath(); c.ellipse(x + dx, eyeY, eyeR * 0.92, eyeR, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#20262B';
        c.beginPath(); c.arc(x + dx + dir * 5, eyeY + 2, eyeR * 0.45, 0, Math.PI * 2); c.fill();
      }
    });
    if (CH.feat === 'glasses') {                                // round specs over the eyes
      c.strokeStyle = '#20262B'; c.lineWidth = 4;
      c.beginPath(); c.arc(x - eyeDX, eyeY, eyeR * 1.5, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.arc(x + eyeDX, eyeY, eyeR * 1.5, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(x - eyeDX + eyeR * 1.5, eyeY); c.lineTo(x + eyeDX - eyeR * 1.5, eyeY); c.stroke();
    }

    // mouth
    c.strokeStyle = '#20262B'; c.lineWidth = 5;
    c.beginPath();
    if (face === 'happy') c.arc(x, headY + headR * 0.30, headR * 0.34, 0.12 * Math.PI, 0.88 * Math.PI);
    else if (face === 'hurt') { c.moveTo(x - headR * 0.28, headY + headR * 0.52); c.quadraticCurveTo(x, headY + headR * 0.30, x + headR * 0.28, headY + headR * 0.52); }
    else c.arc(x, headY + headR * 0.26, headR * 0.28, 0.2 * Math.PI, 0.8 * Math.PI);
    c.stroke();
    if (CH.feat === 'moustache') {                              // a bushy moustache
      c.fillStyle = hair;
      c.beginPath(); c.ellipse(x - headR * 0.26, headY + headR * 0.30, headR * 0.30, 11, 0.15, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(x + headR * 0.26, headY + headR * 0.30, headR * 0.30, 11, -0.15, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  // a head-only portrait for the picker, drawn with the same shapes as on the field
  function portrait(cvs, id) {
    const CH = charById(id);
    const c = cvs.getContext('2d');
    const w = cvs.width, h = cvs.height;
    c.clearRect(0, 0, w, h);
    c.save();
    // fit the whole fighter in the card: head top to feet is about 330 world units
    const k = Math.min(w / 330, h / 340);
    c.translate(w / 2, h - 10);
    c.scale(k, k);
    drawFighter(c, CH, 0, 0, 1, 'idle', 0, 38, false);
    c.restore();
  }

  // the scene on the home screen: the two fighters, drawn with the same art as the cards,
  // big, facing each other on a hill with a shell arcing between them
  function drawHero() {
    const cv = document.getElementById('hero-cv');
    if (!cv) return;
    const cw = 390, ch = 236;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, cw, ch);

    // the hill they stand on, lit from the sun side
    const g = c.createLinearGradient(0, 150, 0, ch);
    g.addColorStop(0, '#6BC163'); g.addColorStop(.5, '#479A4C'); g.addColorStop(1, '#2C6E3C');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(0, ch);
    c.bezierCurveTo(70, 168, 150, 150, 200, 172);
    c.bezierCurveTo(258, 196, 322, 168, cw, 150);
    c.lineTo(cw, ch); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.16)';
    c.beginPath(); c.moveTo(0, 160);
    c.bezierCurveTo(70, 168, 150, 150, 200, 172);
    c.bezierCurveTo(258, 196, 322, 168, cw, 150);
    c.lineTo(cw, 162); c.bezierCurveTo(322, 180, 258, 208, 200, 184);
    c.bezierCurveTo(150, 162, 70, 180, 0, 172); c.closePath(); c.fill();

    // the shell's arc, drawn under the fighters so it reads as going between them
    const ax = 150, ay = 152, bx = 246, by = 148, apex = 62;
    c.save();
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(255,255,255,.92)'; c.lineWidth = 7;
    c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo((ax + bx) / 2, apex, bx, by); c.stroke();
    c.strokeStyle = '#F5B301'; c.lineWidth = 4; c.setLineDash([8, 9]);
    c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo((ax + bx) / 2, apex, bx, by); c.stroke();
    c.restore();
    const sx = (ax + bx) / 2, sy = (ay + 2 * apex + by) / 4;
    c.fillStyle = '#F2D06B'; c.strokeStyle = '#8A6B12'; c.lineWidth = 2.6;
    c.beginPath(); c.arc(sx, sy, 10, 0, Math.PI * 2); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,240,180,.9)'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(sx - 16, sy + 10); c.lineTo(sx - 6, sy + 4); c.stroke();

    // the two of them, same size, each holding a cannon aimed at the other
    const k = 0.60;
    c.save(); c.translate(58, 216); c.scale(k, k);
    drawFighter(c, charById(S.myChar), 0, 0, 1, 'idle', 0.4, 30, true);
    c.restore();
    c.save(); c.translate(332, 210); c.scale(k, k);
    drawFighter(c, charById(S.peerChar), 0, 0, -1, 'idle', 1.9, 30, true);
    c.restore();
  }

  function showHome() {
    const home = document.getElementById('war-home');
    if (!home) return;
    home.classList.add('on');
    if (S.peerChar === S.myChar) {
      const others = CHARS.filter(function (c) { return c.id !== S.myChar; });
      S.peerChar = others[0].id;
    }
    drawHero();
    const row = document.getElementById('war-home-chars');
    if (row && !row.childElementCount) {
      CHARS.forEach(function (CH) {
        const card = document.createElement('button');
        card.className = 'hchar';
        const cvs = document.createElement('canvas');
        cvs.width = 150; cvs.height = 150;
        const nm = document.createElement('div');
        nm.className = 'nm'; nm.textContent = CH.name;
        card.appendChild(cvs); card.appendChild(nm);
        card.setAttribute('data-char', CH.id);
        card.addEventListener('click', function () {
          if (!charUnlocked(CH.id) && !isOwner()) { toast('الشخصية دي تفتح في لفل ' + (CHAR_META.filter(function (m) { return m.id === CH.id; })[0] || {}).lvl); return; }
          S.myChar = CH.id;
          const others = CHARS.filter(function (c) { return c.id !== CH.id; });
          S.peerChar = others[Math.floor(Math.random() * others.length)].id;
          markHomeChars();
          hud();
        });
        row.appendChild(card);
        portrait(cvs, CH.id);
      });
    }
    markHomeChars();
    refreshChip();
  }
  function markHomeChars() {
    drawHero();
    document.querySelectorAll('#war-home-chars .hchar').forEach(function (el) {
      const id = el.getAttribute('data-char');
      el.classList.toggle('sel', id === S.myChar);
      el.classList.toggle('locked', !charUnlocked(id));
    });
  }
  // start a match against the bot with the level that was picked
  function startBotMatch() {
    hideHome();
    S.online = false; S.role = null; S.net = null;
    reset();
    S.turn = 'p'; S.phase = 'aim'; S.turnT = 20;
    hud();
  }

  function hideHome() { const h = document.getElementById('war-home'); if (h) h.classList.remove('on'); }
  function openPick() {
    const box = document.getElementById('war-pick');
    if (!box) return;
    box.classList.add('on');
    document.getElementById('s-war').classList.add('picking');
    const hh = document.getElementById('war-pick-h');
    if (hh) hh.textContent = 'اختار شخصيتك';
    const grid = document.getElementById('war-pick-grid');
    grid.classList.remove('weps');
    grid.textContent = '';
    CHARS.forEach(function (CH) {
      const card = document.createElement('button');
      card.className = 'pickcard';
      const cvs = document.createElement('canvas');
      cvs.width = 220; cvs.height = 220;
      const nm = document.createElement('div');
      nm.className = 'nm';
      nm.textContent = CH.name;
      const tag = document.createElement('div');
      tag.className = 'tag';
      tag.textContent = CH.g === 'f' ? 'بنت' : 'ولد';
      card.appendChild(cvs); card.appendChild(nm); card.appendChild(tag);
      if (!charUnlocked(CH.id)) card.classList.add('locked');
      card.addEventListener('click', function () {
        if (!charUnlocked(CH.id) && !isOwner()) { toast('الشخصية دي تفتح في لفل ' + (CHAR_META.filter(function (m) { return m.id === CH.id; })[0] || {}).lvl); return; }
        chooseChar(CH.id);
      });
      grid.appendChild(card);
      portrait(cvs, CH.id);
    });
  }
  function chooseChar(id) {
    S.myChar = id;
    try { const s0 = st(); s0.war.char = id; saveStore(s0); } catch (e) {}
    const others = CHARS.filter(function (c) { return c.id !== id; });
    S.peerChar = others[Math.floor(Math.random() * others.length)].id;
    pickWeaponScreen();
  }

  // step two: one weapon for the whole match, no switching once it starts
  function pickWeaponScreen() {
    const box = document.getElementById('war-pick');
    if (!box) return;
    const h = document.getElementById('war-pick-h');
    if (h) h.textContent = 'اختار سلاحك للماتش';
    const grid = document.getElementById('war-pick-grid');
    if (!grid) return;
    grid.textContent = '';
    grid.classList.add('weps');
    WEAPONS.forEach(function (wp, i) {
      const card = document.createElement('button');
      card.className = 'pickcard';
      const ic = document.createElement('div');
      ic.className = 'wicbig';
      ic.innerHTML = WICON[wp.id] || '';
      const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = wp.name;
      const tag = document.createElement('div'); tag.className = 'tag';
      tag.textContent = 'ضرر ' + wp.dmg;
      card.appendChild(ic); card.appendChild(nm); card.appendChild(tag);
      if (!weaponUnlocked(i)) { card.classList.add('locked'); tag.textContent = 'لفل ' + WEAPON_META[i].lvl; }
      card.addEventListener('click', function () {
        if (!weaponUnlocked(i)) { toast('السلاح ده يفتح في لفل ' + WEAPON_META[i].lvl); return; }
        S.matchWeapon = i;
        box.classList.remove('on');
        document.getElementById('s-war').classList.remove('picking');
        reset();
      });
      grid.appendChild(card);
    });
    box.classList.add('on');
    document.getElementById('s-war').classList.add('picking');
  }

  function drawAim(c) {
    // never draw the aim readout while the pick screen is up
    const sw = document.getElementById('s-war');
    if (sw && sw.classList.contains('picking')) return;
    const m = muzzle('p');
    const a = S.aim.ang * Math.PI / 180;
    const w = WEAPONS[S.weapon];
    const v = speedOf(S.aim.pow, w);
    let vx = Math.cos(a) * v, vy = -Math.sin(a) * v;
    const dirX = Math.cos(a), dirY = -Math.sin(a);

    // ---- one line only: the shell's real path, leaving the muzzle ----
    let x = m.x, y = m.y, pvx = vx, pvy = vy;
    const pts = [[x, y]];
    for (let i = 0; i < 40; i++) {
      pvy += GRAV * w.grav / 60; pvx += S.wind * 2.0 / 60;
      x += pvx / 60; y += pvy / 60;
      pts.push([x, y]);
      if (y > groundY(x) || x < 0 || x > W) break;
    }
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    // the arc is dotted, exactly on the shell's path: gravity and wind already baked in
    c.setLineDash([3, 15]);
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.strokeStyle = 'rgba(18,30,40,.45)'; c.lineWidth = 11; c.stroke();
    c.strokeStyle = '#FFD75E'; c.lineWidth = 6; c.stroke();
    c.setLineDash([]);
    // the landing point
    const last = pts[pts.length - 1];
    c.fillStyle = 'rgba(18,30,40,.5)';
    c.beginPath(); c.arc(last[0], last[1], 10, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#FFD75E';
    c.beginPath(); c.arc(last[0], last[1], 6, 0, Math.PI * 2); c.fill();

    // ---- the readout next to the muzzle: numbers only, so it always reads ----
    const label = Math.round(S.aim.ang) + '°  ' + Math.round(S.aim.pow) + '%';
    c.font = '900 32px system-ui, sans-serif';
    const tw = c.measureText(label).width;
    const bx = m.x + dirX * 40 - (dirX < 0 ? tw + 24 : 0);
    const by = m.y + dirY * 40 - 78;
    c.fillStyle = 'rgba(12,30,40,.82)';
    c.beginPath(); c.roundRect(bx - 12, by - 26, tw + 24, 42, 13); c.fill();
    c.strokeStyle = 'rgba(245,179,1,.9)'; c.lineWidth = 3; c.stroke();
    c.fillStyle = '#FFFFFF';
    c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(label, bx, by - 5);
    c.restore();
  }

  // ---------- loop ----------
  function loop(now) {
    if (!S.open) return;
    const dt = Math.min(0.05, (now - (S.last || now)) / 1000);
    S.last = now; S.t += dt;
    update(dt);
    draw();
    S.raf = root.requestAnimationFrame(loop);
  }

  function update(dt) {
    S.flash = Math.max(0, S.flash - dt * 2.2);
    S.shake = Math.max(0, S.shake - dt * 3.2);
    if (S.bannerT > 0) { S.bannerT -= dt; if (S.bannerT <= 0) { S.banner = ''; hud(); } }
    S.parts.forEach(function (p) { p.t += dt; p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; });
    S.parts = S.parts.filter(function (p) { return p.t < p.life; });
    S.dmg.forEach(function (d) { d.t += dt; });
    S.dmg = S.dmg.filter(function (d) { return d.t < 1.2; });
    if (S.emote) { S.emote.t += dt; if (S.emote.t > 2.2) S.emote = null; }
    S.rings.forEach(function (r) { r.t += dt; });
    S.rings = S.rings.filter(function (r) { return r.t < 0.45; });
    S.smoke.forEach(function (m) { m.t += dt; m.x += m.vx * dt; m.y += m.vy * dt; m.vy += 40 * dt; m.r += 22 * dt; });
    S.smoke = S.smoke.filter(function (m) { return m.t < m.life; });
    ['p', 'b'].forEach(function (who) {
      if (S.faceT[who] > 0) { S.faceT[who] -= dt; if (S.faceT[who] <= 0) S.face[who] = 'idle'; }
      if (S.knock[who]) S.knock[who] *= Math.pow(0.001, dt);   // springs back
    });

    if (S.phase === 'aim') {
      // only the player is on a clock: the bot's turn has no timer and never restarts one
      if (S.turn === 'p') {
        S.turnT -= dt;
        if (S.turnT <= 0) { banner('خلص الوقت'); S.phase = 'boom'; setTimeout(function () { if (S.open) afterShot(); }, 600); }
      } else S.turnT = 0;
      hudT();
    }
    if (S.phase === 'fly' && S.shell) {
      const w = WEAPONS[S.shell.w];
      // fixed small steps: the same numbers on both phones, every time
      let acc = dt;
      while (acc > 0) {
        const h = Math.min(1 / 120, acc); acc -= h;
        step(S.shell, h);
        const s = S.shell;
        // a shell hits a body before it hits the ground
        let hitBody = null;
        ['p', 'b'].forEach(function (who) {
          if (who === s.who && s.t < 0.30) return;        // it is still leaving its own barrel
          const c2 = charPos(who);
          if (Math.hypot(s.x - c2.x, s.y - (c2.y - 78)) < 52) hitBody = c2;
        });
        if (hitBody) {
          boom(s.x, s.y, w);
          S.shell = null; S.phase = 'boom';
          setTimeout(function () { if (S.open) afterShot(); }, 700);
          break;
        }
        const rk = rocks().filter(function (o) {
          return Math.hypot(s.x - o.x, s.y - (groundY(o.x) - o.r * 0.8)) < o.r;
        })[0];
        if (rk) {
          boom(rk.x, groundY(rk.x) - rk.r, w);
          S.shell = null; S.phase = 'boom';
          banner('اتكسرت على الصخر');
          setTimeout(function () { if (S.open) afterShot(); }, 700);
          break;
        }
        if (s.y >= groundY(s.x) || s.x < -40 || s.x > W + 40 || s.y > H + 200) {
          boom(clamp(s.x, 20, W - 20), Math.min(s.y, groundY(clamp(s.x, 20, W - 20))), w);
          S.shell = null;
          S.phase = 'boom';
          setTimeout(function () { if (S.open) afterShot(); }, 700);
          break;
        }
      }
    }
  }

  // ---------- hud ----------
  function hudT() {
    const el = document.getElementById('war-clock');
    if (el) el.textContent = S.turn === 'p' ? Math.max(0, Math.ceil(S.turnT)) : '—';
    const t = document.getElementById('war-turn');
    if (t) t.textContent = S.turn === 'p' ? 'دورك' : 'دور الخصم';
  }
  function hud() {
    const set = function (id, v) { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('war-php', Math.max(0, Math.round(S.hp.p)));
    set('war-bhp', Math.max(0, Math.round(S.hp.b)));
    const bp = document.getElementById('war-pbar'), bb = document.getElementById('war-bbar');
    if (bp) bp.style.width = Math.max(0, S.hp.p) + '%';
    if (bb) bb.style.width = Math.max(0, S.hp.b) + '%';
    set('war-wind', (S.wind > 0 ? '→ ' : (S.wind < 0 ? '← ' : '') ) + Math.abs(S.wind));
    set('war-turn', S.turn === 'p' ? 'دورك' : 'دور الخصم');
    hudT();
    set('war-wep-chip', (WEAPONS[S.weapon] || WEAPONS[0]).name);
    set('war-ang', Math.round(S.aim.ang) + '°');
    set('war-pow', Math.round(S.aim.pow) + '%');
    const bn = document.getElementById('war-banner');
    if (bn) { bn.textContent = S.banner; bn.classList.toggle('on', !!S.banner); }
    const ov = document.getElementById('war-over');
    if (ov) ov.classList.toggle('on', S.phase === 'over');
    const ra = document.getElementById('war-res-ava');
    if (ra) {
      if (S.phase === 'over') {
        if (!ra._drawn) { try { portrait(ra, (st().war && st().war.char) || S.myChar || 'cat'); } catch (e) {} ra._drawn = 1; }
      } else ra._drawn = 0;
    }
    const res = document.getElementById('war-res');
    if (res) res.textContent = S.hp.b <= 0 ? 'كسبت الماتش!' : (S.hp.p <= 0 ? 'خسرت الماتش' : 'خلصت الضربات');
    document.querySelectorAll('#war-weps .wep').forEach(function (el, i) {
      if (!el.querySelector('svg')) {
        const wp = WEAPONS[i];
        el.innerHTML = '<span class="wic">' + (WICON[wp.id] || '') + '</span><span class="wnm">' + wp.name + '</span>';
      }
      el.classList.toggle('sel', i === S.weapon);
      el.classList.toggle('off', S.turn !== 'p' || S.phase !== 'aim' || !weaponUnlocked(i));
    });
    const fb = document.getElementById('war-fire');
    if (fb) fb.classList.toggle('off', S.turn !== 'p' || S.phase !== 'aim');
    const cbtn = document.getElementById('war-cancel');
    if (cbtn) cbtn.classList.toggle('off', S.turn !== 'p' || S.phase !== 'aim');
    const mv = document.getElementById('war-move');
    if (mv) {
      const on = S.turn === 'p' && S.phase === 'aim';
      mv.classList.toggle('off', !on || S.moveLeft <= 0);
      const bar = document.getElementById('war-move-bar');
      if (bar) bar.style.width = Math.max(0, Math.min(100, S.moveLeft / S.moveMax * 100)) + '%';
      const n = document.getElementById('war-move-n');
      if (n) n.textContent = Math.round(S.moveLeft);
    }
  }

  // ---------- online: one referee (the host), one shooter at a time ----------
  // Only the shot travels: angle, power and weapon. Both phones run the same simulation, so a
  // slow link changes when the shell starts moving, never where it lands. The host decides
  // the damage and whose turn is next, and every device adopts the host's numbers.
  const PREFIX = 'madf3ya/war/';
  function netOpen(room, role, attempt) {
    if (!root.Madf3yaNet) { toast('الشبكة مش جاهزة'); return; }
    attempt = attempt || 0;
    S.room = room; S.role = role;
    S.topic = PREFIX + room + (role === 'host' ? '/g' : '/s');
    const brokerIdx = attempt % 3;             // walk the brokers until the other phone answers
    const seenAtStart = root.__warMsgs || 0;
    root.Madf3yaNet.connectAny('war' + Math.random().toString(36).slice(2, 9), {
      onMessage: function (topic, obj) {
        root.__warMsgs = (root.__warMsgs || 0) + 1;
        root.__warLast = obj && obj.t;
        warMsg(obj);
      },
      onClose: function () { toast('الاتصال فصل'); }
    }, null, brokerIdx).then(function (net) {
      S.net = net;
      net.subscribe(PREFIX + room + (role === 'host' ? '/g' : '/s'));
      if (attempt) toast('بحاول تاني (' + (attempt + 1) + ')');
      if (role === 'host') { toast('الكود ' + room); net.publish(PREFIX + room + '/s', { t: 'wait', n: playerNameW() }); }
      else {
        net.publish(PREFIX + room + '/g', { t: 'join', n: playerNameW() });
        if (S.joinTimer) clearInterval(S.joinTimer);
        S.joinTimer = setInterval(function () {
          if (S.online || !S.open) { clearInterval(S.joinTimer); S.joinTimer = 0; return; }
          try { net.publish(PREFIX + room + '/g', { t: 'join', n: playerNameW() }); } catch (e) {}
        }, 900);
      }
      // nobody answered on this broker: drop it and try the next one, up to three tries
      setTimeout(function () {
        if (!S.open || (root.__warMsgs || 0) > seenAtStart || attempt >= 2) return;
        try { net.close(); } catch (e) {}
        netOpen(room, role, attempt + 1);
      }, 4000);
    }).catch(function (e) {
      if (attempt < 2) { setTimeout(function () { netOpen(room, role, attempt + 1); }, 300); return; }
      toast('مش قادر أوصل للسيرفر'); root.__warNetErr = String(e && e.message || e);
    });
  }
  function playerNameW() { try { return (root.__myName || 'لاعب'); } catch (e) { return 'لاعب'; } }
  function netSend(obj) {
    if (!S.net) return;
    try { S.net.publish(PREFIX + S.room + (S.role === 'host' ? '/s' : '/g'), obj); } catch (e) {}
  }
  function warMsg(o) {
    if (!o) return;
    if (o.n && o.t !== 'st') S.peerName = String(o.n).slice(0, 12);
    if (o.t === 'join') {
      if (S.role === 'host') {
        const first = !S.online;
        S.online = true;
        if (first) { resetOnline(); toast(S.peerName + ' دخل'); }
        netSend(stateMsg());
      }
    } else if (o.t === 'wait') {
      if (S.role === 'guest') { S.peerName = String(o.n || 'الخصم').slice(0, 12); }
    } else if (o.t === 'st') {
      S.online = true;
      if (S.joinTimer) { clearInterval(S.joinTimer); S.joinTimer = 0; }
      adoptState(o);
    } else if (o.t === 'shot') {
      // the other phone fired: play the same shot from their muzzle
      const wi = o.w | 0;                           // their weapon, only for their shell
      if (o.x) S.pos.b = o.x;                       // the other phone's new spot
      S.shell = launch('b', o.ang, o.pow, WEAPONS[wi]);
      S.phase = 'fly';
      S.shots[S.role === 'host' ? 'b' : 'p']++;
      hud();
    } else if (o.t === 'em') {
      S.emote = { who: S.role === 'host' ? 'b' : 'p', k: String(o.k || 'heart'), t: 0 };
    }
  }
  function resetOnline() {
    S.hp.p = 100; S.hp.b = 100; S.shots.p = 0; S.shots.b = 0;
    S.shell = null; S.parts = []; S.dmg = []; S.phase = 'aim';
    S.turn = S.role === 'host' ? 'p' : 'b';       // the host shoots first
    S.wind = Math.round(rnd(-40, 40)); S.turnT = 20; S.weapon = S.matchWeapon | 0;
    S.botWeapon = pickBotWeapon();
    hud();
  }
  function stateMsg() {
    const mine = S.hp.p, theirs = S.hp.b;
    return { t: 'st', hpH: mine, hpG: theirs, turn: S.turn === 'p' ? 'h' : 'g', wind: S.wind, w: S.weapon,
             xh: Math.round(S.pos.p), xg: Math.round(S.pos.b),
             tm: [S.terrain.map, Math.round(S.terrain.h0), Math.round(S.terrain.a1 * 10), Math.round(S.terrain.p1 * 10),
                  Math.round(S.terrain.f1 * 100), Math.round(S.terrain.a2 * 10), Math.round(S.terrain.p2 * 10),
                  Math.round(S.terrain.f2 * 100)] };
  }
  function adoptState(o) {
    // hpH is the host's health and hpG the guest's: each device puts its own fighter on the left
    if (S.role === 'host') { S.hp.p = o.hpH; S.hp.b = o.hpG; if (o.xh) { S.pos.p = o.xh; S.pos.b = o.xg; } }
    else { S.hp.p = o.hpG; S.hp.b = o.hpH; if (o.xg) { S.pos.p = o.xg; S.pos.b = o.xh; } }
    if (o.tm && S.role !== 'host') {
      S.terrain = { map: o.tm[0], h0: o.tm[1], a1: o.tm[2] / 10, p1: o.tm[3] / 10, f1: o.tm[4] / 100,
                    a2: o.tm[5] / 10, p2: o.tm[6] / 10, f2: o.tm[7] / 100 };
    }
    S.moveLeft = S.moveMax;
    const myTurn = (S.role === 'host') ? (o.turn === 'h') : (o.turn === 'g');
    S.turn = myTurn ? 'p' : 'b';
    S.wind = o.wind; S.weapon = S.matchWeapon | 0; S.turnT = 20;
    if (S.phase !== 'fly') { S.phase = 'aim'; }
    hud();
    if (!myTurn && S.role === 'host') { /* waiting on the guest */ }
  }
  // the host referees a shot: run it to the end and apply the damage
  function refereeShot(byWho, ang, pow, wi) {
    const w = WEAPONS[wi] || WEAPONS[0];
    const s0 = launch(byWho, ang, pow, w);
    let x = s0.x, y = s0.y, vx = s0.vx, vy = s0.vy;
    let hit = null;
    for (let i = 0; i < 2400; i++) {
      vy += GRAV * w.grav / 120; vx += S.wind * 2.0 / 120;
      x += vx / 120; y += vy / 120;
      if (y >= groundY(x)) { hit = { x: x, y: groundY(x) }; break; }
      if (x < -40 || x > W + 40) { hit = { x: clamp(x, 10, W - 10), y: y }; break; }
    }
    if (!hit) hit = { x: x, y: y };
    ['p', 'b'].forEach(function (who) {
      const c2 = charPos(who);
      const d = Math.hypot(c2.x - hit.x, (c2.y - 40) - hit.y);
      if (d < w.rad) {
        const dmg = Math.round(w.dmg * (1 - d / w.rad * 0.65));
        S.hp[who] = Math.max(0, S.hp[who] - dmg);
        if (who === 'p') sndSay(HIT_SAY); else sndSay(DEAL_SAY);
      }
    });
  }

  // ---------- input ----------
  function bind() {
    const c = S.cvs;
    let start = null;
    // the drag works from anywhere on the field, not just on top of the cannon
    const blocked = function (t) {
      return !!(t && t.closest && t.closest('#war-move,#war-weps,.war-bot,#war-lvl,#war-fire,#war-cancel,.warpanel,#war-pick,#war-over,#war-home,.hchip,#war-emotes'));
    };
    c.addEventListener('pointerdown', function (ev) {
      if (S.phase !== 'aim' || S.turn !== 'p') return;
      if (blocked(ev.target)) return;
      const p = toWorld(ev.clientX, ev.clientY);
      start = p; S.aim.drag = true; S.aim.px = p.x; S.aim.py = p.y;
      try { c.setPointerCapture(ev.pointerId); } catch (e) {}
    });
    // slingshot aim: pull back to load the power, move up/down to set the angle,
    // let go and the shell flies
    c.addEventListener('pointermove', function (ev) {
      if (!S.aim.drag || !start) return;
      const p = toWorld(ev.clientX, ev.clientY);
      const back = start.x - p.x;            // pulling towards your own side
      const lift = p.y - start.y;            // down = higher arc
      const backHome = Math.hypot(p.x - start.x, p.y - start.y) < 22;  // finger back on the start point
      S.aim.cancel = backHome;
      S.aim.pow = backHome ? 0 : clamp(back / 2.2, 0, 100);      // a short pull already fills the bar
      S.aim.ang = clamp(45 + lift * 0.16, 0, 90); // the angle follows the hand, no snapping
      S.aim.px = p.x; S.aim.py = p.y;
      hud();
    });
    // let go = shoot; bring the finger back to where it started = the shot is cancelled
    c.addEventListener('pointerup', function () {
      if (!S.aim.drag) return;
      const wasCancel = S.aim.cancel;
      S.aim.drag = false; start = null;
      S.aim.px = null; S.aim.py = null; S.aim.cancel = false;
      if (wasCancel || S.aim.pow < 6) { S.aim.ang = 45; S.aim.pow = 55; hud(); return; }
      fire();
    });
    c.addEventListener('pointercancel', function () {
      S.aim.drag = false; start = null;
    });
    const fb = document.getElementById('war-fire');
    if (fb) fb.addEventListener('click', function () { fire(); });
    const cb = document.getElementById('war-cancel');
    if (cb) cb.addEventListener('click', function () { cancelAim(); });
    const title = document.querySelector('#war-home .t');
    const opanel = document.getElementById('war-owner');
    if (title && opanel) {
      let pt = 0;
      const openPanel = function () { opanel.classList.add('on'); const i = document.getElementById('war-owner-in'); if (i) i.focus(); };
      title.addEventListener('pointerdown', function () { pt = setTimeout(openPanel, 1200); });
      title.addEventListener('pointerup', function () { clearTimeout(pt); });
      title.addEventListener('pointerleave', function () { clearTimeout(pt); });
      title.addEventListener('pointercancel', function () { clearTimeout(pt); });
      const go = document.getElementById('war-owner-go');
      if (go) go.addEventListener('click', function () {
        const i = document.getElementById('war-owner-in');
        if (tryOwner(i ? i.value : '')) { opanel.classList.remove('on'); if (i) i.value = ''; }
      });
    }
    const sroom = document.getElementById('war-share-room');
    if (sroom) sroom.addEventListener('click', function () { shareRoom(); });
    const sh = document.getElementById('war-share-home');
    if (sh) sh.addEventListener('click', function () { shareGame(); });
    const shr = document.getElementById('war-share-res');
    if (shr) shr.addEventListener('click', function () { shareResult(); });
    const ml = document.getElementById('war-left');
    const mr = document.getElementById('war-right');
    if (ml) {
      let holdL = 0;
      const startL = function (e) { e.preventDefault(); walk(-1); holdL = setInterval(function () { walk(-1); }, 120); };
      const stopL = function () { clearInterval(holdL); };
      ml.addEventListener('pointerdown', startL); ml.addEventListener('pointerup', stopL);
      ml.addEventListener('pointerleave', stopL); ml.addEventListener('pointercancel', stopL);
    }
    if (mr) {
      let holdR = 0;
      const startR = function (e) { e.preventDefault(); walk(1); holdR = setInterval(function () { walk(1); }, 120); };
      const stopR = function () { clearInterval(holdR); };
      mr.addEventListener('pointerdown', startR); mr.addEventListener('pointerup', stopR);
      mr.addEventListener('pointerleave', stopR); mr.addEventListener('pointercancel', stopR);
    }
    document.querySelectorAll('#war-weps .wep').forEach(function (el, i) {
      el.addEventListener('click', function () {
        if (S.turn !== 'p' || S.phase !== 'aim') return;
        if (!weaponUnlocked(i)) { toast('السلاح ده يفتح في لفل ' + WEAPON_META[i].lvl); return; }
        S.weapon = i; hud();
      });
    });
    const again = document.getElementById('war-again');
    if (again) again.addEventListener('click', reset);
    const hp1 = document.getElementById('war-play');
    if (hp1) hp1.addEventListener('click', function () {
      document.getElementById('war-botlv').classList.add('on');
    });
    const blc = document.getElementById('war-botlv-close');
    if (blc) blc.addEventListener('click', function () { document.getElementById('war-botlv').classList.remove('on'); });
    document.querySelectorAll('#war-botlv .lvbtn').forEach(function (b) {
      b.addEventListener('click', function () {
        setDiff(b.getAttribute('data-d'));
        document.getElementById('war-botlv').classList.remove('on');
        startBotMatch();
      });
    });
    const ho = document.getElementById('war-online2');
    if (ho) ho.addEventListener('click', function () { hideHome(); document.getElementById('war-online').classList.add('on'); });
    paintDiff();
    document.querySelectorAll('#war-diff .df').forEach(function (b) {
      b.addEventListener('click', function () { setDiff(b.getAttribute('data-d')); });
    });
    const mb = document.getElementById('war-missions-btn');
    if (mb) mb.addEventListener('click', function () { renderMissions(); document.getElementById('war-missions').classList.add('on'); });
    const mc = document.getElementById('war-mis-close');
    if (mc) mc.addEventListener('click', function () { document.getElementById('war-missions').classList.remove('on'); });
    const hs = document.getElementById('war-shop2');
    if (hs) hs.addEventListener('click', function () { renderShop(); document.getElementById('war-shop').classList.add('on'); });
    const ob = document.getElementById('war-online-btn');
    if (ob) ob.addEventListener('click', function () { document.getElementById('war-online').classList.add('on'); });
    const oc = document.getElementById('war-online-close');
    if (oc) oc.addEventListener('click', function () { document.getElementById('war-online').classList.remove('on'); });
    const mk = document.getElementById('war-make-room');
    if (mk) mk.addEventListener('click', function () {
      let code = '';
      for (let i = 0; i < 6; i++) code += String(Math.floor(Math.random() * 10));
      const line = document.getElementById('war-room-line');
      if (line) line.textContent = 'الكود: ' + code;
      const sb2 = document.getElementById('war-share-room');
      if (sb2) sb2.style.display = 'block';
      netOpen(code, 'host');
      resetOnline();
    });
    const jn = document.getElementById('war-join-room');
    if (jn) jn.addEventListener('click', function () {
      const inp = document.getElementById('war-code-in');
      const code = (inp && inp.value || '').replace(/\D/g, '').slice(0, 6);
      if (code.length < 6) { toast('اكتب كود 6 أرقام'); return; }
      const line = document.getElementById('war-room-line');
      if (line) line.textContent = 'بندخل الغرفة ' + code + '...';
      netOpen(code, 'guest');
      S.turn = 'b';            // it is the host's shot first; online only turns true when the host answers
    });
    const sb = document.getElementById('war-shop-btn');
    if (sb) sb.addEventListener('click', function () { renderShop(); document.getElementById('war-shop').classList.add('on'); });
    const sc = document.getElementById('war-shop-close');
    if (sc) sc.addEventListener('click', function () { document.getElementById('war-shop').classList.remove('on'); });
    const close = document.getElementById('war-close');
    if (close) close.addEventListener('click', function () { root.War.close(); });
  }

  function reset() {
    preloadVoice();
    S.phase = 'aim'; S.turn = 'p'; S.hp.p = 100; S.hp.b = 100;
    S.shots.p = 0; S.shots.b = 0; S.shell = null; S.parts = []; S.dmg = [];
    S.wind = Math.round(rnd(-40, 40)); S.weapon = S.matchWeapon | 0; S.aim.ang = 45; S.aim.pow = 55; S.turnT = 20;
    S.botWeapon = pickBotWeapon();
    S.pos = { p: START_X.p, b: START_X.b }; S.moveLeft = S.moveMax;
    if (!S.online || S.role === 'host') {
      S.terrain = makeTerrain(Math.floor(Math.random() * MAPS.length), (Math.random() * 1e9) | 0);
    }
    S.flash = 0; S.shake = 0; S.banner = ''; S.bannerT = 0;
    if (!S.online || S.role === 'host') { S.banner = 'خريطة ' + mapNow().name; S.bannerT = 2.2; }
    hud();
  }

  function joinFromLink() {
    try {
      const m = String(location.search || '').match(/[?&]room=(\d{6})/);
      if (!m) return false;
      const code = m[1];
      const inp = document.getElementById('war-code-in');
      if (inp) inp.value = code;
      const line = document.getElementById('war-room-line');
      if (line) line.textContent = 'بندخل الغرفة ' + code + '...';
      const panel = document.getElementById('war-online');
      if (panel) panel.classList.remove('on');
      netOpen(code, 'guest');
      S.turn = 'b';
      S.banner = 'بندخل الغرفة ' + code + '...'; S.bannerT = 4;
      hud();
      return true;
    } catch (e) { return false; }
  }

  function hidePick() {
    const pk = document.getElementById('war-pick');
    if (pk) pk.classList.remove('on');
    const scr = document.getElementById('s-war');
    if (scr) scr.classList.remove('picking');
  }

  // a link opened on a phone that has no app: https://diabhelmia.github.io/?room=123456
  // opens the game straight into that room
  function bootFromLink() {
    if (!/[?&]room=\d{6}/.test(String(location.search || ''))) return false;
    try { open(); } catch (e) { return false; }
    return true;
  }
  root.__joinFromLink = function (code) {
    code = String(code || '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) return false;
    try {
      if (!S.open) open();
      const inp = document.getElementById('war-code-in');
      if (inp) inp.value = code;
      const panel = document.getElementById('war-online');
      if (panel) panel.classList.remove('on');
      netOpen(code, 'guest');
      S.turn = 'b';
      hidePick(); showMatchForLink();
      S.banner = 'بندخل الغرفة ' + code + '...'; S.bannerT = 4; hud();
      return true;
    } catch (e) { return false; }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(bootFromLink, 250); });
  } else setTimeout(bootFromLink, 250);

  function showMatchForLink() {
    // a ?room= link drops the player straight into the match, past the home screen
    const home = document.getElementById('war-home');
    if (home) home.classList.remove('on');
    S.phase = 'aim';
    hud();
  }

  function open(opts) {
    opts = opts || {};
    S.myAv = opts.myAv || 'fox';
    S.peerAv = opts.peerAv || 'wolf';
    S.open = true;
    // the markup sits inside the game hud, which is hidden on the home screen: move it to the
    // body once so it is always on top and always measurable
    const scr = document.getElementById('s-war');
    if (scr && scr.parentElement && scr.parentElement !== document.body) document.body.appendChild(scr);
    scr.classList.add('on');
    S.cvs = document.getElementById('warcanvas');
    S.ctx = S.cvs.getContext('2d');
    resize(); reset(); bind(); buildEmotes(); refreshChip(); showHome();
    const linked = joinFromLink();
    if (linked) {
      const pk = document.getElementById('war-pick');
      if (pk) pk.classList.remove('on');
      scr.classList.remove('picking');
      showMatchForLink();
    }
    setTimeout(function () { if (!linked && joinFromLink()) { hidePick(); showMatchForLink(); } }, 500);
    if (!linked) openPick();
    S.last = 0;
    root.cancelAnimationFrame(S.raf);
    S.raf = root.requestAnimationFrame(loop);
  }
  function close() {
    S.open = false;
    root.cancelAnimationFrame(S.raf);
    document.getElementById('s-war').classList.remove('on');
  }

  function demoHit() {
    const t = charPos('b');                 // for photographs: always the opponent
    S.shell = { x: t.x - 30, y: t.y - 90, vx: 140, vy: 120, w: 0, who: S.turn, t: 0 };
    S.phase = 'fly';
    S.shots[S.turn === 'p' ? 'p' : 'b']++;
  }
  // how far a weapon actually lands at full power and 45 degrees, measured by the same
  // stepping code the game uses
  function rangeOf(i) {
    const w = WEAPONS[i] || WEAPONS[0];
    const m = muzzle('p');
    const a = Math.PI / 4, v = speedOf(100, w);
    let x = m.x, y = m.y, vx = Math.cos(a) * v, vy = -Math.sin(a) * v;
    for (let k = 0; k < 2000; k++) {
      vy += GRAV * w.grav / 120; vx += 0 / 120;
      x += vx / 120; y += vy / 120;
      if (y >= groundY(x)) break;
    }
    return Math.round(x - m.x);
  }
  root.War = { drawFighter: drawFighter, charById: charById, demoHit: demoHit, rangeOf: rangeOf, netOpen: netOpen, stateMsg: stateMsg, open: open, close: close, S: S, reset: reset, fire: fire, WEAPONS: WEAPONS,
    CHARS: CHARS, chooseChar: chooseChar, openPick: openPick, portrait: portrait,
    snd: { boom: sndBoom, impact: sndImpact, end: sndEnd },
    boom: boom, charPos: charPos, botTurn: botTurn, diffNow: diffNow };
})(window);
