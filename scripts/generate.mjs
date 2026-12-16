// Refreshes the live cards (snake, stats, languages) from your real GitHub data.
// Runs in GitHub Actions (see .github/workflows/update-profile.yml). Node 20+, no dependencies.
//
//   GH_TOKEN=... PROFILE_LOGIN=Nikhil-Captainn node scripts/generate.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEMES, embedFonts, loadFonts } from './theme.mjs';
import { DYNAMIC, fetchData } from './dynamic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const login = process.env.PROFILE_LOGIN || 'Nikhil-Captainn';
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;

let data;
try {
  data = await fetchData(login, token);
} catch (e) {
  console.error('FAILED to load GitHub data:', e.message);
  process.exit(1);
}
const fonts = loadFonts();

for (const [themeName, T] of Object.entries(THEMES)) {
  const dir = path.join(root, 'assets', themeName);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, render] of DYNAMIC) {
    fs.writeFileSync(path.join(dir, file), embedFonts(render(T, data), fonts));
  }
}
console.log(`Refreshed cards for ${login}: ${data.stats?.contributions} contributions, ${data.stats?.repos ?? 'n/a'} repos, ${data.stats?.followers ?? 'n/a'} followers.`);
