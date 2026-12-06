import { useEffect, useState } from 'react'
import { Download, Heart, RotateCcw, Share2, Snowflake } from 'lucide-react'
import type { ChainView, LiveMessage, Reaction } from './protocol.ts'
import { Ring } from './ring.tsx'
import type { Flight } from './ring.tsx'

const STEP_MS = 1050

export function RingExperience({ chain, connected, watching, names, transit, reactions, react, celebrate }: {
  chain: ChainView; connected: boolean; watching: number; names: string[];
  transit?: Extract<LiveMessage, { type: 'transit' }>;
  reactions: { id: number; reaction: Reaction }[];
  react: (reaction: Reaction) => void; celebrate: boolean;
}) {
  const [step, setStep] = useState<number>()
  const [playing, setPlaying] = useState(false)
  const history = chain.history ?? []
  const event = step === undefined ? undefined : history[step]

  useEffect(() => {
    if (step === undefined || !playing) return
    const timer = setTimeout(() => {
      if (step + 1 < history.length) setStep(step + 1)
      else {
        setStep(undefined)
        setPlaying(false)
      }
    }, STEP_MS)
    return () => clearTimeout(timer)
  }, [step, playing, history.length])

  const complete = chain.status === 'complete'
  const open = chain.status === 'open'
  const liveFlight: Flight | undefined = transit && { event: transit.event, id: transit.version, duration: 1600 }
  let links = chain.links
  let replayOpen = false
  let label = ''
  if (event) {
    const joined = event.from === 0 ? Math.max(event.to + 1, ...history.slice(0, step).map((item) => item.to + 1))
      : event.type === 'wish' ? event.from + 1 : event.from
    links = links.slice(0, joined).map((link, index) => ({
      ...link, state: index === event.to && (event.type === 'claim' || event.type === 'sent') ? 'current'
        : index === event.from && event.type === 'wish' ? 'current' : 'confirmed',
    }))
    replayOpen = event.from > 0 && event.type !== 'wish'
    const giver = event.from === 0 || event.type === 'wish' ? chain.links[event.from]?.name ?? 'A giver' : 'The next giver'
    const recipient = chain.links[event.to]?.name ?? 'the recipient'
    label = {
      claim: `${giver} claimed the next spot.`,
      sent: `${giver} sent a gift to ${recipient}.`,
      confirmed: `${recipient} confirmed the gift.`,
      wish: `${giver} unfolded a wish.`,
    }[event.type]
  }

  const flight = event ? event.type === 'sent' ? { event, id: `replay-${step}`, duration: 720 } : undefined : liveFlight

  return <section className="ring-panel chain-ring" aria-label="Gift ring">
    <div className="ring-panel-top">
      <span className="ring-badge"><i className={connected ? 'dot dot-live' : 'dot'} /> {connected ? 'Live on Netlify Server' : 'Connecting to live updates'}</span>
      {connected && <span className="ring-meta">{watching} watching</span>}
    </div>
    <Ring links={links} open={event ? replayOpen : open} complete={event ? event.from === 0 : complete}
      celebrate={!event && celebrate} flight={flight} reactions={reactions}
      replaySeat={event?.type === 'wish' ? event.from : event?.type === 'confirmed' ? event.to : undefined}
      unfold={event?.type === 'wish' ? event.from : undefined}
      spot={event ? 'locked'
        : chain.spot === 'available' ? 'available' : chain.spot === 'unlocked' ? 'unlocked' : 'locked'}
      claimant={event ? 'Next giver' : chain.you?.slotId ? chain.you.name : undefined} />
    <div className="ring-panel-bottom">
      <span><i className="legend-dot legend-confirmed" /> Confirmed</span>
      {!complete && <span><i className="legend-dot legend-current" /> Current wish</span>}
      {open && <span><i className="legend-dot legend-next" /> {chain.spot === 'available' ? 'Next spot' : chain.spot === 'unlocked' ? 'Wish unlocked' : 'Wish locked'}</span>}
    </div>
    <div className="ring-community">
      <p className="presence-row">{connected && names.length > 0 && <>
        <strong>here now</strong> {names.join(' · ')}{watching > names.length && ` +${watching - names.length}`}
      </>}</p>
      <div className="reaction-buttons">
        <button type="button" disabled={!connected} aria-label="Send snowflake reaction" onClick={() => react('snowflake')}><Snowflake size={18} /></button>
        <button type="button" disabled={!connected} aria-label="Send heart reaction" onClick={() => react('heart')}><Heart size={18} /></button>
      </div>
    </div>
    <p className="ring-status" role="status">{event ? label : transit && `Gift in transit · ${transit.fromName} to ${transit.toName}`}</p>
    {complete && history.length > 0 && (event ? <div className="replay-controls">
      <label>Replay · {step! + 1} / {history.length}
        <input type="range" min={0} max={history.length - 1} value={step} aria-label="Replay progress"
          onChange={(e) => { setPlaying(false); setStep(e.currentTarget.valueAsNumber) }} />
      </label>
      <div className="button-row">
        <button className="text-button" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Resume'}</button>
        <button className="text-button" onClick={() => { setPlaying(false); setStep(undefined) }}>Skip replay</button>
      </div>
    </div> : <button className="button button-small" onClick={() => { setStep(0); setPlaying(true) }}>
      <RotateCcw size={15} /> Replay the ring
    </button>)}
  </section>
}

export function KeepsakeActions({ chain }: { chain: ChainView }) {
  const [busy, setBusy] = useState(false)
  const url = `/api/chains/${chain.id}/keepsake.png`

  async function share() {
    setBusy(true)
    try {
      if (navigator.share && navigator.canShare) {
        const response = await fetch(url)
        if (!response.ok) throw new Error('Keepsake unavailable.')
        const file = new File([await response.blob()], 'gift-chain-keepsake.png', { type: 'image/png' })
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ title: chain.title, files: [file] })
          return
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    } finally {
      setBusy(false)
    }
    const link = document.createElement('a')
    link.href = url
    link.download = 'gift-chain-keepsake.png'
    link.click()
  }

  return <div className="button-row keepsake-actions">
    <a className="button button-small button-primary" href={url} download="gift-chain-keepsake.png"><Download size={16} /> Download keepsake</a>
    <button type="button" className="button button-small" disabled={busy} onClick={() => void share()}><Share2 size={16} /> Share</button>
  </div>
}
