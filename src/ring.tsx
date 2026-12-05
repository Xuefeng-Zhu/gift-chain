import { useId } from 'react'
import { Gift } from 'lucide-react'
import type { PublicLink } from './protocol.ts'

export const sampleLinks: PublicLink[] = ['June', 'Maya', 'Leo', 'Priya', 'Sam'].map((name, index) => ({
  id: `demo-${index}`, name, state: index === 4 ? 'current' : 'confirmed',
}))

const stars = [
  [62, 64, 9], [442, 63, 10], [111, 120, 4], [398, 117, 4], [72, 237, 5],
  [432, 249, 8], [120, 295, 6], [374, 302, 6], [42, 155, 3], [465, 174, 4],
  [173, 56, 4], [328, 50, 3], [155, 248, 3], [349, 235, 4],
] as const

const confetti = Array.from({ length: 22 }, (_, index) => {
  const angle = index / 22 * Math.PI * 2
  const distance = 104 + (index % 5) * 22
  return [Math.cos(angle) * distance, Math.sin(angle) * distance, index * 37] as const
})

function point(index: number, total: number) {
  const angle = index / total * Math.PI * 2 - Math.PI / 2
  return { x: 250 + Math.cos(angle) * 122, y: 164 + Math.sin(angle) * 122 }
}

function arc(start: ReturnType<typeof point>, end: ReturnType<typeof point>) {
  return `M ${start.x} ${start.y} A 122 122 0 0 1 ${end.x} ${end.y}`
}

function initials(name: string) {
  return [...name.trim()].slice(0, 10).join('') + ([...name.trim()].length > 10 ? '…' : '')
}

export function Ring({ links, complete = false, open = true, available = true, celebrate = false }: {
  links: PublicLink[]; complete?: boolean; open?: boolean; available?: boolean; celebrate?: boolean;
}) {
  const id = useId()
  const active = links.filter((link) => link.state !== 'skipped')
  const visible = active.length <= 8 ? active : [...active.slice(0, 1), ...active.slice(-7)]
  const nodes = open ? [...visible, { id: 'open', name: 'Next spot', state: 'empty' as const }] : visible
  const total = Math.max(nodes.length, 2)

  return (
    <svg className={`ring ${complete ? 'ring-complete' : ''}`} viewBox="0 0 500 326" role="img" aria-labelledby={id}>
      <title id={id}>{complete ? 'Completed gift ring' : 'Gift ring'}, {active.length} gift {active.length === 1 ? 'link' : 'links'}{open && available ? ', next spot open' : ''}</title>
      <defs>
        <radialGradient id={`${id}-halo`}>
          <stop stopColor="#356653" stopOpacity=".68" />
          <stop offset="1" stopColor="#153b32" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="250" cy="164" rx="204" ry="160" fill={`url(#${id}-halo)`} />
      {stars.map(([x, y, size]) => (
        <path className="ring-star" key={x} d={`M${x} ${y - size}q0 ${size} ${size} ${size}q-${size} 0 -${size} ${size}q0 -${size} -${size} -${size}q${size} 0 ${size} -${size}Z`} />
      ))}
      <circle cx="250" cy="164" r="122" className="ring-track" />
      <circle cx="250" cy="164" r="100" className="ring-inner" />
      {nodes.map((node, index) => {
        const next = nodes[(index + 1) % nodes.length]
        if (nodes.length < 2 || (!complete && index === nodes.length - 1)) return null
        return <path className={`ring-segment ${node.state === 'confirmed' && next.state !== 'empty' ? 'segment-lit' : 'segment-pending'}`}
          d={arc(point(index, total), point((index + 1) % total, total))} key={`arc-${node.id}`} />
      })}
      <g className="ring-center" textAnchor="middle">
        <circle cx="250" cy="131" r="16" className="ring-center-medallion" />
        <Gift x={241} y={122} size={18} strokeWidth={1.6} />
        <text x="250" y="169" className="ring-title">{complete ? 'Full circle!' : 'The gift ring'}</text>
        <text x="250" y="190" className="ring-count">{active.length} {active.length === 1 ? 'LINK' : 'LINKS'}{complete ? ' CONNECTED' : ' AND COUNTING'}</text>
      </g>
      {nodes.map((link, index) => {
        const { x, y } = point(index, total)
        const top = y < 80
        const name = link.state === 'empty' ? (available ? 'Next spot' : 'On hold') : initials(link.name)
        const labelX = x + (x > 270 ? 31 : x < 230 ? -31 : 0)
        const labelY = x > 270 || x < 230 ? y + 4 : y + (top ? -30 : 35)
        return (
          <g className={`ring-node node-${link.state}`} key={link.id}>
            <title>{link.name}{link.state === 'confirmed' ? ' · confirmed' : link.state === 'current' ? ' · current wish' : ''}</title>
            {link.state === 'current' && <circle cx={x} cy={y} r="23" className="ring-pulse" />}
            <circle cx={x} cy={y} r="18" className="node-disc" />
            {link.state === 'empty' ? <path d={`M${x - 5} ${y}h10m-5 -5v10`} className="node-plus" /> :
              <Gift x={x - 8} y={y - 8} size={16} strokeWidth={1.9} className="node-gift" />}
            <text x={labelX} y={labelY} textAnchor={x > 270 ? 'start' : x < 230 ? 'end' : 'middle'} className="node-label">{name}</text>
          </g>
        )
      })}
      {celebrate && <g className="confetti" aria-hidden="true" transform="translate(250 164)">
        {confetti.map(([x, y, angle], index) => <rect key={index} x="-2" y="-4" width="4" height="8" rx="1"
          style={{ '--dx': `${x}px`, '--dy': `${y}px`, '--angle': `${angle}deg`, '--delay': `${index % 5 * 35}ms` } as React.CSSProperties} />)}
      </g>}
    </svg>
  )
}
