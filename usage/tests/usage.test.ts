import type { SessionContextBreakdown, SessionPromptCache, SessionUsage } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { formatContext, formatTimeUntilReset, formatUsageLine } from '../hooks/format'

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

test('the context counts up to its limit, and past it the bar stays full', async () => {
  expect(flatten(formatContext(92_000, 367_000))).toBe(' · ctx <success:▰▰▱▱▱▱▱▱ 25%>  92k/367k')
  expect(flatten(formatContext(380_000, 367_000))).toBe(' · ctx <error:▰▰▰▰▰▰▰▰ 104%> ⚠  380k/367k')
  expect(flatten(formatContext(42_000))).toBe(' · ctx 42k')
})

test('the context sits after the plan limits, gets its limit with the first reply, and starts over after a compaction', async ($, on) => {
  mock.store(on)
  const clock = mock.clock(on)
  let tokens: number | undefined = 42_000
  let estimate = 42_000
  let promptCache: SessionPromptCache | undefined
  let autoCompactThreshold: number | undefined = 967_000
  let breakdowns = 0
  on('session.usage', async (_, e) => {
    if (e.breakdown) breakdowns++
    const breakdown = { totalTokens: estimate, rawMaxTokens: 400_000, autoCompactThreshold } as SessionContextBreakdown
    const context = { tokens, window: 1_000_000, ...(e.breakdown && { breakdown }) }
    return { value: { startedAt: now, context, rateLimits: [{ kind: 'five_hour', percentUsed: 10 }], promptCache } }
  })
  on('session.start', async (_, e) => ({ cwd: e.cwd }))
  on('command.register', async (_, e) => ({ value: { command: e.name } }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(1)
  const props = { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 160 }
  const ui = await $.ui.mount({ plugin: 'usage', surface: 'terminal', component: 'StatusLine', props })
  const findLine = (text: string) => ui.find({ type: 'Text', text })
  expect(await findLine('▰▱▱▱▱▱▱▱ 10% · ctx 42k')).toBeDefined()

  // The count is the same, as in a resumed session, but now the limit is settled.
  promptCache = { isWarm: true } as SessionPromptCache
  autoCompactThreshold = 367_000
  await clock.advance(5_000)
  expect(await findLine('▰▱▱▱▱▱▱▱ 10% · ctx ▰▱▱▱▱▱▱▱ 11%  42k/367k')).toBeDefined()

  // Nothing moved, so the breakdown isn't computed again.
  await clock.advance(5_000)
  expect(breakdowns).toBe(2)

  // Right after a compaction there is an estimate, but no count yet. Without auto-compact, the whole window counts.
  tokens = undefined
  estimate = 30_000
  autoCompactThreshold = undefined
  await clock.advance(5_000)
  expect(await findLine('▰▱▱▱▱▱▱▱ 10% · ctx ▰▱▱▱▱▱▱▱ 8%  30k/400k')).toBeDefined()
  await ui.unmount()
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
