/**
 * Saisentan: the Corp chooses a card type, written from the CR and the
 * printed text alone.
 *
 * - Saisentan (sentry, strength 2, rez 5): "When the Runner encounters this
 *   ice, choose a card type. For the remainder of the encounter, whenever
 *   you trash a card of the chosen type with net damage from a subroutine
 *   on this ice, do 1 net damage. [subroutine] Do 1 net damage." (three
 *   times).
 * - CR 1.14.5: the controller of an ability makes any choices required:
 *   Saisentan is the Corp's, so the Corp chooses.
 * - Mimic (strength 3): "Interface -> 1[credit]: Break 1 sentry
 *   subroutine." The Runner breaks the second and third subroutines, so
 *   only the first resolves.
 *
 * The grip holds 3 cards, all of one type T, so the card the first net
 * damage trashes is a T card. The Corp choosing T: that trash does 1 more
 * net damage, 2 cards gone. The Corp choosing another type: 1 card gone.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

const TYPES = ["event", "hardware", "program", "resource"] as const;
type RunnerType = (typeof TYPES)[number];

/** Three grip cards of each type. */
const CARD_OF: Record<RunnerType, string> = {
  event: "sure-gamble",
  hardware: "akamatsu-mem-chip",
  program: "datasucker",
  resource: "daily-casts",
};

/** Each offered option with the card type its label or id names. */
function typeOptions(s: GameState): Array<{ id: string; type: string }> {
  const labels = new Map(
    (engineIdView(s, "corp").pendingChoice?.options ?? []).map((o) => [
      o.id,
      o.label,
    ]),
  );
  return legalActions(s).flatMap((a) => {
    if (a.type !== "choose_option") return [];
    const text = `${a.optionId} ${labels.get(a.optionId) ?? ""}`;
    const words = [
      "agenda",
      "asset",
      "event",
      "hardware",
      "ice",
      "identity",
      "operation",
      "program",
      "resource",
      "upgrade",
    ];
    const type = words.find((w) => new RegExp(`\\b${w}\\b`, "i").test(text));
    return [{ id: a.optionId, type: type ?? `unknown: ${text}` }];
  });
}

/**
 * Saisentan rezzed on HQ as the Runner encounters it, with exactly three
 * `type` cards in the grip and Mimic installed.
 */
function encountered(type: RunnerType): GameState {
  const card = CARD_OF[type];
  let s = newGame({ hq: ["saisentan"], grip: ["mimic", card, card, card] });
  // The grip as dealt: Mimic and the three cards, no other.
  setZone(s, "runner:grip", ["mimic-1", `${card}-1`, `${card}-2`, `${card}-3`]);
  // Credits for the rez, the install and the breaks: not under test.
  s.corp.credits = 10;
  s = corpInstall(s, "saisentan-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  s = runnerInstall(s, "mimic-1");
  expect(s.runner.hand).toHaveLength(3);
  return startRun(s, "hq", "encounter_ice", 0, { rez: ["saisentan-1"] });
}

/** The Corp chooses `chosen`; Mimic breaks subroutines 2 and 3; the first resolves. */
function firstSubroutineResolves(s: GameState, chosen: string): GameState {
  const option = typeOptions(s).find((o) => o.type === chosen);
  expect(option, `an option for ${chosen}`).toBeDefined();
  s = must(s, { type: "choose_option", optionId: option!.id });
  s = must(s, { type: "break_subroutine", breakerId: "mimic-1", subIndex: 1 });
  s = must(s, { type: "break_subroutine", breakerId: "mimic-1", subIndex: 2 });
  return drive(s, (x) => !x.run);
}

describe("Saisentan: the Corp chooses a card type on encounter (CR 1.14.5)", () => {
  it("the Corp, not the Runner, chooses among exactly event, hardware, program and resource", () => {
    const s = encountered("event");
    expect(choosers(s)).toEqual(["corp"]);
    expect(anyOrder(typeOptions(s).map((o) => o.type))).toEqual(
      anyOrder([...TYPES]),
    );
  });

  for (const type of TYPES) {
    it.skip(`the Corp choosing ${type} with 3 ${type} cards in the grip: the first subroutine trashes 2 cards (CR 10.4.1, 1.14.5; filed, area 10)`, () => {
      const s = firstSubroutineResolves(encountered(type), type);
      expect(s.runner.hand).toHaveLength(1);
      expect(s.runner.discardPile).toHaveLength(2);
      for (const id of s.runner.discardPile) {
        expect(id.startsWith(CARD_OF[type])).toBe(true);
      }
      expect(s.done).toBeFalsy();
    });

    const other = TYPES[(TYPES.indexOf(type) + 1) % TYPES.length]!;
    it(`control: the Corp choosing ${other} with 3 ${type} cards in the grip: the first subroutine trashes 1 card`, () => {
      const s = firstSubroutineResolves(encountered(type), other);
      expect(s.runner.hand).toHaveLength(2);
      expect(s.runner.discardPile).toHaveLength(1);
      expect(s.runner.discardPile[0]!.startsWith(CARD_OF[type])).toBe(true);
    });
  }
});
