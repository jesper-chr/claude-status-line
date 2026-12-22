import type { EngineInterface, Register } from 'claude-code'

import { formatUsageLine, type Segment } from './format'

// The countdowns move on between replies.
const REFRESH_MS = 60_000
// Kept in $.store, so hiding the line holds for later sessions too.
const HIDDEN_KEY = 'isHidden'
let hasReplied = false
// undefined while the line is hidden.
let usageLine: Segment[] | undefined

const isUsageLineHidden = async ($: EngineInterface) => (await $.store.get(HIDDEN_KEY).catch(() => false)) === true

const refreshUsageLine = async ($: EngineInterface) => {
  usageLine = (await isUsageLineHidden($))
    ? undefined
    : formatUsageLine((await $.session.usage()).rateLimits, Date.now(), hasReplied)
  $.ui.invalidate('ui.render')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'usage-line',
      description: 'Show or hide plan usage (5-hour and weekly limits) in the status line',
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
