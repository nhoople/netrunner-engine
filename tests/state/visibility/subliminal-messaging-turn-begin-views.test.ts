/**
 * Subliminal Messaging: "When your turn begins, if this card is in Archives
 * and the Runner did not initiate any runs during their last turn, you may
 * reveal this card and add it to HQ."
 *
 * A card the Corp discards from HQ is not visible to the Runner, so it goes
 * to Archives facedown (CR 4.4.6b), where only the Corp may look at it
 * (CR 4.4.6c, 10.2.2a). The Corp's turn begins (CR 5.6.1d) before its
 * mandatory draw (CR 5.6.1e; 11.2: "The Corp's turn begins. The Corp draws
 * 1 card."), and the draw is one card whatever the Corp decides. Until the
 * Corp reveals the card (CR 1.21.3), the Runner and a spectator may not
 * learn that the facedown card is a Subliminal Messaging (CR 10.2.2b,
 * 10.2.3a): their views are the same as when it is another card (Hedge Fund
 * here).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { act, endTurn, newGame, passRun } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

type Facedown = "subliminal-messaging" | "hedge-fund";
type Answer = "accept" | "decline";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

/**
 * The Corp holds four Hedge Funds, its starting card and `arch-x` (the card
 * under test, added last) at its first action; it takes credits with its
 * clicks and discards down to five at the end of the turn, `arch-x` first
 * (CR 5.6.3a), so `arch-x` goes to Archives facedown. Play goes on to the
 * Runner's first action.
 */
function discardedFacedown(defId: Facedown): GameState {
  let s = newGame({
    hq: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
  });
  putCard(s, defId, "corp:hq", { id: "arch-x" });
  s = endTurn(s);
  const corpView = engineIdView(s, "corp");
  if (!corpView.self.discardPile.includes("arch-x")) {
    throw new Error("arch-x was not discarded to Archives");
  }
  return s;
}

interface Walk {
  /** Each viewer's view at every stop, from the Runner's last action to the Corp's first. */
  views: Record<Viewer, unknown[]>;
  steps: string[];
  /** The state where the Corp is offered to reveal Subliminal Messaging, if it was. */
  atOffer: GameState | null;
  /** The state at the Corp's first action of the turn. */
  end: GameState;
}

/** The Corp's option that reveals Subliminal Messaging and adds it to HQ, as the Corp sees it. */
function revealOption(s: GameState): string | undefined {
  const choice = engineIdView(s, "corp").pendingChoice;
  if (choice?.chooser !== "corp") return undefined;
  return choice.options.find((o) => o.label.includes("Subliminal Messaging"))
    ?.id;
}

/**
 * From the Runner's action, the Runner takes a credit with each click, both
 * players pass every window, and the Corp answers a turn-begin question:
 * with one option, it takes it; offered the reveal, it accepts or declines
 * by `answer`. Records every view at each stop until the Corp's first
 * action.
 */
function walkToCorpAction(s: GameState, answer: Answer): Walk {
  const walk: Walk = {
    views: { corp: [], runner: [], spectator: [] },
    steps: [],
    atOffer: null,
    end: s,
  };
  for (let i = 0; i < 100; i++) {
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      walk.views[viewer].push(getPublicView(s, viewer));
    }
    walk.steps.push(s.timingKey);
    if (
      s.activeSide === "corp" &&
      s.timingKey === "corp.takeAction" &&
      !s.pendingChoice
    ) {
      walk.end = s;
      return walk;
    }
    const choice = s.pendingChoice;
    if (choice) {
      const reveal = revealOption(s);
      if (reveal && !walk.atOffer) walk.atOffer = s;
      let optionId: string | undefined;
      if (reveal) {
        optionId =
          answer === "accept"
            ? reveal
            : choice.options.find((o) => o.id !== reveal)?.id;
      } else if (choice.options.length === 1) {
        optionId = choice.options[0]!.id;
      }
      if (!optionId) {
        throw new Error(
          `a choice opened at ${s.timingKey}: ${choice.options.map((o) => o.id).join(", ")}`,
        );
      }
      s = step(s, { type: "choose_option", optionId });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
  }
  throw new Error("the Corp's action was not reached");
}

function counts(s: GameState) {
  const corp = engineIdView(s, "corp").self;
  return { hq: corp.handCount, rd: corp.deckCount };
}

describe("Subliminal Messaging facedown in Archives at the start of the Corp's turn (CR 5.6.1d, 10.2.2a)", () => {
  it("after a Runner turn with no runs, the Corp is offered to reveal it and add it to HQ, and accepting does", () => {
    const walk = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "accept",
    );
    expect(walk.atOffer).not.toBeNull();
    expect(engineIdView(walk.end, "corp").self.hand).toContain("arch-x");
    expect(engineIdView(walk.end, "corp").self.discardPile).not.toContain(
      "arch-x",
    );
  });

  it("control: after a Runner turn with a run, the Corp is not offered it and it stays in Archives", () => {
    let s = discardedFacedown("subliminal-messaging");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = passRun(s);
    if (s.pendingChoice?.options.length === 1) {
      // The Runner breaches R&D, its only option.
      s = step(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
      s = passRun(s);
    }
    expect(s.run).toBeNull();
    const walk = walkToCorpAction(s, "accept");
    expect(walk.atOffer).toBeNull();
    expect(engineIdView(walk.end, "corp").self.discardPile).toContain("arch-x");
  });

  it("while the Corp weighs the offer, the Runner's view at every stop is the same as when the facedown card is Hedge Fund (CR 10.2.2a, 10.2.2b)", () => {
    const messaging = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "decline",
    );
    const other = walkToCorpAction(discardedFacedown("hedge-fund"), "decline");
    expect(messaging.atOffer).not.toBeNull();
    expect(messaging.views.runner).toEqual(other.views.runner);
  });

  it("while the Corp weighs the offer, a spectator's view at every stop is the same as when the facedown card is Hedge Fund (CR 10.2.3a)", () => {
    const messaging = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "decline",
    );
    const other = walkToCorpAction(discardedFacedown("hedge-fund"), "decline");
    expect(messaging.atOffer).not.toBeNull();
    expect(messaging.views.spectator).toEqual(other.views.spectator);
  });

  it("the turn's steps are the same as when the facedown card is Hedge Fund, so no extra step tells the Runner (CR 10.2.2b)", () => {
    const messaging = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "decline",
    );
    const other = walkToCorpAction(discardedFacedown("hedge-fund"), "decline");
    expect(messaging.atOffer).not.toBeNull();
    expect(messaging.steps).toEqual(other.steps);
  });

  it("control: the Corp's view at the offer differs from its view of the same stop with Hedge Fund (CR 4.4.6c)", () => {
    const messaging = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "decline",
    );
    const other = walkToCorpAction(discardedFacedown("hedge-fund"), "decline");
    expect(messaging.views.corp).not.toEqual(other.views.corp);
  });

  it("declining, the Corp draws exactly one card for its mandatory draw (CR 5.6.1e)", () => {
    const walk = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "decline",
    );
    const before = counts(walk.atOffer!);
    expect(counts(walk.end)).toEqual({ hq: before.hq + 1, rd: before.rd - 1 });
  });

  it("accepting, the Corp adds it to HQ and draws exactly one card for its mandatory draw (CR 5.6.1e)", () => {
    const walk = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "accept",
    );
    const before = counts(walk.atOffer!);
    expect(counts(walk.end)).toEqual({ hq: before.hq + 2, rd: before.rd - 1 });
  });

  it("once the Corp reveals it, the Runner sees it (CR 1.21.3)", () => {
    const walk = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "accept",
    );
    const titles = getPublicView(walk.end, "runner").reveals.flatMap((r) =>
      r.cards.map((c) => c.title),
    );
    expect(titles).toContain("Subliminal Messaging");
  });

  it("control: before the Corp reveals it, the Runner has seen no reveal of it", () => {
    const walk = walkToCorpAction(
      discardedFacedown("subliminal-messaging"),
      "accept",
    );
    const titles = getPublicView(walk.atOffer!, "runner").reveals.flatMap((r) =>
      r.cards.map((c) => c.title),
    );
    expect(titles).not.toContain("Subliminal Messaging");
  });
});
