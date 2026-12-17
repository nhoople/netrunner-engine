/**
 * Paule's Café: the Runner hosts a program or piece of hardware from the
 * grip faceup, written from the CR and the printed text alone.
 *
 * - Paule's Café (resource): "[click]: Host 1 program or piece of hardware
 *   from your grip faceup on this resource."
 * - CR 1.13.2a: a card hosted without reference to installing it is not
 *   installed.
 * - CR 1.15.2b: only a target valid for the instruction can be chosen, so
 *   an event in the grip cannot be picked.
 * - CR 1.21.1: faceup cards are freely visible to all players.
 * - CR 10.2.2a, 10.2.2b: the grip is hidden from the Corp, who may not
 *   learn it from the choice.
 */
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState, PublicHostedCardView } from "../../../src/index.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  memoryLimit,
  usedMemory,
} from "../../../src/state/turnAndActions/turn.js";

const CAFE = "paules-cafe-1";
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

/** The `hostedCards` of the row whose id is `hostId` in a seat's view, or undefined. */
function hostedInView(
  s: GameState,
  viewer: "corp" | "runner",
  hostId: string,
): PublicHostedCardView[] | undefined {
  let found: PublicHostedCardView[] | undefined;
  const walk = (x: unknown): void => {
    if (found || x === null || typeof x !== "object") return;
    const row = x as { id?: unknown; hostedCards?: unknown };
    if (row.id === hostId && Array.isArray(row.hostedCards)) {
      found = row.hostedCards as PublicHostedCardView[];
      return;
    }
    for (const v of Object.values(x)) walk(v);
  };
  walk(engineIdView(s, viewer));
  return found;
}

/** Paule's Café installed on the Runner's turn 1, with `grip` left in the grip. */
function installed(grip: string[]): GameState {
  let s = newGame({ grip: ["paules-cafe", ...grip] });
  setZone(s, "runner:grip", [CAFE, ...grip.map((d) => `${d}-1`)]);
  s = endTurn(s);
  return runnerInstall(s, CAFE);
}

const useCafe = (s: GameState) =>
  act(s, {
    type: "use_paid_ability",
    cardId: CAFE,
    abilityId: "paules-cafe-host",
  });

const optionFor = (s: GameState, title: string) =>
  s.pendingChoice?.options.find((o) => o.label.includes(title));

/** The option that names no grip card. */
const otherOption = (s: GameState) =>
  s.pendingChoice?.options.find(
    (o) =>
      !["Corroder", "Akamatsu Mem Chip", "Sure Gamble"].some((t) =>
        o.label.includes(t),
      ),
  );

const FULL = ["corroder", "akamatsu-mem-chip", "sure-gamble"];

describe("Paule's Café hosts a program or hardware from the grip faceup (card text; CR 1.13.2a, 1.15.2b, 10.2.2a)", () => {
  it("the Runner is asked; Corroder and Akamatsu Mem Chip are offered by name, and Sure Gamble is not", () => {
    const s = useCafe(installed(FULL));
    expect(s.pendingChoice?.sourceId).toBe(CAFE);
    expect(choosers(s)).toEqual(["runner"]);
    expect(optionFor(s, "Corroder")?.label).toMatch(/faceup/i);
    expect(optionFor(s, "Akamatsu Mem Chip")?.label).toMatch(/faceup/i);
    expect(optionFor(s, "Sure Gamble")).toBeUndefined();
  });

  it("the Corp's view names neither card, and looks the same as when the grip holds no program or hardware (CR 10.2.2a, 10.2.2b)", () => {
    const full = useCafe(installed(FULL));
    const corpView = engineIdView(full, "corp").pendingChoice;
    const text = JSON.stringify(corpView);
    for (const hidden of ["Corroder", "Akamatsu", CORRODER, CHIP]) {
      expect(text).not.toContain(hidden);
    }
    const eventOnly = useCafe(installed(["sure-gamble"]));
    expect(eventOnly.pendingChoice).not.toBeNull();
    expect(engineIdView(eventOnly, "corp").pendingChoice?.options).toEqual(
      corpView?.options,
    );
  });

  it("Corroder, then Akamatsu Mem Chip, is hosted faceup and not installed; memory is unchanged; the third click hosts nothing and Sure Gamble stays in the grip", () => {
    let s = installed(FULL);
    const used = usedMemory(s);
    const limit = memoryLimit(s);
    const clicks = s.runner.clicks;

    s = useCafe(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionFor(s, "Corroder")!.id,
    });
    expect(s.cards[CORRODER]!.zone).toBe(`hosted:${CAFE}`);
    expect(s.cards[CORRODER]!.faceup).toBe(true);
    expect(s.runner.installed).not.toContain(CORRODER);
    expect(usedMemory(s)).toBe(used);

    s = useCafe(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionFor(s, "Akamatsu Mem Chip")!.id,
    });
    expect(s.cards[CHIP]!.zone).toBe(`hosted:${CAFE}`);
    expect(s.cards[CHIP]!.faceup).toBe(true);
    expect(s.runner.installed).not.toContain(CHIP);
    // Akamatsu Mem Chip's +1[mu] applies only while it is installed.
    expect(memoryLimit(s)).toBe(limit);
    expect(usedMemory(s)).toBe(used);

    s = useCafe(s);
    expect(optionFor(s, "Sure Gamble")).toBeUndefined();
    s = act(s, { type: "choose_option", optionId: otherOption(s)!.id });
    expect(s.runner.hand).toEqual([GAMBLE]);
    expect(s.cards[GAMBLE]!.zone).toBe("runner:grip");
    expect(
      Object.values(s.cards)
        .filter((c) => c.zone === `hosted:${CAFE}`)
        .map((c) => c.id)
        .sort(),
    ).toEqual([CHIP, CORRODER].sort());
    expect(s.runner.clicks).toBe(clicks - 3);
  });

  it.skip("the Corp's view names Corroder hosted faceup on Paule's Café (CR 1.21.1; filed, area 13)", () => {
    let s = useCafe(installed(FULL));
    s = act(s, {
      type: "choose_option",
      optionId: optionFor(s, "Corroder")!.id,
    });
    expect(
      hostedInView(s, "corp", CAFE)?.map((c) => [c.title, c.faceup]),
    ).toEqual([["Corroder", true]]);
  });

  it("control: with an empty grip, using Paule's Café spends the click and opens no choice (CR 1.2.4)", () => {
    const before = installed([]);
    expect(before.runner.hand).toEqual([]);
    const s = useCafe(before);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(before.runner.clicks - 1);
    expect(
      Object.values(s.cards).some((c) => c.zone === `hosted:${CAFE}`),
    ).toBe(false);
  });
});
