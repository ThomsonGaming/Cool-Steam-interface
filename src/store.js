'use strict';
// Public Steam store data: game details (description, screenshots, price) for game pages, and the
// store front (specials, top sellers...) and store search for the Store tab. Buying always happens
// in Steam itself; nothing here handles payment.

// Steam's public store API (no account or key needed).
const STORE = 'https://store.steampowered.com';
// Only plain https addresses are passed on to the interface (no javascript:, data: or odd characters).
const httpsUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
// Steam gives prices as whole cents (1999 = 19.99); anything else becomes null.
const cents = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };
// A 3-letter ISO currency code such as USD, EUR or CAD.
const currencyCode = (c) => (typeof c === 'string' && /^[A-Z]{3}$/.test(c) ? c : null);

/** A price in the shape the UI shows: amounts in cents plus the 3-letter currency, or null. */
function toPrice(initial, final, discount, currency) {
  const cur = currencyCode(currency);
  const fin = cents(final);
  if (!cur || fin == null) return null;
  const init = cents(initial);
  // Discount percentage, kept between 0 and 100.
  const pct = Math.max(0, Math.min(100, Math.round(Number(discount) || 0)));
  // `initial` is the price before the discount (never below the final price).
  return { currency: cur, final: fin, initial: init != null && init > fin ? init : fin, discount: pct };
}

// Store descriptions contain HTML. The interface shows plain text only, so tags are removed
// and the common HTML entities turned back into characters.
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
  // The answer is keyed by app ID: { "730": { success: true, data: { ... } } }.
  const entry = json && json[String(appid)];
  // success:false means Steam has no store page for this app (delisted, private, tool...).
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
      // Keep only screenshots with https addresses, at most 8.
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
// Store lists and store search use slightly different shapes; both become { appid, name, image, price, free }.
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

// The store front lists shown in the Store tab, in order: [Steam's key, title shown].
const FRONT_SECTIONS = [['specials', 'Specials'], ['top_sellers', 'Top sellers'], ['new_releases', 'New releases'], ['coming_soon', 'Coming soon']];

/** The store front's featured lists, without duplicates inside a list. */
function parseStoreFront(json) {
  const sections = [];
  for (const [id, title] of FRONT_SECTIONS) {
    const seen = new Set();
    const items = (((json || {})[id] || {}).items || []).map(toStoreItem)
      // Drop invalid items and repeats (Set.add returns the set, which is truthy), keep 20 per list.
      .filter((x) => x && !seen.has(x.appid) && seen.add(x.appid)).slice(0, 20);
    if (items.length) sections.push({ id, title, items });
  }
  return { sections };
}

// Store search results: valid apps only, no repeats, at most 50.
function parseStoreSearch(json) {
  const seen = new Set();
  return { items: ((json || {}).items || []).map(toStoreItem).filter((x) => x && !seen.has(x.appid) && seen.add(x.appid)).slice(0, 50) };
}

// Caches so moving around the Store tab doesn't re-download the same lists.
const frontCache = { at: 0, data: null };
const searchCache = new Map();

// Downloads and parses JSON from the store, turning every failure into a message a player can understand.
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
// The store decides the currency and prices from where the request comes from, i.e. the player's own PC.
async function fetchStoreFront() {
  if (frontCache.data && Date.now() - frontCache.at < 15 * 60 * 1000) return frontCache.data;
  const data = parseStoreFront(await getJson(`${STORE}/api/featuredcategories?l=english`));
  Object.assign(frontCache, { at: Date.now(), data });
  return data;
}

/** Store search, cached for 10 minutes per term. */
async function searchStore(term) {
  // Tidy the search text: single spaces, no leading/trailing spaces, at most 60 characters.
  const q = String(term || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (q.length < 2) return { items: [] };
  const hit = searchCache.get(q.toLowerCase());
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  const data = parseStoreSearch(await getJson(`${STORE}/api/storesearch/?term=${encodeURIComponent(q)}&l=english`));
  searchCache.set(q.toLowerCase(), { at: Date.now(), data });
  // Keep at most 200 searches (the oldest is removed first).
  if (searchCache.size > 200) searchCache.delete(searchCache.keys().next().value);
  return data;
}

// Game page details, kept for as long as the app runs (null = Steam has no details for that app).
const cache = new Map();

// Details for one game page. Throws on network errors so the page can say so and retry later.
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
