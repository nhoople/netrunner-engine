# Game exports

Matches exported from the netrunner-game debug page ("Export as an engine test"). Each
`*.json` holds the opening state, every engine action the host applied (including
priority windows it passed without a log line), the invariant failures by step, and
the final state's hash. `tests/game-export/game-exports.test.ts` replays each one with
`applyAction` then `autoWalk` per step and expects the same failures and final state.
The loader is `tests/game-export/loader.ts`.

Failures use the playout seed fixtures' shape (`tests/fixtures/playout-seeds.json`):
`{ code, step, detail }`, keyed on `code@step`, with step -1 for the opening.

## Adding one

Download the fixture from the match's debug page, give it a name that says what it
checks, and add it here. A fixture that records an invariant problem also needs that
problem in `tests/baselines/invariants.json` for this test (see
`tests/setup/invariants.ts`).

## Files

| Fixture | What it checks |
|---|---|
| `tithe-run-hq.json` | Scenario: Runner runs HQ past a rezzed Tithe. Both subroutines fire (1 net damage trashes the only grip card; the Corp gains 1¢), then the Runner accesses HQ |

## Re-derived steps

`tithe-run-hq.json` was exported when the engine passed for a player with no window act
(engine v1.147.252). The engine now gives the second player priority in every window
(CR 9.2.7a), so the steps include the passes the host makes for such a player, each with
`logSeq: null`. They were derived by replaying the export with the test driver
`src/demo/passIdle.ts`. The final state differs from the original in one checkpoint id:
the jack-out choice (CR 6.9.4c) no longer gives the Corp priority, so the checkpoint
before it (CR 10.3.3) does not occur.

Engine PF-S1 (the printed-text sweep S1 fixes) added three turn fields
(`firstInstalledCorpCardTrashUsedThisTurn`, `firstInstalledCorpCardTrashMetPending`,
`advancedSincePreviousCheckpoint`). The replayed state with those three fields removed
hashes to the old final hash, so only the hash was updated.

Engine RF-1 (the timing re-audit fixes) added the cost checkpoint after a basic action's
click and after an install cost (CR 10.3.4, 8.5.16d). The replayed state differs from the
one before only in the log, the id counters, and the checkpoint snapshot (every other
field is equal), so only the hash was updated.

Engine FX-small decides whether the run stops when the Runner approaches the server
(CR 6.9.4g) from open information: it stops whenever an unrezzed ice is installed, so
the Runner cannot tell a facedown Formicary from other ice (CR 10.2.2b). The fixture's
unrezzed Palisade on remote-1 now stops the HQ run there, so two passes with
`logSeq: null` (the Corp's, then the Runner's) were added before the access. The
replayed state differs from the one before only in the id counters and the checkpoint
snapshot's id (the stop's priority window, its closing checkpoint, and the checkpoint
outside the movement phase, CR 10.3.6), so only the hash was updated.

Engine PF-S3c records two new turn facts: that the Runner took the basic run action
(Enhanced Login Protocol counts only that, not a run event) and that the Runner has
encountered a piece of ice this turn (Scrubbed's first ice each turn). The fixture's HQ run
sets both, so the replayed state differs from the one before only in those two fields;
only the hash was updated.

Engine PF-S3e (the printed-text sweep S3i and S3j fixes) records "the first time each turn" for Obelus (`esObelusRunEndUsed`, the first successful HQ or R&D run end) and MaW (`mawFiredThisTurn`, the first access the Runner leaves alone) when that event happens, whether or not the card is installed (CR 9.3.2b, 9.6.5b). The fixture's HQ run sets both to true; with those two fields set back, the replayed state hashes to the old final hash, so only the hash was updated.

Engine PF-S3f (the printed-text sweep S3k, S3l and S3m fixes) records two more turn facts when their events happen: Steve Cambridge's "the first time each turn you make a successful run on HQ" (`steveCambridgeUsedThisTurn`, CR 9.3.2b), and how many times the Runner would take tags or suffer net damage this turn (`tagsOrNetDamageWouldThisTurn`, No One Home). The fixture's HQ run and Tithe's net damage set both; with those two fields set back, the replayed state hashes to the old final hash, so only the hash was updated.

Engine FX-hq-draw (CR 7.3.4a): the Runner no longer names a card in HQ. Step 14, the
access of the one card in HQ, now takes the random card from HQ (`hq:random-card`), and
the card is drawn at that moment. The draw takes one number from the seeded stream that
the old one-card shuffle at the start of the breach did not, so the replayed final state
differs from the old one only in `rngState`, and only the hash was updated.

Engine FX-card-id (a card seen once cannot be followed into a hidden zone, CR 1.12.1, 10.2.2a) records each card's object number and object zone (`objectNumber`, `objectZone`, written by `zones.ts`) and the view epoch (`viewEpoch`, one per applied action), which a seat's view names cards by. With those three fields set back, the replayed state hashes to the old final hash, so only the hash was updated.

Engine area 8c (v1.148.33) always stops the access of a card the Corp or a spectator may
not see at the mid-access step (CR 10.2.2b), so the Runner passes it there. The HQ access
at step 14 now has the Runner's `finish_access` as step 15 (`logSeq: null`). The final
state differs from the earlier one only in `viewEpoch` (one more applied action), so the
step and the hash were updated.

CR audit area 9 added two turn fields (`damageWouldThisTurn`, the per-turn count of
damage that would be suffered by type, CR 9.9.5a; and `damageTrashedCardIds`, the
cards the last damage trashed). The replayed state with those two fields removed
hashes to the old final hash, so only the hash was updated.

Paired cut B1 added three turn fields for Autoscripter's "the first time each turn you
install a program from your grip during your turn" (`gripProgramsInstalledDuringRunnerTurn`,
`firstGripProgramInstallMetPending`, `firstGripProgramInstallUsedThisTurn`). The replayed
state with those three fields removed hashes to the old final hash, so only the hash was
updated.

CR audit slice 15b added one turn field (`creditSpendPending`, the abilities a payment
has set off and the next checkpoint will mark pending, CR 10.3.4). The replayed state
with that field removed hashes to the old final hash, so only the hash was updated.

Engine 15d (one tag procedure, CR 10.5) counts how often the Runner avoided or removed tags this turn (`timesRunnerAvoidedOrRemovedTagsThisTurn`) in place of the cards that already answered (`onFirstAvoidOrRemoveTagFiredIds`), counts the tags removed this turn (`tagsRemovedThisTurn`), and adds the number of tags the Runner is considered to have to the checkpoint snapshot (`runnerTagsCounted`). With the three new fields removed and the old one set back to an empty list, the replayed state hashes to the old final hash, so only the hash was updated.
