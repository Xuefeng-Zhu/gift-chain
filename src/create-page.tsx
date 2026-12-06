import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Gift, HandHeart, Laptop, ShoppingBag, Sparkles } from 'lucide-react'
import { api, chainUrl, makeKey, remember } from './live.ts'
import { PrivacyNote } from './privacy.tsx'
import { formatLabels, formats } from './protocol.ts'
import type { CreateInput, Format } from './protocol.ts'

const formatIcons = { digital: Laptop, handmade: HandHeart, 'store-bought': ShoppingBag, any: Sparkles }

export function CreatePage() {
  const [ceiling, setCeiling] = useState('25')
  const [format, setFormat] = useState<Format>('any')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = useRef<string | undefined>(undefined)

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const values = new FormData(event.currentTarget)
    const deadline = String(values.get('deadline') ?? '')
    key.current ??= makeKey()
    try {
      const input: CreateInput = {
        title: String(values.get('title')), name: String(values.get('name')), wish: String(values.get('wish')),
        ceiling: Math.round(Number(ceiling) * 100), format,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        deadline: deadline ? new Date(deadline).toISOString() : undefined,
      }
      const chain = await api('/api/chains', key.current, input)
      const saved = remember(chain.id, key.current)
      location.assign(chainUrl(chain.id, saved ? undefined : key.current))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not create the chain.')
      setBusy(false)
    }
  }

  return <main id="main" className="shell create-page">
    <a className="back-link" href="/"><ArrowLeft size={16} /> Back to Gift Chain</a>
    <div className="create-layout">
      <div className="create-intro">
        <span className="page-icon"><Gift size={26} strokeWidth={1.65} /></span>
        <h1>Start a chain</h1>
      <p>Choose what people can give, post the first wish, then share your chain’s link to invite someone in.</p>
      </div>
      <form className="paper create-form" onSubmit={create}>
        <div className="field-row">
          <label>Chain name<input name="title" required maxLength={70} placeholder="Winter wishes" /></label>
          <label>Your display name<input name="name" required maxLength={32} placeholder="Juniper" autoComplete="off" /></label>
        </div>
        <label>Your first wish<textarea name="wish" required maxLength={280} rows={3} placeholder="A short playlist for a snowy afternoon…" /></label>
        <fieldset>
          <legend>Gift format</legend>
          <div className="format-grid">{formats.map((value) => {
            const Icon = formatIcons[value]
            return <label className="format-option" key={value}>
              <input type="radio" name="format" value={value} checked={format === value} onChange={() => setFormat(value)} />
              <span><Icon size={19} strokeWidth={1.7} /> {formatLabels[value]}</span>
            </label>
          })}</div>
        </fieldset>
        <div className="field-row create-settings">
          <div>
            <label>Price ceiling (USD)<input type="number" name="ceiling" min="0" max="10000" step="0.01" required value={ceiling} onChange={(event) => setCeiling(event.target.value)} /></label>
            <div className="presets" aria-label="Suggested price ceilings">{[0, 10, 25, 50].map((value) =>
              <button type="button" className="chip" key={value} aria-pressed={ceiling === String(value)} onClick={() => setCeiling(String(value))}>${value}</button>)}</div>
          </div>
          <label>Claim deadline <small>Optional, local time</small><input name="deadline" type="datetime-local" /></label>
        </div>
        <PrivacyNote />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button button-primary" disabled={busy}>{busy ? 'Opening chain…' : 'Open my chain'} <ArrowRight size={18} /></button>
      </form>
    </div>
  </main>
}
