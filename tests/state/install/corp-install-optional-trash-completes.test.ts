/**
 * The Corp's optional trash before an install (CR 8.5.6a, 8.5.6b), taken in
 * the install's own step (CR 8.5.16c), does not stop the install: the card
 * is still paid for and installed (CR 8.5.16d, 8.5.16e), as a cost the Corp
 * can pay in full (CR 1.16.1).
 *
 * - CR 8.5.6b: "When installing ice protecting a server, the Corp may first
 *   trash any number of other ice already installed protecting that server.
 *   Ice trashed in this way will not be counted when determining the
 *   install cost of the new ice."
 * - CR 8.5.11a: "The install cost of a piece of ice is 1 credit for each
 *   piece of ice already installed protecting the destination server at the
 *   time the cost is to be paid."
 * - CR 8.5.2d: ice installs "to the outermost position".
 * - CR 8.5.6a: installing an upgrade in the root of a server, "the Corp may
 *   first trash any number of other cards already installed in the root".
 * - CR 8.5.9: "Even if the last card installed in the root of ... a remote
 *   server is trashed during the installation process, it is still
 *   considered the same server after the new card has been installed."
 *
 * The Corp takes the install action `legalActions` lists with the offer to
 * trash first, then picks the cards to trash from the choice it opens.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { passIdle } from "../../../src/demo/passIdle.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { corpInstall, newGame, serverOf } from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function apply(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** Pass the Corp's paid ability window after an action, back to its next action. */
function toNextCorpAction(s: GameState): GameState {
  for (let i = 0; i < 10 && s.timingKey !== "corp.takeAction"; i++) {
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) break;
    s = passIdle(apply(s, pass));
  }
  if (s.timingKey !== "corp.takeAction") {
    throw new Error(`not at the Corp's action: ${s.timingKey}`);
  }
  return s;
}

/**
 * Take the listed basic install of `cardId` to `destination` that offers to
 * trash first, trash exactly `trash` from the choice it opens, then finish
 * the pick (the listed option that trashes nothing more) if it is still
 * open.
 */
function installTrashing(
  s: GameState,
  cardId: string,
  destination: { kind: "protect" | "remote_root"; serverId: ServerId },
  trash: readonly string[],
): GameState {
  const action = legalActions(s).find(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.destination.kind === destination.kind &&
      "serverId" in a.destination &&
      a.destination.serverId === destination.serverId &&
      a.trashFirst === true,
  );
  if (!action) throw new Error("no install with the offer to trash first");
  s = apply(s, action);
  for (const id of trash) {
    const pick = legalActions(s).find(
      (a) => a.type === "choose_option" && a.optionId.endsWith(`:${id}`),
    );
    if (!pick) throw new Error(`${id} is not offered to trash`);
    s = apply(s, pick);
  }
  if (s.pendingChoice) {
    // Trash nothing more: the one option that names no card.
    const done = legalActions(s).filter(
      (a) =>
        a.type === "choose_option" &&
        !Object.keys(s.cards).some((id) => a.optionId.endsWith(`:${id}`)),
    );
    if (done.length !== 1) throw new Error("no single way to stop trashing");
    s = apply(s, done[0]!);
  }
  return s;
}

describe("trashing ice before installing ice, the install completes (CR 8.5.6b, 8.5.16c, 1.16.1)", () => {
  /** Ice Wall then Enigma protecting HQ (Enigma outermost), with a second Ice Wall in HQ. */
  function twoIceOnHq(): GameState {
    let s = newGame({ hq: ["ice-wall", "enigma", "ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = toNextCorpAction(s);
    expect(s.servers.hq.ice).toHaveLength(2);
    return s;
  }

  it("trashing both ice protecting HQ: the new ice is installed for 0 credits and the two are in Archives (CR 8.5.6b, 8.5.11a)", () => {
    const s = twoIceOnHq();
    const before = snapshot(s);
    const after = installTrashing(
      s,
      "ice-wall-2",
      { kind: "protect", serverId: "hq" },
      ["enigma-1", "ice-wall-1"],
    );
    expect(after.pendingChoice ?? null).toBeNull();
    expect(after.servers.hq.ice).toEqual(["ice-wall-2"]);
    expect([...after.corp.discardPile].sort()).toEqual([
      "enigma-1",
      "ice-wall-1",
    ]);
    expect(after.corp.credits).toBe(before.corp.credits);
    expectStateDelta(before, after, { "corp.clicks": -1 });
  });

  it("trashing the outer ice only: the new ice costs 1 credit and is installed outermost (CR 8.5.6b, 8.5.11a, 8.5.2d)", () => {
    const s = twoIceOnHq();
    const before = snapshot(s);
    const after = installTrashing(
      s,
      "ice-wall-2",
      { kind: "protect", serverId: "hq" },
      ["enigma-1"],
    );
    expect(after.pendingChoice ?? null).toBeNull();
    // Index 0 is the outermost position (CR 6.2).
    expect(after.servers.hq.ice).toEqual(["ice-wall-2", "ice-wall-1"]);
    expect(after.corp.discardPile).toEqual(["enigma-1"]);
    expectStateDelta(before, after, { "corp.credits": -1, "corp.clicks": -1 });
  });

  it("control: trashing nothing, the new ice costs 2 credits for the 2 ice protecting HQ (CR 8.5.11a)", () => {
    const s = twoIceOnHq();
    const before = snapshot(s);
    const after = installTrashing(
      s,
      "ice-wall-2",
      { kind: "protect", serverId: "hq" },
      [],
    );
    expect(after.servers.hq.ice).toEqual([
      "ice-wall-2",
      "enigma-1",
      "ice-wall-1",
    ]);
    expectStateDelta(before, after, { "corp.credits": -2, "corp.clicks": -1 });
  });
});

describe("trashing a root card before installing an upgrade, the install completes (CR 8.5.6a, 8.5.16c, 8.5.9)", () => {
  it("PAD Campaign and Ash 2X3ZB9CY in a root: installing Caprice Nisei trashing Ash leaves PAD Campaign and Caprice Nisei there (CR 8.5.6a)", () => {
    let s = newGame({
      hq: ["pad-campaign", "ash-2x3zb9cy", "caprice-nisei"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ash-2x3zb9cy-1", { root: server });
    s = toNextCorpAction(s);
    const before = snapshot(s);
    const after = installTrashing(
      s,
      "caprice-nisei-1",
      { kind: "remote_root", serverId: server },
      ["ash-2x3zb9cy-1"],
    );
    expect(after.pendingChoice ?? null).toBeNull();
    expect([...after.servers[server]!.root].sort()).toEqual([
      "caprice-nisei-1",
      "pad-campaign-1",
    ]);
    expect(after.corp.discardPile).toEqual(["ash-2x3zb9cy-1"]);
    expectStateDelta(before, after, { "corp.clicks": -1 });
  });

  it("Ash 2X3ZB9CY alone in a remote root: installing Caprice Nisei trashing Ash keeps the same server, with Caprice Nisei in it (CR 8.5.9)", () => {
    let s = newGame({ hq: ["ash-2x3zb9cy", "caprice-nisei"] });
    s = corpInstall(s, "ash-2x3zb9cy-1", "new");
    const server = serverOf(s, "ash-2x3zb9cy-1");
    s = toNextCorpAction(s);
    const after = toNextCorpAction(
      installTrashing(
        s,
        "caprice-nisei-1",
        { kind: "remote_root", serverId: server },
        ["ash-2x3zb9cy-1"],
      ),
    );
    expect(after.servers[server]?.root).toEqual(["caprice-nisei-1"]);
    expect(after.cards["caprice-nisei-1"]?.zone).toBe(`server:${server}:root`);
    expect(after.cards["ash-2x3zb9cy-1"]?.zone).toBe("corp:archives");
  });
});
