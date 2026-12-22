# claude-status-line

Two small status line mods for [Claude Code](https://claude.com/claude-code). Install either one or both.

```
ram ▰▰▰▰▱▱▱▱ 55%  8.5/15.5G · session 0.2G
▰▱▱▱▱▱▱▱ 15%  ↻3h48m · ▰▰▰▰▰▰▰▱ 87% ⚠  ↻3d4h · ctx ▰▰▱▱▱▱▱▱ 25%  92k/367k
```

Each mod adds its own row and keeps whatever your status line already shows. Colors follow your Claude Code
theme, light or dark. They draw in the terminal only.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install usage --marketplace jesper-chr/claude-status-line
/plugin install ram-line --marketplace jesper-chr/claude-status-line
```

Or from a shell:

```bash
claude plugin marketplace add jesper-chr/claude-status-line
claude plugin install usage@claude-status-line
claude plugin install ram-line@claude-status-line
```

## usage

Your plan's 5-hour limit, then the weekly one: how much is used, and the time until it resets (`↻`).
Then `ctx`: how many tokens the session's context holds, and at how many auto-compact runs.

- Each bar is green, yellow from 60% and red with a `⚠` from 80%.
- The countdown turns blue, then green, as the reset gets closer.
- The `ctx` limit is read from the session. It is lower than the window `/context` shows, because Claude Code
  keeps some of that free: a 400k window compacts at 367k. With auto-compact off, it is the whole window.
- `/usage-line` hides or shows the row, and remembers your choice.
- The numbers appear after the first reply; until then `ctx` shows only its tokens. Without plan limits, such as with an API key, it says so.

## ram-line

RAM in use on the whole machine, not counting cache, and how much of it this Claude Code session holds
together with everything it started (MCP servers, shells, dev servers). Updates every 5 seconds.

- The bar is green, yellow from 60% and red with a `⚠` from 80%.
- **Linux and WSL only.** It reads `/proc/meminfo`, so on macOS it shows nothing.

## Development

```bash
claude plugin validate .
claude plugin test usage
claude plugin test ram-line
claude --plugin-dir ./usage --plugin-dir ./ram-line   # try them in a session
```

## License

MIT
