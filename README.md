# zen-mcp (our fork)

MCP server that lets Claude drive its own Zen window over WebDriver BiDi. Fork of [sh6drack/zen-mcp](https://github.com/sh6drack/zen-mcp) (MIT), maintained here. Install from this repo, never from npm.

## What we changed
- `zen_launch` opens a real Zen window (never headless) on its own profile, `zen-agent`. Logins stay in that profile; the user's own Zen is never touched. `zen_quit` closes it.
- Zen picks a free control port on 127.0.0.1 each start (upstream: fixed 9222).
- The session is released when the MCP client goes away.
- Dependencies updated to zero known advisories. Dockerfile, registry file and `launch-zen.sh` (it killed the user's Zen) removed.

## Install (Windows, WSL, macOS)
1. `git clone https://github.com/khirsahdev/zen-mcp`
2. `npm ci --ignore-scripts --omit=dev`
3. `claude mcp add -s user zen-browser -- node <path>/server.mjs`

## Limits
- One Claude session drives a machine's agent Zen at a time.
- While it is open, any program on the same computer can drive it. Keep only needed logins in it and `zen_quit` after.
- Sites can see it is automated (`navigator.webdriver` is true); we do not hide it. A human check is passed by a human.

## Pulling upstream
`git fetch upstream`, read the whole diff, `npm audit`, then merge.
