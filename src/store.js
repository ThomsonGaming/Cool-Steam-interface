'use strict';
// Public Steam store data: game details (description, screenshots, price) for game pages, and the
// store front (specials, top sellers...) and store search for the Store tab. Buying always happens
// in Steam itself; nothing here handles payment.

const STORE = 'https://store.steampowered.com';
const httpsUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
const cents = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };
const currencyCode = (c) => (typeof c === 'string' && /^[A-Z]{3}$/.test(c) ? c : null);

/** A price in the shape the UI shows: amounts in cents plus the 3-letter currency, or null. */
function toPrice(initial, final, discount, currency) {
  const cur = currencyCode(currency);
  const fin = cents(final);
  if (!cur || fin == null) return null;
  const init = cents(initial);
  const pct = Math.max(0, Math.min(100, Math.round(Number(discount) || 0)));
  return { currency: cur, final: fin, initial: init != null && init > fin ? init : fin, discount: pct };
}

function stripHtml(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Turns the store's appdetails JSON into the small shape the UI needs (or null). */
function parseAppDetails(json, appid) {
  const entry = json && json[String(appid)];
  if (!entry || !entry.success || !entry.data) return null;
  const d = entry.data;
  return {
    description: stripHtml(d.short_description),
    developers: d.developers || [],
    publishers: d.publishers || [],
    genres: (d.genres || []).map((g) => g.description).filter(Boolean),
    releaseDate: (d.release_date && d.release_date.date) || null,
    metacritic: (d.metacritic && d.metacritic.score) || null,
    screenshots: (d.screenshots || [])
      .filter((s) => s && /^https:\/\//i.test(s.path_thumbnail || '') && /^https:\/\//i.test(s.path_full || ''))
      .slice(0, 8).map((s) => ({ thumb: s.path_thumbnail, full: s.path_full })),
    // Store info for games you don't own yet
    isFree: !!d.is_free,
    comingSoon: !!(d.release_date && d.release_date.coming_soon),
    price: d.price_overview
      ? toPrice(d.price_overview.initial, d.price_overview.final, d.price_overview.discount_percent, d.price_overview.currency)
      : null,
    header: httpsUrl(d.header_image),
  };
}

/** One game tile in the store: only apps with a name and a valid ID. */
function toStoreItem(i) {
  const appid = Number(i && i.id);
  if (!Number.isInteger(appid) || appid <= 0 || typeof i.name !== 'string' || !i.name.trim()) return null;
  if (i.type !== undefined && i.type !== 0 && i.type !== 'app') return null; // skip bundles, packages, DLC sets
  return {
    appid,
    name: i.name.trim().slice(0, 120),
    image: httpsUrl(i.header_image) || httpsUrl(i.large_capsule_image) || httpsUrl(i.tiny_image),
    price: i.price
      ? toPrice(i.price.initial, i.price.final, i.price.discount_percent, i.price.currency) // store search shape
      : toPrice(i.original_price, i.final_price, i.discount_percent, i.currency), // featured shape
    free: i.final_price === 0 && !i.discount_percent,
  };
}

const FRONT_SECTIONS = [['specials', 'Specials'], ['top_sellers', 'Top sellers'], ['new_releases', 'New releases'], ['coming_soon', 'Coming soon']];

/** The store front's featured lists, without duplicates inside a list. */
function parseStoreFront(json) {
  const sections = [];
  for (const [id, title] of FRONT_SECTIONS) {
    const seen = new Set();
    const items = (((json || {})[id] || {}).items || []).map(toStoreItem)
      .filter((x) => x && !seen.has(x.appid) && seen.add(x.appid)).slice(0, 20);
    if (items.length) sections.push({ id, title, items });
  }
  return { sections };
}

function parseStoreSearch(json) {
  const seen = new Set();
  return { items: ((json || {}).items || []).map(toStoreItem).filter((x) => x && !seen.has(x.appid) && seen.add(x.appid)).slice(0, 50) };
}

const frontCache = { at: 0, data: null };
const searchCache = new Map();

async function getJson(url) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  } catch {
    throw new Error('Couldn’t reach the Steam store. Check your internet connection.');
  }
  if (!res.ok) throw new Error(`The Steam store returned an error (${res.status}).`);
  try { return await res.json(); } catch { throw new Error('The Steam store sent an unexpected response.'); }
}

/** Featured lists, cached for 15 minutes. Prices are in the player's own region (based on their connection). */
async function fetchStoreFront() {
  if (frontCache.data && Date.now() - frontCache.at < 15 * 60 * 1000) return frontCache.data;
  const data = parseStoreFront(await getJson(`${STORE}/api/featuredcategories?l=english`));
  Object.assign(frontCache, { at: Date.now(), data });
  return data;
}

/** Store search, cached for 10 minutes per term. */
async function searchStore(term) {
  const q = String(term || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (q.length < 2) return { items: [] };
  const hit = searchCache.get(q.toLowerCase());
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  const data = parseStoreSearch(await getJson(`${STORE}/api/storesearch/?term=${encodeURIComponent(q)}&l=english`));
  searchCache.set(q.toLowerCase(), { at: Date.now(), data });
  if (searchCache.size > 200) searchCache.delete(searchCache.keys().next().value);
  return data;
}

const cache = new Map();

async function fetchAppDetails(appid) {
  const id = Number(appid);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Bad app id');
  if (cache.has(id)) return cache.get(id);
  const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${id}&l=english`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Store returned ${res.status}`);
  const out = parseAppDetails(await res.json(), id);
  cache.set(id, out);
  return out;
}

module.exports = { parseAppDetails, stripHtml, fetchAppDetails, parseStoreFront, parseStoreSearch, toStoreItem, fetchStoreFront, searchStore };
