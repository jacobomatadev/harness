---
name: expert-consensus
description: Settle a software design doubt by what the project's referents agree on, with the grade of consensus. Use when a design decision has several defensible options, or the user asks what the referents or best practices say.
---

# Expert consensus

Decide by **consensus**: what the referents agree on, never the first idea or our own taste.

1. State the doubt as questions a source can answer, one per decision.
2. Answer now, from the repo's existing research and what you already know of the referents. Mark "unverified" every claim you did not open.
3. Report per question: the practice in a sentence, its grade, each referent's position, and what the code does today where it departs. Open with whatever clashes with `CODING_STANDARDS.md` or Matt's skills.
4. Recommend the consensus. Where there is none, say so and pick what is cheapest to reverse. The decision is the user's.
5. Only when the user asks to verify, or the decision is hard to reverse, call the Skill tool with "research" for the claims marked "unverified": one background agent per question, then a single verifier that reopens every quote that sets a grade.

## Referents

- The schools of `CODING_STANDARDS.md`: Andrew Hunt and David Thomas, Robert C. Martin, Matt Pocock, John Ousterhout, Alistair Cockburn, Eric Evans, Michael Feathers, Kent Beck, Martin Fowler; and Lauren Tan (poteto).
- The owner of each technology in play.
- The regulator or the standard, where one applies.
- Whoever else the question calls for, named with the reason and reported apart: they never move a grade.

## Grades

- _Unanimous_: three or more independent referents, none against.
- _Majority_: two or more, with a minor voice against.
- _Only X_: one.
- _Disputed_: they disagree.
- _Mandated_: imposed by the platform's owner, a regulator or a standard.
- _Unsettled_: nobody settles it.
