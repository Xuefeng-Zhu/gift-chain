import { readFile } from 'node:fs/promises'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { polar, scallopedEdge } from '../../src/papercut.ts'
import { escapeMarkup, publicArtworkText } from '../../src/social.ts'
import { DEFAULT_TIME_ZONE } from './chain.ts'
import type { Chain } from './chain.ts'

export type ImageVariant = 'keepsake.png' | 'og.png'
const red = '#c8202f'
const paper = '#f6f3ec'
const ink = '#25211f'
const fontFile = new URL('./assets/jost.ttf', import.meta.url)
let assets: Promise<Buffer> | undefined

const compact = (value: string) => publicArtworkText(value).replace(/\s+/g, ' ').trim()
function snippet(value: string, max: number) {
  const letters = [...compact(value)]
  return letters.length > max ? letters.slice(0, max - 1).join('') + '…' : letters.join('')
}

function text(value: string, x: number, y: number, size: number, color = ink, anchor = 'middle') {
  return `<text x="${x}" y="${y}" fill="${color}" text-anchor="${anchor}" font-size="${size}">${escapeMarkup(publicArtworkText(value))}</text>`
}

function title(value: string, x: number, y: number, size: number, width: number) {
  const letters = [...compact(value).toLowerCase()]
  const line = (input: string[], baseline: number, target: number) =>
    text(input.join('').trim(), x, baseline, Math.min(target, width / (input.length * .78)), red)
  if (letters.length <= 30) return line(letters, y, size)
  const midpoint = Math.ceil(letters.length / 2)
  const firstSpace = letters.lastIndexOf(' ', midpoint)
  const split = firstSpace >= midpoint - 8 ? firstSpace : midpoint
  return line(letters.slice(0, split), y - size * .47, size * .82) +
    line(letters.slice(split), y + size * .47, size * .82)
}

const snow = '<path d="M0 0v-35m-8 8 8 8 8-8" fill="none" stroke-linecap="round" stroke-width="3"/>'
const motifs = [
  `<g stroke="${paper}">${Array.from({ length: 6 }, (_, i) => `<g transform="rotate(${i * 60})">${snow}</g>`).join('')}</g>`,
  `<path d="M0 32C-62-7-26-48 0-20 26-48 62-7 0 32Z" fill="none" stroke="${paper}" stroke-width="4"/>`,
  `<path d="M0-34 9-11 33-9 15 7 21 32 0 19-21 32-15 7-33-9-9-11Z" fill="none" stroke="${paper}" stroke-width="4"/>`,
  `<path d="M0-33 17-11H10L25 6H16L30 23H5V32H-5V23H-30L-16 6H-25L-10-11H-17Z" fill="${paper}"/>`,
]

function seal(x: number, y: number, scale: number, index: number, numbered: boolean) {
  return `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale})">
    <path d="${scallopedEdge}" fill="${red}"/><circle r="43" fill="none" stroke="${paper}" stroke-width="1.5"/>
    ${numbered ? text(String(index + 1), 0, 15, 45, paper) : motifs[index % motifs.length]}</g>`
}

function wreath(chain: Chain | undefined, x: number, y: number, r: number) {
  const people = chain?.links ?? []
  const count = people.length || 8
  const scale = Math.min(r / 210, Math.PI * r / (56 * count))
  const nodes = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + i * 2 * Math.PI / count
    const point = polar(angle, r)
    const numbered = people.length > 10
    const medallion = seal(point.x, point.y, scale, i, numbered)
    if (!people[i]) return medallion
    const name = snippet(people[i].name, numbered ? 11 : 19)
    if (!numbered) return medallion + text(name, point.x, point.y + 49 * scale + 23, 20, red)
    const labelSize = Math.min(11, 2 * Math.PI * r / count * .72)
    const flip = point.x < -.01
    return medallion + `<g transform="rotate(${angle * 180 / Math.PI}) translate(${r + 50 * scale + 5})">
      <g transform="rotate(${flip ? 180 : 0})">${text(name, 0, labelSize * .32, labelSize, red, flip ? 'end' : 'start')}</g></g>`
  })
  const greenery = Array.from({ length: 36 }, (_, i) => `<path transform="rotate(${i * 10}) translate(0 ${-r})"
    d="M0 4q-26-6-33-23 22 0 33 23M3 1q17-13 34-7-13 16-34 7" fill="${red}" opacity=".22"/>`).join('')
  return `<g transform="translate(${x} ${y})">${greenery}<circle r="${r}" fill="none" stroke="${red}" stroke-width="2"/>${nodes.join('')}</g>`
}

function wishes(chain: Chain, top: number, height: number, x: number, width: number, minimumColumns: number) {
  const columns = Math.max(minimumColumns, Math.ceil(chain.links.length / (height >= 500 ? 15 : 17)))
  const rows = Math.ceil(chain.links.length / columns)
  const cell = width / columns
  const gap = Math.min(75, height / rows)
  const roomy = rows <= 4
  const nameSize = Math.min(roomy ? 31 : 25, gap * .42, cell / 9)
  const wishSize = Math.min(roomy ? 23 : 19, gap * .34, cell / 13)
  const start = top + (height - rows * gap) / 2
  return chain.links.map((person, i) => {
    const left = x + Math.floor(i / rows) * cell
    const y = start + (i % rows) * gap
    const name = chain.links.length > 10 ? `${i + 1}. ${person.name}` : person.name
    const max = (size: number) => Math.floor((cell - 15) / (size * .64))
    return text(snippet(name, max(nameSize)), left, y, nameSize, red, 'start') +
      text(snippet(person.wish, max(wishSize)), left, y + wishSize * 1.19, wishSize, ink, 'start')
  }).join('')
}

function posterWishes(chain: Chain) {
  const count = chain.links.length
  if (count > 12) return wishes(chain, 986, 340, 91, 1018, 2)

  const columns = count > 10 ? 3 : Math.min(2, count)
  const rows = Math.ceil(count / columns)
  const pitch = Math.min(132, 344 / rows)
  const cell = 1018 / columns
  const nameSize = count <= 5 ? 32 : 25
  const wishSize = count <= 5 ? 23 : 19
  const limit = Math.floor((cell - 48) / (wishSize * .64))

  return chain.links.map((person, index) => {
    const row = Math.floor(index / columns)
    const inRow = Math.min(columns, count - row * columns)
    const x = 600 + (index % columns - (inRow - 1) / 2) * cell
    const y = (count <= 5 ? 1157 : 1144) + (row - (rows - 1) / 2) * pitch - 12
    const wish = compact(person.wish)
    const first = [...wish].slice(0, limit).join('')
    const split = first.lastIndexOf(' ')
    const line = [...wish].length > limit && split >= limit / 2 ? first.slice(0, split) : first
    const rest = wish.slice(line.length).trim()
    const panelWidth = cell - 42
    const panelHeight = Math.min(111, pitch - 4)
    const panel = count <= 5 ? `<rect x="${x - panelWidth / 2}" y="${y - 40}" width="${panelWidth}" height="${panelHeight}"
      rx="14" fill="#fffbf3" stroke="${red}" stroke-opacity=".23"/>` : ''
    const name = count > 10 ? `${index + 1}. ${person.name}` : person.name
    return panel + text(snippet(name, Math.floor((cell - 32) / (nameSize * .64))), x, y, nameSize, red) +
      text(line, x, y + wishSize * 1.37, wishSize) +
      (rest ? text(snippet(rest, limit), x, y + wishSize * 2.54, wishSize) : '')
  }).join('')
}

function paperTrim(y: number) {
  return `<g opacity=".32"><path d="M84 ${y}H470M730 ${y}H1116" stroke="${red}"/>
    ${Array.from({ length: 5 }, (_, i) => seal(504 + i * 48, y, .18, i, false)).join('')}</g>`
}

export function artworkDate(chain: Chain) {
  const date = chain.completedAt ?? chain.history?.at(-1)?.at
  return date === undefined ? 'date unrecorded' : new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long', timeZone: chain.timeZone ?? DEFAULT_TIME_ZONE,
  }).format(date)
}

function artwork(chain?: Chain, variant: ImageVariant = 'og.png') {
  const poster = variant === 'keepsake.png'
  const height = poster ? 1500 : 630
  const mark = chain ? `gift chain  ·  ${artworkDate(chain)}` : 'gift chain'
  const radius = chain && chain.links.length <= 5 ? 284 : 260
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" font-family="Jost">
  <rect width="1200" height="${height}" fill="${paper}"/>
  <rect x="24" y="24" width="1152" height="${height - 48}" rx="22" fill="none" stroke="${red}" stroke-width="2"/>
  ${poster && chain ? [
    title(chain.title, 600, 147, 70, 1030),
    text(`hosted by ${chain.links[0].name}`, 600, 208, 29),
    wreath(chain, 600, 568, radius),
    chain.links.length <= 5 ? '<circle cx="600" cy="568" r="195" fill="none" stroke="#c8202f" stroke-dasharray="2 7" opacity=".22"/>' : '',
    text('full circle', 600, 586, 51, red),
    paperTrim(975), posterWishes(chain), paperTrim(1350), text(mark, 600, 1426, 25, red),
  ].join('') : chain ? [
    wreath(chain, 282, 312, 177), text('full circle', 282, 326, 34, red),
    title(chain.title, 846, 107, 40, 570), text(`hosted by ${chain.links[0].name}`, 846, 159, 23),
    wishes(chain, 210, 322, 552, 570, chain.links.length > 8 ? 2 : 1), text(mark, 846, 583, 19, red),
  ].join('') : [
    wreath(undefined, 333, 315, 187), text('gift chain', 856, 299, 86, red),
    text('a little good goes around', 856, 362, 31), text('one wish at a time', 856, 410, 25, red),
  ].join('')}
  </svg>`
}

export async function renderImage(chain?: Chain, variant?: ImageVariant) {
  assets ??= Promise.all([
    initWasm(readFile(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm')))),
    readFile(fontFile),
  ]).then(([, font]) => font)
  const font = await assets
  const svg = new Resvg(artwork(chain, variant), { font: { fontBuffers: [font], defaultFontFamily: 'Jost' } })
  try {
    const image = svg.render()
    try {
      return Buffer.from(image.asPng())
    } finally {
      image.free()
    }
  } finally {
    svg.free()
  }
}
