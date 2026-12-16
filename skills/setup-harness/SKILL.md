---
name: setup-harness
description: "Set a repository up for the harness: the coding standards, their cases, the code's instructions and strict checks for each new program. Run once per repository, and again for each new program."
disable-model-invocation: true
---

# Setup harness

Copy into the repository what must be its own and editable:

- **`CODING_STANDARDS.md`** at the root of the code, for whoever implements and for `/code-review`.
- **`CODING_CASES.md`**, empty with its rule of entry, linked from the last line of the standards.
- **The code's `CLAUDE.md`**, with `AGENTS.md` linked to it, naming the `check` of each program.
- **For each new program**, the template of its language, strict from its first line, and its `check`: Python (ruff, mypy, ast-grep, import-linter, pytest), TypeScript (prettier, typescript-eslint, tsc, dependency-cruiser, vitest), or TypeScript with Expo's base for an Expo program.

Then join Atlas, the architecture viewer, to `.claude/launch.json` and set `origin/HEAD` when the clone lacks it.

Every copied document, configuration and script carries `source: jacobomatadev/harness@<commit>`, in its front matter, a comment or, in `package.json`, a `"//"` key. The code templates (`src/`, `tests/`) can't: their own no-comments rule forbids it. Nor can the viewer's entry in `.claude/launch.json`: JSON has no comments, and the entry is the plugin's own, replaced on each run.

This is a prompt-driven skill around a deterministic script, [write](write). Explore, present what you found, confirm with the user, then run it.

## Process

### 1. Explore

Read whatever exists; don't assume:

- Matt Pocock's skills: `/code-review`, `/tdd` and `/to-spec` among your available skills. If they are missing, stop: the user installs them from [mattpocock/skills](https://github.com/mattpocock/skills).
- `docs/agents/`: the output of `setup-matt-pocock-skills`. If it is missing, stop: the user runs `/setup-matt-pocock-skills` first. The script refuses without it too.
- The root of the code: where the programs live, the repository root unless the code has a folder of its own (such as `code/`). Is there already a `CODING_STANDARDS.md`, `CLAUDE.md` or `AGENTS.md` there?
- The programs: folders under the root of the code with a `pyproject.toml` or a `package.json`, outside `node_modules`. Note which have code and which have a `check`, and which sit above a folder where a new program could go.

### 2. Present findings and ask

Summarise what is there, then ask, one question at a time, leading with your recommendation:

- **The root of the code**, when it isn't obvious.
- **The new programs**: their folders, relative to the root of the code, and their language: Python, TypeScript, or Expo when the program is an Expo app. A new program is a folder that doesn't exist yet or is empty.

Existing programs are never touched: the templates are strict, and adopting them on old code would open thousands of errors in what already works. Say so when the user names one; a new program can sit beside it.

### 3. Confirm

Show the files the script will write and the `check` line of the code's `CLAUDE.md`. Let the user change the folders before writing.

### 4. Write

Run, from the repository:

```sh
<this skill's folder>/write <root of the code> --python <folder> --typescript <folder> --expo <folder>
```

Each flag repeats, once per new program. The script refuses an existing program before writing anything. It keeps a `CODING_STANDARDS.md` or `CODING_CASES.md` already there, adds the harness's instructions to an existing `CLAUDE.md` or `AGENTS.md` and links the other name to it, and locks each new program's dependencies.

Then:

- The composition root is `src/main.py` or `src/main.ts`, and its test sits in `tests/`: tell the user it is the only place that reads the environment.
- When the code's `CLAUDE.md` was kept, add the new `check` paths to its line that says when a change is done.
- When an existing program has its own `check`, add it to that line too.
- When the script warns that a new program is inside an existing one, that program's configurations may cover the whole tree (a `tsconfig.json` without `include`, eslint over `./**`, ruff or mypy over `.`) and pick the new program up. Run its typecheck and lint. If they fail or now check the new folder, show the user the smallest exclusion of that folder (`exclude` in `tsconfig.json`, `ignores` or `ignorePatterns` in eslint, `extend-exclude` in ruff, `exclude` in mypy) and apply it once they confirm. Excluding is not hardening: it keeps the existing code behaving as before. Then run them again.

### 5. Done

Run each new program's `check`; the setup is done when every one passes. Tell the user what was written, that the copied files are theirs to edit, and that the `source:` line says which harness commit they came from.
