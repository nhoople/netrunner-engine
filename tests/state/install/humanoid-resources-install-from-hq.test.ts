/**
 * Humanoid Resources: "[click][click][click], [trash]: Gain 4[credit] and
 * draw 3 cards. Install up to 2 cards from HQ (one at a time). You may play
 * 1 operation from HQ."
 *
 * Each install is a normal install (CR 8.5.16), paying its cost: the text
 * names no destination, so the Corp may declare an existing server or a
 * new remote (CR 8.5.2a); an asset goes in a remote's root (CR 8.5.2b) and
 * trashes the asset there (CR 8.5.6a); an upgrade goes in any root
 * (CR 8.5.2c) unless it says "Remote server only." (CR 8.5.12); ice pays
 * 1 credit per ice already protecting the server (CR 1.16.6b), not
 * counting ice the Corp trashes first (CR 8.5.6b).
 *
 * Setup by legal moves: on turn 1 the Corp installs and rezzes Humanoid
 * Resources, installs PAD Campaign in a new remote and Ice Wall on HQ; on
 * turn 2 it uses Humanoid Resources with its 3 clicks.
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
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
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

/**
 * Turn 2, Humanoid Resources used: the Corp is choosing the first card to
 * install. `remote` holds PAD Campaign.
 */
function used(): { s: GameState; remote: string } {
  let s = newGame({
    hq: [
      "humanoid-resources",
      "pad-campaign",
      "ice-wall",
      "adonis-campaign",
      "enigma",
      "manegarm-skunkworks",
      "calibration-testing",
    ],
  });
  s = corpInstall(s, "humanoid-resources-1", "new");
  s = rez(s, "humanoid-resources-1");
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toCorpAction(endTurn(s));
  const remote = serverOf(s, "pad-campaign-1");
  s = act(s, {
    type: "use_paid_ability",
    cardId: "humanoid-resources-1",
    abilityId: "humanoid-resources-main",
  });
  return { s, remote };
}

describe("Humanoid Resources installs from HQ as a normal install (CR 8.5.2a, 8.5.16)", () => {
  it("an asset may go in the existing remote's root, and trashes PAD Campaign there (CR 8.5.2a, 8.5.6a)", () => {
    const { s, remote } = used();
    let t = choose(s, "choose-card:adonis-campaign-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
    t = choose(
      t,
      optionIds(t).find((id) => id.endsWith(`:${remote}`))!,
    );
    // The asset already there must be trashed (CR 8.5.6a).
    if (optionIds(t).includes("choose-card:pad-campaign-1")) {
      t = choose(t, "choose-card:pad-campaign-1");
    }
    expect(t.corp.discardPile).toContain("pad-campaign-1");
    expect(t.cards["adonis-campaign-1"]!.zone).toBe(`server:${remote}:root`);
  });

  it("an upgrade may go in the root of a central server (CR 8.5.2c)", () => {
    const { s, remote } = used();
    const t = choose(s, "choose-card:manegarm-skunkworks-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
  });

  it('Calibration Testing, "Remote server only.", is offered no central root (CR 8.5.12)', () => {
    const { s, remote } = used();
    const t = choose(s, "choose-card:calibration-testing-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it("ice installed on HQ over Ice Wall pays 1 credit (CR 1.16.6b)", () => {
    const { s } = used();
    const before = snapshot(s);
    let t = choose(s, "choose-card:enigma-1");
    t = choose(t, "install-dest:hq");
    expectStateDelta(before, t, {
      "corp.credits": -1,
      "cards.enigma-1.zone": { from: "corp:hq", to: "server:hq:ice" },
    });
    expect(t.cards["ice-wall-1"]!.zone).toBe("server:hq:ice");
  });

  it("ice installed on HQ after trashing Ice Wall there pays nothing (CR 8.5.6b)", () => {
    const { s } = used();
    const before = snapshot(s);
    let t = choose(s, "choose-card:enigma-1");
    const trash = "install-dest-trash:hq";
    expect(optionIds(t)).toContain(trash);
    t = choose(t, trash);
    t = choose(t, "choose-card:ice-wall-1");
    if (optionIds(t).includes("choose-cards-done")) {
      t = choose(t, "choose-cards-done");
    }
    expect(t.corp.credits).toBe(before.corp.credits);
    expect(t.cards["enigma-1"]!.zone).toBe("server:hq:ice");
    expect(t.corp.discardPile).toContain("ice-wall-1");
  });
});
