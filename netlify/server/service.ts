import { newChain, nextWake, RuleError, seedDemo, settle, transition } from './chain.ts'
import type { Chain } from './chain.ts'
import type { RingEvent } from '../../src/protocol.ts'
import type { ChainStore } from './storage.ts'

export class ChainService {
  private queues = new Map<string, Promise<unknown>>()
  private timers = new Map<string, { wake: number; timer: ReturnType<typeof setTimeout> }>()
  private stopped = false
  private store: ChainStore
  private publish: (chain: Chain, transit?: RingEvent) => void

  constructor(store: ChainStore, publish: (chain: Chain, transit?: RingEvent) => void) {
    this.store = store
    this.publish = publish
  }

  async start() {
    if (!await this.store.read('demo')) await this.store.write(seedDemo())
    await this.read('demo')
  }

  async create(body: unknown, secret: string) {
    const id = `gc-${secret.slice(0, 24)}`
    const existing = await this.store.read(id)
    if (existing) return this.checkCreator(existing.chain, secret)
    const chain = newChain(body, secret, Date.now())
    if (await this.store.write(chain)) {
      this.schedule(chain)
      return chain
    }
    const created = await this.store.read(chain.id)
    if (!created) throw new RuleError('Please try creating the chain again.', 503)
    return this.checkCreator(created.chain, secret)
  }

  private checkCreator(chain: Chain, secret: string) {
    if (chain.links[0].secret !== secret) throw new RuleError('Generate a new host key and try again.', 409)
    return chain
  }

  read(id: string, observe?: (chain: Chain) => void) {
    return this.queue(id, async () => {
      const chain = await this.update(id)
      observe?.(chain)
      return chain
    })
  }

  act(id: string, body: unknown, secret: string) {
    return this.queue(id, () => this.update(id, { body, secret }))
  }

  stop() {
    this.stopped = true
    for (const { timer } of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
  }

  private queue<T>(id: string, work: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(id) ?? Promise.resolve()).then(work, work)
    this.queues.set(id, next)
    const clean = () => {
      if (this.queues.get(id) === next) this.queues.delete(id)
    }
    void next.then(clean, clean)
    return next
  }

  private async update(id: string, action?: { body: unknown; secret: string }, notify = false) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const item = await this.store.read(id)
      if (!item) throw new RuleError('This chain could not be found.', 404)
      const { chain, etag } = item
      const version = chain.version
      const now = Date.now()
      settle(chain, now)
      const beforeAction = chain.history?.at(-1)
      let failure: RuleError | undefined
      if (action) {
        try {
          transition(chain, action.body, action.secret, now)
        } catch (error) {
          if (!(error instanceof RuleError)) throw error
          failure = error
        }
      }
      const changed = chain.version !== version
      if (changed && !await this.store.write(chain, etag)) continue
      this.schedule(chain)
      const latest = chain.history?.at(-1)
      const transit = latest !== beforeAction && latest?.type === 'sent' ? latest : undefined
      if (changed || notify) this.publish(chain, transit)
      if (failure) throw failure
      return chain
    }
    throw new RuleError('The chain is busy. Please try again.', 503)
  }

  private schedule(chain: Chain) {
    if (this.stopped) return
    const wake = nextWake(chain, Date.now())
    const previous = this.timers.get(chain.id)
    if (previous && (previous.wake === wake || previous.wake <= Date.now())) return
    if (previous) {
      clearTimeout(previous.timer)
      this.timers.delete(chain.id)
    }
    if (!Number.isFinite(wake)) return

    const run = async () => {
      this.timers.delete(chain.id)
      try {
        await this.queue(chain.id, () => this.update(chain.id, undefined, true))
      } catch (error) {
        console.error('Could not refresh a scheduled chain update.', error)
        if (!this.stopped && !this.timers.has(chain.id)) {
          const retry = setTimeout(run, 5_000)
          retry.unref()
          this.timers.set(chain.id, { wake, timer: retry })
        }
      }
    }
    // Browser deadlines can be farther away than Node's maximum timeout.
    const timer = setTimeout(run, Math.min(Math.max(wake - Date.now(), 0), 2_147_483_647))
    timer.unref()
    this.timers.set(chain.id, { wake, timer })
  }
}
