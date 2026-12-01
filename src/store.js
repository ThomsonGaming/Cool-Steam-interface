'use strict';
// Fetches public store info (description, genres, screenshots...) for the details page.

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
  };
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

module.exports = { parseAppDetails, stripHtml, fetchAppDetails };
