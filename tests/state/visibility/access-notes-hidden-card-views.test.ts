/**
 * What a card notes about an access tells a seat nothing about a card that
 * seat may not see.
 *
 * Each of these cards keeps track of the cards the Runner accesses:
 * - Neutralize All Threats: "The first time each turn you access a card
 *   with a trash cost, reveal it. You must trash that card by paying its
 *   trash cost, if able. Whenever you breach HQ, access 1 additional card."
 * - Edward Kim: Humanity's Hammer: "Trash the first operation you access
 *   each turn at no cost."
 * - Credit Crash: "Make a run. Trash the first non-agenda card you access
 *   during this run at no cost. The Corp can spend credits equal to the rez
 *   or play cost of the accessed card to prevent this trash."
 * - Hudson 1.0: "[subroutine] The Runner cannot access more than 1 card
 *   during this run."
 * What they reveal or trash becomes open information (CR 1.21.3; a card
 * the Runner saw is trashed faceup, CR 4.4.6b). What they do not reveal
 * stays hidden: the top of R&D from the Corp (CR 7.1.2) and a spectator,
 * a card in HQ or a facedown installed card from a spectator (CR 10.2.2a,
 * 4.6.3, 10.2.3a). CR 10.2.2b: "A player cannot learn hidden information
 * without the aid of a game effect, rule, or another player verbally
 * communicating the information."
 *
 * And the Runner: a card that moves from one zone to another is a new
 * object (CR 1.12.1), and a card that moves to a hidden or secret location
 * is a new object (CR 1.12.3). Once an HQ card the Runner accessed is
 * installed facedown, nothing in the Runner's view links it to the card
 * the Runner saw (CR 10.2.2a, 10.2.2b).
 *
 * Form: two games that differ only in the definition of one hidden card,
 * given the same id (`hidden-card`) in each, stepped the same way; the seat
 * that may not see it gets identical views at every stop. Each comparison
 * has a control showing the card's note is in play.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  HQ_RANDOM_CANDIDATE,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  corpInstall,
  newGame,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";

interface Setup {
  /** The hidden card's definition (as `hidden-card`). */
  hidden: string;
  /** Where it starts: on top of R&D, in HQ, or installed facedown in a new remote. */
  where: "rd" | "hq" | "remote";
  /** Cards the Runner installs from the grip on their first turn. */
  rig?: readonly string[];
  /** Cards in the grip that stay there (events to play). */
  grip?: readonly string[];
  /** The Corp's ice, installed protecting the server named. */
  ice?: { defId: string; server: ServerId };
  runnerIdentity?: string;
}

/** The Runner's first action after setting up `setup` by legal moves. */
function build(setup: Setup): { s: GameState; remote?: ServerId } {
  const deal: Deal = {
    grip: [...(setup.rig ?? []), ...(setup.grip ?? [])],
    hq: setup.ice ? [setup.ice.defId] : [],
    runnerIdentity: setup.runnerIdentity,
  };
  let s = newGame(deal);
  if (setup.where === "rd") {
    putCard(s, setup.hidden, "corp:rd", { id: HIDDEN, index: 0 });
  } else {
    putCard(s, setup.hidden, "corp:hq", { id: HIDDEN });
  }
  if (setup.ice) {
    s = corpInstall(s, `${setup.ice.defId}-1`, { ice: setup.ice.server });
  }
  let remote: ServerId | undefined;
  if (setup.where === "remote") {
    s = corpInstall(s, HIDDEN, "new");
    remote = serverOf(s, HIDDEN);
  }
  s = toRunnerAction(s);
  for (const defId of setup.rig ?? []) s = runnerInstall(s, `${defId}-1`);
  return { s: toRunnerAction(s), remote };
}

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

interface WalkOptions {
  /** Choice options to answer with, by id, in preference order (either player). */
  answers?: readonly string[];
  /** Ice the Corp rezzes when it may. */
  rez?: readonly string[];
  viewers: readonly Viewer[];
  /** Stop early, at the first stop where this holds. */
  stopWhen?: (s: GameState) => boolean;
}

/**
 * Take `first` (the run action or the event that makes the run) and walk
 * the run passively to its end, recording each viewer's view at every
 * stop: no jack out, breach, every window passed, no subroutine broken,
 * the HQ draw falls on `hidden-card` (`accessFromHq`) while it is in HQ,
 * no mid-access ability used, and the choices answered from `answers`.
 */
function walk(
  s: GameState,
  first: Action,
  options: WalkOptions,
): { views: Record<Viewer, PublicView[]>; end: GameState } {
  const views = Object.fromEntries(
    options.viewers.map((v) => [v, []]),
  ) as unknown as Record<Viewer, PublicView[]>;
  const record = (x: GameState) => {
    for (const v of options.viewers) views[v].push(getPublicView(x, v));
  };
  s = hostStep(s, first);
  record(s);
  for (let i = 0; i < 80; i++) {
    if (options.stopWhen?.(s)) return { views, end: s };
    if (!s.run && s.timingKey === "runner.takeAction") break;
    const legal = legalActions(s);
    const listed = (a: Action) =>
      legal.find((x) => JSON.stringify(x) === JSON.stringify(a));
    const answer = (options.answers ?? [])
      .map((id) => listed({ type: "choose_option", optionId: id }))
      .find(Boolean);
    const rez = legal.find(
      (a) => a.type === "rez_ice" && (options.rez ?? []).includes(a.cardId),
    );
    const random = legal.find(
      (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
    );
    if (
      random &&
      s.cards[HIDDEN]?.zone === "corp:hq" &&
      !s.run?.accessedCardIds.includes(HIDDEN)
    ) {
      s = accessFromHq(s, HIDDEN);
    } else {
      const next =
        answer ??
        rez ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "choose_option") ??
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) {
        throw new Error(
          `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
        );
      }
      s = hostStep(s, next);
    }
    record(s);
  }
  if (s.run) throw new Error(`the run did not end (at ${s.timingKey})`);
  return { views, end: s };
}

const RUN_RD: Action = { type: "basic_run", serverId: "rd" };
const RUN_HQ: Action = { type: "basic_run", serverId: "hq" };

/** Titles the viewer saw revealed so far. */
const revealedTitles = (s: GameState, viewer: Viewer) =>
  getPublicView(s, viewer).reveals.flatMap((r) => r.cards.map((c) => c.title));

describe("Neutralize All Threats notes nothing about a card it does not reveal (CR 10.2.2a, 10.2.2b)", () => {
  const NAT = ["neutralize-all-threats"];

  it("control: the first card with a trash cost the Runner accesses is revealed to the Corp and trashed by paying its trash cost (Neutralize All Threats)", () => {
    const { s } = build({ hidden: "pad-campaign", where: "rd", rig: NAT });
    const credits = s.runner.credits;
    const { end } = walk(s, RUN_RD, { viewers: [] });
    expect(revealedTitles(end, "corp")).toContain("PAD Campaign");
    expect(end.cards[HIDDEN]?.zone).toBe("corp:archives");
    expect(end.runner.credits).toBe(credits - 4);
  });

  for (const viewer of ["corp", "spectator"] as const) {
    it(`the top of R&D: the ${viewer} sees the same run whichever card with no trash cost the Runner accessed (CR 7.1.2, 10.2.2b)`, () => {
      const ops = walk(
        build({ hidden: "hedge-fund", where: "rd", rig: NAT }).s,
        RUN_RD,
        { viewers: [viewer] },
      );
      const ice = walk(
        build({ hidden: "ice-wall", where: "rd", rig: NAT }).s,
        RUN_RD,
        { viewers: [viewer] },
      );
      expect(revealedTitles(ops.end, viewer)).toEqual([]);
      expect(ops.views[viewer]).toEqual(ice.views[viewer]);
    });
  }

  it("control: on a breach of HQ the Runner accesses 2 cards, which the Corp may look at (CR 7.1.2) and a spectator may not (Neutralize All Threats)", () => {
    const { s } = build({ hidden: "hedge-fund", where: "hq", rig: NAT });
    const { views } = walk(s, RUN_HQ, { viewers: ["runner"] });
    const last = views.runner.filter((v) => v.run).at(-1);
    expect(last?.run?.accessedCardIds.length).toBe(2);
    // The same game, stopped once the second card is being accessed.
    const { end } = walk(s, RUN_HQ, {
      viewers: [],
      stopWhen: (x) => x.run?.accessedCardIds.length === 2,
    });
    const corpSees = engineIdView(end, "corp").run?.accessedCardIds;
    expect(corpSees).toContain(HIDDEN);
    expect(corpSees).not.toContain(null);
    expect(engineIdView(end, "spectator").run?.accessedCardIds).toEqual([
      null,
      null,
    ]);
  });

  it("a breach of HQ: a spectator sees the same run whichever operation with no trash cost the Runner accessed (CR 10.2.2a, 10.2.3a)", () => {
    const hedge = walk(
      build({ hidden: "hedge-fund", where: "hq", rig: NAT }).s,
      RUN_HQ,
      { viewers: ["spectator"] },
    );
    const beanstalk = walk(
      build({ hidden: "beanstalk-royalties", where: "hq", rig: NAT }).s,
      RUN_HQ,
      { viewers: ["spectator"] },
    );
    expect(hedge.views.spectator).toEqual(beanstalk.views.spectator);
  });
});

describe("Edward Kim notes nothing about a card that is not an operation (CR 10.2.2a, 10.2.2b)", () => {
  const EDWARD = "edward-kim-humanitys-hammer";

  it("control: the first operation the Runner accesses is trashed at no cost, faceup in Archives (Edward Kim, CR 4.4.6b)", () => {
    const { s } = build({
      hidden: "hedge-fund",
      where: "rd",
      runnerIdentity: EDWARD,
    });
    const credits = s.runner.credits;
    const { end } = walk(s, RUN_RD, { viewers: [] });
    expect(end.cards[HIDDEN]?.zone).toBe("corp:archives");
    expect(engineIdView(end, "spectator").self.discardPile).toContain(HIDDEN);
    expect(end.runner.credits).toBe(credits);
  });

  for (const viewer of ["corp", "spectator"] as const) {
    it(`the top of R&D: the ${viewer} sees the same run whichever card that is not an operation the Runner accessed and left (CR 7.1.2, 10.2.2b)`, () => {
      const ice = walk(
        build({ hidden: "ice-wall", where: "rd", runnerIdentity: EDWARD }).s,
        RUN_RD,
        { viewers: [viewer] },
      );
      const asset = walk(
        build({ hidden: "pad-campaign", where: "rd", runnerIdentity: EDWARD })
          .s,
        RUN_RD,
        { viewers: [viewer] },
      );
      expect(ice.end.cards[HIDDEN]?.zone).toBe("corp:rd");
      expect(ice.views[viewer]).toEqual(asset.views[viewer]);
    });
  }

  it("after the Runner accesses an HQ card that the Corp then installs facedown, no ref the Runner saw for it is in the Runner's view (CR 1.12.1, 1.12.3, 10.2.2b)", () => {
    const { s } = build({
      hidden: "pad-campaign",
      where: "hq",
      runnerIdentity: EDWARD,
    });
    // The refs the Runner's view gave the accessed card during the run.
    const { views, end } = walk(s, RUN_HQ, { viewers: ["runner"] });
    const seen = new Set(
      views.runner.flatMap((v) => v.run?.accessedCardIds ?? []),
    );
    seen.delete(null);
    expect(seen.size).toBeGreaterThan(0);
    // The Corp installs it facedown in a new remote on its next turn.
    let x = toCorpAction(end);
    x = corpInstall(x, HIDDEN, "new");
    const remote = serverOf(x, HIDDEN);
    const after = getPublicView(x, "runner");
    const installedRef = after.servers.find((v) => v.id === remote)?.root[0]
      ?.id;
    expect(
      engineIdView(x, "runner").servers.find((v) => v.id === remote)?.root[0]
        ?.id,
    ).toBe(HIDDEN);
    const text = JSON.stringify(after);
    for (const ref of seen) expect(text).not.toContain(ref as string);
    // Control: a ref does stay the same while the card stays where the
    // Runner can follow it (CR 1.12.4), so a link would show here.
    const later = getPublicView(toRunnerAction(x), "runner");
    expect(later.servers.find((v) => v.id === remote)?.root[0]?.id).toBe(
      installedRef,
    );
  });
});

describe("Credit Crash notes nothing about a facedown card the Corp kept (CR 4.6.3, 10.2.2a)", () => {
  const CRASH = "credit-crash";
  const playCrash = (remote: ServerId): Action => ({
    type: "play_event",
    cardId: `${CRASH}-1`,
    serverId: remote,
  });

  it("control: when the Corp does not pay, the facedown card the Runner accesses is trashed at no cost (Credit Crash)", () => {
    const { s, remote } = build({
      hidden: "pad-campaign",
      where: "remote",
      grip: [CRASH],
    });
    const { end } = walk(s, playCrash(remote!), {
      answers: ["unless-instruction"],
      viewers: [],
    });
    expect(end.cards[HIDDEN]?.zone).toBe("corp:archives");
  });

  it("a spectator sees the same run whichever facedown asset with the same rez cost the Corp paid to keep (CR 4.6.3, 10.2.3a)", () => {
    const run = (hidden: string) => {
      const { s, remote } = build({ hidden, where: "remote", grip: [CRASH] });
      const corpCredits = s.corp.credits;
      const out = walk(s, playCrash(remote!), {
        answers: ["unless-pay"],
        viewers: ["spectator"],
      });
      // The Corp paid the rez cost, 2 for each asset, and kept it.
      expect(out.end.cards[HIDDEN]?.zone).toMatch(/^server:.+:root$/);
      expect(out.end.corp.credits).toBe(corpCredits - 2);
      return out.views.spectator;
    };
    expect(run("pad-campaign")).toEqual(run("marilyn-campaign"));
  });
});

describe("Hudson 1.0 notes nothing about the card the Runner accessed (CR 7.1.2, 10.2.2b)", () => {
  const HUDSON = { defId: "hudson-1-0", server: "rd" as ServerId };
  const EYE = "the-makers-eye";
  const playEye: Action = {
    type: "play_event",
    cardId: `${EYE}-1`,
    serverId: "rd",
  };

  it("control: with Hudson 1.0's subroutines resolved, The Maker's Eye accesses 1 card from R&D, not 3", () => {
    const accessed = (rez: readonly string[]) => {
      const { s } = build({
        hidden: "hedge-fund",
        where: "rd",
        grip: [EYE],
        ice: HUDSON,
      });
      const { views } = walk(s, playEye, { rez, viewers: ["runner"] });
      return views.runner.filter((v) => v.run).at(-1)?.run?.accessedCardIds
        .length;
    };
    expect(accessed(["hudson-1-0-1"])).toBe(1);
    expect(accessed([])).toBe(3);
  });

  for (const viewer of ["corp", "spectator"] as const) {
    it(`the ${viewer} sees the same run under Hudson 1.0 whichever card the Runner accessed from R&D (CR 7.1.2, 10.2.2b)`, () => {
      const run = (hidden: string) =>
        walk(
          build({ hidden, where: "rd", grip: [EYE], ice: HUDSON }).s,
          playEye,
          { rez: ["hudson-1-0-1"], viewers: [viewer] },
        ).views[viewer];
      expect(run("hedge-fund")).toEqual(run("ice-wall"));
    });
  }
});
