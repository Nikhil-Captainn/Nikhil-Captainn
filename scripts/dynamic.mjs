// Live cards: contribution calendar + snake, stats, languages.
// Data comes from the GitHub GraphQL API. Nothing here is hard-coded or invented.
import { THEMES, esc, svgDoc, card, lucide } from './theme.mjs';

const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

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
  let scraped = null;
  try { scraped = await scrapeCalendar(login); } catch (e) { console.warn('calendar scrape failed:', e.message); }

  let u = null;
  if (token) {
    try { u = await graphql(login, token); } catch (e) { console.warn('GraphQL failed:', e.message); }
  } else console.warn('No GH_TOKEN: stats and languages will be empty.');
  if (!scraped && !u) throw new Error('Could not load any data for ' + login);

  let calendar = scraped;
  if (!calendar) {
    const weeks = u.contributionsCollection.contributionCalendar.weeks.map((w) => ({
      days: w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVELS[d.contributionLevel] ?? 0, weekday: d.weekday })),
    }));
    calendar = { weeks, total: u.contributionsCollection.contributionCalendar.totalContributions };
  }
  const days = calendar.weeks.flatMap((w) => w.days);
  let longest = 0, run = 0;
  for (const d of days) { run = d.count > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  let current = 0, i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--; // today is not over yet
  for (; i >= 0 && days[i].count > 0; i--) current++;

  const out = { login, updated: new Date().toISOString().slice(0, 10), calendar: { weeks: calendar.weeks, total: calendar.total }, stats: null, langs: [], repos: [] };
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
    const totalSize = [...langs.values()].reduce((a, b) => a + b.size, 0) || 1;
    out.langs = [...langs.values()].sort((a, b) => b.size - a.size).slice(0, 6).map((l) => ({ ...l, pct: (l.size / totalSize) * 100 }));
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
    out.stats = { contributions: calendar.total, commits: null, prs: null, issues: null, repos: null, stars: null, followers: null, current, longest };
  }
  return out;
}

async function graphql(login, token) {
  const query = `query($login:String!){ user(login:$login){
    followers{ totalCount }
    repositories(ownerAffiliations:OWNER, isFork:false, privacy:PUBLIC, first:100, orderBy:{field:PUSHED_AT, direction:DESC}){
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
    stats: { contributions: seed.total, commits: null, prs: null, issues: null, repos: null, stars: null, followers: null, current, longest },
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
function smartPath(weeks, seed, L = 10) {
  const key = (w, r) => w * 8 + r;
  const cells = new Map();
  weeks.forEach((wk, wi) => wk.days.forEach((d) => cells.set(key(wi, d.weekday), { w: wi, r: d.weekday, day: d })));
  const remaining = new Set([...cells.values()].filter((c) => c.day.level > 0).map((c) => key(c.w, c.r)));
  const rnd = mulberry32(seed);
  const nbrs = (p) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ w: p.w + a, r: p.r + b })).filter((q) => cells.has(key(q.w, q.r)));
  const path = [{ w: -1, r: Math.floor(rnd() * 7) }];
  const eatAt = new Map();
  const eat = (p) => { const k = key(p.w, p.r); if (remaining.delete(k)) eatAt.set(k, path.length - 1); };
  for (let guard = 0; remaining.size && guard < 4000; guard++) {
    const head = path[path.length - 1];
    const body = new Set(path.slice(-L, -1).map((p) => key(p.w, p.r)));
    const dist = new Map([[key(head.w, head.r), 0]]), prev = new Map(), queue = [head];
    for (let qi = 0; qi < queue.length; qi++) {
      const c = queue[qi];
      for (const n of nbrs(c)) {
        const k = key(n.w, n.r);
        if (dist.has(k) || body.has(k)) continue;
        dist.set(k, dist.get(key(c.w, c.r)) + 1); prev.set(k, c); queue.push(n);
      }
    }
    const cands = [...remaining].filter((k) => dist.has(k)).map((k) => [k, dist.get(k)]).sort((a, b) => a[1] - b[1]);
    if (!cands.length) {
      const free = nbrs(head).filter((n) => !body.has(key(n.w, n.r)));
      if (!free.length) break;
      path.push(free[Math.floor(rnd() * free.length)]); eat(path[path.length - 1]); continue;
    }
    const near = cands.filter((c) => c[1] <= cands[0][1] + 2);
    const target = near[Math.floor(rnd() * near.length)][0];
    const steps = [];
    for (let c = cells.get(target); key(c.w, c.r) !== key(head.w, head.r); c = prev.get(key(c.w, c.r))) steps.push({ w: c.w, r: c.r });
    steps.reverse().forEach((p) => { path.push(p); eat(p); });
  }
  return { path, eatAt, key };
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
  return { path, eatAt, key };
}

export function renderSnake(T, data) {
  const W = 1000, cell = 13, pitch = 17, x0 = 64, y0 = 122, H = y0 + 7 * pitch + 58;
  const weeks = data.calendar.weeks;

  const hasFood = weeks.some((wk) => wk.days.some((d) => d.level > 0));
  const { path, eatAt, key } = hasFood && !data.placeholder ? smartPath(weeks, hashStr(data.updated || 'seed')) : zigzagPath(weeks);
  const cx = (p) => x0 + p.w * pitch + cell / 2;
  const cy = (p) => y0 + p.r * pitch + cell / 2;
  const steps = path.length - 1;
  const total = steps * pitch;
  const sx = cx(path[0]), sy = cy(path[0]);
  const trail = 'M0 0' + path.slice(1).map((p) => ` L${(cx(p) - sx).toFixed(1)} ${(cy(p) - sy).toFixed(1)}`).join('');

  const DUR = Math.min(60, Math.max(16, steps * 0.04)); // seconds per lap
  const MOVE = 0.93; // fraction of the lap spent moving
  const lagPerSeg = (1 / steps) * MOVE * DUR;

  // cells
  let cells = '';
  weeks.forEach((wk, wi) => wk.days.forEach((d) => {
    const x = x0 + wi * pitch, y = y0 + d.weekday * pitch;
    const fill = T.levels[d.level];
    const delay = (wi * 0.014).toFixed(2);
    let anim = '';
    const at = eatAt.get(key(wi, d.weekday));
    if (d.level > 0 && at !== undefined) {
      const a = Math.min(0.96, Math.max(0.002, (at / steps) * MOVE));
      anim = `<animate attributeName="fill" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="0;${a.toFixed(4)};0.97" values="${fill};${T.levels[0]};${fill}"/>`;
    }
    cells += `<rect class="cell" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.5" fill="${fill}" style="animation-delay:${delay}s">${anim}</rect>`;
  }));

  // snake
  const SEG = 10;
  let snake = '';
  for (let k = SEG - 1; k >= 0; k--) {
    const size = k === 0 ? 15 : Math.max(8, 13 - k * 0.55);
    const op = k === 0 ? 1 : Math.max(0.3, 0.92 - k * 0.07);
    const motion = `<animateMotion dur="${DUR.toFixed(2)}s" begin="${(k * lagPerSeg).toFixed(3)}s" repeatCount="indefinite" calcMode="linear" keyPoints="0;1;1" keyTimes="0;${MOVE};1"><mpath href="#trail" xlink:href="#trail"/></animateMotion>`;
    if (k === 0) snake += `<rect x="${(sx - 11).toFixed(1)}" y="${(sy - 11).toFixed(1)}" width="22" height="22" rx="9" fill="${T.snake}" opacity=".45" filter="url(#hg)">${motion}</rect>`;
    snake += `<rect x="${(sx - size / 2).toFixed(1)}" y="${(sy - size / 2).toFixed(1)}" width="${size}" height="${size}" rx="${k === 0 ? 5 : 4}" fill="${T.snake}" opacity="${op}">${motion}</rect>`;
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
  const foot = data.placeholder
    ? 'First sync runs right after this repo is pushed (GitHub Actions).'
    : data.seed
      ? `Snapshot of ${data.updated}. Live sync through GitHub Actions replaces this automatically.`
      : `Synced ${data.updated} by GitHub Actions. The snake eats the days you shipped.`;

  const c = card(T, W, H, { glow: 'tl' });
  const body = `${c.body}
<text class="m" x="32" y="48" font-size="11" letter-spacing="2.4" fill="${T.accent}">CONTRIBUTION GRAPH</text>
<text class="d" x="32" y="90" font-size="30" fill="${T.text}">${esc(headline)}</text>
${legend}
${labels}
<g>${cells}</g>
<g>${snake}<animate attributeName="opacity" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" keyTimes="0;0.9;0.955;0.985;1" values="1;1;0;0;1"/></g>
<text class="m" x="32" y="${H - 22}" font-size="10.5" fill="${T.mute}">${esc(foot)}</text>`;
  return svgDoc({
    w: W, h: H, title: `${data.login} contribution graph with snake`,
    desc: 'GitHub contribution calendar. A snake travels across the grid and eats each day with contributions.',
    css: `.cell{animation:pop .5s ease-out both}@keyframes pop{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:none}}.cell{transform-box:fill-box;transform-origin:center}`,
    defs: `${c.defs}<path id="trail" d="${trail}"/><filter id="hg" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4"/></filter>`,
    body,
  });
}

/* ----------------------------------------------------------------- stats */
export function renderStats(T, data) {
  const W = 490, H = 276;
  const s = data.stats;
  const items = [
    ['calendar-days', 'CONTRIBUTIONS', s?.contributions],
    ['git-commit-horizontal', 'COMMITS', s?.commits],
    ['git-pull-request', 'PULL REQUESTS', s?.prs],
    ['book-marked', 'REPOSITORIES', s?.repos],
    ['star', 'STARS EARNED', s?.stars],
    ['users', 'FOLLOWERS', s?.followers],
    ['flame', 'CURRENT STREAK', s?.current],
    ['trending-up', 'LONGEST STREAK', s?.longest],
    ['circle-dot', 'ISSUES', s?.issues],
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
<circle cx="${W - 36}" cy="38" r="4" fill="${data.placeholder || data.seed ? T.mute : T.green}"/>
<text class="m" x="${W - 48}" y="42" font-size="10" letter-spacing="1.2" text-anchor="end" fill="${T.mute}">${data.placeholder ? 'SYNCING' : data.seed ? 'SNAPSHOT' : 'LIVE'}</text>
${cells}`;
  return svgDoc({
    w: W, h: H, title: `${data.login} GitHub stats`,
    css: `.st{animation:rise .6s ease-out both}@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}`,
    defs: c.defs, body,
  });
}

/* ------------------------------------------------------------- languages */
export function renderLangs(T, data) {
  const W = 490, H = 276;
  const c = card(T, W, H, { glow: 'tl' });
  const langs = data.langs;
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
    legend = `<text class="m" x="32" y="150" font-size="12" fill="${T.mute}">Languages appear after the first live sync.</text>`;
  }
  const body = `${c.body}
<text class="m" x="32" y="42" font-size="11" letter-spacing="2.4" fill="${T.accent}">TOP LANGUAGES</text>
<text class="d" x="32" y="68" font-size="20" fill="${T.text}">By bytes of code</text>
${bar}${legend}`;
  return svgDoc({
    w: W, h: H, title: `${data.login} top languages`,
    css: `.seg{transform-box:fill-box;transform-origin:left;animation:grow .9s cubic-bezier(.2,.8,.2,1) both}@keyframes grow{from{transform:scaleX(0)}to{transform:none}}.st{animation:rise .6s ease-out both}@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}`,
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
    list += `<g class="st" style="animation-delay:${(i * 0.08).toFixed(2)}s" transform="translate(${x} ${y})">
<rect width="${cw}" height="${ch}" rx="14" fill="${T.card}" opacity="${T.name === 'dark' ? 0.6 : 0.85}"/><rect x=".5" y=".5" width="${cw - 1}" height="${ch - 1}" rx="14" fill="none" stroke="${T.border}"/>
${lucide('book-marked', 20, 20, 16, T.mute, 2)}<text class="mb" x="44" y="33" font-size="15" fill="${T.accent}">${esc(r.name)}</text>
<text class="m" x="20" y="58" font-size="12" fill="${T.text2}">${esc(desc)}</text>
${r.lang ? `<circle cx="25" cy="79" r="5" fill="${r.lang.color}"/><text class="m" x="38" y="83" font-size="11.5" fill="${T.text}">${esc(r.lang.name)}</text>` : ''}
${lucide('star', 150, 72, 13, T.accent2, 2)}<text class="m" x="168" y="83" font-size="11.5" fill="${T.text2}">${r.stars}</text>
${r.pushed ? `<text class="m" x="${cw - 20}" y="83" font-size="11" text-anchor="end" fill="${T.mute}">${esc(ago(r.pushed, data.updated))}</text>` : ''}</g>`;
  });
  if (!rows.length) list = `<text class="m" x="32" y="${top + 24}" font-size="12" fill="${T.mute}">Repositories appear after the first live sync.</text>`;
  const label = data.reposLabel || 'PINNED ON GITHUB';
  const body = `${c.body}
<text class="m" x="32" y="46" font-size="11" letter-spacing="2.4" fill="${T.accent}">${label}</text>
<text class="d" x="32" y="76" font-size="26" fill="${T.text}">${label.startsWith('PINNED') ? 'Pinned repositories' : 'Recently pushed repositories'}</text>
${list}`;
  return svgDoc({
    w: W, h: H, title: `${data.login} ${label.startsWith('PINNED') ? 'pinned' : 'recently pushed'} repositories`,
    css: `.st{animation:rise .6s ease-out both}@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1}}`,
    defs: c.defs, body,
  });
}


/* ---------------------------------------------------------------- streak */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (iso) => { const [, m, d] = iso.split('-'); return `${MON[+m - 1]} ${+d}`; };
function streakInfo(days) {
  let best = { n: 0, a: null, b: null }, run = { n: 0, a: null };
  days.forEach((d, i) => {
    if (d.count > 0) { if (!run.n) run.a = d.date; run.n++; if (run.n > best.n) best = { n: run.n, a: run.a, b: d.date }; } else run = { n: 0, a: null };
  });
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  let cur = { n: 0, a: null, b: null };
  for (; i >= 0 && days[i].count > 0; i--) { if (!cur.n) cur.b = days[i].date; cur.n++; cur.a = days[i].date; }
  return { cur, best, first: days[0]?.date, last: days[days.length - 1]?.date };
}
export function renderStreak(T, data) {
  const W = 1000, H = 220;
  const days = data.calendar.weeks.flatMap((w) => w.days);
  const { cur, best, first, last } = streakInfo(days);
  const total = data.stats?.contributions ?? data.calendar.total;
  const c = card(T, W, H, { r: 20, glow: 'tl' });
  const R = 58, C = 2 * Math.PI * R;
  const frac = Math.min(1, cur.n / Math.max(best.n, 1));
  const state = data.placeholder ? 'SYNCING' : data.seed ? 'SNAPSHOT' : 'LIVE';
  const col = (cx, big, label, range, hot) => `<g>
<text class="d" x="${cx}" y="112" font-size="54" text-anchor="middle" fill="${hot ? T.accent : T.text}">${esc(fmt(big))}</text>
<text class="m" x="${cx}" y="142" font-size="11" letter-spacing="2.4" text-anchor="middle" fill="${T.text2}">${label}</text>
<text class="m" x="${cx}" y="164" font-size="11" text-anchor="middle" fill="${T.mute}">${esc(range)}</text></g>`;
  const ring = `<g transform="translate(500 108)">
<circle r="${R}" fill="none" stroke="${T.grid}" stroke-width="9"/>
<circle class="arc" r="${R}" fill="none" stroke="url(#sk)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - Math.max(frac, 0.04))).toFixed(1)}" transform="rotate(-90)"/>
<g class="fl" transform="translate(-16 -92)">${lucide('flame', 0, 0, 32, T.accent, 2)}</g>
<text class="d" y="14" font-size="50" text-anchor="middle" fill="${T.text}">${esc(fmt(cur.n))}</text>
<text class="m" y="36" font-size="10" letter-spacing="2" text-anchor="middle" fill="${T.mute}">DAYS</text></g>`;
  return svgDoc({
    w: W, h: H, title: `${data.login} contribution streak: ${cur.n} days current, ${best.n} days longest, ${total} contributions`,
    css: `.arc{stroke-dashoffset:${C.toFixed(1)};animation:arc 1.8s .2s cubic-bezier(.3,.7,.2,1) forwards}@keyframes arc{to{stroke-dashoffset:${(C * (1 - Math.max(frac, 0.04))).toFixed(1)}}}
.fl{animation:flick 1.6s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}@keyframes flick{0%,100%{transform:translate(-16px,-92px) scale(1)}50%{transform:translate(-16px,-94px) scale(1.12,1.18)}}`,
    defs: `${c.defs}<linearGradient id="sk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${T.accent}"/><stop offset="1" stop-color="${T.accent2}"/></linearGradient>`,
    body: `${c.body}
<text class="m" x="32" y="42" font-size="11" letter-spacing="2.4" fill="${T.accent}">CONTRIBUTION STREAK</text>
<circle cx="${W - 36}" cy="38" r="4" fill="${data.placeholder || data.seed ? T.mute : T.green}"/><text class="m" x="${W - 48}" y="42" font-size="10" letter-spacing="1.2" text-anchor="end" fill="${T.mute}">${state}</text>
${col(170, total, 'TOTAL CONTRIBUTIONS', first ? `${fmtDate(first)}, ${first.slice(0, 4)} – Present` : '', false)}
${ring}
${col(830, best.n, 'LONGEST STREAK', best.n ? `${fmtDate(best.a)} – ${fmtDate(best.b)}` : 'none yet', false)}
<line x1="330" y1="70" x2="330" y2="170" stroke="${T.border}" stroke-dasharray="2 6"/><line x1="670" y1="70" x2="670" y2="170" stroke="${T.border}" stroke-dasharray="2 6"/>
<text class="m" x="500" y="200" font-size="11" letter-spacing="2.2" text-anchor="middle" fill="${T.mute}">${cur.n ? `CURRENT · ${esc(fmtDate(cur.a))} – ${esc(fmtDate(cur.b))}` : 'CURRENT STREAK · START TODAY'}</text>`,
  });
}

export const DYNAMIC = [
  ['gh-snake.svg', renderSnake],
  ['gh-streak.svg', renderStreak],
  ['gh-stats.svg', renderStats],
  ['gh-langs.svg', renderLangs],
  ['gh-repos.svg', renderRepos],
];
export { THEMES };
