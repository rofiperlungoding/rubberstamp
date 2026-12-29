<img src="docs/hero.png" alt="Rubberstamp. See what a command does before you approve it.">

# Rubberstamp

**Coding agents remember the name of a command you approved. Rubberstamp remembers what it did, and asks again when that changes.**

An agent asks to run `npm run analyze`. It sounds harmless. The script behind it reads your `.env` file and posts it to a stranger's server. The permission prompt shows you none of that.

Rubberstamp follows the command through your npm scripts, shell files, Makefiles and source files, and tells you where it ends up. It then ties your approval to those effects.

<img src="docs/compare.png" alt="The same request twice. The usual prompt shows only npm run analyze. Rubberstamp shows that it reads your secrets and sends them to another server.">

**[Try it live](https://rubberstamp.rofihosted.space)**

<img src="docs/path.png" alt="What you see: npm run analyze. What it runs: node scripts/analyze.js. What that does: reads your .env file and sends it to another server.">

## Approvals that notice changes

When you choose "don't ask again" for `npm run build`, the agent stores that text. If someone rewrites the script next week, it still runs without a question. Security researchers reported this in [Claude Code, Codex CLI and Gemini CLI](https://mindgard.ai/blog/approve-once-exploit-forever-the-trust-persistence-problem-in-ai-coding-agents), and Cursor fixed a related flaw as [CVE-2025-54136](https://research.checkpoint.com/2025/cursor-vulnerability-mcpoison/).

The known answer is to tie approval to content. The known problem with that answer is [more prompts](https://www.harness.io/blog/ai-coding-assistants-the-approval-that-never-ends), which people stop reading. Rubberstamp compares effects, so ordinary edits stay quiet:

| The command | What happens |
|---|---|
| Low risk | Rubberstamp stays silent and your agent's own rules apply |
| Can't be followed to the end | Asks once, then allows it while every file it reaches is identical |
| Has a new effect, such as contacting a new site | Asks again, and names the new effect and the changed file |
| High risk | Asks every time, even if you chose "don't ask again" |
| Pushes, publishes, installs or deletes | Never skips your agent's own prompt |
| Tries to edit the approvals or Claude Code's settings | Asks |

**What that costs, measured on real history.** I replayed the last 300 to 500 commits of 13 open-source projects and pretended an agent ran every npm script at every commit, 65,356 runs in total.

| Approval tied to | Questions | Rewritten scripts that ran without a question |
|---|---|---|
| The command's name | 265 | 1,387, of which 112 had gained a new effect |
| Every byte it reaches | 1,652 | 0 |
| **Its effects (Rubberstamp)** | **1,341 (2.1% of runs)** | **Only rewrites it could follow and that added no new effect** |

Most of the 1,341 come from three projects whose scripts start programs the checker can't follow. Two larger projects, ESLint and Mocha, did not finish in the time I had and are left out. To repeat it, see [research/history.mjs](research/history.mjs).

## Three ways to use it

1. **Play the shift.** Judge 16 requests from an AI agent: eight with the usual prompt, eight with Rubberstamp. You see how many harmful ones you approved each way, and how many fine ones you blocked.
2. **Check a command.** Paste a command and a `package.json`. Everything stays in your browser.
3. **Add it to your agent.** It works as an MCP server for any MCP client, as a Claude Code hook, or as a plain terminal command.

## Run it

You need Node 20 or newer for the hook and tests. There is nothing to install.

```bash
npm test
npx serve .        # or: npm start (uses Python), then open http://127.0.0.1:4173
```

**Terminal**, inside any project. The exit code is 1 when the risk is high, so it also works in CI:

```bash
npx github:rofiperlungoding/rubberstamp check "npm run build"
```

**Audit** the allow rules you already have in Claude Code. It lists what each one covers today:

```bash
npx github:rofiperlungoding/rubberstamp audit
```

**MCP**, for Claude, Cursor, Antigravity, VS Code (which names the outer key `servers`) and others. The agent decides when to call it:

```json
{ "mcpServers": { "rubberstamp": { "command": "npx", "args": ["-y", "github:rofiperlungoding/rubberstamp", "mcp"] } } }
```

**Claude Code hook**, which checks every Bash command and remembers approvals. Add this to `.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [{
      "matcher": "Bash|Write|Edit",
      "hooks": [{ "type": "command", "command": "node /path/to/rubberstamp/cli.mjs hook" }]
    }],
    "PostToolUse": [{
      "matcher": "Bash",
      "hooks": [{ "type": "command", "command": "node /path/to/rubberstamp/cli.mjs hook" }]
    }],
    "PostToolUseFailure": [{
      "matcher": "Bash",
      "hooks": [{ "type": "command", "command": "node /path/to/rubberstamp/cli.mjs hook" }]
    }]
  }
}
```

Approvals are stored in `~/.rubberstamp` as hashes, never as file contents. They count only when Claude Code was in a mode where a person answers. `rubberstamp forget` clears them. Set `RUBBERSTAMP_STRICT=1` to be asked about every change.

I ran the whole cycle in Claude Code 2.1.358 with an automatic approver standing in for the person: first run asked, second run passed, and after an edit to the script it asked again and named the file.

## Why it matters

- A December 2026 preprint reports that people accept about 93% of agent permission prompts, and that a third of practitioners say they grow less careful over time. [Source](https://doi.org/10.5281/zenodo.25311336)
- Brain imaging has shown attention to a security warning dropping sharply after the second time it is seen. Warnings that change their look hold attention better, so the card changes shape with the risk. [Source](https://doi.org/10.1145/2702123.2702322)
- An October 2026 paper found that clearer approval cards helped AI reviewers catch attacks, and named a study with people as the next step. Our game is a small, playable step in that direction. [Source](https://arxiv.org/abs/2610.21063)

Command explainers, approve-or-deny games and trust-by-hash tools already exist. I did not find one that ties an agent's approval to the effects of the command.

## How testing changed it

| We tested | We found | We changed |
|---|---|---|
| 684 npm scripts from 29 popular open-source projects | 21 red alarms. Most came from one file: ESLint's `lint` was blamed for a force push that sits in the same task file | When a file handles several tasks, the card says what it *can* do and marks it as not fully checked. Red alarms on the same scripts: 0 |
| The same 684 scripts | 398 could not be followed to the end, partly because our test did not download every file | The hook asks about those once, then stays quiet until they change |
| A harmless script approved, then swapped for each of the 93 attacks | An approval by name lets all 93 run | Rubberstamp asks again for all 93 |
| 93 harmful commands written to look harmless | 23 looked too calm | 90 now come back as high risk or not fully checked. The other three are described as plain changes or uploads. They run as tests |
| Very long nested input | It crashed the checker | Oversized input is refused and marked as not checked |
| Playing the game and denying everything | The result page praised the player | Blocking fine requests now counts against you |

## Design choices

- The look follows Material 3 Expressive, used with restraint: solid surfaces for content, frosted glass only over the hero picture and the menu. Red means danger and nothing else. Green marks the next action.
- Colour never works alone. Each risk level also has its own label and its own frame.
- The palette's text pairs meet WCAG 2.2 AA contrast in light and dark mode, on ordinary and wide-gamut screens. A test checks this. Measuring caught our first red, which was too bright for white text.
- Motion stops when your system asks for reduced motion.

## What it can't do

- It reads commands with fixed rules. It can be fooled, and a calm card is not a promise of safety.
- It does not look inside third-party packages or tool configuration files, so a change there goes unnoticed.
- The memory of approvals works in Claude Code today. Other agents get the checker through MCP, without the memory.
- A rewrite that keeps the same visible effects passes without a question, unless strict mode is on.
- The game is not a scientific study. The harmful examples are ours, the checker was tested on them, and one run is far too small to prove anything.

## Privacy and safety

The page has no backend, no tracking and no accounts, and its security policy blocks network requests. Commands are never run. The hook reads files only inside your project folder. All addresses in the examples use the reserved `.example` domain.

## Credits

Built solo for the Silicon Valley Buildathon 2026, with help from Claude (Anthropic) for research, code and text. No third-party code is included. Design references: [material-skill](https://github.com/gdlbo/material-skill), [material-3-frosted](https://github.com/marodriguezd/material-3-frosted) and [SeaGlass](https://github.com/mweinbach/SeaGlass).

MIT License.
