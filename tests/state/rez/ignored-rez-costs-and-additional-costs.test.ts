/**
 * A3 (TL-backfill-1, area 7): which costs an "ignoring" rez still charges
 * (CR 1.16.5). Hernando Cortez: "If the Corp has at least 10[credit], as an
 * additional cost to rez each piece of ice, the Corp must spend credits
 * equal to the number of subroutines on that ice."
 *
 * - CR 1.16.5a: ignoring the rez cost removes only the rez cost; other
 *   costs, usually additional costs, still apply (Remote Enforcement:
 *   "rez it, ignoring its rez cost").
 * - CR 1.16.5b: ignoring "credit costs" removes the credits of every type
 *   of cost, Cortez's included (Ob Superheavy Logistics: "Install and rez
 *   the card you found, ignoring credit costs").
 * - CR 1.16.5c: ignoring "all costs" removes additional costs too, so the
 *   total is 0 (Send a Message: "rez 1 installed piece of ice, ignoring all
 *   costs").
 *
 * Written from the CR and the printed text only (tests/README.md).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const WEYLAND = "weyland-consortium-building-a-better-world";
const OB = "ob-superheavy-logistics-extract-export-excel";

function step(s: GameState, action: Action): GameState {
  expect(
    legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action)),
    `${JSON.stringify(action)} listed at ${s.timingKey}`,
  ).toBe(true);
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

function choose(s: GameState, optionId: string | undefined): GameState {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  if (!optionId) throw new Error(`no such option among ${ids.join(", ")}`);
  return step(s, { type: "choose_option", optionId });
}

/** The open choice's option whose id names `part`. */
function optionNaming(s: GameState, part: string): string | undefined {
  return s.pendingChoice?.options.find((o) => o.id.includes(part))?.id;
}

/**
 * The Runner installs Hernando Cortez on their first turn; the game plays to
 * the Corp's second turn. `corpTurn1` is the Corp's first turn.
 */
function withCortez(
  hq: readonly string[],
  rd: readonly string[],
  corpIdentity: string,
  corpTurn1: (s: GameState) => GameState,
): GameState {
  let s = newGame({ hq, rd, grip: ["hernando-cortez"], corpIdentity });
  s = endTurn(corpTurn1(s));
  s = runnerInstall(s, "hernando-cortez-1");
  s = endTurn(s);
  // Set during setup: Cortez's condition needs the Corp on at least 10
  // credits; how the Corp got them is not what the test is about.
  s.corp.credits = 20;
  return s;
}

describe("Hernando Cortez's additional cost on a rez with the rez action (CR 1.16.10)", () => {
  it("control: rezzing Ichi 1.0 (rez cost 5, 3 subroutines) on approach costs 5 plus 3", () => {
    let s = withCortez(["ichi-1-0"], [], WEYLAND, (x) =>
      corpInstall(x, "ichi-1-0-1", { ice: "hq" }),
    );
    s = endTurn(s);
    s = startRun(s, "hq", "approach_ice", 0);
    for (let i = 0; i < 4; i++) {
      if (
        legalActions(s).some(
          (a) => a.type === "rez_ice" && a.cardId === "ichi-1-0-1",
        )
      ) {
        break;
      }
      s = step(s, { type: "pass_window" });
    }
    expect(s.corp.credits).toBeGreaterThanOrEqual(10);
    const before = snapshot(s);
    s = step(s, { type: "rez_ice", cardId: "ichi-1-0-1" });
    // If the engine asks whether to pay the additional cost, pay it.
    if (s.pendingChoice) {
      s = choose(
        s,
        s.pendingChoice.options.find((o) => !/decline/i.test(o.id))?.id,
      );
    }
    expectStateDelta(before, s, {
      "corp.credits": -8,
      "cards.ichi-1-0-1.rezzed": { to: true },
    });
  });
});

describe("Ignoring all costs removes Hernando Cortez's additional cost (CR 1.16.5c)", () => {
  it("Send a Message rezzes Ichi 1.0 for 0 credits with Cortez installed and the Corp on 10 or more", () => {
    let s = withCortez(["ichi-1-0", "send-a-message"], [], WEYLAND, (x) =>
      corpInstall(x, "ichi-1-0-1", { ice: "hq" }),
    );
    s = installAndScore(s, "send-a-message-1");
    expect(s.corp.credits).toBeGreaterThanOrEqual(10);
    const before = snapshot(s);
    s = choose(s, optionNaming(s, "ichi-1-0-1"));
    expect(s.pendingChoice).toBeFalsy();
    expectStateDelta(before, s, { "cards.ichi-1-0-1.rezzed": { to: true } });
    expect(s.corp.credits).toBe(before.corp.credits);
  });
});

describe("Ignoring only the rez cost keeps Hernando Cortez's additional cost (CR 1.16.5a)", () => {
  it("Remote Enforcement installs Ichi 1.0 protecting an empty remote and rezzes it for Cortez's 3 credits", () => {
    let s = withCortez(
      ["remote-enforcement", "hostile-takeover"],
      // Below the cards the Corp draws over its next turns.
      ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "ichi-1-0"],
      WEYLAND,
      // A remote server, with no ice, for Remote Enforcement's ice.
      (x) => corpInstall(x, "hostile-takeover-1", "new"),
    );
    const remote = serverOf(s, "hostile-takeover-1");
    s = installAndScore(s, "remote-enforcement-1");
    expect(s.corp.credits).toBeGreaterThanOrEqual(10);
    const before = snapshot(s);
    // "you may search R&D for a piece of ice": the Corp does.
    s = choose(
      s,
      s.pendingChoice?.options.find((o) => !/decline/i.test(o.id))?.id,
    );
    s = choose(s, optionNaming(s, "ichi-1-0-1"));
    s = choose(s, optionNaming(s, remote));
    // CR 1.16.4c: the Corp may decline an additional cost; it pays it here.
    if (s.pendingChoice) {
      s = choose(
        s,
        s.pendingChoice.options.find((o) => !/decline/i.test(o.id))?.id,
      );
    }
    expect(s.pendingChoice).toBeFalsy();
    // Install cost 0 (no ice protects the remote), rez cost ignored,
    // Cortez's 3 credits for Ichi's 3 subroutines.
    expectStateDelta(before, s, {
      "corp.credits": -3,
      "cards.ichi-1-0-1.rezzed": { to: true },
      "cards.ichi-1-0-1.zone": { to: `server:${remote}:ice` },
    });
  });
});

describe("Ignoring credit costs removes Hernando Cortez's credits (CR 1.16.5b)", () => {
  it("Ob Superheavy Logistics installs and rezzes Whitespace (rez cost 2, 2 subroutines) for 0 credits", () => {
    let s = withCortez(
      ["calibration-testing", "hostile-takeover"],
      ["hedge-fund", "hedge-fund", "hedge-fund", "whitespace"],
      OB,
      (x) => {
        x = corpInstall(x, "calibration-testing-1", "new");
        // A card in the root for Calibration Testing's advancement counter.
        return corpInstall(x, "hostile-takeover-1", {
          root: serverOf(x, "calibration-testing-1"),
        });
      },
    );
    s = act(s, { type: "basic_gain_credit" });
    s = rez(s, "calibration-testing-1");
    expect(s.corp.credits).toBeGreaterThanOrEqual(10);
    const before = snapshot(s);
    // Trashing the rezzed Calibration Testing (printed rez cost 3) lets Ob
    // search R&D for a card with printed rez cost 2.
    const trash = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" && a.cardId === "calibration-testing-1",
    );
    expect(trash, "Calibration Testing's [trash] ability").toBeDefined();
    s = step(s, trash!);
    s = choose(s, "search");
    s = choose(s, optionNaming(s, "whitespace-1"));
    s = choose(s, optionNaming(s, "install-dest:hq"));
    // Calibration Testing's own effect: the counter on Hostile Takeover.
    if (s.pendingChoice?.sourceId === "calibration-testing-1") {
      s = choose(s, optionNaming(s, "hostile-takeover-1"));
    }
    expect(s.pendingChoice).toBeFalsy();
    expectStateDelta(before, s, {
      "cards.whitespace-1.rezzed": { to: true },
      "cards.whitespace-1.zone": { to: "server:hq:ice" },
    });
    expect(s.corp.credits).toBe(before.corp.credits);
  });
});
