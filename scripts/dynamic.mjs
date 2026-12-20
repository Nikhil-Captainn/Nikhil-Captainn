// Live cards: contribution calendar + snake, stats, languages.
// Data comes from the GitHub GraphQL API. Nothing here is hard-coded or invented.
import fs from 'node:fs';
import { THEMES, esc, svgDoc, card, lucide } from './theme.mjs';

const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

/** Numbers you maintain by hand (scripts/manual.json). Used whenever a live value is missing. */
let MANUAL = {};
try { MANUAL = JSON.parse(fs.readFileSync(new URL('./manual.json', import.meta.url), 'utf8')); } catch { /* optional */ }

/* ------------------------------------------------------------------ data */
const UA = { 'User-Agent': 'profile-readme' };

/** The public contribution graph exactly as shown on the profile page (includes private
 *  contributions when "Include private contributions" is switched on in GitHub profile settings). */
export function parseContributionsHtml(html) {
  const tips = new Map();
  for (const m of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const n = /^(\d+)\s+contribution/.exec(m[2].trim());
    tips.set(m[1], n ? +n[1] : 0);
  }
  const days = [];
  for (const m of html.matchAll(/<td\b[^>]*>/g)) {
    const tag = m[0];
    const date = /data-date="(\d{4}-\d{2}-\d{2})"/.exec(tag)?.[1];
    if (!date) continue;
    const level = +(/data-level="(\d)"/.exec(tag)?.[1] ?? 0);
    const id = /\bid="([^"]+)"/.exec(tag)?.[1];
    const count = id && tips.has(id) ? tips.get(id) : level;
    days.push({ date, count, level });
  }
  days.sort((a, b) => (a.date < b.date ? -1 : 1));
  const weeks = [];
  for (const d of days) {
    d.weekday = new Date(d.date + 'T00:00:00Z').getUTCDay();
    if (!weeks.length || d.weekday === 0) weeks.push({ days: [] });
    weeks[weeks.length - 1].days.push(d);
  }
  return { weeks, total: days.reduce((a, d) => a + d.count, 0), nDays: days.length };
}

async function scrapeCalendar(login) {
  const res = await fetch(`https://github.com/users/${login}/contributions`, { headers: { ...UA, Accept: 'text/html' } });
  if (!res.ok) throw new Error(`contributions page ${res.status}`);
  const cal = parseContributionsHtml(await res.text());
  if (cal.nDays < 300) throw new Error('contributions page had too few days');
  return cal;
}

export async function fetchData(login, token) {
  const warns = [];
  let u = null;
  if (token) {
    try { u = await graphql(login, token); } catch (e) { warns.push('GraphQL: ' + String(e.message).slice(0, 140)); }
  } else warns.push('No token set: public API only');

  // The calendar: GraphQL is the source of truth (same numbers as your profile). The scraped
  // profile page is the fallback.
  let calendar = null;
  const cc = u?.contributionsCollection?.contributionCalendar;
  if (cc?.weeks?.length) {
    calendar = {
      weeks: cc.weeks.map((w) => ({ days: w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVELS[d.contributionLevel] ?? 0, weekday: d.weekday })) })),
      total: cc.totalContributions,
    };
  }
  if (!calendar) {
    try { calendar = await scrapeCalendar(login); } catch (e) { warns.push('Calendar: ' + e.message); }
  }
  if (!calendar) throw new Error('Could not load contributions for ' + login + ' (' + warns.join('; ') + ')');

  const days = calendar.weeks.flatMap((w) => w.days);
  let longest = 0, run = 0;
  for (const d of days) { run = d.count > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  let current = 0, i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--; // today is not over yet
  for (; i >= 0 && days[i].count > 0; i--) current++;

  const now = new Date();
  const out = {
    login, updated: now.toISOString().slice(0, 10), fetchedAt: now.toISOString(), live: true, warns,
    calendar: { weeks: calendar.weeks, total: calendar.total }, stats: null, langs: [], repos: [], langsLabel: 'By bytes of code',
  };
  let repoList = null; // REST repo list, only loaded when needed
  if (u) {
    const langs = new Map();
    let stars = 0;
    for (const r of u.repositories.nodes) {
      stars += r.stargazerCount;
      for (const e of r.languages.edges) {
        const cur = langs.get(e.node.name) || { name: e.node.name, color: e.node.color || '#8b949e', size: 0 };
        cur.size += e.size;
        langs.set(e.node.name, cur);
      }
    }
    out.langs = topLangs(langs);
    const pinned = (u.pinnedItems?.nodes || []).filter((r) => r && r.name);
    const pick = pinned.length ? pinned : u.repositories.nodes.slice(0, 6);
    out.reposLabel = pinned.length ? 'PINNED ON GITHUB' : 'LATEST ON GITHUB';
    out.repos = pick.map((r) => ({
      name: r.name, desc: r.description || '', stars: r.stargazerCount, pushed: r.pushedAt,
      lang: r.primaryLanguage ? { name: r.primaryLanguage.name, color: r.primaryLanguage.color || '#8b949e' } : null,
    }));
    out.stats = {
      contributions: calendar.total, commits: u.contributionsCollection.totalCommitContributions,
      prs: u.pullRequests.totalCount, issues: u.issues.totalCount, repos: u.repositories.totalCount,
      stars, followers: u.followers.totalCount, current, longest,
    };
  } else {
    // GraphQL unavailable: rebuild the same numbers from the public REST API.
    out.stats = { contributions: calendar.total, commits: null, prs: null, issues: null, repos: null, stars: null, followers: null, current, longest };
    try {
      const me = await rest(`/users/${login}`, token);
      repoList = await rest(`/users/${login}/repos?per_page=100&type=owner&sort=pushed`, token);
      const own = repoList.filter((r) => !r.fork);
      out.stats.followers = me.followers;
      out.stats.repos = me.public_repos;
      out.stats.stars = own.reduce((a, r) => a + r.stargazers_count, 0);
      const count = async (url) => { try { return (await rest(url, token)).total_count; } catch { return null; } };
      out.stats.prs = await count(`/search/issues?q=author:${login}+type:pr&per_page=1`);
      out.stats.issues = await count(`/search/issues?q=author:${login}+type:issue&per_page=1`);
      out.stats.commits = await count(`/search/commits?q=author:${login}&per_page=1`);
      out.reposLabel = 'LATEST ON GITHUB';
      out.repos = own.slice(0, 6).map((r) => ({ name: r.name, desc: r.description || '', stars: r.stargazers_count, pushed: r.pushed_at, lang: r.language ? { name: r.language, color: COLORS[r.language] || '#8b949e' } : null }));
    } catch (e) { warns.push('REST: ' + e.message); }
  }

  // Languages: if the repos give fewer than 3, fall back to the PicksyStore project.
  if (out.langs.length < 3) {
    try {
      const names = (u?.repositories.nodes || []).map((r) => r.name);
      const rl = await restLangs(login, token, names, repoList);
      if (rl.all.length >= 3) out.langs = rl.all;
      else if (rl.featured && rl.featured.langs.length > out.langs.length) {
        out.langs = rl.featured.langs;
        out.langsLabel = `${rl.featured.name} · live project`;
      } else if (rl.all.length > out.langs.length) out.langs = rl.all;
    } catch (e) { warns.push('Languages: ' + e.message); }
  }
  return out;
}

const topLangs = (map) => {
  const total = [...map.values()].reduce((a, b) => a + b.size, 0) || 1;
  return [...map.values()].sort((a, b) => b.size - a.size).slice(0, 6).map((l) => ({ ...l, pct: (l.size / total) * 100 }));
};
const COLORS = { JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', HTML: '#e34c26', CSS: '#563d7c', SCSS: '#c6538c', Shell: '#89e051', Dockerfile: '#384d54', PLpgSQL: '#336790', 'Jupyter Notebook': '#DA5B0B', Java: '#b07219', 'C++': '#f34b7d', C: '#555555', PHP: '#4F5D95' };

async function rest(url, token) {
  const res = await fetch('https://api.github.com' + url, { headers: { ...UA, Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}
/** Language bytes through the REST API. Also finds the PicksyStore repo (override with FEATURED_REPO). */
let langCache = { t: 0, v: null, k: '' };
async function restLangs(login, token, knownNames = [], repoList = null) {
  if (langCache.v && Date.now() - langCache.t < 10 * 60e3 && langCache.k === login) return langCache.v;
  let repos = repoList || [];
  if (!repos.length) { try { repos = await rest(`/users/${login}/repos?per_page=100&type=owner&sort=pushed`, token); } catch (e) { console.warn('repo list failed:', e.message); } }
  const names = [...new Set([...repos.filter((r) => !r.fork).map((r) => r.name), ...knownNames])];
  const featuredName = process.env.FEATURED_REPO || names.find((n) => /picksy/i.test(n)) || null;
  const get = async (name) => { try { return await rest(`/repos/${login}/${name}/languages`, token); } catch { return null; } };
  const all = new Map();
  const add = (map, obj) => { for (const [n, size] of Object.entries(obj || {})) { const c = map.get(n) || { name: n, color: COLORS[n] || '#8b949e', size: 0 }; c.size += size; map.set(n, c); } };
  for (const n of names.slice(0, 40)) add(all, await get(n));
  let featured = null;
  if (featuredName) { const m = new Map(); add(m, await get(featuredName)); if (m.size) featured = { name: featuredName.replace(/^./, (c) => c.toUpperCase()), langs: topLangs(m) }; }
  const v = { all: topLangs(all), featured };
  langCache = { t: Date.now(), v, k: login };
  return v;
}

async function graphql(login, token) {
  const query = `query($login:String!){ user(login:$login){
    followers{ totalCount }
    repositories(ownerAffiliations:OWNER, isFork:false, first:100, orderBy:{field:PUSHED_AT, direction:DESC}){
      totalCount
      nodes{ name description pushedAt stargazerCount primaryLanguage{ name color }
        languages(first:8, orderBy:{field:SIZE, direction:DESC}){ edges{ size node{ name color } } } }
    }
    pinnedItems(first:6, types:REPOSITORY){ nodes{ ... on Repository{ name description pushedAt stargazerCount primaryLanguage{ name color } } } }
    pullRequests{ totalCount } issues{ totalCount }
    contributionsCollection{
      totalCommitContributions
      contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount contributionLevel weekday } } }
    }
  } }`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { ...UA, Authorization: `bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login } }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  const json = await res.json();
  if (json.errors || !json.data?.user) throw new Error(JSON.stringify(json.errors || json));
  return json.data.user;
}

/** Empty grid for the very first view, before the Action has run. No invented numbers. */
export function placeholderData(login, today = new Date()) {
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 52 * 7 - end.getUTCDay());
  const weeks = [];
  for (let w = 0; w < 53; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(start);
      dt.setUTCDate(start.getUTCDate() + w * 7 + d);
      if (dt > end) break;
      days.push({ date: dt.toISOString().slice(0, 10), count: 0, level: 0, weekday: d });
    }
    weeks.push({ days });
  }
  return { login, placeholder: true, updated: null, calendar: { weeks, total: null }, stats: null, langs: [], repos: [] };
}

/** Snapshot of the real profile (read from a screenshot of your profile on 16 Dec 2026).
 *  Shown until the first live sync replaces it. */
export function seedData(seed) {
  const weeks = seed.weeks.map((w) => ({ days: w.map((d) => ({ date: d.date, count: d.level > 0 ? 1 : 0, level: d.level, weekday: d.weekday })) }));
  const days = weeks.flatMap((w) => w.days);
  let longest = 0, run = 0;
  for (const d of days) { run = d.count > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  let current = 0, i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  for (; i >= 0 && days[i].count > 0; i--) current++;
  return {
    login: seed.login, seed: true, updated: seed.seededAt,
    calendar: { weeks, total: seed.total },
    stats: { contributions: seed.total, commits: null, prs: null, issues: null, repos: null, stars: null, followers: null, current: Number.isFinite(MANUAL.currentStreak) ? MANUAL.currentStreak : current, longest: Number.isFinite(MANUAL.longestStreak) ? Math.max(MANUAL.longestStreak, longest) : longest },
    langs: [], repos: seed.repos.map((r) => ({ ...r, pushed: null })), reposLabel: 'PINNED ON GITHUB',
  };
}

const fmt = (n) => (n == null ? '-' : n >= 10000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : n.toLocaleString('en-US'));
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/* ----------------------------------------------------------------- snake */
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hashStr = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** Smart + random: always heads for a nearby uneaten day (BFS, never through its own body),
 *  picking randomly among near candidates, so each refresh produces a different hunt. */
export function smartPath(weeks, seed, L0 = 6, MAX = 16, eggKey = null) {
  const key = (w, r) => w * 8 + r;
  const cells = new Map();
  weeks.forEach((wk, wi) => wk.days.forEach((d) => cells.set(key(wi, d.weekday), { w: wi, r: d.weekday, day: d })));
  const remaining = new Set([...cells.values()].filter((c) => c.day.level > 0).map((c) => key(c.w, c.r)));
  if (eggKey !== null && cells.has(eggKey)) remaining.add(eggKey); else eggKey = null;
  const rnd = mulberry32(seed);
  const nbrs0 = (p) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => cells.has(key(p.w + a, p.r + b)));
  // a lone cell at the very edge (today's square on a Sunday) is a dead end: a snake can never turn round in it, so it is left alone
  for (const k of [...remaining]) { const c = cells.get(k); if (k !== eggKey && nbrs0(c).length < 2) remaining.delete(k); }
  const nbrs = (p) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ w: p.w + a, r: p.r + b })).filter((q) => cells.has(key(q.w, q.r)));
  const path = [{ w: -1, r: Math.floor(rnd() * 7) }];
  const eatAt = new Map();
  const eatIdx = [];
  const eatenCount = () => eatIdx.length;
  const eat = (p) => { const k = key(p.w, p.r); if (k === eggKey && remaining.size > 1) return; if (remaining.delete(k)) { eatAt.set(k, path.length - 1); eatIdx.push(path.length - 1); } };
  for (let guard = 0; remaining.size && guard < 4000; guard++) {
    const head = path[path.length - 1];
    const L = Math.min(L0 + eatenCount(), MAX) + 2;
    // body cells and the move at which each is vacated by the tail (head is index 0)
    const freeAt = new Map();
    path.slice(-(L - 1)).reverse().forEach((p, i) => { if (i > 0) freeAt.set(key(p.w, p.r), L - i); });
    const body = new Set(freeAt.keys());
    const dist = new Map([[key(head.w, head.r), 0]]), prev = new Map(), queue = [head];
    for (let qi = 0; qi < queue.length; qi++) {
      const c = queue[qi];
      const dc = dist.get(key(c.w, c.r));
      for (const n of nbrs(c)) {
        const k = key(n.w, n.r);
        if (dist.has(k)) continue;
        if (k === eggKey && remaining.size > 1) continue; // never run over the egg before the end
        if (freeAt.has(k) && dc + 1 < freeAt.get(k)) continue;
        dist.set(k, dc + 1); prev.set(k, c); queue.push(n);
      }
    }
    const cands = [...remaining].filter((k) => dist.has(k) && (k !== eggKey || remaining.size === 1)).map((k) => [k, dist.get(k)]).sort((a, b) => a[1] - b[1]);
    if (!cands.length) {
      const free = nbrs(head).filter((n) => !body.has(key(n.w, n.r)) && !(key(n.w, n.r) === eggKey && remaining.size > 1));
      if (!free.length) break;
      path.push(free[Math.floor(rnd() * free.length)]); eat(path[path.length - 1]); continue;
    }
    const stepsTo = (target) => {
      const out = [];
      for (let c = cells.get(target); key(c.w, c.r) !== key(head.w, head.r); c = prev.get(key(c.w, c.r))) out.push({ w: c.w, r: c.r });
      return out.reverse();
    };
    // a hunt is only "safe" if the snake can still breathe afterwards (no self-trapping)
    const safe = (steps) => {
      const full = path.concat(steps);
      const tail = new Set(full.slice(-(L - 2), -1).map((p) => key(p.w, p.r)));
      const h = full[full.length - 1];
      const seen = new Set([key(h.w, h.r)]), q = [h];
      for (let qi = 0; qi < q.length && seen.size < Math.max(40, L * 3); qi++) for (const n of nbrs(q[qi])) { const k = key(n.w, n.r); if (!seen.has(k) && !tail.has(k)) { seen.add(k); q.push(n); } }
      return seen.size >= Math.max(40, L * 3);
    };
    const near = cands.filter((c) => c[1] <= cands[0][1] + 2);
    const first = near[Math.floor(rnd() * near.length)];
    const order = [first, ...cands.filter((c) => c !== first)].slice(0, 25);
    let chosen = null;
    for (const [k] of order) { const st = stepsTo(k); if (safe(st)) { chosen = st; break; } }
    if (!chosen) chosen = stepsTo(first[0]);
    chosen.forEach((p) => { path.push(p); eat(p); });
  }
  return { path, eatAt, key, eatIdx, L0, MAX, left: remaining.size, eggKey };
}

function zigzagPath(weeks) {
  const path = [];
  weeks.forEach((wk, wi) => {
    const rows = wk.days.map((d) => d.weekday);
    (wi % 2 === 0 ? rows : [...rows].reverse()).forEach((r) => path.push({ w: wi, r }));
  });
  const key = (w, r) => w * 8 + r;
  const eatAt = new Map();
  path.forEach((p, i) => eatAt.set(key(p.w, p.r), i));
  return { path, eatAt, key, eatIdx: [], L0: 8, MAX: 8 };
}

export function renderSnake(T, data) {
  const W = 1000, cell = 13, pitch = 17, x0 = 64, y0 = 122, H = y0 + 7 * pitch + 58;
  const weeks = data.calendar.weeks;

  // easter egg: July 28 is the last block the snake eats
  let eggK = null, eggPos = null;
  weeks.forEach((wk, wi) => wk.days.forEach((d) => { if (d.date.slice(5) === '07-28') { eggK = wi * 8 + d.weekday; eggPos = { x: x0 + wi * pitch, y: y0 + d.weekday * pitch }; } }));
  const dark = T.name === 'dark';
  const EGG1 = dark ? '#FF5C9A' : '#E0307A', EGG2 = dark ? '#FFD23F' : '#E8A100';
  const EGG_COLS = ['#FF3B3B', '#FF8A1F', '#FFD23F', '#3FD16B', '#2BC4E8', '#4C7DFF', '#B15CFF'];
  const hasFood = weeks.some((wk) => wk.days.some((d) => d.level > 0));
  const hunt = () => {
    let best = null;
    for (let t = 0; t < 10; t++) { const r = smartPath(weeks, hashStr((data.updated || 'seed') + ':' + data.calendar.total) + t * 7919, 6, 16, eggK); if (!best || r.left < best.left) best = r; if (!r.left) break; }
    return best;
  };
  const hunted = hasFood && !data.placeholder ? hunt() : null;
  const { path, eatAt, key, eatIdx, L0, MAX } = hunted || zigzagPath(weeks);
  const eggOn = !!(hunted && hunted.eggKey !== null && !hunted.left);
  const cx = (p) => x0 + p.w * pitch + cell / 2;
  const cy = (p) => y0 + p.r * pitch + cell / 2;
  const steps = path.length - 1;
  const total = steps * pitch;
  const sx = cx(path[0]), sy = cy(path[0]);
  const trail = 'M0 0' + path.slice(1).map((p) => ` L${(cx(p) - sx).toFixed(1)} ${(cy(p) - sy).toFixed(1)}`).join('');

  const STEP_S = 0.16; // seconds per cell: about the pace of the classic snake game
  const MOVE = 0.88; // fraction of the lap spent moving
  const DUR = Math.max(20, (steps * STEP_S) / MOVE); // seconds per lap
  const lagPerSeg = (1 / steps) * MOVE * DUR;

  // cells
  let cells = '';
  weeks.forEach((wk, wi) => wk.days.forEach((d) => {
    const x = x0 + wi * pitch, y = y0 + d.weekday * pitch;
    const isEgg = eggOn && wi * 8 + d.weekday === eggK;
    const fill = T.levels[d.level];
    const delay = (wi * 0.014).toFixed(2);
    let anim = '';
    const at = eatAt.get(key(wi, d.weekday));
    const eggT5 = isEgg && at !== undefined && eatIdx.length >= 6 ? Math.min(0.96, (eatIdx[eatIdx.length - 6] / steps) * MOVE) : null;
    if (eggT5 !== null && eggT5 > 0) {
      const a = Math.min(0.96, Math.max(0.01, (at / steps) * MOVE));
      const N = 28, kt = ['0'], vals = [fill];
      for (let q = 0; q < N; q++) { kt.push((eggT5 + ((a - eggT5) * q) / N).toFixed(4)); vals.push(EGG_COLS[q % EGG_COLS.length]); }
      kt.push(a.toFixed(4)); vals.push(T.levels[0]); kt.push('0.97'); vals.push(fill);
      anim = `<animate attributeName="fill" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="${kt.join(';')}" values="${vals.join(';')}"/>`;
    } else if (d.level > 0 && at !== undefined) {
      const a = Math.min(0.96, Math.max(0.002, (at / steps) * MOVE));
      anim = `<animate attributeName="fill" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="0;${a.toFixed(4)};0.97" values="${fill};${T.levels[0]};${fill}"/>`;
    }
    cells += `<rect class="cell" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.5" fill="${fill}" style="animation-delay:${delay}s">${anim}</rect>`;
  }));

  let egg = '';
  if (eggOn && eggPos && eatIdx.length >= 6) {
    const ea = eatAt.get(key(Math.round((eggPos.x - x0) / pitch), Math.round((eggPos.y - y0) / pitch)));
    const aT = Math.min(0.96, Math.max(0.01, (ea / steps) * MOVE)), n = eatIdx.length;
    const t5 = Math.min(aT - 0.001, (eatIdx[n - 6] / steps) * MOVE);
    const gx = eggPos.x + cell / 2, gy = eggPos.y + cell / 2;
    const show = `<animate attributeName="visibility" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="0;${t5.toFixed(4)};${aT.toFixed(4)};0.97" values="hidden;visible;hidden;hidden"/>`;
    const N = 28, kt = ['0'], vals = [EGG1];
    for (let q = 0; q < N; q++) { kt.push((t5 + ((aT - t5) * q) / N).toFixed(4)); vals.push(EGG_COLS[(q + 2) % EGG_COLS.length]); }
    kt.push(aT.toFixed(4)); vals.push(EGG1);
    egg = `<g><rect x="${eggPos.x - 3}" y="${eggPos.y - 3}" width="${cell + 6}" height="${cell + 6}" rx="6" fill="none" stroke="${EGG1}" stroke-width="1.6" visibility="hidden">${show}<animate attributeName="stroke" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="${kt.join(';')}" values="${vals.join(';')}"/><animate attributeName="opacity" values="1;.2;1" dur="1.2s" repeatCount="indefinite"/></rect></g>`;
  }

  // snake: starts short and grows by one block for every contribution it eats
  const SEG = Math.min(MAX, L0 + eatIdx.length);
  const at = (n) => (eatIdx[n - 1] / steps) * MOVE; // lap fraction when the n-th block is eaten
  let snake = '';
  const e0 = eatIdx.length ? Math.min(0.92, (eatIdx[eatIdx.length - 1] / steps) * MOVE) : null;
  const FRAG_S = 0.9, fd = FRAG_S / DUR;
  const tkOf = (k) => e0 + (k * lagPerSeg) / DUR; // each piece breaks the moment it reaches the end, head first
  // the piece simply vanishes when it breaks; its debris takes over
  const scatter = (k, op) => {
    if (e0 === null) return '';
    const tk = tkOf(k), kt = `0;${tk.toFixed(4)};${(tk + 0.0004).toFixed(4)};0.97;0.9701;1`;
    return `<animate attributeName="opacity" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" keyTimes="${kt}" values="${op};${op};0;0;${op};${op}"/>`;
  };
  for (let k = SEG - 1; k >= 0; k--) {
    const size = k === 0 ? 15 : Math.max(9, 13 - k * 0.3);
    const op = k === 0 ? 1 : Math.max(0.55, 0.95 - k * 0.03);
    const motion = `<animateMotion dur="${DUR.toFixed(2)}s" begin="${(k * lagPerSeg).toFixed(3)}s" repeatCount="indefinite" calcMode="linear" keyPoints="0;1;1" keyTimes="0;${MOVE};1"><mpath href="#trail" xlink:href="#trail"/></animateMotion>`;
    const grown = k >= L0 ? `<animate attributeName="visibility" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="0;${at(k - L0 + 1).toFixed(4)}" values="hidden;visible"/>` : '';
    const vis = k >= L0 ? ' visibility="hidden"' : '';
    if (k === 0) snake += `<rect x="${(sx - 11).toFixed(1)}" y="${(sy - 11).toFixed(1)}" width="22" height="22" rx="9" fill="${T.snake}" opacity=".45" filter="url(#hg)">${motion}${scatter(0, 0.45)}</rect>`;
    snake += `<rect x="${(sx - size / 2).toFixed(1)}" y="${(sy - size / 2).toFixed(1)}" width="${size}" height="${size}" rx="${k === 0 ? 5 : 4}" fill="${T.snake}" opacity="${op}"${vis}>${motion}${grown}${scatter(k, op)}</rect>`;
  }
  let burst = '';
  if (e0 !== null) {
    const f2 = (n) => n.toFixed(2), f4 = (n) => n.toFixed(4);
    let rnd = hashStr('debris' + steps) || 7;
    const R = () => { rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0; return rnd / 4294967296; };
    const last = path[path.length - 1];
    burst += `<circle cx="${cx(last).toFixed(1)}" cy="${cy(last).toFixed(1)}" r="4" fill="none" stroke="${T.snake}" stroke-width="2" opacity="0"><animate attributeName="r" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" keyTimes="0;${f4(e0)};${f4(e0 + 0.014)};1" values="4;4;30;30"/><animate attributeName="opacity" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" keyTimes="0;${f4(e0)};${f4(e0 + 0.0005)};${f4(e0 + 0.014)};1" values="0;0;.6;0;0"/></circle>`;
    for (let k = 0; k < SEG; k++) {
      const px = cx(last), py = cy(last), tk = tkOf(k);
      if (tk + fd > 0.965) continue;
      for (let q = 0; q < 4; q++) {
        const sz = 2.5 + R() * 3.5, vx = (R() - 0.5) * 120, vy = -20 - R() * 55, g = 150 + R() * 60;
        const pts = Array.from({ length: 9 }, (_, i) => { const t = (i / 8) * FRAG_S; return `${f2(vx * t)} ${f2(vy * t + 0.5 * g * t * t)}`; });
        const kt = ['0', f4(tk), ...pts.slice(1).map((_, i) => f4(tk + (fd * (i + 1)) / 8)), '0.97', '0.9701', '1'];
        const vals = ['0 0', '0 0', ...pts.slice(1), pts[8], '0 0', '0 0'];
        const ang = (R() < 0.5 ? -1 : 1) * (200 + R() * 300);
        const ox = px + (R() - 0.5) * 6, oy = py + (R() - 0.5) * 6;
        burst += `<rect x="${f2(ox - sz / 2)}" y="${f2(oy - sz / 2)}" width="${f2(sz)}" height="${f2(sz)}" rx="1" fill="${T.snake}" opacity="0">`
          + `<animateTransform attributeName="transform" type="translate" additive="sum" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" keyTimes="${kt.join(';')}" values="${vals.join(';')}"/>`
          + `<animateTransform attributeName="transform" type="rotate" additive="sum" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" keyTimes="0;${f4(tk)};${f4(tk + fd)};1" values="0 ${f2(ox)} ${f2(oy)};0 ${f2(ox)} ${f2(oy)};${f2(ang)} ${f2(ox)} ${f2(oy)};${f2(ang)} ${f2(ox)} ${f2(oy)}"/>`
          + `<animate attributeName="opacity" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" keyTimes="0;${f4(tk)};${f4(tk + 0.0004)};${f4(tk + fd * 0.55)};${f4(tk + fd)};0.97;1" values="0;0;${(0.75 + R() * 0.25).toFixed(2)};${(0.6).toFixed(2)};0;0;0"/></rect>`;
      }
    }
  }
  // scoreboard: odometers that tick up exactly when the head eats a block
  const odo = (xw, vals, times, color) => {
    const LH = 16;
    const strip = vals.map((v, i) => `<text class="mb" x="0" y="${i * LH + 12}" font-size="12" fill="${color}">${v}</text>`).join('');
    const kt = ['0', ...times.map((t) => t.toFixed(5))].join(';');
    const tr = vals.map((_, i) => `0 ${-i * LH}`).join(';');
    return `<g transform="translate(${xw} ${H - 33})" clip-path="url(#odoclip)"><g>${strip}<animateTransform attributeName="transform" type="translate" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="${kt}" values="${tr}"/></g></g>`;
  };
  const eaten = eatIdx.length;
  let counter = '';
  if (eaten) {
    const eVals = Array.from({ length: eaten + 1 }, (_, i) => i);
    const eTimes = eatIdx.map((_, i) => at(i + 1));
    const lVals = Array.from({ length: SEG - L0 + 1 }, (_, i) => L0 + i);
    const lTimes = Array.from({ length: SEG - L0 }, (_, i) => at(i + 1));
    counter = `<text class="m" x="${W - 330}" y="${H - 21}" font-size="10" letter-spacing="1.4" fill="${T.mute}">EATEN</text>${odo(W - 278, eVals, eTimes, T.snake)}<text class="m" x="${W - 240}" y="${H - 21}" font-size="10" fill="${T.mute}">/ ${eaten}</text>
<text class="m" x="${W - 168}" y="${H - 21}" font-size="10" letter-spacing="1.4" fill="${T.mute}">LENGTH</text>${odo(W - 110, lVals, lTimes, T.snake)}<text class="m" x="${W - 84}" y="${H - 21}" font-size="10" fill="${T.mute}">/ ${MAX}</text>`;
  }

  // month + weekday labels
  let labels = '';
  let lastMonth = -1, lastX = -99;
  weeks.forEach((wk, wi) => {
    const m = new Date(wk.days[0].date + 'T00:00:00Z').getUTCMonth();
    if (m !== lastMonth) {
      const x = x0 + wi * pitch;
      if (x - lastX > 40) { labels += `<text class="m" x="${x}" y="${y0 - 10}" font-size="10" letter-spacing="1" fill="${T.mute}">${MONTHS[m]}</text>`; lastX = x; }
      lastMonth = m;
    }
  });
  [['MON', 1], ['WED', 3], ['FRI', 5]].forEach(([n, r]) => { labels += `<text class="m" x="${x0 - 12}" y="${y0 + r * pitch + 10}" font-size="9" letter-spacing="1" text-anchor="end" fill="${T.mute}">${n}</text>`; });

  // legend
  let legend = `<text class="m" x="${W - 32 - 5 * 17 - 40}" y="48" font-size="10" letter-spacing="1" fill="${T.mute}" text-anchor="end">LESS</text>`;
  T.levels.forEach((c, i) => { legend += `<rect x="${W - 32 - 5 * 17 - 30 + i * 17}" y="38" width="${cell}" height="${cell}" rx="3.5" fill="${c}"/>`; });
  legend += `<text class="m" x="${W - 32}" y="48" font-size="10" letter-spacing="1" fill="${T.mute}" text-anchor="end">MORE</text>`;

  const headline = data.placeholder ? 'Syncing with GitHub...' : `${fmt(data.calendar.total)} contributions in the last year`;
  const hhmm = data.fetchedAt ? data.fetchedAt.slice(11, 19) + ' UTC' : '';
  const foot = data.placeholder
    ? 'Loading your live GitHub data...'
    : data.seed
      ? `Snapshot of ${data.updated}.`
      : `Last synced ${data.updated} ${hhmm} · updates automatically`;

  const c = card(T, W, H, { glow: 'tl' });
  const body = `${c.body}
<text class="m" x="32" y="48" font-size="11" letter-spacing="2.4" fill="${T.accent}">CONTRIBUTION GRAPH</text>
<text class="d" x="32" y="90" font-size="30" fill="${T.text}">${esc(headline)}</text>
${legend}
${labels}
<g>${cells}</g>${egg}
<g>${snake}<animate attributeName="opacity" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" keyTimes="0;0.965;0.972;0.999;1" values="1;1;0;0;1"/></g><g>${burst}</g>
<text class="m" x="32" y="${H - 22}" font-size="10.5" fill="${T.mute}">${esc(foot)}</text>${counter}`;
  return svgDoc({
    w: W, h: H, title: `${data.login} contribution graph with snake`,
    desc: 'GitHub contribution calendar. A snake travels across the grid and eats each day with contributions.',
    css: `.cell{animation:pop .5s ease-out both}@keyframes pop{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:none}}.cell{transform-box:fill-box;transform-origin:center}`,
    defs: `${c.defs}<clipPath id="odoclip"><rect x="-2" y="0" width="36" height="16"/></clipPath><path id="trail" d="${trail}"/><filter id="hg" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4"/></filter>`,
    body,
  });
}

/* ----------------------------------------------------------------- stats */
export function renderStats(T, data) {
  const W = 490, H = 276;
  const s = data.stats;
  const m = MANUAL, pick = (a, b) => (a ?? b ?? null);
  const days = (data.calendar?.weeks || []).flatMap((w) => w.days);
  const activeDays = days.filter((d) => d.level > 0).length;
  const activeWeeks = (data.calendar?.weeks || []).filter((w) => w.days.some((d) => d.level > 0)).length;
  const activeMonths = new Set(days.filter((d) => d.level > 0).map((d) => d.date.slice(0, 7))).size;
  const rp = data.repos || [];
  const calOk = !data.placeholder && days.length > 0;
  // live value, else your manual.json number, else an honest figure derived from what is on screen
  const or = (live, man, lbl, alt, altLbl, icon) => {
    const v = pick(live, man);
    return v != null ? [icon, lbl, v] : [icon, altLbl, calOk ? alt : null];
  };
  const items = [
    ['calendar-days', 'CONTRIBUTIONS', s?.contributions],
    or(s?.commits, m.commits, 'COMMITS', activeDays, 'ACTIVE DAYS', 'git-commit-horizontal'),
    or(s?.prs, m.prs, 'PULL REQUESTS', activeWeeks, 'ACTIVE WEEKS', 'git-pull-request'),
    or(s?.repos, m.repos, 'REPOSITORIES', rp.length || null, 'PINNED REPOS', 'book-marked'),
    or(s?.stars, m.stars, 'STARS EARNED', rp.length ? rp.reduce((a, r) => a + (r.stars || 0), 0) : null, 'PINNED STARS', 'star'),
    or(s?.followers, m.followers, 'FOLLOWERS', activeMonths, 'ACTIVE MONTHS', 'users'),
    ['flame', 'CURRENT STREAK', s?.current],
    ['trending-up', 'LONGEST STREAK', s?.longest],
    or(s?.issues, m.issues, 'ISSUES', new Set(rp.map((r) => r.lang?.name).filter(Boolean)).size || null, 'LANGUAGES', 'circle-dot'),
  ];
  const c = card(T, W, H, { glow: 'tr' });
  let cells = '';
  items.forEach(([icon, label, val], i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 32 + col * 150, y = 94 + row * 57;
    const hot = icon === 'flame';
    cells += `<g class="st" style="animation-delay:${(i * 0.06).toFixed(2)}s">${lucide(icon, x, y - 12, 14, hot ? T.accent : T.mute, 2)}<text class="m" x="${x + 21}" y="${y}" font-size="9.5" letter-spacing="1.2" fill="${T.mute}">${label}</text><text class="d" x="${x}" y="${y + 30}" font-size="28" fill="${T.text}">${esc(fmt(val))}${val != null && (icon === 'flame' || icon === 'trending-up') ? `<tspan class="m" font-size="12" fill="${T.mute}" dx="4">d</tspan>` : ''}</text></g>`;
  });
  const body = `${c.body}
<text class="m" x="32" y="42" font-size="11" letter-spacing="2.4" fill="${T.accent}">GITHUB STATS</text>
<text class="d" x="32" y="68" font-size="20" fill="${T.text}">@${esc(data.login)}</text>
<circle class="bl" cx="${W - 36}" cy="38" r="4" fill="${data.placeholder || data.seed ? T.mute : T.green}"/>
<text class="m" x="${W - 48}" y="42" font-size="10" letter-spacing="1.2" text-anchor="end" fill="${T.mute}">${data.placeholder ? 'SYNCING' : data.seed ? 'SNAPSHOT' : 'SYNCED ' + (data.fetchedAt || '').slice(5, 10).replace('-', '/') + ' ' + (data.fetchedAt || '').slice(11, 16) + ' UTC'}</text>
${data.live && data.warns?.length && s?.prs == null ? `<text class="m" x="32" y="${H - 14}" font-size="9" fill="${T.mute}">Add a PROFILE_TOKEN secret for full stats</text>` : ''}
${cells}`;
  return svgDoc({
    w: W, h: H, title: `${data.login} GitHub stats`,
    css: `.st{animation:rise 10s ease-out infinite both}@keyframes rise{0%{opacity:0;transform:translateY(8px)}7%,100%{opacity:1;transform:none}}.bl{animation:bl 1.1s steps(1) infinite}@keyframes bl{50%{opacity:0}}`,
    defs: c.defs, body,
  });
}

/* ------------------------------------------------------------- languages */
export function renderLangs(T, data) {
  const W = 490, H = 276;
  const c = card(T, W, H, { glow: 'tl' });
  let langs = data.langs || [], langsLabel = data.langsLabel;
  if (!langs.length && Array.isArray(MANUAL.langs) && MANUAL.langs.length) {
    langs = MANUAL.langs.map((l) => ({ name: l.name, pct: +l.pct, color: l.color || COLORS[l.name] || '#8b949e' }));
    langsLabel = langsLabel || 'My main languages';
  }
  if (!langs.length && data.repos?.length) {
    const cnt = new Map();
    data.repos.forEach((r) => { if (r.lang) { const c = cnt.get(r.lang.name) || { name: r.lang.name, color: r.lang.color || COLORS[r.lang.name] || '#8b949e', n: 0 }; c.n++; cnt.set(r.lang.name, c); } });
    const tot = [...cnt.values()].reduce((a, l) => a + l.n, 0);
    langs = [...cnt.values()].sort((a, b) => b.n - a.n).map((l) => ({ name: l.name, color: l.color, pct: (l.n / tot) * 100 }));
    langsLabel = langsLabel || 'Across my pinned repositories';
  }
  const barX = 32, barW = W - 64, barY = 90, barH = 14;
  let bar = '', legend = '';
  if (langs.length) {
    const sum = langs.reduce((a, l) => a + l.pct, 0);
    let x = barX;
    langs.forEach((l, i) => {
      const w = (l.pct / sum) * barW;
      bar += `<rect class="seg" x="${x.toFixed(1)}" y="${barY}" width="${Math.max(2, w - 2).toFixed(1)}" height="${barH}" rx="4" fill="${l.color}" style="animation-delay:${(i * 0.12).toFixed(2)}s"/>`;
      x += w;
      const col = i % 2, row = Math.floor(i / 2);
      const lx = 32 + col * 212, ly = 140 + row * 34;
      legend += `<g class="st" style="animation-delay:${(0.3 + i * 0.07).toFixed(2)}s"><circle cx="${lx + 5}" cy="${ly - 4}" r="5" fill="${l.color}"/><text class="mb" x="${lx + 18}" y="${ly}" font-size="12.5" fill="${T.text}">${esc(l.name)}</text><text class="m" x="${lx + 190}" y="${ly}" font-size="12" text-anchor="end" fill="${T.mute}">${l.pct.toFixed(1)}%</text></g>`;
    });
  } else {
    bar = `<rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="5" fill="${T.levels[0]}"/>`;
    legend = `<text class="m" x="32" y="150" font-size="12" fill="${T.mute}">Languages load on the next live sync.</text>`;
  }
  const body = `${c.body}
<text class="m" x="32" y="42" font-size="11" letter-spacing="2.4" fill="${T.accent}">TOP LANGUAGES</text>
<text class="d" x="32" y="68" font-size="20" fill="${T.text}">${esc(langsLabel || 'By bytes of code')}</text>
${bar}${legend}`;
  return svgDoc({
    w: W, h: H, title: `${data.login} top languages`,
    css: `.seg{transform-box:fill-box;transform-origin:left;animation:grow 10s cubic-bezier(.2,.8,.2,1) infinite both}@keyframes grow{0%{transform:scaleX(0)}9%,100%{transform:none}}.st{animation:rise 10s ease-out infinite both}@keyframes rise{0%{opacity:0;transform:translateY(8px)}7%,100%{opacity:1;transform:none}}`,
    defs: c.defs, body,
  });
}

/* ----------------------------------------------------------------- repos */
const ago = (iso, today) => {
  const d = Math.max(0, Math.round((new Date((today || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z') - new Date(iso)) / 864e5));
  return d < 1 ? 'today' : d < 31 ? `${d}d ago` : d < 365 ? `${Math.round(d / 30)}mo ago` : `${Math.round(d / 365)}y ago`;
};
export function renderRepos(T, data) {
  const W = 1000, cw = 468, ch = 96, gx = 28, gy = 14, top = 96;
  const rows = data.repos;
  const nRows = Math.max(1, Math.ceil(rows.length / 2));
  const H = top + nRows * (ch + gy) + 10;
  const c = card(T, W, H, { glow: 'tr' });
  let list = '';
  rows.forEach((r, i) => {
    const x = 32 + (i % 2) * (cw + gx), y = top + Math.floor(i / 2) * (ch + gy);
    const desc = r.desc ? (r.desc.length > 54 ? r.desc.slice(0, 53) + '...' : r.desc) : 'Public repository';
    const nl = r.name.length, nw = nl * 9, dly = (i * 0.35).toFixed(2);
    list += `<g transform="translate(${x} ${y})">
<rect width="${cw}" height="${ch}" rx="14" fill="${T.card}" opacity="${T.name === 'dark' ? 0.6 : 0.85}"/><rect x=".5" y=".5" width="${cw - 1}" height="${ch - 1}" rx="14" fill="none" stroke="${T.border}"/>
${lucide('book-marked', 20, 20, 16, T.mute, 2)}<text class="mb tn" x="44" y="33" font-size="15" fill="${T.accent}" style="animation-delay:${dly}s;animation-timing-function:steps(${nl})">${esc(r.name)}</text>
<rect class="cr" x="44" y="19" width="8" height="18" fill="${T.accent2}" style="--w:${nw}px;animation-delay:${dly}s;animation-timing-function:steps(${nl})"/>
<g class="dt" style="animation-delay:${dly}s">
<text class="m" x="20" y="58" font-size="12" fill="${T.text2}">${esc(desc)}</text>
${r.lang ? `<circle cx="25" cy="79" r="5" fill="${r.lang.color}"/><text class="m" x="38" y="83" font-size="11.5" fill="${T.text}">${esc(r.lang.name)}</text>` : ''}
${lucide('star', 150, 72, 13, T.accent2, 2)}<text class="m" x="168" y="83" font-size="11.5" fill="${T.text2}">${r.stars}</text>
${r.pushed ? `<text class="m" x="${cw - 20}" y="83" font-size="11" text-anchor="end" fill="${T.mute}">${esc(ago(r.pushed, data.updated))}</text>` : ''}</g></g>`;
  });
  if (!rows.length) list = `<text class="m" x="32" y="${top + 24}" font-size="12" fill="${T.mute}">Repositories appear after the first live sync.</text>`;
  const label = data.reposLabel || 'PINNED ON GITHUB';
  const body = `${c.body}
<text class="m" x="32" y="46" font-size="11" letter-spacing="2.4" fill="${T.accent}">${label}</text>
<text class="d" x="32" y="76" font-size="26" fill="${T.text}">${label.startsWith('PINNED') ? 'Pinned repositories' : 'Recently pushed repositories'}</text>
${list}`;
  return svgDoc({
    w: W, h: H, title: `${data.login} ${label.startsWith('PINNED') ? 'pinned' : 'recently pushed'} repositories`,
    css: `.tn{animation:ty 10s infinite both}@keyframes ty{0%{clip-path:inset(-4px 100% -4px 0)}12%,100%{clip-path:inset(-4px -2px -4px 0)}}.cr{animation:cm 10s infinite both}@keyframes cm{0%{transform:translateX(0);opacity:1}12%{transform:translateX(var(--w));opacity:1}12.5%,100%{transform:translateX(var(--w));opacity:0}}.dt{animation:dtf 10s ease-out infinite both}@keyframes dtf{0%,11%{opacity:0;transform:translateY(5px)}17%,100%{opacity:1;transform:none}}`,
    defs: c.defs, body,
  });
}


export const DYNAMIC = [
  ['gh-snake.svg', renderSnake],
  ['gh-stats.svg', renderStats],
  ['gh-langs.svg', renderLangs],
  ['gh-repos.svg', renderRepos],
];
export { THEMES };
