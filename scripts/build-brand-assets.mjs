import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const directory = new URL('../public/brand/', import.meta.url)
await mkdir(directory, { recursive: true })
const save = (name, content) => writeFile(new URL(name, directory), content)
const night = { line: '#A3B5FF', code: '#75E9C7', face: '#131326', text: '#F4F0FF' }
const day = { line: '#6356B7', code: '#167A63', face: '#F5F3FF', text: '#252342' }
const mono = { line: '#252342', code: '#252342', face: '#FFFFFF', text: '#252342' }
const points = [[90, 14], [34, 43], [34, 108], [90, 137], [146, 108], [146, 43]]

function symbol({ line, code, face }, small = false) {
  return `<path class="outline" d="M90 14 34 43v65l56 29 56-29V43Z" fill="none" stroke="${line}" stroke-width="${small ? 8 : 5}" stroke-linejoin="round"/>
  ${small ? '' : `<path class="links" d="M90 14v123M34 43l112 65m0-65L34 108" stroke="${line}" stroke-width="2" opacity=".45" fill="none"/>`}
  <g class="nodes" fill="${line}">${points.map(([x,y]) => `<circle cx="${x}" cy="${y}" r="${small ? 9 : 7}"/>`).join('')}</g>
  <g class="module">
    <rect x="50" y="45" width="80" height="60" rx="15" fill="${face}" stroke="${code}" stroke-width="4"/>
    <path d="m74 60-14 15 14 15m32-30 14 15-14 15m-8-35-16 40" fill="none" stroke="${code}" stroke-width="${small ? 8 : 5}" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`
}

function lettering({ text, code }) {
  return `<g fill="none" stroke="${text}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 31V-9h12q12 0 12 10T16 10H4m12 0q15 0 15 10T17 31H4"/>
    <path d="m40 5 11 24m13-24L50 39q-3 7-10 6"/>
    <path d="M77-6v29q0 12 12 6M71 5h17"/>
    <path d="M100 17h23q0-13-11-13c-15 0-17 28 0 28q6 0 11-4"/>
    <path d="M139 31V-9h13q15 0 15 11t-15 11h-13m13 0 16 18"/>
    <path d="M181 6v25m11-26 10 26 11-26m28 0v26m0-19c-8-13-22-7-22 6s14 19 22 7m13-34v40"/>
  </g><circle cx="181" cy="-4" r="3" fill="${text}"/><circle cx="270" cy="29" r="4.6" fill="${code}"/>`
}

const svg = (box, body, label = 'ByteRival Neural Network logo') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" role="img" aria-label="${label}">\n${body.replace(/[ \t]+$/gm, '').trimEnd()}\n</svg>\n`

await Promise.all([
  save('byterival-symbol.svg', svg('20 0 140 150', symbol(night))),
  save('byterival-symbol-light.svg', svg('20 0 140 150', symbol(day))),
  save('byterival-logo-dark.svg', svg('0 0 455 150', `${symbol(night)}<g transform="translate(171 63)">${lettering(night)}</g>`)),
  save('byterival-logo-light.svg', svg('0 0 455 150', `${symbol(day)}<g transform="translate(171 63)">${lettering(day)}</g>`)),
  save('byterival-logo-stacked.svg', svg('0 0 300 240', `<g transform="translate(60 0)">${symbol(night)}</g><g transform="translate(15 183)">${lettering(night)}</g>`)),
  save('byterival-wordmark.svg', svg('-4 -16 278 66', lettering(day), 'ByteRival.')),
  save('byterival-monochrome.svg', svg('0 0 455 150', `${symbol(mono)}<g transform="translate(171 63)">${lettering(mono)}</g>`)),
  save('byterival-loading.svg', svg('20 0 140 150', `<style>
    @media (prefers-reduced-motion: no-preference) {
      .nodes {animation: arrive .24s ease-out both}
      .outline {stroke-dasharray:375;animation: draw .64s .08s ease-out both}
      .links {animation: arrive .36s .3s ease-out both}
      .module {animation: arrive .35s .32s ease-out both}
    }
    @keyframes arrive {from{opacity:0}}
    @keyframes draw {from{stroke-dashoffset:375}}
  </style>${symbol(night)}`)),
])

const tile = svg('0 0 180 180', `<rect width="180" height="180" rx="41" fill="${night.face}"/>
  <g transform="translate(17 28) scale(.81)">${symbol(night, true)}</g>`)
await save('byterival-favicon.svg', tile)
const image = (source) => sharp(Buffer.from(source))
const png32 = await image(tile).resize(32, 32).png().toBuffer()
const ico = Buffer.from([0,0,1,0,1,0,32,32,0,0,1,0,32,0,0,0,0,0,22,0,0,0])
ico.writeUInt32LE(png32.length, 14)
await save('byterival-favicon.ico', Buffer.concat([ico, png32]))
for (const size of [192, 512]) {
  await save(`byterival-icon-${size}.png`, await image(tile).resize(size,size).png().toBuffer())
}

const art = svg('0 0 1200 630', `<defs><linearGradient id="aurora" x2="1" y2="1"><stop stop-color="#75E9C7"/><stop offset=".6" stop-color="#A3B5FF"/><stop offset="1" stop-color="#FF91BF"/></linearGradient>
  <radialGradient id="sky"><stop stop-color="#2D2F4D"/><stop offset="1" stop-color="#131326"/></radialGradient></defs>
  <rect width="1200" height="630" fill="url(#sky)"/>
  <g fill="none" stroke="url(#aurora)">${Array.from({ length: 19 }, (_, i) =>
    `<path opacity="${0.10 + i/40}" d="M449 ${632-i*12}C710 ${690-i*5} 671 ${139+i*9} 924 ${120+i*9}S1151 ${399+i*7} 1260 ${49+i*29}"/>`).join('')}</g>
  <g transform="translate(70 75) scale(.56)">${symbol(night)}<g transform="translate(171 63)">${lettering(night)}</g></g>
  <g transform="translate(860 216) scale(1.35)">${symbol(night)}</g>
  <g fill="#F4F0FF" font-family="sans-serif" font-weight="700" font-size="68"><text x="80" y="300">Learn. Compete.</text><text x="80" y="384">Level Up.</text></g>
  <text x="83" y="456" fill="#B9BAD3" font-family="sans-serif" font-size="28">Intelligence Through Education</text>`, 'ByteRival — Learn. Compete. Level Up.')
await save('byterival-social-preview.png', await image(art).resize(1200,630).png().toBuffer())

// Original linework, generated at build-authoring time rather than animated per frame.
const ribbon = Array.from({ length: 24 }, (_, i) =>
  `<path opacity="${(.16 + i * .026).toFixed(2)}" d="M-45 ${411-i*7}C134 ${463-i*9} 173 ${73+i*4} 361 ${112+i*2}C536 ${150+i*8} 588 ${420-i*3} 827 ${104+i*6}"/>`).join('')
const grid = Array.from({ length: 11 }, (_, i) =>
  `<path d="M${i*80} 0v530M0 ${i*53}h800"/>`).join('')
const stars = [[81,120,2],[153,84,3],[258,317,4],[312,61,2],[489,74,4],[564,119,2],[700,105,3],[688,361,4],[735,282,2],[92,383,3],[553,405,3],[426,440,2]]
await save('aurora-field.svg', svg('0 0 800 530', `<defs>
  <linearGradient id="ribbon" x1="0" y1=".7" x2="1" y2=".1" gradientUnits="objectBoundingBox"><stop stop-color="#6356B7" stop-opacity=".08"/><stop offset=".26" stop-color="#A3B5FF"/><stop offset=".56" stop-color="#75E9C7"/><stop offset=".79" stop-color="#A3B5FF"/><stop offset="1" stop-color="#FF91BF" stop-opacity=".2"/></linearGradient>
  <radialGradient id="fade"><stop stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
  <mask id="mask"><rect width="800" height="530" fill="url(#fade)"/></mask>
  </defs><g stroke="#A3B5FF" stroke-opacity=".19" mask="url(#mask)">${grid}</g>
  <g fill="none" stroke="url(#ribbon)" stroke-width="1.55">${ribbon}</g>
  <g stroke="#A3B5FF" stroke-opacity=".38" fill="none">
    <ellipse cx="402" cy="249" rx="214" ry="136" transform="rotate(-22 402 249)" stroke-dasharray="2 9"/>
    <path d="M153 84l105 233L92 383m397-309 75 45 124 242 47-79M426 440l127-35 135-44"/>
  </g><g fill="#75E9C7">${stars.map(([x,y,r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>
  <path d="M714 159h16m-8-8v16M134 284h14m-7-7v14M538 56h12m-6-6v12" stroke="#FF91BF" stroke-width="1.8" stroke-linecap="round"/>
`, 'Abstract aurora ribbons and connected nodes'))
await save('neural-spark.svg', svg('0 0 120 108', `<defs><linearGradient id="mint" x2="1" y2="1"><stop stop-color="#A3B5FF"/><stop offset="1" stop-color="#75E9C7"/></linearGradient></defs>
  <path d="M60 12 25 36v37l35 23 35-23V36Z" fill="none" stroke="url(#mint)" stroke-width="2.5"/>
  <path d="m43 47-9 8 9 8m34-16 9 8-9 8M66 40 54 70M60 12v13m35 48-11-6M25 73l11-6" stroke="#A3B5FF" stroke-width="3" fill="none" stroke-linecap="round"/>
  <g fill="#75E9C7"><circle cx="60" cy="12" r="4"/><circle cx="25" cy="73" r="4"/><circle cx="95" cy="73" r="4"/></g>
  <path d="M108 11v17m-8-8h16M10 79v14m-7-7h14" stroke="#FF91BF" stroke-width="2" fill="none" stroke-linecap="round"/>
`, 'Connected learning spark'))

const courses = [
  ['code', '#A3B5FF', 'M313 97l-39 30 39 30m90-60 39 30-39 30m-23-82-39 103'],
  ['hack', '#75E9C7', 'M278 151h162m-148-50 31 27-31 27m64-52h69m-69 23h42'],
  ['design', '#FF91BF', 'M283 148c62-112 86 94 142-42m-113 61h83m-77-85h59'],
  ['app', '#A3B5FF', 'M294 87h140v78H294zm0 21h140m-92 20h44m-44 16h72'],
  ['graphic', '#F6CF92', 'M300 164l65-87 67 87zm-2-62h134m-67-25v87'],
  ['ai', '#75E9C7', 'M358 75l-62 36 18 49h87l18-49zm0 0v94m-62-58 105 49m18-49-105 49'],
]
for (const [name, accent, path] of courses) {
  const graphic = svg('0 0 640 246', `<defs><linearGradient id="ground"><stop stop-color="#131326"/><stop offset="1" stop-color="#2D2F4D"/></linearGradient></defs>
    <rect width="640" height="246" fill="url(#ground)"/>
    <g fill="none" stroke="${accent}" stroke-opacity=".42" transform="translate(-23 -71) scale(.88)">${ribbon}</g>
    <ellipse cx="361" cy="126" rx="129" ry="88" fill="#131326" fill-opacity=".80" stroke="${accent}" stroke-opacity=".35"/>
    <path d="${path}" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <g fill="${accent}"><circle cx="129" cy="66" r="3"/><circle cx="523" cy="58" r="4"/><circle cx="606" cy="163" r="2"/></g>
  `, 'ByteRival abstract course illustration')
  await writeFile(new URL(`../assets/courses/${name}.svg`, directory), graphic)
}
