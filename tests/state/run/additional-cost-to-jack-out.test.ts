/**
 * An additional cost to jack out must be paid to jack out, and when the
 * Runner cannot pay it the jack out is not offered (CR 1.16.10, 1.16.10b,
 * 1.16.1). Written from the rules and the printed text alone
 * (TL-backfill-6), each game set up by legal moves (tests/helpers/game.ts):
 * - Port Anson Grid: "As an additional cost to jack out during a run on this
 *   server, the Runner must trash 1 installed program."
 * - Armored Servers: "When you score this agenda, place 1 agenda counter on
 *   it. Hosted agenda counter: For the remainder of this run, the Runner
 *   must trash 1 card from the grip as an additional cost to jack out or
 *   break a subroutine. Use this ability only during a run."
 * - Mind Game: "[subroutine] You and the Runner secretly spend 0[credit],
 *   1[credit], or 2[credit]. Reveal spent credits. If you and the Runner
 *   spent a different number of credits, choose another server. The Runner
 *   moves to the outermost position of that server instead of passing this
 *   ice. For the remainder of this run, the Runner must add 1 installed
 *   Runner card to the bottom of their stack as an additional cost to jack
 *   out. The Runner may jack out."
 *
 * CR 1.16.10: "A player must pay all additional costs along with any
 * regular costs in order to initiate an effect." CR 1.16.1: "If a player
 * cannot pay the full cost of an action or ability all at once ... they
 * cannot use the effect associated with that cost."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PORT_ANSON = "port-anson-grid-1";
const ARMORED = "armored-servers-1";
const MIND_GAME = "mind-game-1";
const PAD = "pad-campaign-1";
const ICE_WALL = "ice-wall-1";
const CORRODER = "corroder-1";

function runIsOver(s: GameState): boolean {
  return getPublicView(s, "runner").run === null;
}

/** Let the encounter go on, breaking nothing, until a choice opens. */
function passUntilAsked(s: GameState): GameState {
  for (let i = 0; i < 20 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run");
    if (!next) break;
    s = act(s, next);
  }
  return s;
}

/** Answer each open choice of the cost with the option naming `cardId`. */
function payWith(s: GameState, cardId: string): GameState {
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    const option = s.pendingChoice.options.find((o) => o.id.includes(cardId));
    if (!option) break;
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  return s;
}

describe("Port Anson Grid's additional cost to jack out (CR 1.16.10)", () => {
  /**
   * Port Anson Grid rezzed in the root of HQ behind an unrezzed Ice Wall;
   * the Runner installs Corroder when `program`. Returns the state at the
   * jack-out step after the Runner passes Ice Wall (CR 6.9.4c).
   */
  function jackOutStep(program: boolean): GameState {
    let s = newGame({
      hq: ["port-anson-grid", "ice-wall"],
      grip: ["corroder"],
    });
    s = corpInstall(s, PORT_ANSON, { root: "hq" });
    s = rez(s, PORT_ANSON);
    s = corpInstall(s, ICE_WALL, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    if (program) s = runnerInstall(s, CORRODER);
    return startRun(s, "hq", "movement", 0, { step: "run.jackOutWindow" });
  }

  it("with no installed program, the Runner cannot jack out of a run on Port Anson Grid's server (CR 1.16.1, 1.16.10)", () => {
    const s = jackOutStep(false);
    expect(s.cards[PORT_ANSON]!.rezzed).toBe(true);
    expect(legalActions(s)).not.toContainEqual({ type: "jack_out" });
  });

  it("control: with Corroder installed, the Runner jacks out by trashing it (CR 1.16.10)", () => {
    let s = jackOutStep(true);
    expect(legalActions(s)).toContainEqual({ type: "jack_out" });
    s = act(s, { type: "jack_out" });
    s = payWith(s, CORRODER);
    expect(runIsOver(s)).toBe(true);
    expect(s.cards[CORRODER]!.zone).toBe("runner:heap");
  });

  it("Cell Portal: the Runner chooses which program pays to jack out, and Cell Portal is still derezzed afterwards (CR 1.16.10, 6.1.4)", () => {
    const portal = "cell-portal-1";
    let s = newGame({
      hq: ["port-anson-grid", "cell-portal"],
      grip: ["corroder", "gordian-blade"],
    });
    s.corp.credits = 20;
    s.runner.credits = 20;
    s = corpInstall(s, PORT_ANSON, { root: "hq" });
    s = rez(s, PORT_ANSON);
    s = corpInstall(s, portal, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, CORRODER);
    s = toRunnerAction(s);
    s = runnerInstall(s, "gordian-blade-1");
    s = toRunnerAction(s);
    s = startRun(s, "hq", "approach_ice", 0);
    // The Runner has priority first when they approach ice (CR 6.9.2b).
    s = act(s, { type: "pass_window" });
    s = rez(s, portal);
    s = passUntilAsked(s);
    // Cell Portal offers the jack out, then the Runner picks the program.
    const yes = s.pendingChoice!.options.find((o) => /jack/i.test(o.label));
    s = act(s, { type: "choose_option", optionId: yes!.id });
    expect(s.cards[portal]!.rezzed).toBe(true);
    s = payWith(s, CORRODER);
    expect(runIsOver(s)).toBe(true);
    expect(s.cards[CORRODER]!.zone).toBe("runner:heap");
    expect(s.cards["gordian-blade-1"]!.zone).toBe("runner:installed");
    expect(s.cards[portal]!.rezzed).toBe(false);
  });
});

describe("Armored Servers' additional cost to jack out (CR 1.16.10)", () => {
  /**
   * The Corp scores Armored Servers and installs Ice Wall unrezzed on HQ.
   * The Runner keeps `grip` (all else in the grip leaves the game at setup)
   * and runs HQ; as the Runner approaches Ice Wall the Corp spends Armored
   * Servers' counter. Returns the state at the jack-out step after the
   * Runner passes Ice Wall (CR 6.9.4c).
   */
  function jackOutStep(grip: readonly string[]): GameState {
    let s = newGame({ hq: ["armored-servers", "ice-wall"], grip });
    // The Runner's grip holds only the cards dealt: the test is about the
    // grip holding a card or not, not how it came to be so.
    setZone(
      s,
      "runner:grip",
      s.runner.hand.filter((id) => grip.some((d) => id.startsWith(d))),
    );
    s = corpInstall(s, ARMORED, "new");
    s = advance(s, ARMORED);
    s = advance(s, ARMORED);
    s = toCorpAction(endTurn(s));
    // Set directly: enough for the advances; how the Corp got the credits
    // is not what this test is about.
    s.corp.credits = 10;
    s = advance(s, ARMORED);
    s = advance(s, ARMORED);
    s = score(s, ARMORED);
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      // The default Corp identity's "when you score" offer: the Corp
      // declines. Any other open choice here is Armored Servers' own.
      const decline = s.pendingChoice.options.find((o) => o.id === "decline");
      s = act(s, {
        type: "choose_option",
        optionId: (decline ?? s.pendingChoice.options[0]!).id,
      });
    }
    expect(s.cards[ARMORED]!.agendaCounters ?? 0).toBe(1);
    s = corpInstall(s, ICE_WALL, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = startRun(s, "hq", "approach_ice", 0);
    // The Runner passes priority first; then the Corp uses Armored Servers.
    s = act(s, { type: "pass_window" });
    s = act(s, {
      type: "use_paid_ability",
      cardId: ARMORED,
      abilityId: "armored-servers-activate",
    });
    expect(s.cards[ARMORED]!.agendaCounters ?? 0).toBe(0);
    for (let i = 0; i < 20 && s.timingKey !== "run.jackOutWindow"; i++) {
      s = act(
        s,
        legalActions(s).find((a) => a.type === "continue_run") ?? {
          type: "pass_window",
        },
      );
    }
    expect(s.timingKey).toBe("run.jackOutWindow");
    return s;
  }

  it("with an empty grip, the Runner cannot jack out after Armored Servers is used (CR 1.16.1, 1.16.10)", () => {
    const s = jackOutStep([]);
    expect(s.runner.hand).toEqual([]);
    expect(legalActions(s)).not.toContainEqual({ type: "jack_out" });
  });

  it("control: with Sure Gamble in the grip, the Runner jacks out by trashing it (CR 1.16.10)", () => {
    let s = jackOutStep(["sure-gamble"]);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    expect(legalActions(s)).toContainEqual({ type: "jack_out" });
    s = act(s, { type: "jack_out" });
    s = payWith(s, "sure-gamble-1");
    expect(runIsOver(s)).toBe(true);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toContain("sure-gamble-1");
  });
});

describe("Mind Game's additional cost to jack out (CR 1.16.10)", () => {
  /**
   * Mind Game protects a remote with a PAD Campaign; the Runner installs
   * Corroder when `installed`, runs the remote, and the Corp rezzes Mind
   * Game. The Runner breaks nothing; the psi game bids differ (Runner 1,
   * Corp 0) and the Corp chooses HQ. Returns the state after that choice.
   */
  function afterRedirect(installed: boolean): GameState {
    let s = newGame({ hq: ["pad-campaign", "mind-game"], grip: ["corroder"] });
    s = corpInstall(s, PAD, "new");
    const server = serverOf(s, PAD);
    s = corpInstall(s, MIND_GAME, { ice: server });
    s = toRunnerAction(endTurn(s));
    if (installed) s = runnerInstall(s, CORRODER);
    s = startRun(s, server, "encounter_ice", 0, { rez: [MIND_GAME] });
    for (let i = 0; i < 4; i++) {
      const legal = legalActions(s);
      if (legal.some((a) => a.type === "psi_runner_bid")) break;
      s = act(s, { type: "pass_window" });
    }
    s = act(s, { type: "psi_runner_bid", amount: 1 });
    s = act(s, { type: "psi_corp_bid", amount: 0 });
    s = act(s, { type: "choose_option", optionId: "mind:hq" });
    expect(getPublicView(s, "runner").run?.attackedServerId).toBe("hq");
    return s;
  }

  /** Whether the Runner is offered a jack out, as an action or an option. */
  function jackOutOffered(s: GameState): boolean {
    return legalActions(s).some(
      (a) =>
        a.type === "jack_out" ||
        (a.type === "choose_option" && /jack/i.test(a.optionId)),
    );
  }

  it("with no installed Runner card, the Runner is not offered Mind Game's jack out (CR 1.16.1, 1.16.10)", () => {
    const s = afterRedirect(false);
    expect(runIsOver(s)).toBe(false);
    expect(jackOutOffered(s)).toBe(false);
  });

  it("control: with Corroder installed, the Runner jacks out by adding it to the bottom of the stack (CR 1.16.10)", () => {
    let s = afterRedirect(true);
    expect(jackOutOffered(s)).toBe(true);
    const jack = legalActions(s).find(
      (a) =>
        a.type === "jack_out" ||
        (a.type === "choose_option" && /jack/i.test(a.optionId)),
    )!;
    s = act(s, jack);
    s = payWith(s, CORRODER);
    expect(runIsOver(s)).toBe(true);
    expect(s.runner.deck.at(-1)).toBe(CORRODER);
    expect(s.runner.installed).not.toContain(CORRODER);
  });
});
