import { expect, test } from 'claude-code/testing'

// Stands in for the engine: nothing is really written or run.
function fake(on: any, mime = 'image/png', env: Record<string, string> = { OS: 'Windows_NT', USERPROFILE: '/casa' }, days?: Record<string, string[]>) {
  const written: string[] = []
  const ran: string[][] = []
  const stored: Record<string, unknown> = {}
  on('env.get', (_: unknown, e: any) => ({ value: env[e.name] }))
  on('clock.now', () => ({ value: 0 }))
  on('store.get', (_: unknown, e: any) => ({ value: stored[e.key] }))
  on('store.set', (_: unknown, e: any) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('fs.write', (_: unknown, e: any) => {
    written.push(e.path.replace(/\\/g, '/'))
    return { value: undefined }
  })
  on('fs.exists', () => ({ value: true }))
  on('fs.list', (_: unknown, e: any) => {
    // A fixed folder content, when the test gives one.
    if (days) {
      const listed = e.path.endsWith('image-peek') ? Object.keys(days) : (days[e.path.split(/[\\/]/).at(-1)] ?? [])
      return { value: listed.map(name => ({ name })) }
    }
    const parts = written.filter(p => /\.(png|jpg)$/.test(p)).map(p => p.split('/'))
    const names = parts.map(p => p.at(e.path.endsWith('image-peek') ? -2 : -1))
    return { value: [...new Set(names)].map(name => ({ name })) }
  })
  on('process.run', (_: unknown, e: any) => {
    ran.push(e.argv)
    return { value: { exitCode: 0, stdout: e.argv[0] === 'uname' ? (env.UNAME ?? '') : '', stderr: '' } }
  })
  on('tool.call', () => ({ result: { type: 'image', file: { base64: 'aGk=', type: mime } } }))

  const saved = () => written.filter(p => /\.(png|jpg|exe)$/.test(p))
  const calls = (program: string) => ran.filter(a => a[0] === program && !a.some(x => x.endsWith('cleanup.ps1')))
  const cleanups = () => ran.filter(a => a.some(x => x.endsWith('cleanup.ps1')))
  return { saved, calls, cleanups }
}

const peek = (args: string) => ({ command: 'peek', args }) as any

test('saves the image read, shows the thumbnail, and /peek opens it', async ($, on) => {
  const m = fake(on)
  await $.tool.call({ tool: 'Read', file_path: 'C:/x/photo.png' })
  expect(m.saved().length).toBe(1)
  expect(m.saved()[0]).toContain('photo.png')

  const r = await $.command.run(peek(''))
  expect(r.text).toContain('Opened:')
  expect(m.calls('explorer.exe').length).toBe(1)
  // The window opens without await; by now the call has happened.
  expect(m.calls('powershell.exe').length).toBe(1)
})

test('a type outside the list never becomes a file', async ($, on) => {
  const m = fake(on, 'image/exe')
  await $.tool.call({ tool: 'Read', file_path: 'C:/x/photo.png' })
  expect(m.saved()).toEqual([])
})

test('/peek off saves without opening the window', async ($, on) => {
  const m = fake(on)
  await $.command.run(peek('off'))
  await $.tool.call({ tool: 'Read', file_path: 'C:/x/photo.png' })
  expect(m.saved().length).toBe(1)
  expect(m.calls('powershell.exe')).toEqual([])
})

for (const [system, opener] of [['Darwin', 'open'], ['Linux', 'xdg-open']] as const) {
  test(`on ${system} it uses the Python window and ${opener}`, async ($, on) => {
    const m = fake(on, 'image/png', { UNAME: system, HOME: '/home/x', DISPLAY: ':0' })
    await $.tool.call({ tool: 'Read', file_path: '/x/photo.png' })
    await $.command.run(peek(''))
    expect(m.saved().length).toBe(1)
    expect(m.calls(opener).length).toBe(1)
    expect(m.calls('sh').some(a => a.some(x => x.endsWith('window.py')))).toBe(true)
    expect(m.calls('powershell.exe')).toEqual([])
  })
}

test('on an unknown system the mod does nothing', async ($, on) => {
  const m = fake(on, 'image/png', { HOME: '/home/x' })
  await $.tool.call({ tool: 'Read', file_path: '/x/photo.png' })
  expect(m.saved()).toEqual([])
})

test('old images are cleaned up once a day, keeping 30 days', async ($, on) => {
  const m = fake(on)
  await $.tool.call({ tool: 'Read', file_path: 'C:/x/one.png' })
  await $.tool.call({ tool: 'Read', file_path: 'C:/x/two.png' })
  await $.command.run(peek(''))
  expect(m.cleanups().length).toBe(1)
  expect(m.cleanups()[0]?.at(-1)).toBe('30')
})

test('the list is ordered by time, whatever the file prefix', async ($, on) => {
  const m = fake(on, 'image/png', undefined, {
    '2026-12-14': ['Tela - Claude (14-12-2026) - 015806714-01 old.png', 'Image - Claude (2026-12-14) - 155809861-01 new.png'],
  })
  await $.command.run(peek(''))
  expect(m.calls('explorer.exe')[0]?.[1]).toContain('new.png')
})
