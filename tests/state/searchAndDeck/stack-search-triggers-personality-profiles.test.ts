/**
 * Personality Profiles triggers on a search of the stack, whether or not
 * the search finds a card, and its trash resolves before the card found
 * is added to the grip. Expected values come from the rules and the
 * printed text only:
 *
 * - Personality Profiles: "Whenever the Runner searches the stack or
 *   installs a card from the heap, they trash 1 card from the grip at
 *   random."
 * - Tyson Observatory: "[click], [click]: Search your stack for a piece of
 *   hardware, reveal it, and add it to your grip. Shuffle your stack."
 * - Djinn: "[click], 1[credit]: Search your stack for a virus program,
 *   reveal it, and add it to your grip. Shuffle your stack."
 * - CR 8.7.5: "If the trigger condition of a conditional ability involves
 *   a search, that ability becomes pending after the search is completed
 *   and any shuffling is performed, but before the found cards are acted
 *   on."
 * - CR 8.7.2e: the searching player "may choose to fail to find anything";
 *   CR 8.7.3: the deck is reshuffled "whether or not any cards are found".
 *   The stack is searched either way, so the trigger condition is met.
 * - CR 1.2.4: "as much of that instruction as possible is carried out":
 *   with no card in the grip, there is nothing to trash.
 *
 * So with Personality Profiles in the Corp's score area: a search that
 * finds nothing still trashes a grip card; a search that finds a card
 * trashes from the grip as it was before the card is added, so the card
 * found is never the one trashed. With the grip empty when the search
 * starts, nothing is trashed and the card found stays in the grip.
 *
 * Form: Personality Profiles is installed, advanced and scored by legal
 * moves (tests/helpers/game.ts `installAndScore`); the Runner installs the
 * searching card and uses it with listed actions. The grip and the stack
 * are set with `setZone`/`putCard` before the game is played on, as the
 * cards a player starts with (the default placeholder cards leave the
 * game).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  installAndScore,
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** One move as the match host takes it. */
function hostStep(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
  if (!listed) {
    throw new Error(
      `${JSON.stringify(action)} is not listed at ${s.timingKey}`,
    );
  }
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Personality Profiles scored by the Corp, then the Runner's first action.
 * The grip is `first` and `grip` (as `grip-0` and on); the stack is `stack`
 * (as `stack-0` and on), top first.
 */
function deal(
  first: string,
  grip: readonly string[],
  stack: readonly string[],
): GameState {
  let s = newGame({ hq: ["personality-profiles"], grip: [first] });
  const stackIds = stack.map(
    (def, i) => putCard(s, def, "runner:stack", { id: `stack-${i}` }).id,
  );
  setZone(s, "runner:stack", stackIds);
  const gripIds = grip.map(
    (def, i) => putCard(s, def, "runner:grip", { id: `grip-${i}` }).id,
  );
  setZone(s, "runner:grip", [`${first}-1`, ...gripIds]);
  s = installAndScore(s, "personality-profiles-1");
  // The default Corp identity may add a card from Archives to HQ when an
  // agenda is scored: decline it.
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  return toRunnerAction(endTurn(s));
}

/** As `deal`, with `searcher` installed by the Runner's first action. */
function build(
  searcher: "tyson-observatory" | "djinn",
  grip: readonly string[],
  stack: readonly string[],
): GameState {
  const s = deal(searcher, grip, stack);
  return toRunnerAction(runnerInstall(s, `${searcher}-1`));
}

/** Use the searching card's paid ability: the search opens. */
function useSearch(s: GameState, cardId: string): GameState {
  const uses = legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  if (uses.length !== 1) {
    throw new Error(`${cardId}: ${uses.length} paid abilities listed`);
  }
  return hostStep(s, uses[0]!);
}

/** Answer the Runner's open question with the option whose label passes `pick`. */
function pickOption(
  s: GameState,
  pick: (label: string) => boolean,
): GameState | undefined {
  const option = s.pendingChoice?.options.find((o) => pick(o.label));
  return option
    ? hostStep(s, { type: "choose_option", optionId: option.id })
    : undefined;
}

/**
 * Answer the Runner's open question with the option whose label matches
 * `label`, and fail the setup if none does.
 */
function answer(s: GameState, label: RegExp): GameState {
  const next = pickOption(s, (l) => label.test(l));
  if (!next) {
    throw new Error(
      `no option ${label} in ${JSON.stringify(s.pendingChoice?.options.map((o) => o.label))}`,
    );
  }
  return next;
}

/**
 * Play on to the Runner's next action. Any further question the Runner is
 * asked (Meeting of Minds' reveal, a search with nothing to find) is
 * answered with the option that takes nothing: "None" or "Done" when
 * offered, otherwise the first.
 */
function finish(s: GameState): GameState {
  for (let i = 0; i < 10 && s.pendingChoice?.chooser === "runner"; i++) {
    const options = s.pendingChoice.options;
    const none =
      options.find((o) => o.id === "choose-cards-done") ??
      options.find((o) => /^(none|done)$/i.test(o.label)) ??
      options[0]!;
    s = hostStep(s, { type: "choose_option", optionId: none.id });
  }
  return toRunnerAction(s);
}

/** The heap, sorted: no rule orders it for these checks. */
function heap(s: GameState): string[] {
  return [...s.runner.discardPile].sort();
}

/** Play on passively to the Runner's next action. */
function settle(s: GameState): GameState {
  return toRunnerAction(s);
}

describe("Personality Profiles and Tyson Observatory's search of the stack (CR 8.7.5)", () => {
  it("control: Personality Profiles is in the Corp's score area and Tyson Observatory installed", () => {
    const s = build("tyson-observatory", ["sure-gamble"], ["spy-camera"]);
    expect(s.cards["personality-profiles-1"]!.zone).toBe("corp:score");
    expect(s.cards["tyson-observatory-1"]!.zone).toBe("runner:installed");
    expect(s.runner.hand).toEqual(["grip-0"]);
  });

  it("when the Runner finds a piece of hardware, the one other card in the grip is trashed and the card found is not (CR 8.7.5)", () => {
    const s = build(
      "tyson-observatory",
      ["sure-gamble"],
      ["diesel", "spy-camera", "daily-casts"],
    );
    const open = useSearch(s, "tyson-observatory-1");
    const picked = pickOption(open, (l) => l.includes("Spy Camera"));
    expect(picked, "Spy Camera is offered").toBeDefined();
    const end = settle(picked!);
    expect(end.runner.discardPile, "the heap").toEqual(["grip-0"]);
    expect(end.runner.hand, "the grip").toEqual(["stack-1"]);
  });

  it("guard: when the grip is empty and the Runner finds a piece of hardware with Tyson Observatory, the card found stays in the grip: nothing was in the grip to trash (CR 8.7.5, 1.2.4)", () => {
    const s = build(
      "tyson-observatory",
      [],
      ["diesel", "spy-camera", "daily-casts"],
    );
    expect(s.runner.hand).toEqual([]);
    const open = useSearch(s, "tyson-observatory-1");
    const picked = pickOption(open, (l) => l.includes("Spy Camera"));
    expect(picked, "Spy Camera is offered").toBeDefined();
    const end = settle(picked!);
    expect(end.runner.hand, "the grip").toEqual(["stack-1"]);
    expect(end.runner.discardPile, "the heap").toEqual([]);
  });

  it("when the stack holds no hardware and the Runner finds nothing, one card is still trashed from the grip (CR 8.7.3, 8.7.5)", () => {
    const s = build(
      "tyson-observatory",
      ["sure-gamble"],
      ["diesel", "sure-gamble", "daily-casts"],
    );
    let end = useSearch(s, "tyson-observatory-1");
    if (end.pendingChoice?.chooser === "runner") {
      // The only answers find nothing: take the first.
      end = hostStep(end, {
        type: "choose_option",
        optionId: end.pendingChoice.options[0]!.id,
      });
    }
    end = settle(end);
    expect(end.runner.discardPile, "the heap").toEqual(["grip-0"]);
    expect(end.runner.hand, "the grip").toEqual([]);
  });

  it("when the stack holds hardware and the Runner chooses to find nothing, one card is still trashed from the grip (CR 8.7.2e, 8.7.5)", () => {
    const s = build(
      "tyson-observatory",
      ["sure-gamble"],
      ["diesel", "spy-camera", "daily-casts"],
    );
    const open = useSearch(s, "tyson-observatory-1");
    const nothing = pickOption(open, (l) => !l.includes("Spy Camera"));
    expect(nothing, "an answer that finds nothing is offered").toBeDefined();
    const end = settle(nothing!);
    expect(end.runner.deck, "Spy Camera stays in the stack").toContain(
      "stack-1",
    );
    expect(end.runner.discardPile, "the heap").toEqual(["grip-0"]);
    expect(end.runner.hand, "the grip").toEqual([]);
  });
});

describe("control: Personality Profiles and Djinn's search of the stack", () => {
  it("control: when the Runner searches the stack with Djinn and finds a virus program, one card is trashed from the grip", () => {
    const s = build("djinn", ["sure-gamble"], ["diesel", "imp", "corroder"]);
    const heapBefore = s.runner.discardPile.length;
    const open = useSearch(s, "djinn-1");
    const picked = pickOption(open, (l) => l.includes("Imp"));
    expect(picked, "Imp is offered").toBeDefined();
    const end = settle(picked!);
    expect(end.runner.discardPile.length - heapBefore).toBe(1);
  });

  it("when the grip is empty and the Runner finds a virus program with Djinn, the card found stays in the grip: the trash comes before it is added (CR 8.7.5, 1.2.4)", () => {
    const s = build("djinn", [], ["diesel", "imp", "corroder"]);
    expect(s.runner.hand).toEqual([]);
    const open = useSearch(s, "djinn-1");
    const picked = pickOption(open, (l) => l.includes("Imp"));
    expect(picked, "Imp is offered").toBeDefined();
    const end = settle(picked!);
    expect(end.runner.hand, "the grip").toEqual(["stack-1"]);
    expect(end.runner.discardPile, "the heap").toEqual([]);
  });
});

describe("Personality Profiles and Replicator's search of the stack (CR 8.7.5)", () => {
  it("when the Runner installs Replicator and finds another copy, the one other card in the grip is trashed and the copy found is not (CR 8.7.5)", () => {
    let s = deal(
      "replicator",
      ["sure-gamble"],
      ["diesel", "replicator", "daily-casts"],
    );
    s = runnerInstall(s, "replicator-1");
    s = answer(s, /^Search/);
    s = answer(s, /^Replicator$/);
    const end = finish(s);
    expect(heap(end), "the heap").toEqual(["grip-0"]);
    expect(end.runner.hand, "the grip").toEqual(["stack-1"]);
  });

  it("when the Runner chooses to search with Replicator and the stack holds no copy, one card is still trashed from the grip (CR 8.7.3, 8.7.5)", () => {
    let s = deal(
      "replicator",
      ["sure-gamble"],
      ["diesel", "sure-gamble", "daily-casts"],
    );
    s = runnerInstall(s, "replicator-1");
    s = answer(s, /^Search/);
    const end = finish(s);
    expect(heap(end), "the heap").toEqual(["grip-0"]);
    expect(end.runner.hand, "the grip").toEqual([]);
  });

  it("control: when the Runner declines Replicator's search, nothing is trashed: declining is not a search", () => {
    let s = deal(
      "replicator",
      ["sure-gamble"],
      ["diesel", "replicator", "daily-casts"],
    );
    s = runnerInstall(s, "replicator-1");
    s = answer(s, /^Decline/);
    const end = finish(s);
    expect(heap(end), "the heap").toEqual([]);
    expect(end.runner.hand, "the grip").toEqual(["grip-0"]);
  });
});

describe("Personality Profiles and Meeting of Minds' search of the stack (CR 8.7.5)", () => {
  /** Play Meeting of Minds and choose connection. */
  function played(stack: readonly string[]): GameState {
    let s = deal("meeting-of-minds", ["sure-gamble"], stack);
    s = play(s, "meeting-of-minds-1");
    return answer(s, /connection/i);
  }

  it("when the Runner finds a connection resource, the one other card in the grip is trashed and the card found is not (CR 8.7.5)", () => {
    let s = played(["diesel", "kati-jones", "daily-casts"]);
    s = answer(s, /^Search/);
    s = answer(s, /^Kati Jones$/);
    const end = finish(s);
    expect(heap(end), "the heap").toEqual(["grip-0", "meeting-of-minds-1"]);
    expect(end.runner.hand, "the grip").toEqual(["stack-1"]);
  });

  it("when the Runner chooses to search and the stack holds no connection resource, one card is still trashed from the grip (CR 8.7.3, 8.7.5)", () => {
    let s = played(["diesel", "sure-gamble", "daily-casts"]);
    s = answer(s, /^Search/);
    const end = finish(s);
    expect(heap(end), "the heap").toEqual(["grip-0", "meeting-of-minds-1"]);
    expect(end.runner.hand, "the grip").toEqual([]);
  });

  it("control: when the Runner declines Meeting of Minds' search, nothing is trashed: declining is not a search", () => {
    let s = played(["diesel", "kati-jones", "daily-casts"]);
    s = answer(s, /^Decline/);
    const end = finish(s);
    expect(heap(end), "the heap").toEqual(["meeting-of-minds-1"]);
    expect(end.runner.hand, "the grip").toEqual(["grip-0"]);
  });
});

describe("Personality Profiles and Planned Assault's search of the stack (CR 8.7.5)", () => {
  it("when the Runner finds a run event and plays it, the one other card in the grip is trashed (CR 8.7.5)", () => {
    let s = deal(
      "planned-assault",
      ["sure-gamble"],
      ["diesel", "dirty-laundry", "daily-casts"],
    );
    s = play(s, "planned-assault-1");
    s = answer(s, /^Dirty Laundry$/);
    const end = finish(s);
    expect(end.runner.discardPile, "the heap").toContain("grip-0");
    expect(end.runner.hand, "the grip").toEqual([]);
  });

  it("when the stack holds no run event and the Runner finds nothing, one card is still trashed from the grip (CR 8.7.3, 8.7.5)", () => {
    const s = deal(
      "planned-assault",
      ["sure-gamble"],
      ["diesel", "sure-gamble", "daily-casts"],
    );
    const end = finish(play(s, "planned-assault-1"));
    expect(heap(end), "the heap").toEqual(["grip-0", "planned-assault-1"]);
    expect(end.runner.hand, "the grip").toEqual([]);
  });
});
