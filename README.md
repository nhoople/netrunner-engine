# Netrunner engine

Part of [nhoople/netrunner](https://github.com/nhoople/netrunner). These repositories stay separate and are consumed by release tag.

Hand-authored TypeScript **rules engine library** for Android: Netrunner. It is **not** a Comprehensive Rules → AST compiler and not a networked game client.

**Repo:** [github.com/nhoople/netrunner-engine](https://github.com/nhoople/netrunner-engine)

Depends on:

- [netrunner-comprehensive-rules-data](https://github.com/nhoople/netrunner-comprehensive-rules-data), pinned by release tag in [`data/cr-pin.json`](data/cr-pin.json)
- [netrunner-cards-data](https://github.com/nhoople/netrunner-cards-data), pinned by release tag in [`data/cards-pin.json`](data/cards-pin.json)

The versions that go together are in the project [pin table](https://github.com/nhoople/netrunner#readme).

### Cards ↔ engine pairing

A set-complete shares one semver on cards-data and this engine; between set-completes the engine ships maintenance releases on its own. Pin a **release tag**, not `master`. The current pair is in the project [pin table](https://github.com/nhoople/netrunner#readme).

Prior set-complete / maintenance tags: [cards Releases](https://github.com/nhoople/netrunner-cards-data/releases) · [engine Releases](https://github.com/nhoople/netrunner-engine/releases).

Declared pin: [`data/cards-pin.json`](data/cards-pin.json) (`npm run fetch-cards`). GitHub Releases are cut at **set-complete** (wave pool status → `supported`, advertised host floor) or by **explicit manual** release. Pack IR/wiring work lands as PR merges; pin consumers to a release tag, not `master`. Intermediate progress tags may still exist on GitHub history — prefer the **Current** floor tag above. Maintenance / quality tags (e.g. `v1.34.0`) still publish when consumers should pin past a prior milestone.

## Requirements

- Node.js 26+

## Setup (consumers & contributors)

Pin story for a clean checkout:

1. **Declare** pins in [`data/cr-pin.json`](data/cr-pin.json) (CR tag) and [`data/cards-pin.json`](data/cards-pin.json) (cards-data tag) — always a **release tag**, never `master`.
2. **Fetch** into gitignored `vendor/` (CI and local tests both need this).
3. **Run** tests or development hosts that call the library API.

The setup command and the checks to run before a commit (the same ones CI runs) are in [`AGENTS.md`](AGENTS.md), their one home. `npm run fetch-cr` and `npm run fetch-cards` fetch one pin each; `npm run prepare-data` runs both.

If the cards-data GitHub tag is not yet published, `fetch-cards` falls back to a local checkout at `../netrunner-cards-data`, `/home/ubuntu/repos/netrunner-cards-data`, or `$CARDS_DATA_ROOT`.

### Development hosts (CLI / demos)

Hosts are thin scripts over `createGame` / `queryLegality` / `applyIntent` / `getPublicView`. They are **not** a game client (no UI/network).

```bash
npm run cli:help             # usage + pin/fetch reminder
npm run demo:library         # host loop: createGame → legality → applyIntent → getPublicView
npm run demo                 # decline-rez empty remote (stopAfterFirstCycle)
npm run demo:ice-break       # rez Ice Wall + Marjanah break → success
npm run demo:ice-etr         # rez + unbroken ETR → unsuccessful
npm run demo:pump-break      # Palisade (remote) + pump Marjanah → break
npm run demo:multi-sub-etr   # Hortum unbroken: gain ¢ then ETR
npm run demo:fortify-pump    # Palisade remote strength + pump past it
npm run demo:tithe           # Tithe: net damage + Corp gains ¢
npm run demo:rototurret      # Rototurret: trash program + ETR
npm run cli                  # interactive stepper (number / state / view / quit)
```

## Library API (headless)

Pure functions only — no sockets, HTTP, or UI in this package. This is the stable surface a future online Project should consume:

| Function | Role |
|----------|------|
| `createGame(options?)` | New game (`stopAfterFirstCycle: false` by default) |
| `queryLegality(state)` | Legal intents + window / priority / cites |
| `applyIntent(state, intent)` | Apply one intent; returns new state or cited error |
| `getPublicView(state, side)` | Side-filtered public snapshot for hosts |

```ts
import {
  createGame,
  queryLegality,
  applyIntent,
  getPublicView,
} from "netrunner-engine";

let state = createGame({ agendaPointsToWin: 7 });
const legal = queryLegality(state);
// Prefer picking from legality.legal (each entry has actor + CR cites).
const result = applyIntent(state, legal.legal[0]!.action);
if (result.ok) state = result.state;
const view = getPublicView(state, "runner");
```

`createInitialState` / `applyAction` / `legalActions` remain exported for older demos and tests; new hosts should prefer the four functions above. Run `npm run demo:library` for a printed example of that loop.

## Contributing

The pull request process, the CR adherence gate, and the CI checks are in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## CR pin

| Mechanism | Location |
|-----------|----------|
| Declared pin | [`data/cr-pin.json`](data/cr-pin.json) — tag, repo, raw GitHub base URL, file list |
| Fetch script | [`scripts/fetch-cr-data.mjs`](scripts/fetch-cr-data.mjs) — `npm run fetch-cr` |
| Vendored files | `vendor/cr-data/` (`index.json`, `timing-structures.json`, `nodes.json`, `PIN.json`) |

`nodes.json` is listed in the pin and fetched with the rest; it is gitignored (large) so a clean checkout needs `npm run fetch-cr` before tests. Engine host code cites CR **numbers** and stable **ids**. Tests resolve numbers through the pinned `index.json`, require every pin-listed vendor file (including `nodes.json`), and check graph `stepId`s against `timing-structures.json`.

CR data is authority for **citations and timing IDs**, not executable card behavior. The engine does **not** compile `nodes.json` into effects. When Null Signal ships a new CR, follow [`docs/cr-pin-bump-checklist.md`](docs/cr-pin-bump-checklist.md).

## Card pin

Cards remain **pure data**. Definitions live in the sibling consumer repo [netrunner-cards-data](https://github.com/nhoople/netrunner-cards-data); this engine keeps loader / Effect IR / eval.

| Mechanism | Location |
|-----------|----------|
| Declared pin | [`data/cards-pin.json`](data/cards-pin.json) — tag, repo, archive URL, required paths |
| Fetch script | [`scripts/fetch-cards-data.mjs`](scripts/fetch-cards-data.mjs) — `npm run fetch-cards` |
| Vendored files | `vendor/cards-data/`, a copy of the cards repo's `data/`: `rules/` (`schema.json`, `pool.json`, `corp/`, `runner/`), `print/` (`printed/`, `printings/`, sets and cycles), `formats/`, `rulings/`, and `PIN.json`. The cards repo's `bookkeeping/` is not vendored. Cards tags before `v1.148.0` have the flat layout (`pool.json`, `corp/`, `printed/` at the top) and do not load here |

`vendor/cards-data/` is gitignored; a clean checkout needs `npm run fetch-cards` (or `npm run prepare-data`) before tests. The loader validates Effect IR and **fails closed** on unknown nodes. `pool.json` declares the supported corpus and **corpus order through Magnum Opus** (the pinned cards; `mor` absorbed) then SC19 → Downfall → Uprising → Gateway → SU21 → Midnight Sun → Parhelion → TAI → RWR → Elevation → Vantage Point. Partial cards mark unimplemented clauses in an `unsupported` array.

**Authoritative corpus:** pinned cards `pool.json` — **68/68** waves `supported` (see `corpusOrder` + wave `status` / card counts). Do not treat any shorter README wave list as complete.

## Effect IR

Card abilities are a hand-authored effect language evaluated by `evalEffect`, not compiled from the Comprehensive Rules text. The grammar is in [`docs/effect-ir.md`](docs/effect-ir.md).

## What the engine does

- Nested priority / paid-ability windows (CR 9.2.4 / 9.2.4d)
- Timing step graph (11.2–11.5) with appendix labels
- Basic actions, operations/events, identity click abilities
- Advance / score / steal agendas; win by agenda points or flatline
- Central breach access (HQ / R&D / Archives candidates)
- Run ice: rez, break (multi-break / AI `*`), multi-sub resolve, jack-out
- Damage types + prevention hooks; traces; recurring / hosted / virus costs
- Effect choices (`choose` / `choose_option`)
- `queryLegality` / `explainAction`, checkpoints, cannot effects

## What it does not do

- UI / multiplayer / networking (out of scope for this Project)
- Full NetrunnerDB / every NSG expansion beyond the declared `pool.json` corpus (Gateway → Vantage Point today)
- Compiling `nodes.json` or Comprehensive Rules prose into executable behavior. Effect IR is hand-authored. Example boards in `tests/cr-examples/cr-examples-chN.test.ts` prove the outcomes those examples name. A catalog sweep proves an ability ran on its step, a missing window, cost, encounter, or target was refused, a score or steal moved the agenda (CR 1.17.6, CR 1.17.7), and a one-instruction subroutine changed the board by its printed number (`tests/printed/printed-board.test.ts`). A play ability such as Hedge Fund resolves from its instruction and does not need that sentence stored.
- Deckbuilding during a game. `deckbuildingReport` checks extra copies, influence after a reduction, minimum deck size (CR 1.4.3), the identity's influence limit (CR 1.4.5), and the Corp agenda band (CR 1.4.6) before a match exists. CR 3.1.2: those limits do not apply once the game has started. Format bans stay with the host.
- Perfect fidelity for every printed clause outside the supported mapping (partial cards use explicit `unsupported` notes; supported waves must keep those empty unless allowlisted)
- Full **9.12** continuous-effect compiler. Blanking order (CR 9.12.1d / 9.12.1e) covers Standard. A gained subtype that feeds a further grant is the continuous subtype layer (Mother Goddess, Egret, Warden Fatuma).

## Layout

Every top-level folder and every folder under `src/` is listed here; `tests/repo/readme-layout.test.ts` fails on a folder this map leaves out or names wrongly. No `src/` file may pass 2,000 lines (`tests/repo/src-file-size.test.ts`); the files already over it are on a shrink-only list, `tests/baselines/src-file-size.json`.

```
data/                     # pins: cr-pin.json (CR tag), cards-pin.json (cards-data tag); cr-term-map.json
docs/                     # Effect IR grammar and generated kind reference, CR adherence gate, pin bump checklist, mutation scores
scripts/                  # fetch the pinned data (download.mjs tries again when GitHub fails for a moment), seeded playouts, generators for baselines and the kind reference, the term check matcher, the release tag and Broken on purpose checks
stryker/                  # mutation-test configs, one per CR audit area (local runs only)
src/                      # index.ts: the package entry; cli.ts: the development host
  actions/                # apply.ts: applyAction; chooseOption.ts: choice dispatch; accessActions.ts: the access and breach actions; install, run, rez, break, play, score, access, phase
  api/                    # library.ts: createGame / queryLegality / applyIntent / getPublicView
  cards/                  # load.ts: the card loader; cardDef.ts: the CardDef type; instantiateCard.ts and copyOptionalCardFields.ts: building a card from its definition; short-game setup and runtime helpers
  cr/                     # reads the pinned CR data in vendor/cr-data/
  debug/                  # hooks tests set: invariants after each action, timing steps, legality agreement
  demo/                   # scripted games and test drivers for the demos
  effects/                # eval.ts: the evaluator; coreKinds.ts: the kind registry; abilityRecord.ts, continuation.ts, primitiveNames.ts. Every other file is in a folder: one per CR audit area, plus continuous/ and triggers/ for the rules no single area owns
    access/               # accessing and breaching (CR ch. 7): the breach-replacement kinds and the other access kinds
    continuous/           # effects for a duration (CR 9.10, 9.12): ice and breaker strength (iceStrength.ts), can't-restrictions (forbidKinds.ts), and the boost, grant, blank, hand-size and memory kinds
    counters/             # counters and advancement: counterPrimitives.ts, the place and remove kinds, and the other counter kinds
    damageAndPrevention/  # damage and its prevention (CR 10.4): damagePrimitives.ts and the prevent kinds
    hostingAndTrash/      # hosting and trashing (CR 1.13, 1.19): corpTrash.ts, the host kinds, and the trash kinds by side and zone
    install/              # installing cards (CR 8.5): corpInstall.ts, runnerInstall.ts, installs by ability (corpAbilityInstall.ts), and the install kinds by side and zone
    ir/                   # the Effect IR types: one Primitive file per kind family, conditions, effect tree, known kinds, fx builders, validation
    keywordsAndCredits/   # keywords and credits (CR 10.5–10.7, 10.9–10.13, 1.10): the credit, tag, bad publicity and hosted-credit primitives, credit tallies, the gain and pay kinds
    rez/                  # rezzing and derezzing (CR 8.1): the rez and derez kinds
    run/                  # run flow (CR ch. 6): runPrimitives.ts, encounterPrimitives.ts, the set kinds and the other run kinds
    searchAndDeck/        # drawing (draw.ts), searching and shuffling (CR 8.7), deck order, and adding cards from Archives or the heap
    setupAndEnd/          # game setup and end (CR 1.4–1.7): identity changes and winning the game
    swap/                 # swapping cards (CR 8.8): the swap kinds
    triggers/             # choices and conditional abilities (CR 9.6): choose_card and choose_cards, the choose and resolve kinds, first- and second-time-each-turn triggers (firstTimeEachTurnTriggers.ts)
    turnAndActions/       # turn structure and actions (CR ch. 5): clicks, psi games, traces, playing cards, breaking subroutines, scoring and forfeiting
    uninstallAndPosition/ # uninstalling and moving cards, and the Runner's position in a run (CR 8.5.10, 6.2): the move and return kinds
    visibility/           # what a seat may see (CR 1.21, 10.2): the reveal, look and expose kinds, faceup and facedown, the card names a player may choose (cardNames.ts)
  legality/               # candidates.ts: collectCandidateActions; checkpoints, priority, legality queries
  state/                  # ids.ts, rng.ts, zones.ts: shared plumbing. Every other file is in a folder: one per CR audit area, plus continuous/ and triggers/ for the rules no single area owns
    access/               # accessing cards (CR ch. 7): access candidates and filters, access-step abilities, abilities that replace a breach
    cardFlags/            # card flags and static declarations: what the loader copies onto a card and when each declaration runs
    continuous/           # continuous effects (CR 9.12): whether a card is active (1.8), blanking, lingering effects (9.10), currents and lockdowns in the play area, continuous cost, subroutine, strength and hand-size modifiers
    counters/             # counters and advancement: which cards may be advanced, power-counter thresholds
    damageAndPrevention/  # damage and its prevention (CR 10.4)
    hostingAndTrash/      # hosting and trashing (CR 1.13, 1.19): hostCard and trashCard, trash-triggered abilities, trash interrupts
    install/              # installing cards (CR 8.5): install-triggered abilities and install discounts
    keywordsAndCredits/   # keywords and credits (CR 10.5–10.7, 10.9–10.13, 1.10): tags, bad publicity, sabotage, mark and charge (keywords.ts), spending credits, recurring and hosted credits (runnerCredits.ts), the cost model (costs.ts)
    rez/                  # rezzing and derezzing (CR 8.1): rez-triggered abilities
    run/                  # run flow (CR ch. 6): starting a run and its legality and taxes, the hooks each run step fires (run begin, approach, encounter, pass, bypass, success, end), end the run
    searchAndDeck/        # searching and deck order (CR 8.7): when a seat may look at a hidden zone during a search
    setupAndEnd/          # game setup and end (CR 1.4–1.7): createGame, starting hands, identity faces and additional identities (CR 1.5.4), before-first-turn hooks, the empty R&D loss
    swap/                 # swapping cards (CR 8.8): swapCards, the one swap procedure, and its legality check
    triggers/             # conditional abilities and their machinery (CR 9.6): pending abilities, stored triggers, trigger predicates over checkpoint facts, the conditional collectors that span several areas; interrupts and replacements (9.9); pending choices
    turnAndActions/       # turn structure and actions (CR ch. 5): per-turn bookkeeping, turn begin and end and phase-end hooks, clicks, scoring and stealing agendas, breaking subroutines (break.ts), psi games and traces
    types/                # the game state types, one file per thing they describe: shared words, card (with its hooks and costs), abilities, servers, players, turn, run, restrictions, checkpoints, pending abilities, windows, lingering effects, pending choices, game, actions, public view
    uninstallAndPosition/ # uninstalling, rearranging ice, and the Runner's position in a run (CR 8.5.10, 8.3, 6.2)
    visibility/           # what each seat may see (CR 1.21, 10.2): seat visibility, revealing, exposing
  timing/                 # graph.ts: the timing step graph (CR 11.2–11.5); machine.ts: stepping through it
    graph/                # the steps graph.ts joins into STEPS, one file per part of the timing structures (opening, Corp turn, Runner turn, each run phase, breach and access), and stepHelpers.ts: the step builders and the procedures the steps call
tests/                    # every test, in folders that mirror src/ or hold one kind of check; tests/README.md lists each folder
vendor/                   # pinned data, fetched by npm run prepare-data
  cr-data/                # Comprehensive Rules JSON (nodes.json is gitignored)
  cards-data/             # card data at the cards pin: rules/, print/, formats/, rulings/ (gitignored)
```
