// The Harbormaster emblem: a lighthouse on a gradient medallion, its lantern lit warm, two beams reaching out
// across the disc and a swell of water at its foot. Drawn on a 64 grid so it holds up from 28px to 120px.
// The beams sit in a group with class "vx-beam", so the page can sweep them while Harbormaster speaks.
let n = 0;
export function hmMark(cls = '') {
  const id = `hm${++n}`;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 64 64');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', `hm-mark ${cls}`.trim());
  s.innerHTML = `
  <defs>
    <linearGradient id="${id}g" x1="8" y1="4" x2="58" y2="62" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#22c48c"/><stop offset=".55" stop-color="#0b7d5a"/><stop offset="1" stop-color="#053d2d"/>
    </linearGradient>
    <radialGradient id="${id}s" cx="32" cy="8" r="34" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff" stop-opacity=".26"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${id}bl" x1="32" y1="0" x2="4" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff4d6" stop-opacity=".9"/><stop offset="1" stop-color="#fff4d6" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="${id}br" x1="32" y1="0" x2="60" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff4d6" stop-opacity=".9"/><stop offset="1" stop-color="#fff4d6" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="${id}l" cx="32" cy="21.5" r="7" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffe7a3"/><stop offset=".45" stop-color="#ffc861" stop-opacity=".7"/><stop offset="1" stop-color="#ffc861" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="${id}c"><circle cx="32" cy="32" r="30"/></clipPath>
  </defs>
  <circle cx="32" cy="32" r="31" fill="url(#${id}g)"/>
  <g clip-path="url(#${id}c)">
    <circle cx="32" cy="32" r="31" fill="url(#${id}s)"/>
    <g class="vx-beam" opacity=".55">
      <path d="M32 20 L2 12.5 V29.5 L32 23 Z" fill="url(#${id}bl)"/>
      <path d="M32 20 L62 12.5 V29.5 L32 23 Z" fill="url(#${id}br)"/>
    </g>
    <circle cx="32" cy="21.5" r="7" fill="url(#${id}l)"/>
    <path d="M14 53.2 q3 -2.1 6 0 t6 0 t6 0 t6 0 t6 0 t6 0" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="1.7" stroke-linecap="round"/>
    <path d="M8 57.6 q3 -2.1 6 0 t6 0 t6 0 t6 0 t6 0 t6 0 t6 0 t6 0" fill="none" stroke="#fff" stroke-opacity=".32" stroke-width="1.5" stroke-linecap="round"/>
  </g>
  <path d="M26.6 48 L28.7 26.6 H35.3 L37.4 48 Z" fill="#fff"/>
  <path d="M32 26.6 H35.3 L37.4 48 H32 Z" fill="#022c22" fill-opacity=".12"/>
  <path d="M28.15 32 H35.85 L36.15 35 H27.85 Z M27.45 39.5 H36.55 L36.85 42.5 H27.15 Z" fill="#047857" fill-opacity=".92"/>
  <rect x="26.2" y="24.8" width="11.6" height="2" rx="1" fill="#fff"/>
  <rect x="29.1" y="19.2" width="5.8" height="5.4" rx="1.1" fill="#fff6dc"/>
  <path d="M30.9 19.2 V24.6 M33.1 19.2 V24.6" stroke="#047857" stroke-opacity=".4" stroke-width=".7"/>
  <path d="M28.3 19.3 Q32 14 35.7 19.3 Z" fill="#fff"/>
  <circle cx="32" cy="13.9" r="1" fill="#fff"/>
  <rect x="23.4" y="48" width="17.2" height="2.4" rx="1.2" fill="#fff"/>
  <circle cx="32" cy="32" r="30.4" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1.2"/>
  <circle cx="32" cy="32" r="26.6" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width=".8"/>`;
  return s;
}
