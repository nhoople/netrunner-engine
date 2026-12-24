/**
 * Neutralize All Threats: "The first time each turn you access a card with a
 * trash cost, reveal it. You must trash that card by paying its trash cost,
 * if able."
 *
 * CR 7.1.5d: "When this ability applies, the Runner can only use the basic
 * trash ability. They cannot decline to use a mid-access ability or use a
 * mid-access ability available from a card unless they cannot pay the cost
 * of the basic trash ability."
 * CR 9.12.3b (example): with Imp and Neutralize All Threats, a Runner who
 * cannot pay the trash cost "is not required to spend a counter from Imp".
 * CR 9.12.3e and 1.16.10a: a "must" cannot force a player to pay an
 * additional cost they wish to decline (Daniela Jorge Inácio: "As an
 * additional cost to trash this upgrade, the Runner must add 2 cards from
 * the grip at random to the bottom of the stack").
 * CR 7.1.2: the Corp may not look at a card the Runner accesses from R&D, so
 * the reveal (CR 1.21.3) is what shows it to the Corp.
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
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
import type { Deal } from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NAT = "neutralize-all-threats-1";
const IMP = "imp-1";
const CACHE = "cache-1";
const PAD = "pad-campaign-1";
const FREEDOM = "freedom-khumalo-crypto-anarchist-1";

/** The actions a Runner may take at mid-access to trash the card or move on. */
const MID_ACCESS: readonly Action["type"][] = [
  "trash_accessed",
  "access_rfg_paying_trash_cost",
  "access_trash_with_virus",
  "access_trash_from_grip",
  "finish_access",
];

function midAccessOffered(s: GameState): Action[] {
  return legalActions(s).filter((a) => MID_ACCESS.includes(a.type));
}

const freedomOffered = (s: GameState, cardId: string) =>
  legalActions(s).some(
    (a) =>
      a.type === "access_trash_with_virus" &&
      a.cardId === cardId &&
      a.sourceId === FREEDOM,
  );

/**
 * The Corp installs `installed` alone in a new remote; the Runner installs
 * `rig` in order and has `credits` when the run starts. Returns the state
 * at the Runner's action and the remote's id.
 */
function board(opts: {
  installed: string;
  deal: Deal;
  rig: readonly string[];
  credits: number;
  rezzed?: boolean;
}): { s: GameState; remote: ServerId } {
  let s = newGame(opts.deal);
  s = corpInstall(s, opts.installed, "new");
  if (opts.rezzed) s = rez(s, opts.installed);
  const remote = serverOf(s, opts.installed);
  s = toRunnerAction(endTurn(s));
  // Set directly once the rig is paid for: whether the Runner can pay the
  // trash cost is the one thing these tests vary, not how the credits came.
  s.runner.credits = 20;
  for (const id of opts.rig) s = runnerInstall(s, id);
  s.runner.credits = opts.credits;
  return { s, remote };
}

/** Run on `server` and access `cardId` there, without passing any window. */
function accessIn(s: GameState, server: ServerId, cardId: string): GameState {
  s = startRun(s, server, "breach", null);
  const accessed = applyAction(s, { type: "access_card", cardId });
  if (!accessed.ok) throw new Error(accessed.error);
  return accessed.state;
}

describe("Neutralize All Threats: the first card with a trash cost must be trashed by paying it, if able (CR 7.1.5d, 9.12.3b)", () => {
  it("a PAD Campaign the Runner can pay for is trashed by paying its trash cost: no Imp, no declining (CR 7.1.5d)", () => {
    const { s: start, remote } = board({
      installed: PAD,
      deal: { hq: ["pad-campaign"], grip: ["neutralize-all-threats", "imp"] },
      rig: [NAT, IMP],
      credits: 10,
    });
    let s = accessIn(start, remote, PAD);
    // While the access waits on the Runner, only the basic trash is offered.
    for (let i = 0; i < 5 && s.cards[PAD]!.zone !== "corp:archives"; i++) {
      expect(midAccessOffered(s)).toEqual([
        { type: "trash_accessed", cardId: PAD },
      ]);
      s = act(s, { type: "trash_accessed", cardId: PAD });
    }
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(10 - 4);
    expect(s.cards[IMP]!.virusCounters).toBe(2);
  });

  it("control: a second card with a trash cost accessed the same turn may be left or trashed with Imp (CR 7.1.5d, 'the first time each turn')", () => {
    const { s: start, remote } = board({
      installed: PAD,
      deal: {
        hq: ["pad-campaign", "pad-campaign"],
        grip: ["neutralize-all-threats", "imp"],
      },
      rig: [NAT, IMP],
      credits: 10,
    });
    let s = accessIn(start, remote, PAD);
    if (s.cards[PAD]!.zone !== "corp:archives") {
      s = act(s, { type: "trash_accessed", cardId: PAD });
    }
    s = toRunnerAction(s);
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "pad-campaign-2");
    const offered = midAccessOffered(s);
    expect(offered).toContainEqual({ type: "finish_access" });
    expect(offered).toContainEqual({
      type: "access_trash_with_virus",
      cardId: "pad-campaign-2",
    });
  });

  it("when the Runner cannot pay PAD Campaign's trash cost, they may leave it or use Imp (CR 7.1.5d, 9.12.3b)", () => {
    const { s: start, remote } = board({
      installed: PAD,
      deal: { hq: ["pad-campaign"], grip: ["neutralize-all-threats", "imp"] },
      rig: [NAT, IMP],
      credits: 3,
    });
    const s = accessIn(start, remote, PAD);
    const offered = midAccessOffered(s);
    expect(offered).toContainEqual({ type: "finish_access" });
    expect(offered).toContainEqual({
      type: "access_trash_with_virus",
      cardId: PAD,
    });
    const left = act(s, { type: "finish_access" });
    expect(left.cards[PAD]!.zone).toBe(start.cards[PAD]!.zone);
    expect(left.runner.credits).toBe(3);
  });
});

describe("Neutralize All Threats reveals the card it applies to (CR 7.1.5d, 7.1.2, 1.21.3)", () => {
  /** Access R&D's top card, a PAD Campaign, with 3 credits (it costs 4 to trash). */
  function accessRdPad(withNat: boolean): GameState {
    const grip = withNat ? ["neutralize-all-threats", "imp"] : ["imp"];
    const { s: start } = board({
      installed: "pad-campaign-1",
      // The first R&D card is drawn at the Corp's first turn (CR 5.6.2).
      deal: { hq: ["pad-campaign"], rd: ["hedge-fund", "pad-campaign"], grip },
      rig: withNat ? [NAT, IMP] : [IMP],
      credits: 3,
    });
    expect(start.corp.deck[0]).toBe("pad-campaign-2");
    return accessIn(start, "rd", "pad-campaign-2");
  }

  const padShownToCorp = (s: GameState) =>
    getPublicView(s, "corp").reveals.some((r) =>
      r.cards.some((c) => c.defId === "pad-campaign"),
    );

  it("a PAD Campaign accessed from R&D with Neutralize All Threats is revealed: the Corp's view shows it, though the Runner cannot pay to trash it (CR 7.1.5d, 1.21.3)", () => {
    let s = accessRdPad(true);
    expect(padShownToCorp(s)).toBe(true);
    s = act(s, { type: "finish_access" });
    expect(s.cards["pad-campaign-2"]!.zone).toBe("corp:rd");
    expect(padShownToCorp(s)).toBe(true);
  });

  it("control: without Neutralize All Threats the Corp's view does not show the PAD Campaign accessed from R&D (CR 7.1.2)", () => {
    const s = accessRdPad(false);
    expect(padShownToCorp(s)).toBe(false);
    expect(getPublicView(s, "corp").run?.accessingCardId ?? null).toBeNull();
  });
});

describe("Neutralize All Threats and an additional cost to trash (CR 9.12.3e, 1.16.10a, 7.1.5d)", () => {
  /** Daniela is rezzed: facedown, her additional cost is not active (CR 9.1.7). */
  function atDaniela(): { s: GameState; start: GameState } {
    const { s: start, remote } = board({
      installed: "daniela-jorge-inacio-1",
      deal: {
        hq: ["daniela-jorge-inacio"],
        grip: ["neutralize-all-threats", "imp", "sure-gamble", "sure-gamble"],
      },
      rig: [NAT, IMP],
      credits: 10,
      rezzed: true,
    });
    return {
      s: accessIn(start, remote, "daniela-jorge-inacio-1"),
      start,
    };
  }

  it("on Daniela Jorge Inácio only the basic trash (with its additional cost) or passing is offered, not Imp (CR 9.12.3e, 1.16.10a, 7.1.5d)", () => {
    const { s } = atDaniela();
    const offered = midAccessOffered(s);
    expect(offered).toContainEqual({
      type: "trash_accessed",
      cardId: "daniela-jorge-inacio-1",
    });
    expect(offered).toContainEqual({ type: "finish_access" });
    expect(offered.filter((a) => a.type === "access_trash_with_virus")).toEqual(
      [],
    );
    expect(offered).toHaveLength(2);
  });

  it("declining Daniela Jorge Inácio's additional cost leaves it installed and costs nothing (CR 1.16.10a, 9.12.3e)", () => {
    const { s, start } = atDaniela();
    const after = act(s, { type: "finish_access" });
    expect(after.cards["daniela-jorge-inacio-1"]!.zone).toBe(
      start.cards["daniela-jorge-inacio-1"]!.zone,
    );
    expect(after.runner.credits).toBe(10);
    expect(after.runner.hand).toEqual(start.runner.hand);
  });
});

describe("Neutralize All Threats and Freedom Khumalo's trash ability (CR 7.1.5d)", () => {
  /** Freedom Khumalo with Cache's 3 virus counters accesses a PAD Campaign (rez cost 2). */
  function atPad(withNat: boolean, credits: number): GameState {
    const { s, remote } = board({
      installed: PAD,
      deal: {
        hq: ["pad-campaign"],
        grip: withNat ? ["neutralize-all-threats", "cache"] : ["cache"],
        runnerIdentity: "freedom-khumalo-crypto-anarchist",
      },
      rig: withNat ? [NAT, CACHE] : [CACHE],
      credits,
    });
    expect(s.cards[CACHE]!.virusCounters).toBe(3);
    return accessIn(s, remote, PAD);
  }

  it("Freedom Khumalo is not offered while the Runner can pay PAD Campaign's trash cost; the basic trash is (CR 7.1.5d)", () => {
    let s = atPad(true, 10);
    for (let i = 0; i < 5 && s.cards[PAD]!.zone !== "corp:archives"; i++) {
      expect(freedomOffered(s, PAD)).toBe(false);
      s = act(s, { type: "trash_accessed", cardId: PAD });
    }
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(10 - 4);
    expect(s.cards[CACHE]!.virusCounters).toBe(3);
  });

  it.skip("control: without Neutralize All Threats Freedom Khumalo may spend 2 of Cache's virus counters to trash the PAD Campaign (CR 1.16.1, 7.1.4) (filed, cut C)", () => {
    const s = atPad(false, 10);
    expect(
      freedomOffered(s, PAD),
      "Freedom Khumalo's trash offered, paid with Cache's counters",
    ).toBe(true);
    const after = act(s, {
      type: "access_trash_with_virus",
      cardId: PAD,
      sourceId: FREEDOM,
    });
    expect(after.cards[PAD]!.zone).toBe("corp:archives");
    expect(after.cards[CACHE]!.virusCounters).toBe(1);
    expect(after.runner.credits).toBe(10);
  });

  it.skip("with Neutralize All Threats and no credits to pay the trash cost, Freedom Khumalo is offered (CR 7.1.5d) (filed, cut C)", () => {
    const s = atPad(true, 3);
    expect(
      freedomOffered(s, PAD),
      "Freedom Khumalo's trash offered, paid with Cache's counters",
    ).toBe(true);
  });
});
