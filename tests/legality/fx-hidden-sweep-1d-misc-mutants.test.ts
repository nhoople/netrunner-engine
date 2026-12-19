/**
 * FX-hidden-sweep-1d: the move list, the effect validator and the search
 * prompt around the facedown fixes, checked where the slice's own tests
 * left a branch untried.
 *
 * - CR 1.16.1: "If a player cannot pay the full cost of an action or
 *   ability all at once with cards and counters they control, they cannot
 *   use the effect associated with that cost."
 * - CR 1.16.10b: if a player cannot pay all of the costs at once, they pay
 *   none of them and the effect cannot occur.
 * - CR 8.1.4a: a facedown installed Runner card has no characteristics.
 * - CR 8.7.1: a search looks through a zone for a card meeting the
 *   instruction's description.
 * - Populist Rally: "Play only if you have a seedy card installed."
 * - Patchwork: "[interrupt], once per turn → When you would play or install
 *   a card, you may trash 1 card from your grip. If you do, instead play or
 *   install that card paying 2[credit] less."
 * - Dirty Laundry: "Run any server. When that run ends, if it was
 *   successful, gain 5[credit]."
 * - World Tree: "search your stack for 1 card of the same type. Install the
 *   card you found, paying 3[credit] less."
 * - Rosetta 2.0: "[click], remove an installed program from the game: ..."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { evalEffect } from "../../src/effects/eval.js";
import { fx } from "../../src/effects/ir/fx.js";
import { validateEffectTree } from "../../src/effects/ir/validate.js";
import { effectPaysPartOfCost } from "../../src/legality/trial.js";
import type { Effect } from "../../src/effects/ir/effect.js";
import { CR } from "../../src/timing/labels.js";
import {
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../helpers/game.js";

/** The Runner's first action, with `grip` dealt and the rest of the deal. */
function runnerTurn(grip: readonly string[], stack: readonly string[] = []) {
  const s = toRunnerAction(
    endTurn(newGame({ grip: [...grip], stack: [...stack] })),
  );
  s.runner.credits = 20;
  return s;
}

/** The id of the first card of `defId` in the Runner's grip. */
function inGrip(s: GameState, defId: string): string {
  const id = s.runner.hand.find((c) => s.cards[c]?.defId === defId);
  if (!id) throw new Error(`${defId} not in the grip`);
  return id;
}

// ------------------------------------------------------------ Populist Rally

describe("Populist Rally: the move list asks for an installed seedy card (CR 8.1.4a)", () => {
  it("with only Kati Jones (a connection, not seedy) installed faceup, legalActions does not list Populist Rally, and applyAction refuses it", () => {
    let s = runnerTurn(["kati-jones", "populist-rally"]);
    s = toRunnerAction(runnerInstall(s, inGrip(s, "kati-jones")));
    const pr = inGrip(s, "populist-rally");
    expect(
      legalActions(s).some((a) => a.type === "play_event" && a.cardId === pr),
    ).toBe(false);
    expect(applyAction(s, { type: "play_event", cardId: pr }).ok).toBe(false);
  });
});

// -------------------------------------------------- Patchwork + run event

describe("Patchwork with a run event: each server is offered with and without the grip trash (CR 1.16.10)", () => {
  it("with Patchwork installed, legalActions lists Dirty Laundry on HQ paying 2 less by trashing a grip card, and that move is taken", () => {
    let s = runnerTurn(["patchwork", "dirty-laundry", "sure-gamble"]);
    s = toRunnerAction(runnerInstall(s, inGrip(s, "patchwork")));
    const dl = inGrip(s, "dirty-laundry");
    const sg = inGrip(s, "sure-gamble");
    const want: Action = {
      type: "play_event",
      cardId: dl,
      serverId: "hq",
      trashGripForDiscountCardId: sg,
    };
    expect(legalActions(s)).toContainEqual(want);
    const r = applyAction(s, want);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.cards[sg]?.zone).toBe("runner:heap");
    expect(r.state.runner.credits).toBe(s.runner.credits);
  });
});

// ------------------------------------------------------------- Rosetta 2.0

describe("Rosetta 2.0 with no program to remove: the use is refused for its cost (CR 1.16.1)", () => {
  it("applyAction refuses the use, naming the missing program and citing the cost rule", () => {
    let s = runnerTurn(["rosetta-2-0"]);
    const rosetta = inGrip(s, "rosetta-2-0");
    s = toRunnerAction(runnerInstall(s, rosetta));
    const r = applyAction(s, {
      type: "use_paid_ability",
      cardId: rosetta,
      abilityId: "rosetta-2-0-search",
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe("Rosetta 2.0 — no installed program to remove.");
    expect(r.cites?.map((c) => c.number)).toContain(CR.cost.number);
  });
});

// --------------------------------------------------------- search prompt

describe("World Tree's search names what it looks for (CR 8.7.1, 8.1.4a)", () => {
  function prompt(cardType: string | undefined): string | undefined {
    const s = runnerTurn(["world-tree"], ["sure-gamble"]);
    const wt = inGrip(s, "world-tree");
    const r = evalEffect(
      { state: s, sourceId: wt },
      fx.do({
        kind: "search_stack_type_install",
        ...(cardType ? { cardType } : {}),
        discount: 3,
      } as never),
    );
    expect(r.ok).toBe(true);
    return s.pendingChoice?.prompt;
  }

  it("for a trashed faceup hardware, the Runner is asked to search for a hardware", () => {
    expect(prompt("hardware")).toBe(
      "Search your stack for a hardware to install.",
    );
  });

  it("for a trashed facedown card, with no card type, the Runner is asked to search for a card of the same type", () => {
    expect(prompt(undefined)).toBe(
      "Search your stack for a card of the same type to install.",
    );
  });
});

// -------------------------------------------------------- effect validator

describe("The effect validator: World Tree's searched card type is optional (CR 8.1.4a)", () => {
  const search = (extra: Record<string, unknown>) =>
    validateEffectTree({
      op: "do",
      action: { kind: "search_stack_type_install", discount: 3, ...extra },
    });

  it("accepts a search with no card type (a facedown card had none)", () => {
    expect(search({})).toBeNull();
  });

  it("accepts program, hardware and resource", () => {
    for (const cardType of ["program", "hardware", "resource"]) {
      expect(search({ cardType })).toBeNull();
    }
  });

  it("rejects an event, which is never installed, and a card type that is not a string", () => {
    expect(search({ cardType: "event" })).toMatch(/cardType/);
    expect(search({ cardType: 5 })).toMatch(/cardType/);
  });
});

// ----------------------------------------------- cost paid inside the effect

describe("effectPaysPartOfCost: legality tries the use when its effect begins by paying part of the cost (CR 1.16.1)", () => {
  const rosetta: Effect = fx.do({
    kind: "search_rosetta_rfg_program_install_non_virus",
  } as never);
  const gain: Effect = fx.do({ kind: "gain_credits", amount: 1 } as never);

  it("is false for no effect", () => {
    expect(effectPaysPartOfCost(undefined)).toBe(false);
  });

  it("is true for Rosetta 2.0's removal, alone or first in a sequence", () => {
    expect(effectPaysPartOfCost(rosetta)).toBe(true);
    expect(effectPaysPartOfCost({ op: "seq", effects: [rosetta, gain] })).toBe(
      true,
    );
  });

  it("is false for an effect that pays nothing, alone, first in a sequence, or of another shape", () => {
    expect(effectPaysPartOfCost(gain)).toBe(false);
    expect(effectPaysPartOfCost({ op: "seq", effects: [gain, rosetta] })).toBe(
      false,
    );
    expect(
      effectPaysPartOfCost({
        op: "if",
        cond: { kind: "runner_is_tagged" },
        then: rosetta,
      } as never),
    ).toBe(false);
  });
});
