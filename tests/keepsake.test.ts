import { expect, it } from 'vitest'
import { newChain, transition } from '../netlify/server/chain.ts'
import { artworkDate } from '../netlify/server/keepsake.ts'

it('records when the ring completes and formats it in the host timezone', () => {
  const host = 'a'.repeat(64)
  const settings = { title: 'Winter Wishes', name: 'Juniper', ceiling: 0, wish: 'A winter note', format: 'digital' }
  const time = Date.parse('2026-12-06T05:00:00Z')
  const chain = newChain({ ...settings, timeZone: 'America/Los_Angeles' }, host, time - 1)
  transition(chain, { type: 'close' }, host, time)
  expect(chain.completedAt).toBe(time)
  expect(artworkDate(chain)).toBe('5 December 2026')
  expect(artworkDate({ ...chain, timeZone: 'Asia/Tokyo' })).toBe('6 December 2026')
  expect(artworkDate({ ...chain, timeZone: undefined })).toBe('5 December 2026')
  expect(artworkDate({
    ...chain, completedAt: undefined, timeZone: undefined, history: [{ type: 'confirmed', at: time, from: 0, to: 1 }],
  })).toBe('5 December 2026')
  expect(newChain(settings, host, time).timeZone).toBe('America/Los_Angeles')
  for (const timeZone of ['Mars/Olympus', '+03:00', '', 42]) {
    expect(() => newChain({ ...settings, timeZone }, host, time)).toThrow('valid IANA time zone')
  }
})
