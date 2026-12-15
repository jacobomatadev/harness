---
source: {{source}}
---

# Design philosophy

This code follows *The Pragmatic Programmer*, Matt Pocock's skills, *Clean Code* and *Clean Architecture*, hexagonal architecture and strategic DDD.

## Easy To Change

Good design is easier to change than bad design. That is the only value; every rule below is a case of it. When two rules disagree, pick what leaves the code easier to change. When you can't know what will change, make the piece replaceable.

## The code

Code becomes hard to change in three ways:

1. **The same knowledge lives in several places**, so one change has to be made in all of them. Fought with **DRY**.
2. **Unrelated things are tied together**, so a change in one forces changes in the others. Fought with **decoupling**.
3. **The code is more complex than the problem it solves**, so every change has to understand and work around that extra complexity first. Fought with **KISS**.

### DRY: every piece of knowledge has one place

DRY is about knowledge, not text. Two pieces of code that look alike but change for different reasons are not duplication, and merging them couples them. Two pieces that look different but encode the same decision are duplication.

- **Names.** Good names are worth the time they take. Each name means just what we chose it to mean, neither more nor less: one word per concept, never two words for one idea or one word for two. A good name reveals intent, never misleads, makes real distinctions instead of noise words, and comes from the problem domain: nouns for things, verbs for actions, questions for booleans (`is`, `has`, `can`).
- **Single source of truth.** Every fact has one source, and everything else is derived from it: computed when needed instead of stored, generated instead of copied by hand. No counts or totals that repeat the data, no state that repeats other state, no type that repeats another layer's. A copy is kept only as a cache that can be rebuilt, or as a snapshot of a fact that must not change later.
- **Uniform access.** Callers ask a module for a value and never know whether it is stored or computed, so that can change without touching them.
- **Comments.** A comment is a failure to express yourself in code, and it repeats what the code says until it lies. Rewrite the code instead: a better name, an extracted function, a type. Commented-out code is deleted, and the why of a decision lives in its ADR.

### Decoupling: changing one thing never forces changing an unrelated one

Two things are decoupled when a change to one leaves the other untouched. Decoupling has two faces: little coupling between modules, and cohesion inside each one, so that what changes together lives together. The tool is hiding what is likely to change behind an interface that is not.

- **Deep modules.** A lot of behaviour behind a small interface, at a clean seam. A module earns its place if deleting it would spread its complexity across its callers. Inside, small functions are fine as long as nothing leaks through the interface; complexity is judged by CRAP, not by line counts.
- **Levels of abstraction.** Business rules sit at the highest level, farthest from I/O; databases, providers and delivery at the lowest, and the lower depend on the higher, never the reverse: the business declares what it needs as a port, adapters translate, and data is validated where it enters. Each module offers a different abstraction from the one below it, and each function stays at one level, reading top-down from intent to detail. Levels are concepts, not a count of layers.
- **Separate construction from use.** The code that does the work never builds its own dependencies or holds its own settings: things are assembled in one place, and values that change live outside the code, read at run time, so changing them needs no redeploy.
- **Side effects.** Return results, don't produce side effects: a function either answers or changes something, never both, unless an operation must be atomic. What decides never reads, writes or calls out; that stays at the edge. Types make invalid states impossible, so nothing has to check for them.
- **Shared state is incorrect state.** What several parts can change at once is where random failures come from. Prefer values that don't change, give each piece of mutable state a single owner that alone writes it, and when it must be shared, protect it in one place, such as a transaction, never in every caller. No order between calls that the domain doesn't require.
- **Between modules.** Tell, don't ask: tell a module what to do instead of reading its state, deciding for it and writing the result back. Talk only to direct neighbours.

### KISS: keep it simple, stupid

No more complexity than the problem needs. Every line is something to read, test, fix and change. Code that isn't needed yet costs all of that and may never pay it back. We want minimal code, and we never over-engineer.

- **Less code.** The best code is the code you don't write. Less code is less to fail and less to maintain, and the simplest design that works is usually the easiest to change.
- **YAGNI.** No abstraction, option or layer until something actually needs it. One adapter means a hypothetical seam. Two adapters means a real one. Don't introduce a port unless at least two adapters are justified (typically production + test). A single-adapter seam is just indirection.
- **Delete what isn't used.** Dead code, unused options and compatibility layers nobody needs are deleted, not kept just in case; git remembers.
- **Don't reinvent the wheel.** Most problems already have a well-known, boring solution: a standard tool, a library or a pattern the community agrees on. Use it before building your own, implement it the way the community does rather than a homemade variant, and name it, so the next reader recognises it; a homemade or clever design is rarely the easiest to change.
- **Edge cases stay at the edge.** A special case never spreads conditionals through the code; it is isolated in its own piece and composed in.

## The work

Working code isn't enough. We program strategically: every change is also an investment in the design, never only a task finished as fast as possible.

### Working on the code

Never code blindfolded: understand the application and the tools you use well, and change them deliberately.

- **Don't be a slave to history.** Existing code doesn't dictate future code: follow it where it is good, and where it no longer fits, replace it instead of copying it or building around it.
- **Know why it works.** Never program by coincidence: understand the code you change and know why your change works, not just that it seems to. Don't assume it, prove it: what you rely on is tested or checked.
- **Fail loudly.** Never hide a failure behind a catch-all exception or an invented success value: a failure nobody sees can't be fixed. Dead programs tell no lies.
- **Make it work, make it right.** In that order and in small steps: a failing test first, the simplest code that makes it pass, then cleaning up without changing behaviour. Never take a step longer than you can see the end of.
- **Tests describe behaviour.** Test code is as important as production code, and dirty tests are worse than none. Tests cross the same interface as callers; they break when behaviour changes and survive when structure does. Mock only what you don't own, at the edge; a test that can't fail checks nothing, and mutation testing shows which tests really do.

### Software rot

Left alone, code decays: its complexity grows unless work is done to reduce it. It decays in two ways, and each has its defence.

- **Don't live with broken windows.** A bad design, a wrong decision or poor code left unrepaired tells everyone, human or agent, that nobody cares, and the decay spreads. Fix it as soon as you see it, even when it isn't part of today's task: all the code is ours, not just the part we were asked to change. If there is no time, board it up so it can't spread.
- **Leave the campground cleaner than you found it.** Writing the code well is not enough; it has to be kept clean over time. If every change leaves the code a little cleaner than it found it, not only the part of the task but everything it passes through, the code cannot rot. The cleanup can be small: a better name, a function split in two, a duplication removed, a condition made clear.
- **Tidy first.** Make the change easy (this may be hard), then make the easy change. Every change is either structural, rearranging code without changing what it does, or behavioural, adding or modifying what it does. They never share a commit, structural changes come first, and the tests run before and after them to prove nothing else changed.
- **Don't be a boiled frog.** Code also decays one reasonable step at a time, with no single change to blame, and nobody notices the water heating. Detecting it is never done once and for all: we keep looking for better signals, metrics and reviews that show the code getting harder to change, and keep refining them as the code grows.

## Patterns

We reach for a pattern only when its situation appears, always in its canonical form: patterns are well understood precisely because they have been implemented the same way many times.

- **Strategy**: behaviour varies today; in Python or TypeScript, a function.
- **State machine**: something moves through explicit states and transitions (a reducer in React).
- **Pipeline**: data goes through fixed transformation steps.
- **Decorator**: a cross-cutting concern added without touching what it wraps.
- **Command and handler**: an intent as data, carried out by one handler that returns the changes.
- **Unit of work**: the changes of one operation are saved together, or not at all, checking that nothing changed meanwhile.
- **Repository**: the domain asks for its objects, never for database queries.
- **Registry**: a list of interchangeable pieces the core runs without knowing them, built at the composition root and passed in, where order never matters; never a global lookup.

What these meant in real changes: [CODING_CASES.md](CODING_CASES.md).
