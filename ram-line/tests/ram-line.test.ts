import { expect, mock, test } from 'claude-code/testing'

const GIB_IN_KIB = 1024 ** 2

test('shows used RAM without cache and the session total, and turns red when RAM runs low', async ($, on) => {
  const clock = mock.clock(on)
  let available = 12
  on('fs.read', async () => ({
    value: `MemTotal:       ${16 * GIB_IN_KIB} kB\nMemFree:        ${GIB_IN_KIB} kB\nMemAvailable:   ${available * GIB_IN_KIB} kB\n`,
  }))
  // 100 is the session, 101 and 102 its child and grandchild; 1 and 200 belong to others.
  on('process.run', async () => ({
    value: {
      exitCode: 0,
      stdout: `100\n  1  0 ${GIB_IN_KIB}\n100  1 ${GIB_IN_KIB}\n101 100 ${GIB_IN_KIB}\n102 101 ${GIB_IN_KIB / 2}\n200  1 ${GIB_IN_KIB}\n`,
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }))
  on('session.start', async (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(1)
  const props = { text: 'other', isManaged: false, isWorking: false, maxRows: 5, columns: 160 }
  const ui = await $.ui.mount({ plugin: 'ram-line', surface: 'terminal', component: 'StatusLine', props })
  // What was in the status line already ('other') stays above, as the engine's own drawing.
  expect((await ui.find({ type: 'Box' }))?.children[0]).toMatchObject({ type: 'engine' })
  expect(await ui.find({ type: 'Text', text: 'ram ▰▰▱▱▱▱▱▱ 25%  4.0/16.0G · session 2.5G' })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^▰▰▱▱▱▱▱▱ 25%$/ }))?.props.color).toBe('success')

  available = 2
  await clock.advance(5_000)
  expect(await ui.find({ type: 'Text', text: 'ram ▰▰▰▰▰▰▰▱ 88% ⚠  14.0/16.0G · session 2.5G' })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^▰▰▰▰▰▰▰▱ 88%$/ }))?.props.color).toBe('error')
  await ui.unmount()
})

test('without /proc/meminfo, as on macOS, nothing is drawn', async ($, on) => {
  const clock = mock.clock(on)
  on('fs.read', async () => {
    throw new Error('ENOENT')
  })
  on('session.start', async (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(1)
  const props = { text: 'other', isManaged: false, isWorking: false, maxRows: 5, columns: 160 }
  const ui = await $.ui.mount({ plugin: 'ram-line', surface: 'terminal', component: 'StatusLine', props })
  expect(await ui.find({ type: 'Text', text: /ram/ })).toBeUndefined()
  await ui.unmount()
})
