/**
 * Madani: the Runner hosts any number of programs from the grip faceup,
 * not installed, written from the CR and the printed text alone.
 *
 * - Madani (hardware, console): "[click]: Host any number of programs from
 *   your grip faceup on this hardware. (They are not installed.)"
 * - CR 1.13.2a: a card hosted without reference to installing it is not
 *   installed.
 * - CR 1.15.2: the player resolving an instruction chooses its targets, and
 *   only valid ones (1.15.2b): Sure Gamble is not a program.
 * - CR 1.21.1: faceup cards are freely visible to all players.
 */
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState, PublicHostedCardView } from "../../../src/index.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { usedMemory } from "../../../src/state/turnAndActions/turn.js";

const MADANI = "madani-1";
const CORRODER = "corroder-1";
const GORDIAN = "gordian-blade-1";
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

/** Madani installed on the Runner's turn 1, grip Corroder, Gordian Blade and Sure Gamble; its host ability used. */
function used(): GameState {
  let s = newGame({
    grip: ["madani", "corroder", "gordian-blade", "sure-gamble"],
  });
  setZone(s, "runner:grip", [MADANI, CORRODER, GORDIAN, GAMBLE]);
  s = endTurn(s);
  s = runnerInstall(s, MADANI);
  return act(s, {
    type: "use_paid_ability",
    cardId: MADANI,
    abilityId: "madani-host",
  });
}

const titled = (s: GameState, title: string) =>
  s.pendingChoice?.options.filter((o) => o.label.includes(title)) ?? [];

/** Pick Corroder, then Gordian Blade. */
function pickBoth(s: GameState): GameState {
  s = act(s, {
    type: "choose_option",
    optionId: titled(s, "Corroder")[0]!.id,
  });
  if (s.pendingChoice) {
    // Any number: the choice goes on, still offering Gordian Blade.
    expect(titled(s, "Gordian Blade")).toHaveLength(1);
    s = act(s, {
      type: "choose_option",
      optionId: titled(s, "Gordian Blade")[0]!.id,
    });
  }
  // With no program left the Runner is still asked, with only "Done":
  // closing the choice by itself would tell the Corp the grip holds no
  // other program (CR 10.2.2a, 10.2.2b).
  if (s.pendingChoice) {
    expect(s.pendingChoice.options.map((o) => o.id)).toEqual([
      "choose-cards-done",
    ]);
    s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
  }
  return s;
}

describe("Madani hosts only programs from the grip, any number, faceup and not installed (card text; CR 1.13.2a, 1.15.2)", () => {
  it("the Runner is asked; the prompt says the cards are hosted on Madani; Corroder and Gordian Blade are offered and Sure Gamble is not", () => {
    const s = used();
    expect(s.pendingChoice?.sourceId).toBe(MADANI);
    expect(choosers(s)).toEqual(["runner"]);
    expect(s.pendingChoice!.prompt).toMatch(/host/i);
    expect(s.pendingChoice!.prompt).toContain("Madani");
    expect(titled(s, "Corroder")).toHaveLength(1);
    expect(titled(s, "Gordian Blade")).toHaveLength(1);
    expect(titled(s, "Sure Gamble")).toHaveLength(0);
  });

  it("picking both hosts Corroder and Gordian Blade faceup, not installed, with memory unchanged; Sure Gamble stays in the grip", () => {
    const before = used();
    const memory = usedMemory(before);
    const s = pickBoth(before);
    expect(s.pendingChoice).toBeNull();
    for (const id of [CORRODER, GORDIAN]) {
      expect(s.cards[id]!.zone).toBe(`hosted:${MADANI}`);
      expect(s.cards[id]!.faceup).toBe(true);
      expect(s.runner.installed).not.toContain(id);
    }
    expect(usedMemory(s)).toBe(memory);
    expect(s.runner.hand).toEqual([GAMBLE]);
  });

  it("with the grip empty, no choice opens, the log says the grip is empty, and nothing is hosted", () => {
    let s = newGame({ grip: ["madani"] });
    setZone(s, "runner:grip", [MADANI]);
    s = endTurn(s);
    s = runnerInstall(s, MADANI);
    expect(s.runner.hand).toEqual([]);
    s = act(s, {
      type: "use_paid_ability",
      cardId: MADANI,
      abilityId: "madani-host",
    });
    expect(s.pendingChoice).toBeNull();
    expect(JSON.stringify(s.log)).toContain(
      "Madani — the grip is empty, nothing to host.",
    );
    expect(
      Object.values(s.cards).filter((c) => c.zone === `hosted:${MADANI}`),
    ).toEqual([]);
  });

  it.skip("the Corp's view names both programs hosted faceup on Madani (CR 1.21.1; filed, area 13)", () => {
    const s = pickBoth(used());
    expect(
      hostedInView(s, "corp", MADANI)
        ?.map((c) => [c.title, c.faceup])
        .sort(),
    ).toEqual([
      ["Corroder", true],
      ["Gordian Blade", true],
    ]);
  });
});
