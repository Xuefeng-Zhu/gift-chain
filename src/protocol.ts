export const formats = ['digital', 'handmade', 'store-bought', 'any'] as const
export const giftKinds = ['note', 'link', 'photo', 'sent'] as const
export const formatLabels = {
  digital: 'Digital', handmade: 'Handmade', 'store-bought': 'Store-bought', any: 'Any format',
} as const

export type Format = (typeof formats)[number]
export type GiftKind = (typeof giftKinds)[number]
export type Status = 'open' | 'closed' | 'complete'
export type GiftInput = {
  kind: GiftKind
  format: Exclude<Format, 'any'>
  amount: number
  message: string
  url?: string
}
export type Gift = GiftInput & { id: string; from: string }
export type PublicLink = {
  id: string
  name: string
  state: 'confirmed' | 'current' | 'skipped'
}
export type ChainEvent = {
  type: 'confirmed' | 'completed'
  name: string
  version: number
}
export type RingEvent = {
  type: 'claim' | 'sent' | 'confirmed' | 'wish'
  at: number
  from: number
  fromName?: string
  to: number
}
export type Reaction = 'snowflake' | 'heart'
export type ChainView = {
  id: string
  title: string
  host: string
  ceiling: number
  format: Format
  deadline?: string
  deadlinePassed: boolean
  status: Status
  links: PublicLink[]
  current: PublicLink & { wish: string }
  spot: 'available' | 'claimed' | 'sent' | 'unlocked' | 'unavailable'
  holdUntil?: number
  event?: ChainEvent
  history?: RingEvent[]
  version: number
  you?: {
    name: string
    host: boolean
    linked: boolean
    current: boolean
    slotId?: string
    stage: 'claimed' | 'sent' | 'unlocked' | 'closing' | 'closing-sent' | 'none'
    rejection?: string
    incoming?: Gift
  }
}
export type LiveMessage =
  | { type: 'snapshot'; chain: ChainView; watching: number; names: string[] }
  | { type: 'presence'; watching: number; names: string[] }
  | { type: 'transit'; event: RingEvent; version: number; fromName: string; toName: string }
  | { type: 'reaction'; reaction: Reaction }
export type CreateInput = {
  title: string
  name: string
  wish: string
  timeZone?: string
  ceiling: number
  format: Format
  deadline?: string
}
export type Action =
  | { type: 'claim'; name: string; linkId: string }
  | { type: 'send'; gift: GiftInput; linkId: string; slotId?: string }
  | { type: 'confirm'; giftId: string }
  | { type: 'reject'; giftId: string; reason: string }
  | { type: 'wish'; wish: string; slotId: string }
  | { type: 'release'; slotId: string }
  | { type: 'close' }
  | { type: 'finish-demo' }
  | { type: 'skip'; linkId: string }

export function money(cents: number) {
  return new Intl.NumberFormat('en-US', {
    currency: 'USD', style: 'currency', minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100)
}
