import type { EngineInterface, Register, ThemeKey } from 'claude-code'

const REFRESH_MS = 5_000
const BAR_CELLS = 8
const HIGH_PERCENT = 60
const WARN_PERCENT = 80
let ramLine: { bar: string; color: ThemeKey; details: string } | undefined

// Green, yellow from HIGH_PERCENT, red from WARN_PERCENT. Theme keys, not fixed colors, so they stay readable on light themes.
const colorByLevel = (percent: number): ThemeKey =>
  percent >= WARN_PERCENT ? 'error' : percent >= HIGH_PERCENT ? 'warning' : 'success'

// Returns the value in GiB; /proc/meminfo counts in KiB.
const readField = (meminfo: string, field: string) =>
  Number(meminfo.match(new RegExp(`^${field}:\\s+(\\d+)`, 'm'))?.[1]) / 1024 ** 2

// Returns the GiB held by this Claude process and everything it started (MCP servers, shells, dev servers).
const readSessionUse = async ($: EngineInterface) => {
  // sh is a direct child of Claude, so its parent pid is the session's. PSS, not RSS: RSS counts shared memory once per process.
  const { stdout } = await $.process.run(['sh', '-c', 'echo $PPID; exec ps -eo pid=,ppid=,pss='])
  const [sessionPid, ...lines] = stdout.trim().split('\n')
  const processes = lines.map(line => line.trim().split(/\s+/).map(Number) as [number, number, number])
  const sumTree = (root: number): number =>
    processes.reduce((sum, [pid, parent, kib]) => sum + (pid === root ? kib : 0) + (parent === root ? sumTree(pid) : 0), 0)
  return sumTree(Number(sessionPid)) / 1024 ** 2
}

const refreshRamLine = async ($: EngineInterface) => {
  // Only Linux (WSL included) has this file. Elsewhere, such as on macOS, the line stays hidden.
  const meminfo = await $.fs.read('/proc/meminfo').catch(() => undefined)
  if (!meminfo) return
  const total = readField(meminfo, 'MemTotal')
  // MemAvailable, not MemFree: Linux hands cache back when programs need it, so cache isn't "used".
  const used = total - readField(meminfo, 'MemAvailable')
  const filled = Math.round((used / total) * BAR_CELLS)
  const percent = Math.round((used / total) * 100)
  const bar = '▰'.repeat(filled) + '▱'.repeat(BAR_CELLS - filled)
  const session = await readSessionUse($)
  ramLine = {
    bar: `${bar} ${percent}%`,
    color: colorByLevel(percent),
    details: `${percent >= WARN_PERCENT ? ' ⚠' : ''}  ${used.toFixed(1)}/${total.toFixed(1)}G · session ${session.toFixed(1)}G`,
  }
  $.ui.invalidate('ui.render')
}

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    $.clock.after(1, () => refreshRamLine($))
    $.clock.every(REFRESH_MS, () => refreshRamLine($))

    return next(e)
  })

  // Not $.ui.status: Claude Code puts "⚠ ram-line:" in front of what that shows.
  // A row of its own, not added to props.text: Claude Code draws that in a dull gray.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const above = await next(e)
    if (!ramLine) return above
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {above}
        <Text color="text" wrap="truncate">
          ram <Text color={ramLine.color}>{ramLine.bar}</Text>
          {ramLine.details}
        </Text>
      </Box>
    )
  })
}
