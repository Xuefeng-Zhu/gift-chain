// Build the app, then start Netlify Dev with --offline (default port 8888).
// Install Playwright with npm install --prefix video/.recording playwright,
// or set PLAYWRIGHT_MODULE. Set CHROMIUM_EXECUTABLE to use an existing browser.
// Pass a video/.recording/take-* directory to re-export that take.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const output = fileURLToPath(new URL('.', import.meta.url))
const scratch = join(output, '.recording')
const require = createRequire(import.meta.url)
process.env.LD_LIBRARY_PATH = ['/workspace/tools/chromelibs', '/workspace/tools/chromelibs/usr/lib/aarch64-linux-gnu', process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')

const baseURL = process.env.DEMO_URL ?? 'http://localhost:8888'
const size = { width: 1440, height: 900 }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const recordedClips = []
const contexts = []
const positions = new WeakMap()
let sync
const now = () => performance.now() / 1000
const button = (page, name) => page.getByRole('button', { name, exact: true })
const waitText = (page, text) => page.getByText(text, { exact: true }).waitFor()
const top = (page) => page.evaluate(() => window.scrollTo(0, 0))

async function open(browser, url, recorded = true, split = false) {
  const context = await browser.newContext({
    viewport: size,
    timezoneId: 'America/Los_Angeles',
    permissions: ['clipboard-read', 'clipboard-write'],
    recordVideo: recorded ? { dir: run, size } : undefined,
  })
  contexts.push(context)
  await context.addInitScript((splitView) => {
    window.addEventListener('DOMContentLoaded', () => {
      if (splitView) document.body.classList.add('demo-split', 'demo-focus')
      const cursor = document.createElement('div')
      cursor.style.cssText = 'position:fixed;z-index:99999;pointer-events:none;left:0;top:0;width:13px;height:13px;border-radius:50%;background:#b82237;border:2px solid #fff9ef;box-shadow:0 1px 4px #60222d70;opacity:0'
      document.body.append(cursor)
      const style = document.createElement('style')
      style.textContent = `
        .copy-field { position: relative }
        .copy-field input { color: transparent }
        .copy-field input::selection { color: transparent; background: transparent }
        .copy-field::after { content: 'invitation link'; position: absolute; left: 12px;
          top: 50%; transform: translateY(-50%); pointer-events: none; color: #9b2634 }

        .demo-focus header, .demo-focus .chain-page > .back-link { display: none }
        .demo-focus .chain-page { padding-top: 52px }
        .demo-focus .chain-heading { margin-bottom: 12px }
        .demo-focus .chain-heading h1 { font-size: 44px }
        .demo-focus .chain-grid { gap: 12px }
        .demo-focus .chain-ring .ring { width: 422px }
        .demo-focus .ring-panel { gap: 4px }
        .demo-focus .ring-community { margin-top: 4px; padding-top: 4px }
        .demo-focus .ring-status { margin: 0 0 4px }
        .demo-split .links-panel, .demo-split .chain-column > :not(.wish-panel),
        .demo-split footer, .demo-split .toast-region { display: none }
        .demo-split .chain-page { zoom: .88 }
        .demo-split .wish-panel { padding-block: 8px }
        .demo-split .wish-quote { margin-top: 7px }
        .demo-split .action-area, .demo-split .panel-form { gap: 6px }
        .demo-split .action-area { margin-top: 8px }
        .demo-split .panel-form textarea { min-height: 0; height: 65px }
      `
      document.head.append(style)
      window.addEventListener('mousemove', ({ clientX, clientY }) => {
        cursor.style.opacity = '1'
        cursor.style.transform = `translate(${clientX - 6}px,${clientY - 6}px)`
      })
    })
  }, split)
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

function cut(track, start, caption, secondTrack, sample) {
  console.log(caption)
  recordedClips.push({ track, secondTrack, start, length: now() - start, caption, sample: sample === undefined ? undefined : sample - start })
}

async function markSync(tracks) {
  const start = now()
  await Promise.all(tracks.map(({ page }) => page.evaluate(() => {
    const marker = document.createElement('div')
    marker.style.cssText = 'position:fixed;z-index:100001;top:0;left:0;width:16px;height:16px;background:#00ff00'
    document.body.append(marker)
    setTimeout(() => marker.remove(), 510)
  })))
  await sleep(650)
  sync = { start, tracks }
}

async function alignSplit() {
  if (!sync) return new Map()
  return new Map(await Promise.all(sync.tracks.map(async (track) => {
    const frames = execFileSync('ffmpeg', [
      '-v', 'error', '-i', await track.video.path(),
      '-vf', 'fps=30:start_time=0,crop=16:16:0:0,scale=1:1,format=rgb24',
      '-f', 'rawvideo', '-threads', '1', '-',
    ])
    for (let offset = 0; offset < frames.length; offset += 3) {
      if (frames[offset] < 30 && frames[offset + 1] > 200 && frames[offset + 2] < 30) {
        return [track, offset / 90 - (sync.start - track.start)]
      }
    }
    throw new Error('Could not align the split-screen recording.')
  })))
}

async function showKeepsake(page, download) {
  const file = await readFile(await download.path())
  await page.evaluate(async (data) => {
    const preview = document.createElement('div')
    preview.style.cssText = 'position:fixed;inset:0;z-index:100000;background:#f6f3ec;display:grid;place-items:center'
    const image = new Image()
    image.alt = 'Downloaded gift chain keepsake'
    image.style.cssText = 'width:100%;height:100vh;object-fit:contain'
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    preview.append(image)
    document.body.append(preview)
  }, file.toString('base64'))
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
    await sleep(4200)
    await click(host.locator('nav').getByRole('link', { name: 'Start a chain' }))
    cut(hostTrack, scene, 'gift chain · you gift before you wish')

    scene = now()
    await type(host.locator('[name=title]'), 'Zhu family exchange')
    await type(host.locator('[name=name]'), 'Juniper')
    await type(host.locator('[name=wish]'), 'A recipe for cozy cocoa.')
    await click(host.getByRole('radio', { name: 'Digital', exact: true }))
    await click(button(host, '$25'))
    await sleep(850)
    await click(button(host, 'Open my chain'))
    await waitText(host, '1 watching')
    await click(button(host, 'Copy public share link'))
    await waitText(host, 'Share link copied.')
    const share = await host.evaluate(() => navigator.clipboard.readText())
    if (share !== await host.getByLabel('Public share link', { exact: true }).inputValue()) {
      throw new Error('The copied share link did not match the public link.')
    }
    await sleep(2100)
    await scroll(host, 100)
    await sleep(950)
    cut(hostTrack, scene, 'one link. no accounts.')

    let hostNavigations = 0
    host.on('framenavigated', (frame) => { if (frame === host.mainFrame()) hostNavigations++ })
    await host.evaluate(() => document.body.classList.add('demo-split', 'demo-focus'))
    await top(host)
    const friendTrack = await open(browser, share, true, true)
    const friend = friendTrack.page
    await waitText(host, '2 watching')
    await waitText(friend, '2 watching')
    await markSync([hostTrack, friendTrack])
    scene = now()
    await sleep(2100)
    await type(friend.locator('[name=name]'), 'Rowan')
    await click(button(friend, 'Claim the next spot'))
    await waitText(host, 'Spot on hold')
    await host.waitForFunction(() => {
      const presence = document.querySelector('.presence-row')?.textContent ?? ''
      return presence.includes('Juniper') && presence.includes('Rowan')
    })
    await sleep(850)
    await click(button(friend, 'Send snowflake reaction'))
    await host.locator('[data-reaction="snowflake"]').waitFor()
    const reactionSample = now() + .5
    await sleep(2350)
    cut(hostTrack, scene, 'netlify server keeps everyone in the same moment', friendTrack, reactionSample)

    scene = now()
    await type(friend.locator('[name=message]'), 'My cinnamon cocoa recipe is on its way!')
    await sleep(620)
    await click(button(friend, 'Send gift'))
    await Promise.all([host, friend].map(async (page) => {
      await page.waitForFunction(() => {
        const envelope = document.querySelector('[data-transit]')
        const motion = envelope?.querySelector('animateMotion')
        if (!motion) return false
        const elapsed = motion.getCurrentTime() - motion.getStartTime()
        const position = envelope.parentElement.getCTM().inverse().multiply(envelope.getCTM())
        return elapsed > .15 && elapsed < 1.25 && Math.abs(position.e) < 60
      })
      const ring = await page.locator('svg.ring').boundingBox()
      if (!ring || ring.y < 0 || ring.y + ring.height > size.height) throw new Error('The gift flight was cropped.')
    }))
    const giftSample = now() + .75
    await waitText(friend, 'Waiting for Juniper to confirm.')
    await sleep(2450)
    cut(hostTrack, scene, 'gifts travel live', friendTrack, giftSample)

    scene = now()
    await waitText(host, 'Gift from Rowan')
    await sleep(900)
    await click(button(host, 'Confirm receipt'))
    await friend.locator('.wish-unfolding').waitFor()
    await sleep(1500)
    await type(friend.locator('[name=wish]'), 'A snowy-day playlist.')
    await click(button(friend, 'Post my wish'))
    await waitText(host, 'From Rowan')
    await sleep(1500)
    cut(hostTrack, scene, 'unlock your wish by gifting', friendTrack)

    await Promise.all([host, friend].map((page) =>
      page.evaluate(() => document.body.classList.remove('demo-split', 'demo-focus'))))
    scene = now()
    await top(host)
    await sleep(850)
    const leo = await addGuest(browser, share, friend, 'Leo', 'I sent you a little winter mix.', 'A winter haiku.')
    await sleep(900)
    const priya = await addGuest(browser, share, leo.page, 'Priya', 'Snow falls, the kettle sings.', 'A photo of the first snowfall.')
    await sleep(900)
    const sam = await addGuest(browser, share, priya.page, 'Sam', 'I sent a photo from our snowy walk.', 'A quick ginger cookie recipe.')
    await waitText(host, 'From Sam')
    await sleep(1700)
    cut(hostTrack, scene, 'three more wishes grow the ring')

    scene = now()
    await click(button(host, 'Close chain'))
    await sleep(850)
    await click(button(host, 'Close chain'))
    await waitText(host, 'Final wish')
    await type(host.locator('[name=message]'), 'Sent my favorite ginger cookie recipe!')
    await click(button(host, 'Send closing gift'))
    await waitText(host, 'Waiting for Sam to confirm.')
    await top(host)
    await sleep(850)
    cut(hostTrack, scene, 'one last gift from juniper to sam')

    await host.evaluate(() => document.body.classList.add('demo-focus'))
    await top(host)
    scene = now()
    await button(sam.page, 'Confirm receipt').click()
    await waitText(host, 'Full circle!')
    await host.getByRole('img', { name: 'Completed gift ring, 5 participants' }).waitFor()
    if (hostNavigations !== 0) throw new Error('The host view navigated during the live sequence.')
    await sleep(5350)
    cut(hostTrack, scene, 'the ring closes')

    scene = now()
    await click(button(host, 'Replay the ring'))
    await waitText(host, 'Rowan sent a gift to Juniper.')
    await host.waitForFunction(() =>
      document.querySelector('svg.ring desc')?.textContent.includes('Rowan: current wish'))
    await host.locator('svg.ring g').filter({ has: host.locator('title', { hasText: 'Rowan · current wish' }) })
      .locator('.motif-paper').waitFor()
    await waitText(host, 'Leo sent a gift to Rowan.')
    await sleep(2700)
    await click(button(host, 'Skip replay'))
    cut(hostTrack, scene, 'replay how the gifts went around')

    scene = now()
    const download = host.waitForEvent('download')
    await click(host.getByRole('link', { name: 'Download keepsake' }))
    await showKeepsake(host, await download)
    await sleep(3150)
    cut(hostTrack, scene, 'a keepsake, rendered on netlify server')
  } finally {
    try {
      await Promise.all(contexts.map((context) => context.close()))
    } finally {
      await browser.close()
    }
  }
  const alignment = await alignSplit()
  return Promise.all(recordedClips.map(async ({ track, secondTrack, start, ...clip }) => ({
    ...clip, start: start - track.start + (secondTrack ? alignment.get(track) : 0), video: await track.video.path(),
    second: secondTrack && {
      start: start - secondTrack.start + alignment.get(secondTrack), video: await secondTrack.video.path(),
    },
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
const sampleClips = [0, 2, 3, 7, 8, 9]
const samplePoints = [1.2, .83, .78, .8, .46, .75]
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
    'boxborderw=11|18', index === 0 ? 'x=530:y=88' : 'x=42:y=851', 'expansion=none',
  ].join(':')
  const captionFilter = `drawtext=fontfile=${font}:textfile=${caption}:${overlay}`
  let filterArgs = ['-vf', [...filters, captionFilter].join(',')]
  if (clip.second) {
    source.push('-ss', clip.second.start.toFixed(3), '-i', clip.second.video)
    const crop = [...filters, 'crop=720:900:360:0'].join(',')
    filterArgs = ['-filter_complex', [
      `[0:v]${crop}[host];[1:v]${crop}[friend];[host][friend]hstack=shortest=1`,
      'drawbox=x=718:y=0:w=4:h=900:color=0xa62a3c@0.35:t=fill',
      'scale=1344:840,pad=1440:900:48:0:color=0xf6f3ec',
      ...['host · juniper', 'friend · rowan'].map((label, i) =>
        `drawtext=fontfile=${font}:text='${label}':fontsize=21:fontcolor=0xa62a3c:box=1:boxcolor=0xfffbf3:boxborderw=9:x=${65 + i * 672}:y=26`),
      captionFilter,
    ].join(',')]
  }
  ffmpeg([
    ...source, '-an', '-filter_threads', '2', '-filter_complex_threads', '2', ...filterArgs,
    '-r', '30', '-fps_mode', 'cfr', '-c:v', 'libx264', '-threads', '3', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', segment,
  ])
  const sample = sampleClips.indexOf(index)
  if (sample !== -1) samples.push(elapsed + (index === 0 ? 1.2 : clip.sample ?? clip.length * samplePoints[sample]))
  segments.push(segment)
  const duration = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', segment,
  ], { encoding: 'utf8' })
  elapsed += Number(duration)
}

const list = join(run, 'concat.txt')
await writeFile(list, segments.map((segment) => `file '${segment}'`).join('\n'))
const movie = join(output, 'gift-chain-demo-v2.mp4')
ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', movie])
const frames = samples.map((time, index) => {
  const frame = join(run, `review-${index}.png`)
  ffmpeg(['-ss', time.toFixed(3), '-i', movie, '-frames:v', '1', '-vf', 'scale=480:300', '-threads', '1', frame])
  return frame
})
ffmpeg([
  ...frames.flatMap((frame) => ['-i', frame]),
  '-filter_complex', 'xstack=inputs=6:layout=0_0|w0_0|w0+w1_0|0_h0|w0_h0|w0+w1_h0:fill=0xf7eee1',
  '-frames:v', '1', '-threads', '1', join(output, 'contact-v2.png'),
])
console.log(`Exported ${elapsed.toFixed(1)} seconds to ${movie}`)
