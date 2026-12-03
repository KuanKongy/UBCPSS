// Renders the Discord bot-profile banner (ribo-banner.svg/.png, 1360×480 =
// 2× Discord's 680×240). Same visual language as ribo.svg: the mRNA strand
// crosses the banner and is synthesized into a little ubcpss.ca window.
// The bottom-left stays quiet: the avatar circle overlaps it in the profile.
//
// Run from anywhere: node ribo/assets/make-banner.mjs
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const W = 1360
const H = 480

// Strand: gentle sine around y=330, flattening toward the right
const yAt = (x) => 330 + 24 * Math.sin((x - 60) / 170) * (x < 900 ? 1 : Math.max(0, 1 - (x - 900) / 360))

const strand = []
for (let x = -20; x <= W + 20; x += 4) strand.push(`${x === -20 ? 'M' : 'L'}${x} ${yAt(x).toFixed(1)}`)

// Codon pins hanging off the strand, like the icon's
const PIN_COLORS = ['#7DD4CC', '#F0C060', '#6BB8D4', '#3E8E9A']
let pins = ''
let i = 0
for (let x = 50; x <= W - 30; x += 74) {
  if (x > 880 && x < 1010) continue // leave room where the bead chain lifts off
  const y = yAt(x)
  const tilt = (i % 3) - 1
  const bx = x + tilt * 4
  const by = y + 20
  pins += `<line x1="${x}" y1="${y.toFixed(1)}" x2="${bx}" y2="${by.toFixed(1)}" stroke="#1A3A5C" stroke-width="4.5" stroke-linecap="round"/>`
  pins += `<circle cx="${bx}" cy="${by.toFixed(1)}" r="6" fill="${PIN_COLORS[i % 4]}" stroke="#1A3A5C" stroke-width="3"/>`
  i++
}

// Protein beads arcing from the strand up into the window
const beads = [
  [952, 300, 8, '#2E5F82'],
  [974, 264, 9.5, '#3E8E9A'],
  [1002, 236, 11, '#5BB5B3'],
  [1030, 214, 12.5, '#7DD4CC'],
  [1058, 198, 13.5, '#7DD4CC'],
]
const beadPath = `M944 ${yAt(944).toFixed(1)} C958 292 976 252 1002 234 C1026 218 1040 206 1060 197`
let beadSvg = `<path d="${beadPath}" fill="none" stroke="#1A3A5C" stroke-width="5" stroke-linecap="round" opacity="0.9"/>`
for (const [cx, cy, r, fill] of beads) {
  beadSvg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#1A3A5C" stroke-width="4.5"/>`
  beadSvg += `<circle cx="${cx - r * 0.35}" cy="${cy - r * 0.35}" r="${(r * 0.28).toFixed(1)}" fill="#FFFFFF" opacity="0.6"/>`
}

const star = (cx, cy, r, fill, op) =>
  `<path d="M${cx} ${cy - r} Q${cx + r * 0.27} ${cy - r * 0.27} ${cx + r} ${cy} Q${cx + r * 0.27} ${cy + r * 0.27} ${cx} ${cy + r} Q${cx - r * 0.27} ${cy + r * 0.27} ${cx - r} ${cy} Q${cx - r * 0.27} ${cy - r * 0.27} ${cx} ${cy - r} Z" fill="${fill}" opacity="${op}"/>`

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    <radialGradient id="bg" cx="38%" cy="30%" r="85%">
      <stop offset="0" stop-color="#E6F3FA"/>
      <stop offset="0.55" stop-color="#D0E8F5"/>
      <stop offset="1" stop-color="#B8D4EC"/>
    </radialGradient>
    <linearGradient id="card" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="0.7" stop-color="#F1F8FC"/>
      <stop offset="1" stop-color="#DCEDF7"/>
    </linearGradient>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#bg)"/>

  <!-- soft blobs at the edges -->
  <path d="M-60 90 C0 -40 220 -60 360 -10 C450 24 400 120 300 150 C200 182 40 220 -60 200 Z" fill="#B8D4EC" opacity="0.5"/>
  <path d="M1420 330 C1380 250 1240 260 1200 340 C1165 410 1230 500 1340 500 L1420 500 Z" fill="#A4C4E0" opacity="0.45"/>
  <path d="M520 -40 C620 -70 760 -50 800 10 C830 56 740 90 640 80 C560 72 470 30 520 -40 Z" fill="#C4DCEF" opacity="0.55"/>

  <!-- dashed trajectory, like the icon's -->
  <path d="M-20 150 C300 70 760 60 1120 120 C1240 140 1320 170 1380 210" fill="none" stroke="#7AAFC8" stroke-width="2.5" stroke-dasharray="10 9" stroke-linecap="round" opacity="0.5"/>

  <!-- faint orbit -->
  <ellipse cx="420" cy="230" rx="250" ry="70" transform="rotate(-10 420 230)" fill="none" stroke="#4A7A9B" stroke-width="2.5" stroke-dasharray="3 9" stroke-linecap="round" opacity="0.4"/>
  <circle cx="250" cy="282" r="5" fill="#6BB8D4"/>
  <circle cx="640" cy="200" r="4" fill="#7DD4CC"/>

  <!-- the website window being synthesized -->
  <g>
    <rect x="1060" y="78" width="252" height="176" rx="20" fill="url(#card)" stroke="#1A3A5C" stroke-width="8"/>
    <line x1="1064" y1="126" x2="1308" y2="126" stroke="#1A3A5C" stroke-width="5"/>
    <circle cx="1092" cy="102" r="7" fill="#F0C060" stroke="#1A3A5C" stroke-width="3.5"/>
    <circle cx="1116" cy="102" r="7" fill="#7DD4CC" stroke="#1A3A5C" stroke-width="3.5"/>
    <circle cx="1140" cy="102" r="7" fill="#6BB8D4" stroke="#1A3A5C" stroke-width="3.5"/>
    <rect x="1084" y="146" width="84" height="64" rx="10" fill="#5BB5B3" stroke="#1A3A5C" stroke-width="4.5" opacity="0.9"/>
    <path d="M1090 200 L1114 172 L1130 190 L1144 162 L1166 200" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>
    <line x1="1186" y1="152" x2="1288" y2="152" stroke="#4A7A9B" stroke-width="7" stroke-linecap="round"/>
    <line x1="1186" y1="172" x2="1268" y2="172" stroke="#7AAFC8" stroke-width="7" stroke-linecap="round" opacity="0.8"/>
    <line x1="1186" y1="192" x2="1282" y2="192" stroke="#7AAFC8" stroke-width="7" stroke-linecap="round" opacity="0.6"/>
    <line x1="1084" y1="226" x2="1240" y2="226" stroke="#7AAFC8" stroke-width="7" stroke-linecap="round" opacity="0.45"/>
  </g>

  <!-- mRNA strand with codons -->
  ${pins}
  <path d="${strand.join(' ')}" fill="none" stroke="#1A3A5C" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>

  <!-- synthesis: beads rising into the window -->
  ${beadSvg}

  <!-- sparkles -->
  ${star(980, 96, 16, '#F0C060', 1)}
  ${star(760, 170, 10, '#7DD4CC', 0.9)}
  ${star(1330, 300, 11, '#6BB8D4', 0.9)}
  ${star(330, 120, 9, '#6BB8D4', 0.8)}
  ${star(80, 260, 8, '#F0C060', 0.8)}
  <circle cx="560" cy="110" r="3.5" fill="#F0C060" opacity="0.8"/>
  <circle cx="1240" cy="40" r="3.5" fill="#6BB8D4" opacity="0.8"/>
</svg>
`

const here = path.dirname(new URL(import.meta.url).pathname)
await writeFile(path.join(here, 'ribo-banner.svg'), svg)
const info = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(path.join(here, 'ribo-banner.png'))
console.log(`ribo-banner.png  ${info.width}×${info.height}  ${(info.size / 1024).toFixed(0)} KB`)
