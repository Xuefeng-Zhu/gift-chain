import { createHash, randomUUID } from 'node:crypto'
import { formats, giftKinds } from '../../src/protocol.ts'
import type { ChainEvent, ChainView, Format, Gift, PublicLink, RingEvent, Status } from '../../src/protocol.ts'

export const DEFAULT_TIME_ZONE = 'America/Los_Angeles'
export const HOLD_MS = 30 * 60_000
const DEMO_CONFIRM_MS = 3_000
const MAX_LINKS = 100

type Person = { id: string; name: string; secret: string; demoConfirm?: boolean }
type Link = Person & { wish: string; skipped?: boolean }
type Delivery = { to: string; gift: Gift; sender: string; autoAt?: number }
type Pending = {
  giver: Person
  to: string
  until: number
  delivery?: Delivery
  unlocked?: boolean
  rejection?: string
}
export type Chain = {
  id: string
  title: string
  ceiling: number
  format: Format
  deadline?: string
  status: Status
  links: Link[]
  pending?: Pending
  closing?: Delivery
  closingRejection?: string
  receipts: Delivery[]
  event?: ChainEvent
  version: number
  history?: RingEvent[]
  timeZone?: string
  completedAt?: number
}

export class RuleError extends Error {
  status: number

  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

export function secretHash(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function parseToken(token: string | null) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new RuleError('A valid rejoin key is required.', 401)
  return secretHash(token)
}

export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new RuleError('Expected a JSON object.')
  return value as Record<string, unknown>
}

function shortText(value: unknown, label: string, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new RuleError(`${label} must be between 1 and ${max} characters.`)
  }
  return value.trim()
}

function choice<const T extends readonly string[]>(value: unknown, options: T, label: string): T[number] {
  if (typeof value !== 'string' || !options.includes(value)) throw new RuleError(`Choose a valid ${label}.`)
  return value
}

function amount(value: unknown, ceiling: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > ceiling) {
    throw new RuleError('Enter an amount within the price ceiling, in whole cents.')
  }
  return value
}

function deadline(value: unknown, now: number) {
  if (value === undefined) return
  const input = shortText(value, 'Deadline', 24)
  const time = Date.parse(input)
  if (!Number.isFinite(time) || time <= now || new Date(time).toISOString() !== input) {
    throw new RuleError('Choose a valid deadline in the future.')
  }
  return input
}

function timeZone(input: unknown): string {
  if (input === undefined) return DEFAULT_TIME_ZONE
  if (typeof input === 'string' && /^[A-Za-z][A-Za-z0-9_+/-]{0,99}$/.test(input)) {
    try {
      return new Intl.DateTimeFormat('en', { timeZone: input }).resolvedOptions().timeZone
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
  }
  throw new RuleError('Choose a valid IANA time zone.')
}

export function newChain(body: unknown, secret: string, now: number): Chain {
  const input = record(body)
  return {
    id: `gc-${secret.slice(0, 24)}`,
    title: shortText(input.title, 'Chain name', 70),
    ceiling: amount(input.ceiling, 1_000_000),
    format: choice(input.format, formats, 'gift format'),
    deadline: deadline(input.deadline, now),
    timeZone: timeZone(input.timeZone),
    status: 'open',
    links: [{
      id: randomUUID(), secret, name: shortText(input.name, 'Display name', 32),
      wish: shortText(input.wish, 'Wish', 280),
    }],
    receipts: [], history: [],
    version: 1,
  }
}

export const demoPeople = ['June', 'Maya', 'Leo', 'Priya', 'Sam']
export function seedDemo(): Chain {
  const wishes = [
    'A song that sounds like the first snowfall.',
    'A tiny poem about your favorite winter ritual.',
    'A photo of something that made you smile today.',
    'A recipe for your favorite cozy drink.',
    'A little playlist for a slow winter morning.',
  ]
  const links = demoPeople.map((name, index) => ({
    name, id: `demo-${index}`, secret: '', wish: wishes[index], demoConfirm: true,
  }))
  return {
    id: 'demo', title: 'The Holiday Demo', ceiling: 0, format: 'digital', status: 'open', links,
    receipts: links.slice(0, -1).map((link, index) => ({
      to: link.id, sender: links[index + 1].id,
      gift: {
        id: `demo-gift-${index}`, from: links[index + 1].name, kind: 'note', amount: 0,
        format: 'digital', message: 'A little something for your winter wish!',
      },
    })),
    history: [], version: 1,
  }
}

const active = (chain: Chain) => chain.links.filter((link) => !link.skipped)
const tail = (chain: Chain) => active(chain).at(-1)!
const pastDeadline = (chain: Chain, now: number) => !!chain.deadline && Date.parse(chain.deadline) <= now

function finish(chain: Chain, event?: Omit<ChainEvent, 'version'>) {
  chain.version++
  if (event) chain.event = { ...event, version: chain.version }
}

function log(chain: Chain, type: RingEvent['type'], now: number, sender: string, recipient: string) {
  const seat = (id: string) => {
    const index = chain.links.findIndex((link) => link.id === id)
    return index === -1 ? chain.links.length : index
  }
  const history = chain.history ??= []
  const from = seat(sender)
  const fromName = chain.links[from]?.name ?? chain.pending?.giver.name
  history.push({ type, at: now, from, to: seat(recipient), fromName })
  // Bound retries from holds, rejections, and abandoned spots.
  if (history.length > 800) history.shift()
}

function received(chain: Chain, delivery: Delivery, now: number) {
  log(chain, 'confirmed', now, delivery.sender, delivery.to)
  chain.receipts.push({ ...delivery, autoAt: undefined })
  if (chain.receipts.length > MAX_LINKS * 2) chain.receipts.shift()
  const recipient = tail(chain)
  if (chain.status === 'closed') {
    chain.status = 'complete'
    chain.completedAt = now
    chain.closing = undefined
    finish(chain, { type: 'completed', name: recipient.name })
  } else if (chain.pending) {
    chain.pending.delivery = undefined
    chain.pending.unlocked = true
    chain.pending.until = now + HOLD_MS
    finish(chain, { type: 'confirmed', name: recipient.name })
  }
}

export function settle(chain: Chain, now: number): boolean {
  const pending = chain.pending
  if (chain.closing?.autoAt && chain.closing.autoAt <= now) {
    received(chain, chain.closing, chain.closing.autoAt)
    return true
  }
  if (!pending) return false
  if (pending.delivery?.autoAt && pending.delivery.autoAt <= now && pending.delivery.autoAt < pending.until) {
    received(chain, pending.delivery, pending.delivery.autoAt)
    if (chain.pending!.until <= now) chain.pending = undefined
    return true
  }
  if (pending.until <= now) {
    chain.pending = undefined
    finish(chain)
    return true
  }
  return false
}

export function nextWake(chain: Chain, now: number) {
  const dates = [chain.pending?.until, chain.pending?.delivery?.autoAt, chain.closing?.autoAt]
  if (chain.status === 'open' && !pastDeadline(chain, now) && chain.deadline) dates.push(Date.parse(chain.deadline))
  return Math.min(...dates.filter((date): date is number => date !== undefined))
}

function gift(input: unknown, chain: Chain, person: Person): Gift {
  const body = record(input)
  const kind = choice(body.kind, giftKinds, 'gift type')
  const format = choice(body.format, ['digital', 'handmade', 'store-bought'], 'gift format')
  if (chain.format !== 'any' && chain.format !== format) throw new RuleError('Choose the gift format set by the host.')
  let url: string | undefined
  if (kind === 'link' || kind === 'photo') {
    const value = shortText(body.url, 'Gift URL', 1000)
    try {
      const parsed = new URL(value)
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error()
      url = parsed.href
    } catch {
      throw new RuleError('Use a valid http or https gift URL without embedded credentials.')
    }
  }
  return {
    id: randomUUID(), from: person.name, kind, format, url,
    amount: amount(body.amount, chain.ceiling), message: shortText(body.message, 'Gift message', 600),
  }
}

function insist(condition: unknown, message: string, status = 409): asserts condition {
  if (!condition) throw new RuleError(message, status)
}

export function transition(chain: Chain, body: unknown, secret: string, now: number) {
  const input = record(body)
  const recipient = tail(chain)
  const host = chain.links[0]
  const isHost = host.secret === secret
  const pending = chain.pending
  const isGiver = pending?.giver.secret === secret
  const link = chain.links.find((person) => person.secret === secret)
  const checkTail = () => insist(input.linkId === recipient.id, 'The current wish has changed. Check the latest wish.')
  const checkSlot = () => insist(input.slotId === pending?.giver.id, 'Your hold has changed. Check your current status.')

  switch (input.type) {
    case 'claim': {
      checkTail()
      if (isGiver) return
      insist(chain.status === 'open' && !pastDeadline(chain, now), 'This chain is no longer accepting claims.')
      insist(!link, 'You have already joined this chain.')
      insist(!pending, 'Someone already holds the next spot.')
      insist(chain.links.length < MAX_LINKS, 'This chain has reached its participant limit.')
      const giver = {
        id: randomUUID(), name: shortText(input.name, 'Display name', 32), secret,
        demoConfirm: chain.id === 'demo',
      }
      chain.pending = { giver, to: recipient.id, until: now + HOLD_MS }
      log(chain, 'claim', now, giver.id, recipient.id)
      break
    }
    case 'send': {
      checkTail()
      if (chain.status === 'closed') {
        insist(isHost, 'Only the host can send the closing gift.', 403)
        insist(!chain.closing, 'The closing gift is awaiting confirmation.')
        chain.closing = { to: recipient.id, sender: host.id, gift: gift(input.gift, chain, host) }
        chain.closingRejection = undefined
        log(chain, 'sent', now, host.id, recipient.id)
        break
      }
      insist(isGiver && pending, 'Claim the next spot before sending a gift.', 403)
      checkSlot()
      insist(!pending.unlocked && !pending.delivery, 'This spot already has a gift.')
      pending.delivery = {
        to: recipient.id, sender: pending.giver.id, gift: gift(input.gift, chain, pending.giver),
        autoAt: recipient.demoConfirm ? now + DEMO_CONFIRM_MS : undefined,
      }
      pending.rejection = undefined
      log(chain, 'sent', now, pending.giver.id, recipient.id)
      break
    }
    case 'confirm':
    case 'reject': {
      insist(recipient.secret === secret, 'Only the recipient can review this gift.', 403)
      const delivery = chain.status === 'closed' ? chain.closing : pending?.delivery
      insist(delivery && input.giftId === delivery.gift.id, 'This gift is no longer awaiting review.')
      if (input.type === 'confirm') {
        received(chain, delivery, now)
        return
      }
      const reason = shortText(input.reason, 'Rejection reason', 280)
      if (chain.status === 'closed') {
        chain.closing = undefined
        chain.closingRejection = reason
      } else if (pending) {
        pending.delivery = undefined
        pending.rejection = reason
      }
      break
    }
    case 'wish': {
      insist(isGiver && pending?.unlocked, 'Your wish unlocks after the recipient confirms your gift.', 403)
      checkSlot()
      const wish = shortText(input.wish, 'Wish', 280)
      chain.links.push({ ...pending.giver, wish })
      chain.pending = undefined
      log(chain, 'wish', now, pending.giver.id, recipient.id)
      break
    }
    case 'release': {
      insist(isGiver, 'Only the current giver can release this spot.', 403)
      checkSlot()
      insist(!pending?.unlocked, 'This gift is already confirmed. Post your wish before your hold ends.')
      chain.pending = undefined
      break
    }
    case 'finish-demo': {
      insist(chain.id === 'demo' && chain.status === 'open', 'The demo is already closing.')
      insist(link && !pending, 'Join the demo and wait for the current spot to finish before closing it.', 403)
      chain.status = 'closed'
      chain.closing = {
        to: recipient.id, sender: host.id, autoAt: now + DEMO_CONFIRM_MS,
        gift: { id: randomUUID(), from: host.name, kind: 'note', amount: 0, format: 'digital',
          message: 'A little something to close the holiday ring!' },
      }
      log(chain, 'sent', now, host.id, recipient.id)
      break
    }
    case 'close': {
      insist(isHost, 'Only the host can close the chain.', 403)
      insist(chain.id !== 'demo' && chain.status === 'open', 'This chain cannot be closed.')
      chain.pending = undefined
      if (recipient.id === host.id) {
        chain.status = 'complete'
        chain.completedAt = now
        finish(chain, { type: 'completed', name: host.name })
        return
      }
      chain.status = 'closed'
      break
    }
    case 'skip': {
      insist(isHost, 'Only the host can skip the current recipient.', 403)
      checkTail()
      insist(chain.status !== 'complete' && recipient.id !== host.id, 'There is no recipient to skip.')
      insist(!pending?.unlocked, 'The recipient already confirmed the gift. Give the next person time to post their wish.')
      recipient.skipped = true
      chain.pending = undefined
      chain.closing = undefined
      chain.closingRejection = undefined
      if (chain.status === 'closed' && tail(chain).id === host.id) {
        chain.status = 'complete'
        chain.completedAt = now
        finish(chain, { type: 'completed', name: host.name })
        return
      }
      break
    }
    default:
      throw new RuleError('Unknown chain action.')
  }
  finish(chain)
}

export function view(chain: Chain, now: number, secret?: string): ChainView {
  const recipient = tail(chain)
  const pending = chain.pending
  const host = chain.links[0]
  const isHost = !!secret && secret === host.secret
  const member = secret ? chain.links.find((link) => link.secret === secret) : undefined
  const giver = secret && pending?.giver.secret === secret ? pending.giver : undefined
  const person = member ?? giver
  const isRecipient = !!secret && recipient.secret === secret
  const deadlinePassed = pastDeadline(chain, now)
  const links = chain.links.map((link): PublicLink => ({
    id: link.id, name: link.name,
    state: link.skipped ? 'skipped'
      : link.id === recipient.id && chain.status !== 'complete' && !pending?.unlocked ? 'current' : 'confirmed',
  }))
  return {
    id: chain.id, title: chain.title, host: host.name, ceiling: chain.ceiling,
    format: chain.format, deadline: chain.deadline, deadlinePassed, status: chain.status,
    version: chain.version, event: chain.event, links,
    history: chain.status === 'complete' ? chain.history : undefined,
    current: { ...links.find((link) => link.id === recipient.id)!, wish: recipient.wish },
    spot: chain.status !== 'open' ? 'unavailable'
      : pending?.unlocked ? 'unlocked' : pending?.delivery ? 'sent' : pending ? 'claimed'
      : deadlinePassed ? 'unavailable' : 'available',
    holdUntil: pending?.until,
    you: person ? {
      name: person.name, host: isHost, linked: !!member && !member.skipped, current: isRecipient,
      slotId: giver?.id,
      stage: giver ? pending?.unlocked ? 'unlocked' : pending?.delivery ? 'sent' : 'claimed'
        : isHost && chain.status === 'closed' ? chain.closing ? 'closing-sent' : 'closing' : 'none',
      incoming: isRecipient ? (chain.status === 'closed' ? chain.closing : pending?.delivery)?.gift : undefined,
      rejection: giver ? pending?.rejection : isHost ? chain.closingRejection : undefined,
    } : undefined,
  }
}
