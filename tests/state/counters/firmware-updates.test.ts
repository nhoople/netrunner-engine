/**
 * Firmware Updates: the hosted agenda counters and the advancement they
 * place on ice.
 *
 * Firmware Updates: "When you score this agenda, place 3 agenda counters on
 * it. Once per turn -> Hosted agenda counter: Place 1 advancement counter on
 * an installed piece of ice you can advance."
 *
 * CR 9.3.7c: a conditional ability resolves when its condition is met (here,
 * the score). CR 9.3.7b: a paid ability is used by paying its cost (here,
 * removing a hosted agenda counter), and "once per turn" limits its uses.
 * CR 1.18.3: an agenda can always be advanced; a card other than an agenda
 * can be advanced only when it says so (Ice Wall: "You can advance this
 * ice"; Enigma does not). CR 10.2.2a: facedown cards in play are hidden
 * information, and CR 10.2.2b: a player cannot learn it without a game
 * effect, rule or the other player telling them.
 *
 * Whether an installed facedown piece of ice can be advanced follows what
 * it is, so while the Corp chooses which ice takes the counter, the Runner
 * and a spectator see the same game whether none, one or two of the
 * facedown ice qualify (CR 10.2.2a, 10.2.2b, 1.18.3). Counters on a card are
 * open information once placed (CR 4.6.3, 10.2.3a), so the comparison stops
 * where the Corp answers.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts): the ice are
 * installed protecting HQ on the Corp's first turn, and Firmware Updates is
 * installed, advanced and scored over the Corp's first two turns. The games
 * of a comparison differ only in the definitions of the ice, which keep
 * their ids (`ice-a`, `ice-b`).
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
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectSameViews, step } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const FWU = "firmware-updates-1";
/** Ice Wall ("You can advance this ice") and Enigma (it does not say so). */
const ADVANCEABLE = "ice-wall";
const PLAIN = "enigma";

/**
 * The Corp's first action: the ice named by definition id installed
 * protecting HQ as `ice-a`, `ice-b`; then Firmware Updates installed,
 * advanced to 3 and scored. Returns the state after the score.
 */
function scored(ice: readonly string[]): GameState {
  let s = newGame({ hq: ["firmware-updates"] });
  ice.forEach((def, i) => {
    const id = `ice-${"ab"[i]}`;
    putCard(s, def, "corp:hq", { id });
    s = corpInstall(s, id, { ice: "hq" });
  });
  s = installAndScore(s, FWU);
  // The default test identity may offer to add a card from Archives to HQ
  // when an agenda is scored; the Corp declines.
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  return s;
}

const useAbility = (s: GameState): Action | undefined =>
  legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === FWU,
  );

/** Firmware Updates' ability used: the Corp's choice of ice is open. */
function used(ice: readonly string[]): GameState {
  const s = scored(ice);
  const action = useAbility(s);
  if (!action) throw new Error("setup: the ability is not offered");
  return step(s, action);
}

const advancements = (s: GameState, id: string) =>
  s.cards[id]?.advancementCounters ?? 0;

describe("Firmware Updates: the agenda counters (CR 9.3.7b, 9.3.7c)", () => {
  it("scoring places 3 agenda counters on it", () => {
    const s = scored([ADVANCEABLE]);
    expect(s.cards[FWU]?.zone).toBe("corp:score");
    expect(s.cards[FWU]?.agendaCounters).toBe(3);
  });

  it("using the ability removes a hosted agenda counter and places 1 advancement counter on the chosen ice", () => {
    let s = used([ADVANCEABLE, PLAIN]);
    expect(s.cards[FWU]?.agendaCounters, "the cost is paid").toBe(2);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("fw:ice-a");
    s = act(s, { type: "choose_option", optionId: "fw:ice-a" });
    expect(advancements(s, "ice-a")).toBe(1);
    expect(advancements(s, "ice-b")).toBe(0);
    expect(s.pendingChoice).toBeFalsy();
  });

  it("offers the Corp only the ice it can advance (CR 1.18.3)", () => {
    // The Corp sees its own facedown ice, so its options list exactly the
    // ice that can be advanced.
    const s = used([ADVANCEABLE, PLAIN]);
    const corpOptions = engineIdView(s, "corp").pendingChoice?.options ?? [];
    expect(corpOptions.map((o) => o.id)).toEqual(["fw:ice-a"]);
    const two = used([ADVANCEABLE, ADVANCEABLE]);
    expect(
      (engineIdView(two, "corp").pendingChoice?.options ?? []).map((o) => o.id),
    ).toEqual(["fw:ice-b", "fw:ice-a"]);
  });

  it("with no ice installed, the ability opens no choice and places nothing (CR 1.2.4)", () => {
    const s = used([]);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards[FWU]?.agendaCounters, "the cost is still paid").toBe(2);
  });

  it("is once per turn: it is not offered or allowed again in the same turn, and is offered after the next action of the next turn (CR 9.3.7b)", () => {
    let s = used([ADVANCEABLE]);
    s = act(s, { type: "choose_option", optionId: "fw:ice-a" });
    expect(useAbility(s), "a second use in the same window").toBeUndefined();
    // A later paid ability window of the same turn, after another action.
    s = act(s, { type: "basic_gain_credit" });
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(useAbility(s), "a second use later in the turn").toBeUndefined();
    const second = applyAction(s, {
      type: "use_paid_ability",
      cardId: FWU,
      abilityId: "firmware-advance",
    });
    expect(second.ok, "a second use is refused").toBe(false);
    expect(advancements(s, "ice-a")).toBe(1);
    expect(s.cards[FWU]?.agendaCounters).toBe(2);

    // The Corp's next turn: after its first action the ability is offered again.
    s = toCorpAction(endTurn(s));
    s = act(s, { type: "basic_gain_credit" });
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(useAbility(s), "the next turn").toBeDefined();
  });
});

describe("Firmware Updates: the Runner and a spectator see the same game while the Corp picks the ice (CR 10.2.2a, 10.2.2b, 1.18.3)", () => {
  it("the scoring is seen the same whether the facedown ice can be advanced or not", () => {
    expectSameViews(scored([ADVANCEABLE]), scored([PLAIN]));
  });

  it("with one facedown ice, the pick is the same whether it can be advanced or not", () => {
    const yes = used([ADVANCEABLE]);
    const no = used([PLAIN]);
    expect(yes.pendingChoice?.chooser).toBe("corp");
    expect(no.pendingChoice?.chooser).toBe("corp");
    expectSameViews(yes, no);
  });

  it("with two facedown ice, the pick is the same whether two, one or none can be advanced", () => {
    const two = used([ADVANCEABLE, ADVANCEABLE]);
    const one = used([ADVANCEABLE, PLAIN]);
    const none = used([PLAIN, PLAIN]);
    expectSameViews(two, one, { label: "two against one" });
    expectSameViews(two, none, { label: "two against none" });
  });

  it("the Runner sees that a choice is open, and that the Corp makes it", () => {
    const runner = engineIdView(used([PLAIN, PLAIN]), "runner");
    expect(runner.pendingChoice?.chooser).toBe("corp");
  });

  it("control: the Corp, who sees its ice, is offered exactly the ice it can advance", () => {
    const corpIds = (ice: readonly string[]) =>
      (engineIdView(used(ice), "corp").pendingChoice?.options ?? []).map(
        (o) => o.id,
      );
    expect(corpIds([ADVANCEABLE, ADVANCEABLE])).toHaveLength(2);
    expect(corpIds([ADVANCEABLE, PLAIN])).toHaveLength(1);
    expect(corpIds([PLAIN, PLAIN])).toEqual(["adv-none"]);
  });
});
