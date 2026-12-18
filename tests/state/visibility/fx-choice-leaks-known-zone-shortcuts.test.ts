/**
 * Four of the six choices FX-choice-leaks opens whenever hidden HQ or the grip holds
 * a card still skip, or show their count, when nothing about that zone is
 * hidden: its size is open information (CR 10.2.3a, 4.3.4) and a card shown
 * to both players is no longer hidden (CR 1.21.3, 10.2.2a), so skipping
 * tells the other seat nothing it does not know.
 *
 * - Subcontract: "Play up to 2 operations from HQ (paying all costs),
 *   resolving them one at a time."
 * - Lakshmi Smartfabrics: "Remove X power counters: Reveal an agenda worth
 *   X points from HQ. The Runner cannot steal or trash any copies of that
 *   agenda for the remainder of this turn."
 * - London Library: "Install a non-virus program from your grip on London
 *   Library, ignoring the install cost."
 * - Freelance Coding Contract: "Trash up to 5 programs from your grip. Gain
 *   2 credits for each program trashed."
 */
import { describe, expect, it } from "vitest";
import { choiceCountHiddenFrom } from "../../../src/state/visibility/seatVisibility.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const OTHER = ["runner", "spectator"] as const;

/** Every card in HQ is shown to both players (CR 1.21.3). */
function showHq(s: GameState): void {
  for (const id of s.corp.hand) s.cards[id]!.revealing = true;
}

function pick(s: GameState, text: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(text));
  if (!option) throw new Error(`no option "${text}"`);
  return act(s, { type: "choose_option", optionId: option.id });
}

describe("Subcontract with nothing in HQ hidden from the Runner (CR 10.2.2a, 10.2.3a)", () => {
  function build(hq: string[]): GameState {
    const s = newGame({ hq: ["subcontract"] });
    const ids = hq.map(
      (defId, i) => putCard(s, defId, "corp:hq", { id: `hq-${i + 1}` }).id,
    );
    setZone(s, "corp:hq", ["subcontract-1", ...ids]);
    s.runner.tags = 1;
    return s;
  }

  it("with HQ empty once Subcontract is played, no choice opens", () => {
    const s = play(build([]), "subcontract-1");
    expect(s.pendingChoice?.sourceId).not.toBe("subcontract-1");
  });

  it("with only a revealed PAD Campaign in HQ, no choice opens", () => {
    const s = build(["pad-campaign"]);
    showHq(s);
    const after = play(s, "subcontract-1");
    expect(after.pendingChoice?.sourceId).not.toBe("subcontract-1");
  });

  it("with a revealed Hedge Fund in HQ, the choice opens and its count is not hidden", () => {
    const s = build(["hedge-fund"]);
    showHq(s);
    const after = play(s, "subcontract-1");
    expect(after.pendingChoice?.sourceId).toBe("subcontract-1");
    for (const viewer of OTHER) {
      expect(choiceCountHiddenFrom(after, viewer), viewer).toBe(false);
    }
  });

  it("after playing a revealed Hedge Fund, a revealed PAD Campaign left in HQ asks for no second play", () => {
    const s = build(["hedge-fund", "pad-campaign"]);
    showHq(s);
    const after = pick(play(s, "subcontract-1"), "Hedge Fund");
    expect(after.pendingChoice?.sourceId).not.toBe("subcontract-1");
  });

  it("after playing Hedge Fund, a hidden PAD Campaign left in HQ asks again with the count hidden", () => {
    const after = pick(
      play(build(["hedge-fund", "pad-campaign"]), "subcontract-1"),
      "Hedge Fund",
    );
    expect(after.pendingChoice?.sourceId).toBe("subcontract-1");
    for (const viewer of OTHER) {
      expect(choiceCountHiddenFrom(after, viewer), viewer).toBe(true);
    }
  });
});

describe("Lakshmi Smartfabrics with every card in HQ shown (CR 10.2.2a, 1.21.3)", () => {
  it("the choice's count is not hidden", () => {
    let s = newGame({ hq: ["lakshmi-smartfabrics"] });
    putCard(s, "hostile-takeover", "corp:hq", { id: "hq-1" });
    setZone(s, "corp:hq", ["lakshmi-smartfabrics-1", "hq-1"]);
    s = rez(
      corpInstall(s, "lakshmi-smartfabrics-1", "new"),
      "lakshmi-smartfabrics-1",
    );
    showHq(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "lakshmi-smartfabrics-1",
      abilityId: "lakshmi-reveal",
    });
    expect(s.pendingChoice?.chooser).toBe("corp");
    for (const viewer of OTHER) {
      expect(choiceCountHiddenFrom(s, viewer), viewer).toBe(false);
    }
  });
});

describe("London Library and Freelance Coding Contract with the grip empty or no picks left (CR 10.2.3a)", () => {
  it("London Library with the grip empty opens no choice and installs nothing", () => {
    let s = newGame({ grip: ["london-library"] });
    setZone(s, "runner:grip", ["london-library-1"]);
    s = toRunnerAction(runnerInstall(endTurn(s), "london-library-1"));
    expect(s.runner.hand).toEqual([]);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "london-library-1",
      abilityId: "london-library-host",
    });
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["london-library-1"]!.hostedCardIds ?? []).toEqual([]);
  });

  it("Freelance Coding Contract with the grip otherwise empty opens no choice", () => {
    let s = newGame({ grip: ["freelance-coding-contract"] });
    setZone(s, "runner:grip", ["freelance-coding-contract-1"]);
    s = play(endTurn(s), "freelance-coding-contract-1");
    expect(s.pendingChoice).toBeFalsy();
  });

  it("Freelance Coding Contract stops after the fifth program though a sixth is in the grip, gaining 10 credits", () => {
    let s = newGame({ grip: ["freelance-coding-contract"] });
    const ids = Array.from(
      { length: 6 },
      (_, i) =>
        putCard(s, "corroder", "runner:grip", { id: `grip-${i + 1}` }).id,
    );
    setZone(s, "runner:grip", ["freelance-coding-contract-1", ...ids]);
    s = play(endTurn(s), "freelance-coding-contract-1");
    const credits = s.runner.credits;
    for (let i = 0; i < 5; i++) s = pick(s, "Corroder");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.credits).toBe(credits + 10);
    expect(s.runner.hand).toHaveLength(1);
  });
});
