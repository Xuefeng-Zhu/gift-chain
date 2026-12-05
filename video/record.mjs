// Start the existing local server and Vite with matching GIFT_CHAIN_PORT values.
// Run with DEMO_URL pointing at Vite (default http://127.0.0.1:5173).
// Install Playwright locally with npm install --prefix video/.recording playwright,
// or set PLAYWRIGHT_MODULE to an installed Playwright module. Set
// CHROMIUM_EXECUTABLE if using an existing Chromium binary.
// To re-export an existing take, pass its video/.recording/take-* directory.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const output = fileURLToPath(new URL('.', import.meta.url))
const scratch = join(output, '.recording')
const require = createRequire(import.meta.url)
process.env.LD_LIBRARY_PATH = ['/workspace/tools/chromelibs', process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')

const baseURL = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const size = { width: 1440, height: 900 }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const recordedClips = []
const contexts = []
const positions = new WeakMap()
const now = () => performance.now() / 1000
const button = (page, name) => page.getByRole('button', { name, exact: true })
const waitText = (page, text) => page.getByText(text, { exact: true }).waitFor()
const top = (page) => page.evaluate(() => window.scrollTo(0, 0))

async function open(browser, url, recorded = true) {
  const context = await browser.newContext({
    viewport: size,
    permissions: ['clipboard-read', 'clipboard-write'],
    recordVideo: recorded ? { dir: run, size } : undefined,
  })
  contexts.push(context)
  await context.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const cursor = document.createElement('div')
      cursor.style.cssText = 'position:fixed;z-index:99999;pointer-events:none;left:0;top:0;width:13px;height:13px;border-radius:50%;background:#b82237;border:2px solid #fff9ef;box-shadow:0 1px 4px #60222d70;opacity:0'
      document.body.append(cursor)
      window.addEventListener('mousemove', ({ clientX, clientY }) => {
        cursor.style.opacity = '1'
        cursor.style.transform = `translate(${clientX - 6}px,${clientY - 6}px)`
      })
    })
  })
  const start = now()
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  await page.goto(url)
  await page.evaluate(() => document.fonts.ready)
  return { page, context, start, video: page.video() }
}

async function move(page, x, y) {
  const from = positions.get(page) ?? { x: 110, y: 104 }
  for (let step = 1; step <= 21; step++) {
    const progress = (1 - Math.cos(Math.PI * step / 21)) / 2
    await page.mouse.move(from.x + (x - from.x) * progress, from.y + (y - from.y) * progress)
  }
  positions.set(page, { x, y })
}

async function click(target) {
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  await move(target.page(), box.x + box.width / 2, box.y + box.height / 2)
  await target.click()
}

async function type(target, value) {
  await click(target)
  await target.pressSequentially(value, { delay: 83 })
}

async function scroll(page, destination) {
  await page.evaluate((end) => new Promise((resolve) => {
    const start = scrollY
    const started = performance.now()
    const frame = (time) => {
      const fraction = Math.min(1, (time - started) / 1050)
      window.scrollTo(0, start + (end - start) * (1 - Math.cos(Math.PI * fraction)) / 2)
      if (fraction === 1) resolve()
      else requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }), destination)
}

function cut(track, start, caption) {
  console.log(caption)
  recordedClips.push({ track, start: start - track.start, length: now() - start, caption })
}

async function addGuest(browser, url, recipient, name, gift, wish) {
  const guest = await open(browser, url, false)
  await guest.page.locator('[name=name]').fill(name)
  await button(guest.page, 'Claim the next spot').click()
  await guest.page.locator('[name=message]').fill(gift)
  await button(guest.page, 'Send gift').click()
  await button(recipient, 'Confirm receipt').click()
  await guest.page.locator('[name=wish]').fill(wish)
  await button(guest.page, 'Post my wish').click()
  await waitText(guest.page, 'This is your wish. A gift will appear here for you to review.')
  return guest
}

const existingTake = process.argv[2]
await mkdir(scratch, { recursive: true })
const run = existingTake ? resolve(existingTake) : await mkdtemp(join(scratch, 'take-'))

async function record() {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? './.recording/node_modules/playwright')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })
  try {
    const hostTrack = await open(browser, baseURL)
    const host = hostTrack.page
    await waitText(host, 'Live demo')
    await move(host, 104, 110)
    let scene = now()
    await sleep(2700)
    await scroll(host, 660)
    await sleep(3100)
    await scroll(host, 0)
    await click(host.locator('nav').getByRole('link', { name: 'Start a chain' }))
    cut(hostTrack, scene, 'gift chain · you gift before you wish')

    scene = now()
    await type(host.locator('[name=title]'), 'Zhu family exchange')
    await type(host.locator('[name=name]'), 'June')
    await type(host.locator('[name=wish]'), 'A recipe for cozy cocoa.')
    await click(host.getByRole('radio', { name: 'Digital', exact: true }))
    await click(button(host, '$25'))
    await sleep(750)
    await click(button(host, 'Open my chain'))
    await waitText(host, '1 watching')
    await click(button(host, 'Copy public share link'))
    await waitText(host, 'Share link copied.')
    const share = await host.evaluate(() => navigator.clipboard.readText())
    if (share !== await host.getByLabel('Public share link', { exact: true }).inputValue()) {
      throw new Error('The copied share link did not match the public link.')
    }
    await sleep(1700)
    await top(host)
    cut(hostTrack, scene, 'one link. no accounts.')

    let hostNavigations = 0
    host.on('framenavigated', (frame) => { if (frame === host.mainFrame()) hostNavigations++ })
    scene = now()
    await sleep(1300)
    const friendTrack = await open(browser, share)
    const friend = friendTrack.page
    await waitText(host, '2 watching')
    await sleep(2200)
    cut(hostTrack, scene, 'netlify server keeps the ring live · host view')

    scene = now()
    await type(friend.locator('[name=name]'), 'Maya')
    const claim = now() - 0.4
    await click(button(friend, 'Claim the next spot'))
    await waitText(host, 'Spot on hold')
    await host.waitForFunction(() => document.querySelector('svg.ring desc')?.textContent.includes('Wish slot: wish locked'))
    await sleep(1100)
    cut(friendTrack, scene, 'maya claims the next spot')

    await sleep(2400)
    cut(hostTrack, claim, 'the host sees the claim live')

    scene = now()
    await click(friend.getByLabel('Gift type'))
    await friend.getByLabel('Gift type').press('End')
    await friend.getByLabel('Gift type').press('Enter')
    await type(friend.locator('[name=message]'), 'Sent you my cinnamon cocoa recipe!')
    await click(button(friend, 'Send gift'))
    await waitText(friend, 'Waiting for June to confirm.')
    await scroll(friend, 0)
    await sleep(600)
    cut(friendTrack, scene, 'maya sends june a gift')

    scene = now()
    await waitText(host, 'Gift from Maya')
    await sleep(1900)
    const unlock = now() - 0.35
    await click(button(host, 'Confirm receipt'))
    await friend.locator('.wish-unfolding').waitFor()
    cut(hostTrack, scene, 'june confirms receipt')

    await sleep(1800)
    await type(friend.locator('[name=wish]'), 'A snowy-day playlist.')
    await click(button(friend, 'Post my wish'))
    await waitText(host, 'From Maya')
    await sleep(1000)
    cut(friendTrack, unlock, 'unlock your wish by gifting')

    scene = now()
    await sleep(500)
    const leo = await addGuest(browser, share, friend, 'Leo', 'I sent you a little winter mix.', 'A winter haiku.')
    await sleep(500)
    const priya = await addGuest(browser, share, leo.page, 'Priya', 'Snow falls, the kettle sings.', 'A photo of the first snowfall.')
    await sleep(500)
    const sam = await addGuest(browser, share, priya.page, 'Sam', 'I sent a photo from our snowy walk.', 'A quick ginger cookie recipe.')
    await waitText(host, 'From Sam')
    await sleep(900)
    cut(hostTrack, scene, 'the next three gifts grow the ring')

    scene = now()
    await click(button(host, 'Close chain'))
    await sleep(900)
    await click(button(host, 'Close chain'))
    await waitText(host, 'Final wish')
    await type(host.locator('[name=message]'), 'Sent my favorite ginger cookie recipe!')
    await click(button(host, 'Send closing gift'))
    await waitText(host, 'Waiting for Sam to confirm.')
    await top(host)
    await sleep(1000)
    cut(hostTrack, scene, 'june sends the final gift to sam')

    scene = now()
    await button(sam.page, 'Confirm receipt').click()
    await waitText(host, 'Full circle!')
    await host.getByRole('img', { name: 'Completed gift ring, 5 participants' }).waitFor()
    if (hostNavigations !== 0) throw new Error('The host view navigated during the live sequence.')
    await sleep(750)
    await scroll(host, 160)
    await sleep(3300)
    cut(hostTrack, scene, 'the ring closes')
  } finally {
    try {
      await Promise.all(contexts.map((context) => context.close()))
    } finally {
      await browser.close()
    }
  }
  return Promise.all(recordedClips.map(async ({ track, ...clip }) => ({
    ...clip, video: await track.video.path(),
  })))
}

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' })
}

const font = process.env.CAPTION_FONT ?? join(output, '../node_modules/@fontsource-variable/jost/files/jost-latin-wght-normal.woff2')
const manifest = join(run, 'cuts.json')
const clips = existingTake ? JSON.parse(await readFile(manifest, 'utf8')) : await record()
if (!existingTake) await writeFile(manifest, JSON.stringify(clips, null, 2))
const segments = []
const sampleClips = [0, 1, 2, 7, 10]
const samplePoints = [1.2, clips[1].length - 1.25, clips[2].length - 0.6, 1.6, 3]
const samples = []
let elapsed = 0
for (const [index, clip] of clips.entries()) {
  const caption = join(run, `caption-${index}.txt`)
  const segment = join(run, `scene-${index}.mp4`)
  await writeFile(caption, clip.caption)
  const source = ['-ss', clip.start.toFixed(3), '-i', clip.video]
  const filters = ['fps=30:start_time=0', `trim=duration=${clip.length.toFixed(3)}`]
  if (index < 2) {
    // Cut Chromium's white navigation frames by frame number, before adding captions.
    const report = spawnSync('ffmpeg', [
      '-hide_banner', ...source, '-an', '-filter_threads', '2',
      '-vf', [...filters, 'negate', 'blackframe=amount=96:threshold=26'].join(','),
      '-f', 'null', '-',
    ], { encoding: 'utf8' })
    if (report.status !== 0) throw new Error(report.stderr || String(report.error))
    const blanks = [...report.stderr.matchAll(/frame:(\d+) pblack:/g)]
    if (blanks.length) {
      const frames = blanks.map(([, frame]) => `eq(n,${frame})`).join('+')
      filters.push(`select='not(${frames})'`)
    }
  }
  filters.push('setpts=N/(30*TB)')
  const overlay = [
    'fontsize=23', 'fontcolor=0xa62a3c', 'box=1', 'boxcolor=0xfffbf3',
    'boxborderw=11|18', index === 0 ? 'x=530:y=88' : 'x=42:y=841', 'expansion=none',
  ].join(':')
  filters.push(`drawtext=fontfile=${font}:textfile=${caption}:${overlay}`)
  ffmpeg([
    ...source, '-an', '-filter_threads', '2', '-vf', filters.join(','),
    '-r', '30', '-fps_mode', 'cfr', '-c:v', 'libx264', '-threads', '3', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', segment,
  ])
  const sample = sampleClips.indexOf(index)
  if (sample !== -1) samples.push(elapsed + samplePoints[sample])
  segments.push(segment)
  const duration = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', segment,
  ], { encoding: 'utf8' })
  elapsed += Number(duration)
}

const list = join(run, 'concat.txt')
await writeFile(list, segments.map((segment) => `file '${segment}'`).join('\n'))
const movie = join(output, 'gift-chain-demo.mp4')
ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', movie])
const frames = samples.map((time, index) => {
  const frame = join(run, `review-${index}.png`)
  ffmpeg(['-ss', time.toFixed(3), '-i', movie, '-frames:v', '1', '-vf', 'scale=480:300', '-threads', '1', frame])
  return frame
})
ffmpeg([
  ...frames.flatMap((frame) => ['-i', frame]),
  '-filter_complex', 'xstack=inputs=5:layout=0_0|w0_0|w0+w1_0|0_h0|w0_h0:fill=0xf7eee1',
  '-frames:v', '1', '-threads', '1', join(output, 'contact.png'),
])
console.log(`Exported ${elapsed.toFixed(1)} seconds to ${movie}`)
