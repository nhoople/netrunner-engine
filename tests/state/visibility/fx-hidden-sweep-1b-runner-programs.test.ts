/**
 * A facedown installed Runner card is not a program (or hardware, or a
 * trojan), so an ability that trashes, uninstalls or returns an installed
 * program never offers it, never takes it, and the Corp and a spectator see
 * the same game whatever card is facedown.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 * - CR 1.16.10b: "If they cannot pay for all of the costs at once, then
 *   they do not pay any of the costs and the corresponding effects cannot
 *   occur." CR 7.1.6a: "Some abilities can create additional costs to steal
 *   an agenda. The Runner can decline to pay such costs and not steal the
 *   agenda."
 * - CR 9.12.3c: "If the "must" ability presents a player with a choice
 *   between two or more effects, that player must choose an effect that
 *   can be fully resolved."
 * - SDS Drone Deployment: "As an additional cost to steal this agenda, the
 *   Runner must trash 1 installed program. When you score this agenda,
 *   trash 1 installed program."
 * - Bloodletter: "[subroutine] The Runner must trash either 1 installed
 *   program or the top 2 cards of the stack."
 * - Uninstall: "Add an installed program or piece of hardware to your
 *   grip."
 * - Urban Art Vernissage: "When your turn begins, you may add 1 installed
 *   non-virus trojan program to your grip. If you do, place 2[credit] on
 *   this resource."
 * - Slap Vandal (program: icebreaker, ai, trojan): "Install only on a piece
 *   of ice."
 * - Hunting Grounds (the legal route to a facedown card): "[trash]: Install
 *   the top 3 cards of your stack facedown."
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds installs
 * the top 3 cards of the stack facedown: the card under test (`rig-x`) and
 * two Sure Gamble, or (control) three Sure Gamble with `rig-x` installed
 * faceup from the grip.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { PublicView } from "../../../src/state/types/publicView.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";

const HG = "hunting-grounds-1";
const RIG = "rig-x";

/**
 * Deal the game: `rig-x` (`rigDef`) on top of the stack, or with `faceup`
 * in the grip, three Sure Gamble under it, and `grip` plus Hunting Grounds
 * as the whole grip.
 */
function deal(
  rigDef: string,
  faceup: boolean,
  hq: string[],
  grip: string[],
): GameState {
  const s = newGame({
    hq,
    grip: ["hunting-grounds", ...grip],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  putCard(s, rigDef, faceup ? "runner:grip" : "runner:stack", {
    id: RIG,
    index: 0,
  });
  setZone(s, "runner:grip", [
    HG,
    ...grip.map((d) => `${d}-1`),
    ...(faceup ? [RIG] : []),
  ]);
  return s;
}

/**
 * At the Runner's action: install Hunting Grounds and trash it to install
 * the top 3 cards of the stack facedown, then with `faceup` install `rig-x`
 * from the grip (`install` says where).
 */
function rig(
  s: GameState,
  faceup: boolean,
  install: (s: GameState) => GameState = (x) => runnerInstall(x, RIG),
): GameState {
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  if (faceup) s = install(s);
  const card = s.cards[RIG];
  if (card?.zone !== "runner:installed" && !card?.zone.startsWith("hosted:")) {
    throw new Error(`${RIG} was not installed (${card?.zone})`);
  }
  if (card?.faceup !== faceup) {
    throw new Error(`${RIG} is not ${faceup ? "faceup" : "facedown"}`);
  }
  return s;
}

/** What a walk saw: each option offered to the chooser, and the other seats' views at each choice. */
interface Walk {
  s: GameState;
  offered: string[];
  views: PublicView[];
}

/**
 * Play on until no choice is open and no run is in progress. At each open
 * choice record the chooser's options (by engine id) and the Corp's and a
 * spectator's views, then take the option naming `rig-x`, else the first.
 */
function walk(s: GameState): Walk {
  const offered: string[] = [];
  const views: PublicView[] = [];
  for (let i = 0; i < 40; i++) {
    const choice = s.pendingChoice;
    if (choice) {
      views.push(getPublicView(s, "corp"), getPublicView(s, "spectator"));
      const options =
        engineIdView(s, choice.chooser).pendingChoice?.options ?? [];
      offered.push(...options.map((o) => o.id));
      const option = options.find((o) => o.id.includes(RIG)) ?? options[0];
      if (!option) throw new Error(`a choice with no option at ${s.timingKey}`);
      s = act(s, { type: "choose_option", optionId: option.id });
      continue;
    }
    if (!s.run) {
      views.push(getPublicView(s, "corp"), getPublicView(s, "spectator"));
      return { s, offered, views };
    }
    s = passRun(s);
  }
  throw new Error(`the walk did not end (at ${s.timingKey})`);
}

const naming = (w: Walk) => w.offered.filter((id) => id.includes(RIG));

/** `rig-x` is still installed facedown. */
function stillFacedown(s: GameState): void {
  expect(s.cards[RIG]?.zone, `${RIG} zone`).toBe("runner:installed");
  expect(s.cards[RIG]?.faceup, `${RIG} faceup`).toBe(false);
}

describe("SDS Drone Deployment: a facedown card cannot pay the additional cost to steal it (CR 8.1.4a, 7.1.6a, 1.16.10b)", () => {
  const SDS = "sds-drone-deployment-1";

  /** Corp turn 1 installs SDS in a remote; on Runner turn 1 the Runner rigs and runs it. */
  function steal(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["sds-drone-deployment"], []);
    s = corpInstall(s, SDS, "new");
    const server = serverOf(s, SDS);
    s = rig(toRunnerAction(endTurn(s)), faceup);
    return walk(startRun(s, server, "breach", null));
  }

  it("control: with Corroder installed faceup, the Runner steals SDS Drone Deployment by trashing Corroder (SDS Drone Deployment)", () => {
    const w = steal("corroder", true);
    expect(w.s.runner.scoreArea).toContain(SDS);
    expect(w.s.cards[RIG]?.zone).toBe("runner:heap");
  });

  it("with only facedown cards installed (Corroder underneath one), the Runner cannot steal SDS Drone Deployment and the facedown card stays installed (CR 8.1.4a, 1.16.10b)", () => {
    const w = steal("corroder", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.runner.scoreArea).not.toContain(SDS);
  });

  it("the Corp and a spectator see the same run whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(steal("sure-gamble", false).views).toEqual(
      steal("corroder", false).views,
    );
  });
});

describe("SDS Drone Deployment: when scored, a facedown card is not an installed program to trash (CR 8.1.4a)", () => {
  const SDS = "sds-drone-deployment-1";

  /**
   * Corp turn 1: install SDS and advance it twice. Runner turn 1: rig.
   * Corp turn 2: advance it three more times (5 in all) and score it.
   */
  function scored(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["sds-drone-deployment"], []);
    s = corpInstall(s, SDS, "new");
    s = advance(advance(s, SDS), SDS);
    s = rig(toRunnerAction(endTurn(s)), faceup);
    s = toCorpAction(endTurn(s));
    for (let i = 0; i < 3; i++) s = advance(s, SDS);
    return walk(score(s, SDS));
  }

  it("control: with Corroder installed faceup, scoring SDS Drone Deployment trashes Corroder (SDS Drone Deployment)", () => {
    const w = scored("corroder", true);
    expect(w.s.corp.scoreArea).toContain(SDS);
    expect(w.s.cards[RIG]?.zone).toBe("runner:heap");
  });

  it("with only facedown cards installed (Corroder underneath one), scoring SDS Drone Deployment trashes none of them and offers none (CR 8.1.4a)", () => {
    const w = scored("corroder", false);
    expect(w.s.corp.scoreArea).toContain(SDS);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
  });

  it("the Corp and a spectator see the same score whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(scored("sure-gamble", false).views).toEqual(
      scored("corroder", false).views,
    );
  });
});

describe("Bloodletter: a facedown card is not an installed program, so the Runner must trash the top 2 cards of the stack (CR 8.1.4a, 9.12.3c)", () => {
  const BLOODLETTER = "bloodletter-1";

  /** Corp turn 1 installs Bloodletter on HQ; Runner turn 1 rigs and runs HQ, the Corp rezzing it. */
  function build(rigDef: string, faceup: boolean): GameState {
    let s = deal(rigDef, faceup, ["bloodletter"], []);
    s = corpInstall(s, BLOODLETTER, { ice: "hq" });
    s = rig(toRunnerAction(endTurn(s)), faceup);
    return startRun(s, "hq", "encounter_ice", 0, { rez: [BLOODLETTER] });
  }

  it("control: with Corroder installed faceup, Bloodletter's subroutine offers the Runner Corroder (Bloodletter)", () => {
    const w = walk(build("corroder", true));
    expect(naming(w).length).toBeGreaterThan(0);
  });

  it("with only facedown cards installed (Corroder underneath one), Bloodletter's subroutine offers none of them, none leaves play, and the top 2 cards of the stack are trashed (CR 8.1.4a, 9.12.3c)", () => {
    const s = build("corroder", false);
    const deck = s.runner.deck.length;
    const w = walk(s);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.runner.deck.length, "stack size").toBe(deck - 2);
  });

  it("the Corp and a spectator see the same run whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(walk(build("sure-gamble", false)).views).toEqual(
      walk(build("corroder", false)).views,
    );
  });
});

describe("Uninstall: a facedown card is not an installed program or piece of hardware, so it is never added to the grip (CR 8.1.4a)", () => {
  const UNINSTALL = "uninstall-1";

  /** Runner turn 1: rig, then play Uninstall when the engine allows it. */
  function played(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, [], ["uninstall"]);
    s = rig(toRunnerAction(endTurn(s)), faceup);
    s = toRunnerAction(s);
    const action = { type: "play_event", cardId: UNINSTALL } as const;
    return walk(applyAction(s, action).ok ? act(s, action) : s);
  }

  it("control: with Corroder installed faceup, Uninstall adds Corroder to the grip (Uninstall)", () => {
    const w = played("corroder", true);
    expect(w.s.cards[RIG]?.zone).toBe("runner:grip");
  });

  it("control: with Akamatsu Mem Chip installed faceup, Uninstall adds it to the grip (Uninstall)", () => {
    const w = played("akamatsu-mem-chip", true);
    expect(w.s.cards[RIG]?.zone).toBe("runner:grip");
  });

  it("with only facedown cards installed (Corroder underneath one), Uninstall offers none of them and none is added to the grip (CR 8.1.4a)", () => {
    const w = played("corroder", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
  });

  it("with only facedown cards installed (Akamatsu Mem Chip underneath one), Uninstall offers none of them and none is added to the grip (CR 8.1.4a)", () => {
    const w = played("akamatsu-mem-chip", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
  });

  it("the Corp and a spectator see the same game whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(played("sure-gamble", false).views).toEqual(
      played("corroder", false).views,
    );
  });
});

describe("Urban Art Vernissage: a facedown card is not an installed non-virus trojan program, so it is never added to the grip (CR 8.1.4a)", () => {
  const UAV = "urban-art-vernissage-1";
  const ICE = "ice-wall-1";

  /**
   * Corp turn 1 installs Ice Wall on HQ. Runner turn 1: install Urban Art
   * Vernissage, then rig (Slap Vandal faceup goes on Ice Wall). Play on to
   * the start of Runner turn 2, where Urban Art Vernissage triggers.
   */
  function turnTwo(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["ice-wall"], ["urban-art-vernissage"]);
    s = corpInstall(s, ICE, { ice: "hq" });
    s = runnerInstall(toRunnerAction(endTurn(s)), UAV);
    s = rig(s, faceup, (x) =>
      act(x, {
        type: "basic_install",
        cardId: RIG,
        destination: { kind: "host_ice", iceId: ICE },
      }),
    );
    s = endTurn(s);
    // The Corp's turn 2: a credit with each click; stop at the Runner's
    // turn-begin choice.
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    return walk(drive(s, atRunnerAction));
  }

  it("control: with Slap Vandal installed faceup on Ice Wall, Urban Art Vernissage adds it to the grip and places 2 credits on itself (Urban Art Vernissage)", () => {
    const w = turnTwo("slap-vandal", true);
    expect(w.s.cards[RIG]?.zone).toBe("runner:grip");
    expect(w.s.cards[UAV]?.hostedCredits ?? 0).toBe(2);
  });

  it("with only facedown cards installed (Slap Vandal underneath one), Urban Art Vernissage offers none of them, none is added to the grip and no credits are placed (CR 8.1.4a)", () => {
    const w = turnTwo("slap-vandal", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.cards[UAV]?.hostedCredits ?? 0).toBe(0);
  });

  it("the Corp and a spectator see the same turn begin whether the facedown card is Slap Vandal or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(turnTwo("sure-gamble", false).views).toEqual(
      turnTwo("slap-vandal", false).views,
    );
  });
});
