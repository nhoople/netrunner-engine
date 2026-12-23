/**
 * Blanked Clot, Interdiction, Hernando Cortez, Watchdog, Hijacked Router,
 * Turtlebacks, Heliamphora and Neutralize All Threats do nothing
 * (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the card's real trigger with the card as
 * printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: credits, cards and zones, or whether an action is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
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

/** Take `action` if it is legal now; otherwise leave the state as it is. */
function tryAction(
  s: GameState,
  action: Parameters<typeof applyAction>[1],
): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

describe("blanked Runner locks (CR 9.12.1d)", () => {
  it("Clot: the Corp cannot score an agenda the turn they installed it, and can once Clot is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["hostile-takeover"], grip: ["clot"] });
        s = endTurn(s);
        s = runnerInstall(s, "clot-1");
        s = toCorpAction(endTurn(s));
        // Hostile Takeover needs 2 advancement counters: install and
        // advance it twice in the same turn.
        s = corpInstall(s, "hostile-takeover-1", "new");
        s = advance(s, "hostile-takeover-1");
        return advance(s, "hostile-takeover-1");
      },
      "clot-1",
      (s) =>
        tryAction(s, { type: "score_agenda", cardId: "hostile-takeover-1" }),
    );
    expect(unblanked.after.corp.scoreArea).not.toContain("hostile-takeover-1");
    expect(blanked.after.corp.scoreArea).toContain("hostile-takeover-1");
  });

  it("Interdiction: the Corp cannot rez a non-ice card during the Runner's turn, and can once Interdiction is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["pad-campaign"], grip: ["interdiction"] });
        s = corpInstall(s, "pad-campaign-1", "new");
        s = endTurn(s);
        // Interdiction is a current: it stays in the Runner's play area.
        return play(s, "interdiction-1");
      },
      "interdiction-1",
      // The Runner passes priority after their action; the Corp may act.
      (s) => {
        const result = applyAction(s, { type: "pass_window" });
        if (!result.ok) throw new Error(result.error);
        return result.state;
      },
    );
    const rezzesPad = (s: GameState) =>
      legalActions(s).some(
        (a) => a.type === "rez_asset" && a.cardId === "pad-campaign-1",
      );
    expect(unblanked.after.runner.playArea).toContain("interdiction-1");
    expect(rezzesPad(unblanked.after)).toBe(false);
    expect(rezzesPad(blanked.after)).toBe(true);
  });

  it("Hernando Cortez: while the Corp has 10 or more credits, rezzing ice costs 1 more credit per subroutine, and nothing more once Hernando is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall"], grip: ["hernando-cortez"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "hernando-cortez-1");
        // The Corp's credits are set: how it reached 10 is not under test.
        s.corp.credits = 12;
        return s;
      },
      "hernando-cortez-1",
      (s) => startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["ice-wall-1"]!.rezzed).toBe(true);
    }
    // Ice Wall: rez cost 1, one subroutine.
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits - 2,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits - 1);
  });

  it("Hijacked Router: the Corp loses 1 credit whenever it creates a server, and nothing once the Router is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["pad-campaign"], grip: ["hijacked-router"] });
        s = endTurn(s);
        s = runnerInstall(s, "hijacked-router-1");
        return toCorpAction(endTurn(s));
      },
      "hijacked-router-1",
      // PAD Campaign costs 0 to install, in a new remote.
      (s) => corpInstall(s, "pad-campaign-1", "new"),
    );
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits - 1,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  it("Heliamphora: a card the Runner would access in Archives may be hosted on it instead, and not once Heliamphora is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["hedge-fund"], grip: ["heliamphora"] });
        // A played operation goes to Archives faceup.
        s = play(s, "hedge-fund-1");
        s = endTurn(s);
        s = runnerInstall(s, "heliamphora-1");
        return startRun(s, "archives", "breach", null);
      },
      "heliamphora-1",
      (s) => {
        s = act(s, { type: "access_card", cardId: "hedge-fund-1" });
        const host = s.pendingChoice?.options.find((o) =>
          o.id.includes("host"),
        );
        if (host) s = act(s, { type: "choose_option", optionId: host.id });
        return toRunnerAction(s);
      },
    );
    expect(unblanked.after.corp.discardPile).not.toContain("hedge-fund-1");
    expect(unblanked.after.cards["hedge-fund-1"]!.zone).toBe(
      "hosted:heliamphora-1",
    );
    expect(blanked.after.corp.discardPile).toContain("hedge-fund-1");
  });

  it("Neutralize All Threats: the first card accessed with a trash cost must be trashed by paying it, and need not be once NAT is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["pad-campaign"],
          grip: ["neutralize-all-threats"],
        });
        s = corpInstall(s, "pad-campaign-1", "new");
        s = endTurn(s);
        // Neutralize All Threats costs 0.
        return runnerInstall(s, "neutralize-all-threats-1");
      },
      "neutralize-all-threats-1",
      // The Runner runs PAD Campaign's server and accesses it, choosing
      // nothing more (`toRunnerAction` never trashes by choice).
      (s) =>
        toRunnerAction(
          startRun(s, serverOf(s, "pad-campaign-1"), "breach", null),
        ),
    );
    // PAD Campaign's trash cost is 4.
    expect(unblanked.after.corp.discardPile).toContain("pad-campaign-1");
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 4,
    );
    expect(blanked.after.corp.discardPile).not.toContain("pad-campaign-1");
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});

describe("blanked Corp rez and server credits (CR 9.12.1d)", () => {
  it("Watchdog: the first ice rezzed each turn costs 1 less for each tag, and full cost once Watchdog is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["watchdog", "enigma"] });
        s = corpInstall(s, "watchdog-1", "new");
        s = rez(s, "watchdog-1");
        s = corpInstall(s, "enigma-1", { ice: "hq" });
        s = toRunnerAction(endTurn(s));
        // The Runner's tags are set: how they got them is not under test.
        s.runner.tags = 2;
        return s;
      },
      "watchdog-1",
      (s) => startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["enigma-1"]!.rezzed).toBe(true);
    }
    // Enigma's rez cost is 3.
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits - 1,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits - 3);
  });

  it("Turtlebacks: the Corp gains 1 credit whenever it creates a server, and nothing once Turtlebacks is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["turtlebacks", "pad-campaign"] });
        s = corpInstall(s, "turtlebacks-1", "new");
        return rez(s, "turtlebacks-1");
      },
      "turtlebacks-1",
      (s) => corpInstall(s, "pad-campaign-1", "new"),
    );
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 1,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });
});
