/**
 * Trashing before installing: what the Runner sees of the Corp's pick.
 *
 * Installing ice protecting a server, the Corp may first trash any number
 * of ice already protecting it (CR 8.5.6b, 8.5.16c). Ice protecting a
 * server sits in the open: how many there are is not hidden, even facedown
 * (CR 10.2.3a), so the Runner's view of that pick may show how many ice are
 * on offer.
 *
 * Installing a facedown card in a remote server's root, the Corp may first
 * trash cards in that root, and must trash an asset or agenda there when
 * the new card is an asset or agenda (CR 8.5.6a). Which cards must go
 * follows the hidden card's type, so the Runner's view hides how many
 * options there are (CR 10.2.2a).
 *
 * Both games are set up by the Corp's own install actions from HQ.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { InstallDestination } from "../../../src/state/types/actions.js";
import {
  act,
  corpInstall,
  newGame,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";

/** The Corp's basic install of `cardId` to `destination`, asking what to trash first. */
function installTrashingFirst(
  s: GameState,
  cardId: string,
  destination: InstallDestination,
): GameState {
  const offer = legalActions(s).find(
    (a): a is Extract<Action, { type: "basic_install" }> =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.trashFirst === true &&
      JSON.stringify(a.destination) === JSON.stringify(destination),
  );
  if (!offer) {
    throw new Error(
      `no trash-first install of ${cardId} to ${JSON.stringify(destination)}`,
    );
  }
  return act(s, offer);
}

/** The option ids `seat` sees, with cards named by their engine ids. */
const optionIdsFor = (s: GameState, seat: "corp" | "runner") =>
  (engineIdView(s, seat).pendingChoice?.options ?? []).map((o) => o.id);

describe("trash-first pick before a Corp install: what the Runner sees of its option count", () => {
  it("installing a facedown ice on HQ, already protected by 2 ice, the Runner's view of the trash-first pick shows its option count (CR 8.5.6b, 10.2.3a)", () => {
    let s = newGame({ hq: ["ice-wall", "ice-wall", "ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(toCorpAction(s), "ice-wall-2", { ice: "hq" });
    expect(anyOrder(s.servers.hq?.ice ?? [])).toEqual(
      anyOrder(["ice-wall-1", "ice-wall-2"]),
    );
    s = toCorpAction(s);

    s = installTrashingFirst(s, "ice-wall-3", {
      kind: "protect",
      serverId: "hq",
    });

    // The Corp may trash either ice, both or none (CR 8.5.6b: "may first
    // trash any number"), and with 3 credits it can pay the 2-credit install
    // cost without trashing.
    expect(anyOrder(optionIdsFor(s, "corp"))).toEqual(
      anyOrder([
        "cost-card:ice-wall-1",
        "cost-card:ice-wall-2",
        "cost-card-done",
      ]),
    );
    const runnerChoice = getPublicView(s, "runner").pendingChoice;
    expect(runnerChoice).toBeTruthy();
    expect(runnerChoice?.optionCountHidden).toBeFalsy();
    expect(runnerChoice?.options.length).toBe(optionIdsFor(s, "corp").length);
  });

  it("control: installing a facedown asset in a remote whose root holds a facedown asset, the Runner's view of the trash-first pick hides its option count (CR 8.5.6a, 10.2.2a)", () => {
    let s = newGame({ hq: ["pad-campaign", "pad-campaign"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = toCorpAction(s);

    s = installTrashingFirst(s, "pad-campaign-2", {
      kind: "remote_root",
      serverId: remote,
    });

    // The Corp still sees the asset it must trash (CR 8.5.6a).
    expect(optionIdsFor(s, "corp")).toContain("cost-card:pad-campaign-1");
    const runnerChoice = getPublicView(s, "runner").pendingChoice;
    expect(runnerChoice).toBeTruthy();
    expect(runnerChoice?.optionCountHidden).toBe(true);
  });
});
