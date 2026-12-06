import { useId } from 'react'
import { polar, scallopedEdge } from './papercut.ts'
import type { PublicLink, Reaction, RingEvent } from './protocol.ts'

export const sampleLinks: PublicLink[] = ['June', 'Maya', 'Leo', 'Priya', 'Sam'].map((name, index) => ({
  id: `demo-${index}`, name, state: index === 4 ? 'current' : 'confirmed',
}))

const motifs = [
  <g fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
    {Array.from({ length: 6 }, (_, index) => <path key={index} transform={`rotate(${index * 60})`} d="M0 0V-35M-8-26l8 8 8-8M-11-16l11 9 11-9" />)}
  </g>,
  <path d="M-33 16l3-19 8-5 22 3 9-11-3-7-8-5-4-10 3 1 4 8 6 3 2-7 3-5 2 1-3 7 1 7 6-3 5-8 3 1-4 9-7 5 7 3 9 6-2 4-13-2-4 13-4 24h-4l1-19-9 4-5 15h-4l3-17-13-3-5 5-4 15h-4l3-20-4 4-4 11h-4z" />,
  <path fillRule="evenodd" d="M0-39 10-13 38-12 16 6 24 34 0 18-24 34-16 6-38-12-10-13z M0-23 6-7 23-6 10 4 14 21 0 11-14 21-10 4-23-6-6-7z" />,
  <path d="M0-39 18-15H10L26 3H15L34 23H5V37H-5V23H-34L-15 3H-26L-10-15H-18Z" />,
  <path fillRule="evenodd" d="M0 34C-13 24-37 8-37-10-37-31-12-37 0-20 12-37 37-31 37-10 37 8 13 24 0 34ZM0 25C12 16 29 4 29-10 29-26 10-28 0-10-10-28-29-26-29-10-29 4-12 16 0 25Z" />,
  <path fillRule="evenodd" d="M-37-12Q-12 4 2-5L11-18Q20-28 30-15L38-10 29-6Q25 18 8 22L11 33H6L3 23H-4L-1 33H-6L-10 21Q-31 14-37-12ZM-25 0Q-9 21 5 11 14 2 5-1-9 6-25 0ZM25-15a2.4 2.4 0 1 0-4.8 0 2.4 2.4 0 1 0 4.8 0Z" />,
  <path fillRule="evenodd" d="M0-36a7 7 0 0 1 5 12C25-19 12 1 33 22Q20 29 7 29a7 7 0 0 1-14 0q-13 0-26-7C-12 1-25-19-5-24a7 7 0 0 1 5-12ZM0-32a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM-22 20q22 7 44 0l-4-5q-18 5-36 0Z" />,
  <path fillRule="evenodd" d="M0-36C5-26 15-15 2-9 7-16 1-21 0-24-1-21-7-16-2-9-15-15-5-26 0-36ZM-11-6Q0-1 11-6V28H25L19 34H-19L-25 28H-11Z" />,
]

export type Flight = { event: RingEvent; id: string | number; duration: number }

// Live gifts mount after the SVG timeline starts. Begin each flight on mount.
function startMotion(motion: SVGElement | null) {
  if (motion instanceof SVGAnimationElement) motion.beginElement()
}

type SpotState = 'available' | 'locked' | 'unlocked'

export function Ring({ links, complete = false, open = true, spot = 'available', claimant, celebrate = false, flight, reactions = [], replaySeat, unfold }: {
  links: PublicLink[]; complete?: boolean; open?: boolean; spot?: SpotState; claimant?: string; celebrate?: boolean;
  flight?: Flight; reactions?: { id: number; reaction: Reaction }[]; replaySeat?: number; unfold?: number;
}) {
  const id = useId()
  const seats = links.flatMap((link, index) => link.state === 'skipped' ? [] : [{ ...link, index }])
  const visible = seats.length <= 8 ? seats : [seats[0], ...seats.slice(-7)]
  const nodes = open ? [...visible, {
    id: 'open', name: claimant ?? (spot === 'available' ? 'Next spot' : 'Wish slot'), state: spot, index: links.length,
  }] : visible
  const total = nodes.length
  const radius = total < 2 ? 0 : total === 2 ? 104 : 168
  const spacing = 2 * radius * Math.sin(Math.PI / Math.max(total, 2))
  // Leave room for the offset shadow and the name tab between adjacent centers.
  const scale = total < 2 ? 1.47 : Math.min(1.47, spacing / 132)
  const positions = nodes.map((_, index) => polar((index - .5) * 2 * Math.PI / total - Math.PI / 2, radius))
  const stateLabels = {
    confirmed: 'gift confirmed', current: 'current wish', skipped: 'skipped',
    available: 'waiting', locked: 'wish locked', unlocked: 'wish unlocked',
  }
  const closingPath = total > 2 ? `M${positions.at(-1)!.x} ${positions.at(-1)!.y} A${radius} ${radius} 0 0 1 ${positions[0].x} ${positions[0].y}` : undefined

  const from = flight ? nodes.findIndex((node) => node.index === flight.event.from) : -1
  const to = flight ? nodes.findIndex((node) => node.index === flight.event.to) : -1
  const start = positions[from]
  const end = positions[to]
  let motionPath: string | undefined
  if (start && end && from !== to) {
    const difference = to - from
    const clockwise = difference > 0 && difference <= total / 2 || difference < -total / 2
    // Every gift goes backward around the wreath, including the final host-to-tail gift.
    const sweep = difference === -1 || (from === 0 && to === total - 1) ? 0 : Number(clockwise)
    const segment = total === 2
      ? complete ? `A${radius} 43 0 0 0` : `Q0 -38`
      : `A${radius} ${radius} 0 0 ${sweep}`
    motionPath = `M${start.x} ${start.y} ${segment} ${end.x} ${end.y}`
  }

  return <svg className="ring" viewBox={total < 3 ? '-245 -104 490 208' : '-245 -245 490 490'}
    role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-seats`}>
    <title id={`${id}-title`}>{complete ? 'Completed gift ring' : 'Gift ring'}, {seats.length} {seats.length === 1 ? 'participant' : 'participants'}</title>
    <desc id={`${id}-seats`}>{nodes.map((node) => `${node.name}: ${stateLabels[node.state]}`).join('; ')}.</desc>
    {total === 2 && (complete ? <ellipse className="wreath-link" rx={radius} ry="43" /> :
      <path className="wreath-link" d={`M-${radius} 0H${radius}`} />)}
    {total > 2 && (complete ? <circle r={radius} className="wreath-link" /> :
      <path className="wreath-link" d={`M${positions[0].x} ${positions[0].y} ${positions.slice(1).map(({ x, y }) =>
        `A${radius} ${radius} 0 0 1 ${x} ${y}`).join(' ')}`} />)}
    {celebrate && closingPath && <path className="closing-trace" d={closingPath} pathLength={1} />}
    {nodes.map((node, index) => {
      const { x, y } = positions[index]
      const lifted = node.state === 'current' || node.state === 'unlocked'
      const empty = node.state === 'available' || node.state === 'locked'
      const solid = !empty
      const letters = [...node.name]
      const label = letters.length > 13 ? `${letters.slice(0, 12).join('')}…` : node.name
      const tabWidth = Math.max(34, [...label].length * 6 + 12)
      return <g key={node.id} transform={`translate(${x} ${y}) scale(${scale})`}>
        <title>{node.name} · {stateLabels[node.state]}</title>
        {lifted && <circle className="medallion-shadow" cx="4" cy="5" r="49" />}
        {node.index === replaySeat && <circle r="55" className="replay-halo" />}
        <g key={motionPath && index === to ? flight?.id : undefined}
          className={motionPath && index === to ? 'stamp-medallion' : undefined}
          style={motionPath && index === to ? { animationDelay: `${flight?.duration}ms` } : undefined}>
          {solid ? <>
            <path className="medallion-edge" d={scallopedEdge} />
            {lifted && <circle className="medallion-outline" r="46.5" />}
            <circle className="medallion-solid" r="44" />
            <g className="motif motif-paper">{motifs[node.index % motifs.length]}</g>
          </> : <g className="medallion-placeholder">
            <path d={scallopedEdge} />
            <path className="placeholder-plus" d="M-10 0H10M0-10V10" />
          </g>}
          {(node.state === 'unlocked' || node.index === unfold) &&
            <g className="wish-fold wish-unfolding">
              <path d="M-26-29H17L30-16V29H-26Z" />
              <path d="M17-29V-16H30M2-28V29M-17-8H-5M-17 0H-5M-17 8H-5" fill="none" />
            </g>}
          <rect className="medallion-tab" x={-tabWidth / 2} y="41" width={tabWidth} height="15" rx="7.5" />
          <text className="medallion-label" textAnchor="middle" y="51" textLength={[...label].length > 10 ? tabWidth - 12 : undefined} lengthAdjust="spacingAndGlyphs">{label}</text>
        </g>
      </g>
    })}
    {motionPath && flight && <g key={flight.id} className="transit-envelope" data-transit style={{ animationDelay: `${flight.duration}ms` }}>
      <animateMotion begin="indefinite" dur={`${flight.duration}ms`} path={motionPath} fill="freeze"
        ref={startMotion} />
      <path d="M-24-15H24V15H-24Z" className="envelope-paper" />
      <path d="M-24-15 0 3 24-15M-24 15-6 0M24 15 6 0" className="envelope-fold" />
      <path d="M0 7C-14-2-5-9 0-4 5-9 14-2 0 7Z" className="envelope-seal" />
    </g>}
    {reactions.map(({ id: reactionId, reaction }) => <g key={reactionId} aria-hidden="true"
      transform={`translate(${((reactionId * 67) % 201) - 100} 13)`}>
      <g className="ring-reaction" data-reaction={reaction}>
        <path d={scallopedEdge} transform="scale(.43)" />
        <g transform="scale(.39)">{motifs[reaction === 'heart' ? 4 : 0]}</g>
      </g>
    </g>)}
  </svg>
}
