import type { SessionRateLimit, ThemeKey } from 'claude-code'

// Without a color, a segment is drawn in the theme's normal text color.
export type Segment = { text: string; color?: ThemeKey }

// The 5-hour and weekly limits have no label: they always come first, in that order.
const LABELS: Record<string, string> = { five_hour: '', seven_day: '', spend_limit: 'spend ' }
const ORDER = ['five_hour', 'seven_day', 'spend_limit']
const HOUR_MS = 60 * 60_000
const WINDOW_MS: Record<string, number> = { five_hour: 5 * HOUR_MS, seven_day: 7 * 24 * HOUR_MS }
const BAR_CELLS = 8
const HIGH_PERCENT = 60
const WARN_PERCENT = 80

const renderUsageBar = (percent: number) => {
  const filled = Math.round((Math.min(100, Math.max(0, percent)) / 100) * BAR_CELLS)
  return '▰'.repeat(filled) + '▱'.repeat(BAR_CELLS - filled)
}

// Green, yellow from HIGH_PERCENT, red from WARN_PERCENT. Theme keys, not fixed colors, so they stay readable on light themes.
const colorByLevel = (percent: number): ThemeKey =>
  percent >= WARN_PERCENT ? 'error' : percent >= HIGH_PERCENT ? 'warning' : 'success'

// Relative, so it reads right whatever timezone the container runs in.
export const formatTimeUntilReset = (resetsAt: string | undefined, now: number) => {
  const at = resetsAt ? Date.parse(resetsAt) : NaN
  if (Number.isNaN(at)) return ''
  const minutes = Math.max(0, Math.round((at - now) / 60000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h${String(minutes % 60).padStart(2, '0')}m`
  return `${Math.floor(hours / 24)}d${hours % 24}h`
}

// Green in the last third of the limit's window, blue in the middle third, uncolored before that.
// Not yellow or red: those mean trouble on the bars, and a reset far away isn't trouble by itself.
// A limit whose window length isn't known stays uncolored.
const colorByTimeLeft = (limit: SessionRateLimit, now: number): ThemeKey | undefined => {
  const left = (Date.parse(limit.resetsAt ?? '') - now) / (WINDOW_MS[limit.kind] ?? NaN)
  if (left <= 1 / 3) return 'success'
  return left <= 2 / 3 ? 'suggestion' : undefined
}

// Builds the status line's segments, which read e.g. "▰▰▰▰▰▰▰▱ 91% ⚠  ↻2h10m · ▰▰▱▱▱▱▱▱ 23%  ↻3d4h".
// The warning sign sits right after the percentage of the limit it's about, so it's
// clear which one is running out. If there's still no reading after a reply, the
// account has no plan limits (for example when signed in with an API key).
export const formatUsageLine = (limits: readonly SessionRateLimit[], now: number, hasReplied = false): Segment[] => {
  if (limits.length === 0)
    return [{ text: hasReplied ? 'usage: no plan limits reported' : 'usage: shown after the first reply' }]

  const sorted = [...limits].sort((a, b) => sortPositionOfLimit(a.kind) - sortPositionOfLimit(b.kind))

  return sorted.flatMap((limit, index) => {
    const label = LABELS[limit.kind] ?? `${limit.kind} `
    const bar = `${renderUsageBar(limit.percentUsed)} ${Math.round(limit.percentUsed)}%`
    const warning = limit.percentUsed >= WARN_PERCENT ? ' ⚠' : ''
    const timeUntilReset = formatTimeUntilReset(limit.resetsAt, now)
    const segments: Segment[] = [
      { text: `${index > 0 ? ' · ' : ''}${label}` },
      { text: bar, color: colorByLevel(limit.percentUsed) },
      { text: `${warning}${timeUntilReset ? '  ' : ''}` },
      { text: timeUntilReset && `↻${timeUntilReset}`, color: colorByTimeLeft(limit, now) },
    ]

    return segments.filter(segment => segment.text)
  })
}

// Builds the segments that follow the limits, e.g. " · ctx ▰▰▱▱▱▱▱▱ 25%  92k/367k". Both counts are in tokens.
// Without a limit there is nothing to fill the bar against, so only the count shows.
export const formatContext = (used: number, limit?: number): Segment[] => {
  if (!limit) return [{ text: ` · ctx ${formatTokens(used)}` }]
  const percent = (used / limit) * 100

  return [
    { text: ' · ctx ' },
    { text: `${renderUsageBar(percent)} ${Math.round(percent)}%`, color: colorByLevel(percent) },
    { text: `${percent >= WARN_PERCENT ? ' ⚠' : ''}  ${formatTokens(used)}/${formatTokens(limit)}` },
  ]
}

const formatTokens = (tokens: number) => `${Math.round(tokens / 1000)}k`

const sortPositionOfLimit = (kind: string) => {
  const at = ORDER.indexOf(kind)
  return at < 0 ? ORDER.length : at
}
