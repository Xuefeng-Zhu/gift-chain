import { beforeEach, describe, expect, it } from 'vitest'
import { HOLD_MS, newChain, parseToken, seedDemo, settle, transition, view } from '../netlify/server/chain.ts'
import type { Chain } from '../netlify/server/chain.ts'
import type { GiftInput } from '../src/protocol.ts'

const now = Date.parse('2026-12-05T12:00:00.000Z')
const host = parseToken('a'.repeat(64))
const giver = parseToken('b'.repeat(64))
const visitor = parseToken('c'.repeat(64))
const gift: GiftInput = { kind: 'note', format: 'digital', amount: 0, message: 'Here is a short winter poem.' }
const wish = 'A recipe for apple cider.'
const settings = { title: 'Winter Wishes', name: 'Host', ceiling: 1000, wish, format: 'digital' }
let chain: Chain

function claim(person = giver, state = chain, time = now) {
  transition(state, { type: 'claim', name: 'Juniper', linkId: view(state, time).current.id }, person, time)
  return view(state, time, person).you!.slotId!
}

function send(person = giver, state = chain, time = now, input = gift) {
  const { current, you } = view(state, time, person)
  transition(state, { type: 'send', gift: input, linkId: current.id, slotId: you?.slotId }, person, time)
}

function confirm(recipient = host, state = chain, time = now) {
  const giftId = view(state, time, recipient).you!.incoming!.id
  transition(state, { type: 'confirm', giftId }, recipient, time)
}

beforeEach(() => { chain = newChain(settings, host, now) })

describe('Gift Chain rules', () => {
  it('locks the wish until the intended recipient confirms, then lights the link and advances', () => {
    const slotId = claim()
    expect(() => claim(visitor)).toThrow('already holds')
    expect(() => transition(chain, { type: 'wish', wish: 'Hidden wish', slotId }, giver, now)).toThrow('unlocks after')
    send()
    expect(view(chain, now).current.wish).toBe(wish)
    expect(view(chain, now, giver).you?.incoming).toBeUndefined()
    expect(view(chain, now, visitor).you).toBeUndefined()
    expect(view(chain, now, host).you?.incoming?.message).toBe(gift.message)
    expect(() => transition(chain, { type: 'confirm', giftId: view(chain, now, host).you!.incoming!.id }, giver, now)).toThrow('Only the recipient')
    confirm()
    expect(view(chain, now, giver).you?.stage).toBe('unlocked')
    expect(view(chain, now).current.state).toBe('confirmed')
    expect(view(chain, now).current.wish).toBe(wish)
    transition(chain, { type: 'wish', wish: 'A tiny paper star.', slotId }, giver, now)
    expect(view(chain, now).current.wish).toBe('A tiny paper star.')
    expect(view(chain, now).spot).toBe('available')
    expect(() => claim(giver)).toThrow('already joined')
  })

  it('supports rejection and replacement without leaking the reason', () => {
    claim()
    send()
    const incoming = view(chain, now, host).you!.incoming!
    transition(chain, { type: 'reject', giftId: incoming.id, reason: 'Please add the poem.' }, host, now)
    expect(view(chain, now, giver).you).toMatchObject({ stage: 'claimed', rejection: 'Please add the poem.' })
    expect(JSON.stringify(view(chain, now))).not.toContain('Please add the poem.')
    send()
    expect(() => transition(chain, { type: 'confirm', giftId: incoming.id }, host, now)).toThrow('no longer awaiting')
    confirm()
    expect(view(chain, now).event).toMatchObject({ name: 'Host', type: 'confirmed' })
  })

  it('expires holds before or after delivery and protects a new slot from stale actions', () => {
    const previous = claim()
    send()
    expect(settle(chain, now + HOLD_MS - 1)).toBe(false)
    expect(settle(chain, now + HOLD_MS)).toBe(true)
    expect(view(chain, now + HOLD_MS).spot).toBe('available')
    const next = claim(giver, chain, now + HOLD_MS)
    expect(next).not.toBe(previous)
    expect(() => transition(chain, { type: 'release', slotId: previous }, giver, now + HOLD_MS)).toThrow('hold has changed')
    send(giver, chain, now + HOLD_MS)
    confirm(host, chain, now + HOLD_MS + 1)
    expect(settle(chain, now + 2 * HOLD_MS)).toBe(false)
    expect(settle(chain, now + 2 * HOLD_MS + 1)).toBe(true)
    expect(view(chain, now + 2 * HOLD_MS + 1, giver).you).toBeUndefined()
  })

  it('allows only the host to close, with the last recipient required to confirm the final gift', () => {
    const slotId = claim()
    send()
    confirm()
    transition(chain, { type: 'wish', wish: 'A hand-drawn snowflake.', slotId }, giver, now)
    expect(() => transition(chain, { type: 'close' }, giver, now)).toThrow('Only the host')
    transition(chain, { type: 'close' }, host, now)
    expect(() => claim(visitor)).toThrow('no longer accepting')
    expect(() => send(giver)).toThrow('Only the host')
    send(host)
    const giftId = view(chain, now, giver).you!.incoming!.id
    transition(chain, { type: 'reject', giftId, reason: 'Try a snowflake pattern.' }, giver, now)
    expect(view(chain, now, host).you?.stage).toBe('closing')
    send(host)
    expect(view(chain, now).status).toBe('closed')
    expect(chain.completedAt).toBeUndefined()
    confirm(giver, chain, now + 1)
    expect(chain.completedAt).toBe(now + 1)
    expect(view(chain, now + 1)).toMatchObject({ status: 'complete', event: { type: 'completed', name: 'Juniper' } })
    expect(view(chain, now, giver).you?.incoming).toBeUndefined()
    expect(() => send(host)).toThrow('Claim the next spot')
  })

  it('skips a stalled recipient and retries from the previous posted wish', () => {
    const slotId = claim()
    send()
    confirm()
    transition(chain, { type: 'wish', wish: 'A snowflake pattern.', slotId }, giver, now)
    const linkId = view(chain, now).current.id
    claim(visitor)
    send(visitor)
    expect(() => transition(chain, { type: 'skip', linkId }, visitor, now)).toThrow('Only the host')
    transition(chain, { type: 'skip', linkId }, host, now)
    expect(view(chain, now)).toMatchObject({ current: { name: 'Host', wish }, spot: 'available' })
    expect(view(chain, now).links[1].state).toBe('skipped')
    expect(view(chain, now, visitor).you).toBeUndefined()
    transition(chain, { type: 'close' }, host, now)
    expect(view(chain, now).status).toBe('complete')
  })

  it('stops new claims at the deadline while allowing an existing gift to settle', () => {
    chain = newChain({ ...settings, deadline: new Date(now + 1000).toISOString() }, host, now)
    const slotId = claim()
    send(giver, chain, now + 2000)
    confirm(host, chain, now + 2000)
    transition(chain, { type: 'wish', wish: 'A poem', slotId }, giver, now + 2000)
    expect(view(chain, now + 2000).deadlinePassed).toBe(true)
    expect(() => claim(visitor, chain, now + 2000)).toThrow('no longer accepting')
  })

  it('validates cents, format, safe URLs, dates, tokens, and string limits', () => {
    expect(() => parseToken('anything')).toThrow('valid rejoin key')
    expect(() => newChain({ ...settings, deadline: 'tomorrow' }, host, now)).toThrow('valid deadline')
    expect(() => newChain({ ...settings, title: 'a'.repeat(71) }, host, now)).toThrow('70 characters')
    claim()
    expect(() => send(giver, chain, now, { ...gift, amount: 1001 })).toThrow('price ceiling')
    expect(() => send(giver, chain, now, { ...gift, amount: 0.5 })).toThrow('whole cents')
    expect(() => send(giver, chain, now, { ...gift, format: 'handmade' })).toThrow('set by the host')
    expect(() => send(giver, chain, now, { ...gift, kind: 'link', url: 'javascript:alert(1)' })).toThrow('valid http or https')
    expect(() => send(giver, chain, now, { ...gift, kind: 'photo', url: 'https://name:pass@example.org/' })).toThrow('credentials')
  })

  it('seeds five links and grants demo wishes through a server-side simulated receipt', () => {
    chain = seedDemo()
    expect(view(chain, now)).toMatchObject({ status: 'open', format: 'digital', ceiling: 0 })
    expect(view(chain, now).links).toHaveLength(5)
    const slotId = claim()
    send()
    expect(view(chain, now, giver).you?.stage).toBe('sent')
    expect(settle(chain, now + 3_000)).toBe(true)
    transition(chain, { type: 'wish', wish: 'A new demo wish!', slotId }, giver, now + 3_000)
    expect(view(chain, now + 3_000).links).toHaveLength(6)
    expect(() => transition(chain, { type: 'close' }, giver, now)).toThrow('Only the host')
  })
})

it('records ordered replay events and tolerates pre-history chains', () => {
  delete chain.history
  expect(view(chain, now).history).toBeUndefined()
  const slotId = claim()
  send(giver, chain, now + 1)
  confirm(host, chain, now + 2)
  transition(chain, { type: 'wish', wish: 'A tiny paper star.', slotId }, giver, now + 3)
  transition(chain, { type: 'close' }, host, now + 4)
  send(host, chain, now + 5)
  confirm(giver, chain, now + 6)
  expect(view(chain, now + 6).history).toEqual([
    { type: 'claim', at: now, from: 1, to: 0, fromName: 'Juniper' },
    { type: 'sent', at: now + 1, from: 1, to: 0, fromName: 'Juniper' },
    { type: 'confirmed', at: now + 2, from: 1, to: 0, fromName: 'Juniper' },
    { type: 'wish', at: now + 3, from: 1, to: 0, fromName: 'Juniper' },
    { type: 'sent', at: now + 5, from: 0, to: 1, fromName: 'Host' },
    { type: 'confirmed', at: now + 6, from: 0, to: 1, fromName: 'Host' },
  ])
  delete chain.history
  expect(view(chain, now + 6)).toMatchObject({ status: 'complete', history: undefined })
})

it('lets a linked demo participant complete the demo and replay its recorded gifts', () => {
  const demo = seedDemo()
  const slotId = claim(giver, demo)
  send(giver, demo)
  settle(demo, now + 3000)
  transition(demo, { type: 'wish', wish, slotId }, giver, now + 3001)
  transition(demo, { type: 'finish-demo' }, giver, now + 3002)
  expect(view(demo, now + 3002).status).toBe('closed')
  settle(demo, now + 6002)
  expect(view(demo, now + 6002).history?.map((event) => event.type)).toEqual(['claim', 'sent', 'confirmed', 'wish', 'sent', 'confirmed'])
})

it('keeps each historical giver when a released seat is claimed again', () => {
  const slotId = claim()
  transition(chain, { type: 'release', slotId }, giver, now)
  transition(chain, { type: 'claim', name: 'Rowan', linkId: chain.links[0].id }, visitor, now)
  send(visitor)
  confirm()
  transition(chain, { type: 'wish', wish, slotId: view(chain, now, visitor).you!.slotId }, visitor, now)
  transition(chain, { type: 'close' }, host, now)
  send(host)
  confirm(visitor)
  expect(view(chain, now).history?.map(({ from, fromName }) => [from, fromName])).toEqual([
    [1, 'Juniper'], [1, 'Rowan'], [1, 'Rowan'], [1, 'Rowan'], [1, 'Rowan'], [0, 'Host'], [0, 'Host'],
  ])
})
