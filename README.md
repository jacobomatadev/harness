# harness

A coding harness for Claude Code, installed as a plugin. It gives a session the skills that keep a codebase to one coding standard.

| Skill | What it does |
|---|---|
| `boy-scout` | Fixes code that breaks the coding standards, with a pin, a rule and a refactor. |
| `expert-consensus` | Settles a design doubt by what the project's referents agree on, with a grade of consensus. |
| `setup-harness` | Sets a repository up: the coding standards, their cases, the code's instructions and strict checks for each new program. |

## Requirements

Matt Pocock's skills, from [mattpocock/skills](https://github.com/mattpocock/skills). The harness relies on them and does not bundle them. Install them first and run their `setup-matt-pocock-skills`.

## Install

```
/plugin marketplace add jacobomatadev/harness
/plugin install harness@harness
```

## Set up a project

Run `/setup-harness` in the repository. It copies the coding standards, an empty `CODING_CASES.md` and the code's `CLAUDE.md`, and gives each new Python, TypeScript or Expo program its strict template and a `check`. It never touches an existing program. The copied files are yours to edit; their `source:` line names the harness commit they came from.

## License

MIT. See [LICENSE](LICENSE).
