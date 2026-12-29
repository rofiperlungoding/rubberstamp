<img src="docs/hero.png" alt="Rubberstamp. See what a command does before you approve it.">

# Rubberstamp

**AI agents ask. People click yes. Rubberstamp shows what they are saying yes to.**

An agent asks to run `npm run analyze`. It sounds harmless. The script behind it reads your `.env` file and posts it to a stranger's server. The permission prompt shows you none of that.

Rubberstamp follows the command through your npm scripts, shell files, Makefiles and source files, and tells you where it ends up.

<img src="docs/compare.png" alt="The same request twice. The usual prompt shows only npm run analyze. Rubberstamp shows that it reads your secrets and sends them to another server.">

**[Try it live](https://rubberstamp.rofihosted.space)**

<img src="docs/path.png" alt="What you see: npm run analyze. What it runs: node scripts/analyze.js. What that does: reads your .env file and sends it to another server.">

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

**MCP**, for Claude, Cursor, Antigravity, VS Code (which names the outer key `servers`) and others. The agent decides when to call it:

```json
{ "mcpServers": { "rubberstamp": { "command": "npx", "args": ["-y", "github:rofiperlungoding/rubberstamp", "mcp"] } } }
```

**Claude Code hook**, which checks every Bash command. Add this to `.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [{
      "matcher": "Bash",
      "hooks": [{ "type": "command", "command": "node /path/to/rubberstamp/cli.mjs hook" }]
    }]
  }
}
```

The hook forces a question only when the risk is high. For everything else it leaves a note, or says nothing. It never approves a command.

## Why it matters

- A December 2026 preprint reports that people accept about 93% of agent permission prompts, and that a third of practitioners say they grow less careful over time. [Source](https://doi.org/10.5281/zenodo.25311336)
- Brain imaging has shown attention to a security warning dropping sharply after the second time it is seen. Warnings that change their look hold attention better, so our card changes shape with the risk. [Source](https://doi.org/10.1145/2702123.2702322)
- An October 2026 paper found that clearer approval cards helped AI reviewers catch attacks, and named a study with people as the next step. Our game is a small, playable step in that direction. [Source](https://arxiv.org/abs/2610.21063)

Command explainers and approve-or-deny games already exist. We combine two things we did not find together: following a command through project scripts to its effects, and letting people compare both kinds of prompt themselves.

## How testing changed it

| We tested | We found | We changed |
|---|---|---|
| 684 npm scripts from 29 popular open-source projects | 21 red alarms. Most came from one file: ESLint's `lint` was blamed for a force push that sits in the same task file | When a file handles several tasks, the card says what it *can* do and marks it as not fully checked. Red alarms on the same scripts: 0 |
| The same 684 scripts | 398 could not be followed to the end, partly because our test did not download every file | The hook stopped asking about those. Asking about everything would cause the fatigue we want to fix |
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
- It does not look inside third-party packages or tool configuration files.
- The game is not a scientific study. The harmful examples are ours, the checker was tested on them, and one run is far too small to prove anything.

## Privacy and safety

The page has no backend, no tracking and no accounts, and its security policy blocks network requests. Commands are never run. The hook reads files only inside your project folder. All addresses in the examples use the reserved `.example` domain.

## Credits

Built solo for the Silicon Valley Buildathon 2026, with help from Claude (Anthropic) for research, code and text. No third-party code is included. Design references: [material-skill](https://github.com/gdlbo/material-skill), [material-3-frosted](https://github.com/marodriguezd/material-3-frosted) and [SeaGlass](https://github.com/mweinbach/SeaGlass).

MIT License.
