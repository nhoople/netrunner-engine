/**
 * Casting Call: "Install 1 agenda from HQ faceup and host this operation on
 * that agenda ..."
 *
 * A faceup card is freely visible to all players (CR 1.21.1), so the
 * Runner's view names the agenda Casting Call installs faceup. An agenda
 * installed by the basic action is facedown (CR 8.5.2) and its identity is
 * hidden from the Runner (CR 10.2.2a): the control.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, serverOf } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Runner's view of the root card `cardId` in `server`. */
function runnerSees(s: GameState, server: string, cardId: string) {
  const view = engineIdView(s, "runner");
  const root = view.servers.find((v) => v.id === server)?.root ?? [];
  const card = root.find((c) => c.id === cardId);
  if (!card) throw new Error(`the Runner's view has no ${cardId} in ${server}`);
  return card;
}

describe("the Runner sees the agenda Casting Call installs faceup (CR 1.21.1, 10.2.2a)", () => {
  it("Casting Call: the Runner's view names Hostile Takeover", () => {
    let s = newGame({ hq: ["casting-call", "hostile-takeover"] });
    s = act(s, { type: "play_operation", cardId: "casting-call-1" });
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      const next =
        ids.find((id) => id === "choose-card:hostile-takeover-1") ??
        ids.find((id) => id === "install-dest:__new_remote__");
      if (!next) throw new Error(`unexpected choice: ${ids.join(", ")}`);
      const result = applyAction(s, { type: "choose_option", optionId: next });
      if (!result.ok) throw new Error(`${next}: ${result.error}`);
      s = result.state;
    }
    const server = serverOf(s, "hostile-takeover-1");
    expect(runnerSees(s, server, "hostile-takeover-1").title).toBe(
      "Hostile Takeover",
    );
  });

  it("control: an agenda installed by the basic action is not named in the Runner's view", () => {
    let s = newGame({ hq: ["hostile-takeover"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const server = serverOf(s, "hostile-takeover-1");
    expect(runnerSees(s, server, "hostile-takeover-1").title).toBeNull();
    expect(JSON.stringify(engineIdView(s, "runner"))).not.toContain(
      "Hostile Takeover",
    );
  });
});
