import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getContext } from '@netlify/server'
import { WebSocket, WebSocketServer } from 'ws'
import type { LiveMessage } from '../../src/protocol.ts'
import { parseToken, RuleError, secretHash, view } from './chain.ts'
import type { Chain } from './chain.ts'
import { ChainService } from './service.ts'
import type { ChainStore } from './storage.ts'

const route = /^\/api\/chains\/(demo|gc-[a-f0-9]{24})(?:\/(actions|live))?\/?$/
const spaRoute = /^\/(?:create|chain\/[^/]+)\/?$/
const MAX_BODY = 8192
const WINDOW = 60_000

type Viewer = { secret?: string; socket: WebSocket }

function address(req: IncomingMessage) {
  const fallback = req.socket.remoteAddress ?? 'local'
  try {
    return getContext().ip || fallback
  } catch {
    return fallback
  }
}

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

function token(req: IncomingMessage, required = true) {
  const value = req.headers.authorization
  if (!required && !value) return undefined
  return parseToken(value?.startsWith('Bearer ') ? value.slice(7) : null)
}

async function body(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new RuleError('Send an application/json request.', 415)
  }
  if (Number(req.headers['content-length']) > MAX_BODY) throw new RuleError('The request is too large.', 413)
  let size = 0
  const pieces: Buffer[] = []
  for await (const piece of req.iterator({ destroyOnReturn: false })) {
    size += piece.length
    if (size > MAX_BODY) {
      req.resume()
      throw new RuleError('The request is too large.', 413)
    }
    pieces.push(piece)
  }
  try {
    return JSON.parse(Buffer.concat(pieces).toString()) as unknown
  } catch {
    throw new RuleError('The request contains invalid JSON.')
  }
}

function send(socket: WebSocket, payload: LiveMessage) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 512 * 1024) {
    socket.terminate()
    return
  }
  socket.send(JSON.stringify(payload))
}

export function createApp(store: ChainStore, devShell?: URL) {
  const rooms = new Map<string, Set<Viewer>>()
  const connections = new Map<string, number>()
  const rates = new Map<string, { count: number; expires: number }>()
  const alive = new WeakSet<WebSocket>()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 })
  const service = new ChainService(store, (chain) => {
    const room = rooms.get(chain.id)
    if (!room) return
    for (const viewer of room) snapshot(viewer, chain, room.size)
  })

  function snapshot(viewer: Viewer, chain: Chain, watching: number) {
    send(viewer.socket, { type: 'snapshot', chain: view(chain, Date.now(), viewer.secret), watching })
  }

  function presence(room: Set<Viewer>, except?: Viewer) {
    for (const viewer of room) {
      if (viewer !== except) send(viewer.socket, { type: 'presence', watching: room.size })
    }
  }

  function limit(key: string, max: number) {
    const now = Date.now()
    let bucket = rates.get(key)
    if (!bucket || bucket.expires <= now) {
      if (rates.size >= 10_000) throw new RuleError('The server is busy. Try again in a minute.', 429)
      bucket = { count: 0, expires: now + WINDOW }
      rates.set(key, bucket)
    }
    if (bucket.count >= max) throw new RuleError('Too many requests. Try again in a minute.', 429)
    bucket.count++
  }

  const heartbeat = setInterval(() => {
    for (const [key, item] of rates) if (item.expires <= Date.now()) rates.delete(key)
    for (const socket of wss.clients) {
      if (!alive.delete(socket)) socket.terminate()
      else socket.ping()
    }
  }, 25_000)
  heartbeat.unref()

  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname
      const method = req.method
      if (devShell && (method === 'GET' || method === 'HEAD') && spaRoute.test(path)) {
        const html = await readFile(devShell).catch((error: unknown) => {
          if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            throw new RuleError('Run npm run build to generate the Gift Chain frontend, then reload.', 503)
          }
          throw error
        })
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length, 'Cache-Control': 'no-cache',
          'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
        })
        res.end(method === 'HEAD' ? undefined : html)
        return
      }
      const match = path.match(route)
      const ip = secretHash(address(req))
      limit(`http:${ip}`, 150)
      if (method === 'POST' && path === '/api/chains') {
        limit(`create:${ip}`, 12)
        const secret = token(req)!
        const chain = await service.create(await body(req), secret)
        json(res, 201, view(chain, Date.now(), secret))
      } else if (method === 'GET' && match && !match[2]) {
        const secret = token(req, false)
        json(res, 200, view(await service.read(match[1]), Date.now(), secret))
      } else if (method === 'POST' && match?.[2] === 'actions') {
        const secret = token(req)!
        limit(`action:${ip}`, 60)
        limit(`key:${match[1]}:${secret}`, 30)
        const chain = await service.act(match[1], await body(req), secret)
        json(res, 200, view(chain, Date.now(), secret))
      } else {
        throw new RuleError('This endpoint could not be found.', 404)
      }
    } catch (error) {
      if (error instanceof RuleError) {
        if (error.status === 429) res.setHeader('Retry-After', '60')
        json(res, error.status, { error: error.message })
      } else {
        console.error('Gift Chain request failed.', error)
        json(res, 500, { error: 'Something went wrong. Please try again.' })
      }
    }
  })

  server.on('upgrade', (req, socket, head) => {
    const match = req.url?.split('?', 1)[0].match(route)
    const ip = secretHash(address(req))
    if (match?.[2] !== 'live' || wss.clients.size >= 140 || (connections.get(ip) ?? 0) >= 12) {
      socket.end(`HTTP/1.1 ${match?.[2] === 'live' ? '429 Too Many Requests' : '404 Not Found'}\r\nConnection: close\r\n\r\n`)
      return
    }
    try {
      limit(`live:${ip}`, 45)
    } catch {
      socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const id = match[1]
      let room: Set<Viewer> | undefined
      let viewer: Viewer | undefined
      connections.set(ip, (connections.get(ip) ?? 0) + 1)
      alive.add(ws)
      ws.on('pong', () => alive.add(ws))
      ws.on('error', () => ws.terminate())
      const wait = setTimeout(() => ws.close(1008, 'Subscription required'), 5_000)
      ws.once('close', () => {
        clearTimeout(wait)
        const count = (connections.get(ip) ?? 1) - 1
        if (count) connections.set(ip, count)
        else connections.delete(ip)
        if (!room || !viewer) return
        room.delete(viewer)
        if (room.size) presence(room)
        else rooms.delete(id)
      })
      ws.once('message', async (data) => {
        clearTimeout(wait)
        try {
          const input = JSON.parse(data.toString()) as { type?: string; token?: unknown }
          if (input?.type !== 'subscribe' || (input.token !== undefined && typeof input.token !== 'string')) {
            throw new RuleError('Invalid subscription.')
          }
          const secret = input.token === undefined ? undefined : parseToken(input.token)
          await service.read(id, (chain) => {
            if (ws.readyState !== WebSocket.OPEN) return
            viewer = { secret, socket: ws }
            room = rooms.get(id) ?? new Set()
            rooms.set(id, room)
            room.add(viewer)
            snapshot(viewer, chain, room.size)
            presence(room, viewer)
          })
        } catch (error) {
          if (error instanceof RuleError || error instanceof SyntaxError) ws.close(1008, 'Chain unavailable')
          else ws.close(1011, 'Unable to load chain')
        }
      })
    })
  })

  return {
    server,
    start: () => service.start(),
    stop() {
      service.stop()
      clearInterval(heartbeat)
      for (const socket of wss.clients) socket.close(1012, 'Server restarting')
      wss.close()
      server.close()
    },
  }
}
