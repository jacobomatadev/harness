# harness

A coding harness for Claude Code, installed as a plugin. It gives a session the skills that keep a codebase to one coding standard.

| Skill | What it does |
|---|---|
| `boy-scout` | Fixes code that breaks the coding standards, with a pin, a rule and a refactor. |
| `expert-consensus` | Settles a design doubt by what the project's referents agree on, with a grade of consensus. |
| `setup-harness` | Sets a project up for the harness. Coming soon. |

## Requirements

Matt Pocock's skills, from [mattpocock/skills](https://github.com/mattpocock/skills). The harness relies on them and does not bundle them. Install them first and run their `setup-matt-pocock-skills`.

## Install

```
/plugin marketplace add jacobomatadev/harness
/plugin install harness@harness
```

## License

MIT. See [LICENSE](LICENSE).
