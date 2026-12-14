import type { EngineInterface, Register } from 'claude-code'

import { GALLERY } from './gallery'
import { extensionFor, fileName, findImages, newestFirst } from './images'
import type { Found } from './images'

const WINDOW_OFF = 'windowOff'
// Screenshots can show passwords or customer data: nothing is kept longer than this.
const KEEP_DAYS = 30

let order = 0
let cleanedOn = ''
let interactive = true
let cachedRoot: string | undefined

type Platform = 'windows' | 'wsl' | 'mac' | 'linux' | 'other'

let cachedPlatform: Platform | undefined

async function platform($: EngineInterface): Promise<Platform> {
  if (cachedPlatform) return cachedPlatform
  if (await $.env.get('WSL_DISTRO_NAME')) cachedPlatform = 'wsl'
  else if ((await $.env.get('OS')) === 'Windows_NT') cachedPlatform = 'windows'
  else {
    const system = (await $.process.run(['uname', '-s'])).stdout.trim()
    cachedPlatform = system === 'Darwin' ? 'mac' : system === 'Linux' ? 'linux' : 'other'
  }
  return cachedPlatform
}

// Windows and WSL use the Windows side (PowerShell, Explorer).
const onWindows = async ($: EngineInterface) => ['windows', 'wsl'].includes(await platform($))

const output = async ($: EngineInterface, argv: string[]) => (await $.process.run(argv)).stdout.trim()

async function rootFolder($: EngineInterface) {
  if (cachedRoot) return cachedRoot
  const system = await platform($)
  let home = system === 'windows' ? await $.env.get('USERPROFILE') : await $.env.get('HOME')
  // On WSL, save in the Windows folder: one thumbnail window serves both sides.
  if (system === 'wsl') {
    const profile = (await $.process.run(['cmd.exe', '/c', 'echo %USERPROFILE%'], { cwd: '/mnt/c' })).stdout.trim()
    home = await output($, ['wslpath', '-u', profile])
  }
  cachedRoot = `${home}/.claude/image-peek`
  return cachedRoot
}

// The path as the program that will open it understands it.
async function nativePath($: EngineInterface, path: string) {
  const system = await platform($)
  if (system === 'wsl') return output($, ['wslpath', '-w', path])
  return system === 'windows' ? path.replace(/\//g, '\\') : path
}

// Starts a program and lets go of it (macOS and Linux).
const detached = async ($: EngineInterface, argv: string[]) =>
  $.process.run(['sh', '-c', 'nohup "$@" >/dev/null 2>&1 &', 'sh', ...argv])

// Opens the floating thumbnail. If one is already open, the new one exits by itself.
async function showWindow($: EngineInterface) {
  if (!(await onWindows($))) {
    // No screen (SSH, server): nothing to draw on.
    const hasScreen =
      (await platform($)) === 'mac' || (await $.env.get('DISPLAY')) || (await $.env.get('WAYLAND_DISPLAY'))
    if (hasScreen) await detached($, ['python3', `${$.plugin.root}/window.py`, await rootFolder($)])
    return
  }
  // Inside PowerShell single quotes an apostrophe (O'Brien) has to be doubled.
  const quote = (text: string) => text.replace(/'/g, "''")
  const script = quote(await nativePath($, `${$.plugin.root}/window.ps1`))
  const folder = quote(await nativePath($, await rootFolder($)))
  // Start-Process detaches the window, so Claude does not wait for it to close.
  await $.process.run([
    'powershell.exe',
    '-NoProfile',
    '-Command',
    `Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile -STA -ExecutionPolicy Bypass -File "${script}" -Root "${folder}"'`,
  ])
}

// Deletes what is older than KEEP_DAYS, at most once a day per session.
async function cleanUp($: EngineInterface) {
  const today = new Date(await $.clock.now()).toDateString()
  if (today === cleanedOn) return
  cleanedOn = today
  if (!(await onWindows($))) {
    await $.process.run(['sh', `${$.plugin.root}/cleanup.sh`, await rootFolder($), String(KEEP_DAYS)])
    // Drop what is gone from the list.
    if (await $.fs.exists(`${await rootFolder($)}/list.js`)) await writeList($)
    return
  }
  await $.process.run([
    'powershell.exe',
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    await nativePath($, `${$.plugin.root}/cleanup.ps1`),
    '-Root',
    await nativePath($, await rootFolder($)),
    '-Days',
    String(KEEP_DAYS),
  ])
}

// Saved images, newest first, relative to the root folder.
async function listImages($: EngineInterface) {
  const root = await rootFolder($)
  const days = (await $.fs.list(root))
    .map(e => e.name)
    .filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n))
    .sort()
    .reverse()
  const all: string[] = []
  for (const day of days) {
    const names = (await $.fs.list(`${root}/${day}`)).map(e => e.name).sort(newestFirst)
    all.push(...names.map(n => `${day}/${n}`))
    if (all.length >= 300) break
  }
  return all.slice(0, 300)
}

async function writeList($: EngineInterface) {
  await $.fs.write(`${await rootFolder($)}/list.js`, `window.IMAGES=${JSON.stringify(await listImages($))}`)
}

async function save($: EngineInterface, image: Found, source: string) {
  const extension = extensionFor(image.mime)
  if (!extension || (await platform($)) === 'other') return

  const root = await rootFolder($)
  order += 1
  await $.fs.write(`${root}/${fileName(await $.clock.now(), order, source, extension)}`, { base64: image.base64 })
  await $.fs.write(`${root}/index.html`, GALLERY)
  await writeList($)
  // A session left open for days still cleans up.
  void cleanUp($).catch(() => $.ui.toast('image-peek: could not delete old images'))

  // Nobody at the screen (-p, SDK) or window turned off: just save.
  if (!interactive || (await $.store.get(WINDOW_OFF))) return
  // Not awaited: opening the window does not delay the tool result.
  void showWindow($).catch(() => $.ui.toast('image-peek: could not open the thumbnail'))
}

async function open($: EngineInterface, path: string) {
  const system = await platform($)
  // explorer.exe uses the default Windows app and exits with code 1 even when it works.
  const program = system === 'mac' ? 'open' : system === 'linux' ? 'xdg-open' : 'explorer.exe'
  await $.process.run([program, await nativePath($, path)])
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    interactive = e.isInteractive
    if ((await platform($)) !== 'other') {
      void cleanUp($).catch(() => $.ui.toast('image-peek: could not delete old images'))
      await $.command.register({
        name: 'peek',
        description: 'Images Claude saw: /peek, /peek 3, /peek window, /peek off, /peek on, /peek gallery, /peek folder',
      })
    }
    return next(e)
  })

  on('command.run', { command: 'peek' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'off') {
      await $.store.set(WINDOW_OFF, true)
      return { text: 'Thumbnail turned off in every session. Images are still saved; /peek on turns it back on. If the window is open, close it with ✕.' }
    }
    if (arg === 'on') await $.store.set(WINDOW_OFF, false)

    const all = (await $.fs.exists(`${await rootFolder($)}/list.js`)) ? await listImages($) : []
    if (all.length === 0) return { text: 'No images seen yet.' }

    if (arg === 'window' || arg === 'on') {
      await showWindow($)
      return { text: 'Thumbnail in the bottom-right corner.' }
    }
    if (arg === 'gallery') {
      await open($, `${await rootFolder($)}/index.html`)
      return { text: 'Gallery opened. It updates by itself.' }
    }
    if (arg === 'folder') {
      await open($, await rootFolder($))
      return { text: await rootFolder($) }
    }
    const chosen = all[Math.max(1, Number(arg) || 1) - 1]
    if (!chosen) return { text: `Only ${all.length} images saved.` }
    await open($, `${await rootFolder($)}/${chosen}`)
    return { text: `Opened: ${chosen}` }
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined) return ran

    // A failure to save must never break the tool result.
    try {
      const { file_path } = e as { file_path?: unknown }
      const source = typeof file_path === 'string' ? file_path.split(/[\\/]/).pop() : e.tool.split('__').pop()
      for (const image of findImages(ran.result)) await save($, image, source || e.tool)
    } catch (error) {
      $.ui.toast(`image-peek: could not save (${String(error).slice(0, 80)})`)
    }
    return ran
  })

  // Images you paste into the prompt.
  on('prompt.submit', async ($, e, next) => {
    for (const item of e.attachments ?? []) {
      if (item.type !== 'image' || !item.id) continue
      try {
        const media = await $.prompt.media({ id: item.id })
        // Above 4 MiB the read comes in pieces; never save half an image.
        if (!media.base64 || media.next !== undefined) {
          $.ui.toast('image-peek: pasted image too large or unreadable, not saved')
          continue
        }
        await save($, { base64: media.base64, mime: media.mediaType ?? 'image/png' }, item.filename ?? 'pasted')
      } catch {
        $.ui.toast('image-peek: could not save the pasted image')
      }
    }
    return next(e)
  })
}
