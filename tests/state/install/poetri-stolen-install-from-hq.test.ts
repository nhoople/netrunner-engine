/**
 * Poétrï Luxury Brands: All the Rage: "Whenever an agenda is stolen, you
 * may install 1 non-agenda card from HQ."
 *
 * The install is a normal install (CR 8.5.16): an agenda is not a card it
 * can choose (CR 1.15.2b); the text names no destination, so the Corp may
 * declare an existing server or a new remote (CR 8.5.2a); an asset goes in
 * a remote's root (CR 8.5.2b) and trashes the asset there (CR 8.5.6a); an
 * upgrade goes in any root (CR 8.5.2c) unless it says "Remote server
 * only." (CR 8.5.12).
 *
 * Setup by legal moves on turn 1: with Poétrï as the Corp's identity, the
 * Corp installs Hostile Takeover and PAD Campaign in new remotes; on the
 * Runner's turn the Runner runs Hostile Takeover's server and steals it.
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
  newGame,
  passRun,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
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

/** Hostile Takeover stolen: the Corp is choosing a card to install. */
function stolen(): { s: GameState; remote: string } {
  let s = newGame({
    corpIdentity: "poetri-luxury-brands-all-the-rage",
    hq: [
      "hostile-takeover",
      "pad-campaign",
      "nisei-mk-ii",
      "adonis-campaign",
      "ice-wall",
      "manegarm-skunkworks",
      "calibration-testing",
    ],
  });
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = toRunnerAction(s);
  s = act(s, {
    type: "basic_run",
    serverId: serverOf(s, "hostile-takeover-1"),
  });
  s = passRun(s);
  expect(s.runner.scoreArea).toContain("hostile-takeover-1");
  return { s, remote };
}

describe("Poétrï installs a non-agenda card from HQ when an agenda is stolen (CR 8.5.2a, 8.5.16)", () => {
  it("offers the non-agenda cards in HQ and not the agenda (CR 1.15.2b)", () => {
    const { s } = stolen();
    expect(s.corp.hand).toContain("nisei-mk-ii-1");
    expect(optionIds(s)).not.toContain("choose-card:nisei-mk-ii-1");
    for (const id of [
      "adonis-campaign-1",
      "ice-wall-1",
      "manegarm-skunkworks-1",
    ]) {
      expect(optionIds(s)).toContain(`choose-card:${id}`);
    }
    expect(optionIds(s)).toContain("choose-cards-done");
  });

  it("an asset may go in the existing remote's root, and trashes PAD Campaign there (CR 8.5.2b, 8.5.6a)", () => {
    const { s, remote } = stolen();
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
  });

  it("an upgrade may go in the root of a central server (CR 8.5.2c)", () => {
    const { s, remote } = stolen();
    let t = choose(s, "choose-card:manegarm-skunkworks-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
    t = choose(t, "install-dest:hq");
    expect(t.cards["manegarm-skunkworks-1"]!.zone).toBe("server:hq:root");
  });

  it('Calibration Testing, "Remote server only.", is offered no central root (CR 8.5.12)', () => {
    const { s, remote } = stolen();
    const t = choose(s, "choose-card:calibration-testing-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it("ice may protect any server (CR 8.5.2a, 8.5.2d)", () => {
    const { s, remote } = stolen();
    const t = choose(s, "choose-card:ice-wall-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
  });
});
