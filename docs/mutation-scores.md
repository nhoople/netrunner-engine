# Mutation scores

Mutation testing (CR audit tool 1.9) shows whether the tests check the engine's outcome or only the shape of its code. Stryker changes one piece of a helper at a time, such as flipping a condition or dropping a call, and runs that area's tests. A mutant that survives is a change no test noticed.

Every run is in CI, never on your own computer (one local run took about 7 hours), and only the engine has mutation tests:

| When | What is mutated | Who acts on the survivors |
| --- | --- | --- |
| [Every pull request](#on-every-pull-request) | The `src/` lines it changes, and the statements that call a function it changed | The session that wrote the change, before it merges: a survivor fails the pull request |
| [Every night](#the-whole-engine-nightly) | A seventh of `src/`, so all of it once a week | The plan's coordinator, who files them under the area that owns the file; the run fails on nothing it finds |
| [By hand](#running-an-area) | The files or line ranges you name, such as an area's helpers | The session that started it |

Each Phase 3 area records its score here when it starts (the per-area recipe, step 2) and again when it closes. An area's exit criteria ask for no surviving mutants in the helper's CR-cited branches.

## On every pull request

CI's `mutation` job (TL-test-speed) mutates what a pull request changes: the `src/` lines it changes, and each statement in `src/` that calls a function it changed (of a statement longer than 20 lines, such as a table of timing steps, only the function or entry the call sits in). `scripts/mutation-scope.ts` finds them and writes `reports/mutation/pr-scope.json`. A mutant that survives, that times out by the clock ([what counts as caught](#what-counts-as-caught)), or that no test runs, fails the PR. Callers of a function called from more than 20 statements are left out, and the job's log names it. A mutant that cannot change behaviour is turned off where it sits, with the reason: `// Stryker disable next-line <mutator>: <why>`.

A plain log line needs no such comment, here or in the nightly run. Tests check the state and never the text log, so no test could catch a change to one, and `stryker/log-lines.mjs` has Stryker ignore every mutant inside a `log(state, ...)` statement, the one that deletes it, and the one that empties a block of nothing but such statements. The line must be plain: the engine's own `log`, with arguments that only read values and build text. An assignment, `++`, `new`, or a call to an engine function other than `openCardName` and `countersOn` makes it an ordinary line, whose mutants all run; the file lists what is allowed. The code around a log line is mutated as before, so `if (x) log(...)` keeps the mutants of `x`, and so does text worked out before the call.

It starts with the test shards, not after them, on 4 to 8 runners (TL-test-speed-2, TL-ci-rounds), so a push's survivors come in the same round as its test failures. `stryker/pr-run.mjs` gives each runner a share of the scope, packed by the nightly cost table (`prShard` in `stryker/pr-plan.mjs`), and runs `stryker/pr.config.mjs` on it:

- **How many runners.** CI starts 8. A scope uses one for each 45 minutes of mutants by the cost table, and no fewer than 4 (`prShards`); the others stop in a minute or two with nothing to do. A runner may start Stryker twice, at 17 to 26 minutes each, so 45 minutes of mutants is about 95 in all, half the 180-minute limit. A scope over 360 minutes still gets 8, so a very large one can still be stopped at the limit: split the pull request.
- **Large entries.** An entry that would take more than a runner's even share is cut into parts by line (`prParts`), so one large file no longer fills one runner until its 180 minutes are up. A mutant in code that runs when the module loads counts 3 minutes more there (`AT_LOAD_MINUTES`): the cost table comes from the nights, which leave most of those out. Stryker itself leaves out a mutant that crosses the edge of a line range, so a runner with a part also mutates up to the end of any mutant that starts in it, and `stryker/part-lines.mjs` has Stryker ignore the code there that is another runner's. Every mutant is in exactly one runner's report. The lines are dealt out in turn, about 6 minutes of neighbouring lines at a time (`DEAL_MINUTES`), because mutants no test catches come in clusters: with one block of lines each, a runner had 13 in a row that ran every test and was stopped at 180 minutes, while others took 50 (CI run 51733686392). The runner's log and list name a part as `<entry>@<first line>-<last line>,<first line>-<last line>...`.
- **Tests.** A runner runs every test file, the likeliest to fail first ([below](#the-likeliest-tests-first)). When the coverage map leaves out more than three quarters of the test files (`NARROW_BELOW` in `stryker/pr-plan.mjs`), it runs only those that covered its files in their last nightly run, and every test file changed since. A mutant runs only the tests that cover it either way, so narrowing shortens nothing but Stryker's first pass over the tests, and a narrowed run that leaves a mutant open is thrown away: in CI runs 51537415577, 51569604410 and 51595108986 the map kept 78% to 99% of the files, and 11 of 12 runners ran again in full with the same results. In run 51661843399 it kept 48%: narrowing saved 5 to 8 minutes a runner, and 3 of 4 ran again in full after 52 to 77. The nightly `coverage-map` job keeps that list in the Actions cache (`stryker/coverage-map.mjs`). A file the map does not hold yet runs every test, and so does a commit git cannot compare; the runner's log says which, and names the file or the commit. Changed lines with no mutant to run (a comment, an import, a type, a plain log line, a line whose mutants a comment turns off) are left out before the split, and the runner's log names them (`withMutants` in `stryker/pr-plan.mjs`): a runner given only those would run its tests once and mutate nothing. A file with no mutants (types alone) goes the same way: Stryker never reports one, so the map cannot hold it.
- **Reuse.** When nothing but test files and Markdown changed since the runner's last results on this pull request, Stryker reuses them (its `incremental` mode) and tests only the mutants a changed test could kill.
- **Same verdict.** When a runner whose tests were narrowed, or whose results were reused, finds anything but a pass, it runs its share again with every test and nothing reused, and that run's verdict stands. A narrowed run's time limits come from its own shorter dry run, and in one run mutants that survived every test timed out instead, so a time-out is not a pass there either. So a narrowed or reused run passes and fails exactly where a full one would.

- **Static mutants.** A static mutant changes code that runs when a module loads. Stryker runs every test against one, even when tests also cover it on their own: in one run 45 of them in `src/api/library.ts` each ran 10,281 tests, 22 hit the time limit, and a time-out counted as caught then, so real survivors passed. A runner now gives a static mutant only the tests that cover it (`ignoreStatic`), as the nightly run does. Those that no test covers on its own then get a second Stryker run against every test, with a longer time limit, and the runner fails if one is still untried. That run starts with the three test files that caught most of them before (`AT_LOAD_FIRST` in `stryker/likely-tests.mjs`): the nights leave these mutants out, so the table has no list for them.

**One list.** CI's `mutation-list` job puts every runner's open mutants in one list (`scripts/mutation-pr-list.ts`): each runner's outcome, then every mutant that survived, timed out or that no test runs, by area and file, with its line and mutation. It writes the list to its job summary and to one pull request comment it keeps updated, and names a runner that sent no report, so a short list is never taken for a whole one. Answer the whole list in one push of tests.

**A push of tests alone keeps the round.** When a push to a pull request changes only test files or Markdown since the last push, CI's `mutation-plan` job says so, and the last push's runners are left to finish and post their list instead of being cancelled: this push's runners wait for them, then reuse their results. Any other push cancels them, as a newer push cancels the rest of the run.

The reports are the run's `mutation-report-<runner>` artifacts. Never run Stryker or a `mutate:` script locally (one local run took about 7 hours): to measure a change, dispatch CI on your branch with the files or ranges to mutate. `mutation_tests` (`map` or `all`) and `mutation_reuse` (`auto` or `off`) choose the narrowing and the reuse, so a full run and a narrowed one of the same commit can be compared.

```bash
gh workflow run ci.yml --ref <branch> -f mutation_scope="src/effects/eval.ts:120-180" -f mutation_tests=all -f mutation_reuse=off
```

### What counts as caught

One rule, for pull requests and nights (`stryker/caught.mjs`). A mutant is caught when a test fails on it, or when it runs one place in the code over 100 times as often as the unchanged engine does: Stryker's loop limit, the sign of an endless loop. A mutant stopped by the clock is not caught. No test failed on it; its tests only took longer than its time limit. Stryker counts both as detected, so `stryker/pr-run.mjs` and `scripts/mutation-baseline.ts` count for themselves. In nightly run 51273871632, 14 of 1,089 time-outs had hit the loop limit.

A mutant's time limit is 4 times its tests' own time (`TIMEOUT_FACTOR`; Stryker's default is 1.5) plus a fixed part. Under the default limit most survivors that many tests reach timed out, for two reasons. The time is measured with one test process running, while mutants run four at once. And Stryker names a mutant's tests to vitest as one pattern of all their names, which every test file's worker read again: for a mutant that 9,174 tests reach it took about a second for each of 888 test files, which the first run does not have. `stryker/by-file-runner.mjs` now gives each test file only its own tests' names. The same tests run, and a survivor is listed as one.

A mutant that still times out is answered as a survivor is: add or change a test that fails on it. A pull request's own test files run first, so that test stops the mutant at once, however many other tests reach the line. A mutant that truly hangs without reaching the loop limit (it waits, or loops outside the mutated file) has no test that can fail on it; turn it off where it sits with a `// Stryker disable` comment that says so.

### The likeliest tests first

A mutant's tests stop at the first that fails. vitest runs the largest test file first, so a mutant that 9,000 tests reach could wait through hundreds of files for the one that fails. `stryker/likely-tests.json` lists, for each `src/` file, the 10 test files that were first to fail on most of its mutants in the nightly reports, and every run (`stryker/likely-first.mjs`) goes through the test files that failed on an earlier mutant (vitest drops one from these once its failed test passes), then the pull request's changed test files, then the lists of the files it mutates, then the rest of the table, then everything else. The order changes no verdict: all of a mutant's tests still run unless one fails. A stale list costs only time; refresh it when you refresh the costs, below.

## The whole engine, nightly

The `Mutation baseline` workflow (TL-test-speed) mutates every file in `src/` once a week: each night (01:17 UTC, off the hour, where GitHub queues scheduled runs least) it mutates a seventh of them, and it also runs by hand. GitHub can drop a scheduled event without a trace, so a second time (13:43 UTC) backs the first up: a scheduled run takes the night of the UTC day it was queued, and runs nothing if an earlier scheduled run queued that day did the night. GitHub also calls a run cancelled when one of its chunks hits the 6-hour limit, so a cancelled run did the night if any of its chunks finished. A whole run would take more than a day, so `baselineNights` in `stryker/baseline.mjs` splits `src/` into seven nights of about equal minutes. An area's files, or a folder's for a file no area lists, stay on one night unless they come to more than a night's share; then its files go one by one. The heaviest go first, each to the night with the fewest minutes so far. The table below lists the nights. A cost table refresh can move an owner to another night. `stryker/baseline.mjs` packs the files into chunks of at most two hours of mutation testing each, by the minutes a baseline run measured per file (`stryker/baseline-costs.json`); a file new since then counts at the table's mean minutes per line. A heavy file is cut by line into pieces of about an hour (`src/x.ts:1-120`). Stryker mutates only code that lies wholly inside a piece, so a mutant whose code crosses a cut (a whole function body, a large object) is in no piece: each cut goes where the fewest cross, and the table and the report count them (`crossing`). Each chunk is one job (`stryker/baseline.config.mjs`), at most 8 at once so pull requests keep runners, and runs every test that runs the engine. It leaves out static mutants, code that runs once when a module loads (Stryker's `ignoreStatic`; Nathaniel, 2026-12-16), that no test covers on its own: Stryker would run every engine test against each. The run's summary counts those in Mutants but not in the score. A static mutant that tests also cover on their own still runs, against those tests, and the cost table prices it like any other. It fails on nothing it finds. The `report` job merges the chunks by owning area (`scripts/mutation-baseline.ts`), adding up a cut file's pieces: a file belongs to the area whose `stryker/areas.mjs` list names it, or else to its folder. The run's summary has the scores; its `mutation-baseline-report` artifact has them and `survivors.md`, every mutant that survived or that no test runs, which the coordinator files under each area.

### Nights

Night 0 is Sunday, as `date -u +%w` counts. The minutes are the cost table's for the night's files. The last run is the night's last scheduled run that did the night's work: the first queued on its UTC day that was not cancelled before any chunk finished. After the costs change, or to bring the last runs up to date, rewrite the table:

```bash
npx tsx scripts/mutation-baseline.ts nights --write docs/mutation-scores.md
```

<!-- nights: npx tsx scripts/mutation-baseline.ts nights --write docs/mutation-scores.md -->

| Night | Areas and folders | Minutes | Last run |
|---|---|---|---|
| 0 Sunday | src/demo/; src/effects/continuous/; src/effects/install/; src/effects/ir/; src/effects/triggers/; src/state/install/ | 5903 | 2026-12-20, [cancelled](https://github.com/nhoople/netrunner-engine/actions/runs/50590389897) |
| 1 Monday | 5. Corp install; src/cards/; src/effects/keywordsAndCredits/; src/effects/run/; src/effects/searchAndDeck/; src/effects/turnAndActions/; src/state/damageAndPrevention/; src/state/run/; src/state/setupAndEnd/ | 5755 | 2026-12-21, [running](https://github.com/nhoople/netrunner-engine/actions/runs/50749695850) |
| 2 Tuesday | 7. Rez and derez; src/actions/; src/effects/hostingAndTrash/; src/effects/visibility/; src/legality/ (abilityPlays.ts, candidates.ts, checkpointRules.ts, priority.ts); src/state/visibility/; src/timing/ | 5724 | 2026-12-15, [success](https://github.com/nhoople/netrunner-engine/actions/runs/49638198964) |
| 3 Wednesday | 2. Uninstall, ice removal, run position, rearrange; 14. Run flow; 16. Game setup and end; src/cr/; src/effects/; src/effects/damageAndPrevention/; src/legality/ (candidatePending.ts, checkpointFirstEachTurnMarks.ts); src/state/hostingAndTrash/; src/timing/graph/ | 5902 | 2026-12-16, [cancelled](https://github.com/nhoople/netrunner-engine/actions/runs/49795742672) |
| 4 Thursday | 4. Visibility; 10. Card flags and declarations; src/; src/debug/; src/effects/access/; src/effects/counters/; src/legality/ (checkpointRunMarks.ts, checkpoints.ts); src/state/searchAndDeck/; src/state/triggers/; src/state/turnAndActions/; src/state/types/ | 5787 | 2026-12-17, [failure](https://github.com/nhoople/netrunner-engine/actions/runs/50128562518) |
| 5 Friday | 3. Swap; 6. Runner install; RA-1. Timing re-audit (9.1–9.3, 9.6, 9.9, 9.11, 10.3); src/effects/rez/; src/effects/setupAndEnd/; src/legality/ (checkpointHookMarks.ts, query.ts); src/state/cardFlags/; src/state/counters/; src/state/keywordsAndCredits/ | 5254 | 2026-12-18, [cancelled](https://github.com/nhoople/netrunner-engine/actions/runs/50241131055) |
| 6 Saturday | 1. Hosting and trash; 8. Access; 9. Damage; RA-2. Continuous effects (re-audit of CR 9.4, 9.10, 9.12); src/effects/uninstallAndPosition/; src/legality/ (candidateClicks.ts, candidateRun.ts, trial.ts); src/state/; src/state/access/; src/state/continuous/; src/state/rez/ | 5817 | 2026-12-19, [cancelled](https://github.com/nhoople/netrunner-engine/actions/runs/50452882999) |

<!-- /nights -->

By hand, the workflow's `night` input runs one night, or `all` for every file. `mutate` runs only the files or line ranges it lists (the entries of an earlier run's chunks that did not report); `budget` sets a smaller chunk.

After a week of nights, or a complete run by hand, refresh the costs from their chunk reports. Download each run's `mutation-baseline-*` artifacts into a folder of its own first:

```bash
node stryker/baseline-costs.mjs "<run ids>" <folder of one run's baseline-*.json>...
node stryker/likely-tests.mjs "<run ids>" <folder of one run's baseline-*.json>...
```

A chunk that hits GitHub's 6-hour job limit is cancelled and leaves no report, so its mutants would cost their file's mean and the next plan would pack them as tightly again. For each such chunk, add `--overran "<its entries>=<minutes>"` before the run ids: its unpriced mutants share those minutes. The job's log has its entries, how long it ran, and how much longer Stryker expected to take; give the sum of the two times. The table's `source` lists the chunks it took this way.

A test that reads `src/` as text fails every Stryker run, because Stryker rewrites the files it mutates. Such a test goes in `sourceScanTests` in `stryker/areas.mjs`, which keeps it in `npm test` and out of Stryker; `tests/setup/source-reads.ts` fails `npm test` for one that is not listed (or under `tests/repo/` or `tests/ability-fire/`, which Stryker also leaves out). A test that never loads the engine covers no mutant and goes in `noEngineTests` there; `tests/repo/mutation-areas.test.ts` fails for one that is not listed.

To run part of it again, dispatch the workflow with the files or line ranges to mutate (a chunk's entries are in its job's log):

```bash
gh workflow run mutation-baseline.yml -f mutate="src/state/swap/swap.ts src/effects/eval.ts:120-180"
```

## Running an area

Dispatch CI on your branch with the area's helper files, the `mutate` list of its entry in `stryker/areas.mjs`:

```bash
gh workflow run ci.yml --ref <branch> -f mutation_scope="src/state/swap/swap.ts src/effects/swap/swapKinds.ts" -f mutation_tests=all -f mutation_reuse=off
```

With `mutation_tests=all`, CI runs every test that runs the engine against them, not only the area's own tests (without it, only the tests the coverage map picks), so a score from CI is not directly comparable with an earlier area score from a `mutate:` script. The survivors are in the run's `mutation list` job summary, and the full reports are its `mutation-report-<runner>` artifacts.

The `mutate:` scripts are how areas were measured before CI ran mutation tests. Never run one locally. There is one per area: `mutate:hosting-trash`, `mutate:uninstall`, `mutate:swap`, `mutate:visibility`, `mutate:corp-install`, `mutate:runner-install`, `mutate:rez`, `mutate:access`, `mutate:damage`, `mutate:card-flags`, `mutate:run`, `mutate:setup-and-end`, plus `mutate:timing` (RA-1 timing re-audit) and `mutate:continuous` (RA-2 continuous-effects re-audit).

- `stryker/areas.mjs` sets each area's scope. `mutate` lists the helper files to change. The tests are the files that match the area's globs, plus any test whose text matches its `grep` pattern (CR cites, helper names, card titles).
- `stryker/<area>.config.mjs` builds the Stryker config. Stryker uses the vitest runner with `stryker/vitest.config.mjs`, which narrows the suite to that area's tests and keeps the invariant hook.
- Tests that scan source text (kind liveness, the flag inventory, effect IR names, and similar sweeps) are left out of every area. Stryker rewrites the files it mutates, so those tests fail its first clean run, and they can't kill a behavioral mutant anyway.
- A script's reports go to `reports/mutation/<area>.html` and `.json` (gitignored).
- When an area moves its procedure into its area folder (`src/state/<area>/`), add that module to the area's `mutate` list. `tests/repo/mutation-areas.test.ts` fails if a listed file goes missing.

A score is killed ÷ (killed + survived + timed out + no coverage). "Covered" leaves out the mutants that no selected test reaches.

Since 2026-12-22 a plain log line's mutants are ignored and count in no score (`stryker/log-lines.mjs`; 3,315 of the engine's 116,886 live mutants that day). So a score from before is not directly comparable with one from after: part of the difference is those mutants leaving the count.

Since 2026-12-25 a mutant stopped by the clock is not killed ([what counts as caught](#what-counts-as-caught)). Every score in this file, and every nightly score before that date, counts it as killed, so a later score is not comparable with an earlier one: it can be lower with no test lost. In nightly run 51273871632, 1,075 of the 9,497 mutants counted as killed (11%) had only run out of time.

## Scores

| Area | Date | Engine | Mutants | Killed | Survived | No coverage | Score | Covered score |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1. Hosting and trash (start) | 2026-11-19 | area 1 branch, first draft | 319 | 183 | 98 | 38 | 57.37% | 65.12% |
| 1. Hosting and trash (close) | 2026-11-19 | area 1 PR | 317 | 282 | 33 | 2 | 88.96% | 89.52% |
| 2. Uninstall and run position (start) | 2026-11-20 | area 2 branch, first draft | 411 | 351 | 53 | 7 | 85.40% | 86.88% |
| 2. Uninstall and run position (close) | 2026-11-20 | area 2 PR | 411 | 384 | 25 | 2 | 93.43% | 93.89% |
| 3. Swap | 2026-11-13 | v1.147.252 | 1335 | 429 | 279 | 627 | 32.13% | 60.59% |
| 3. Swap (close) | 2026-11-29 | area 3 PR | 1742 | 1009 | 455 | 278 | 57.92% | 68.92% |
| 3. Swap (close), `swap.ts` only | 2026-11-29 | area 3 PR | 577 | 445 | 120 | 12 | 77.12% | 78.76% |
| RA-1. Timing re-audit (start) | 2026-11-19 | v1.147.268 | 387 | 193 | 151 | 43 | 49.87% | 56.10% |
| RA-2 Continuous effects (start) | 2026-11-19 | v1.147.268 | 770 | 467 | 217 | 86 | 60.65% | 68.27% |
| RA-2 Continuous effects (with RA-2 tests) | 2026-11-19 | v1.147.269 + RA-2 tests | 770 | 516 | 198 | 56 | 67.01% | 72.27% |
| 4. Visibility (before FX-card-id) | 2026-12-01 | v1.148.9 + #1107 | 734 | 525 | 181 | 28 | 71.53% | 74.36% |
| 4. Visibility (FX-card-id) | 2026-12-01 | FX-card-id PR | 779 | 634 | 129 | 16 | 81.39% | 83.09% |
| 14. Run flow (start) | 2026-12-03 | area 14 PR 1 branch | 1830 | 763 | 744 | 323 | 41.69% | 50.63% |
| 14. Run flow (close) | 2026-12-03 | area 14 PR 6 branch | 1849 | 1065 | 602 | 182 | 57.60% | 63.89% |
| 9. Damage and prevention: hosting and trash (start) | 2026-12-06 | area 9 PR (#1188) first draft | 509 | 381 | 102 | 26 | 74.85% | 78.88% |
| 9. Damage and prevention: hosting and trash (close) | 2026-12-06 | area 9 PR (#1188) | 511 | 394 | 92 | 25 | 77.10% | 81.07% |
| 5. Corp install (TL-test-quality) | 2026-12-08 | master c5196f592 | 2202 | 1376 | 639 | 187 | 62.49% | 68.29% |
| 6. Runner install (TL-test-quality) | 2026-12-08 | master c5196f592 | 1864 | 949 | 622 | 293 | 50.91% | 60.41% |
| 7. Rez and derez (TL-test-quality) | 2026-12-08 | master c5196f592 | 1749 | 724 | 669 | 356 | 41.40% | 51.97% |
| 8. Access (TL-test-quality) | 2026-12-08 | master c5196f592 | 2457 | 1211 | 904 | 342 | 49.29% | 57.26% |
| 16. Game setup and end (TL-test-quality) | 2026-12-08 | master c5196f592 | 591 | 386 | 148 | 57 | 65.31% | 72.28% |

## 15. Keywords and credits (close, 2026-12-31)

CI run 53032103208 on the area's closing pull request mutated the 12 helper files. The scores below are from before that pull request's new tests; plain log lines are not counted.

| File | Score | Covered |
| --- | ---: | ---: |
| `keywordAndCreditKinds.ts` | 83.37% | 87.45% |
| `runnerCredits.ts` | 94.74% | |
| `tags.ts` | 94.71% | |
| `hostedCredits.ts` | 100.00% | |
| `hostedCreditPrimitives.ts` | 89.47% | |
| `tagPrimitives.ts` | 86.00% | 86.54% |
| `badPublicityPrimitives.ts` | 80.65% | |
| `abilityCreditGain.ts` | 77.78% | |
| `corpCausedCreditLoss.ts` | 69.57% | |
| `creditPrimitives.ts` | 66.28% | |
| `creditTally.ts` | 63.07% | |
| `keywords.ts` | 61.90% | 62.62% |

Every survivor was read. The ones that could change what a rule-citing branch does now have a test, each proved by making the change and seeing the test fail: the sabotage instruction (CR 10.12.2, 10.12.3a, 10.12.3b, and waiting for an open question, 10.3.4), the mark (10.11.4), charging, credit loss caused by the Corp (1.16.2b), tallies (1.2.1) and tags from a tally of 0 (9.12.2b). The tests are in `sabotage-mark-and-charge.test.ts`, `area-15-keywords.test.ts`, `credit-loss.test.ts` and `credit-tally-and-search.test.ts`.

### What survives

No survivor changes the outcome of a CR-cited branch. They are:

- **Text:** option labels and ids, refusal messages, and the names a checkpoint puts in the log.
- **Guards for states the engine does not reach:** a missing source card or side, the `switch` defaults, Caprice Nisei's "no run" guard, `needHq > 0` in the sabotage picker, and `charge` with no card named.
- **Equivalent mutants:** a gain or loss of 0, which changes nothing (`Nasir`, removing 0 bad publicity, a pool locked by Aircheck); a charge with no card that can be charged, which opens no choice either way; the ice check for a subroutine, since only ice has one (1.14.5).
- **Paths no supported card reaches:** `requireDuringRun` in `tags.ts` (no card that prevents tags has it), and `net_mercur_place_or_draw` and `net_mercur_place_credit`, which no card uses.
- **Printed numbers with no rule behind them:** the exact boundary of a few cards' own thresholds, such as Slot Machine and Expo Grid with nothing rezzed.

## Areas 5, 6, 7, 8 and 16 (TL-test-quality, 2026-12-08)

These areas closed without a score; TL-test-quality recorded one for each. Each was run on master at c5196f592 (after #1205), with each area's one procedure module added to its `mutate` list: `src/state/install/installRunner.ts` (6), `src/state/rez/rez.ts` (7) and `src/state/access/accessCard.ts` (8). Area 16 is new: `mutate:setup-and-end`, over `src/state/setupAndEnd/`. The ability fire tests are left out of every area: they read a recorder that only the main vitest config installs, so they failed Stryker's clean run. Killed counts include timeouts.

Corp install's 187 no-coverage mutants include 50 in three functions nothing called (`corpGainsCreditsOnCreateServerTotal`, `corpLosesCreditsOnCreateServerTotal`, `amazonIndustrialZoneDiscount`), which TL-test-quality deleted after this run (#1206). Without them the score is 63.94%.

| Area | File | Score | Covered | Killed | Survived | No coverage |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 5 | `src/actions/installCorp.ts` | 68.42% | 68.42% | 13 | 6 | 0 |
| 5 | `src/effects/install/corpAbilityInstall.ts` | 71.87% | 75.28% | 682 | 224 | 43 |
| 5 | `src/state/install/installCorp.ts` | 55.19% | 62.48% | 681 | 409 | 144 |
| 6 | `src/actions/installRunner.ts` | 38.10% | 43.24% | 32 | 42 | 10 |
| 6 | `src/effects/install/runnerInstall.ts` | 58.82% | 62.50% | 10 | 6 | 1 |
| 6 | `src/state/install/installRunner.ts` | 58.47% | 67.80% | 777 | 369 | 183 |
| 6 | `src/state/install/programHardwareInstall.ts` | 29.65% | 37.92% | 102 | 167 | 75 |
| 6 | `src/state/install/virusInstall.ts` | 31.11% | 42.42% | 28 | 38 | 24 |
| 7 | `src/actions/rez.ts` | 26.80% | 45.56% | 41 | 49 | 63 |
| 7 | `src/state/rez/iceRezHooks.ts` | 11.64% | 21.78% | 22 | 79 | 88 |
| 7 | `src/state/rez/rez.ts` | 46.98% | 54.99% | 661 | 541 | 205 |
| 8 | `src/actions/access.ts` | 44.39% | 48.82% | 83 | 87 | 17 |
| 8 | `src/state/access/access.ts` | 50.33% | 58.44% | 616 | 438 | 170 |
| 8 | `src/state/access/accessCard.ts` | 50.18% | 56.63% | 423 | 324 | 96 |
| 8 | `src/state/access/accessFilter.ts` | 43.84% | 61.81% | 89 | 55 | 59 |
| 16 | `src/state/setupAndEnd/beforeFirstTurnHooks.ts` | 29.41% | 50.00% | 10 | 10 | 14 |
| 16 | `src/state/setupAndEnd/createGame.ts` | 62.07% | 70.59% | 108 | 45 | 21 |
| 16 | `src/state/setupAndEnd/gameEnd.ts` | 73.97% | 83.08% | 108 | 22 | 16 |
| 16 | `src/state/setupAndEnd/identityFace.ts` | 82.86% | 82.86% | 29 | 6 | 0 |
| 16 | `src/state/setupAndEnd/setupGame.ts` | 65.45% | 67.57% | 125 | 60 | 6 |
| 16 | `src/state/setupAndEnd/startingHand.ts` | 54.55% | 54.55% | 6 | 5 | 0 |

### What survives

Survived and no-coverage mutants by the function they are in; the HTML reports list each one. In each area, between a sixth and a quarter are log and label strings that nothing reads.

- **5. Corp install:** `installSteps` (168) and `planInstall` (105), the install procedure's steps and destination plan; the destination refusals (`corpInstallDestinationRefusal` 43, `corpHostRefusal` 31); `corpCreatedRemote` (29, Near-Earth Hub, Hijacked Router, Turtlebacks); in `corpAbilityInstall.ts`, a card ability's install (`afterInstall` 60, `chooseDestination` 57, `applyInstallCorpCard` 56).
- **6. Runner install:** `planInstall` (85), `runnerHostRefusal` (84), `finishInstall` (55), `afterInstalled` (51) and `runnerInstallCost` (48); the install-count notes in `programHardwareInstall.ts` (`noteInstalledThisTurn` 94, `noteProgramOrHardwareInstalled` 40) and `virusInstall.ts` (`noteVirusProgramInstalled` 52), which few selected tests' cards read.
- **7. Rez and derez:** `rezLogLine` (67) and `rezOptionLabel` (29), text; `turnIceFaceup` (68), `rezCard` (61), `afterRezPaymentChoice` (41), `loadRecurringCredits` (38) and `rezRefusal` (31); in `iceRezHooks.ts`, which scores lowest, the rez and bypass triggers (`noteJeitinhoHeapInstallOnBypass` 42, `noteHostRezStateTriggers` 39, `noteOnAnyIceRez` 38).
- **8. Access:** `buildBreachCandidates` (154); the bonus-access offers (Medium 65, Mercury 59, Rotary 56, Pretty Mary 52); `fireAccessAbilities` (155), `stealAccessedAgenda` (63) and `advanceFromMidAccess` (62) in `accessCard.ts`; `applyMaxAccessOtherThanSelf` (68); and the steal costs in `src/actions/access.ts` (`stealAdditionalCreditsForAgenda` 32).
- **16. Game setup and end:** `createInitialState` (24), `fireOnGameStartSetup` (19) and `emptyGameState` (17); the mulligan and setup steps (`setupGame` 16, `takeMulligan` 14, `startWithDirectives` 13); `checkAssassinationWin` (16) and `checkWinConditions` (12).

## 14. Run flow (start, 2026-12-03)

Files mutated: `src/state/run/run.ts` (the run procedure: `initiateRun`, the phase and step setters, `endRun`, `runOutcome`) and `src/state/run/runHooks.ts` (`RUN_HOOKS`, the one table of start, approach, encounter, pass, success and end hooks, and the functions its rows call). The tests are `tests/state/run/`, the run-flow and jack-out tests, and any test citing CR 6.9.x or calling the run helpers (63 files). The run took 194 minutes.

| File | Score | Covered | Killed | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `run.ts` | 39.00% | 57.14% | 156 | 117 | 127 |
| `runHooks.ts` | 42.45% | 49.19% | 607 | 627 | 196 |

### What survives

- **The hook table's rows** (254 in `RUN_HOOKS`, about 330 more in the functions its rows call): the selected tests walk runs with few cards that have run hooks, so dropping a row's body, or flipping its server or once-per-run condition, goes unnoticed. The card tests that do reach those hooks sit outside the area's globs. The area's close adds a test per row that notes the row's timing with a card that uses it and checks the pending ability.
- **`initiateRun`'s run taxes** (212, of which 127 have no coverage): Hired Help's forfeit, additional costs, and the forbidden-server refusals. The run-procedure tests start runs without a tax.
- **Log text and the rows' `name` and `note` strings** (about 60): nothing reads them.

The close score is in the next section.

## 14. Run flow (close, 2026-12-03)

The same two files, after PRs #1139–#1143, with the close's tests: `tests/state/run/run-hook-rows.test.ts` (a test per hook row with a card that uses it, and where the row has a condition, a test that it notes nothing when the condition is not met) and `tests/state/run/run-initiate-tax.test.ts` (the additional costs to run, Hired Help, the servers run this turn, Replicating Perfection, Sundew). The run took 152 minutes.

| File | Score | Covered | Killed | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `run.ts` | 59.81% | 67.02% | 250 | 123 | 45 |
| `runHooks.ts` | 56.95% | 62.98% | 815 | 479 | 137 |

Five tests were added after this run, for the gaps it showed: Lean and Mean's and Pushing the Envelope's icebreaker strength and Direct Access's blank identities as the run begins, World Tree's first time each turn, and an unrezzed Adrian Seis. Each was checked by breaking its branch by hand; they are not in the score.

### What survives

- **Hook functions no card reaches** (65): `fireOnPassUnrezzedIce` and `fireOnPassRezzedIceProtectingThisServer` had no caller in `src/` (only `tests/blanked/`; TL-test-quality deleted them), and no card in the pinned catalog has `onPassUnrezzedIce`, `onPassRezzedIceProtectingThisServer` or `onFirstUnsuccessfulRunThisTurn`, so `firstUnsuccessfulRunSourceIds` always finds nothing. `onRunDeclaredOnThisServerIfTagged` in `initiateRun` is the same.
- **Guards a run always passes** (about 250, mostly `ConditionalExpression` and `OptionalChaining`): `if (!run) return` in a function only called during a run, `?.` and `?? []` on a server or card that always exists, and `> 0` checks before paying an amount where paying 0 changes nothing.
- **Default fields of a new run** (about 70 `BooleanLiteral`, `ArrayDeclaration` and `?? false`): a `false` or `[]` that every reader treats like a missing field.
- **The hook rows' marks** (about 150 in `pushMark`, `pushServerSuccessMark`, `noteHostEncounter` and the pass rows): the ability keys and labels a mark carries. The row tests check the card the row queues, not every field of its mark.
- **Log text and the rows' `name` and `note` strings** (47): nothing reads them.

## 9. Damage and prevention: hosting and trash (2026-12-06)

Area 9 changed `src/state/hostingAndTrash/trash.ts`. It added Skorpios's choice over a set of cards, the Marilyn Campaign interrupt that pauses the trash, and Director Haas's pending record. So it re-ran `npm run mutate:hosting-trash` with the same files and test globs as area 1. trash.ts has grown since area 1, from 317 mutants to 511 for both files. Most of the growth is code other areas added, and it is listed below.

The start run tested a draft from before the last Marilyn fix. The close run tests #1188's head. It adds 2 tests:
- Director Haas trashed while another card is accessed goes to Archives and notes no record.
- The cards Skorpios sends to the heap reach Buffer Drive as one batch.

Each was checked by removing its branch by hand. The 7 area 1 survivors on Director Haas's pending record (`controller`, `mandatory`, `independentOfSource`) are now killed by `tests/state/hostingAndTrash/director-haas-trash-record.test.ts`.

| File | Score | Covered | Killed | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `host.ts` | 88.19% | 88.89% | 112 | 14 | 1 |
| `trash.ts` | 73.44% | 78.33% | 282 | 78 | 24 |

### What survives in `trash.ts`

No survivor changes where a card goes, or which choice or pending ability area 9's code opens.

**Area 9's code (26):**
- **Log, label and option text (9):** the Skorpios removal line (with its `?? "Skorpios"` fallback), Marilyn's option labels and log lines, and Haas's `logLine`. Nothing reads them.
- **`NO_EFFECT` (5):** Marilyn's options carry it only to fill the field. `chooseOption` resolves them by option id and never runs it.
- **Guards whose caller already ensures the condition (5):**
  - `if (!pending) return` and `if (!card)` in `resolveSkorpiosTrash` and `resolveMarilynTrash`. Both are called only while their pending record is set.
  - `startsWith("")` on the Skorpios option id. It gives `removeId` `""`, which names no card.
- **Marilyn's leave-zone calls (3):** `unhostCard`, `removeCardFromCurrentZone` and `endEffectsOnPreviousObject`. `moveCard` to the set-aside zone also leaves the zone lists. Marilyn is never hosted and has no lasting effect.
- **Haas's checkpoint guard (4):** `storedConditionalPending.length > 0` always holds right after `noteStoredConditionals`. The checkpoint's label string is never read.

**Not area 9's code (76):**
- **The checkpoint trash and `noteOtherCardsTrashTriggers` (56, of which 20 have no coverage):** Q-Coherence Chip and Gravedigger met by a card a checkpoint trashes, the installed-Corp-card regex, and the link and hand size recompute. The area's test globs have no checkpoint trash of an installed program or Corp card. This is listed in #1188's "Found, not fixed" for area 11 (turn structure and checkpoints).
- **Other guards and calls the next step repeats (15):**
  - `discardCard`'s `discard_card` event shape and its leave-zone calls;
  - the `wasInstalled` clause in `trashRunnerCard`;
  - `cause ?? null`;
  - `trashCardsThatTrashWhenAProgramIs`'s guard and `by`;
  - the corp trash's `endEffectsOnPreviousObject`;
  - Haas's `state.run?.`;
  - the refusal `log`.
- **Hellion Beta Test's flag (1):** `trashedBy === "runner" && accessing` → `true`. This is killed by `tests/printed/sweep-fixes-s3ij.test.ts`, which is outside the area's test globs.
- **Log text (4):** the uninstall line, the checkpoint trash's `logLine`, and the Q-Coherence and Gravedigger `logLine`s.

`host.ts` is unchanged since area 1. Its 15 survivors are the same kinds as area 1's: equivalent guards and the duplicate-push guard. Its count rose with code added before area 9.

## 1. Hosting and trash (2026-11-19)

Files mutated: `src/state/hostingAndTrash/host.ts` (`hostCard`, `unhostCard`, `unhostAllFrom`) and `src/state/hostingAndTrash/trash.ts` (`trashCard`, `discardCard`, the checkpoint trash and Skorpios). The area had no shared helper before, so the start score is the first draft of the new modules against the area's tests. Adding the branch tests in `tests/state/hostingAndTrash/hosting-and-trash.test.ts` raised it from 57.37% to 88.96%.

| File | Score | Covered | Killed | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `host.ts` | 91.84% | 91.84% | 45 | 4 | 0 |
| `trash.ts` | 88.43% | 89.10% | 237 | 29 | 2 |

### What survives

No survivor changes the zone, face, host link, prevention window, or trash trigger of a CR-cited branch (CR 1.13.4, 1.13.12, 1.13.13, 1.16.1a, 4.4.6b, 4.4.7b, 9.6.10, 10.3.1g). The 33 survivors are:

- **Log text** (11): the Skorpios, Nanuq, Marilyn Campaign and refusal log lines, and the checkpoint `why` suffix.
- **Equivalent guards** (13): `if (!card) return` on ids the callers already checked, `hostCard`'s "already hosted elsewhere" test (`unhostCard` is idempotent), the duplicate-push guard, `removedFromGame` duplicate guard, the `wasInstalled` second clause (`runner:installed` and the installed list agree once the invariant holds), the checkpoint's `activeOrder` fallback, and `by: "runner"` on Q-Coherence Chip's self-trash (no condition reads `by` on a Runner card).
- **Director Haas's pending record** (7): `controller`, `mandatory`, `independentOfSource` and the checkpoint guard. Haas's ability resolves in the same instruction, so no test observes these fields. Area 9 (prevention and pending abilities) can add a test that holds the record open.
- **Marilyn Campaign's `unhostCard`** (1): Marilyn is never hosted in any card's text.
- **The checkpoint's `wasInstalled` recompute guard** (1): recomputing link and hand size when nothing changed is harmless.

## 2. Uninstall and run position (2026-11-20)

Files mutated: `src/state/uninstallAndPosition/uninstall.ts` (`uninstallCard`, `removeCardFromGame`, `ceaseVacantPositions`), `src/state/uninstallAndPosition/rearrange.ts` (`rearrangeIce`, `moveIce`) and `src/state/uninstallAndPosition/runPosition.ts`. Before area 2 the scope was `runPosition.ts` and `moveKinds.ts`, with no uninstall helper. The start score is the first draft against the area's tests; the branch tests in `tests/state/uninstallAndPosition/uninstall-and-run-position.test.ts` raised it to 93.43%.

| File | Score | Covered | Killed | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `rearrange.ts` | 93.75% | 93.75% | 75 | 5 | 0 |
| `uninstall.ts` | 93.75% | 94.41% | 135 | 8 | 1 |
| `runPosition.ts` | 93.05% | 93.55% | 174 | 12 | 1 |

### What survives

No survivor changes a zone, a face, a host link, the Runner's position, the attacked server, or an approach or encounter flag in a CR-cited branch (CR 1.13.12, 4.9.2, 6.2.4, 6.2.6, 6.2.7a–e, 6.2.8a–c, 8.3.1, 8.3.2, 8.5.1b, 9.6.10, 10.3.1i). The 27 are:

- **Log text** (3): the caller's log line, Nanuq's log line, and the vacant-position log.
- **Equivalent guards** (17): `if (card)` before writing the zone of ice that is in a server's list, `if (encountered)` / `if (encountering)` before `followEncounteredIce` (which returns when the id is not encountered), the `removedFromGame` duplicate guard and its `??=`, recomputing link and hand size after a Corp card leaves, `removeCardFromGame` running the move again after an uninstall already placed the card, `continue` on an empty list, and optional chaining on servers and runs the callers already checked.
- **`noteIceUninstalled` repeats** (2): a second ice leaving an emptied position, and the forced-encounter flag outside an approach, leave the same state the first time set.
- **Seeds of an accumulator** (1): `isRearrangement`'s `before` list starting non-empty only adds an id nothing looks up.

## RA-2 Continuous effects (2026-11-19)

Files mutated: `src/state/continuous/continuousEffects.ts` (the 9.12 blanking solver and subtype layer), `src/state/continuous/lingeringEffects.ts` (the 9.10 registry and its 10.3.1b expiry), `src/state/continuous/abilities.ts` and `src/state/triggers/pendingChoice.ts` (the S4 choice helper). Killed counts include timeouts. The re-audit writes tests only (`tests/state/continuous/continuous-effects-reaudit.test.ts`); RF fixes the paths it found wrong.

| File | Start | With RA-2 tests | Covered | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `continuousEffects.ts` | 54.42% | 65.58% | 71.03% | 115 | 33 |
| `lingeringEffects.ts` | 68.69% | 68.37% | 73.54% | 77 | 22 |
| `pendingChoice.ts` | 68.18% | 77.27% | 80.95% | 4 | 1 |
| `abilities.ts` | 60.00% | 60.00% | 60.00% | 2 | 0 |

### What survives

- **The 9.12.1e loop tie-break** (`orderBlankingEffects`): the Hush-on-Magnet CR example passed whichever effect was listed first, so its tie-break mutants survived. The new order tests kill those; 8 survivors remain that are equivalent for a two-effect loop (a three-effect loop would tell them apart).
- **Blanking collectors** (`collectBlankingEffects`, 54): card-specific branches (Rumor Mill's unique, non-region, asset-or-upgrade filter; Malia's root check; Light the Fire's root; Direct Access while resolving) that no test reaches with a non-matching card. Several of these sit on paths the re-audit found wrong (Rumor Mill reads every zone), so RF's fixes will change them.
- **Subtype layer** (`resolveIceSubtypeMap`, `collectSubtypeGrantEffects`, 48): the barrier-only Sub Boost grant, the encounter and `granted_subtypes` grants, and the morph swap's even-count branch.
- **Lingering readers** (`lingeringIceStrengthBoost`, `lingeringBreakerStrengthBoost`, 15): the "only while a run / an encounter is open" gates. These gates are what let a stale encounter effect come back in a later run (the RF finding on encounter durations).
- **Test-only helpers and log text** (`suppressAbilities`, `removeLingeringEffectsOfKind`, the expiry log line; TL-test-quality deleted `clearSuppressedAbilities`): not CR-cited.

## 4. Visibility (FX-card-id, 2026-12-01)

Files mutated: `src/state/visibility/seatVisibility.ts` (the seat filter: `hiddenCards`, `cardVerdict`, `runnerSeesAccessedCard`, `seatPayload`, `openCardName`, `seatPendingView`, `choiceHiddenFrom`), `src/state/visibility/seatRefs.ts` (card refs, new in FX-card-id) and `src/api/library.ts` (`getPublicView`). Killed counts include timeouts. Area 4 closed with `seatVisibility.ts` short of the exit criterion (82.7%, 77 survivors; accepted by Nathaniel 2026-12-01), and FX-card-id closes it. The "before" run is on `master` at `v1.148.9` plus the area 4 rule tests (#1107).

| File | Before | After | Covered after | Killed | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `seatVisibility.ts` | 83.15% (54 survived, 21 no coverage) | 98.89% | 100.00% | 356 | 0 | 4 |
| `seatRefs.ts` | — | 94.62% | 96.09% | 123 | 5 | 2 |
| `library.ts` | 53.63% | 53.63% | 55.56% | 155 | 124 | 10 |

The branch tests in `tests/state/visibility/seat-filter-branches.test.ts` pin each branch of the filter to its rule, and `tests/state/visibility/fx-card-id.test.ts` pins the refs. Code that only produced equivalent mutants was removed or rewritten:
- The `seat` variable and `takenFromDeck` repeated checks already made.
- The accessed-ids check repeated the zone record.
- `inPlayLocation` was a second copy of "the play area is one zone"; it now calls `objectZoneOf`.
- The verdict switch is exhaustive and throws on an unknown verdict.

### What is left

- **`seatVisibility.ts`: no survivor.** The 4 mutants with no coverage are the exhaustive `default` that throws (no verdict reaches it) and the `?? []` fallback on a host's `hostedCardIds` in `openCardName`, which a hosted card's host always has.
- **`seatRefs.ts`: 5 survivors, all equivalent.**
  - The collision loop: refs are 64-bit HMACs and none collide in the tests.
  - `objectNumber ?? 0` as `&& 0`: it gives a different but equally constant string for a card that never moved.
  - The empty-pattern guard: reached only with no cards.
  - `<` as `<=` in the key sort: keys are distinct.
  - The name of the unkeyed default key.
- **`library.ts`:** unchanged by this slice; its survivors are view-building fields outside the filter, left to the areas that own them.

## 3. Swap (close, 2026-11-29)

Files mutated: `src/state/swap/swap.ts` (`swapCards`, `canSwapCards`, `swapLocationOf`, the swap checkpoint) and `src/effects/swap/swapKinds.ts` (the kinds that build the choices). Killed counts include 4 timeouts. The helper's first draft scored 56.12% against the area's tests; the branch tests in `tests/state/swap/swap.test.ts` raised it to 77.12%.

| File | Score | Covered | Killed | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `swap.ts` | 77.12% | 78.76% | 445 | 120 | 12 |
| `swapKinds.ts` | 48.41% | 62.74% | 564 | 335 | 266 |

### What survives in `swap.ts`

No survivor changes an outcome of a CR-cited branch: what may go where (8.8.2), the zone, face, rez state, host link and counters of either card (8.8.3, 8.8.3a, 8.8.4a–d), the Runner's position (6.2.4, 6.2.7b–e), or the swap's checkpoint and its open choice (8.8.4b). The 132 are:

- **Log text** (37 string literals, plus the hosted-card and advancement-token log loops, the `runRule` guard, the checkpoint's cite list and label source).
- **Guards for states the engine does not reach** (about 30): a card with no zone list entry in an ordered zone (`ordered`), a missing card, host or server, a hosted card with no `hostId`, an identity, the `switch` defaults and the regex anchors on `server:<id>:<ice|root>`.
- **Equivalent mutants** (about 35): optional chaining on cards that exist; the side checks, which the other direction of the swap or the rig types already make; `unhostCard` or `hostCard` with no host; the same-zone shortcut, whose general path gives the same result; the `-1` index of an unordered zone; the set-aside group write when there is no group.
- **Paths no supported card reaches** (about 30): `fireOnAgendaAddedToRunnerScore` after a score-area swap (no card sets the flag), `endEffectsOnPreviousObject` for a swapped card outside play (no card keys a lingering effect to a card in HQ, R&D, Archives or a score area that a swap then moves), the checkpoint baseline being recommitted, and `occurSwapCheckpoint`'s bookkeeping (`independentOfSource`, the pending find and the settled-instance filter), which the checkpoint's own pruning makes invisible. The swap checkpoint's outcomes are tested: A Teia's install opens before Tatu-Bola's 4 credits, and with no other remote the credits follow at once and the swap trigger is gone.

`swapKinds.ts` builds choices; most of its survivors are option labels, log lines, and the "nothing to swap" early returns of each kind.

## 3. Swap (baseline, 2026-11-13)

Files mutated: `src/effects/swap/swapKinds.ts` and `src/effects/primitives/swapNetBreach.ts`. The run selected 14 test files and 1224 tests; the full run took about 2 minutes on 4 workers.

| File | Score | Covered | Killed | Survived | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `swapKinds.ts` | 33.11% | 60.42% | 345 | 226 | 471 |
| `swapNetBreach.ts` | 28.67% | 61.31% | 84 | 53 | 156 |

`swapNetBreach.ts` mixes in kinds from other areas (Net-Ready Eyes, Analog Dreamers, `trash_rezzed_copy`, `shuffle_into_rd`). Area 3 should split out the swap kinds and leave the rest to their own areas, so this score measures only swaps.

### Surviving mutants in CR-cited branches

These are the ones the exit criteria count. Each line is a change no test noticed.

- **`trashHostedOnSwapOut` (CR 8.8.4b), 17 survivors.** Removing the call to `releaseHostedCardsOnTrash` survives, so no test checks that a card swapped out of play trashes what it hosted. Clearing hosted advancement, virus, power, and credit counters also survives: `hostedCounters > 0` can become `>= 0` or `true`, and `+` can become `-`. So does dropping the checkpoint baseline (`!state.previousCheckpointSnapshot` → `true`).
- **`occurSwapCheckpoint` (CR 8.8.4b), 31 survivors.** The swap's install trigger can be left `pending` and the first-remote-install flag left unset, and no test fails. The identity first-remote-install hook (`onFirstRemoteInstallThisTurn`) and the pending-ability cleanup filter can each become `true` or `false`.
- **`canSwapIntoPlaceOf` (CR 3.3.1, 8.5.2b, 8.5.2c, 8.5.12, 3.6.5), 17 survivors.** Turning each server-legality gate off survives: named-server limits, `remoteOnly`, the region and one-per-server limit for upgrades, the agenda-or-asset type check, and the "no other agenda or asset in the root" check. No test tries an illegal swap.

### Surviving mutants by kind

| Kind or helper | Survived | No coverage |
| --- | ---: | ---: |
| `swap_yagi_hq_with_attacked_pick` | 27 | 13 |
| `swap_approached_ice_with_hq_or_archives` | 25 | 13 |
| `may_swap_approached_ice_with_hq` | 21 | 4 |
| `swap_approached_ice_with_hq` | 19 | 10 |
| `may_swap_ice_with_other_installed` | 19 | 9 |
| `swap_ice_with_hq` | 16 | 16 |
| `swap_turntable_resolve` | 16 | 5 |
| `swap_yagi_hq_with_attacked_root_or_ice` | 14 | 16 |
| `swap_two_installed_ice` | 13 | 6 |
| `swap_stolen_with_corp_scored` | 8 | 8 |
| `swap_pick` | 1 | 91 |
| `swap_this_root_with_other_root_or_hq` | 1 | 73 |
| `swap_source_ice_with_other` | 1 | 51 |
| `may_swap_protecting_attacked_ice_with_other_installed` | 1 | 49 |
| `swap_two_ice` | 1 | 40 |
| `swap_protecting_attacked_ice_with` | 1 | 39 |
| `swap_protecting_attacked_ice_pick_other` | 1 | 36 |

The kinds with high no-coverage counts (`swap_pick`, `swap_this_root_with_other_root_or_hq`, `swap_source_ice_with_other`, the `*_protecting_attacked_ice_*` family, `swap_two_ice`) are reached by no test in the area. Some are exercised by tests outside the selection. Widen the area's `grep` before writing new tests for them. Survivors that are only log strings or `StringLiteral` swaps in messages (44 in `swapKinds.ts`) don't need tests.

## RA-1 timing re-audit (2026-11-19)

Files mutated: `src/state/triggers/pendingAbilities.ts`, `replacements.ts`, `checkpointSnapshot.ts`, `storedConditionalHooks.ts` and `inlineConditionalHooks.ts`. `src/legality/checkpoints.ts` (4,800 lines) is left out; a run over it would take hours. Killed includes 7 timeouts. Survivors worth a test, for the RF session:

- **The note path** (CR 10.3.1a): emptying `noteStoredConditional` or `noteInlineConditional` survives, as do their duplicate checks. No selected test fails when a noted trigger never reaches the checkpoint, and none notes the same trigger twice between checkpoints (CR 9.6.4b).
- **Losing pending status** (CR 9.6.10): the identity and accessed-card exceptions in `pendingAbilitySourceStillActive`, and its zone list, survive.
- **Lifecycle** (CR 9.6.12): `markPendingAbilityResolving` and `markPendingAbilityImminent` status guards survive.
- **Replacement at interrupt open** (CR 9.9.9b): the loop in `applyActiveReplacementsAtInterruptOpen` survives because `listActiveExpectedReplacements` always returns an empty list. Equivalent until a static replacement is registered.
- **Snapshot diff** (CR 9.6.6): 30 survivors in `checkpointSnapshot.ts`, mostly fields of the facts and diff that no predicate test reads.

