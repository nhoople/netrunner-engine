/**
 * Abilities that fire when a successful run ends, a successful run the
 * Runner may leave by jacking out, and a Runner sent back to approach the
 * ice they passed (CR 6.9.5, 6.9.6, 6.1.3b, 6.1.3d, 6.1.5, 9.3.2b,
 * 10.3.1a). Written from the rules and the printed text alone
 * (TL-backfill-6), each game set up by legal moves (tests/helpers/game.ts):
 * - Obelus: "The first time each turn a successful run on HQ or R&D ends,
 *   draw 1 card for each time you accessed a card during that run."
 * - R&D Interface: "Whenever you breach R&D, access 1 additional card."
 * - Dedicated Response Team: "If the Runner is tagged, Dedicated Response
 *   Team gains 'Whenever a successful run ends, do 2 meat damage.'"
 * - Black Level Clearance: "Whenever the Runner makes a successful run on
 *   this server, they must either suffer 1 core damage or jack out. If the
 *   Runner jacks out this way, gain 5[credit], draw 1 card, and trash this
 *   upgrade."
 * - Code Replicator: "Whenever the Runner passes a rezzed piece of ice
 *   protecting this server, you may trash this upgrade. If you do, the
 *   Runner must approach that ice again. They may jack out."
 * - Tithe: "[subroutine] Do 1 net damage. [subroutine] Gain 1[credit]."
 * - Au Revoir: "Gain 1[credit] whenever you jack out."
 *
 * CR 6.9.6d: "The Run Ends Phase and the run as a whole are both complete."
 * CR 6.1.3b: Code Replicator "directs the Runner to approach the piece of ice
 * in their position without first moving them to a new position. This
 * effect changes the current timing step of the run to step 6.9.2, the
 * Approach Ice Phase." CR 6.1.5: jacking out "follows the usual process for
 * ending the run".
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
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

const OBELUS = "obelus-1";
const RD_INTERFACE = "r-d-interface-1";
const ICE_WALL = "ice-wall-1";
const DRT = "dedicated-response-team-1";
const BLC = "black-level-clearance-1";
const CODE_REPLICATOR = "code-replicator-1";
const TITHE = "tithe-1";
const AU_REVOIR = "au-revoir-1";

function runIsOver(s: GameState): boolean {
  return getPublicView(s, "runner").run === null;
}

/**
 * Walk the run on, passively (every window passed, the breach accessed as
 * offered, no jack out), and the Corp rezzing `rez` when it is approached,
 * until `stop` holds. Throws when a choice opens before.
 */
function walkUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
  rez?: string,
): GameState {
  for (let i = 0; i < 60; i++) {
    if (stop(s)) return s;
    if (s.pendingChoice) {
      throw new Error(
        `a choice opened at ${s.timingKey}: ${optionIds(s).join(", ")}`,
      );
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === rez) ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error(`the stop was not reached (at ${s.timingKey})`);
}

/** Run `server` from the Runner's action and play it to its end. */
function runToEnd(s: GameState, server: ServerId): GameState {
  s = act(s, { type: "basic_run", serverId: server });
  return walkUntil(s, (x) => runIsOver(x) && !x.pendingChoice);
}

describe("Obelus draws when a successful run on HQ or R&D ends (CR 6.9.6, 9.3.2b)", () => {
  /**
   * Ice Wall unrezzed protects HQ; the Runner installs Obelus (and R&D
   * Interface when `rdInterface`). Returns the state at the Runner's next
   * action.
   */
  function board(rdInterface: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["obelus", "r-d-interface"],
      stack: ["sure-gamble", "easy-mark", "dirty-laundry"],
    });
    s = corpInstall(s, ICE_WALL, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    // Set directly: enough to install the rig; how the Runner got the
    // credits is not what this test is about.
    s.runner.credits = 20;
    s = runnerInstall(s, OBELUS);
    if (rdInterface) s = runnerInstall(s, RD_INTERFACE);
    return s;
  }

  it("a successful R&D run that accessed 1 card draws 1 card once the run is over (CR 6.9.6d)", () => {
    let s = board(false);
    const before = s;
    s = startRun(s, "rd", "breach", null);
    // During the run, before it ends, nothing is drawn.
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
    s = walkUntil(s, (x) => runIsOver(x) && !x.pendingChoice);
    expect(s.runner.hand.length).toBe(before.runner.hand.length + 1);
    expect(s.runner.hand).toContain("sure-gamble-1");
  });

  it("with R&D Interface, a successful R&D run that accessed 2 cards draws 2 cards (CR 6.9.6d)", () => {
    let s = board(true);
    const before = s;
    s = runToEnd(s, "rd");
    expect(s.runner.hand.length).toBe(before.runner.hand.length + 2);
    expect(s.runner.hand).toEqual(
      expect.arrayContaining(["sure-gamble-1", "easy-mark-1"]),
    );
  });

  it("the second successful R&D run of the turn draws nothing (CR 9.3.2b)", () => {
    let s = runToEnd(board(false), "rd");
    const before = s;
    s = runToEnd(s, "rd");
    expect(runIsOver(s)).toBe(true);
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
  });

  it("a run on HQ the Runner jacks out of is not successful and draws nothing; the next successful R&D run still draws (CR 6.9.6c, 9.3.2b)", () => {
    let s = board(false);
    const before = s;
    s = startRun(s, "hq", "movement", 0, { step: "run.jackOutWindow" });
    s = act(s, { type: "jack_out" });
    expect(runIsOver(s)).toBe(true);
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
    s = runToEnd(s, "rd");
    expect(s.runner.hand.length).toBe(before.runner.hand.length + 1);
  });
});

describe("Dedicated Response Team does 2 meat damage when a successful run ends while the Runner is tagged (CR 6.9.6, 9.3.2b)", () => {
  function board(tags: number): GameState {
    let s = newGame({
      hq: ["dedicated-response-team"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, DRT, "new");
    s = rez(s, DRT);
    s = toRunnerAction(endTurn(s));
    // Set directly: whether the Runner is tagged is the one difference the
    // rule cares about, not how the tag was given.
    s.runner.tags = tags;
    return s;
  }

  it("a tagged Runner's successful HQ run ends with 2 meat damage (CR 6.9.6)", () => {
    let s = board(1);
    const before = s;
    s = runToEnd(s, "hq");
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 2);
    expect(s.runner.discardPile.length).toBe(
      before.runner.discardPile.length + 2,
    );
  });

  it("control: an untagged Runner's successful HQ run ends with no damage (CR 9.3.2c)", () => {
    let s = board(0);
    const before = s;
    s = runToEnd(s, "hq");
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
  });
});

describe("Black Level Clearance: suffer 1 core damage or jack out (CR 6.9.5a, 6.1.5)", () => {
  /**
   * Black Level Clearance rezzed alone in a remote; the Runner installs Au
   * Revoir and runs the remote. Returns the state at Black Level
   * Clearance's choice.
   */
  function atChoice(): GameState {
    let s = newGame({
      hq: ["black-level-clearance"],
      grip: ["au-revoir", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, BLC, "new");
    const server = serverOf(s, BLC);
    s = rez(s, BLC);
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, AU_REVOIR);
    s = act(s, { type: "basic_run", serverId: server });
    s = walkUntil(s, (x) => x.pendingChoice !== null);
    expect(optionIds(s)).toHaveLength(2);
    return s;
  }

  it("if the Runner jacks out, the run is over, the Corp gains 5[credit] and draws 1 card, Black Level Clearance is trashed, and Au Revoir fires (CR 6.1.5)", () => {
    let s = atChoice();
    const before = s;
    s = act(s, { type: "choose_option", optionId: "jack" });
    expect(runIsOver(s)).toBe(true);
    expect(s.corp.credits).toBe(before.corp.credits + 5);
    expect(s.corp.hand.length).toBe(before.corp.hand.length + 1);
    expect(s.cards[BLC]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(before.runner.credits + 1);
    expect(s.runner.coreDamage).toBe(before.runner.coreDamage);
  });

  it("if the Runner suffers 1 core damage, the run goes on to the breach and the Corp gains nothing (CR 6.9.5b)", () => {
    let s = atChoice();
    const before = s;
    s = act(s, { type: "choose_option", optionId: "core" });
    expect(runIsOver(s)).toBe(false);
    expect(s.runner.coreDamage).toBe(before.runner.coreDamage + 1);
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 1);
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.corp.hand.length).toBe(before.corp.hand.length);
    expect(s.cards[BLC]!.zone).toBe(before.cards[BLC]!.zone);
    expect(s.runner.credits).toBe(before.runner.credits);
  });
});

describe("Code Replicator sends the Runner back to approach the ice they passed (CR 6.1.3b, 6.1.3d)", () => {
  /**
   * Code Replicator rezzed in a remote protected by Tithe; the Runner
   * installs Au Revoir and runs the remote, the Corp rezzes Tithe, and its
   * two subroutines resolve. Returns the state at Code Replicator's offer
   * after the Runner passes Tithe.
   */
  function atOffer(): GameState {
    let s = newGame({
      hq: ["code-replicator", "tithe"],
      grip: ["au-revoir", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, CODE_REPLICATOR, "new");
    const server = serverOf(s, CODE_REPLICATOR);
    s = rez(s, CODE_REPLICATOR);
    s = corpInstall(s, TITHE, { ice: server });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, AU_REVOIR);
    s = startRun(s, server, "encounter_ice", 0, { rez: [TITHE] });
    s = walkUntil(s, (x) => x.pendingChoice !== null);
    expect(s.pendingChoice!.chooser).toBe("corp");
    return s;
  }

  it("when the Corp trashes it and the Runner stays, the Runner approaches Tithe again and its subroutines resolve a second time (CR 6.1.3b)", () => {
    let s = atOffer();
    s = act(s, { type: "choose_option", optionId: "accept" });
    expect(s.cards[CODE_REPLICATOR]!.zone).toBe("corp:archives");
    // "They may jack out": the Runner stays.
    expect(optionIds(s)).toContain("jack_out");
    s = act(s, { type: "choose_option", optionId: "continue" });
    const run = getPublicView(s, "runner").run;
    expect(run?.phase).toBe("approach_ice");
    expect(run?.position).toBe(0);
    const before = s;
    s = walkUntil(s, (x) => x.run?.phase === "movement");
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 1);
    expect(s.corp.credits).toBe(before.corp.credits + 1);
  });

  it("when the Corp trashes it and the Runner jacks out, the run is over and Au Revoir fires (CR 6.1.5)", () => {
    let s = atOffer();
    s = act(s, { type: "choose_option", optionId: "accept" });
    const before = s;
    s = act(s, { type: "choose_option", optionId: "jack_out" });
    expect(runIsOver(s)).toBe(true);
    expect(s.runner.credits).toBe(before.runner.credits + 1);
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
  });

  it("control: when the Corp keeps it, the Runner goes on to the server without meeting Tithe again (CR 6.9.4)", () => {
    let s = atOffer();
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(s.cards[CODE_REPLICATOR]!.zone).toBe(
      `server:${serverOf(s, CODE_REPLICATOR)}:root`,
    );
    const before = s;
    s = walkUntil(s, (x) => x.run?.phase === "success" || runIsOver(x));
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
    expect(s.corp.credits).toBe(before.corp.credits);
  });
});
