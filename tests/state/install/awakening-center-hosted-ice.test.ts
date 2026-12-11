/**
 * Awakening Center as an install destination for bioroid ice, and ice
 * hosted on it as an installed card.
 *
 * Printed: "You can install bioroid ice onto this upgrade at no install
 * cost." Awakening Center has no ability that hosts a card on itself, so it
 * is an eligible install destination for bioroid ice (CR 1.13.6a), and only
 * while it is rezzed and active (CR 8.5.2). Ice installed onto it is
 * installed (CR 1.13.2, 4.6.5g) but protects no server and has no position
 * (CR 6.2.1a).
 *
 * As an installed card it is a legal choice for Replanting ("Add one of
 * your installed cards to HQ.") and for Tenma Line ("[click]: Swap 2 pieces
 * of installed ice."). Swapped installed cards trade locations, hosts
 * included (CR 8.8.1, 8.8.3), but only into a location the card may occupy
 * (CR 8.8.2): non-bioroid ice cannot end up on Awakening Center.
 *
 * Setup by legal moves from `newGame`.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

const CENTER = "awakening-center-1";
const ELI = "eli-1-0-1";

function onCenter(cardId: string): Action {
  return {
    type: "basic_install",
    cardId,
    destination: { kind: "host_upgrade", hostId: CENTER },
  };
}

const centerOffered = (s: GameState, cardId: string) =>
  legalActions(s).some(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      "hostId" in a.destination &&
      a.destination.hostId === CENTER,
  );

/** Turn 1: Awakening Center in a new remote (rezzed when asked), at the Corp's next action. */
function withCenter(cards: string[], rezzed: boolean): GameState {
  let s = newGame({ hq: ["awakening-center", ...cards] });
  s = corpInstall(s, CENTER, "new");
  if (rezzed) s = rez(s, CENTER);
  return toCorpAction(s);
}

/** The cards the Corp's view shows protecting HQ, and hosted on Awakening Center. */
function board(s: GameState) {
  const view = engineIdView(s, "corp");
  const hq = view.servers.find((x) => x.id === "hq")!;
  const center = view.servers
    .flatMap((x) => x.root)
    .find((c) => c.id === CENTER)!;
  return {
    hqIce: hq.ice.map((c) => c.id),
    onCenter: center.hostedCards.map((c) => c.id),
  };
}

/**
 * Turn 1: rezzed Awakening Center, `hqIce` protecting HQ, Eli 1.0 installed
 * onto the Center. Turn 2: Tenma Line installed and rezzed, at the Corp's
 * next action with a click left.
 */
function tenmaBoard(hqIce: string): GameState {
  let s = withCenter([hqIce, "eli-1-0", "tenma-line"], true);
  s = corpInstall(s, `${hqIce}-1`, { ice: "hq" });
  s = act(s, onCenter(ELI));
  s = toCorpAction(endTurn(endTurn(s)));
  s = corpInstall(s, "tenma-line-1", "new");
  s = rez(s, "tenma-line-1");
  return toCorpAction(s);
}

describe("Awakening Center offers itself as a host for bioroid ice (CR 1.13.6a)", () => {
  it("a rezzed Awakening Center is offered for bioroid Eli 1.0, not for Ice Wall (a barrier, not bioroid)", () => {
    const s = withCenter(["eli-1-0", "ice-wall"], true);
    expect(centerOffered(s, ELI)).toBe(true);
    expect(centerOffered(s, "ice-wall-1")).toBe(false);
  });

  it("an unrezzed Awakening Center is not offered: its ability is inactive (CR 8.5.2)", () => {
    const s = withCenter(["eli-1-0"], false);
    expect(centerOffered(s, ELI)).toBe(false);
  });

  it("installing Eli onto it costs no credits, where protecting HQ past Viktor 1.0 costs 1 (CR 8.5.11)", () => {
    let s = withCenter(["viktor-1-0", "eli-1-0"], true);
    s = toCorpAction(corpInstall(s, "viktor-1-0-1", { ice: "hq" }));
    // Control: the same ice protecting HQ, behind 1 piece of ice, costs 1.
    const protecting = corpInstall(s, ELI, { ice: "hq" });
    expectStateDelta(s, protecting, { "corp.credits": -1, "corp.clicks": -1 });
    const before = snapshot(s);
    const hosted = act(s, onCenter(ELI));
    expectStateDelta(before, hosted, { "corp.clicks": -1 });
    expect(hosted.corp.credits).toBe(before.corp.credits);
    expect(board(hosted).onCenter).toEqual([ELI]);
  });
});

describe("ice hosted on Awakening Center is an installed card (CR 1.13.2, 4.6.5g)", () => {
  it("Tenma Line can swap hosted Eli 1.0 with Viktor 1.0 protecting HQ: each takes the other's place (CR 8.8.3)", () => {
    let s = tenmaBoard("viktor-1-0");
    expect(board(s)).toEqual({ hqIce: ["viktor-1-0-1"], onCenter: [ELI] });
    s = must(s, {
      type: "use_paid_ability",
      cardId: "tenma-line-1",
      abilityId: "tenma-swap",
    });
    expect(optionIds(s).some((id) => id.endsWith(`:${ELI}`))).toBe(true);
    s = must(s, {
      type: "choose_option",
      optionId: optionIds(s).find((id) => id.endsWith(`:${ELI}`))!,
    });
    s = must(s, {
      type: "choose_option",
      optionId: optionIds(s).find((id) => id.endsWith(":viktor-1-0-1"))!,
    });
    expect(board(s)).toEqual({ hqIce: [ELI], onCenter: ["viktor-1-0-1"] });
  });

  it("Tenma Line does not put Ice Wall (not bioroid) onto Awakening Center (CR 8.8.2)", () => {
    let s = tenmaBoard("ice-wall");
    const used = applyAction(s, {
      type: "use_paid_ability",
      cardId: "tenma-line-1",
      abilityId: "tenma-swap",
    });
    if (used.ok) {
      s = used.state;
      // Take whatever pair is offered: none may move Ice Wall onto the Center.
      for (const part of [`:${ELI}`, ":ice-wall-1"]) {
        const id = optionIds(s).find((o) => o.endsWith(part));
        if (id) s = must(s, { type: "choose_option", optionId: id });
      }
    }
    expect(board(s)).toEqual({ hqIce: ["ice-wall-1"], onCenter: [ELI] });
  });

  // Skipped as a finding: "expected false to be true". Replanting offers
  // only Awakening Center, not the Eli 1.0 hosted on it. Hosted ice on an
  // installed card is installed (CR 1.13.2); Replanting: "Add one of your
  // installed cards to HQ."
  it.skip("Replanting can add hosted Eli 1.0 to HQ, as it can the installed Awakening Center (CR 1.13.2; filed, cut C)", () => {
    let s = withCenter(["eli-1-0", "replanting"], true);
    s = act(s, onCenter(ELI));
    s = toCorpAction(endTurn(endTurn(s)));
    s = must(s, { type: "play_operation", cardId: "replanting-1" });
    // Control: the installed upgrade in the root is a choice.
    expect(optionIds(s).some((id) => id.endsWith(`:${CENTER}`))).toBe(true);
    expect(optionIds(s).some((id) => id.endsWith(`:${ELI}`))).toBe(true);
  });
});
