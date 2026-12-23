/**
 * Red Level Clearance: "Resolve 2 of the following in any order: … Gain
 * 2[credit]. Install 1 non-agenda card from HQ. …"
 *
 * The install is a normal install (CR 8.5.16) of a non-agenda card: the
 * Corp declares any legal destination, an existing server or a new remote
 * (CR 8.5.2a, 8.5.2c), trashes an asset already in a remote's root when
 * installing another (CR 8.5.6a), and "when installed" abilities meet
 * their trigger conditions (CR 8.5.16f). The card is installed facedown
 * and unrezzed (CR 8.5.2).
 *
 * Option ids: `credits` and `install` pick a mode, `choose-card:<id>` picks
 * the card, `install-dest:<server>` or `install-dest-trash:<server>`
 * declares the destination (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { corpInstall, newGame, play } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

const chooseCard = (s: GameState, id: string): GameState =>
  must(s, { type: "choose_option", optionId: `choose-card:${id}` });

/**
 * Declare `server` as the destination; when the engine then asks which
 * cards to trash first, trash `trash` (the asset or agenda that must go).
 */
function installTo(s: GameState, server: string, trash?: string): GameState {
  const ids = optionIds(s);
  const plain = `install-dest:${server}`;
  const withTrash = `install-dest-trash:${server}`;
  const pickId = trash
    ? ids.includes(withTrash)
      ? withTrash
      : plain
    : ids.includes(plain)
      ? plain
      : withTrash;
  s = must(s, { type: "choose_option", optionId: pickId });
  if (trash && s.pendingChoice) s = chooseCard(s, trash);
  return s;
}

/**
 * Turn 1: PAD Campaign in remote-1, then Red Level Clearance played with
 * "Gain 2[credit]" resolved first, so the next choice is the install.
 */
function clearanceWithBoard(hq: string[], identity?: string): GameState {
  let s = newGame({
    hq: ["red-level-clearance", "pad-campaign", ...hq],
    ...(identity ? { corpIdentity: identity } : {}),
  });
  if (!identity) s = corpInstall(s, "pad-campaign-1", "new");
  s = play(s, "red-level-clearance-1");
  s = must(s, { type: "choose_option", optionId: "credits" });
  return must(s, { type: "choose_option", optionId: "install" });
}

describe("Red Level Clearance installs a non-agenda card from HQ as a normal install (CR 8.5.2a, 8.5.6a, 8.5.16)", () => {
  it("offers the non-agenda cards in HQ and not an agenda (printed text)", () => {
    const s = clearanceWithBoard(["hostile-takeover", "ash-2x3zb9cy"]);
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["choose-card:ash-2x3zb9cy-1"]),
    );
    expect(optionIds(s)).not.toContain("choose-card:hostile-takeover-1");
  });

  it("offers an upgrade the root of every server and a new remote (CR 8.5.2a, 8.5.2c)", () => {
    let s = clearanceWithBoard(["ash-2x3zb9cy"]);
    s = chooseCard(s, "ash-2x3zb9cy-1");
    expect(destinations(s)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", "remote-1"]),
    );
  });

  it("installing an asset in a root that holds an asset trashes the old one, and the new one is facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    let s = clearanceWithBoard(["rashida-jaheem"]);
    s = chooseCard(s, "rashida-jaheem-1");
    s = installTo(s, "remote-1", "pad-campaign-1");
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.servers["remote-1"]!.root).toEqual(["rashida-jaheem-1"]);
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === "remote-1")!
      .root.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: null, rezzed: false }]);
  });

  it("the install meets Engineering the Future's trigger: the first install of the turn gains 1 credit (CR 8.5.16f)", () => {
    let s = clearanceWithBoard([], "haas-bioroid-engineering-the-future");
    s = chooseCard(s, "pad-campaign-1");
    const before = snapshot(s);
    s = installTo(s, NEW);
    expect(s.cards["pad-campaign-1"]!.zone).toMatch(/^server:remote-\d+:root$/);
    expectStateDelta(before, s, { "corp.credits": 1 });
  });
});
