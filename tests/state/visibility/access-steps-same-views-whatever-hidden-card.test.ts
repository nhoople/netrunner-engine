/**
 * The steps an access goes through, and where the game stops for the
 * Runner, do not tell a seat that may not see the accessed card whether it
 * is an agenda or has a trash cost.
 *
 * CR 7.2: an access is the same four steps for every card: the card is
 * accessed (7.2.1), the Runner may use one mid-access ability such as the
 * basic trash ability (7.2.2), an agenda is stolen (7.2.3), the access is
 * complete (7.2.4). CR 7.1.5a: "If a card does not have a trash cost, the
 * Runner cannot pay its trash cost". Those differences are the Runner's to
 * see: CR 7.1.2, "While the Runner is accessing a card, the Runner is
 * allowed to look at that card ... the Corp is allowed to look at it as
 * well, except when the card is being accessed from R&D."
 *
 * Who may not see the card: the top of R&D, the Corp (CR 7.1.2) and a
 * spectator; a card in HQ, a spectator (CR 10.2.2a: "cards in HQ or R&D"
 * are hidden information); a facedown installed card, a spectator
 * (CR 10.2.2a "facedown cards in play", CR 4.6.3). A spectator sees open
 * information only (CR 10.2.3a). CR 10.2.2b: "A player cannot learn hidden
 * information without the aid of a game effect, rule, or another player
 * verbally communicating the information."
 *
 * Aeneas Informant: "Whenever you access a card with a trash cost not in
 * Archives and do not trash it, you may reveal it and gain 1[credit]."
 * Until the Runner reveals it, the card stays hidden from whoever may not
 * see it.
 *
 * Form: games that differ only in the definition of one card, given the
 * same id (`hidden-card`) in each, stepped the same way; the seat that may
 * not see it gets identical views at every stop. The comparison runs up to
 * and including the Runner's mid-access stop when one card is an agenda
 * (its steal, CR 7.2.3, makes it open information in the score area), and
 * to the end of the run otherwise.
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
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
/** An agenda (CR 7.2.3). */
const AGENDA = "hostile-takeover";
/** An asset: it has a trash cost (trash cost 4, CR 7.1.5a). */
const TRASHABLE = "pad-campaign";
/** An operation with no trash cost (CR 7.1.5a). */
const NEITHER = "hedge-fund";

type Where = "rd" | "hq" | "remote";

/** The Runner's first action with `defId` (as `hidden-card`) `where`, and `rig` installed. */
function build(
  defId: string,
  where: Where,
  rig: readonly string[] = [],
): { s: GameState; server: ServerId } {
  let s = newGame({ grip: rig });
  let server: ServerId = where === "remote" ? "hq" : where;
  if (where === "rd") {
    putCard(s, defId, "corp:rd", { id: HIDDEN, index: 0 });
  } else {
    putCard(s, defId, "corp:hq", { id: HIDDEN });
  }
  if (where === "remote") {
    s = corpInstall(s, HIDDEN, "new");
    server = serverOf(s, HIDDEN);
  }
  s = toRunnerAction(s);
  for (const defId of rig) s = runnerInstall(s, `${defId}-1`);
  return { s: toRunnerAction(s), server };
}

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

interface WalkOptions {
  /** Stop at the Runner's mid-access stop (CR 7.2.2), before they act there. */
  untilMidAccess?: boolean;
  /** Runner choice options to answer with, by id, in preference order. */
  answers?: readonly string[];
}

/**
 * Run on `server` and walk the run passively, recording `viewer`'s view at
 * every stop: no jack out, breach, every window passed, the HQ draw falls
 * on `hidden-card` (`accessFromHq`), and at the mid-access stop the Runner
 * uses no mid-access ability (`finish_access`). Returns the views and the
 * state where the walk stopped.
 */
function walk(
  start: { s: GameState; server: ServerId },
  viewer: Viewer,
  options: WalkOptions = {},
): { views: PublicView[]; end: GameState } {
  let s = hostStep(start.s, { type: "basic_run", serverId: start.server });
  const views = [getPublicView(s, viewer)];
  for (let i = 0; i < 60; i++) {
    if (!s.run && s.timingKey === "runner.takeAction") break;
    if (options.untilMidAccess && s.timingKey === "access.midAccess") break;
    const legal = legalActions(s);
    const answer = (options.answers ?? []).find((id) =>
      legal.some((a) => a.type === "choose_option" && a.optionId === id),
    );
    if (
      legal.some(
        (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
      )
    ) {
      s = accessFromHq(s, HIDDEN);
    } else {
      const next: Action | undefined = answer
        ? { type: "choose_option", optionId: answer }
        : (legal.find((a) => a.type === "continue_run") ??
          legal.find(
            (a) => a.type === "choose_option" && a.optionId === "breach",
          ) ??
          legal.find((a) => a.type === "access_card") ??
          legal.find((a) => a.type === "finish_access") ??
          legal.find((a) => a.type === "finish_breach") ??
          legal.find((a) => a.type === "pass_window"));
      if (!next) {
        throw new Error(
          `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
        );
      }
      s = hostStep(s, next);
    }
    views.push(getPublicView(s, viewer));
  }
  return { views, end: s };
}

/** The Runner's actions at the mid-access stop, by type. */
function midAccessActions(defId: string, where: Where): string[] {
  const { end } = walk(build(defId, where), "runner", {
    untilMidAccess: true,
  });
  expect(end.timingKey).toBe("access.midAccess");
  return legalActions(end).map((a) => a.type);
}

describe("The steps of an access do not tell a seat that may not see the card what it is (CR 7.2, 10.2.2a, 10.2.2b)", () => {
  it("control: at the mid-access stop the Runner, who sees the card, has a steal for the agenda, the basic trash ability for the asset, and neither for the operation (CR 7.1.5a, 7.2.3)", () => {
    const agenda = midAccessActions(AGENDA, "rd");
    const trashable = midAccessActions(TRASHABLE, "rd");
    const neither = midAccessActions(NEITHER, "rd");
    expect(agenda).toContain("steal_agenda");
    expect(trashable).toContain("trash_accessed");
    expect(trashable).not.toContain("steal_agenda");
    expect(neither).not.toContain("trash_accessed");
    expect(neither).not.toContain("steal_agenda");
  });

  it("control: the Runner's view names the R&D card it is accessing; the Corp's and a spectator's do not (CR 7.1.2)", () => {
    const { end } = walk(build(TRASHABLE, "rd"), "runner", {
      untilMidAccess: true,
    });
    expect(engineIdView(end, "runner").run?.accessingCardId).toBe(HIDDEN);
    expect(engineIdView(end, "corp").run?.accessingCardId).toBeNull();
    expect(engineIdView(end, "spectator").run?.accessingCardId).toBeNull();
  });

  for (const viewer of ["corp", "spectator"] as const) {
    it(`the top of R&D: the ${viewer} sees the same steps up to the Runner's mid-access choice whether the card is an agenda, has a trash cost, or neither (CR 7.1.2, 10.2.2b)`, () => {
      const until = { untilMidAccess: true };
      const agenda = walk(build(AGENDA, "rd"), viewer, until).views;
      const trashable = walk(build(TRASHABLE, "rd"), viewer, until).views;
      const neither = walk(build(NEITHER, "rd"), viewer, until).views;
      expect(trashable).toEqual(agenda);
      expect(neither).toEqual(agenda);
    });

    it(`the top of R&D: the ${viewer} sees the same run to its end whether the card the Runner leaves has a trash cost or not (CR 7.1.5a, 10.2.2b)`, () => {
      const trashable = walk(build(TRASHABLE, "rd"), viewer).views;
      const neither = walk(build(NEITHER, "rd"), viewer).views;
      expect(trashable).toEqual(neither);
    });
  }

  it("control: an HQ card being accessed is named in the Corp's view (CR 7.1.2) and not in a spectator's (CR 10.2.3a)", () => {
    const { end } = walk(build(TRASHABLE, "hq"), "runner", {
      untilMidAccess: true,
    });
    expect(engineIdView(end, "runner").run?.accessingCardId).toBe(HIDDEN);
    expect(engineIdView(end, "corp").run?.accessingCardId).toBe(HIDDEN);
    expect(engineIdView(end, "spectator").run?.accessingCardId).toBeNull();
  });

  it("a card in HQ: a spectator sees the same steps up to the Runner's mid-access choice whether the card is an agenda, has a trash cost, or neither (CR 10.2.2a, 10.2.3a)", () => {
    const until = { untilMidAccess: true };
    const agenda = walk(build(AGENDA, "hq"), "spectator", until).views;
    const trashable = walk(build(TRASHABLE, "hq"), "spectator", until).views;
    const neither = walk(build(NEITHER, "hq"), "spectator", until).views;
    expect(trashable).toEqual(agenda);
    expect(neither).toEqual(agenda);
  });

  it("a card in HQ: a spectator sees the same run to its end whether the card the Runner leaves has a trash cost or not (CR 10.2.2a, 10.2.3a)", () => {
    const trashable = walk(build(TRASHABLE, "hq"), "spectator").views;
    const neither = walk(build(NEITHER, "hq"), "spectator").views;
    expect(trashable).toEqual(neither);
  });

  it("control: the facedown card in a remote's root is named to the Corp, who controls it, and not to a spectator (CR 4.6.3)", () => {
    const rootTitle = (defId: string, viewer: Viewer) => {
      const { s, server } = build(defId, "remote");
      const root = getPublicView(s, viewer).servers.find(
        (x) => x.id === server,
      )?.root;
      return root?.map((c) => c.title);
    };
    expect(rootTitle(AGENDA, "corp")).toEqual(["Hostile Takeover"]);
    expect(rootTitle(TRASHABLE, "corp")).toEqual(["PAD Campaign"]);
    expect(rootTitle(AGENDA, "spectator")).toEqual([null]);
  });

  it("a facedown card in a remote: a spectator sees the same steps up to the Runner's mid-access choice whether it is an agenda or has a trash cost (CR 4.6.3, 10.2.2a)", () => {
    const until = { untilMidAccess: true };
    const agenda = walk(build(AGENDA, "remote"), "spectator", until).views;
    const trashable = walk(
      build(TRASHABLE, "remote"),
      "spectator",
      until,
    ).views;
    expect(agenda.length).toBeGreaterThan(1);
    expect(trashable).toEqual(agenda);
  });
});

describe("Aeneas Informant's question tells the other seats nothing about the accessed card (CR 10.2.2b)", () => {
  const AENEAS = "aeneas-informant";
  /** Another asset with a different trash cost (3) and title. */
  const OTHER_TRASHABLE = "adonis-campaign";

  it("control: when the Runner accepts, the card is revealed to the Corp and the Runner gains 1 credit (Aeneas Informant, CR 1.21.3)", () => {
    const start = build(TRASHABLE, "rd", [AENEAS]);
    const credits = start.s.runner.credits;
    const { end } = walk(start, "runner", { answers: ["accept"] });
    expect(
      getPublicView(end, "corp").reveals.flatMap((r) =>
        r.cards.map((c) => c.title),
      ),
    ).toContain("PAD Campaign");
    expect(end.runner.credits).toBe(credits + 1);
  });

  for (const viewer of ["corp", "spectator"] as const) {
    it(`the ${viewer} sees the same run whichever card with a trash cost the Runner accessed on R&D, left, and declined to reveal (Aeneas Informant, CR 7.1.2, 10.2.2b)`, () => {
      const decline = { answers: ["decline"] };
      const pad = walk(build(TRASHABLE, "rd", [AENEAS]), viewer, decline);
      const adonis = walk(
        build(OTHER_TRASHABLE, "rd", [AENEAS]),
        viewer,
        decline,
      );
      expect(pad.views).toEqual(adonis.views);
    });
  }
});
