---
name: boy-scout
description: Fix code that breaks CODING_STANDARDS.md or the consensus of `/expert-consensus`. Use whenever you meet such code, while exploring, grilling, specifying or reviewing, even outside your task.
---

# Boy scout

Quotes are poteto's (pstack, MIT).

"The structure changes. The behavior does not."

1. **Find the spread.** "Assume every contributor is an agent that sees only the files it opened, copies the nearest example, and takes the shortest path that compiles." Search the whole codebase for the same pattern. Done when you can list every place it appears.
2. **Make it red**, when it appears in more than one place. Pick the strongest that fits, with the tool below: a type, "so the bad state can't be written"; an import contract, so "the wrong import fails"; else a lint rule "whose error names the file, type, or function to use instead". Run the checks: red on every place from step 1, and only there. It lands with every place fixed; when that is too big for this change, drop it and open an Issue naming the pattern and its places. When nothing can catch it, refactor only; if the case showed what an unclear standard meant, add it to `CODING_CASES.md`.

   | To forbid | Python | TypeScript |
   |---|---|---|
   | An import | an import-linter contract | `no-restricted-imports`, or dependency-cruiser |
   | An API | ruff's `banned-api` with its `msg` | `no-restricted-syntax` |
   | A code pattern | an ast-grep rule with its `message` | a `no-restricted-syntax` selector with its `message` |

3. **Pin.** "Pin the behavior contract first." "If the area has no coverage, write the pin before touching structure. Type check and lint are not a pin." Done when a test covers what every place does today, and passes.
4. **Refactor** every place, judged like the Standards axis of `/code-review`, until the pin and every check are green. "Spot-check every rename against the actual files. Renames silently miss usages in strings, prose, and back-references." "If the cleanup reveals a missing feature or a real bug, split it out": open an Issue for it.
5. **Keep it only if it pays.** "If the diff does not lower reader load somewhere, revert it." Otherwise commit the pin, then the refactor, then the rule, each green and apart from the task's own commits, saying the behaviour is unchanged.

**Reply:** the places, the pin, the rule or the Issue, and where reader load fell.
