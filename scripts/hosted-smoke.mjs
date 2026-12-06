// Run with node scripts/hosted-smoke.mjs after installing Playwright and Chromium.
// PLAYWRIGHT_MODULE and CHROMIUM_EXECUTABLE can point to existing installations.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? 'playwright')
const origin = 'https://gift-chain-unwrapped.netlify.app'
const output = fileURLToPath(new URL('../screenshots/', import.meta.url))
const title = 'Winter wish exchange'
const names = ['Juniper', 'Rowan', 'Sam']
const viewport = { width: 760, height: 850 }
const timeout = 18_000
const results = []
const diagnostics = new Set()
const begin = performance.now()
const caption = 'netlify server: one realtime ring, websocket presence + gifts in transit, state in netlify blobs, keepsake png rendered on the server'
let chainUrl
let apiPath

const button = (page, name) => page.getByRole('button', { name, exact: true })
const visible = (locator, limit = timeout) => locator.waitFor({ state: 'visible', timeout: limit })
const exact = (page, value) => page.getByText(value, { exact: true })
const shot = (page, name) => page.screenshot({ path: output + 'prod-' + name + '.png', caret: 'hide' })

async function check(label, test) {
  const start = performance.now()
  let status = 'PASS'
  let detail
  try {
    detail = await test()
  } catch (error) {
    status = 'FAIL'
    detail = error.message.split('\n').filter(Boolean).slice(0, 3).join(' ')
    process.exitCode = 1
  }
  results.push({ label, status })
  console.log(`${status} ${label} (${((performance.now() - start) / 1000).toFixed(2)}s)${detail ? ` — ${detail}` : ''}`)
  return status === 'PASS'
}

function requireChain() {
  assert(chainUrl, 'Blocked: chain creation failed')
}

async function openPage(browser, size = viewport) {
  const context = await browser.newContext({ viewport: size })
  const page = await context.newPage()
  page.setDefaultTimeout(timeout)
  const frames = []
  page.on('pageerror', (error) => diagnostics.add(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') diagnostics.add(message.text())
  })
  page.on('websocket', (socket) => {
    if (!/^\/api\/chains\/[^/]+\/live$/.test(new URL(socket.url()).pathname)) return
    assert.equal(new URL(socket.url()).origin, origin.replace('https:', 'wss:'))
    socket.on('socketerror', (error) => diagnostics.add('WebSocket: ' + error))
    socket.on('framereceived', ({ payload }) => {
      frames.push(JSON.parse(payload))
    })
  })
  return { page, frames }
}

async function act(page, control, action) {
  const responsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === apiPath + '/actions' &&
    response.request().method() === 'POST' && response.request().postDataJSON().type === action)
  const [response] = await Promise.all([responsePromise, button(page, control).click()])
  const body = await response.json()
  assert(response.ok(), `${action}: HTTP ${response.status()} — ${body.error}`)
  return body
}

async function claim(page, name) {
  await page.getByLabel('Your display name').fill(name)
  await act(page, 'Claim the next spot', 'claim')
}

async function send(page, message, closing = false) {
  await page.getByRole('textbox', { name: /^Message to / }).fill(message)
  return act(page, closing ? 'Send closing gift' : 'Send gift', 'send')
}

async function wish(page, idea) {
  await page.getByLabel('Your wish').fill(idea)
  await act(page, 'Post my wish', 'wish')
}

async function presence(viewers, expectedNames) {
  requireChain()
  const count = viewers.length
  await Promise.all(viewers.map(async ({ page, frames }) => {
    await visible(exact(page, `${count} watching`), 4500)
    await page.waitForFunction((names) => {
      const row = document.querySelector('.presence-row')?.textContent ?? ''
      return names.every((name) => row.includes(name))
    }, expectedNames, { timeout: 4500 })
    assert(frames.some((frame) => ['snapshot', 'presence'].includes(frame.type) &&
      frame.watching === count && expectedNames.every((name) => frame.names.includes(name))),
    `No matching WSS presence frame for ${count} watchers`)
  }))
}

async function composite(browser, hostImage, friendImage) {
  const page = await browser.newPage()
  try {
    const png = await page.evaluate(async ({ images, caption }) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1600
      canvas.height = 1000
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#efe5d5'
      ctx.fillRect(0, 0, 1600, 1000)

      for (const [index, bytes] of images.entries()) {
        const x = 32 + index * 778
        const image = new Image()
        image.src = 'data:image/png;base64,' + bytes
        await image.decode()
        ctx.fillStyle = '#cfb8a5'
        ctx.fillRect(x + 5, 72, 758, 850)
        ctx.drawImage(image, x, 66)
        ctx.strokeStyle = '#bb9d88'
        ctx.strokeRect(x, 66, 758, 850)
        ctx.fillStyle = '#831f2e'
        ctx.font = '22px Georgia'
        ctx.fillText(index ? 'Friend · gift sent' : 'Host · gift received', x + 4, 48)
      }

      ctx.fillStyle = '#891d30'
      ctx.beginPath()
      for (const [index, [x, y]] of [[27, 933], [1574, 929], [1563, 951], [1578, 975],
        [26, 978], [39, 956]].entries()) {
        if (index === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#fff8ec'
      ctx.font = '22px Georgia'
      ctx.textAlign = 'center'
      ctx.fillText(caption, 800, 961)
      return canvas.toDataURL().split(',')[1]
    }, { images: [hostImage, friendImage].map((image) => image.toString('base64')), caption })
    await writeFile(output + 'submission-primitive.png', Buffer.from(png, 'base64'))
  } finally {
    await page.close()
  }
}

async function pngCheck(request, name, expectedHeight) {
  requireChain()
  const response = await request.get(origin + apiPath + '/' + name + '.png')
  assert.equal(response.status(), 200)
  assert.match(response.headers()['content-type'] ?? '', /^image\/png(?:;|$)/i)
  const bytes = await response.body()
  assert(bytes.length >= 1024 && bytes.length <= 5_000_000, `Unexpected PNG size: ${bytes.length} bytes`)
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(bytes.subarray(12, 16).toString(), 'IHDR')
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1200, expectedHeight])
  return `1200×${expectedHeight}, ${bytes.length.toLocaleString('en-US')} bytes`
}

async function mobile(page, stage, screenshot = true) {
  const width = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    outside: Array.from(document.querySelectorAll('main, section, h1, h2, button, input, textarea, svg'))
      .filter((node) => {
        const rect = node.getBoundingClientRect()
        return rect.width && (rect.left < -1 || rect.right > innerWidth + 1)
      }).map((node) => node.tagName + '.' + (node.getAttribute('class') ?? '')).slice(0, 8),
  }))
  if (screenshot) await shot(page, '390-' + stage)
  assert.equal(width.viewport, 390)
  assert(width.document <= 390 && width.body <= 390 && !width.outside.length, JSON.stringify(width))
}

await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true, args: ['--disable-quic'], executablePath: process.env.CHROMIUM_EXECUTABLE })
try {
  const host = await openPage(browser)
  const first = await openPage(browser)
  const second = await openPage(browser)
  const h = host.page
  const f = first.page
  const s = second.page

  await check('Create a digital chain with a $25 ceiling', async () => {
    assert.equal((await h.goto(origin + '/create')).status(), 200)
    await visible(h.getByRole('heading', { name: 'Start a chain' }))
    await h.getByLabel('Chain name').fill(title)
    await h.getByLabel('Your display name').fill(names[0])
    await h.getByLabel('Your first wish').fill('A recipe for cozy cocoa.')
    await h.getByRole('radio', { name: 'Digital', exact: true }).check()
    await button(h, '$25').click()
    const [response] = await Promise.all([
      h.waitForResponse((res) => res.url() === origin + '/api/chains' && res.request().method() === 'POST'),
      button(h, 'Open my chain').click(),
    ])
    assert.equal(response.status(), 201, 'Chain create response')
    await h.waitForURL(/\/chain\/[^/#]+(?:#.*)?$/)
    const id = new URL(h.url()).pathname.split('/').at(-1)
    apiPath = '/api/chains/' + id
    const share = await h.getByLabel('Public share link', { exact: true }).inputValue()
    assert.equal(share, origin + '/chain/' + id)
    chainUrl = share
    console.log('Chain URL ' + chainUrl)
    const read = await h.request.get(origin + apiPath)
    assert.equal(read.status(), 200)
    const chain = await read.json()
    assert.equal(chain.format, 'digital')
    assert.equal(chain.ceiling, 2500)
    await visible(h.getByRole('heading', { name: title }))
    await shot(h, 'host-created')
  })

  await check('First friend opens the public share link', async () => {
    requireChain()
    assert.equal((await f.goto(chainUrl)).status(), 200)
    await visible(button(f, 'Claim the next spot'))
  })
  await check('WSS presence and watcher count with two viewers', () => presence([host, first], [names[0], 'guest']))

  await check('First friend claims the next spot', async () => {
    requireChain()
    await claim(f, names[1])
  })
  await check('Second friend opens the same share link', async () => {
    requireChain()
    assert.equal((await s.goto(chainUrl)).status(), 200)
    await visible(s.getByRole('heading', { name: title }))
  })
  await check('WSS named presence and watcher count with all three viewers', () => presence([host, first, second], [...names.slice(0, 2), 'guest']))

  let transitVisible = false
  let transitImages
  await check('First gift reaches the host', async () => {
    requireChain()
    await f.evaluate(() => scrollTo(0, 0))
    await send(f, 'Try cocoa with a pinch of cinnamon and a drop of vanilla.')
    const status = `Gift in transit · ${names[1]} to ${names[0]}`
    transitVisible = await Promise.all([h, f].map((page) => visible(exact(page, status), 1400)))
      .then(() => true, () => false)
    await visible(button(h, 'Confirm receipt'))
    await Promise.all([h, f].map((page) => page.evaluate(() => scrollTo(0, 125))))
    transitImages = await Promise.all([shot(h, 'transit-host'), shot(f, 'transit-friend')])
  })
  await check('WSS gift-in-transit broadcast', async () => {
    requireChain()
    assert(transitVisible, 'Transit text did not appear in both host and friend views')
    for (const viewer of [host, first, second]) {
      assert(viewer.frames.some((frame) =>
        frame.type === 'transit' && frame.fromName === names[1] && frame.toName === names[0]),
      'A viewer missed the first gift transit frame')
    }
  })
  await check('Submission composite, 1600×1000', async () => {
    assert(transitImages, 'Blocked: no screenshots of the pending gift')
    await composite(browser, ...transitImages)
  })

  await check('Receipt confirmations and the host closing gift complete a three-person ring', async () => {
    requireChain()
    await act(h, 'Confirm receipt', 'confirm')
    await wish(f, 'A winter walking playlist.')
    await claim(s, names[2])
    await check('WSS presence lists all three participant names after the second claim',
      () => presence([host, first, second], names))
    await send(s, 'Start with a piano instrumental and add your favorite folk song.')
    await act(f, 'Confirm receipt', 'confirm')
    await wish(s, 'A tiny sketch prompt.')
    await button(h, 'Close chain').click()
    await act(h, 'Close chain', 'close')
    await send(h, 'Sketch a teacup holding a little winter forest.', true)
    const complete = await act(s, 'Confirm receipt', 'confirm')
    assert.equal(complete.status, 'complete')
    assert.equal(complete.links.length, 3)
    await Promise.all([h, f, s].map((page) => visible(exact(page, 'Full circle!'))))
    await shot(h, 'closed')
  })

  await check('Closed ring survives reload and a clean HTTP read', async () => {
    requireChain()
    const response = await browser.newContext()
    try {
      const read = await response.request.get(origin + apiPath, { headers: { 'Cache-Control': 'no-cache' } })
      assert.equal(read.status(), 200)
      const chain = await read.json()
      assert.equal(chain.status, 'complete')
      assert.deepEqual(chain.links.map(({ name }) => name), names)
      assert.equal(chain.history.filter(({ type }) => type === 'confirmed').length, 3)
    } finally {
      await response.close()
    }
    assert.equal((await h.reload()).status(), 200)
    await visible(exact(h, 'Full circle!'))
    await visible(exact(h, 'The final gift was confirmed. 3 people made this ring together.'))
    await shot(h, 'reloaded')
  })

  await check('Replay advances, supports scrubbing, and returns to the completed ring', async () => {
    requireChain()
    await button(h, 'Replay the ring').click()
    const progress = h.getByRole('slider', { name: 'Replay progress' })
    await visible(progress)
    await h.waitForFunction(() => Number(document.querySelector('[aria-label="Replay progress"]')?.value) > 0)
    await progress.press('Home')
    assert.equal(await progress.inputValue(), '0')
    await visible(exact(h, 'Rowan claimed the next spot.'))
    await shot(h, 'replay')
    await button(h, 'Skip replay').click()
    await visible(button(h, 'Replay the ring'))
    assert.equal(await progress.count(), 0)
  })

  await check('Keepsake PNG', () => pngCheck(h.request, 'keepsake', 1500))
  await check('Open Graph PNG', () => pngCheck(h.request, 'og', 630))
  await check('Server HTML Open Graph and Twitter images point to production', async () => {
    requireChain()
    const response = await h.request.get(chainUrl)
    assert.equal(response.status(), 200)
    const html = await response.text()
    const values = await h.evaluate((source) => {
      const doc = new DOMParser().parseFromString(source, 'text/html')
      return ['meta[property="og:image"]', 'meta[name="twitter:image"]'].map((selector) =>
        Array.from(doc.querySelectorAll(selector), (tag) => tag.content))
    }, html)
    const image = origin + apiPath + '/og.png'
    assert.deepEqual(values, [[image], [image]])
    return image
  })

  await check('No horizontal overflow at 390 px', async () => {
    const { page } = await openPage(browser, { width: 390, height: 844 })
    await page.goto(origin + '/create')
    await visible(page.getByRole('heading', { name: 'Start a chain' }))
    await mobile(page, 'create')
    requireChain()
    await page.goto(chainUrl)
    await visible(page.getByRole('heading', { name: title }))
    await mobile(page, 'chain')
    await button(page, 'Replay the ring').click()
    await visible(page.getByRole('slider', { name: 'Replay progress' }))
    await mobile(page, 'replay')
  })

  console.log(`${results.filter(({ status }) => status === 'PASS').length}/${results.length} passed in ${((performance.now() - begin) / 1000).toFixed(2)}s`)
  if (diagnostics.size) console.log('Browser diagnostics\n' + [...diagnostics].join('\n'))
} finally {
  await browser.close()
}
