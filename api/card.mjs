// Live profile cards. Vercel serverless function: every time GitHub loads your README image,
// this fetches fresh data from GitHub and draws the card.
//
//   /api/card?name=gh-snake&theme=dark      name: gh-snake | gh-stats | gh-langs | gh-repos
//   /api/card?name=debug                    JSON health check (never shows your token)
import { THEMES, embedFonts, loadFonts } from '../scripts/theme.mjs';
import { DYNAMIC, fetchData } from '../scripts/dynamic.mjs';

const login = process.env.PROFILE_LOGIN || 'Nikhil-Captainn';
const token = process.env.PROFILE_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
const TTL = 20_000; // data is re-fetched at most every 20 seconds

let cache = { t: 0, data: null };
let inflight = null;
async function getData() {
  if (cache.data && Date.now() - cache.t < TTL) return cache.data;
  if (!inflight) {
    inflight = fetchData(login, token)
      .then((d) => { cache = { t: Date.now(), data: d }; return d; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

const errorCard = (theme, msg) => {
  const dark = theme !== 'light';
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="490" height="120" viewBox="0 0 490 120"><rect width="490" height="120" rx="18" fill="${dark ? '#10131A' : '#fff'}" stroke="${dark ? '#2a3040' : '#e7e2d6'}"/><text x="24" y="44" font-family="monospace" font-size="12" fill="#E8481F" letter-spacing="2">LIVE CARD ERROR</text><text x="24" y="72" font-family="monospace" font-size="11" fill="${dark ? '#aab' : '#555'}">${esc(msg).slice(0, 70)}</text><text x="24" y="92" font-family="monospace" font-size="11" fill="${dark ? '#778' : '#888'}">${esc(msg).slice(70, 140)}</text></svg>`;
};

export default async function handler(req, res) {
  const q = new URL(req.url, 'http://localhost').searchParams;
  const name = (q.get('name') || '').replace(/\.svg$/, '');
  const theme = q.get('theme') === 'light' ? 'light' : 'dark';
  try {
    const data = await getData();
    if (name === 'debug') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(JSON.stringify({
        ok: true, login, hasToken: Boolean(token), fetchedAt: data.fetchedAt, warnings: data.warns,
        calendar: { total: data.calendar.total, lastDay: data.calendar.weeks.at(-1)?.days.at(-1) },
        stats: data.stats, languages: data.langs.map((l) => `${l.name} ${l.pct.toFixed(1)}%`), languagesFrom: data.langsLabel,
        repos: data.repos.map((r) => r.name),
      }, null, 2));
    }
    const entry = DYNAMIC.find(([f]) => f === `${name}.svg`);
    if (!entry) {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      return res.status(404).send(errorCard(theme, `Unknown card "${name}". Use gh-snake, gh-stats, gh-langs or gh-repos.`));
    }
    const svg = embedFonts(entry[1](THEMES[theme], data), loadFonts());
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    // GitHub re-asks for the image on every view; the edge keeps one copy for 20 seconds.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20, stale-while-revalidate=20, must-revalidate');
    return res.status(200).send(svg);
  } catch (e) {
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(errorCard(theme, e.message));
  }
}
