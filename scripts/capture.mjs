// Capture desktop and mobile screenshots of the running game.
// Exit 75 = temporary navigation/browser infrastructure failure.
// Exit 1  = script or rendering defect.
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

const url = process.env.CAPTURE_URL
const outDir = process.env.CAPTURE_DIR
const projectDir = resolve(process.env.PROJECT_DIR || process.cwd())

if (!url || !outDir) {
  console.error('CAPTURE_URL and CAPTURE_DIR are required.')
  process.exit(1)
}

const outAbs = resolve(outDir)
if (outAbs === projectDir || outAbs.startsWith(projectDir + sep)) {
  console.error('CAPTURE_DIR must be outside the project source tree.')
  process.exit(1)
}

const runtime = join(process.env.HOME, '.local/share/omgithub-playwright')
const require = createRequire(join(runtime, 'package.json'))
const { chromium } = require('playwright')
const config = JSON.parse(readFileSync(join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json'), 'utf8'))
if (process.platform === 'linux') process.env.DISPLAY ||= ':' + readFileSync(join(runtime, 'display'), 'utf8').trim()

mkdirSync(outAbs, { recursive: true })

class TransientError extends Error {}
const transient = (error) => { throw new TransientError(error?.message || String(error)) }

const pageErrors = []
const assetFailures = []
let browser
let view = 'desktop'

async function boot(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 }).catch(transient)
  const page = await context.newPage().catch(transient)
  page.setDefaultTimeout(30000)

  page.on('pageerror', (error) => {
    pageErrors.push(`${view}: ${error.message}`)
    console.error(`pageerror (${view}): ${error.message}`)
  })
  page.on('response', (response) => {
    if (response.status() < 400) return
    let sameOrigin = false
    try { sameOrigin = new URL(response.url()).origin === new URL(url).origin } catch {}
    if (!sameOrigin) return
    if (/\/favicon\.ico(?:\?|$)/.test(response.url())) return
    assetFailures.push(`${view}: HTTP ${response.status()} ${response.url()}`)
  })

  // The game keeps a render loop and streaming requests alive, so wait for
  // DOM readiness and then for the explicit menu state instead of `load`.
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(transient)
  if (!response) transient(new Error(`no navigation response from ${url}`))
  if (!response.ok()) {
    const status = response.status()
    const message = `HTTP ${status} loading ${url}`
    if ([408, 429, 500, 502, 503, 504].includes(status)) transient(new Error(message))
    throw new Error(message)
  }

  // Wait for the game to finish booting and show its menu.
  try {
    await page.waitForFunction(
      () => window.__BELLINGHAM && window.__BELLINGHAM.mode === 'menu',
      null,
      { timeout: 60000 }
    )
  } catch {
    throw new Error('game never reached the menu (boot/render failure)')
  }

  // Wait for the boot overlay to clear so the START control is stable.
  await page.waitForFunction(
    () => document.getElementById('boot')?.classList.contains('hidden'),
    null,
    { timeout: 20000 }
  ).catch(() => {})
  await page.waitForTimeout(400)

  // Start gameplay the way a player does. The boot overlay is gone at this
  // point, so the START control is actionable and stable.
  try {
    const start = page.locator('#btn-start')
    await start.waitFor({ state: 'visible', timeout: 10000 })
    await start.click({ timeout: 10000 })
  } catch (error) {
    console.warn(`START click failed (${error.message}); falling back to the game API`)
  }

  // Accept the mature-content gate if it is shown. `isVisible()` does not
  // wait, so explicitly wait for the consent button to appear.
  const gate = page.locator('#modal-actions button').first()
  const gateShown = await gate.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)
  if (gateShown) await gate.click({ timeout: 5000 })

  // Ensure the game is actually in play mode and the gate is dismissed.
  const playing = await page.waitForFunction(
    () => window.__BELLINGHAM?.mode === 'play',
    null,
    { timeout: 15000 }
  ).then(() => true).catch(() => false)
  if (!playing) {
    // Close any lingering overlay before starting directly through the API.
    await page.evaluate(() => window.__BELLINGHAM?.closeModal?.()).catch(() => {})
    await page.evaluate(() => window.__BELLINGHAM?.startGame?.(false)).catch(() => {})
    try {
      await page.waitForFunction(() => window.__BELLINGHAM?.mode === 'play', null, { timeout: 20000 })
    } catch {
      throw new Error('gameplay did not start')
    }
  }
  await page.waitForFunction(
    () => document.getElementById('modal')?.classList.contains('hidden'),
    null,
    { timeout: 10000 }
  ).catch(() => { throw new Error('mature-content gate stayed open') })

  // Wait for real rendered frames, not just the first clear.
  try {
    await page.waitForFunction(() => {
      const canvas = document.querySelector('#game')
      const info = window.__BELLINGHAM?.world?.renderer?.info
      return !!canvas && canvas.width > 0 && canvas.height > 0 && (info?.render?.frame || 0) > 2
    }, null, { timeout: 15000 })
  } catch {
    throw new Error('game canvas did not render frames')
  }
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.waitForTimeout(1500)
  return { context, page }
}

async function shot(page, name) {
  // Software WebGL readback is slow; allow a generous screenshot window.
  await page.screenshot({
    path: join(outAbs, `final-${name}.png`),
    timeout: 90000,
    animations: 'disabled',
    caret: 'hide'
  }).catch((error) => {
    if (!browser.isConnected()) transient(error)
    throw error
  })
  console.log(`captured ${name} -> ${join(outAbs, `final-${name}.png`)}`)
}

try {
  browser = await chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }).catch(transient)

  // One WebGL context: boot at desktop size, capture, then resize to the
  // mobile viewport and capture again. A second context is unreliable under
  // the software renderer, and resizing keeps the same live scene.
  const { context, page } = await boot(1440, 900)
  await shot(page, 'desktop')

  view = 'mobile'
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.waitForTimeout(1500)
  await shot(page, 'mobile')
  await context.close().catch(() => {})
} catch (error) {
  if (error instanceof TransientError) {
    console.error(`transient failure: ${error.message}`)
    process.exitCode = 75
  } else {
    console.error(error)
    process.exitCode = 1
  }
} finally {
  await browser?.close().catch((error) => {
    console.error(error)
    if (!process.exitCode) process.exitCode = 75
  })
}

if (!process.exitCode && (pageErrors.length || assetFailures.length)) {
  for (const failure of [...pageErrors, ...assetFailures]) console.error(failure)
  console.error('rendering defects detected')
  process.exitCode = 1
}
