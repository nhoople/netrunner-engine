/**
 * Synapse Global: Faster than Thought: "The first time each turn a tag is
 * removed, you may reveal and install 1 card from HQ, ignoring all costs.
 * [click], remove 1 tag: Gain 2[credit]."
 *
 * The install is a normal install (CR 8.5.16) with all costs ignored
 * (CR 1.16.5c): the text names no destination, so the Corp may declare
 * any server or a new remote (CR 8.5.2a): an upgrade in a central root
 * (CR 8.5.2c) unless it says "Remote server only." (CR 8.5.12), ice
 * protecting a new remote, an asset in a remote's root, trashing the asset
 * there (CR 8.5.6a). Revealing shows the card to both players and returns
 * it to its previous state (CR 1.21.3), so it is still installed facedown
 * (CR 8.5.2) and hidden from the Runner once installed (CR 10.2.2a).
 *
 * Setup by legal moves on turn 1: Synapse Global is the Corp's identity;
 * the Corp installs PAD Campaign in a new remote and Ice Wall on HQ, then
 * uses Synapse Global's ability to remove the Runner's tag.
 *
 * Option ids: `choose-card:<id>` picks a card, `choose-cards-done` stops,
 * `install-dest:<server>` or `install-dest-trash:<server>` declares the
 * destination (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, serverOf } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

/** Answer the open choice with one step, so the next choice stays open. */
function choose(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

/** The tag removed with Synapse Global's ability: the Corp is choosing a card. */
function tagRemoved(): { s: GameState; remote: string } {
  let s = newGame({
    corpIdentity: "synapse-global-faster-than-thought",
    hq: [
      "pad-campaign",
      "ice-wall",
      "adonis-campaign",
      "enigma",
      "manegarm-skunkworks",
      "calibration-testing",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  const remote = serverOf(s, "pad-campaign-1");
  // The Runner's tag; how the Runner got it is not what these tests are about.
  s.runner.tags = 1;
  s = act(s, { type: "use_identity_ability", abilityId: "synapse-untag" });
  expect(s.runner.tags).toBe(0);
  return { s, remote };
}

describe("Synapse Global installs from HQ when a tag is removed, ignoring all costs (CR 1.16.5c, 8.5.2a, 8.5.16)", () => {
  it("an upgrade may go in a central root, is revealed, and is installed facedown, hidden from the Runner (CR 8.5.2c, 1.21.3, 10.2.2a)", () => {
    const { s, remote } = tagRemoved();
    let t = choose(s, "choose-card:manegarm-skunkworks-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
    t = choose(t, "install-dest:hq");
    expect(t.cards["manegarm-skunkworks-1"]!.zone).toBe("server:hq:root");
    expect(t.cards["manegarm-skunkworks-1"]!.faceup).toBe(false);
    // The reveal showed it to the Runner (CR 1.21.3) ...
    expect(
      getPublicView(t, "runner").reveals.flatMap((r) =>
        r.cards.map((c) => c.title),
      ),
    ).toContain("Manegarm Skunkworks");
    // ... and once installed it is facedown in HQ's root.
    const hq = engineIdView(t, "runner").servers.find((x) => x.id === "hq");
    expect(hq?.root.map((c) => c.title)).toEqual([null]);
  });

  it('Calibration Testing, "Remote server only.", is offered no central root (CR 8.5.12)', () => {
    const { s, remote } = tagRemoved();
    const t = choose(s, "choose-card:calibration-testing-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it("ice may protect a new remote (CR 8.5.2a, 8.5.16e)", () => {
    const { s, remote } = tagRemoved();
    let t = choose(s, "choose-card:enigma-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
    t = choose(t, `install-dest:${NEW}`);
    const server = serverOf(t, "enigma-1");
    expect(server).not.toBe(remote);
    expect(t.cards["enigma-1"]!.zone).toBe(`server:${server}:ice`);
    expect(t.cards["enigma-1"]!.faceup).toBe(false);
  });

  it("ice on HQ over Ice Wall costs nothing, all costs ignored (CR 1.16.5c, 1.16.6b)", () => {
    const { s } = tagRemoved();
    const credits = s.corp.credits;
    let t = choose(s, "choose-card:enigma-1");
    t = choose(t, "install-dest:hq");
    expect(t.cards["enigma-1"]!.zone).toBe("server:hq:ice");
    expect(t.cards["ice-wall-1"]!.zone).toBe("server:hq:ice");
    expect(t.corp.credits).toBe(credits);
  });

  it("an asset installed where PAD Campaign is trashes PAD Campaign (CR 8.5.6a)", () => {
    const { s, remote } = tagRemoved();
    let t = choose(s, "choose-card:adonis-campaign-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
    t = choose(
      t,
      optionIds(t).find((id) => id.endsWith(`:${remote}`))!,
    );
    if (optionIds(t).includes("choose-card:pad-campaign-1")) {
      t = choose(t, "choose-card:pad-campaign-1");
    }
    expect(t.corp.discardPile).toContain("pad-campaign-1");
    expect(t.cards["adonis-campaign-1"]!.zone).toBe(`server:${remote}:root`);
    expect(t.cards["adonis-campaign-1"]!.faceup).toBe(false);
  });
});
