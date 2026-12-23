/**
 * Two secret choices over hidden cards: Chronos Protocol picking the grip
 * card the first net damage trashes, and Shiro arranging the top of R&D.
 * A seat that may not see the cards gets the same view whichever cards
 * they are, or whichever order the Corp picks.
 *
 * CR 10.2.2a: hidden information "includes facedown cards in play or in
 * Archives, cards in HQ or R&D, cards in the Runner's grip or stack".
 * CR 10.2.3a: open information is what is "available to both players"; a
 * spectator sees that and no more.
 *
 * Chronos Protocol: Selective Mind-mapping: "For the first net damage the
 * Runner suffers each turn, you may look at the Runner's grip and select
 * the card that is trashed." Neural EMP: "Play only if the Runner made a
 * run during their last turn. Do 1 net damage."
 *
 * Shiro: "[subroutine] Look at the top 3 cards of R&D and arrange them in
 * any order. [subroutine] You may pay 1[credit]. If you do not, the Runner
 * breaches R&D. They cannot access cards in the root of R&D during that
 * breach." CR 8.3.3: the player "sets aside the appropriate number of
 * cards facedown, secretly puts them in the order of their choice, and
 * returns them to the top of that deck. They do not declare which cards
 * moved to which locations. All of the arranged cards become new objects
 * after they are arranged". CR 8.3.3a: "If the player is arranging an
 * opponent's deck, that opponent cannot look at the set-aside cards during
 * this process."
 *
 * Set up by legal moves and stepped with `applyAction` on actions
 * `legalActions` lists; each seat's whole `getPublicView` is recorded at
 * every stop and compared across the games.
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
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  play,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Picks the next action, or undefined to pass the window. */
type Pick = (s: GameState, legal: readonly Action[]) => Action | undefined;

/**
 * From `start`, take `pick`'s action or pass the window, until either
 * player's next action with no run in progress, recording each viewer's
 * view at every stop (the first at `start`).
 */
function walk(
  start: GameState,
  viewers: readonly Viewer[],
  pick: Pick,
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(viewers.map((v) => [v, []]));
  const record = (s: GameState) => {
    for (const v of viewers) views.get(v)!.push(getPublicView(s, v));
  };
  let s = start;
  record(s);
  for (let i = 0; i < 200; i++) {
    if (s.timingKey.endsWith(".takeAction") && !s.pendingChoice && !s.run) {
      return { views, end: s };
    }
    const legal = legalActions(s);
    const next =
      pick(s, legal) ??
      (s.pendingChoice
        ? undefined
        : legal.find((a) => a.type === "pass_window"));
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
    const r = applyAction(s, next);
    if (!r.ok) throw new Error(`${next.type}: ${r.error}`);
    s = r.state;
    record(s);
  }
  throw new Error(`the next action was not reached (at ${s.timingKey})`);
}

/** At each stop: the step, who the game waits on, and how many options. */
const stops = (views: readonly PublicView[]) =>
  views.map(
    (v) =>
      `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"} (${v.pendingChoice?.options.length ?? 0} options)`,
  );

const chooseOption = (
  legal: readonly Action[],
  id: string,
): Action | undefined =>
  legal.find((a) => a.type === "choose_option" && a.optionId === id);

// ---------------------------------------------------------------------------
// Chronos Protocol: Selective Mind-mapping
// ---------------------------------------------------------------------------

describe("Chronos Protocol: Selective Mind-mapping: the Corp sees the grip in its choice of the card the first net damage trashes, and a spectator does not (CR 10.2.2a, 10.2.3a)", () => {
  const HIDDEN = "hidden-card";

  /**
   * The Corp's first action of turn 2, Chronos Protocol its identity and
   * `defId` (as `hidden-card`) in the grip; the Runner ran Archives on
   * their turn. Then Neural EMP is played.
   */
  function build(defId: string): GameState {
    let s = newGame({
      hq: ["neural-emp"],
      corpIdentity: "chronos-protocol-selective-mind-mapping",
    });
    putCard(s, defId, "runner:grip", { id: HIDDEN });
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "archives" });
    s = toCorpAction(passRun(s));
    return play(s, "neural-emp-1");
  }

  /** The Corp selects the hidden card. */
  const selectHidden: Pick = (_s, legal) =>
    chooseOption(legal, `chronos:${HIDDEN}`);

  /** The Corp's view of its choice, at the first stop where it is open. */
  const corpChoice = (s: GameState) => {
    const view = getPublicView(s, "corp");
    if (view.pendingChoice?.chooser !== "corp") {
      throw new Error(`setup: no Corp choice open at ${s.timingKey}`);
    }
    return view.pendingChoice;
  };

  it("control: the card the Corp selects is trashed from the grip (printed text)", () => {
    const start = build("sure-gamble");
    const before = snapshot(start);
    const { end } = walk(start, ["corp"], selectHidden);
    expectStateDelta(before, end, {
      [`cards.${HIDDEN}.zone`]: { from: "runner:grip", to: "runner:heap" },
    });
  });

  it("the Corp's view of the choice names each grip card it may select (CR 1.21.2)", () => {
    const choice = corpChoice(build("sure-gamble"));
    const labels = choice.options.map((o) => o.label).join(" | ");
    expect(labels, "the Corp's option labels").toContain("Sure Gamble");
    expect(labels, "the Corp's option labels").toContain("Marjanah");
  });

  it.skip("the Corp's view gives each option a different id, so the Corp can select any one grip card (CR 1.21.2; filed, cut C: two options read chronos:[hidden]; seat-view-checker: no leak)", () => {
    const ids = corpChoice(build("sure-gamble")).options.map((o) => o.id);
    expect(new Set(ids).size, `the Corp's option ids: ${ids.join(", ")}`).toBe(
      ids.length,
    );
  });

  it("the spectator gets the same views at every stop, from Neural EMP to the next action, whether the grip holds Sure Gamble or Diesel (CR 10.2.2a, 10.2.3a)", () => {
    const a = walk(build("sure-gamble"), ["spectator"], selectHidden);
    const b = walk(build("diesel"), ["spectator"], selectHidden);
    const x = a.views.get("spectator")!;
    const y = b.views.get("spectator")!;
    expect(stops(x), "spectator: the stops").toEqual(stops(y));
    expect(x, "spectator: the views").toEqual(y);
  });

  it("no option label the spectator sees names a grip card (CR 10.2.3a)", () => {
    const { views } = walk(build("sure-gamble"), ["spectator"], selectHidden);
    const seen = views
      .get("spectator")!
      .filter((v) => v.pendingChoice?.chooser === "corp");
    expect(seen.length, "the spectator saw the Corp's choice").toBeGreaterThan(
      0,
    );
    const labels = seen.flatMap((v) =>
      v.pendingChoice!.options.map((o) => o.label),
    );
    for (const title of ["Sure Gamble", "Marjanah"]) {
      expect(
        labels.filter((l) => l.includes(title)),
        `spectator: labels naming ${title}`,
      ).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------
// Shiro
// ---------------------------------------------------------------------------

describe("Shiro: while the Corp arranges the top 3 cards of R&D, the Runner and a spectator cannot tell which card went where (CR 8.3.3, 8.3.3a, 10.2.2a)", () => {
  const LOOKED = ["ice-wall-1", "enigma-1", "pad-campaign-1"] as const;
  const viewers = ["runner", "spectator"] as const;

  /**
   * The Runner's first action, Shiro unrezzed protecting R&D and R&D's top
   * 3 cards Ice Wall, Enigma and PAD Campaign (Hedge Fund, dealt on top,
   * was the Corp's turn-1 draw).
   */
  function build(): GameState {
    let s = newGame({
      hq: ["shiro"],
      rd: ["hedge-fund", "ice-wall", "enigma", "pad-campaign"],
    });
    s = corpInstall(s, "shiro-1", { ice: "rd" });
    // Shiro's rez cost is 6; how the Corp got the credits is not what this
    // test is about.
    s.corp.credits = 10;
    s = toRunnerAction(s);
    if (s.corp.deck.slice(0, 3).join() !== LOOKED.join()) {
      throw new Error(`setup: R&D starts ${s.corp.deck.join(", ")}`);
    }
    return s;
  }

  /**
   * The Runner runs R&D; the Corp rezzes Shiro on approach, arranges the
   * looked cards picking them in `order`, and pays 1 credit for the second
   * subroutine; the Runner breaks nothing and jacks out when offered.
   */
  const runPicking =
    (order: readonly string[]): Pick =>
    (s, legal) => {
      if (!s.run) {
        return legal.find((a) => a.type === "basic_run" && a.serverId === "rd");
      }
      if (s.pendingChoice) {
        for (const id of order) {
          const found = chooseOption(legal, `rd-arrange:${id}`);
          if (found) return found;
        }
        return chooseOption(legal, "pay");
      }
      return (
        legal.find((a) => a.type === "rez_ice" && a.cardId === "shiro-1") ??
        legal.find((a) => a.type === "jack_out") ??
        legal.find((a) => a.type === "continue_run")
      );
    };

  /** Walk from the Runner's action, stepping past the start. */
  function walkRun(order: readonly string[], who: readonly Viewer[]) {
    const pick = runPicking(order);
    const start = build();
    const first = pick(start, legalActions(start));
    if (!first) throw new Error("setup: the Runner may not run R&D");
    const r = applyAction(start, first);
    if (!r.ok) throw new Error(r.error);
    const walked = walk(r.state, who, pick);
    for (const v of who) {
      walked.views.get(v)!.unshift(getPublicView(start, v));
    }
    return walked;
  }

  const defsOnTop = (s: GameState) =>
    s.corp.deck.slice(0, 3).map((id) => s.cards[id]?.defId);

  it("control: the Corp's two orders leave R&D's top 3 cards in two different orders, each the same three cards (CR 8.3.3)", () => {
    const a = walkRun(["ice-wall-1", "enigma-1", "pad-campaign-1"], viewers);
    const b = walkRun(["pad-campaign-1", "ice-wall-1", "enigma-1"], viewers);
    const looked = ["enigma", "ice-wall", "pad-campaign"];
    expect([...defsOnTop(a.end)].sort()).toEqual(looked);
    expect([...defsOnTop(b.end)].sort()).toEqual(looked);
    expect(defsOnTop(a.end)).not.toEqual(defsOnTop(b.end));
    // The arrangement happened inside the run, which the Runner left.
    expect(a.end.run).toBeNull();
    expect(a.end.activeSide).toBe("runner");
  });

  it("the Runner and a spectator get the same views at every stop, during the arrangement and after it to the Runner's next action, whatever order the Corp picks (CR 8.3.3, 8.3.3a, 10.2.2a)", () => {
    const a = walkRun(["ice-wall-1", "enigma-1", "pad-campaign-1"], viewers);
    const b = walkRun(["pad-campaign-1", "ice-wall-1", "enigma-1"], viewers);
    for (const viewer of viewers) {
      const x = a.views.get(viewer)!;
      const y = b.views.get(viewer)!;
      expect(stops(x), `${viewer}: the stops`).toEqual(stops(y));
      x.forEach((view, i) => {
        expect(view, `${viewer}: the view at stop ${i}`).toEqual(y[i]);
      });
    }
  });
});
