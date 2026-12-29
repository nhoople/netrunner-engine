/**
 * The Corp's basic install action (CR 5.2.6d) is offered for a card and a
 * place exactly when the Corp can pay everything that install costs there.
 *
 * - An additional cost is paid together with the install cost, all at once
 *   or not at all (CR 1.16.10b), and a player who cannot pay the full cost
 *   cannot take the action (CR 1.16.1).
 * - Ice costs 1 credit for each piece of ice already protecting the server;
 *   assets, agendas and upgrades have no install cost (CR 8.5.11a).
 * - Ignoring the install cost leaves any additional cost to pay
 *   (CR 1.16.5a).
 *
 * Diwan: "When you install this program, choose a server. As an additional
 * cost to install a card in the root of or protecting that server, the Corp
 * must pay 1[credit]."
 * Eden Fragment: "Ignore the install cost of the first piece of ice you
 * install each turn."
 *
 * The Corp's identity is NBN: Making News, whose only ability is credits
 * for traces, so it answers no install and pays for none.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  runnerInstall,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";

type Install = Extract<Action, { type: "basic_install" }>;

const FILLER = Array.from({ length: 6 }, () => "hedge-fund");

const protecting = (cardId: string, serverId: ServerId): Install => ({
  type: "basic_install",
  cardId,
  destination: { kind: "protect", serverId },
});
const inRoot = (cardId: string, serverId: ServerId): Install => ({
  type: "basic_install",
  cardId,
  destination: { kind: "remote_root", serverId },
});
const inNewRemote = (cardId: string): Install => ({
  type: "basic_install",
  cardId,
  destination: { kind: "new_remote" },
});

/**
 * With `credits` in the Corp's pool at its action: whether `install` is
 * among the legal actions, whether the engine accepts it, whether the card
 * left HQ for a server, and the Corp's credits afterwards. The pool is set
 * directly: how the Corp got its credits is not under test.
 */
function tryInstall(at: GameState, install: Install, credits: number) {
  const s = structuredClone(at);
  s.corp.credits = credits;
  const listed = legalActions(s).some(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === install.cardId &&
      !a.trashFirst &&
      JSON.stringify(a.destination) === JSON.stringify(install.destination),
  );
  const result = applyAction(s, install);
  const after = result.ok ? result.state : s;
  return {
    listed,
    accepted: result.ok,
    installed: after.cards[install.cardId]!.zone.startsWith("server:"),
    creditsAfter: after.corp.credits,
  };
}

const paidLeaving = (creditsAfter: number) => ({
  listed: true,
  accepted: true,
  installed: true,
  creditsAfter,
});
const refusedKeeping = (creditsAfter: number) => ({
  listed: false,
  accepted: false,
  installed: false,
  creditsAfter,
});

/** The Runner installs Diwan on their next turn choosing `server`; on to the Corp's action. */
function diwanOn(s: GameState, server: ServerId): GameState {
  s = runnerInstall(endTurn(s), "diwan-1");
  s = act(s, { type: "choose_option", optionId: `diwan:${server}` });
  return toCorpAction(s);
}

describe("Corp install with Eden Fragment scored and Diwan on HQ, one ice protecting HQ and one protecting R&D, first ice of the turn (CR 1.16.5a, 1.16.10b)", () => {
  function setUp(): GameState {
    let s = newGame({
      corpIdentity: "nbn-making-news",
      hq: ["ice-wall", "vanilla", "eden-fragment", "enigma"],
      rd: FILLER,
      grip: ["diwan"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "vanilla-1", { ice: "rd" });
    // Credits to advance Eden Fragment; how it was paid for is not under test.
    s.corp.credits = 20;
    s = installAndScore(s, "eden-fragment-1");
    return diwanOn(s, "hq");
  }

  it("with 0 credits, ice protecting HQ is not offered and is refused: Eden Fragment does not remove Diwan's 1 (CR 1.16.1, 1.16.5a)", () => {
    expect(tryInstall(setUp(), protecting("enigma-1", "hq"), 0)).toEqual(
      refusedKeeping(0),
    );
  });

  it("control: with 1 credit, ice protecting HQ is offered and costs only Diwan's 1 (CR 1.16.5a)", () => {
    expect(tryInstall(setUp(), protecting("enigma-1", "hq"), 1)).toEqual(
      paidLeaving(0),
    );
  });

  it("control: with 0 credits, ice protecting R&D, which Diwan did not choose, is offered and costs nothing (CR 1.16.5a)", () => {
    expect(tryInstall(setUp(), protecting("enigma-1", "rd"), 0)).toEqual(
      paidLeaving(0),
    );
  });
});

describe("Corp install with Diwan on HQ and one ice protecting HQ (CR 1.16.10b, 8.5.11a)", () => {
  function setUp(): GameState {
    let s = newGame({
      corpIdentity: "nbn-making-news",
      hq: ["ice-wall", "enigma", "ash-2x3zb9cy"],
      rd: FILLER,
      grip: ["diwan"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    return diwanOn(s, "hq");
  }

  it("with 1 credit, a second ice protecting HQ, trashing none, is not offered and is refused: it costs 1 and Diwan's 1 at once (CR 1.16.10b)", () => {
    expect(tryInstall(setUp(), protecting("enigma-1", "hq"), 1)).toEqual(
      refusedKeeping(1),
    );
  });

  it("with 2 credits, a second ice protecting HQ is offered and costs both (CR 1.16.10b)", () => {
    expect(tryInstall(setUp(), protecting("enigma-1", "hq"), 2)).toEqual(
      paidLeaving(0),
    );
  });

  it("with 0 credits, an upgrade in the root of HQ is not offered and is refused: it still has Diwan's 1 to pay (CR 1.16.1, 8.5.11a)", () => {
    expect(tryInstall(setUp(), inRoot("ash-2x3zb9cy-1", "hq"), 0)).toEqual(
      refusedKeeping(0),
    );
  });

  it("with 1 credit, an upgrade in the root of HQ is offered and costs Diwan's 1 (CR 1.16.10b)", () => {
    expect(tryInstall(setUp(), inRoot("ash-2x3zb9cy-1", "hq"), 1)).toEqual(
      paidLeaving(0),
    );
  });

  // Trashing Ice Wall first takes its 1 off the install cost and leaves
  // Diwan's (CR 8.5.6b), so that offer needs 1 credit.
  const trashFirst = (credits: number) => {
    const s = setUp();
    s.corp.credits = credits;
    const install = { ...protecting("enigma-1", "hq"), trashFirst: true };
    const listed = legalActions(s).some(
      (a) => JSON.stringify(a) === JSON.stringify(install),
    );
    return { listed, accepted: applyAction(s, install).ok };
  };

  it("with 1 credit, trashing the ice there first is still offered: only Diwan's 1 is left to pay (CR 8.5.6b)", () => {
    expect(trashFirst(1)).toEqual({ listed: true, accepted: true });
  });

  it("with 0 credits, trashing the ice there first is not offered: Diwan's 1 is still to pay (CR 1.16.1, 8.5.6b)", () => {
    expect(trashFirst(0)).toEqual({ listed: false, accepted: false });
  });
});

describe("Corp install with Diwan on a remote server with an empty root (CR 1.16.10b, 8.5.11a)", () => {
  function setUp(): { s: GameState; remote: ServerId } {
    let s = newGame({
      corpIdentity: "nbn-making-news",
      hq: ["ice-wall", "pad-campaign", "hostile-takeover"],
      rd: FILLER,
      grip: ["diwan"],
    });
    // Ice protecting a new remote creates it with nothing in its root.
    s = corpInstall(s, "ice-wall-1", "new");
    const remote = serverOf(s, "ice-wall-1");
    return { s: diwanOn(s, remote), remote };
  }

  for (const [what, cardId] of [
    ["an asset", "pad-campaign-1"],
    ["an agenda", "hostile-takeover-1"],
  ] as const) {
    it(`with 0 credits, ${what} in that remote's root is not offered and is refused (CR 1.16.1)`, () => {
      const { s, remote } = setUp();
      expect(tryInstall(s, inRoot(cardId, remote), 0)).toEqual(
        refusedKeeping(0),
      );
    });

    it(`with 1 credit, ${what} in that remote's root is offered and costs Diwan's 1 (CR 1.16.10b)`, () => {
      const { s, remote } = setUp();
      expect(tryInstall(s, inRoot(cardId, remote), 1)).toEqual(paidLeaving(0));
    });

    it(`control: with 0 credits, ${what} in a new remote is offered and costs nothing (CR 8.5.11a)`, () => {
      expect(tryInstall(setUp().s, inNewRemote(cardId), 0)).toEqual(
        paidLeaving(0),
      );
    });
  }
});
