// Live cards: contribution calendar + snake, stats, languages.
// Data comes from the GitHub GraphQL API. Nothing here is hard-coded or invented.
import { THEMES, esc, svgDoc, card, lucide } from './theme.mjs';

const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

/* ------------------------------------------------------------------ data */
export async function fetchData(login, token) {
  if (!token) throw new Error('GH_TOKEN is not set');
  const query = `query($login:String!){ user(login:$login){
    name login createdAt
    followers{ totalCount } following{ totalCount }
    repositories(ownerAffiliations:OWNER, isFork:false, privacy:PUBLIC, first:100, orderBy:{field:PUSHED_AT, direction:DESC}){
      totalCount
      nodes{ stargazerCount languages(first:8, orderBy:{field:SIZE, direction:DESC}){ edges{ size node{ name color } } } }
    }
    pullRequests{ totalCount } issues{ totalCount }
    contributionsCollection{
      totalCommitContributions totalPullRequestContributions totalIssueContributions
      contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount contributionLevel weekday } } }
    }
  } }`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-readme' },
    body: JSON.stringify({ query, variables: { login } }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  const json = await res.json();
  if (json.errors || !json.data?.user) throw new Error('GitHub API error: ' + JSON.stringify(json.errors || json));
  const u = json.data.user;

  const weeks = u.contributionsCollection.contributionCalendar.weeks.map((w) => ({
    days: w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVELS[d.contributionLevel] ?? 0, weekday: d.weekday })),
  }));
  const days = weeks.flatMap((w) => w.days);

  // streaks
  let longest = 0, run = 0;
  for (const d of days) { run = d.count > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  let current = 0;
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--; // today is not over yet
  for (; i >= 0 && days[i].count > 0; i--) current++;

  // languages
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
  const topLangs = [...langs.values()].sort((a, b) => b.size - a.size).slice(0, 6).map((l) => ({ ...l, pct: (l.size / totalSize) * 100 }));

  const cc = u.contributionsCollection;
  return {
    login: u.login,
    updated: new Date().toISOString().slice(0, 10),
    calendar: { weeks, total: cc.contributionCalendar.totalContributions },
    stats: {
      contributions: cc.contributionCalendar.totalContributions,
      commits: cc.totalCommitContributions,
      prs: u.pullRequests.totalCount,
      issues: u.issues.totalCount,
      repos: u.repositories.totalCount,
      stars,
      followers: u.followers.totalCount,
      current,
      longest,
    },
    langs: topLangs,
  };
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
  return { login, placeholder: true, updated: null, calendar: { weeks, total: null }, stats: null, langs: [] };
}

const fmt = (n) => (n == null ? '-' : n >= 10000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : n.toLocaleString('en-US'));
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/* ----------------------------------------------------------------- snake */
export function renderSnake(T, data) {
  const W = 1000, cell = 13, pitch = 17, x0 = 64, y0 = 122, H = y0 + 7 * pitch + 58;
  const weeks = data.calendar.weeks;

  // Travel order: down one column, up the next.
  const path = [];
  weeks.forEach((wk, wi) => {
    const rows = wk.days.map((d) => d.weekday);
    const ordered = wi % 2 === 0 ? rows : [...rows].reverse();
    ordered.forEach((r) => path.push({ w: wi, r, day: wk.days.find((d) => d.weekday === r) }));
  });
  const cx = (p) => x0 + p.w * pitch + cell / 2;
  const cy = (p) => y0 + p.r * pitch + cell / 2;

  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(cx(path[i]) - cx(path[i - 1]), cy(path[i]) - cy(path[i - 1])));
  const total = cum[cum.length - 1];
  const sx = cx(path[0]), sy = cy(path[0]);
  const trail = 'M0 0' + path.slice(1).map((p) => ` L${(cx(p) - sx).toFixed(1)} ${(cy(p) - sy).toFixed(1)}`).join('');

  const DUR = Math.max(16, path.length * 0.055); // seconds per lap
  const MOVE = 0.93; // fraction of the lap spent moving
  const lagPerSeg = (pitch / total) * MOVE * DUR;

  // cells
  let cells = '';
  for (const p of path) {
    const d = p.day;
    const x = x0 + p.w * pitch, y = y0 + p.r * pitch;
    const fill = T.levels[d.level];
    const delay = (p.w * 0.014).toFixed(2);
    let anim = '';
    if (d.level > 0) {
      const a = Math.min(0.96, Math.max(0.002, (cum[path.indexOf(p)] / total) * MOVE));
      anim = `<animate attributeName="fill" dur="${DUR.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="0;${a.toFixed(4)};0.97" values="${fill};${T.levels[0]};${fill}"/>`;
    }
    cells += `<rect class="cell" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.5" fill="${fill}" style="animation-delay:${delay}s">${anim}</rect>`;
  }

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
    : `Synced ${data.updated} by GitHub Actions. The snake eats the days you shipped.`;

  const c = card(T, W, H, { glow: 'tl' });
  const body = `${c.body}
<text class="m" x="32" y="48" font-size="11" letter-spacing="2.4" fill="${T.accent}">CONTRIBUTION GRAPH</text>
<text class="d" x="32" y="90" font-size="30" fill="${T.text}">${esc(headline)}</text>
${legend}
${labels}
<g>${cells}</g>
<g>${snake}</g>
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
<circle cx="${W - 36}" cy="38" r="4" fill="${data.placeholder ? T.mute : T.green}"/>
<text class="m" x="${W - 48}" y="42" font-size="10" letter-spacing="1.2" text-anchor="end" fill="${T.mute}">${data.placeholder ? 'SYNCING' : 'LIVE'}</text>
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
    legend = `<text class="m" x="32" y="150" font-size="12" fill="${T.mute}">Languages appear after the first sync.</text>`;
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

export const DYNAMIC = [
  ['gh-snake.svg', renderSnake],
  ['gh-stats.svg', renderStats],
  ['gh-langs.svg', renderLangs],
];
export { THEMES };
