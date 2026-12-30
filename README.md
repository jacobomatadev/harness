# harness

A coding harness for Claude Code and Codex, installed as a plugin. It gives a session the skills that keep a codebase to one coding standard.

| Skill | What it does |
|---|---|
| `boy-scout` | Fixes code that breaks the coding standards, with a pin, a rule and a refactor. |
| `expert-consensus` | What the experts recommend before a design decision, from a subagent that hears only the problem. |
| `setup-harness` | Sets a repository up: the coding standards, their cases, the code's instructions and strict checks for each new program. |

## Atlas

Atlas, the architecture viewer in [`tools/atlas`](tools/atlas), draws the repository it is called from: each program whose imports import-linter or dependency-cruiser check, its modules, interfaces, data model and rules, and what changed against `origin/HEAD`, named by the branch it points to. A program keeps its sources in `src/` and its tests in `tests/`. It needs `uv`, `node` and `npm`, and installs its own dependencies on first run.

To open it in Claude Code's preview, `/setup-harness` adds [`tools/atlas/launch.json`](tools/atlas/launch.json) to the `configurations` of the project's `.claude/launch.json`. It serves the viewer the plugin updated last, in any scope, so it follows plugin updates. Codex has no such preview: run `tools/atlas/serve` from the plugin Codex installed, under `~/.codex/plugins/cache/harness/harness/`. A clone without `origin/HEAD` sets it with `git remote set-head origin --auto`.

To review a proposal, write it as interfaces in code and add `#lens=changes` to the URL the preview opened, `http://localhost:4410` unless another session holds that port: it draws only what the copy changes, each changed file closed with its interface in colour, and frames it. `?head=<revision>` before the hash draws a branch or commit instead of the copy, so alternatives on their own branches open side by side. The hash also takes `lens=model`, `open=<ids>` and `module=<id>`; changing it reads the code again.

Its code reader opens a file in the editor that is running, or in the one `LAUNCH_EDITOR` names, at the line it shows.

It keeps what it read of each program by its contents, in `tools/atlas/node_modules/.cache`, so only a program that changed is read again; the browser keeps the layouts it drew.

`tools/atlas/snapshot --help` prints the drawing for a chat instead.

## Requirements

Matt Pocock's skills, from [mattpocock/skills](https://github.com/mattpocock/skills). The harness relies on them and does not bundle them or declare them as a plugin dependency, so a project that copies them into its own skills doesn't get them twice. Install them first and run their `setup-matt-pocock-skills`: `/setup-harness` refuses a repository without its `docs/agents/`.

## Install

In Claude Code:

```
/plugin marketplace add jacobomatadev/harness
/plugin install harness@harness
```

In Codex, which reads the same manifests:

```
codex plugin marketplace add jacobomatadev/harness
codex plugin add harness@harness
```

## Set up a project

Run `/setup-harness` in the repository, or `$setup-harness` in Codex. It copies the coding standards, an empty `CODING_CASES.md` and the code's `CLAUDE.md`, and gives each new Python, TypeScript or Expo program its strict template and a `check`. It never touches an existing program. The copied files are yours to edit; their `source:` line names the harness commit they came from.

## Releases

Every commit on `main` is a release: neither [`.claude-plugin/plugin.json`](.claude-plugin/plugin.json) nor [`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json) sets a `version`, so Claude Code versions the plugin by its commit. A project gets each release in the background with `"autoUpdate": true` on the `harness` entry of `extraKnownMarketplaces` in its `.claude/settings.json`; `claude plugin marketplace update harness && claude plugin update harness@harness` gets it at once, and `codex plugin marketplace upgrade harness` in Codex.

## License

MIT. See [LICENSE](LICENSE).
