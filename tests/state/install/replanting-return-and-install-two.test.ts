/**
 * Replanting's two installs are normal installs (R33).
 *
 * Replanting (operation, play cost 1): "As an additional cost to play this
 * operation, spend [click]. Add one of your installed cards to HQ. Install
 * 2 cards from HQ, ignoring all costs."
 *
 * - The chosen installed card goes to HQ; a remote left empty ceases to
 *   exist (CR 10.3.1h).
 * - The two cards are installed one at a time, each through every install
 *   step before the next is chosen (CR 8.5.5), so the second may go to a
 *   server the first created (CR 8.5.16e). The Corp chooses each
 *   destination (CR 8.5.2a).
 * - "Ignoring all costs" makes each install cost 0 (CR 1.16.5c): ice on a
 *   server that already has ice costs 0 instead of 1 (CR 8.5.11a).
 * - Each card is installed facedown and unrezzed (CR 8.5.2).
 * - The first install meets Haas-Bioroid: Engineering the Future's
 *   condition, "The first time you install a card each turn, gain
 *   1[credit]" (CR 8.5.16f); the second does not.
 */
import { describe, expect, it } from "vitest";
import {
  corpInstall,
  endTurn,
  newGame,
  play,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

const REPLANTING = "replanting-1";
const PAD = "pad-campaign-1";
const ENIGMA = "enigma-1";
const JINJA = "jinja-city-grid-1";

/**
 * Turn 1: Ice Wall protecting HQ, PAD Campaign in a new remote. Turn 2:
 * Replanting played (1 credit and 2 clicks) and PAD Campaign added to HQ.
 * Returns at the choice of the first card to install, with the Corp's
 * credits just after the play cost.
 */
function replantPad(corpIdentity?: string) {
  let s = newGame({
    hq: ["replanting", "ice-wall", "pad-campaign", "enigma", "jinja-city-grid"],
    ...(corpIdentity ? { corpIdentity } : {}),
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, PAD, "new");
  const padServer = serverOf(s, PAD);
  s = toCorpAction(endTurn(s));
  const beforePlay = s.corp.credits;
  s = play(s, REPLANTING);
  expect(s.corp.credits).toBe(beforePlay - 1);
  const afterPlay = s.corp.credits;
  s = pick(s, `hq:${PAD}`);
  return { s, padServer, afterPlay };
}

describe("Replanting adds an installed card to HQ, then installs 2 cards from HQ, ignoring all costs (CR 8.5.5, 8.5.2a, 1.16.5c)", () => {
  it("adds the chosen card to HQ and its emptied remote ceases to exist (CR 10.3.1h)", () => {
    const { s, padServer } = replantPad();
    expect(s.cards[PAD]!.zone).toBe("corp:hq");
    expect(s.servers[padServer]).toBeUndefined();
    expect(optionIds(s)).toContain(`choose-card:${PAD}`);
  });

  it("installs the second card protecting the server the first one created, both facedown and unrezzed, paying nothing (CR 8.5.5, 8.5.16e, 8.5.2)", () => {
    const setup = replantPad();
    let s = setup.s;
    const { afterPlay } = setup;
    s = pick(s, PAD);
    s = pick(s, "install-dest:__new_remote__");
    const server = serverOf(s, PAD);
    s = pick(s, ENIGMA);
    expect(optionIds(s)).toContain(`install-dest:${server}`);
    s = pick(s, `install-dest:${server}`);
    s = toCorpAction(endTurn(s));

    expect(s.servers[server]!.root).toEqual([PAD]);
    expect(s.servers[server]!.ice).toEqual([ENIGMA]);
    for (const id of [PAD, ENIGMA]) {
      expect(s.cards[id]!.faceup).toBe(false);
      expect(s.cards[id]!.rezzed).toBe(false);
    }
    // Only Replanting's play cost was paid; the Corp's last click went to
    // a credit at the end of turn 2 and none was taken on turn 3 yet.
    expect(s.corp.credits).toBe(afterPlay + 1);
  });

  it("installs an upgrade in the root of the server the first install created (CR 8.5.2c, 8.5.5)", () => {
    let { s } = replantPad();
    s = pick(s, PAD);
    s = pick(s, "install-dest:__new_remote__");
    const server = serverOf(s, PAD);
    s = pick(s, JINJA);
    s = pick(s, `:${server}`);
    // The Corp may trash cards in that root first and trashes none
    // (CR 8.5.6a).
    s = pick(s, "choose-cards-done");

    expect(s.servers[server]!.root).toEqual(
      expect.arrayContaining([PAD, JINJA]),
    );
    expect(s.cards[JINJA]!.rezzed).toBe(false);
  });

  it("installs ice on HQ, which has ice, for 0 instead of 1 (CR 8.5.11a, 1.16.5c)", () => {
    const setup = replantPad();
    let s = setup.s;
    const { afterPlay } = setup;
    s = pick(s, PAD);
    s = pick(s, "install-dest:__new_remote__");
    s = pick(s, ENIGMA);
    s = pick(s, "install-dest:hq");

    expect(s.servers.hq.ice).toEqual([ENIGMA, "ice-wall-1"]);
    expect(s.corp.credits).toBe(afterPlay);
  });

  it("the first of the two installs gains 1 from Engineering the Future, the second nothing (CR 8.5.16f)", () => {
    const setup = replantPad("haas-bioroid-engineering-the-future");
    let s = setup.s;
    const { afterPlay } = setup;
    s = pick(s, PAD);
    s = pick(s, "install-dest:__new_remote__");
    s = pick(s, ENIGMA);
    s = pick(s, "install-dest:hq");
    s = toCorpAction(endTurn(s));

    expect(s.servers.hq.ice).toEqual([ENIGMA, "ice-wall-1"]);
    // +1 from Engineering the Future, +1 for the Corp's last click.
    expect(s.corp.credits).toBe(afterPlay + 2);
  });
});
