import type { EngineInterface, Register, SessionUsage } from 'claude-code'

import { formatContext, formatUsageLine, type Segment } from './format'

// The countdowns move on between replies, and one long turn can fill the context.
const REFRESH_MS = 5_000
// Kept in $.store, so hiding the line holds for later sessions too.
const HIDDEN_KEY = 'isHidden'
let hasReplied = false
// undefined while the line is hidden.
let usageLine: Segment[] | undefined
let contextSegments: Segment[] = []
let lastContextReading = ''

const isUsageLineHidden = async ($: EngineInterface) => (await $.store.get(HIDDEN_KEY).catch(() => false)) === true

const refreshContext = async ($: EngineInterface, { context, promptCache }: SessionUsage) => {
  // promptCache is absent until the first reply, and there long before the first turn ends.
  hasReplied ||= promptCache !== undefined
  // The breakdown takes some work, so it only runs when something moved.
  // There is no count before a new session's first reply or right after a compaction: then it runs every time.
  const reading = `${context.tokens} ${hasReplied}`
  if (context.tokens !== undefined && reading === lastContextReading) return
  // 'summary' estimates locally; 'full' would send token-count requests.
  const { breakdown } = (await $.session.usage({ breakdown: 'summary' })).context
  if (!breakdown) return
  lastContextReading = reading
  // Auto-compact runs some way below the window it's set to. Without auto-compact, the whole window counts.
  const limit = breakdown.autoCompactThreshold ?? breakdown.rawMaxTokens
  // The limit isn't settled before the first reply, also in a resumed session: it can read 967k and then turn out to be 367k.
  contextSegments = formatContext(breakdown.totalTokens, hasReplied ? limit : undefined)
}

const refreshUsageLine = async ($: EngineInterface) => {
  if (await isUsageLineHidden($)) usageLine = undefined
  else {
    const usage = await $.session.usage()
    await refreshContext($, usage)
    usageLine = [...formatUsageLine(usage.rateLimits, Date.now(), hasReplied), ...contextSegments]
  }
  $.ui.invalidate('ui.render')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'usage-line',
      description: 'Show or hide plan usage (5-hour and weekly limits) and context in the status line',
    })
    $.clock.after(1, () => refreshUsageLine($))
    $.clock.every(REFRESH_MS, () => refreshUsageLine($))

    return next(e)
  })

  on('command.run', { command: 'usage-line' }, async $ => {
    const willHide = !(await isUsageLineHidden($))
    await $.store.set(HIDDEN_KEY, willHide)
    await refreshUsageLine($)

    return { text: willHide ? 'Usage line hidden.' : 'Usage line shown.' }
  })

  // Not $.ui.status: Claude Code puts "⚠ usage:" in front of what that shows.
  // A row of its own, not added to props.text: Claude Code draws that in a dull gray.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const above = await next(e)
    if (!usageLine) return above
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {above}
        <Text color="text" wrap="truncate">
          {usageLine.map(({ text, color }) => (
            <Text color={color ?? 'text'}>{text}</Text>
          ))}
        </Text>
      </Box>
    )
  })

  // Every reply brings a fresh reading of the limits.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    hasReplied = true
    $.clock.after(1, () => refreshUsageLine($))

    return result
  })
}
