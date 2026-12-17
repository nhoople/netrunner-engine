/**
 * Personal Workshop: the Runner must host a program or piece of hardware
 * from the grip with power counters equal to its install cost, written
 * from the CR and the printed text alone.
 *
 * - Personal Workshop (resource): "[click]: Host a program or piece of
 *   hardware from your grip on Personal Workshop and place power counters
 *   on it equal to its install cost."
 * - Corroder: install 2. Akamatsu Mem Chip: install 1. Sure Gamble: event.
 * - CR 1.2.4: as much of an instruction as possible is carried out.
 * - CR 1.15.2b: only a valid target can be chosen.
 * - CR 10.2.2a, 10.2.3a: the grip's cards are hidden from the Corp; only
 *   its size is open.
 */
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

const WORKSHOP = "personal-workshop-1";
const CORRODER = "corroder-1";
const CHIP = "akamatsu-mem-chip-1";
const GAMBLE = "sure-gamble-1";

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

/** Personal Workshop installed on the Runner's turn 1, with `grip` left in the grip. */
function installed(grip: string[]): GameState {
  let s = newGame({ grip: ["personal-workshop", ...grip] });
  setZone(s, "runner:grip", [WORKSHOP, ...grip.map((d) => `${d}-1`)]);
  s = endTurn(s);
  return runnerInstall(s, WORKSHOP);
}

const useWorkshop = (s: GameState) =>
  act(s, {
    type: "use_paid_ability",
    cardId: WORKSHOP,
    abilityId: "personal-workshop-host",
  });

const optionFor = (s: GameState, title: string) =>
  s.pendingChoice?.options.find((o) => o.label.includes(title));

const hostedIds = (s: GameState) =>
  Object.values(s.cards)
    .filter((c) => c.zone === `hosted:${WORKSHOP}`)
    .map((c) => c.id)
    .sort();

const FULL = ["corroder", "akamatsu-mem-chip", "sure-gamble"];

describe("Personal Workshop must host a program or hardware from the grip (card text; CR 1.2.4, 1.15.2b, 10.2.2a)", () => {
  it("the Runner is asked, with one option for Corroder and one for Akamatsu Mem Chip, and nothing else", () => {
    const s = useWorkshop(installed(FULL));
    expect(s.pendingChoice?.sourceId).toBe(WORKSHOP);
    expect(choosers(s)).toEqual(["runner"]);
    const options = s.pendingChoice!.options;
    expect(options).toHaveLength(2);
    expect(options.filter((o) => o.label.includes("Corroder"))).toHaveLength(1);
    expect(
      options.filter((o) => o.label.includes("Akamatsu Mem Chip")),
    ).toHaveLength(1);
  });

  it("the Corp's view names neither card, and looks the same as when the grip holds only Sure Gamble (CR 10.2.2a)", () => {
    const full = useWorkshop(installed(FULL));
    const corpView = engineIdView(full, "corp").pendingChoice;
    const text = JSON.stringify(corpView);
    for (const hidden of ["Corroder", "Akamatsu", CORRODER, CHIP]) {
      expect(text).not.toContain(hidden);
    }
    const eventOnly = useWorkshop(installed(["sure-gamble"]));
    expect(engineIdView(eventOnly, "corp").pendingChoice?.options).toEqual(
      corpView?.options,
    );
  });

  it("Akamatsu Mem Chip is hosted with 1 power counter, then Corroder with 2: each its install cost", () => {
    let s = useWorkshop(installed(FULL));
    s = act(s, {
      type: "choose_option",
      optionId: optionFor(s, "Akamatsu Mem Chip")!.id,
    });
    expect(s.cards[CHIP]!.zone).toBe(`hosted:${WORKSHOP}`);
    expect(s.cards[CHIP]!.powerCounters).toBe(1);
    expect(s.runner.installed).not.toContain(CHIP);

    s = useWorkshop(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionFor(s, "Corroder")!.id,
    });
    expect(s.cards[CORRODER]!.zone).toBe(`hosted:${WORKSHOP}`);
    expect(s.cards[CORRODER]!.powerCounters).toBe(2);
    expect(s.cards[CHIP]!.powerCounters).toBe(1);
    expect(s.runner.installed).not.toContain(CORRODER);
    expect(hostedIds(s)).toEqual([CHIP, CORRODER].sort());
    expect(s.runner.hand).toEqual([GAMBLE]);
  });

  it("with only Sure Gamble in the grip, the Runner is still asked, with one option saying no card can be hosted; choosing it changes nothing", () => {
    let s = useWorkshop(installed(["sure-gamble"]));
    expect(choosers(s)).toEqual(["runner"]);
    const options = s.pendingChoice!.options;
    expect(options).toHaveLength(1);
    expect(options[0]!.label).not.toContain("Sure Gamble");
    expect(options[0]!.label).toMatch(/no card/i);
    const clicks = s.runner.clicks;
    s = act(s, { type: "choose_option", optionId: options[0]!.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual([GAMBLE]);
    expect(hostedIds(s)).toEqual([]);
    expect(s.runner.clicks).toBe(clicks);
  });

  it("with an empty grip, using Personal Workshop opens no choice", () => {
    const before = installed([]);
    expect(before.runner.hand).toEqual([]);
    const s = useWorkshop(before);
    expect(s.pendingChoice).toBeNull();
    expect(hostedIds(s)).toEqual([]);
  });
});
