/**
 * What each seat sees of a card installed onto Full Immersion RecStudio,
 * and Spot the Prey exposing it.
 *
 * Corp cards are installed facedown and unrezzed (CR 8.5.2); a card
 * hosted while being installed keeps the status it would be installed in
 * (CR 1.13.7a). A facedown Corp card's face is hidden from the Runner and
 * known to the Corp (CR 1.21.1, 10.2.2a). A hosted card installed this way
 * is installed (CR 1.13.2, 4.6.5g).
 *
 * Spot the Prey, printed: "Expose 1 non-ice card, then make a run." To
 * expose a card is to reveal it, and only installed, unrezzed cards can be
 * exposed (CR 1.21.4); revealing shows the face to all players, then
 * returns the card to its previous state (CR 1.21.3). So an asset hosted
 * facedown on RecStudio can be chosen, the Runner sees it, and it stays
 * facedown and installed on RecStudio. RecStudio itself is rezzed, so it
 * cannot be chosen.
 *
 * Setup by legal moves on turn 1.
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameState, PublicView } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";
import { declineExposeRezOffer } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

const STUDIO = "full-immersion-recstudio-1";
const PAD = "pad-campaign-1";

/**
 * Turn 1: RecStudio in a new remote, rezzed, PAD Campaign installed onto
 * it, and the default Corp asset in a second new remote; then the
 * Runner's first action, with Spot the Prey in the grip.
 */
function hostedBoard(): GameState {
  let s = newGame({
    hq: ["full-immersion-recstudio", "pad-campaign"],
    grip: ["spot-the-prey"],
  });
  s = corpInstall(s, STUDIO, "new");
  s = rez(s, STUDIO);
  s = act(s, {
    type: "basic_install",
    cardId: PAD,
    destination: { kind: "host_card", hostId: STUDIO },
  });
  s = corpInstall(s, "corp-asset-1", "new");
  return toRunnerAction(s);
}

/** RecStudio's hosted cards in a seat's view. */
function hostedOnStudio(view: PublicView) {
  for (const server of view.servers) {
    const studio = server.root.find((c) => c.id === STUDIO);
    if (studio) return studio.hostedCards;
  }
  throw new Error("RecStudio is not in any root of this view");
}

function step(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

describe("a card installed onto Full Immersion RecStudio is facedown (CR 8.5.2, 1.13.7a)", () => {
  it("the Runner sees a hosted card but not its face; the Corp sees its face", () => {
    const s = hostedBoard();
    expect(hostedOnStudio(engineIdView(s, "runner"))).toEqual([
      { id: PAD, title: null, type: null, faceup: false, side: "corp" },
    ]);
    expect(hostedOnStudio(engineIdView(s, "corp"))).toEqual([
      expect.objectContaining({
        id: PAD,
        title: "PAD Campaign",
        faceup: false,
      }),
    ]);
  });
});

describe("Spot the Prey can expose a card hosted on Full Immersion RecStudio (CR 1.21.4)", () => {
  it("the hosted unrezzed asset is offered with the unrezzed root asset; rezzed RecStudio is not", () => {
    const played = applyAction(hostedBoard(), {
      type: "play_event",
      cardId: "spot-the-prey-1",
    });
    if (!played.ok) throw new Error(played.error);
    expect(anyOrder(optionIds(played.state))).toEqual(
      anyOrder([`expose:${PAD}`, "expose:corp-asset-1"]),
    );
  });

  it("exposing it shows it to the Runner, and it stays facedown on RecStudio (CR 1.21.3)", () => {
    const played = applyAction(hostedBoard(), {
      type: "play_event",
      cardId: "spot-the-prey-1",
    });
    if (!played.ok) throw new Error(played.error);
    const s = declineExposeRezOffer(step(played.state, `expose:${PAD}`));
    const runner = engineIdView(s, "runner");
    expect(
      runner.reveals.map((r) => r.cards.map((c) => c.title)),
    ).toContainEqual(["PAD Campaign"]);
    expect(hostedOnStudio(engineIdView(s, "corp"))).toEqual([
      expect.objectContaining({ id: PAD, faceup: false }),
    ]);
    expect(s.cards[PAD]!.rezzed).toBe(false);
  });
});
