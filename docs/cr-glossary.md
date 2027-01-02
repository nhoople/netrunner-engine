# Comprehensive Rules glossary (engine)

**Pin:** CR data tag **`v26.03`**.  
**Machine map:** [`data/cr-term-map.json`](../data/cr-term-map.json) (every unique term/subtype from `terms.json`).  
**Rebuild map:** `node scripts/build-cr-term-map.mjs` (preserves hand-maintained statuses).

Card text still wins on direct contradiction (**CR 1.2.1**). Status `card-text` means the term appears on cards and is not an engine rename target.

## Status values

| Status | Meaning |
|--------|---------|
| `aligned` | CR name used where modeled — including Effect IR kinds / intents named for the procedure (no separate TypeScript type required) |
| `alias` | True CR synonym of another aligned name (none currently) |
| `ui-only` | Display / host concept only |
| `unmodeled` | CR term exists; no dedicated engine id yet (backlog) |
| `card-text` | Card / subtype vocabulary |
| `na` | Not applicable to this host |

## Zones (CR chapter 4)

| CR zone | Cite | Corp | Runner | Shared bag / code |
|---------|------|------|--------|-------------------|
| Deck | 4.2 | R&D (`corp:rd`) | stack (`runner:stack`) | `PlayerState.deck` |
| Hand | 4.3 | HQ (`corp:hq`) | grip (`runner:grip`) | `PlayerState.hand` |
| Discard pile | 4.4 | Archives (`corp:archives`) | heap (`runner:heap`) | `PlayerState.discardPile` |
| Score area | 4.5 | `corp:score` | `runner:score` | `PlayerState.scoreArea` |
| Play area | 4.6 | partitions below | partitions below | `isPlayAreaZone` |
| Bank | 4.7 | — | — | credits/counters (no card ZoneId) |
| Set aside | 4.8 | `corp:set-aside` | `runner:set-aside` | bags / ZoneIds |
| Removed from the game | 4.9 | `removed-from-game` | same | |

Helpers: [`src/state/zones.ts`](../src/state/zones.ts).

### Play area partitions

CR **4.6** is one zone. The engine stores it as partitions (indexes), not separate CR zones:

- `server:${id}:root` / `server:${id}:ice` — Corp ice and root
- `runner:installed` — Runner installed programs/hardware/resources
- `corp:play-area` / `runner:play-area` + `PlayerState.playArea` — ops/events/currents/lockdowns in play (**8.6.x**)
- `hosted:${hostId}` + `hostedCardIds` — hosted cards are still in the play area (**4.6.5g** / **4.6.5h**)

Helpers: `isPlayAreaZone`, `isInPlayArea`, `playAreaCardIds`, `lingeringPlayAreaIds`, `enterLingeringPlayArea`.  
`getPublicView` exposes lingering `playArea`, nested `hostedCards`, shared `setAside` (**4.8**), and `badPublicityFund` (**10.6.2**). `counters` lists every counter on every card in play or in a score area (a run event's credits are in `run.eventCredits` during its run), `countersSetAside` those a resolving [trash] ability set aside (**1.9.1**, **9.5.5**, **10.2.3a**); no seat is told less than another. Do not reintroduce `runner:rig`.

## Timing windows

| CR term | Cite | Code |
|---------|------|------|
| Priority window | 9.2.4 | `PriorityWindowFrame`, `Action.pass_window` |
| Action window | 9.2.6 | `CORP_STEPS.takeAction`, `RUNNER_STEPS.takeAction` (no pass) |
| Paid ability window (PAW) | 9.2.7 | `PaidAbilityWindow`, `CORP_STEPS.actionPaw`, `RUNNER_STEPS.actionPaw` |
| Reaction window | 9.2.8 | `ReactionWindowFrame`, `openReactionWindow` |
| Interrupt window | 9.2.9 | `InterruptWindow` (each `*_interrupt`, not `*_interrupt_paw`) |
| Mid-access ability window | 9.2.10 | `BREACH_STEPS.midAccess`; pass with `Action.finish_access` |

**Pass** (**9.2.4b**, **9.2.10**): player-facing label is **Pass**, not “Continue” / “Finish accessing”.

Action window ≠ PAW. Convenience aliases must be named `actionPaw`, not `actionWindow`.

## Counters, damage, link, access

| CR term | Cite | Code | Banned |
|---------|------|------|--------|
| Advancement counters | 1.9.5f | `CardInstance.advancementCounters`, `CostSpec.advancementCounters` | `advancementTokens`, `source_advancement_tokens` |
| Random access limit | 7.3.5 | `RunState.randomAccessLimit` | `accessRemaining` |
| Core damage | 10.4.2b | `PlayerState.coreDamage` | `PlayerState.brainDamage` |
| Brain (alias of core) | 10.4.2c | `DamageType.brain` | — |
| Link value | 10.7.1 | `runnerLink` (UI: Link value) | — |
| Link strength | 10.8.3 | `TraceState.runnerLinkSpent`, `runnerTraceLink` | — |
| Agenda points | 1.17 | `agendaPointsFor` (UI: Agenda points) | stat label “Score” for points |

## Ability flags (CR 9.3.6)

Printed on each ability as `flag` / `flagRule` (`AbilityFlag` on `AbilityRecord` and `PaidAbility`). Words: `access`, `interface`, `interrupt`, `persistent`, `once_per_turn`, and `{ threat: N }`. Paid checks read `flag` only; load folds legacy `oncePerTurn` / `requiresThreat` into `flag`. No card-wide field copies `persistent`: persistence begins when the Runner trashes the active card while accessing it (**9.12.5a**). Trigger cost (**1.16.9**) is `PaidAbility.cost`.

## Dividends (CR 10.13)

Effect IR `dividends` with `{ n }` places **N** agenda counters for each hosted advancement past the advancement requirement at score begin (**10.13.1**, **10.13.2**). `scoreAgenda` snapshots counters and the effective requirement, then clears advancements when the agenda moves to the score area. Printed “past N” overadvance (not Dividends) uses `place_agenda_counters_past` `{ past, per? }` (e.g. Project Beale).

## Code entries

Each `code` entry in [`data/cr-term-map.json`](../data/cr-term-map.json), and each name in a **Code** column above, is one of:

- a top-level name declared in `src/`: a type, interface, function or constant (`PaidAbilityWindow`, `moveCard`);
- a path from such a name through its members: a property (`PlayerState.discardPile`, `RunState.phase`), a string literal of a union (`RunPhase.approach_ice`, `DamageType.core`), or the `type`, `kind` or `op` of one case of a union (`Action.pass_window`, `Primitive.gain_credits`, `Effect.choose`);
- a `ZoneId` (`corp:hq`, `server:${id}:root`, `hosted:${hostId}`); a `${…}` part stands for any id.

A term with no engine counterpart gets no made-up name: it is `unmodeled` with an empty `code`, its notes say so, and the test's unmodeled allowlist names it with a tracked follow-up. A name with `*` in a **Code** column is a pattern for a family of names and is not checked.

## Term check (CR audit tool 1.20)

CI: [`tests/repo/term-denylist.test.ts`](../tests/repo/term-denylist.test.ts) fails when

- a `code` entry, or a name in a **Code** column above, names nothing in `src/` (it resolves each one against the TypeScript types);
- a banned alias from `aliasesBanned` appears in `src/` or `tests/`, including the `.json` fixtures and a value cast past `tsc`.

The matcher is [`scripts/term-check.mjs`](../scripts/term-check.mjs). netrunner-game imports it from its pinned engine and runs it on its match and UI strings with this map. An alias of lowercase words joined by `-` or `:`, or a single lowercase word, is a string value (a zone or run phase) and matches only as a whole quoted string, so `"hq:ice"` is banned while `"server:hq:ice"` is not, and `"approach"` is banned while `"approach_ice"` is not. An alias of lowercase words joined by `_` only (a kind or run phase) matches as a whole word anywhere, quoted or as an object key, so a banned `encounter_ice` would match while `trash_encounter_ice_if_strength_lte` would not. A server zone without its `server:` prefix (`"hq:ice"`, `"remote-1:root"`) is matched by pattern. An alias with a `.` is a member path, which must name nothing in `src/`. Any other alias is an identifier and matches anywhere.

Made-up names that tests once used are banned under the term they misname: `corp:hand` and `runner:hand` (hand: `corp:hq`, `runner:grip`), `corp:play`, `runner:play`, `corp:identity` and `runner:identity` (play area), `corp:score-area` and `corp:scored` (score area: `corp:score`), `corp:discard` (discard pile: `corp:archives`), `hq:ice` (server: `server:hq:ice`), `corp:hosted` and `runner:hosted` (hosted: `hosted:${hostId}`), the run phases `approach` (`RunPhase.approach_ice`) and `approach-server` (approaching the server is a step of the movement phase, CR 6.9.4g, named `approachServer`; the trigger, event and run hook `approach_server` name that step), and the member paths of the run phases area 14 renamed or removed: `RunPhase.approach_server`, `RunPhase.encounter` (`RunPhase.encounter_ice`), `RunPhase.ends` (`RunPhase.run_ends`), and `RunPhase.breach` and `RunPhase.access` (a breach is a step of the Success Phase, CR 6.9.5b: `RunState.breaching`).

Cards pin **`v1.147.5+`** ships CR interrupt windows, advancement counters, Elevation `dividends`, Beale-style `place_agenda_counters_past`, and open-location public fields (`playArea`, set-aside `groupId`, `badPublicityFund`, nested `hostedCards`). Older card tags are unsupported by this pin.

## Full inventory

See `data/cr-term-map.json` for every unique CR term/subtype (~242). Procedure verbs (*gains*, *using*, *take*, …) are `aligned` when Effect IR or intents already name that procedure. Status `card-text` is printed/subtype language, not an engine rename target.

### Remaining `unmodeled`

None. `tests/repo/term-denylist.test.ts` asserts the unmodeled list stays empty.

### Remaining `alias`

None. **CR 1.9.1a** makes *counter* and *token* interchangeable; named types use `*Counters` / `source_*_counters` in code.
