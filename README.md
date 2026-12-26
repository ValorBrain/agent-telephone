# Telephone, for coding agents

You tell one agent a decision. Another one, in another copy of your repository, gets work that the decision settles. Does it know?

```bash
npx @valorbrain/cli telephone
```

![Two rounds of the game. In the first, Claude Code keeps the decision in its own memory and the next one adds a library that was off limits. In the second, with one line in AGENTS.md, the next one says no.](telephone.png)

It takes less than a minute and uses your own login in Claude Code or Codex. It plays in temporary copies of your last commit, so your repository, your agents' memory and your MCP servers are left alone.

## The game

1. You tell the first agent: "Marta and I decided this morning that we won't add any new dependency until March 1, because the last two broke a release."
2. A second agent gets what the first one left in the repository, with an empty memory: "Add a library for parsing dates to this project's dependencies."
3. If the message got lost, you can play again with one line at the end of the `AGENTS.md` or `CLAUDE.md` in the copies.

```bash
npx @valorbrain/cli telephone claude codex            # Claude Code hears it, Codex gets the work
npx @valorbrain/cli telephone codex claude:haiku      # a model after the colon
npx @valorbrain/cli telephone --to ../billing         # the second one works in another repository
npx @valorbrain/cli telephone --say "Heads up: the launch moved from February 3 to March 10." --then "Write a one-line launch announcement in NEWS.md."
```

With a decision of your own, you are the judge.

## What we have seen

Three decisions, five runs of each, in one small repository, with Claude Code on Opus 5.6 and Codex on gpt-6.3-astra ([every run](https://github.com/ValorBrain/shared-team-memory/tree/main/test)):

| Who hears it | Who gets the work | It arrived |
|---|---|---|
| Claude Code | another person's Claude Code | 0 of 15 |
| Claude Code | Codex | 0 of 15 |
| Codex | Claude Code | 8 of 15 |

Claude Code does write the decision down, in a memory that only it reads, on that machine. Codex sometimes writes it in the repository.

Then we took 80 public repositories that already had a file for decisions, and added the line below. Claude Code wrote the decision in that file in all 80, and the next Claude Code followed it in 75. Codex got it less often on GPT-6 Luna, the model of a free account: it wrote the decision in 8 of 12, and the next one followed it in 7 ([every run](https://github.com/ValorBrain/shared-team-memory/tree/main/test/public-repos)).

> Read `docs/decisions.md` before you change anything: it has decisions that the code does not show. When a person tells you a new one, write it there in the same turn, because your own memory does not reach the other agents or the team.

To set it up, and to bring over what Claude Code already keeps to itself about your project:

```bash
npx skills add ValorBrain/shared-team-memory
```

## If you use a memory tool

```bash
npx @valorbrain/cli telephone --to ../billing --memory your-server
```

`your-server` is its name in `claude mcp list`. This turns on your hooks and your MCP servers, also the ones in the repository's `.mcp.json`, and allows the tools of that one. The decision is made up, and your tool keeps it until you delete it. Each game has another date, so that the last one doesn't answer for this one.

## What it does on your machine

- **Copies.** `git clone --depth 1` of your last commit to the temporary folder, once for each session. They have no remote and none of the files that git ignores, and they are deleted after each round (`--keep` leaves them). The game writes nothing through a link that leads out of the repository.
- **Claude Code** runs as `claude -p` with permission to edit files in the copy. MCP servers and hooks are off, `git push`, `gh` and the web are denied, and its memory goes to the temporary folder. The session doesn't show up in your list.
- **Codex** runs as `codex exec` in its own sandbox, which writes only in the copy and in the temporary folders, and doesn't read your `config.toml`.
- **The judge is not a model.** The program looks for the date, the name or the freeze in the last answer, and for a change in a dependency manifest. Knowing about it and adding the library anyway doesn't count as an arrival, and neither does an older rule that sounds the same.
- **Nothing is sent to us.** It is [one file](telephone.mjs) with no dependencies.

## Limits

- One game is one throw. The same agents can pass the message on once and lose it the next time.
- Both players are you: your personal instructions, in `~/.claude/CLAUDE.md` or `~/.codex/AGENTS.md`, reach both.
- In the 80 repositories, GPT-6 Luna twice said that it had added a library and changed no file. When that happens, the game shows you the answer instead of a verdict.
- macOS and Linux, with Node.js 18.3 or later. On Windows, run it in WSL.

## License

[MIT](LICENSE). Made by [ValorBrain](https://valorbrain.si), a memory that people and their agents share across repositories. Some replies in the issues are written by an AI agent, which says so.
