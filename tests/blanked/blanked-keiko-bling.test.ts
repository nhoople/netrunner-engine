/**
 * Blanked Keiko, Bling, Wasteland, Mark Yale, Cyberdelia, Keros McIntyre and
 * Rime do nothing (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the card's real trigger with the card as
 * printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: credits, or whether an action is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Runner's first action of their first turn. */
function runnerTurn1(cards: Parameters<typeof newGame>[0]): GameState {
  return endTurn(newGame(cards));
}

/** Click for credits for the rest of the Runner's turn and play to their next one. */
function nextRunnerTurn(s: GameState): GameState {
  return toRunnerAction(endTurn(s));
}

describe("blanked Runner credit and play triggers (CR 9.12.1d)", () => {
  it("Bling: a card hosted on Bling can be played as if from the grip, and not once Bling is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = runnerTurn1({
          grip: ["bling", "inti"],
          stack: ["easy-mark"],
        });
        s = runnerInstall(s, "bling-1");
        // Inti costs 0: installing it without spending credits meets Bling's
        // trigger, which hosts the top card of the stack, Easy Mark.
        s = runnerInstall(s, "inti-1");
        s = act(s, { type: "choose_option", optionId: "host" });
        expect(s.cards["easy-mark-1"]!.hostId).toBe("bling-1");
        return s;
      },
      "bling-1",
      // Easy Mark: "Gain 3[credit]." It costs 0.
      (s) => {
        const result = applyAction(toRunnerAction(s), {
          type: "play_event",
          cardId: "easy-mark-1",
        });
        return result.ok ? result.state : s;
      },
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 3,
    );
    expect(unblanked.after.cards["easy-mark-1"]!.zone).not.toBe(
      "hosted:bling-1",
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(blanked.after.cards["easy-mark-1"]!.zone).toBe("hosted:bling-1");
  });

  it("Keiko: installing a companion gains 1 credit beyond its cost, and nothing once Keiko is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      // Keiko is a companion too: installing it is this turn's first
      // companion install, so Mystic Maemi is installed on the next turn.
      () =>
        nextRunnerTurn(
          runnerInstall(
            runnerTurn1({ grip: ["keiko", "mystic-maemi"] }),
            "keiko-1",
          ),
        ),
      "keiko-1",
      (s) => runnerInstall(s, "mystic-maemi-1"),
    );
    // Mystic Maemi costs 1; Keiko gives 1 back.
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 1,
    );
  });

  it("Wasteland: trashing an installed card with its own [trash] cost gains 1 credit, and nothing once Wasteland is blank (CR 1.14.5a)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = runnerTurn1({ grip: ["wasteland", "sports-hopper"] });
        s = runnerInstall(s, "wasteland-1");
        return runnerInstall(s, "sports-hopper-1");
      },
      "wasteland-1",
      // Sports Hopper: "[trash]: Draw 3 cards."
      (s) =>
        act(s, {
          type: "use_paid_ability",
          cardId: "sports-hopper-1",
          abilityId: s.cards["sports-hopper-1"]!.paidAbilities![0]!.id,
        }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.discardPile).toContain("sports-hopper-1");
    }
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 1,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });

  it("Cyberdelia: fully breaking a piece of ice gains 1 credit, and nothing once Cyberdelia is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall"], grip: ["cyberdelia", "corroder"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "cyberdelia-1");
        s = runnerInstall(s, "corroder-1");
        s = nextRunnerTurn(s);
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      },
      "cyberdelia-1",
      // Corroder breaks Ice Wall's one subroutine for 1 credit.
      (s) =>
        act(s, {
          type: "break_subroutine",
          breakerId: "corroder-1",
          subIndex: 0,
        }),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 1,
    );
  });

  it("Keros McIntyre: derezzing a piece of ice gains 2 credits, and nothing once Keros is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["ice-wall"],
          grip: ["keros-mcintyre", "emergency-shutdown"],
        });
        s = corpInstall(s, "ice-wall-1", { ice: "rd" });
        s = endTurn(s);
        s = runnerInstall(s, "keros-mcintyre-1");
        // The Corp rezzes Ice Wall as the Runner approaches it, and its
        // subroutine ends the run.
        s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
        s = toRunnerAction(s);
        expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
        // A successful run on HQ lets the Runner play Emergency Shutdown.
        s = startRun(s, "hq", "breach", null);
        return toRunnerAction(s);
      },
      "keros-mcintyre-1",
      (s) => {
        s = play(s, "emergency-shutdown-1");
        const target = s.pendingChoice?.options.find((o) =>
          o.id.includes("ice-wall-1"),
        );
        if (target) s = act(s, { type: "choose_option", optionId: target.id });
        expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
        return s;
      },
    );
    // Emergency Shutdown costs 0.
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 2,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});

describe("blanked Corp credit and rez triggers (CR 9.12.1d)", () => {
  it("Mark Yale: spending an agenda counter gains 1 credit, and nothing once Mark Yale is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["mark-yale", "efficiency-committee"] });
        s = corpInstall(s, "mark-yale-1", "new");
        s = rez(s, "mark-yale-1");
        // Scoring Efficiency Committee places 3 agenda counters on it.
        s = installAndScore(s, "efficiency-committee-1");
        // Haas-Bioroid: Precision Design offers a card from Archives on a
        // score; the Corp declines.
        s = act(s, { type: "choose_option", optionId: "decline" });
        // The ability costs a click: on to the Corp's next turn.
        s = toCorpAction(endTurn(s));
        expect(s.cards["efficiency-committee-1"]!.agendaCounters).toBe(3);
        return s;
      },
      "mark-yale-1",
      // Efficiency Committee: "[click], hosted agenda counter: Gain [click][click]."
      (s) =>
        act(s, {
          type: "use_paid_ability",
          cardId: "efficiency-committee-1",
          abilityId: s.cards["efficiency-committee-1"]!.paidAbilities![0]!.id,
        }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["efficiency-committee-1"]!.agendaCounters).toBe(2);
    }
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 1,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  it("Rime: during a run on its server the Corp may rez Rime when it could rez a non-ice card, and not once Rime is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["rime", "ice-wall"] });
        s = corpInstall(s, "rime-1", { ice: "hq" });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        // The Runner approaches Ice Wall, the outermost ice; Rime is not
        // approached.
        return startRun(s, "hq", "approach_ice", 0);
      },
      "rime-1",
      // The Runner passes priority in the approach window; the Corp may act.
      (s) => {
        const result = applyAction(s, { type: "pass_window" });
        if (!result.ok) throw new Error(result.error);
        return result.state;
      },
    );
    const rezzesRime = (s: GameState) =>
      legalActions(s).some(
        (a) => a.type === "rez_ice" && a.cardId === "rime-1",
      );
    expect(unblanked.after.servers.hq.ice[0]).toBe("ice-wall-1");
    expect(rezzesRime(unblanked.after)).toBe(true);
    expect(rezzesRime(blanked.after)).toBe(false);
  });
});
