// Shared design system for every card in this profile.
// One palette per theme, one set of fonts, one card chrome.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const THEMES = {
  light: {
    name: 'light',
    card: '#FFFFFF',
    card2: '#F6F2E9',
    border: '#E3DCCD',
    text: '#14161B',
    text2: '#4B515C',
    mute: '#8A8F9A',
    accent: '#E8481F',
    accent2: '#F0951A',
    cool: '#0E9F8B',
    grid: '#E9E2D4',
    green: '#1F9D55',
    glow: 'rgba(232,72,31,0.10)',
    glow2: 'rgba(14,159,139,0.10)',
    levels: ['#EBE6DA', '#FAD0BC', '#F4A07F', '#E96A38', '#C93B12'],
    snake: '#0E9F8B',
  },
  dark: {
    name: 'dark',
    card: '#10131A',
    card2: '#171B25',
    border: '#252C39',
    text: '#ECEFF4',
    text2: '#A9B1BF',
    mute: '#6B7485',
    accent: '#FF6A3D',
    accent2: '#FFB547',
    cool: '#35D0BA',
    grid: '#1B212D',
    green: '#3FB950',
    glow: 'rgba(255,106,61,0.17)',
    glow2: 'rgba(53,208,186,0.12)',
    levels: ['#1B212C', '#5A2A1F', '#9A4023', '#E05A2B', '#FF8A4C'],
    snake: '#35D0BA',
  },
};

export const MONO = "'NRMono','JetBrains Mono',ui-monospace,'SF Mono',Menlo,Consolas,'DejaVu Sans Mono',monospace";
export const DISP = "'NRDisplay','Bricolage Grotesque','Avenir Next','Segoe UI',system-ui,-apple-system,sans-serif";
export const FONT_TOKEN = '/*@@FONTS@@*/';

/* ----------------------------------------------------------------- icons */
let _icons = null;
export function iconData() {
  if (!_icons) _icons = JSON.parse(fs.readFileSync(path.join(here, 'icons.json'), 'utf8'));
  return _icons;
}
export function lucide(name, x, y, size, color, sw = 2) {
  const inner = iconData()[name];
  if (!inner) throw new Error('missing lucide icon: ' + name);
  return `<g transform="translate(${x} ${y}) scale(${(size / 24).toFixed(4)})" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
}

/* ----------------------------------------------------------------- fonts */
export function loadFonts() {
  return JSON.parse(fs.readFileSync(path.join(here, 'fonts.json'), 'utf8'));
}
export function fontFaceCss(f) {
  const face = (family, weight, b64) =>
    b64 ? `@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;src:url(data:font/woff2;base64,${b64}) format('woff2')}` : '';
  return face('NRMono', 400, f.mono400) + face('NRMono', 700, f.mono700) + face('NRDisplay', 800, f.disp800) + face('NRDisplay', 400, f.disp400);
}
export function embedFonts(svg, fonts) {
  return svg.replace(FONT_TOKEN, fontFaceCss(fonts));
}

/* ------------------------------------------------------------------ base */
export const BASE_CSS = `
.m{font-family:${MONO};font-weight:400}
.mb{font-family:${MONO};font-weight:700}
.d{font-family:${DISP};font-weight:800;letter-spacing:-0.02em}
.p{font-family:${DISP};font-weight:400}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}
`;

export function svgDoc({ w, h, title, desc = '', css = '', defs = '', body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>${desc ? `<desc>${esc(desc)}</desc>` : ''}
<defs>${defs}</defs>
<style>${FONT_TOKEN}${BASE_CSS}${css}</style>
${body}
</svg>
`;
}

/** Card chrome: gradient surface, faint dot grid, corner glow, hairline border. */
export function card(T, w, h, { r = 18, glow = 'tl', dots = true } = {}) {
  const gx = glow === 'tl' ? 0 : glow === 'tr' ? w : glow === 'br' ? w : 0;
  const gy = glow === 'bl' || glow === 'br' ? h : 0;
  const defs = `
<linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${T.card}"/><stop offset="1" stop-color="${T.card2}"/></linearGradient>
<pattern id="dg" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="${T.grid}"/></pattern>
<radialGradient id="gl" gradientUnits="userSpaceOnUse" cx="${gx}" cy="${gy}" r="${Math.round(w * 0.55)}"><stop offset="0" stop-color="${T.glow}"/><stop offset="1" stop-color="${T.glow}" stop-opacity="0"/></radialGradient>`;
  const body = `<rect width="${w}" height="${h}" rx="${r}" fill="url(#cg)"/>${dots ? `<rect width="${w}" height="${h}" rx="${r}" fill="url(#dg)" opacity=".7"/>` : ''}<rect width="${w}" height="${h}" rx="${r}" fill="url(#gl)"/><rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="${r}" fill="none" stroke="${T.border}"/>`;
  return { defs, body };
}

export const mono = (len, fs) => len * fs * 0.6; // exact advance of JetBrains Mono
