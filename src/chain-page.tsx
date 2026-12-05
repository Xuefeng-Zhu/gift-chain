import { useEffect, useState } from 'react'
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, Clock3, Copy, Eye, Gift, Link2, LockKeyhole, RefreshCw, Sparkles, WifiOff, X,
} from 'lucide-react'
import { chainUrl, copyText, useChain } from './live.ts'
import { PrivacyNote } from './privacy.tsx'
import { formatLabels, formats, money } from './protocol.ts'
import type { Action, ChainView, GiftInput } from './protocol.ts'
import { Ring } from './ring.tsx'

const amountFormats = formats.filter((format) => format !== 'any')
const labels = { note: 'Note', link: 'Link', photo: 'Photo URL', sent: 'Sent separately' } as const
const spots = {
  available: 'Next spot open', claimed: 'Spot on hold', sent: 'Gift awaiting confirmation',
  unlocked: 'Wish slot unlocked', unavailable: 'Claims closed',
} as const

type Run = (action: Action) => Promise<boolean>

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  return <span className="hold"><Clock3 size={15} /> <span aria-label={`${Math.ceil(seconds / 60)} minutes remaining`}>
    {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} remaining</span></span>
}

function GiftForm({ chain, run, busy }: { chain: ChainView; run: Run; busy: boolean }) {
  const [kind, setKind] = useState<GiftInput['kind']>('note')
  const closing = chain.you?.stage === 'closing'
  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const gift: GiftInput = {
      kind, format: chain.format === 'any' ? form.get('format') as GiftInput['format'] : chain.format,
      amount: chain.ceiling === 0 ? 0 : Math.round(Number(form.get('amount')) * 100),
      message: String(form.get('message')), url: form.has('url') ? String(form.get('url')) : undefined,
    }
    void run({ type: 'send', gift, linkId: chain.current.id, slotId: chain.you?.slotId })
  }
  return <form className="panel-form" onSubmit={send}>
    <div className="field-row gift-options">
      <label>Gift type<select value={kind} onChange={(event) => setKind(event.target.value as GiftInput['kind'])}>
        {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {chain.format === 'any' && <label>Gift format<select name="format">
        {amountFormats.map((value) => <option key={value} value={value}>{formatLabels[value]}</option>)}
      </select></label>}
    </div>
    {(kind === 'link' || kind === 'photo') && <label>{kind === 'photo' ? 'Photo URL' : 'Gift URL'}
      <input name="url" type="url" placeholder="https://" maxLength={1000} required />
    </label>}
    <label>Message to {chain.current.name}<textarea name="message" rows={3} maxLength={600} placeholder="A little something for your wish…" required /></label>
    {chain.ceiling > 0 && <label>Amount spent (USD)<input name="amount" type="number" min="0" max={chain.ceiling / 100} step="0.01" defaultValue="0" required /></label>}
    <button className="button button-primary" disabled={busy}><Gift size={17} /> {closing ? 'Send closing gift' : 'Send gift'}</button>
  </form>
}

function ReviewGift({ gift, busy, run }: { gift: NonNullable<NonNullable<ChainView['you']>['incoming']>; busy: boolean; run: Run }) {
  const [rejecting, setRejecting] = useState(false)
  return <section className="review">
    <h3>Gift from {gift.from}</h3>
    <p className="gift-details">{labels[gift.kind]} · {formatLabels[gift.format]} · {money(gift.amount)} declared</p>
    <p className="gift-message">{gift.message}</p>
    {gift.url && <a className="text-link" href={gift.url} target="_blank" rel="noopener noreferrer">Open {gift.kind === 'photo' ? 'photo' : 'gift link'} <ArrowRight size={14} /></a>}
    {rejecting ? <form className="panel-form" onSubmit={(event) => {
      event.preventDefault()
      void run({ type: 'reject', giftId: gift.id, reason: String(new FormData(event.currentTarget).get('reason')) })
    }}>
      <label>Reason for returning the gift<textarea name="reason" rows={2} required maxLength={280} autoFocus /></label>
      <div className="button-row"><button className="button button-primary button-small" disabled={busy}>Send reason</button>
        <button type="button" className="button button-small button-outline" onClick={() => setRejecting(false)}>Cancel</button></div>
    </form> : <div className="button-row">
      <button className="button button-primary button-small" disabled={busy} onClick={() => void run({ type: 'confirm', giftId: gift.id })}><Check size={16} /> Confirm receipt</button>
      <button className="button button-outline button-small" disabled={busy} onClick={() => setRejecting(true)}>Reject gift</button>
    </div>}
  </section>
}

function Claim({ chain, busy, run }: { chain: ChainView; busy: boolean; run: Run }) {
  return <form className="panel-form claim-form" onSubmit={(event) => {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name'))
    void run({ type: 'claim', name, linkId: chain.current.id })
  }}>
    <label>Your display name<input name="name" maxLength={32} required placeholder="A nickname is perfect" autoComplete="off" /></label>
    <button className="button button-primary" disabled={busy}>Claim the next spot <ArrowRight size={17} /></button>
    <p className="hint">Your spot is held for 30 minutes while you send a gift and the recipient confirms it.{chain.id === 'demo' && ' The demo confirms gifts automatically after a few seconds.'}</p>
  </form>
}

function StatusActions({ chain, busy, run }: { chain: ChainView; busy: boolean; run: Run }) {
  const you = chain.you
  if (you?.incoming) return <ReviewGift key={you.incoming.id} gift={you.incoming} busy={busy} run={run} />
  if (you?.stage === 'unlocked') return <form className="panel-form" onSubmit={(event) => {
    event.preventDefault()
    void run({ type: 'wish', slotId: you.slotId!, wish: String(new FormData(event.currentTarget).get('wish')) })
  }}>
    <div className="status-line"><Sparkles size={18} /> Gift confirmed. It’s your turn to wish!</div>
    <p className="hint">Post your wish before the timer runs out so the next person can grant it.</p>
    <label>Your wish<textarea name="wish" rows={3} maxLength={280} required placeholder="What little gift would make your day?" /></label>
    <button className="button button-primary" disabled={busy}>Post my wish <ArrowRight size={17} /></button>
  </form>
  if (you?.stage === 'closing' || you?.stage === 'claimed') return <>
    {you.rejection && <p className="error">{chain.current.name} returned your gift. “{you.rejection}” You can send another one below.</p>}
    {you.stage === 'closing' && <p className="hint">Send the final gift to {chain.current.name}. The ring closes when they confirm it.</p>}
    <GiftForm chain={chain} run={run} busy={busy} />
    {you.stage === 'claimed' && <button className="text-button" disabled={busy} onClick={() => void run({ type: 'release', slotId: you.slotId! })}>Release my spot</button>}
  </>
  if (you?.stage === 'sent' || you?.stage === 'closing-sent') return <div className="panel-form">
    <div className="status-line"><Clock3 size={18} /> Waiting for {chain.current.name} to confirm.</div>
    {you.stage === 'sent' && <button className="text-button" disabled={busy} onClick={() => void run({ type: 'release', slotId: you.slotId! })}>Withdraw gift and release my spot</button>}
  </div>
  if (chain.status === 'closed') return <p className="hint">The ring closes when {chain.current.name} confirms the host’s gift.</p>
  if (you?.current) return <p className="hint">This is your wish. A gift will appear here for you to review.</p>
  if (you?.linked) return <p className="hint">You’re in the ring, {you.name}.</p>
  if (chain.spot === 'available' && !you) return <Claim chain={chain} busy={busy} run={run} />
  if (you && !you.linked) return <p className="hint">The host skipped your wish.</p>
  if (chain.deadlinePassed && chain.spot === 'unavailable') return <p className="hint">The claim deadline has passed. The host can close the chain.</p>
  if (chain.spot === 'unlocked') return <p className="hint">The gift was confirmed. The next spot opens when the giver posts their wish or their hold expires.</p>
  if (chain.spot === 'sent') return <p className="hint">A gift is waiting for {chain.current.name} to confirm it.</p>
  return <p className="hint">Someone is preparing a gift. The next spot opens when they post a wish or their hold ends.</p>
}

function ShareBox({ chain, secret }: { chain: ChainView; secret?: string }) {
  const [notice, setNotice] = useState('')
  const share = chainUrl(chain.id)
  async function copy(value: string, label: string) {
    try {
      await copyText(value)
      setNotice(`${label} copied.`)
    } catch {
      setNotice('Select the link and copy it manually.')
    }
  }
  return <section className="paper share-panel">
    <div className="section-title"><Link2 size={19} /><h2>Share the chain</h2></div>
    <div className="copy-field"><input aria-label="Public share link" readOnly value={share} onFocus={(event) => event.target.select()} />
      <button className="button button-outline button-small" aria-label="Copy public share link" onClick={() => void copy(share, 'Share link')}><Copy size={15} /> Copy</button></div>
    {secret && <details className="rejoin"><summary><LockKeyhole size={15} /> Your private rejoin link <ChevronDown size={15} /></summary>
      <p>Save this to return as yourself from another browser. Anyone with this link can act as you.</p>
      <div className="copy-field"><input aria-label="Private rejoin link" readOnly value={chainUrl(chain.id, secret)} onFocus={(event) => event.target.select()} />
        <button className="button button-outline button-small" aria-label="Copy private rejoin link" onClick={() => void copy(chainUrl(chain.id, secret), 'Rejoin link')}><Copy size={15} /> Copy</button></div>
    </details>}
    <p className="copy-notice" role="status">{notice}</p>
  </section>
}

function HostControls({ chain, busy, error, run }: { chain: ChainView; busy: boolean; error?: string; run: Run }) {
  const [confirm, setConfirm] = useState<'close' | 'skip'>()
  if (!chain.you?.host || chain.status === 'complete') return null
  const canSkip = !chain.you.current && chain.spot !== 'unlocked'
  return <section className="paper host-panel">
    <h2>Host controls</h2>
    {confirm ? <>
      <p>{confirm === 'close' ? chain.you.current ? 'Closing ends any open hold. The ring will be marked complete.' :
        `Closing ends any open hold. You’ll send the final gift to ${chain.current.name}.` :
        `Skip ${chain.current.name}’s wish and return to the previous recipient? Any gift awaiting review for this wish will be cleared.`}</p>
      <div className="button-row"><button className="button button-outline button-small" disabled={busy} onClick={async () => {
        if (await run(confirm === 'close' ? { type: 'close' } : { type: 'skip', linkId: chain.current.id })) setConfirm(undefined)
      }}>{confirm === 'close' ? 'Close chain' : 'Skip recipient'}</button>
      <button className="button button-outline button-small" onClick={() => setConfirm(undefined)}>Cancel</button></div>
    </> : <div className="button-row">
      {chain.status === 'open' && <button className="button button-outline button-small" disabled={busy} onClick={() => setConfirm('close')}>Close chain</button>}
      {canSkip && <button className="button button-outline button-small" disabled={busy} onClick={() => setConfirm('skip')}>Skip recipient</button>}
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}

export function ChainPage({ id }: { id: string }) {
  const { chain, watching, connected, loadError, notice, key, act, retry } = useChain(id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ action: Action['type']; message: string }>()
  const [dismissedNotice, setDismissedNotice] = useState<number>()
  const demo = id === 'demo'

  useEffect(() => {
    document.title = chain ? `${chain.title} · Gift Chain` : loadError === 'missing' ? 'Chain not found · Gift Chain' : 'Gift Chain'
  }, [chain?.title, loadError])

  const run: Run = async (action) => {
    setBusy(true)
    setError(undefined)
    try {
      await act(action)
      return true
    } catch (failure) {
      setError({ action: action.type, message: failure instanceof Error ? failure.message : 'That action failed. Please try again.' })
      return false
    } finally {
      setBusy(false)
    }
  }

  if (!chain) return <main id="main" className="shell empty-page">
    <a className="back-link" href="/"><ArrowLeft size={16} /> Back to Gift Chain</a>
    <section className="paper empty-card">
      <span className="page-icon">{loadError === 'unavailable' ? <WifiOff size={25} /> : <Gift size={25} />}</span>
      <div role="status">
        <h1>{loadError === 'missing' ? 'Chain not found' : loadError === 'unavailable' ? 'Couldn’t open the chain' : 'Opening the chain…'}</h1>
        {loadError === 'missing' && <p>Check the link or ask the host to share it again.</p>}
        {loadError === 'unavailable' && <p>Check your connection. We’ll keep trying to load the chain.</p>}
      </div>
      {loadError === 'missing' && <a className="button button-primary" href="/chain/demo">Open the demo chain <ArrowRight size={17} /></a>}
      {loadError === 'unavailable' && <button className="button button-primary" onClick={retry}><RefreshCw size={16} /> Try again</button>}
    </section>
  </main>

  const isComplete = chain.status === 'complete'
  const isOpen = chain.status === 'open' && (!chain.deadlinePassed || !!chain.holdUntil)
  const statusText = chain.status === 'complete' ? 'Ring complete' : chain.status === 'closed' ? 'Closing the ring' :
    chain.deadlinePassed ? 'Deadline passed' : 'Open chain'
  const hostError = error?.action === 'close' || error?.action === 'skip'
  const confirmingClose = notice?.type === 'completed'
  const activeLinks = chain.links.filter((link) => link.state !== 'skipped').length

  return <main id="main" className="shell chain-page">
    <a className="back-link" href="/"><ArrowLeft size={16} /> Back to Gift Chain</a>
    <div className="chain-heading">
      <div><div className="chain-heading-badges"><span className="eyebrow"><i className={isComplete || isOpen ? 'dot dot-live' : 'dot'} /> {statusText}</span>{demo && <span className="demo-label">Public demo</span>}</div>
        <h1>{chain.title}</h1><p>Hosted by {chain.host}</p></div>
      <div className="chain-rules" aria-label="Chain rules"><span><Gift size={16} /> {formatLabels[chain.format]}</span><span>{money(chain.ceiling)} limit</span>
        {chain.deadline && <span><Clock3 size={16} /> {new Date(chain.deadline).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>}</div>
    </div>
    <div className="chain-grid">
      <section className="ring-panel chain-ring" aria-label="Gift ring">
        <div className="ring-panel-top"><span className="ring-badge"><i className={connected ? 'dot dot-live' : 'dot'} /> {connected ? 'Live ring' : 'Connecting to live updates'}</span>
          {connected && <span className="ring-meta"><Eye size={15} /> {watching} watching</span>}</div>
        <Ring links={chain.links} open={isOpen} complete={isComplete} celebrate={confirmingClose}
          spot={chain.spot === 'available' ? 'available' : chain.spot === 'unlocked' ? 'unlocked' : 'locked'}
          claimant={chain.you?.slotId ? chain.you.name : undefined} />
        <div className="ring-panel-bottom"><span><i className="legend-dot legend-confirmed" /> Confirmed</span>
          {!isComplete && <span><i className="legend-dot legend-current" /> Current wish</span>}
          {isOpen && <span><i className="legend-dot legend-next" /> {chain.spot === 'available' ? 'Next spot' : chain.spot === 'unlocked' ? 'Wish unlocked' : 'Wish locked'}</span>}</div>
      </section>
      <section className="paper links-panel"><div className="section-title"><Link2 size={19} /><h2>Gift links</h2></div>
        {chain.links.length === 1 && !isComplete && <p className="hint links-hint">The first wish starts the ring. New links appear as givers post their wishes.</p>}
        <ol className="link-list">{chain.links.map((link) => <li key={link.id}>
          <span className={`link-marker marker-${link.state}`}>{link.state === 'confirmed' ? <Check size={13} /> : link.state === 'skipped' ? <X size={13} /> : <Gift size={13} />}</span>
          <span>{link.name}</span><small>{link.state === 'confirmed' ? 'Confirmed' : link.state === 'current' ? 'Current wish' : 'Skipped'}</small>
        </li>)}</ol>
      </section>
      <div className="chain-column">
        {isComplete ? <section className="paper celebration-panel">
          <span className="page-icon"><Sparkles size={25} /></span>
          <h2>Full circle!</h2>
          <p>{activeLinks === 1 ? 'The host closed the chain with just the first wish.' : `The final gift was confirmed. ${activeLinks} people made this ring together.`}</p>
        </section> : <section className="paper wish-panel">
          <div className="wish-heading"><div className="section-title"><Sparkles size={19} /><h2>{chain.status === 'closed' ? 'Final wish' : chain.spot === 'unlocked' ? 'Last granted wish' : 'Current wish'}</h2></div>
            <span className="wish-badge">{chain.status === 'closed' ? 'Final gift' : spots[chain.spot]}</span></div>
          <blockquote className="wish-quote">“{chain.current.wish}”</blockquote><p className="wish-byline">From {chain.current.name}</p>
          <div className="action-area">
            {chain.holdUntil && <Countdown until={chain.holdUntil} />}
            <StatusActions chain={chain} busy={busy} run={run} />
            {error && !hostError && <p className="error" role="alert">{error.message}</p>}
          </div>
        </section>}
        <HostControls chain={chain} busy={busy} error={hostError ? error.message : undefined} run={run} />
        <ShareBox chain={chain} secret={key} />
        <PrivacyNote />
      </div>
    </div>
    <div className="toast-region" role="status">{notice && notice.version !== dismissedNotice && <div className="toast" key={notice.version}><Sparkles size={19} /> {confirmingClose ? 'The ring is complete!' : `${notice.name} confirmed a gift!`}
      <button type="button" aria-label="Dismiss notification" onClick={() => setDismissedNotice(notice.version)}><X size={17} /></button></div>}</div>
  </main>
}
