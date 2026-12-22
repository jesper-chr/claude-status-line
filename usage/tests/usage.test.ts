import type { SessionUsage } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { formatTimeUntilReset, formatUsageLine } from '../hooks/format'

const HOUR = 60 * 60 * 1000
const now = Date.parse('2026-10-23T12:00:00Z')
const timeFromNow = (ms: number) => new Date(now + ms).toISOString()

// One string per line, a colored segment as <color:text>.
const flatten = (segments: ReturnType<typeof formatUsageLine>) =>
  segments.map(({ text, color }) => (color ? `<${color}:${text}>` : text)).join('')

test('both windows show, 5-hour first, with a bar and percent (green, or yellow when high) and time to reset', async () => {
  const line = formatUsageLine(
    [
      { kind: 'seven_day', percentUsed: 23.5, resetsAt: timeFromNow(3 * 24 * HOUR + 4 * HOUR) },
      { kind: 'five_hour', percentUsed: 64, resetsAt: timeFromNow(2 * HOUR + 10 * 60000) },
    ],
    now,
  )
  expect(flatten(line)).toBe('<warning:▰▰▰▰▰▱▱▱ 64%>  <suggestion:↻2h10m> · <success:▰▰▱▱▱▱▱▱ 24%>  <suggestion:↻3d4h>')
})

test('only the limit that is near its end turns red and gets the warning sign, after its percentage', async () => {
  const line = formatUsageLine(
    [
      { kind: 'five_hour', percentUsed: 91, resetsAt: timeFromNow(HOUR) },
      { kind: 'seven_day', percentUsed: 27 },
    ],
    now,
  )

  expect(flatten(line)).toBe('<error:▰▰▰▰▰▰▰▱ 91%> ⚠  <success:↻1h00m> · <success:▰▰▱▱▱▱▱▱ 27%>')
})

test('the countdown is uncolored early in a window or when its length is unknown, and green near the reset', async () => {
  const line = formatUsageLine(
    [
      { kind: 'five_hour', percentUsed: 0, resetsAt: timeFromNow(4 * HOUR) },
      { kind: 'seven_day', percentUsed: 0, resetsAt: timeFromNow(24 * HOUR) },
      { kind: 'spend_limit', percentUsed: 0, resetsAt: timeFromNow(HOUR) },
    ],
    now,
  )
  const bar = '<success:▱▱▱▱▱▱▱▱ 0%>'

  expect(flatten(line)).toBe(`${bar}  ↻4h00m · ${bar}  <success:↻1d0h> · spend ${bar}  ↻1h00m`)
})

test('before any reply there is no reading yet', async () => {
  expect(flatten(formatUsageLine([], now))).toBe('usage: shown after the first reply')
  expect(flatten(formatUsageLine([], now, true))).toBe('usage: no plan limits reported')
})

test('resets are counted down in minutes, hours and days', async () => {
  expect(formatTimeUntilReset(timeFromNow(5 * 60000), now)).toBe('5m')
  expect(formatTimeUntilReset(timeFromNow(-HOUR), now)).toBe('0m')
  expect(formatTimeUntilReset(undefined, now)).toBe('')
})

test('/usage-line hides the line and shows it again', async ($, on) => {
  mock.store(on)
  on('session.usage', async () => ({
    value: {
      startedAt: now,
      context: {} as SessionUsage['context'],
      rateLimits: [{ kind: 'five_hour', percentUsed: 10 }],
    },
  }))
  const toggle = () =>
    $.command.run({
      command: 'usage-line',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: true, columns: 160 },
    })

  const drawStatusLine = async () => {
    const props = { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 160 }
    const ui = await $.ui.mount({ plugin: 'usage', surface: 'terminal', component: 'StatusLine', props })
    // The last match: with one limit, the row around the bar reads the same.
    const bar = (await ui.findAll({ type: 'Text', text: /^▰▱▱▱▱▱▱▱ 10%$/ })).at(-1)
    await ui.unmount()
    return bar
  }

  expect((await toggle()).text).toBe('Usage line hidden.')
  expect(await drawStatusLine()).toBeUndefined()
  expect((await toggle()).text).toBe('Usage line shown.')
  expect((await drawStatusLine())?.props.color).toBe('success')
})
