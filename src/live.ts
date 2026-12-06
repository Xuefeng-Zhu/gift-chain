import { useCallback, useEffect, useRef, useState } from 'react'
import type { Action, ChainEvent, ChainView, LiveMessage, Reaction } from './protocol.ts'

const validKey = (key: string | null): key is string => !!key && /^[a-f0-9]{64}$/.test(key)
const keyName = (id: string) => `gift-chain:${id}`

export function makeKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function remember(id: string, key: string) {
  try {
    localStorage.setItem(keyName(id), key)
    return true
  } catch {
    return false
  }
}

function savedKey(id: string) {
  try {
    const key = localStorage.getItem(keyName(id))
    if (validKey(key)) return key
  } catch {
    // The private recovery link is still available when storage is disabled.
  }
  return undefined
}

export const recoverKey = () => {
  const key = new URLSearchParams(location.hash.slice(1)).get('rejoin')
  return validKey(key) ? key : undefined
}

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function api(path: string, key?: string, input?: unknown, signal?: AbortSignal): Promise<ChainView> {
  const headers = new Headers()
  if (key) headers.set('Authorization', `Bearer ${key}`)
  if (input !== undefined) headers.set('Content-Type', 'application/json')
  const response = await fetch(path, {
    method: input === undefined ? 'GET' : 'POST',
    headers, body: input === undefined ? undefined : JSON.stringify(input), cache: 'no-store', signal,
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error
    throw new ApiError('Could not reach Gift Chain. Check your connection and try again.', 0)
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(data?.error ?? 'The server is temporarily unavailable. Please try again.', response.status)
  }
  return response.json().catch(() => {
    throw new ApiError('Gift Chain sent an unexpected response. Please try again.', 502)
  })
}

export function useChain(id: string, preview = false) {
  const [key, setKey] = useState(() => preview ? undefined : recoverKey() ?? savedKey(id))
  const keyRef = useRef(key)
  const [chain, setChain] = useState<ChainView>()
  const [presence, setPresence] = useState({ watching: 0, names: [] as string[] })
  const [transit, setTransit] = useState<Extract<LiveMessage, { type: 'transit' }>>()
  const [reactions, setReactions] = useState<{ id: number; reaction: Reaction }[]>([])
  const reactionId = useRef(0)
  const socketRef = useRef<WebSocket | undefined>(undefined)
  const [connected, setConnected] = useState(false)
  const [loadError, setLoadError] = useState<'missing' | 'unavailable'>()
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState<ChainEvent>()
  const seenEvent = useRef<number | undefined>(undefined)
  const path = `/api/chains/${id}`

  const apply = useCallback((next: ChainView) => {
    setChain((current) => current && (current.version > next.version ||
      (current.version === next.version && current.deadlinePassed && !next.deadlinePassed)) ? current : next)
    setLoadError(undefined)
  }, [])

  useEffect(() => {
    if (!chain) return
    const event = chain.event
    if (event && seenEvent.current !== undefined && event.version > seenEvent.current && !preview) {
      setNotice(event)
    }
    seenEvent.current = Math.max(seenEvent.current ?? 0, event?.version ?? 0)
  }, [chain, preview])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (preview || !key || recoverKey() !== key) return
    if (remember(id, key)) history.replaceState(history.state, '', location.pathname + location.search)
  }, [id, key, preview])

  useEffect(() => {
    let active = true
    let online = false
    let permanentError = false
    let failures = 0
    let socket: WebSocket | undefined
    let transitTimer: ReturnType<typeof setTimeout> | undefined
    const reactionTimers = new Set<ReturnType<typeof setTimeout>>()
    let retry: ReturnType<typeof setTimeout> | undefined
    const abort = new AbortController()
    const refresh = async () => {
      try {
        const next = await api(path, key, undefined, abort.signal)
        if (active && keyRef.current === key) apply(next)
      } catch (error) {
        if (!active || keyRef.current !== key || online) return
        permanentError = error instanceof ApiError && error.status === 404
        setLoadError(permanentError ? 'missing' : 'unavailable')
      }
    }

    const connect = () => {
      if (!active || permanentError) return
      const url = new URL(`${path}/live`, location.origin)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const live = new WebSocket(url)
      socket = live
      socketRef.current = live
      live.onopen = () => live.send(JSON.stringify({ type: 'subscribe', token: key }))
      live.onmessage = ({ data }) => {
        if (!active || keyRef.current !== key) return
        const message = JSON.parse(data) as LiveMessage
        if (message.type === 'snapshot') {
          online = true
          failures = 0
          setConnected(true)
          apply(message.chain)
        }
        if (message.type === 'snapshot' || message.type === 'presence') {
          setPresence({ watching: message.watching, names: message.names })
        } else if (message.type === 'transit') {
          clearTimeout(transitTimer)
          setTransit(message)
          transitTimer = setTimeout(() => setTransit(undefined), 2600)
        } else if (message.type === 'reaction') {
          const id = ++reactionId.current
          setReactions((items) => [...items.slice(-11), { id, reaction: message.reaction }])
          const timer = setTimeout(() => {
            reactionTimers.delete(timer)
            setReactions((items) => items.filter((item) => item.id !== id))
          }, 1750)
          reactionTimers.add(timer)
        }
      }
      live.onclose = () => {
        if (!active) return
        online = false
        setConnected(false)
        const delay = Math.min(600 * 2 ** failures++, 15_000) + Math.random() * 300
        retry = setTimeout(() => { if (!permanentError) connect() }, delay)
      }
    }

    void refresh()
    connect()
    const poll = setInterval(() => { if (!online && !permanentError) void refresh() }, 10_000)
    return () => {
      active = false
      setConnected(false)
      socketRef.current = undefined
      setTransit(undefined)
      setReactions([])
      clearTimeout(transitTimer)
      for (const timer of reactionTimers) clearTimeout(timer)
      abort.abort()
      clearTimeout(retry)
      clearInterval(poll)
      if (socket) {
        socket.onopen = socket.readyState === WebSocket.CONNECTING ? () => socket?.close() : null
        if (socket.readyState === WebSocket.OPEN) socket.close()
      }
    }
  }, [apply, attempt, key, path])

  function retry() {
    setLoadError(undefined)
    setAttempt((value) => value + 1)
  }

  async function act(action: Action) {
    let secret = keyRef.current
    if (!secret && action.type === 'claim') {
      secret = makeKey()
      remember(id, secret)
      keyRef.current = secret
      setKey(secret)
    }
    if (!secret) throw new Error('Open your private rejoin link to continue.')
    const next = await api(`${path}/actions`, secret, action)
    apply(next)
    return next
  }

  function react(reaction: Reaction) {
    const socket = socketRef.current
    if (connected && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'reaction', reaction }))
  }

  return { chain, ...presence, transit, reactions, react, connected, loadError, notice, key, act, retry }
}

export function chainUrl(id: string, key?: string) {
  return `${location.origin}/chain/${id}${key ? `#rejoin=${key}` : ''}`
}

export async function copyText(value: string) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(value)
  const node = document.createElement('textarea')
  node.value = value
  node.setAttribute('readonly', '')
  node.style.position = 'fixed'
  node.style.opacity = '0'
  document.body.append(node)
  node.select()
  const copied = document.execCommand('copy')
  node.remove()
  if (!copied) throw new Error('Clipboard access is unavailable.')
}
