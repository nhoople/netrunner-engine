/**
 * Who chooses what Satellite Uplink exposes, and what the Runner sees of
 * that choice (written from the rules and the printed text alone).
 *
 * Satellite Uplink (event, play cost 2): "Expose up to 2 cards."
 *
 * CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 * out its effects and makes any choices required": the Runner plays the
 * event, so the Runner chooses. CR 1.15.2a: "they indicate clearly which
 * card is being chosen without changing its facedown/faceup status or
 * location." CR 1.21.1: facedown cards are "oriented so that the face
 * containing the card's information is not visible", so the Runner's
 * choice names each card by where it is, not by its title. CR 1.15.2e:
 * "each object or subroutine can only be chosen as a target once for each
 * announcement." CR 1.21.3: "To reveal a card is to show its front face to
 * all players, then return it to its previous state." CR 1.21.4: "To
 * expose a card is to reveal it, except that only installed, unrezzed
 * cards can be exposed."
 *
 * The Corp installs Ice Wall protecting HQ and PAD Campaign in a new
 * remote, both unrezzed, on its first turn; the Runner plays Satellite
 * Uplink on their first turn.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  serverOf,
} from "../../helpers/game.js";
import { declineExposeRezOffer } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

const UPLINK = "satellite-uplink-1";
const ICE_WALL = "ice-wall-1";
const PAD = "pad-campaign-1";

function uplinkPlayed(): GameState {
  let s = newGame({
    hq: ["ice-wall", "pad-campaign"],
    grip: ["satellite-uplink"],
  });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  s = corpInstall(s, PAD, "new");
  s = endTurn(s);
  expect(s.cards[ICE_WALL]?.rezzed).toBe(false);
  expect(s.cards[PAD]?.rezzed).toBe(false);
  return play(s, UPLINK);
}

function runnerOptions(s: GameState) {
  return engineIdView(s, "runner").pendingChoice?.options ?? [];
}

function revealedDefIds(s: GameState, viewer: "corp" | "runner"): string[] {
  return getPublicView(s, viewer).reveals.flatMap((r) =>
    r.cards.map((c) => c.defId),
  );
}

describe("Satellite Uplink's expose choice (CR 1.14.5, CR 1.15.2a, CR 1.21.1)", () => {
  it("the Runner chooses, by each card's location and not its title, with an option to stop (CR 1.14.5, CR 1.15.2a, CR 1.21.1)", () => {
    const s = uplinkPlayed();

    expect(s.pendingChoice?.chooser).toBe("runner");
    const view = engineIdView(s, "runner").pendingChoice;
    expect(view?.chooser).toBe("runner");
    const options = view?.options ?? [];
    expect(options).toHaveLength(3);

    const ice = options.filter((o) => o.id.includes(ICE_WALL));
    const pad = options.filter((o) => o.id.includes(PAD));
    const stop = options.filter(
      (o) => !o.id.includes(ICE_WALL) && !o.id.includes(PAD),
    );
    expect(ice).toHaveLength(1);
    expect(pad).toHaveLength(1);
    expect(stop).toHaveLength(1);

    // Ice Wall is named by its server and its position.
    expect(ice[0]!.label).toMatch(/\bHQ\b/);
    expect(ice[0]!.label).toMatch(/\b1\b|outermost|innermost/i);
    // PAD Campaign is named by its remote server.
    const remote = serverOf(s, PAD);
    expect(remote).toBe("remote-1");
    expect(pad[0]!.label).toMatch(/remote/i);
    expect(pad[0]!.label).toMatch(/\b1\b/);
    // The stop option is described.
    expect(stop[0]!.label).toMatch(/stop|decline|no more|done|finish/i);

    for (const o of options) {
      expect(o.label).not.toMatch(/PAD Campaign/i);
      expect(o.label).not.toMatch(/Ice Wall/i);
    }
  });

  it("the Runner exposes PAD Campaign and stops: PAD Campaign is revealed and stays installed and unrezzed, Ice Wall is not exposed (CR 1.21.3, CR 1.21.4)", () => {
    let s = uplinkPlayed();
    const before = revealedDefIds(s, "corp");
    expect(before).not.toContain("pad-campaign");

    const pad = runnerOptions(s).find((o) => o.id.includes(PAD));
    s = act(s, { type: "choose_option", optionId: pad!.id });
    s = declineExposeRezOffer(s);
    // Stop: the option that names neither card.
    const stop = runnerOptions(s).find(
      (o) => !o.id.includes(ICE_WALL) && !o.id.includes(PAD),
    );
    expect(stop).toBeDefined();
    s = act(s, { type: "choose_option", optionId: stop!.id });

    expect(s.pendingChoice).toBeNull();
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealedDefIds(s, viewer).slice(before.length);
      expect(shown).toEqual(["pad-campaign"]);
    }
    expect(s.cards[PAD]?.zone).toBe("server:remote-1:root");
    expect(s.cards[PAD]?.rezzed).toBe(false);
    expect(s.cards[PAD]?.faceup).toBe(false);
    expect(s.cards[ICE_WALL]?.zone).toBe("server:hq:ice");
    expect(s.cards[ICE_WALL]?.rezzed).toBe(false);
    expect(s.cards[UPLINK]?.zone).toBe("runner:heap");
  });

  it.skip("after choosing PAD Campaign, the Runner cannot choose it again for the same Uplink (CR 1.15.2e; filed, area 10)", () => {
    let s = uplinkPlayed();
    const pad = runnerOptions(s).find((o) => o.id.includes(PAD));
    s = act(s, { type: "choose_option", optionId: pad!.id });
    s = declineExposeRezOffer(s);

    // The second choice: Ice Wall or stop, and not PAD Campaign again.
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = runnerOptions(s);
    expect(options.filter((o) => o.id.includes(PAD))).toHaveLength(0);
    expect(options.filter((o) => o.id.includes(ICE_WALL))).toHaveLength(1);
    expect(options).toHaveLength(2);
  });
});
