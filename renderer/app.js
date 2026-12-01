// renderer/app.js: the whole interface (both console styles), in plain JavaScript.
//
// How it fits together:
//   - state      everything shown on screen (games, current tab, style, dialogs...)
//   - render()   rebuilds the current screen from `state` (Home, Library, Search, Store, game page...)
//   - nav        the focus engine: each screen is a list of 'zones' (rows/grids of buttons) that the
//                D-pad, arrow keys and mouse move between
//   - command()  what each button does (select, back, game page, style, Guide, tabs...)
//   - keyboard and gamepad handlers turn presses into nav moves and commands
//   - window.steamApi (from preload.js) is the only way to reach Steam, files and the network.
//     In a normal browser it doesn't exist, and the page shows the demo library instead.
// Everything lives inside one function so nothing leaks into the global scope.
'use strict';
(() => {
  // Bridge to the main process (null in demo mode).
  const api = window.steamApi || null; // present only inside the desktop app

  // ---------- helpers ----------
  // Shorthand for document.querySelector.
  const $ = (s, r = document) => r.querySelector(s);
  // Creates an element: h('button', { class: 'chip', text: 'Hi' }, child...).
  // `text` sets textContent, so text from Steam is never treated as HTML; null/false children are skipped.
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  // Read/write small settings in localStorage (style, sounds, sort...), prefixed 'csi.'. Never throws.
  const load = (k, d) => { try { const v = localStorage.getItem('csi.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem('csi.' + k, JSON.stringify(v)); } catch { /* ignore */ } };
  // Keep v between a and b.
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Line icons as SVG paths (24x24). Only these fixed strings are ever put in innerHTML.
  const ICONS = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    store: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    friends: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.6c2.6.2 4.4 1.9 5 4.9"/>',
    download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    power: '<path d="M12 3v9"/><path d="M6.3 7.5a8 8 0 1 0 11.4 0"/>',
    theme: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
    sound: '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16.5 9a4 4 0 0 1 0 6"/><path d="M19 6.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 10l4 4M21 10l-4 4"/>',
    tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    backspace: '<path d="M9 6h11v12H9l-6-6z"/><path d="M12 10l4 4M16 10l-4 4"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    space: '<path d="M4 10v4h16v-4"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    verify: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    join: '<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
    logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    paste: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 10h6M9 14h6"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 21h8M9 17h6v4H9z"/>',
    pad: '<path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 4a2.5 2.5 0 0 1-4.4 1.2L14.5 16h-5L8 17.7a2.5 2.5 0 0 1-4.4-1.2L3 12.5A4 4 0 0 1 7 8z"/><path d="M8 11v3M6.5 12.5h3"/><circle cx="16" cy="12" r=".6" fill="currentColor"/>',
  };
  // An icon from ICONS, sized by CSS.
  function icon(name, cls = 'ico') {
    const s = document.createElement('span');
    s.className = cls;
    s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
    return s;
  }

  // ---------- state ----------
  // Everything the interface shows. Changing it and calling render() redraws the screen.
  const state = {
    games: [],
    steamPath: null,
    error: null,
    theme: load('theme', 'pulse'), // 'pulse' (PS5-style) | 'nexus' (Xbox-style)
    tab: 'home',
    selectedId: null,
    guideOpen: false,
    sound: load('sound', true),
    sort: load('sort', 'recent'),
    input: 'keyboard',
    pos: {},
    padType: 'xbox', // 'xbox' | 'ps': which button symbols to show (#3)
    demo: !api,
    query: '',
    detailsId: null,
    returnTo: 'home',
    localGames: [], // installed games found on this PC
    account: null, // { local, steamid, hasKey, keyStorage, firstRunDone } from the desktop app
    acct: null, // Steam Web API data: { profile, owned, friends, ownedStatus, friendsStatus }
    acctLoading: false,
    acctError: null,
    libFilter: load('libFilter', 'installed'), // 'installed' | 'owned'
    modal: null, // { kind, ... } while a sign-in / account / key / update dialog is open
    update: null, // result of the last update check
    storeFront: null, // featured lists for the Store tab
    storeLoading: false,
    storeError: null,
    storeQuery: '',
    storeResults: null, // { q, items } for store search
    storeSearching: false,
  };
  // Focus zones of the current screen (restored after a dialog or the Guide closes).
  let mainZones = [];
  let lightbox = null; // { shots, i } while a screenshot is open full screen
  // Order of the tabs for LB/RB (Q/E).
  const TABS = ['home', 'library', 'search', 'store'];

  // ---------- sound ----------
  let actx = null;
  // Tiny synthesized menu sounds (move, select, back, edge, trophy); no audio files needed.
  function sfx(kind) {
    if (!state.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (kind === 'trophy') { // a little rising chime for achievements
        [880, 1175, 1568].forEach((f, i) => {
          const o = actx.createOscillator(); const g = actx.createGain(); const t = actx.currentTime + i * 0.09;
          o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
          o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.27);
        });
        return;
      }
      const t = actx.currentTime;
      const [freq, vol, dur] = { move: [880, 0.03, 0.04], select: [1180, 0.05, 0.08], back: [520, 0.045, 0.07], edge: [200, 0.04, 0.05] }[kind] || [660, 0.04, 0.05];
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = kind === 'edge' ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (kind === 'select') o.frequency.exponentialRampToValueAtTime(freq * 1.5, t + dur);
      if (kind === 'back') o.frequency.exponentialRampToValueAtTime(freq * 0.7, t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(actx.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    } catch { /* audio unavailable */ }
  }

  // ---------- artwork ----------
  // Steam's art file names on its image servers.
  const ART_FILES = { portrait: 'library_600x900.jpg', hero: 'library_hero.jpg', header: 'header.jpg', logo: 'logo.png' };
  // Steam image servers, tried in order.
  const CDNS = [
    (id) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/`,
    (id) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/`,
  ];
  // Remembers which address worked for each image, so redraws don't retry broken ones.
  const artCache = new Map(); // key -> working url | null (nothing works)

  // Tile sizes in pixels (about 2x the on-screen size, for high-DPI screens).
  const THUMB_WIDTH = { portrait: 360, header: 600 };
  // Addresses to try for a game's art, best first: local thumbnail, CDN thumbnail (desktop app),
  // or Steam's cached file and then the CDN (demo mode / backgrounds).
  function artSources(g, kinds, thumb) {
    const out = [];
    for (const k of kinds) {
      // In the desktop app, tiles use small thumbnails instead of full-size art: a 600x900 cover
      // takes ~2 MB of memory once drawn, and big libraries draw hundreds of them.
      if (thumb && api && api.thumbs && THUMB_WIDTH[k]) {
        if (g.art && g.art[k]) out.push(`csi-thumb://local/${g.appid}/${k}?w=${THUMB_WIDTH[k]}`);
        out.push(`csi-thumb://cdn/${g.appid}/${k}?w=${THUMB_WIDTH[k]}`);
        continue;
      }
      if (g.art && g.art[k]) out.push(g.art[k]);
      for (const c of CDNS) out.push(c(g.appid) + ART_FILES[k]);
    }
    return out;
  }
  // A stable colour for a game name, so placeholders don't change colour between visits.
  function hue(s) { let x = 0; for (const ch of s) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return x % 360; }
  // Coloured tile with the game's name, used when no art can be loaded.
  function placeholder(g, cls) {
    const H = hue(g.name);
    return h('div', {
      class: `art-fallback ${cls || ''}`,
      style: { background: `linear-gradient(135deg, hsl(${H} 55% 34%), hsl(${(H + 50) % 360} 60% 13%))` },
    }, h('span', { text: g.name }));
  }
  /** Image that walks through local cache -> CDNs, then falls back to `fallback()`. */
  // An <img> that tries each address in `srcs` until one loads, then remembers it.
  // If none work, it's swapped for `fallback()`.
  function chainImg(key, srcs, cls, alt, fallback, lazy) {
    const known = artCache.get(key);
    if (known === null) return fallback();
    const list = known ? [known] : srcs;
    // Tiles load lazily so a big library doesn't request every cover at once (#4).
    const img = h('img', { class: cls, alt: alt || '', draggable: 'false', decoding: 'async', loading: lazy ? 'lazy' : null });
    let i = 0;
    img.addEventListener('load', () => artCache.set(key, img.src));
    img.addEventListener('error', () => {
      if (++i < list.length) img.src = list[i];
      else { artCache.set(key, null); img.replaceWith(fallback()); }
    });
    img.src = list[0];
    return img;
  }
  // Game art for a tile (thumbnail, lazy-loaded) or the background (full size).
  const art = (g, kinds, cls) => {
    const tile = cls !== 'bg-img';
    return chainImg(`${g.appid}:${kinds.join()}:${tile ? 't' : 'f'}`, artSources(g, kinds, tile), cls, '', () => placeholder(g, cls), tile);
  };
  // The game's logo image, or its name as text if there's no logo.
  const titleArt = (g, cls) => chainImg(`${g.appid}:logo`, artSources(g, ['logo']), `${cls}-logo`, g.name, () => h('h1', { class: `${cls}-text`, text: g.name }));

  // ---------- formatting ----------
  // Backstops for odd data: unknown sizes and impossible dates show nothing rather than "Invalid Date".
  const validTime = (sec) => Number.isFinite(sec) && sec > 0 && sec <= Date.now() / 1000 + 86400;
  /** Image addresses from outside data: only https, local files, our thumbnails or inline images. */
  const safeImg = (u) => (typeof u === 'string' && /^(https:|file:|csi-thumb:|data:image\/)/i.test(u) ? u : null);
  // Bytes -> '15.3 GB' / '512 MB' (nothing for unknown sizes).
  function fmtSize(b) {
    if (!(b > 0)) return null;
    const gb = b / 1073741824;
    return gb >= 1 ? `${gb.toFixed(gb >= 100 ? 0 : 1)} GB` : `${Math.max(1, Math.round(b / 1048576))} MB`;
  }
  // Unix time -> 'Played 2 h ago' / 'Played yesterday' / a date.
  function fmtAgo(sec) {
    if (!validTime(sec)) return null;
    const d = Date.now() / 1000 - sec;
    if (d < 3600) return 'Played just now';
    if (d < 86400) return `Played ${Math.floor(d / 3600)} h ago`;
    const days = Math.floor(d / 86400);
    if (days === 1) return 'Played yesterday';
    if (days < 30) return `Played ${days} days ago`;
    return 'Played ' + new Date(sec * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  const timeStr = () => new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  // All games sorted by 'recent' (last played), 'az' (name) or 'size'.
  function sortedGames(by = state.sort) {
    const list = [...state.games];
    if (by === 'az') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (by === 'size') list.sort((a, b) => (b.size || 0) - (a.size || 0));
    else list.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.name.localeCompare(b.name));
    return list;
  }
  // Installed games only, and the game shown in the hero / background.
  const isInstalled = (g) => g.installed !== false;
  const installedGames = (by = 'recent') => sortedGames(by).filter(isInstalled);
  const currentGame = () => state.games.find((g) => g.appid === state.selectedId) || installedGames()[0] || sortedGames('recent')[0] || null;
  const fmtPlaytime = (min) => (!min ? null : min < 60 ? `${min} min played` : `${(min / 60).toFixed(min < 600 ? 1 : 0)} h played`);
  // Removes Electron's "Error invoking remote method..." prefix so players see just the message.
  const cleanError = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  /** Adds games the player owns but hasn't installed, and real playtime/last played, from the Steam Web API. */
  function mergeOwned(local, owned) {
    const byId = new Map(local.map((g) => [g.appid, { ...g }]));
    for (const o of owned || []) {
      const g = byId.get(o.appid);
      if (g) {
        g.owned = true;
        g.playtime = o.playtime;
        g.lastPlayed = Math.max(g.lastPlayed || 0, o.lastPlayed || 0);
      } else {
        byId.set(o.appid, { appid: o.appid, name: o.name, installed: false, owned: true, size: 0, playtime: o.playtime, lastPlayed: o.lastPlayed, art: null });
      }
    }
    return [...byId.values()];
  }
  const applyOwned = () => { state.games = mergeOwned(state.localGames, state.acct ? state.acct.owned : []); };

  // ---------- Steam actions ----------
  // Opens a steam:// link through the main process (or a plain link in demo mode).
  function openSteam(url) {
    if (api) return api.open(url).catch((e) => toast('Steam could not be opened: ' + e.message));
    const a = h('a', { href: url });
    document.body.append(a);
    a.click();
    a.remove();
  }
  // Play (or Install) a game through Steam. Counts towards launcher achievements, then
  // minimizes the launcher so the game gets focus.
  function launch(g) {
    if (!g) return;
    if (!isInstalled(g)) { toast(`Opening install for ${g.name}`, { icon: 'download' }); openSteam(`steam://install/${g.appid}`); return; }
    toast(`Starting ${g.name}`, { spin: true });
    openSteam(`steam://rungameid/${g.appid}`);
    bump('launches');
    bump('distinctGames', g.appid);
    if (state.input === 'pad') bump('padLaunches');
    if (new Date().getHours() < 4) bump('nightLaunches');
    // Get out of the way like a console dashboard does, so the game gets focus (#2).
    if (api && api.minimize) setTimeout(() => api.minimize(), 1500);
  }
  // Shortcut cards on Home and in the Guide: open a tab in the launcher or a part of the Steam client.
  const QUICK = [
    { icon: 'store', label: 'Store', sub: 'Browse & buy games', tab: 'store' }, // the launcher's own Store tab
    { icon: 'friends', label: 'Friends', sub: 'Chat & invites', url: 'steam://open/friends' },
    { icon: 'download', label: 'Downloads', sub: 'Updates & installs', url: 'steam://open/downloads' },
    { icon: 'tv', label: 'Big Picture', sub: 'Steam TV mode', url: 'steam://open/bigpicture' },
    { icon: 'settings', label: 'Steam Settings', sub: 'Account & controllers', url: 'steam://open/settings' },
  ];

  // ---------- toast ----------
  let toastTimer;
  // The small message in the corner. opt: spin (spinner), icon, who (avatar), title, cls (style),
  // sound, ms (how long it stays).
  function toast(msg, opt = {}) {
    const el = $('#toast');
    el.className = 'toast' + (opt.cls ? ` ${opt.cls}` : '');
    el.replaceChildren(
      opt.spin ? h('span', { class: 'spinner' }) : opt.who ? avatarEl('toast-avatar', opt.who) : icon(opt.icon || 'info'),
      opt.title ? h('div', { class: 'toast-text' }, h('strong', { text: opt.title }), h('span', { text: msg })) : h('span', { text: msg }));
    if (opt.sound) sfx(opt.sound);
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { if (!el.classList.contains('show')) el.hidden = true; }, 300);
    }, opt.ms || 3200);
  }

  // Notifications (friend alerts, achievements) wait their turn instead of replacing each other.
  // Queued messages (friend alerts, achievements) shown one after another.
  const toastQueue = [];
  let toastBusy = false;
  function notify(msg, opt = {}) {
    toastQueue.push([msg, opt]);
    if (!toastBusy) nextToast();
  }
  function nextToast() {
    const n = toastQueue.shift();
    if (!n) { toastBusy = false; return; }
    toastBusy = true;
    const ms = n[1].ms || 3500;
    toast(n[0], { ...n[1], ms });
    setTimeout(nextToast, ms + 350);
  }

  // ---------- launcher achievements: the launcher's own milestones ----------
  // The launcher's own achievements. `counter` is the progress counter they watch and `goal` how much
  // is needed. Progress is saved in localStorage ('csi.ach'), so it stays on this PC.
  const LAUNCHER_ACH = [
    { id: 'first-launch', name: 'Press Start', desc: 'Launch a game from the launcher.', goal: 1, counter: 'launches' },
    { id: 'ten-launches', name: 'Regular', desc: 'Launch 10 games.', goal: 10, counter: 'launches' },
    { id: 'fifty-launches', name: 'Marathon', desc: 'Launch 50 games.', goal: 50, counter: 'launches' },
    { id: 'variety', name: 'Variety Pack', desc: 'Launch 5 different games.', goal: 5, counter: 'distinctGames' },
    { id: 'couch', name: 'Couch Mode', desc: 'Launch a game with a controller.', goal: 1, counter: 'padLaunches' },
    { id: 'night-owl', name: 'Night Owl', desc: 'Launch a game between midnight and 4 am.', goal: 1, counter: 'nightLaunches' },
    { id: 'both-styles', name: 'Best of Both', desc: 'Try both the Pulse and Nexus styles.', goal: 2, counter: 'styles' },
    { id: 'explorer', name: 'Explorer', desc: 'Open 10 different game pages.', goal: 10, counter: 'pages' },
    { id: 'seeker', name: 'Seeker', desc: 'Search your library 5 times.', goal: 5, counter: 'searches' },
    { id: 'shutterbug', name: 'Shutterbug', desc: 'Look at 10 game screenshots.', goal: 10, counter: 'shots' },
    { id: 'socialite', name: 'Socialite', desc: 'Sign in with Steam.', goal: 1, counter: 'signedIn' },
    { id: 'squad-up', name: 'Squad Up', desc: 'Join a friend’s game.', goal: 1, counter: 'joins' },
    { id: 'trophy-hunter', name: 'Trophy Hunter', desc: 'Open the achievement list of 5 games.', goal: 5, counter: 'achLists' },
    { id: 'perfectionist', name: 'Perfectionist', desc: 'Open a game where you have every achievement.', goal: 1, counter: 'perfect' },
    { id: 'fresh', name: 'Fresh Install', desc: 'Install an update from inside the launcher.', goal: 1, counter: 'updates' },
    { id: 'window-shopper', name: 'Window Shopper', desc: 'Browse the Steam store in the launcher.', goal: 1, counter: 'storeVisits' },
  ];
  // Saved progress: counters, sets of distinct things seen, and unlock times.
  const achStore = (() => {
    const v = load('ach', null);
    return v && typeof v === 'object' ? { counters: v.counters || {}, sets: v.sets || {}, unlocked: v.unlocked || {} } : { counters: {}, sets: {}, unlocked: {} };
  })();
  /** Counts progress. With `key`, counts distinct things (games, styles…) instead of every time. */
  function bump(counter, key) {
    if (key !== undefined) {
      const set = achStore.sets[counter] || (achStore.sets[counter] = []);
      if (set.includes(String(key))) return;
      set.push(String(key));
      if (set.length > 500) set.shift();
      achStore.counters[counter] = set.length;
    } else achStore.counters[counter] = (achStore.counters[counter] || 0) + 1;
    for (const a of LAUNCHER_ACH) {
      if (a.counter === counter && !achStore.unlocked[a.id] && achStore.counters[counter] >= a.goal) {
        achStore.unlocked[a.id] = Math.floor(Date.now() / 1000);
        notify(a.name, { title: 'Achievement unlocked', icon: 'trophy', cls: 'trophy', ms: 4200, sound: 'trophy' });
      }
    }
    save('ach', achStore);
  }

  // ---------- background ----------
  // The full-screen background: two layers that cross-fade when the selected game changes.
  let bgTimer, bgCurrent = null, bgFlip = 0;
  // Shows g's art in the background (short delay, so fast scrolling doesn't flash every game).
  function setBackground(g) {
    if (!g || g.appid === bgCurrent) return;
    bgCurrent = g.appid;
    clearTimeout(bgTimer);
    bgTimer = setTimeout(() => {
      const layers = document.querySelectorAll('.bg-layer');
      bgFlip ^= 1;
      layers[bgFlip].replaceChildren(art(g, ['hero', 'header'], 'bg-img'));
      layers[bgFlip].classList.add('on');
      layers[bgFlip ^ 1].classList.remove('on');
    }, 120);
  }
  // The focused game becomes the selected one: updates the background (and the Pulse hero).
  function select(g) {
    if (!g) return;
    state.selectedId = g.appid;
    setBackground(g);
    if (state.theme === 'pulse' && state.tab === 'home') updatePulseHero(g);
  }

  // ---------- focus / navigation engine ----------
  // A screen is a list of zones; each zone is a grid of focusable items.
  // `zones`: the current screen's zones; `z`/`i`: which zone and item have focus.
  // Each item is { el, activate, onFocus?, game? }; a zone has items and optional `cols` for grids.
  const nav = {
    zones: [], z: 0, i: 0,
    // Switch to a new set of zones (new screen, dialog or Guide) and focus `pos`.
    set(zones, pos) {
      // Clear the highlight on whatever was focused before (e.g. behind a dialog or the Guide).
      document.querySelectorAll('.focused').forEach((el) => el.classList.remove('focused'));
      this.zones = zones.filter((z) => z.items.length);
      this.zones.forEach((zone, zi) => zone.items.forEach((it, ii) => {
        it.el.tabIndex = -1;
        // Mouse: click selects, moving over an item focuses it, right-click on a game opens its page.
        it.el.onclick = () => { this.focus(zi, ii); command('activate'); };
        it.el.onmousemove = () => { if (this.z !== zi || this.i !== ii) this.focus(zi, ii); };
        it.el.oncontextmenu = it.game ? (e) => { e.preventDefault(); openDetails(it.game); } : null;
      }));
      const p = pos || { z: 0, i: 0 };
      this.focus(p.z, p.i, true);
    },
    // The focused item.
    cur() { const zone = this.zones[this.z]; return zone ? zone.items[this.i] : null; },
    // Moves the highlight to item i of zone z (clamped to what exists) and scrolls it into view.
    focus(z, i, instant) {
      if (!this.zones.length) return;
      z = clamp(z, 0, this.zones.length - 1);
      const zone = this.zones[z];
      i = clamp(i, 0, zone.items.length - 1);
      const prev = this.cur();
      if (prev) prev.el.classList.remove('focused');
      this.z = z; this.i = i; zone.last = i;
      const it = zone.items[i];
      it.el.classList.add('focused');
      it.el.focus({ preventScroll: true });
      it.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: instant ? 'auto' : 'smooth' });
      if (it.onFocus) it.onFocus();
      // Remember where we were on this tab, so coming back restores the focus.
      if (!state.guideOpen && !state.modal) state.pos[state.tab] = { z, i };
    },
    go(z, i) { this.focus(z, i); sfx('move'); },
    // D-pad / arrow keys. Moves inside a grid by rows and columns; past the edge it moves to the
    // zone above or below (to where you last were in it). Plays a bump sound at the very edge.
    move(dir) {
      if (lightbox) {
        // In the full-screen screenshot viewer, left/right flip screenshots.
        const d = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
        if (d) { lightbox.i = (lightbox.i + d + lightbox.shots.length) % lightbox.shots.length; drawShot(); sfx('move'); }
        return;
      }
      const zone = this.zones[this.z];
      if (!zone) return;
      const n = zone.items.length;
      // A zone without `cols` is a single row.
      const cols = Math.max(1, typeof zone.cols === 'function' ? zone.cols() : zone.cols || n);
      const i = this.i;
      const c = i % cols;
      const next = (dz) => { const t = this.zones[this.z + dz]; return this.go(this.z + dz, t.last || 0); };
      if (dir === 'left' && c > 0) return this.go(this.z, i - 1);
      if (dir === 'right' && c < cols - 1 && i + 1 < n) return this.go(this.z, i + 1);
      if (dir === 'up') {
        if (i - cols >= 0) return this.go(this.z, i - cols);
        if (this.z > 0) return next(-1);
      }
      if (dir === 'down') {
        if (i + cols < n) return this.go(this.z, i + cols);
        if (Math.floor(i / cols) < Math.floor((n - 1) / cols)) return this.go(this.z, n - 1);
        if (this.z < this.zones.length - 1) return next(1);
      }
      sfx('edge');
    },
  };
  /** Column count of a CSS grid, measured from the rendered layout. */
  // Counts the items on the first row, so it's right at every window size.
  const gridCols = (container) => () => {
    const kids = container.children;
    if (!kids.length) return 1;
    const top = kids[0].offsetTop;
    let n = 0;
    for (const k of kids) { if (k.offsetTop !== top) break; n++; }
    return n || 1;
  };

  // ---------- Steam account (#8) ----------
  /** Who is shown in the top bar, Guide and Control center. Never claims "online" unless Steam said so. */
  // Name, avatar and status for the top bar.
  function identity() {
    const d = state.acct;
    const a = state.account;
    if (d && d.profile) {
      return { name: d.profile.name, avatar: d.profile.avatar, status: d.profile.status, dot: d.profile.state > 0 ? 'online' : 'offline' };
    }
    if (a && (a.local || a.steamid)) {
      const name = (a.local && a.local.name) || 'Steam user';
      const avatar = a.local && a.local.steamid === (a.steamid || a.local.steamid) ? a.local.avatar : null;
      let status = 'Steam account on this PC';
      if (a.steamid && !a.hasKey) status = 'Add your Steam Web API key';
      else if (a.steamid && state.acctLoading) status = 'Loading your Steam profile…';
      else if (a.steamid && state.acctError) status = 'Couldn’t reach Steam';
      return { name, avatar, status, dot: '' };
    }
    return { name: 'Player', avatar: null, status: state.demo ? 'Demo library' : 'Not signed in', dot: '' };
  }
  // Round avatar picture, or the first letter of the name if there's no (safe) picture.
  function avatarEl(cls = 'avatar', who = identity()) {
    const el = h('div', { class: cls });
    const initial = (who.name || 'P').trim().charAt(0).toUpperCase() || 'P';
    if (safeImg(who.avatar)) {
      const img = h('img', { src: safeImg(who.avatar), alt: '', draggable: 'false' });
      img.addEventListener('error', () => { el.textContent = initial; });
      el.append(img);
    } else el.textContent = initial;
    return el;
  }
  const signedInWithKey = () => !!(state.account && state.account.steamid && state.account.hasKey);

  // Loads the account state, and if signed in with a key, the profile, owned games and friends.
  // Redraws when done; errors are kept to show in the Account dialog.
  async function refreshAccount(force) {
    if (!api || !api.account) return;
    try { state.account = await api.account.get(); } catch { state.account = null; }
    if (!signedInWithKey()) {
      state.acct = null; state.acctError = null; state.acctLoading = false;
      applyOwned(); softRender();
      return;
    }
    state.acctLoading = true; state.acctError = null;
    softRender();
    try {
      const d = await api.account.data(!!force);
      state.acct = d && d.status === 'ok' ? d : null;
      if (state.acct) rememberFriends(state.acct.friends);
    } catch (e) {
      state.acct = null;
      state.acctError = cleanError(e);
    }
    state.acctLoading = false;
    applyOwned();
    softRender();
  }
  /** Re-render after background data arrives, without interrupting the menu or a screenshot. */
  // Redraw for background updates, but never while the Guide, a screenshot or a game is in front.
  function softRender() { if (!state.guideOpen && !lightbox && !sleeping) render(); }

  /** Steam link that joins a friend's game (a lobby or a server), or null. Mirrors joinUrl() in src/account.js. */
  function joinUrlFor(f) {
    if (!f || !f.gameId) return null;
    if (f.lobby) return `steam://joinlobby/${f.gameId}/${f.lobby}/${f.steamid}`;
    if (f.server) return `steam://connect/${f.server}`;
    return null;
  }

  // Friend alerts: a quiet check once a minute that says when friends come online or start a game.
  // Friend alert settings: in-app alerts on by default; Windows notifications while playing off by default.
  const prefs = { alerts: load('friendAlerts', true), bgAlerts: load('friendAlertsBg', false) };
  let lastFriends = null; // steamid -> { state, playing }
  const rememberFriends = (list) => { lastFriends = new Map((list || []).map((f) => [f.steamid, { state: f.state, playing: f.playing }])); };
  // Compares the new friends list with the last one: who came online, who started a game.
  function friendEvents(list) {
    const events = [];
    if (lastFriends) {
      for (const f of list) {
        const old = lastFriends.get(f.steamid);
        if (!old) continue;
        if (old.state === 0 && f.state > 0) events.push({ f, text: f.playing ? `is online and playing ${f.playing}` : 'is online' });
        else if (f.playing && f.playing !== old.playing) events.push({ f, text: `is now playing ${f.playing}` });
      }
    }
    rememberFriends(list);
    return events;
  }
  const onlineKey = (list) => (list || []).filter((f) => f.state > 0).map((f) => `${f.steamid}:${f.playing || ''}:${f.lobby || ''}`).join(',');
  // Runs once a minute: fetch friends, show alerts for changes, and refresh the friends row if it changed.
  // While a game is running it only checks if Windows notifications are switched on.
  async function checkFriends() {
    if (!api || !api.account || !api.account.friends || !signedInWithKey() || !state.acct) return;
    if (sleeping && !(prefs.alerts && prefs.bgAlerts)) return; // nothing to show while a game runs
    let r;
    try { r = await api.account.friends(); } catch { return; }
    if (!r || r.friendsStatus !== 'ok' || !state.acct) return;
    const before = onlineKey(state.acct.friends);
    const events = friendEvents(r.friends);
    state.acct.friends = r.friends;
    if (prefs.alerts && events.length) {
      if (sleeping) {
        if (prefs.bgAlerts && api.notify) {
          api.notify('Friends', events.length > 3 ? `${events.length} friends came online or started a game` : events.map((e) => `${e.f.name} ${e.text}`).join('\n'));
        }
      } else {
        events.slice(0, 3).forEach((e) => notify(`${e.f.name} ${e.text}`, { who: e.f, ms: 3500 }));
        if (events.length > 3) notify(`…and ${events.length - 3} more friends`, { icon: 'friends' });
      }
    }
    // Refresh the friends row if it's on screen and changed.
    if (before !== onlineKey(r.friends) && state.tab === 'home' && !state.modal && !state.guideOpen) softRender();
  }

  /** "Friends online" row (both styles). Returns null when nobody is online. */
  // The 'Friends online' row: up to 12 friends; selecting one opens the friend dialog (Join / Message / Profile).
  function friendsSection(titleCls) {
    const online = ((state.acct && state.acct.friends) || []).filter((f) => f.state > 0).slice(0, 12);
    if (!online.length) return null;
    const row = h('div', { class: 'friends-row' });
    const zone = { items: [] };
    online.forEach((f) => {
      const joinable = !!joinUrlFor(f);
      const b = h('button', { class: 'friend-card' + (f.playing ? ' playing' : '') + (joinable ? ' joinable' : ''), title: f.name },
        avatarEl('friend-avatar', f),
        h('div', { class: 'friend-text' }, h('strong', { text: f.name }), h('small', { text: f.status })),
        joinable ? h('span', { class: 'friend-join' }, icon('join'), 'Join') : null);
      row.append(b);
      zone.items.push({ el: b, activate: () => openModal('friend', { friend: f }) });
    });
    return { els: [h('h2', { class: titleCls, text: `Friends online (${online.length})` }), row], zone };
  }

  /** A banner with a button, shown when Steam privacy settings hide something. */
  // A yellow note with a button to Steam's privacy settings.
  function privacyNotice(text) {
    const b = h('button', { class: 'chip' }, 'Steam privacy settings');
    return { el: h('div', { class: 'notice' }, icon('info'), h('span', { text }), b), zone: { items: [{ el: b, activate: () => api.account.openWeb('privacy') }] } };
  }

  // ---------- top bar ----------
  // Top bar: (Nexus) profile, tabs, then search / store / menu icons, (Pulse) avatar, and the clock.
  // Returns its focus zone (always zone 0 on every screen).
  function renderTopbar() {
    const tb = $('#topbar');
    const nexus = state.theme === 'nexus';
    const zone = { items: [] };
    tb.replaceChildren();
    const me = identity();
    if (nexus) {
      const user = h('button', { class: 'nx-user', title: 'Account' },
        avatarEl(),
        h('div', {}, h('div', { class: 'nx-gamertag', text: me.name }), h('div', { class: `nx-status ${me.dot}`, text: me.status })));
      tb.append(user);
      if (api && api.account) zone.items.push({ el: user, activate: () => openModal('account') });
    }
    const tabs = h('nav', { class: 'tabs' });
    [['home', nexus ? 'Home' : 'Games'], ['library', nexus ? 'My games & apps' : 'Library'], ['store', 'Store']].forEach(([id, label]) => {
      const active = state.tab === id || (id === 'store' && state.tab === 'storesearch');
      const b = h('button', { class: 'tab' + (active ? ' active' : ''), text: label });
      tabs.append(b);
      zone.items.push({ el: b, activate: () => setTab(id) });
    });
    tb.append(tabs);

    const right = h('div', { class: 'tb-right' });
    if (state.demo && !nexus) right.append(h('span', { class: 'badge', text: 'Demo library' }));
    const search = h('button', { class: 'tb-icon' + (state.tab === 'search' ? ' active' : ''), title: 'Search' }, icon('search'));
    zone.items.push({ el: search, activate: () => setTab('search') });
    right.append(search);
    const store = h('button', { class: 'tb-icon' + (state.tab === 'store' || state.tab === 'storesearch' ? ' active' : ''), title: 'Store' }, icon('store'));
    const menu = h('button', { class: 'tb-icon', title: nexus ? 'Guide' : 'Control center' }, icon(nexus ? 'menu' : 'settings'));
    zone.items.push({ el: store, activate: () => setTab('store') }, { el: menu, activate: () => openGuide() });
    right.append(store, menu);
    if (!nexus) {
      const av = h('button', { class: 'tb-avatar', title: `${me.name} · ${me.status}` }, avatarEl('avatar sm'));
      right.append(av);
      if (api && api.account) zone.items.push({ el: av, activate: () => openModal('account') });
    }
    right.append(h('span', { id: 'clock', class: 'clock', text: timeStr() }));
    tb.append(right);
    return zone;
  }

  // ---------- PULSE (PS5-inspired) home ----------
  // Pulse (PS5-inspired) home: a row of square game icons, the selected game's title and
  // Play/Details/Store/Community buttons, friends online, and Steam shortcut cards.
  function renderPulseHome(scr, games) {
    const row = h('div', { class: 'p-row' });
    const zRow = { items: [] };
    games.slice(0, 12).forEach((g) => {
      const b = h('button', { class: 'p-tile' },
        h('div', { class: 'p-tile-box' }, art(g, ['portrait', 'header'], 'p-tile-art')),
        h('span', { class: 'p-tile-label', text: g.name }));
      row.append(b);
      zRow.items.push({ el: b, game: g, onFocus: () => select(g), activate: () => launch(g) });
    });
    const lib = h('button', { class: 'p-tile' },
      h('div', { class: 'p-tile-box p-tile-lib' }, icon('grid')),
      h('span', { class: 'p-tile-label', text: 'Game Library' }));
    row.append(lib);
    zRow.items.push({ el: lib, activate: () => setTab('library') });

    const play = h('button', { class: 'p-btn primary' }, 'Play');
    const store = h('button', { class: 'p-btn icon', title: 'Store page' }, icon('store'));
    const hub = h('button', { class: 'p-btn icon', title: 'Community hub' }, icon('friends'));
    const more = h('button', { class: 'p-btn icon', title: 'Game details' }, icon('info'));
    const zAct = { items: [
      { el: play, activate: () => launch(currentGame()) },
      { el: more, activate: () => openDetails(currentGame()) },
      { el: store, activate: () => openSteam(`steam://store/${currentGame().appid}`) },
      { el: hub, activate: () => openSteam(`steam://url/GameHub/${currentGame().appid}`) },
    ] };

    const cards = h('div', { class: 'p-cards' });
    const zCards = { items: [] };
    QUICK.forEach((q) => {
      const c = h('button', { class: 'p-card' }, icon(q.icon), h('div', {}, h('strong', { text: q.label }), h('small', { text: q.sub })));
      cards.append(c);
      zCards.items.push({ el: c, activate: () => (q.tab ? setTab(q.tab) : openSteam(q.url)) });
    });

    const friends = friendsSection('p-section-title');
    scr.append(
      row,
      h('section', { class: 'p-hero' }, h('div', { id: 'p-hero-info' }), h('div', { class: 'p-actions' }, play, more, store, hub)),
      ...(friends ? friends.els : []),
      h('h2', { class: 'p-section-title', text: 'Steam' }),
      cards,
    );
    updatePulseHero(currentGame());
    return [zRow, zAct, ...(friends ? [friends.zone] : []), zCards];
  }
  // Updates just the big title and info for the selected game (no full redraw while scrolling the row).
  function updatePulseHero(g) {
    const info = $('#p-hero-info');
    if (!info || !g) return;
    const meta = [g.installed === false ? 'Not installed' : 'Installed', fmtSize(g.size), fmtPlaytime(g.playtime), fmtAgo(g.lastPlayed) || 'Not played yet'].filter(Boolean);
    info.replaceChildren(titleArt(g, 'p-title'), h('div', { class: 'p-meta' }, meta.map((t) => h('span', { text: t }))));
  }

  // ---------- NEXUS (Xbox-inspired) home ----------
  // Nexus (Xbox-inspired) home: a big 'Jump back in' tile, smaller recent tiles and 'My games & apps',
  // friends online, Steam shortcuts, and a grid of recently played games.
  function renderNexusHome(scr, games) {
    const [first, ...rest] = games;
    const row = h('div', { class: 'nx-row' });
    const zTop = { items: [] };
    if (first) {
      const big = h('button', { class: 'nx-card big' }, art(first, ['hero', 'header'], 'nx-art'),
        h('div', { class: 'nx-label always' }, h('small', { text: 'Jump back in' }), h('strong', { text: first.name })));
      row.append(big);
      zTop.items.push({ el: big, game: first, onFocus: () => select(first), activate: () => launch(first) });
    }
    rest.slice(0, 5).forEach((g) => {
      const c = h('button', { class: 'nx-card' }, art(g, ['portrait', 'header'], 'nx-art'), h('div', { class: 'nx-label' }, h('strong', { text: g.name })));
      row.append(c);
      zTop.items.push({ el: c, game: g, onFocus: () => select(g), activate: () => launch(g) });
    });
    const lib = h('button', { class: 'nx-card nx-lib' }, icon('grid'), h('strong', { text: 'My games & apps' }), h('small', { text: `${state.localGames.length} installed` }));
    row.append(lib);
    zTop.items.push({ el: lib, activate: () => setTab('library') });

    const quick = h('div', { class: 'nx-quick' });
    const zQuick = { items: [] };
    QUICK.forEach((q) => {
      const b = h('button', { class: 'nx-qbtn' }, icon(q.icon), h('strong', { text: q.label }));
      quick.append(b);
      zQuick.items.push({ el: b, activate: () => (q.tab ? setTab(q.tab) : openSteam(q.url)) });
    });

    const grid = h('div', { class: 'nx-grid' });
    const zGrid = { items: [], cols: gridCols(grid) };
    games.slice(0, 16).forEach((g) => {
      const t = h('button', { class: 'nx-tile' }, art(g, ['portrait', 'header'], 'nx-art'), h('div', { class: 'nx-label' }, h('strong', { text: g.name })));
      grid.append(t);
      zGrid.items.push({ el: t, game: g, onFocus: () => select(g), activate: () => launch(g) });
    });

    const friends = friendsSection('nx-h');
    scr.append(row, ...(friends ? friends.els : []), h('h2', { class: 'nx-h', text: 'Steam' }), quick, h('h2', { class: 'nx-h', text: 'Recently played' }), grid);
    return [zTop, ...(friends ? [friends.zone] : []), zQuick, zGrid];
  }

  // ---------- library (both styles) ----------
  // Library: every game in a grid, with Installed/All owned filters (when signed in) and sorting.
  function renderLibrary(scr) {
    const hasOwned = !!(state.acct && state.acct.owned.length);
    const showOwned = hasOwned && state.libFilter === 'owned';
    const games = showOwned ? sortedGames() : sortedGames().filter(isInstalled);
    const chips = h('div', { class: 'chips' });
    const zChips = { items: [] };
    if (hasOwned) {
      [['installed', `Installed (${state.localGames.length})`], ['owned', `All owned (${state.games.length})`]].forEach(([id, label]) => {
        const c = h('button', { class: 'chip filter' + (state.libFilter === id ? ' active' : ''), text: label });
        chips.append(c);
        zChips.items.push({ el: c, activate: () => { state.libFilter = id; save('libFilter', id); state.pos.library = null; render(); } });
      });
      chips.append(h('span', { class: 'chip-sep' }));
    }
    [['recent', 'Recently played'], ['az', 'Name A–Z'], ['size', 'Size']].forEach(([id, label]) => {
      const c = h('button', { class: 'chip' + (state.sort === id ? ' active' : ''), text: label });
      chips.append(c);
      zChips.items.push({ el: c, activate: () => { state.sort = id; save('sort', id); render(); } });
    });
    const [grid, zGrid] = gameGrid(games);
    const notice = state.acct && state.acct.ownedStatus === 'private'
      ? privacyNotice('Your Steam game details are private, so only installed games are shown. Set “Game details” to Public to see everything you own.')
      : null;
    scr.append(
      h('div', { class: 'lib-head' },
        h('h1', { class: 'lib-title', text: state.theme === 'nexus' ? 'My games & apps' : 'Game Library' }),
        h('span', { class: 'lib-count', text: `${games.length} ${showOwned ? 'owned' : 'installed'}` }),
        chips),
      ...(notice ? [notice.el] : []),
      grid,
    );
    return [zChips, ...(notice ? [notice.zone] : []), zGrid];
  }

  /** Grid of game tiles; selecting one opens its details page. */
  // A grid of game tiles; selecting one opens its game page.
  function gameGrid(games) {
    const grid = h('div', { class: 'lib-grid' });
    const zone = { items: [], cols: gridCols(grid) };
    games.forEach((g) => {
      const t = h('button', { class: 'lib-tile' + (isInstalled(g) ? '' : ' not-installed') },
        h('div', { class: 'lib-box' }, art(g, ['portrait', 'header'], 'lib-art'), isInstalled(g) ? null : h('span', { class: 'lib-badge', title: 'Not installed' }, icon('download'))),
        h('span', { class: 'lib-name', text: g.name }));
      grid.append(t);
      zone.items.push({ el: t, game: g, onFocus: () => select(g), activate: () => openDetails(g) });
    });
    return [grid, zone];
  }

  // ---------- search ----------
  // Lower case, accents removed, punctuation turned into spaces: 'Pokémon: Red' -> 'pokemon red'.
  const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  /** Ranks games: name starts with query > a word starts with it > contains it > initials ("rdr2", "gtav") / all words. */
  // Library search, best matches first (see the scores below); without text, recent games.
  function searchGames(q) {
    const nq = norm(q);
    if (!nq) return sortedGames('recent');
    const compact = nq.replace(/ /g, '');
    const terms = nq.split(' ');
    const hits = [];
    for (const g of state.games) {
      const n = norm(g.name);
      const words = n.split(' ');
      const initials = words.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('');
      let score = 0;
      if (n.startsWith(nq)) score = 4;
      else if (words.some((w) => w.startsWith(nq))) score = 3;
      else if (n.includes(nq) || n.replace(/ /g, '').includes(compact)) score = 2;
      else if (initials.startsWith(compact) || terms.every((t) => n.includes(t))) score = 1;
      if (score) hits.push([score, g]);
    }
    return hits.sort((a, b) => b[0] - a[0] || (b[1].lastPlayed || 0) - (a[1].lastPlayed || 0)).map((x) => x[1]);
  }
  // Sets the library search text and updates only the results (not the whole page).
  function setQuery(q) {
    q = q.replace(/^\s+/, '').replace(/\s{2,}/g, ' ').slice(0, 40);
    if (q === state.query) return;
    state.query = q;
    // Typing only rebuilds the results, not the whole page (#4).
    if (state.tab === 'search' && $('#s-results') && !state.modal && !state.guideOpen) updateSearch();
    else render();
  }
  // Typing goes to whichever search box is on screen: the library's or the store's.
  const typeChar = (c) => (state.tab === 'storesearch' ? setStoreQuery(state.storeQuery + c) : setQuery(state.query + c));
  const delChar = () => (state.tab === 'storesearch' ? setStoreQuery(state.storeQuery.slice(0, -1)) : setQuery(state.query.slice(0, -1)));
  const currentQuery = () => (state.tab === 'storesearch' ? state.storeQuery : state.query);
  const clearQuery = () => (state.tab === 'storesearch' ? setStoreQuery('') : setQuery(''));

  /** On-screen keyboard (A–Z, 0–9, space, delete, clear) used by both search screens. */
  // The on-screen keyboard for controllers (10 columns).
  function searchKeyboard() {
    const kb = h('div', { class: 's-kb' });
    const zKb = { items: [], cols: 10 };
    const keys = [...'abcdefghijklmnopqrstuvwxyz0123456789'].map((c) => ({ label: c.toUpperCase(), act: () => typeChar(c) }));
    keys.push(
      { icon: 'space', title: 'Space', act: () => typeChar(' ') },
      { icon: 'backspace', title: 'Delete', act: delChar },
      { icon: 'x', title: 'Clear', act: clearQuery },
    );
    keys.forEach((k) => {
      const b = h('button', { class: 's-key', title: k.title || null }, k.icon ? icon(k.icon) : k.label);
      kb.append(b);
      zKb.items.push({ el: b, activate: k.act });
    });
    return [kb, zKb];
  }

  const searchFieldParts = () => [
    h('span', { class: 's-query', text: state.query }),
    h('span', { class: 's-caret' }),
    state.query ? null : h('span', { class: 's-ph', text: 'Search your games' }),
  ].filter(Boolean);
  // Heading and result tiles for the current library search.
  function searchResults() {
    // Before typing, show recent games rather than drawing the whole library.
    const results = state.query ? searchGames(state.query) : installedGames().slice(0, 30);
    const heading = state.query
      ? `${results.length} ${results.length === 1 ? 'result' : 'results'} for “${state.query.trim()}”`
      : 'Recently played';
    if (!results.length) return { heading, els: [h('p', { class: 's-empty', text: 'No games match. Try fewer letters or the initials, like “rdr2”.' })], zone: null };
    const [grid, zone] = gameGrid(results);
    return { heading, els: [grid], zone };
  }
  // Swaps in new results after typing, keeping focus where it was.
  function updateSearch() {
    $('.s-text').replaceChildren(...searchFieldParts());
    const { heading, els, zone } = searchResults();
    $('#s-heading').textContent = heading;
    $('#s-results').replaceChildren(...els);
    mainZones = [mainZones[0], mainZones[1], ...(zone ? [zone] : [])];
    nav.set(mainZones, { z: nav.z, i: nav.i });
    trimMemorySoon();
  }

  // The library Search screen: search box + on-screen keyboard, results below.
  function renderSearch(scr) {
    const field = h('div', { class: 's-field' }, icon('search'), h('span', { class: 's-text' }, ...searchFieldParts()));
    const [kb, zKb] = searchKeyboard();

    const { heading, els, zone } = searchResults();
    scr.append(h('div', { class: 's-top' }, field, kb), h('h2', { id: 's-heading', class: 's-h', text: heading }), h('div', { id: 's-results' }, ...els));
    return zone ? [zKb, zone] : [zKb];
  }

  // ---------- Steam store (browse in the launcher, buy in Steam) ----------
  const storeGames = new Map(); // appid -> game page data for games you don't own
  // 1999 + 'USD' -> '$19.99' in the player's own number format.
  const money = (cents, cur) => {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(cents / 100); } catch { return `${(cents / 100).toFixed(2)} ${cur}`; }
  };
  /** Price tag: "In library", "Free", a discount with the old price, or the price. */
  // Price label for a store tile or page.
  function priceTag(item) {
    if (state.games.some((g) => g.appid === item.appid)) return h('span', { class: 'price owned' }, icon('check'), 'In library');
    if (item.free || (item.price && item.price.final === 0)) return h('span', { class: 'price' }, 'Free');
    if (!item.price) return null;
    const p = item.price;
    return h('span', { class: 'price' + (p.discount ? ' sale' : '') },
      p.discount ? h('span', { class: 'disc', text: `−${p.discount}%` }) : null,
      p.discount && p.initial > p.final ? h('s', { text: money(p.initial, p.currency) }) : null,
      h('strong', { text: money(p.final, p.currency) }));
  }
  // A wide store tile: banner image, name and price.
  function storeTile(item) {
    const g = { appid: item.appid, name: item.name, art: null };
    const t = h('button', { class: 'store-tile' },
      h('div', { class: 'store-art-box' }, safeImg(item.image) ? h('img', { class: 'store-art', src: item.image, alt: '', loading: 'lazy', draggable: 'false' }) : art(g, ['header'], 'store-art')),
      h('div', { class: 'store-meta' }, h('strong', { text: item.name }), priceTag(item)));
    return t;
  }
  /** Games you own open their normal page; others open a store page with a Buy button. */
  function openStoreItem(item) {
    const owned = state.games.find((g) => g.appid === item.appid);
    if (owned) return openDetails(owned);
    const g = { appid: item.appid, name: item.name, installed: false, store: true, size: 0, art: null, price: item.price, free: item.free };
    storeGames.set(item.appid, g);
    openDetails(g);
  }
  // Loads the store front lists once (the main process also caches them for 15 minutes).
  async function loadStoreFront(force) {
    if (!api || !api.store || state.storeLoading) return;
    if (state.storeFront && !force) return;
    state.storeLoading = true; state.storeError = null;
    try { state.storeFront = await api.store.front(); } catch (e) { state.storeError = cleanError(e); }
    state.storeLoading = false;
    if (state.tab === 'store') softRender();
  }
  // Store title, the note that buying happens in Steam, and the Search / Open Steam Store buttons.
  function storeHeader(scr, zones) {
    const actions = h('div', { class: 'chips' });
    const zone = { items: [] };
    [
      { label: 'Search the store', icon: 'search', act: () => setTab('storesearch') },
      { label: 'Open Steam Store', icon: 'external', act: () => openSteam('steam://store') },
    ].forEach((b) => {
      const el = h('button', { class: 'chip' }, icon(b.icon), b.label);
      actions.append(el);
      zone.items.push({ el, activate: b.act });
    });
    scr.append(h('div', { class: 'lib-head store-head' },
      h('div', {}, h('h1', { class: 'lib-title', text: 'Steam Store' }), h('p', { class: 'muted', text: 'Prices from Steam for your region. You buy and pay in Steam itself.' })),
      actions));
    zones.push(zone);
  }
  // The Store tab: Specials, Top sellers, New releases and Coming soon rows.
  function renderStore(scr) {
    bump('storeVisits', 'store'); // counted once
    const zones = [];
    storeHeader(scr, zones);
    if (!api || !api.store) {
      scr.append(h('p', { class: 's-empty', text: 'The store loads in the desktop app.' }));
      return zones;
    }
    if (!state.storeFront && !state.storeError) loadStoreFront();
    if (state.storeError) {
      const retry = h('button', { class: 'chip active' }, icon('refresh'), 'Try again');
      scr.append(h('div', { class: 'notice' }, icon('info'), h('span', { text: state.storeError }), retry));
      zones.push({ items: [{ el: retry, activate: () => { state.storeError = null; loadStoreFront(true); render(); } }] });
      return zones;
    }
    if (!state.storeFront) {
      scr.append(h('p', { class: 's-empty' }, h('span', { class: 'spinner' }), ' Loading the store…'));
      return zones;
    }
    for (const sec of state.storeFront.sections) {
      const row = h('div', { class: 'store-row' });
      const zone = { items: [] };
      sec.items.forEach((item) => {
        const t = storeTile(item);
        row.append(t);
        zone.items.push({ el: t, activate: () => openStoreItem(item) });
      });
      scr.append(h('h2', { class: 's-h', text: sec.title }), row);
      zones.push(zone);
    }
    return zones;
  }
  // Store search: results come from Steam's store search, fetched shortly after you stop typing.
  let storeSearchTimer;
  // Sets the store search text and searches 350 ms after the last key press.
  function setStoreQuery(q) {
    q = q.replace(/^\s+/, '').replace(/\s{2,}/g, ' ').slice(0, 40);
    if (q === state.storeQuery) return;
    state.storeQuery = q;
    clearTimeout(storeSearchTimer);
    if (q.trim().length >= 2 && api && api.store) {
      state.storeSearching = true;
      storeSearchTimer = setTimeout(async () => {
        let items = [];
        let error = null;
        try { items = (await api.store.search(q)).items; } catch (e) { error = cleanError(e); }
        if (state.storeQuery !== q) return; // the player kept typing
        state.storeResults = { q, items, error };
        state.storeSearching = false;
        if (state.tab === 'storesearch') updateStoreSearch();
      }, 350);
    } else { state.storeSearching = false; state.storeResults = null; }
    if (state.tab === 'storesearch' && $('#s-results') && !state.modal && !state.guideOpen) updateStoreSearch();
    else render();
  }
  // Heading and tiles for the current store search.
  function storeSearchResults() {
    const q = state.storeQuery.trim();
    const r = state.storeResults;
    if (q.length < 2) return { heading: 'Type at least 2 letters to search the Steam store', els: [], zone: null };
    if (state.storeSearching || !r || r.q !== state.storeQuery) return { heading: 'Searching the store…', els: [], zone: null };
    if (r.error) return { heading: 'Couldn’t search the store', els: [h('p', { class: 's-empty', text: r.error })], zone: null };
    if (!r.items.length) return { heading: `No store results for “${q}”`, els: [], zone: null };
    const grid = h('div', { class: 'store-grid' });
    const zone = { items: [], cols: gridCols(grid) };
    r.items.forEach((item) => {
      const t = storeTile(item);
      grid.append(t);
      zone.items.push({ el: t, activate: () => openStoreItem(item) });
    });
    return { heading: `${r.items.length} store results for “${q}”`, els: [grid], zone };
  }
  // Swaps in new store results, keeping focus where it was.
  function updateStoreSearch() {
    const text = $('.s-text');
    if (!text) return;
    text.replaceChildren(h('span', { class: 's-query', text: state.storeQuery }), h('span', { class: 's-caret' }), state.storeQuery ? null : h('span', { class: 's-ph', text: 'Search the Steam store' }));
    const { heading, els, zone } = storeSearchResults();
    $('#s-heading').textContent = heading;
    $('#s-results').replaceChildren(...els);
    mainZones = [mainZones[0], mainZones[1], ...(zone ? [zone] : [])];
    nav.set(mainZones, { z: nav.z, i: nav.i });
    trimMemorySoon();
  }
  // The store search screen (same layout as library search).
  function renderStoreSearch(scr) {
    const field = h('div', { class: 's-field' }, icon('store'), h('span', { class: 's-text' }));
    const [kb, zKb] = searchKeyboard();
    scr.append(h('div', { class: 's-top' }, field, kb), h('h2', { id: 's-heading', class: 's-h' }), h('div', { id: 's-results' }));
    const { heading, els, zone } = storeSearchResults();
    field.querySelector('.s-text').append(h('span', { class: 's-query', text: state.storeQuery }), h('span', { class: 's-caret' }), state.storeQuery ? null : h('span', { class: 's-ph', text: 'Search the Steam store' }));
    scr.querySelector('#s-heading').textContent = heading;
    scr.querySelector('#s-results').append(...els);
    return zone ? [zKb, zone] : [zKb];
  }

  // ---------- game details ----------
  // Store details per game page, and fetches in progress.
  const storeInfo = new Map(); // appid -> details | null
  const storePending = new Set();
  const storeFailedAt = new Map(); // appid -> time of the last failed fetch (retried after 30 s, #5)
  // Fetches store details for a game page once; redraws the page when they arrive.
  function loadStoreInfo(g) {
    if (!api || !api.details || storeInfo.has(g.appid) || storePending.has(g.appid)) return;
    if (Date.now() - (storeFailedAt.get(g.appid) || 0) < 30000) return;
    storePending.add(g.appid);
    api.details(g.appid)
      .then((d) => { storeInfo.set(g.appid, d || { none: true }); storeFailedAt.delete(g.appid); }, () => storeFailedAt.set(g.appid, Date.now()))
      .finally(() => {
        storePending.delete(g.appid);
        if (state.tab === 'details' && state.detailsId === g.appid && !state.guideOpen && !lightbox) render();
      });
  }
  // Opens a game page and remembers which tab to go back to.
  function openDetails(g) {
    if (!g) return;
    if (state.tab !== 'details') state.returnTo = state.tab;
    state.detailsId = g.appid;
    state.selectedId = g.appid;
    bump('pages', g.appid);
    state.pos.details = null;
    state.tab = 'details';
    sfx('select');
    render();
  }
  // Unix time -> 'Nov 24, 2025' (nothing for impossible dates).
  const fmtDate = (sec) => (validTime(sec) ? new Date(sec * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : null);

  // A game page: title art, info chips, description, buttons, screenshots, achievements and information.
  // Three kinds: installed (Play...), owned but not installed (Install...), and store pages (Buy in Steam...).
  function renderDetails(scr, g) {
    loadStoreInfo(g);
    const raw = storeInfo.get(g.appid);
    const info = raw && !raw.none ? raw : null;
    const loading = storePending.has(g.appid);

    const installed = isInstalled(g);
    const forSale = !!g.store; // a store page for a game you don't own
    const price = (info && info.price) || g.price || null;
    const free = (info && info.isFree) || g.free;
    const chips = [
      forSale ? (info && info.comingSoon ? 'Coming soon' : 'Not in your library') : installed ? 'Installed' : 'Not installed',
      // play history only makes sense for games in your library
      forSale ? null : fmtSize(g.size),
      forSale ? null : fmtPlaytime(g.playtime),
      forSale ? null : fmtAgo(g.lastPlayed) || 'Not played yet',
      ...(info ? info.genres.slice(0, 3) : []),
    ].filter(Boolean).map((t) => h('span', { class: 'd-chip', text: t }));
    if (info && info.metacritic) chips.push(h('span', { class: 'd-chip score', text: `Metacritic ${info.metacritic}` }));
    if (forSale) { const tag = priceTag({ appid: g.appid, price, free }); if (tag) chips.unshift(h('span', { class: 'd-chip price-chip' }, tag)); }

    const actions = h('div', { class: 'd-actions' });
    const zAct = { items: [], cols: gridCols(actions) };
    // Buying happens in Steam: the launcher opens the game's page in the Steam client.
    const buyLabel = info && info.comingSoon ? 'Wishlist in Steam' : free ? 'Get it free in Steam' : price ? `Buy in Steam · ${money(price.final, price.currency)}` : 'View in Steam Store';
    (forSale ? [
      { label: buyLabel, icon: 'store', cls: 'primary', act: () => { toast('Opening the Steam store. Finish your purchase there.', { icon: 'store', ms: 4000 }); openSteam(`steam://store/${g.appid}`); } },
      { label: 'Community', icon: 'friends', url: `steam://url/GameHub/${g.appid}` },
    ] : installed ? [
      { label: 'Play', icon: 'play', cls: 'primary', act: () => launch(g) },
      { label: 'Open in Steam', icon: 'external', url: `steam://nav/games/details/${g.appid}` },
      { label: 'Store page', icon: 'store', url: `steam://store/${g.appid}` },
      { label: 'Community', icon: 'friends', url: `steam://url/GameHub/${g.appid}` },
      { label: 'Verify files', icon: 'verify', url: `steam://validate/${g.appid}` },
      { label: 'Uninstall', icon: 'trash', url: `steam://uninstall/${g.appid}` },
    ] : [
      { label: 'Install', icon: 'download', cls: 'primary', act: () => launch(g) },
      { label: 'Open in Steam', icon: 'external', url: `steam://nav/games/details/${g.appid}` },
      { label: 'Store page', icon: 'store', url: `steam://store/${g.appid}` },
      { label: 'Community', icon: 'friends', url: `steam://url/GameHub/${g.appid}` },
    ]).forEach((a) => {
      const b = h('button', { class: `d-btn ${a.cls || ''}` }, icon(a.icon), a.label);
      actions.append(b);
      zAct.items.push({ el: b, activate: a.act || (() => openSteam(a.url)) });
    });

    const desc = info && info.description
      ? h('p', { class: 'd-desc', text: info.description })
      : h('p', { class: 'd-desc muted', text:
        loading ? 'Loading store details…'
          : !api ? 'Store details (description, screenshots, genres) load in the desktop app.'
            : storeFailedAt.has(g.appid) ? 'Couldn’t load store details right now. Check your internet connection; they’ll load next time you open this page.'
              : raw && raw.none ? 'Steam has no store details for this game.'
                : 'No description available.' });

    const rows = [
      ['Developer', info && info.developers.join(', ')],
      ['Publisher', info && info.publishers.join(', ')],
      ['Release date', info && info.releaseDate],
      ['Size on disk', fmtSize(g.size)],
      ['Playtime', fmtPlaytime(g.playtime)],
      ['Last played', forSale ? null : fmtDate(g.lastPlayed) || 'Never'],
      ['Last updated', fmtDate(g.lastUpdated)],
      ['Install location', g.library],
      ['App ID', String(g.appid)],
    ].filter(([, v]) => v);
    const infoBox = h('dl', { class: 'd-info' }, rows.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v }))));

    const zones = [zAct];
    const body = h('div', { class: 'd-body' });
    const shots = info ? info.screenshots.filter((x) => safeImg(x.thumb) && safeImg(x.full)) : [];
    if (shots.length) {
      const row = h('div', { class: 'd-shots' });
      const zShots = { items: [] };
      shots.forEach((s, i) => {
        const b = h('button', { class: 'd-shot', title: 'View screenshot' }, h('img', { src: s.thumb, alt: '', loading: 'lazy', draggable: 'false' }));
        row.append(b);
        zShots.items.push({ el: b, activate: () => openShot(shots, i) });
      });
      body.append(h('section', {}, h('h2', { class: 'd-h', text: 'Screenshots' }), row));
      zones.push(zShots);
    } else {
      body.append(h('section', {}));
    }
    const side = h('section', {});
    const ach = forSale ? null : achievementsBox(g);
    if (ach) {
      side.append(h('h2', { class: 'd-h', text: 'Achievements' }), ach.el);
      if (ach.zone) zones.push(ach.zone);
    }
    side.append(h('h2', { class: 'd-h', text: 'Information' }), infoBox);
    body.append(side);

    scr.append(
      h('section', { class: 'd-hero' },
        h('div', { class: 'd-titlebox' }, titleArt(g, 'd-title')),
        h('div', { class: 'd-meta' }, chips),
        desc,
        actions),
      body,
    );
    return zones;
  }

  // Achievements for the signed-in player (Steam Web API)
  // Achievement results per game, and fetches in progress.
  const achInfo = new Map(); // appid -> result
  const achPending = new Set();
  // The achievements summary on a game page (progress, last 3 unlocked, 'View all').
  function achievementsBox(g) {
    if (!signedInWithKey() || !api.account) return null;
    if (!achInfo.has(g.appid) && !achPending.has(g.appid)) {
      achPending.add(g.appid);
      api.account.achievements(g.appid)
        .then((r) => achInfo.set(g.appid, r), () => achInfo.set(g.appid, { status: 'error' }))
        .finally(() => { achPending.delete(g.appid); if (state.tab === 'details' && state.detailsId === g.appid) softRender(); });
    }
    const r = achInfo.get(g.appid);
    const box = h('div', { class: 'd-ach' });
    let zone = null;
    if (!r) box.append(h('p', { class: 'muted', text: 'Loading achievements…' }));
    else if (r.status === 'ok') {
      const pct = Math.round((r.unlocked / r.total) * 100);
      box.append(
        h('div', { class: 'ach-top' }, icon('trophy'), h('strong', { text: `${r.unlocked} of ${r.total}` }), h('span', { class: 'muted', text: `${pct}%` })),
        h('div', { class: 'ach-bar' }, h('span', { style: { width: `${pct}%` } })),
        ...r.recent.map((a) => h('div', { class: 'ach-item' }, h('strong', { text: a.name }), h('small', { text: [a.description, a.unlockedAt ? `Unlocked ${fmtDate(a.unlockedAt)}` : ''].filter(Boolean).join(' · ') }))));
      if (r.list && r.list.length) {
        const all = h('button', { class: 'chip ach-all' }, icon('trophy'), `View all ${r.total} achievements`);
        box.append(all);
        zone = { items: [{ el: all, activate: () => openAchievements(g) }] };
      }
      if (r.unlocked === r.total) bump('perfect', g.appid);
    } else if (r.status === 'private') box.append(h('p', { class: 'muted', text: 'Your achievements are private. Set “Game details” to Public in Steam’s privacy settings to see them here.' }));
    else if (r.status === 'none') box.append(h('p', { class: 'muted', text: 'This game has no Steam achievements.' }));
    else box.append(h('p', { class: 'muted', text: 'Couldn’t load achievements right now.' }));
    return { el: box, zone };
  }

  // ---------- achievement lists (a game's Steam achievements, and the launcher's own) ----------
  // Rarity percentage: one decimal below 1%.
  const pctText = (p) => (p == null ? '' : p < 1 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`);
  // One achievement row: icon (grey when locked), name, description, progress, rarity and unlock date.
  function achRow(a) {
    const img = safeImg(a.achieved ? a.icon : (a.iconLocked || a.icon));
    const prog = a.progress && !a.achieved ? Math.min(100, Math.round((a.progress.n / a.progress.goal) * 100)) : null;
    return h('button', { class: `ach-row ${a.achieved ? 'got' : 'locked'}` },
      h('div', { class: 'ach-icon' }, img ? h('img', { src: img, alt: '', loading: 'lazy', draggable: 'false' }) : icon(a.achieved ? 'trophy' : 'lock')),
      h('div', { class: 'ach-main' },
        h('strong', { text: a.name }),
        h('small', { text: a.description || '' }),
        prog != null ? h('div', { class: 'ach-prog' }, h('div', { class: 'ach-bar' }, h('span', { style: { width: `${prog}%` } })), h('span', { class: 'muted', text: `${Math.min(a.progress.n, a.progress.goal)} / ${a.progress.goal}` })) : null),
      h('div', { class: 'ach-side' },
        a.rarity ? h('span', { class: `rarity r-${a.rarity.toLowerCase().replace(/\s+/g, '-')}`, text: `${a.rarity} · ${pctText(a.percent)}` }) : null,
        h('small', { class: 'muted', text: a.achieved ? (validTime(a.unlockedAt) ? `Unlocked ${fmtDate(a.unlockedAt)}` : 'Unlocked') : 'Locked' })));
  }
  /** Shared list screen: header, filter + sort chips, rows. */
  // Shared achievement list screen (Steam achievements and launcher achievements):
  // summary bar, All/Unlocked/Locked filters, sort chips, then the rows.
  function renderAchList(scr, { title, sub, items, sorts, key }) {
    const view = state.achView;
    const counts = { all: items.length, unlocked: items.filter((a) => a.achieved).length, locked: items.filter((a) => !a.achieved).length };
    const pct = counts.all ? Math.round((counts.unlocked / counts.all) * 100) : 0;
    const chips = h('div', { class: 'chips' });
    const zChips = { items: [] };
    const chip = (label, active, act) => {
      const c = h('button', { class: 'chip' + (active ? ' active' : ''), text: label });
      chips.append(c);
      zChips.items.push({ el: c, activate: act });
    };
    [['all', `All (${counts.all})`], ['unlocked', `Unlocked (${counts.unlocked})`], ['locked', `Locked (${counts.locked})`]]
      .forEach(([id, label]) => chip(label, view.filter === id, () => { view.filter = id; save(`${key}Filter`, id); state.pos[state.tab] = { z: 1, i: zChips.items.length ? 0 : 0 }; render(); }));
    chips.append(h('span', { class: 'chip-sep' }));
    sorts.forEach(([id, label]) => chip(label, view.sort === id, () => { view.sort = id; save(`${key}Sort`, id); render(); }));

    let list = items.filter((a) => view.filter === 'all' || (view.filter === 'unlocked' ? a.achieved : !a.achieved));
    const byName = (a, b) => a.name.localeCompare(b.name);
    if (view.sort === 'rarest') list = list.slice().sort((a, b) => ((a.percent ?? 101) - (b.percent ?? 101)) || byName(a, b));
    else if (view.sort === 'recent') list = list.slice().sort((a, b) => (b.achieved - a.achieved) || ((b.unlockedAt || 0) - (a.unlockedAt || 0)) || ((b.progress ? b.progress.n / b.progress.goal : 0) - (a.progress ? a.progress.n / a.progress.goal : 0)) || byName(a, b));
    else list = list.slice().sort(byName);

    const rows = h('div', { class: 'ach-list' });
    const zRows = { items: [], cols: gridCols(rows) };
    list.forEach((a) => { const r = achRow(a); rows.append(r); zRows.items.push({ el: r }); });
    scr.append(
      h('div', { class: 'lib-head ach-head' },
        h('div', {}, h('h1', { class: 'lib-title', text: title }), h('p', { class: 'muted', text: sub })),
        chips),
      h('div', { class: 'ach-summary' }, icon('trophy'), h('strong', { text: `${counts.unlocked} of ${counts.all} unlocked` }), h('div', { class: 'ach-bar' }, h('span', { style: { width: `${pct}%` } })), h('span', { class: 'muted', text: `${pct}%` })),
      list.length ? rows : h('p', { class: 's-empty', text: view.filter === 'locked' ? 'Nothing left to unlock. Well done!' : 'No achievements unlocked yet.' }));
    return list.length ? [zChips, zRows] : [zChips];
  }
  // Opens a game's full achievement list.
  function openAchievements(g) {
    state.achView = { appid: g.appid, filter: load('achFilter', 'all'), sort: load('achSort', 'rarest') };
    state.pos.achievements = null;
    state.tab = 'achievements';
    bump('achLists', g.appid);
    sfx('select');
    render();
  }
  // A game's Steam achievements (sorted rarest first when rarity is known).
  function renderAchievements(scr, g) {
    const r = achInfo.get(g.appid);
    if (!r || r.status !== 'ok' || !r.list) {
      scr.append(h('p', { class: 's-empty', text: 'Achievements aren’t available right now.' }));
      return [];
    }
    const hasRarity = r.list.some((a) => a.percent != null);
    if (!hasRarity && state.achView.sort === 'rarest') state.achView.sort = 'recent';
    return renderAchList(scr, {
      title: g.name,
      sub: hasRarity ? 'Steam achievements · rarity is the share of all players who have each one' : 'Steam achievements',
      items: r.list,
      sorts: [...(hasRarity ? [['rarest', 'Rarest']] : []), ['recent', 'Recent'], ['name', 'Name A–Z']],
      key: 'ach',
    });
  }
  // Opens the launcher's own achievements, remembering where to go back to.
  function openTrophies() {
    if (state.tab !== 'trophies') state.trophyReturn = state.tab === 'achievements' ? 'home' : state.tab;
    state.achView = { filter: load('trophyFilter', 'all'), sort: load('trophySort', 'recent') };
    state.pos.trophies = null;
    state.tab = 'trophies';
    sfx('select');
    render();
  }
  // The launcher's own achievements, with progress bars for multi-step ones.
  function renderTrophies(scr) {
    const items = LAUNCHER_ACH.map((a) => ({
      name: a.name,
      description: a.desc,
      achieved: !!achStore.unlocked[a.id],
      unlockedAt: achStore.unlocked[a.id] || 0,
      progress: a.goal > 1 ? { n: achStore.counters[a.counter] || 0, goal: a.goal } : null,
    }));
    return renderAchList(scr, { title: 'Launcher achievements', sub: 'Milestones for using Cool Steam Interface. They’re saved on this PC.', items, sorts: [['recent', 'Recent'], ['name', 'Name A–Z']], key: 'trophy' });
  }

  // Full-screen screenshot viewer: open, draw the current one, close.
  function openShot(shots, i) { lightbox = { shots, i }; drawShot(); sfx('select'); bump('shots'); }
  function drawShot() {
    let el = $('#lightbox');
    if (!el) {
      el = h('div', { id: 'lightbox', class: 'lightbox' });
      el.onclick = closeShot;
      document.body.append(el);
    }
    const s = lightbox.shots[lightbox.i];
    el.replaceChildren(h('img', { src: s.full || s.thumb, alt: '' }), h('span', { class: 'lb-count', text: `${lightbox.i + 1} / ${lightbox.shots.length}` }));
  }
  function closeShot() {
    lightbox = null;
    const el = $('#lightbox');
    if (el) el.remove();
    sfx('back');
  }

  // Shown when no games are found (or none are installed).
  function renderEmpty(scr) {
    const btn = h('button', { class: 'chip active', text: 'Open Steam Store' });
    scr.append(h('div', { class: 'empty' },
      icon('pad', 'ico big'),
      h('h1', { text: state.games.length ? 'No games installed' : 'No Steam games found' }),
      h('p', { text: state.error || (state.games.length ? 'Your owned games are in the Library. Install one to see it here.' : 'Install a game in Steam and it will show up here.') }),
      state.steamPath ? h('p', { class: 'muted', text: `Steam folder: ${state.steamPath}` }) : null,
      btn));
    return [{ items: [{ el: btn, activate: () => openSteam('steam://store') }] }];
  }

  // ---------- guide / control center ----------
  // Guide / Control center entries: account, tabs, recent games, Steam shortcuts and settings.
  function guideItems() {
    const recent = installedGames().slice(0, 3);
    const me = identity();
    return [
      ...(api && api.account ? [{ who: me, label: me.name, sub: me.status, act: () => { closeGuide(); openModal('account'); } }] : []),
      { icon: 'home', label: 'Home', act: () => { closeGuide(); setTab('home'); } },
      { icon: 'grid', label: 'Library', act: () => { closeGuide(); setTab('library'); } },
      { icon: 'search', label: 'Search', act: () => { closeGuide(); setTab('search'); } },
      ...recent.map((g) => ({ game: g, label: g.name, sub: fmtAgo(g.lastPlayed) || 'Ready to play', act: () => { closeGuide(); launch(g); } })),
      ...QUICK.slice(0, 3).map((q) => ({ icon: q.icon, label: q.label, act: () => { if (q.tab) { closeGuide(); setTab(q.tab); } else openSteam(q.url); } })),
      { icon: 'trophy', label: 'Launcher achievements', sub: `${Object.keys(achStore.unlocked).length} of ${LAUNCHER_ACH.length} unlocked`, act: () => { closeGuide(); openTrophies(); } },
      { icon: 'theme', label: `Style: ${state.theme === 'pulse' ? 'Pulse' : 'Nexus'}`, sub: 'Switch console style', act: () => toggleTheme() },
      ...(api && api.update ? [{
        icon: 'download',
        label: state.update && state.update.available ? `Update to ${state.update.version}` : 'Check for updates',
        sub: state.update && state.update.available ? 'New version available' : state.update && state.update.current ? `Version ${state.update.current}` : '',
        act: () => { closeGuide(); openModal('update'); },
      }] : []),
      { icon: state.sound ? 'sound' : 'mute', label: `Sounds: ${state.sound ? 'On' : 'Off'}`, act: () => { state.sound = !state.sound; save('sound', state.sound); openGuide(true); } },
      { icon: 'power', label: api ? 'Exit to desktop' : 'Close menu', act: () => (api ? api.quit() : closeGuide()) },
    ];
  }
  // Opens the Guide (Nexus: slides in from the left) or Control center (Pulse: slides up).
  function openGuide(keepFocus) {
    const pulse = state.theme === 'pulse';
    const g = $('#guide');
    const list = h('div', { class: 'guide-list' });
    const zone = { items: [], cols: pulse ? 0 : 1 };
    guideItems().forEach((it) => {
      const b = h('button', { class: 'guide-item' + (it.game ? ' game' : '') },
        it.game ? h('div', { class: 'guide-thumb' }, art(it.game, ['header', 'portrait'], 'guide-art')) : it.who ? avatarEl('avatar guide-avatar', it.who) : icon(it.icon),
        h('div', { class: 'guide-text' }, h('strong', { text: it.label }), it.sub ? h('small', { text: it.sub }) : null));
      list.append(b);
      zone.items.push({ el: b, activate: it.act });
    });
    g.replaceChildren(
      h('div', { class: 'guide-head' }, avatarEl(), h('strong', { text: pulse ? 'Control center' : 'Guide' }), h('span', { class: 'clock', text: timeStr() })),
      list);
    const wasOpen = state.guideOpen;
    const keep = keepFocus && wasOpen ? nav.i : 0;
    state.guideOpen = true;
    g.hidden = false;
    requestAnimationFrame(() => document.body.classList.add('guide-open'));
    nav.set([zone], { z: 0, i: keep });
    if (!wasOpen) sfx('select');
    renderHints();
  }
  function closeGuide() {
    if (!state.guideOpen) return;
    state.guideOpen = false;
    document.body.classList.remove('guide-open');
    setTimeout(() => { if (!state.guideOpen) $('#guide').hidden = true; }, 260);
    nav.set(mainZones, state.pos[state.tab] || { z: 1, i: 0 });
    sfx('back');
    renderHints();
  }

  // ---------- hints ----------
  // Button hints at the bottom: symbols match the controller in use (A/B/X/Y or ✕/○/□/△) or the keyboard.
  function renderHints() {
    const pad = state.input === 'pad';
    const ps = state.theme === 'pulse';
    // Symbols match the controller in your hands, whichever style is on screen (#3).
    const G = pad
      ? (state.padType === 'ps' ? { ok: '✕', back: '○', x: '□', y: '△', menu: 'Options', tabs: 'L1/R1' } : { ok: 'A', back: 'B', x: 'X', y: 'Y', menu: '☰', tabs: 'LB/RB' })
      : { ok: 'Enter', back: 'Esc', x: 'I', y: 'T', menu: 'G', tabs: 'Q / E' };
    let list;
    if (state.modal) {
      list = [[G.ok, 'Select', 'ok'], [G.back, 'Close', 'back']];
      if (state.modal.kind === 'key' && !pad) list.unshift(['0–9 A–F', 'Type key', 'type'], ['Ctrl+V', 'Paste', 'type']);
    } else if ((state.tab === 'search' || state.tab === 'storesearch') && !pad && !state.guideOpen) {
      // letters type into the search box, so only show keys that still do something
      list = [['Type', 'Search', 'type'], [G.ok, 'Select', 'ok'], ['⌫', 'Delete', 'del'], [G.back, 'Back', 'back']];
    } else {
      list = [[G.ok, 'Select', 'ok'], [G.back, 'Back', 'back']];
      if (!state.guideOpen && state.tab !== 'details') list.push([G.x, 'Details', 'x']);
      list.push([G.y, 'Switch style', 'y'], [G.menu, ps ? 'Control center' : 'Guide', 'menu']);
      if (!state.guideOpen) list.push([G.tabs, 'Tabs', 'tabs']);
    }
    $('#hints').replaceChildren(...list.map(([glyph, label, kind]) =>
      h('span', { class: 'hint' }, h('span', { class: `glyph ${pad ? 'pad' : 'key'} g-${kind}`, text: glyph }), label)));
  }
  // Switches the hints between keyboard and controller when the player changes input.
  function setInput(kind) {
    if (state.input === kind) return;
    state.input = kind;
    document.body.classList.toggle('pad', kind === 'pad');
    renderHints();
  }

  // ---------- render ----------
  // Rebuilds the current screen from `state`: top bar, the screen for the current tab, hints,
  // focus zones (restoring the last position) and the background. Dialogs stay on top.
  function render() {
    const detailsGame = state.tab === 'details' ? (state.games.find((g) => g.appid === state.detailsId) || storeGames.get(state.detailsId)) : null;
    if (state.tab === 'details' && !detailsGame) state.tab = 'home';
    const achGame = state.tab === 'achievements' && state.achView ? state.games.find((g) => g.appid === state.achView.appid) : null;
    if (state.tab === 'achievements' && !achGame) state.tab = 'home';
    document.body.className = `theme-${state.theme} view-${state.tab}${state.input === 'pad' ? ` pad pad-${state.padType}` : ''}`;
    const zTabs = renderTopbar();
    const scr = $('#screen');
    scr.replaceChildren();
    scr.className = `screen view-${state.tab}`;
    scr.scrollTop = 0;
    let zones;
    if ((!state.games.length && !['store', 'storesearch', 'details', 'trophies'].includes(state.tab)) || (state.tab === 'home' && !installedGames().length)) zones = renderEmpty(scr);
    else if (state.tab === 'details') zones = renderDetails(scr, detailsGame);
    else if (state.tab === 'achievements') zones = renderAchievements(scr, achGame);
    else if (state.tab === 'trophies') zones = renderTrophies(scr);
    else if (state.tab === 'store') zones = renderStore(scr);
    else if (state.tab === 'storesearch') zones = renderStoreSearch(scr);
    else if (state.tab === 'search') zones = renderSearch(scr);
    else if (state.tab === 'library') zones = renderLibrary(scr);
    else if (state.theme === 'pulse') zones = renderPulseHome(scr, installedGames());
    else zones = renderNexusHome(scr, installedGames());
    mainZones = [zTabs, ...zones];
    state.guideOpen = false;
    $('#guide').hidden = true;
    renderHints();
    if (state.modal) drawModal(true);
    else nav.set(mainZones, state.pos[state.tab] || { z: 1, i: 0 });
    setBackground(currentGame());
    trimMemorySoon();
  }
  // After the screen changes, let Chromium drop images the old screen used (they're cheap to
  // reload from thumbnails). Without this, browsing a big library keeps growing memory.
  let trimTimer;
  // Shortly after a screen change, ask Chromium to drop images the old screen used.
  function trimMemorySoon() {
    if (!api || !api.freeMemory) return;
    clearTimeout(trimTimer);
    trimTimer = setTimeout(() => api.freeMemory(), 1500);
  }
  // Switch tab (Home, Library, Search, Store...).
  function setTab(id) {
    if (state.tab === id) return;
    // A fresh search starts empty; coming back from a game's details keeps what you typed.
    if (id === 'search' && state.tab !== 'details') { state.query = ''; state.pos.search = null; bump('searches'); }
    state.tab = id;
    render();
  }
  // Pulse <-> Nexus.
  function toggleTheme() {
    state.theme = state.theme === 'pulse' ? 'nexus' : 'pulse';
    save('theme', state.theme);
    bump('styles', state.theme);
    state.pos = {};
    render();
    toast(state.theme === 'pulse' ? 'Pulse style' : 'Nexus style', { icon: 'theme', ms: 1600 });
    sfx('select');
  }

  // What each button does, for keyboard, controller and mouse alike:
  // activate, back, details, search, theme, guide, prevTab, nextTab.
  function command(c) {
    if (lightbox) {
      if (c === 'activate' || c === 'back') closeShot();
      return;
    }
    if (state.modal) {
      if (c === 'activate') { const it = nav.cur(); if (it && it.activate) { sfx('select'); it.activate(); } }
      else if (c === 'back') closeModal(true);
      return;
    }
    switch (c) {
      case 'activate': { const it = nav.cur(); if (it && it.activate) { sfx('select'); it.activate(); } break; }
      case 'back':
        if (state.guideOpen) closeGuide();
        else if (state.tab === 'details') { sfx('back'); setTab(state.returnTo || 'home'); }
        else if (state.tab === 'achievements') { sfx('back'); state.tab = 'details'; render(); }
        else if (state.tab === 'trophies') { sfx('back'); setTab(state.trophyReturn || 'home'); }
        else if (state.tab === 'storesearch') { sfx('back'); setTab('store'); }
        else if (state.tab !== 'home') { sfx('back'); setTab('home'); }
        else sfx('edge');
        break;
      case 'details': {
        const it = nav.cur();
        if (!state.guideOpen && it && it.game) openDetails(it.game);
        else sfx('edge');
        break;
      }
      case 'search': if (state.guideOpen) closeGuide(); setTab('search'); break;
      case 'theme': toggleTheme(); break;
      case 'guide': if (state.guideOpen) closeGuide(); else openGuide(); break;
      case 'prevTab': case 'nextTab': {
        if (state.guideOpen) break;
        // On a details page, step from the tab it was opened from (#6).
        let base = state.tab === 'details' || state.tab === 'achievements' ? state.returnTo : state.tab === 'trophies' ? state.trophyReturn : state.tab;
        if (base === 'storesearch') base = 'store';
        const cur = TABS.indexOf(base);
        const step = c === 'nextTab' ? 1 : -1;
        sfx('move');
        setTab(TABS[cur < 0 ? 0 : (cur + step + TABS.length) % TABS.length]);
        break;
      }
      default: break;
    }
  }

  // ---------- dialogs: welcome / signing in / account / API key (#8) ----------
  // Dialogs: welcome, signing-in, key, account, friend, update. Only one at a time.
  function openModal(kind, extra = {}) {
    state.modal = { kind, value: '', error: null, busy: false, ...extra };
    drawModal(false);
    sfx('select');
  }
  function closeModal(sound) {
    if (!state.modal) return;
    if (state.modal.kind === 'signing-in' && api && api.account) api.account.cancelSignIn();
    if (state.modal.kind === 'welcome' && api && api.account) api.account.dismissFirstRun();
    state.modal = null;
    const el = $('#modal');
    if (el) el.remove();
    nav.set(mainZones, state.pos[state.tab] || { z: 1, i: 0 });
    renderHints();
    if (sound) sfx('back');
  }
  // Builds the dialog's contents for its kind and gives its buttons the focus.
  function drawModal(keepFocus) {
    const m = state.modal;
    let wrap = $('#modal');
    if (!wrap) {
      wrap = h('div', { id: 'modal', class: 'modal-wrap', role: 'dialog', 'aria-modal': 'true' });
      document.body.append(wrap);
    }
    const zones = [];
    const buttonRow = (buttons, cls = 'm-actions') => {
      const row = h('div', { class: cls });
      const zone = { items: [], cols: gridCols(row) };
      buttons.filter(Boolean).forEach((b) => {
        const el = h('button', { class: `m-btn ${b.cls || ''}`, disabled: b.disabled || null }, b.icon ? icon(b.icon) : null, b.label);
        row.append(el);
        if (!b.disabled) zone.items.push({ el, activate: b.act });
      });
      zones.push(zone);
      return row;
    };
    const a = state.account || {};
    const me = identity();
    const err = m.error ? h('p', { class: 'm-error', role: 'alert', text: m.error }) : null;
    let body;

    if (m.kind === 'welcome') {
      body = [
        h('div', { class: 'm-hero' }, avatarEl('avatar xl')),
        h('h1', { text: 'Sign in with Steam' }),
        h('p', { text: 'See your friends online, every game you own, your playtime and achievements.' }),
        a.local ? h('p', { class: 'muted', text: `Steam on this PC is signed in as ${a.local.name}.` }) : null,
        h('p', { class: 'm-safe' }, icon('verify'), 'You sign in on Steam’s own website, in your web browser. Cool Steam Interface never sees your password.'),
        err,
        buttonRow([
          { label: 'Sign in with Steam', icon: 'user', cls: 'primary', act: doSignIn },
          { label: 'Skip for now', act: () => closeModal(true) },
        ]),
      ];
    } else if (m.kind === 'signing-in') {
      body = [
        h('div', { class: 'm-hero' }, h('span', { class: 'spinner big' })),
        h('h1', { text: 'Finish signing in in your browser' }),
        h('p', { text: 'A Steam sign-in page opened in your web browser. Sign in there, then come back here.' }),
        h('p', { class: 'muted', text: 'Steam Guard codes and saved logins work as usual there.' }),
        buttonRow([{ label: 'Cancel', act: () => closeModal(true) }]),
      ];
    } else if (m.kind === 'key') {
      const valid = /^[0-9A-F]{32}$/i.test(m.value);
      const kb = h('div', { class: 'm-kb' });
      const zKb = { items: [], cols: 8 };
      [...'0123456789ABCDEF'].forEach((c) => {
        const b = h('button', { class: 'm-key' }, c);
        kb.append(b);
        zKb.items.push({ el: b, activate: () => keyInput(m.value + c) });
      });
      [
        { label: 'Paste', icon: 'paste', act: async () => { try { keyInput(await api.clipboardText()); } catch { /* ignore */ } } },
        { label: 'Delete', icon: 'backspace', act: () => keyInput(m.value.slice(0, -1)) },
        { label: 'Clear', icon: 'x', act: () => keyInput('') },
      ].forEach((k) => {
        const b = h('button', { class: 'm-key wide', title: k.label }, icon(k.icon), k.label);
        kb.append(b);
        zKb.items.push({ el: b, activate: k.act });
      });
      body = [
        h('h1', { text: 'Add your Steam Web API key' }),
        h('p', { text: 'Steam needs a personal key before an app can read your games and friends. It takes a minute:' }),
        h('ol', { class: 'm-steps' },
          h('li', { text: 'Open Steam’s key page (button below) and sign in.' }),
          h('li', { text: 'For “Domain name” enter anything, for example localhost. Accept the terms and click Register.' }),
          h('li', { text: 'Copy the key and paste it here.' })),
        h('div', { class: 'm-field' + (valid ? ' ok' : '') }, icon('key'),
          h('span', { class: 'm-value', text: m.value || '' }), h('span', { class: 's-caret' }),
          m.value ? h('span', { class: 'm-count', text: `${m.value.length}/32` }) : h('span', { class: 's-ph', text: '32 letters and numbers' })),
        kb,
        err,
        h('p', { class: 'm-safe' }, icon('verify'), 'Your key is stored encrypted on this PC and only sent to Steam.'),
      ];
      zones.push(zKb);
      body.push(buttonRow([
        { label: m.busy ? 'Checking…' : 'Save key', icon: 'check', cls: 'primary', disabled: !valid || m.busy, act: saveKey },
        { label: 'Open Steam key page', icon: 'external', act: () => api.account.openWeb('apikey') },
        { label: 'Cancel', act: () => closeModal(true) },
      ]));
    } else if (m.kind === 'friend') {
      const f = m.friend;
      const url = joinUrlFor(f);
      const ownsGame = f.gameId && state.games.some((g) => g.appid === f.gameId);
      body = [
        h('div', { class: 'm-profile' }, avatarEl('avatar xl', f), h('div', {}, h('h1', { text: f.name }), h('p', { class: `m-status ${f.state > 0 ? 'online' : 'offline'}`, text: f.status }))),
        f.playing && !url ? h('p', { class: 'm-note' }, icon('info'), `${f.name}’s game isn’t open to join right now. You can still send a message.`) : null,
        url && !ownsGame ? h('p', { class: 'm-note' }, icon('info'), `You don’t seem to own ${f.playing}. Steam will show you its store page.`) : null,
        buttonRow([
          url ? { label: 'Join game', icon: 'join', cls: 'primary', act: () => { bump('joins'); closeModal(); toast(`Joining ${f.name} in ${f.playing}…`, { spin: true }); openSteam(url); } } : null,
          { label: 'Message', icon: 'friends', cls: url ? '' : 'primary', act: () => { closeModal(); openSteam(`steam://friends/message/${f.steamid}`); } },
          { label: 'View profile', icon: 'user', act: () => { closeModal(); openSteam(`steam://url/SteamIDPage/${f.steamid}`); } },
          { label: 'Close', act: () => closeModal(true) },
        ]),
      ];
    } else if (m.kind === 'update') {
      const u = state.update || {};
      if (!m.phase) { m.phase = 'checking'; runUpdateCheck(); }
      if (m.phase === 'checking') {
        body = [h('div', { class: 'm-hero' }, h('span', { class: 'spinner big' })), h('h1', { text: 'Checking for updates…' }), buttonRow([{ label: 'Close', act: () => closeModal(true) }])];
      } else if (m.phase === 'error') {
        body = [
          h('h1', { text: 'Couldn’t check for updates' }),
          h('p', { class: 'm-error', text: m.error || u.error || 'Unknown error' }),
          u.current ? h('p', { class: 'muted', text: `You have version ${u.current}.` }) : null,
          buttonRow([{ label: 'Try again', icon: 'refresh', cls: 'primary', act: () => { m.phase = null; m.error = null; drawModal(false); } }, { label: 'Close', act: () => closeModal(true) }]),
        ];
      } else if (m.phase === 'downloading') {
        const pct = Math.round((m.progress || 0) * 100);
        body = [
          h('h1', { text: `Downloading ${u.version}…` }),
          h('div', { class: 'ach-bar upd-bar' }, h('span', { style: { width: `${pct}%` } })),
          h('p', { class: 'muted', text: `${pct}%${u.size ? ` of ${fmtSize(u.size)}` : ''}` }),
          buttonRow([{ label: 'Hide', act: () => closeModal(true) }]),
        ];
      } else if (m.phase === 'ready') {
        body = [
          h('div', { class: 'm-hero' }, icon('check', 'ico big')),
          h('h1', { text: `Version ${u.version} is ready to install` }),
          h('p', { text: 'Cool Steam Interface will close and the installer will open. Your settings and sign-in are kept.' }),
          buttonRow([{ label: 'Install now', icon: 'download', cls: 'primary', act: () => { bump('updates'); api.update.install(); } }, { label: 'Later', act: () => closeModal(true) }]),
        ];
      } else if (u.available) {
        body = [
          h('h1', { text: `Version ${u.version} is available` }),
          h('p', { class: 'muted', text: `You have version ${u.current}.${u.published ? ` Released ${u.published}.` : ''}` }),
          u.notes ? h('p', { class: 'upd-notes', text: u.notes }) : null,
          u.canInstall ? null : h('p', { class: 'm-note' }, icon('info'), 'Updates install from the installed Windows app. You can also download the new setup file from the project page.'),
          err,
          buttonRow([
            u.canInstall ? { label: `Download and install${u.size ? ` (${fmtSize(u.size)})` : ''}`, icon: 'download', cls: 'primary', act: startUpdateDownload } : null,
            { label: 'Later', act: () => closeModal(true) },
          ]),
        ];
      } else {
        body = [
          h('div', { class: 'm-hero' }, icon('check', 'ico big')),
          h('h1', { text: 'You’re up to date' }),
          h('p', { class: 'muted', text: `Version ${u.current}` }),
          buttonRow([{ label: 'Close', cls: 'primary', act: () => closeModal(true) }]),
        ];
      }
    } else {
      // account
      const d = state.acct;
      const rows = [
        ['Steam account', a.steamid ? `Signed in · ${a.steamid}` : 'Not signed in'],
        ['On this PC', a.local ? a.local.name : 'No Steam account found'],
        ['Web API key', !a.steamid ? '—' : a.keyStorage === 'encrypted' ? 'Saved (encrypted)' : a.keyStorage === 'memory' ? 'Saved for this session only' : 'Not set'],
        d ? ['Games owned', d.ownedStatus === 'ok' ? String(d.owned.length) : 'Private'] : null,
        d ? ['Friends', d.friendsStatus === 'ok' ? `${d.friends.filter((f) => f.state > 0).length} online of ${d.friends.length}` : 'Private'] : null,
      ].filter(Boolean);
      const notes = [];
      if (a.keyStorage === 'memory') notes.push('This PC has no secure storage, so the key is kept only until you close the app.');
      if (d && (d.ownedStatus === 'private' || d.friendsStatus === 'private' || (d.profile && !d.profile.isPublic))) notes.push('Parts of your Steam profile are private. Set your Profile, Game details and Friends list to Public in Steam’s privacy settings to see them here.');
      if (state.acctError) notes.push(`Couldn’t reach Steam: ${state.acctError}`);
      body = [
        h('div', { class: 'm-profile' }, avatarEl('avatar xl'), h('div', {}, h('h1', { text: me.name }), h('p', { class: `m-status ${me.dot}`, text: me.status }))),
        h('dl', { class: 'm-rows' }, rows.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v })))),
        ...notes.map((t) => h('p', { class: 'm-note' }, icon('info'), t)),
        err,
        buttonRow(a.steamid ? [
          a.hasKey ? { label: 'Refresh', icon: 'refresh', act: async () => { closeModal(); await refreshAccount(true); toast('Steam profile updated', { icon: 'refresh', ms: 1800 }); } } : null,
          { label: a.hasKey ? 'Change API key' : 'Add API key', icon: 'key', cls: a.hasKey ? '' : 'primary', act: () => openModal('key') },
          a.hasKey ? { label: 'Remove API key', icon: 'trash', act: async () => { await api.account.clearKey(); await refreshAccount(); openModal('account'); toast('API key removed', { ms: 1800 }); } } : null,
          { label: 'Steam privacy settings', icon: 'verify', act: () => api.account.openWeb('privacy') },
          a.hasKey ? { label: `Friend alerts: ${prefs.alerts ? 'On' : 'Off'}`, icon: 'bell', act: () => { prefs.alerts = !prefs.alerts; save('friendAlerts', prefs.alerts); drawModal(true); } } : null,
          a.hasKey && prefs.alerts ? { label: `Alerts while playing: ${prefs.bgAlerts ? 'On' : 'Off'}`, icon: 'bell', act: () => { prefs.bgAlerts = !prefs.bgAlerts; save('friendAlertsBg', prefs.bgAlerts); drawModal(true); } } : null,
          { label: 'Switch account', icon: 'user', act: doSignIn },
          { label: 'Sign out', icon: 'logout', act: async () => { await api.account.signOut(); state.libFilter = 'installed'; await refreshAccount(); closeModal(); toast('Signed out of Steam', { icon: 'logout', ms: 1800 }); } },
          { label: 'Close', act: () => closeModal(true) },
        ] : [
          { label: 'Sign in with Steam', icon: 'user', cls: 'primary', act: doSignIn },
          { label: 'Close', act: () => closeModal(true) },
        ]),
      ];
    }
    wrap.replaceChildren(h('div', { class: `modal modal-${m.kind}` }, ...body.filter(Boolean)));
    const pos = keepFocus ? { z: nav.z, i: nav.i } : { z: 0, i: 0 };
    nav.set(zones, pos);
    renderHints();
  }
  // ---------- updates ----------
  let notifiedUpdate = null;
  // Asks the main process for the update status and updates an open update dialog.
  async function runUpdateCheck() {
    let r;
    try { r = await api.update.check(); } catch (e) { r = { error: cleanError(e) }; }
    state.update = { ...(state.update || {}), ...r };
    const m = state.modal;
    if (m && m.kind === 'update' && m.phase === 'checking') { m.phase = r.error ? 'error' : 'done'; m.error = r.error || null; drawModal(false); }
    return r;
  }
  /** Quiet check at start-up and every 6 hours: only speaks up when there is something new. */
  // The quiet check at start-up and every 6 hours.
  async function autoCheckUpdate() {
    if (!api || !api.update || state.modal) return;
    const r = await runUpdateCheck();
    if (r.available && notifiedUpdate !== r.version) {
      notifiedUpdate = r.version;
      toast(`Update ${r.version} is available. Open the ${state.theme === 'pulse' ? 'Control center' : 'Guide'} to install it.`, { icon: 'download', ms: 7000 });
    }
  }
  // Downloads the update with a progress bar, then offers Install now.
  async function startUpdateDownload() {
    const m = state.modal;
    m.phase = 'downloading'; m.progress = 0; drawModal(false);
    const off = api.update.onProgress((p) => {
      m.progress = p;
      if (state.modal === m) {
        const bar = $('.upd-bar span'); const t = $('.modal .muted');
        if (bar) bar.style.width = `${Math.round(p * 100)}%`;
        if (t) t.textContent = `${Math.round(p * 100)}%${state.update.size ? ` of ${fmtSize(state.update.size)}` : ''}`;
      }
    });
    try {
      await api.update.download();
      m.phase = 'ready';
      if (state.modal === m) drawModal(false);
      else { state.modal = null; openModal('update', { phase: 'ready' }); }
    } catch (e) {
      m.phase = 'done'; m.error = cleanError(e);
      if (state.modal === m) drawModal(false);
      else toast(`Update download failed: ${cleanError(e)}`, { ms: 6000 });
    } finally { off(); }
  }

  // API key text: hexadecimal only, upper case, at most 32 characters.
  function keyInput(v) {
    if (!state.modal || state.modal.kind !== 'key') return;
    state.modal.value = String(v || '').replace(/[^0-9a-f]/gi, '').toUpperCase().slice(0, 32);
    state.modal.error = null;
    drawModal(true);
  }
  // Checks the key with Steam (via the main process) and saves it.
  async function saveKey() {
    const m = state.modal;
    m.busy = true; m.error = null; drawModal(true);
    try {
      const r = await api.account.setKey(m.value);
      closeModal();
      toast(r.storage === 'memory' ? 'Key saved for this session (no secure storage on this PC)' : 'Steam Web API key saved', { icon: 'key', ms: 2600 });
      await refreshAccount(true);
    } catch (e) {
      if (state.modal === m) { m.busy = false; m.error = cleanError(e); drawModal(true); }
    }
  }
  // Sign in with Steam, then ask for the API key if there isn't one yet.
  async function doSignIn() {
    if (!api || !api.account) return;
    openModal('signing-in');
    try {
      state.account = await api.account.signIn();
      toast('Signed in to Steam', { icon: 'user', ms: 2000 });
      bump('signedIn');
      if (!state.account.hasKey) openModal('key');
      else { closeModal(); await refreshAccount(true); }
    } catch (e) {
      const msg = cleanError(e);
      if (state.modal && state.modal.kind === 'signing-in') {
        state.modal = null; // don't cancel twice
        openModal('account', { error: /cancelled/i.test(msg) ? null : msg });
      }
    }
  }
  document.addEventListener('paste', (e) => {
    if (state.modal && state.modal.kind === 'key') { keyInput(e.clipboardData.getData('text')); e.preventDefault(); }
  });

  // ---------- keyboard ----------
  addEventListener('keydown', (e) => {
    const dirs = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const k = e.key;
    let handled = true;
    if (state.modal && state.modal.kind === 'key' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (/^[0-9a-f]$/i.test(k)) { keyInput(state.modal.value + k); e.preventDefault(); setInput('keyboard'); return; }
      if (k === 'Backspace') { keyInput(state.modal.value.slice(0, -1)); e.preventDefault(); return; }
    }
    const typing = (state.tab === 'search' || state.tab === 'storesearch') && !state.guideOpen && !state.modal && !lightbox && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (typing && k.length === 1) { typeChar(k.toLowerCase()); e.preventDefault(); setInput('keyboard'); return; }
    if (typing && k === 'Backspace' && currentQuery()) { delChar(); e.preventDefault(); return; }
    if (dirs[k]) nav.move(dirs[k]);
    else if (k === '/' || k === 's' || k === 'S' || ((e.ctrlKey || e.metaKey) && (k === 'f' || k === 'F'))) command('search');
    else if (k === 'i' || k === 'I') command('details');
    else if (k === 'Enter' || k === ' ') command('activate');
    else if (k === 'Escape' || k === 'Backspace') command('back');
    else if (k === 't' || k === 'T') command('theme');
    else if (k === 'g' || k === 'G' || k === 'Home' || k === 'ContextMenu') command('guide');
    else if (k === 'q' || k === 'Q' || k === 'PageUp') command('prevTab');
    else if (k === 'e' || k === 'E' || k === 'PageDown') command('nextTab');
    else if (k !== 'Tab') handled = false;
    if (handled) { e.preventDefault(); setInput('keyboard'); }
  });

  // ---------- gamepad (Xbox, DualSense, Steam Deck, etc. via the standard mapping) ----------
  // Which controller buttons/directions are currently held (for repeat and press detection).
  const held = {};
  // Held direction: act at once, again after 380 ms, then every 110 ms.
  function repeat(key, on, t, fn) {
    if (!on) { delete held[key]; return; }
    const s = held[key];
    if (!s) { held[key] = { next: t + 380 }; fn(); } else if (t >= s.next) { s.next = t + 110; fn(); }
  }
  // Button: act only on the moment it goes down.
  function edge(key, on, fn) { if (on && !held[key]) fn(); held[key] = on || undefined; }
  // Standard gamepad button numbers -> commands (0=A/✕, 1=B/○, 2=X/□, 3=Y/△, 4/5=LB/RB, 8/9=View/Menu, 11=R3, 16=Guide).
  const BUTTONS = { 0: 'activate', 1: 'back', 2: 'details', 3: 'theme', 11: 'search', 4: 'prevTab', 5: 'nextTab', 8: 'guide', 9: 'guide', 16: 'guide' };
  // Controller input only counts while this window is the active, visible one. Otherwise
  // pressing A inside a game running in front of the launcher would also press A here (#2).
  // After the window becomes active again, everything must be let go once ("re-arm") so a
  // button still held from the game doesn't fire.
  let padArmed = false;
  const windowActive = () => document.hasFocus() && !document.hidden;
  const padPressed = (gp) => gp.buttons.some((b) => b && b.pressed) || gp.axes.slice(0, 2).some((a) => Math.abs(a) > 0.55);
  function disarmPads() {
    padArmed = false;
    for (const k of Object.keys(held)) delete held[k];
  }
  addEventListener('blur', disarmPads);
  document.addEventListener('visibilitychange', () => { if (document.hidden) disarmPads(); });

  /** Sony vendor id 054c or a PlayStation name means PlayStation symbols; everything else (Xbox 045e,
   *  Steam Deck/Controller 28de, generic XInput pads) uses the A/B/X/Y layout. */
  const padTypeOf = (id) => (/(^|[^0-9a-f])054c([^0-9a-f]|$)|dualsense|dualshock|playstation|sony/i.test(id) ? 'ps' : 'xbox');

  // Reads all controllers every frame (the browser Gamepad API has no events for buttons).
  function pollPads(t) {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    if (!windowActive()) {
      if (padArmed) disarmPads();
      requestAnimationFrame(pollPads);
      return;
    }
    if (!padArmed) {
      if (pads.some(padPressed)) { requestAnimationFrame(pollPads); return; }
      padArmed = true;
    }
    for (const gp of pads) {
      const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const ax = gp.axes;
      const dirs = {
        up: btn(12) || ax[1] < -0.55, down: btn(13) || ax[1] > 0.55,
        left: btn(14) || ax[0] < -0.55, right: btn(15) || ax[0] > 0.55,
      };
      let any = false;
      for (const [d, on] of Object.entries(dirs)) { if (on) any = true; repeat(`${gp.index}${d}`, on, t, () => nav.move(d)); }
      for (const [b, act] of Object.entries(BUTTONS)) {
        const on = btn(+b);
        if (on) any = true;
        edge(`${gp.index}b${b}`, on, () => command(act));
      }
      if (any) {
        setInput('pad');
        const id = gp.id.toLowerCase();
        const type = padTypeOf(id);
        if (type !== state.padType) { state.padType = type; renderHints(); }
        document.body.classList.toggle('pad-ps', type === 'ps');
        document.body.classList.toggle('pad-xbox', type === 'xbox');
      }
    }
    requestAnimationFrame(pollPads);
  }
  addEventListener('gamepadconnected', (e) => { toast('Controller connected', { icon: 'pad', ms: 2000 }); setInput('pad'); void e; });

  // ---------- memory: let go of images while a game is running ----------
  // When the launcher is minimized or covered by a game, clear the screen and Chromium's image
  // cache so the game gets the memory; redraw when the player comes back.
  // True while the launcher is hidden or minimized (a game is in front).
  let sleeping = false;
  document.addEventListener('visibilitychange', () => {
    if (!api) return;
    if (document.hidden && !sleeping) {
      sleeping = true;
      $('#screen').replaceChildren();
      document.querySelectorAll('.bg-layer').forEach((l) => l.replaceChildren());
      bgCurrent = null;
      if (state.guideOpen) { state.guideOpen = false; $('#guide').hidden = true; }
      if (lightbox) { lightbox = null; const el = $('#lightbox'); if (el) el.remove(); }
      setTimeout(() => { if (sleeping && api.freeMemory) api.freeMemory(); }, 500);
    } else if (!document.hidden && sleeping) {
      sleeping = false;
      render();
    }
  });

  // ---------- boot ----------
  // Start-up: load the library, draw, load the account, start the controller loop, friend checks and update checks.
  async function init() {
    let data;
    if (api) {
      try { data = await api.library(); } catch (e) { data = { games: [], error: e.message }; }
    } else {
      data = { games: window.DEMO_GAMES || [], steamPath: null };
    }
    state.localGames = data.games || [];
    state.games = state.localGames.slice();
    state.steamPath = data.steamPath || null;
    state.error = data.error || null;
    const first = installedGames()[0];
    state.selectedId = first ? first.appid : null;
    render();
    if (api && api.account) {
      await refreshAccount();
      if (state.account && !state.account.firstRunDone && !state.account.steamid) openModal('welcome');
    }
    bump('styles', state.theme);
    if (api && api.account) setInterval(checkFriends, 60 * 1000);
    if (api && api.update) {
      setTimeout(autoCheckUpdate, 4000);
      setInterval(autoCheckUpdate, 6 * 60 * 60 * 1000);
    }
    requestAnimationFrame(pollPads);
    setInterval(() => document.querySelectorAll('.clock').forEach((c) => { c.textContent = timeStr(); }), 15000);
    if (state.demo) toast('Demo library: run the desktop app to load your own Steam games', { ms: 5000 });
  }
  init();
})();
