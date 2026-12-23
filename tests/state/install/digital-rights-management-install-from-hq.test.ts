/**
 * Digital Rights Management: "Search R&D for 1 agenda and reveal it. … Add
 * that agenda to HQ. You may install 1 card from HQ in the root of a
 * remote server."
 *
 * The install is a normal install (CR 8.5.16) limited by the text to the
 * root of a remote server: an existing remote or a new one (CR 8.5.2a,
 * 4.6.8b), and no central server's root, even for an upgrade, which could
 * otherwise go there (CR 8.5.2c). Ice is installed protecting a server,
 * never in a root (CR 8.5.2d, 4.6.5a), so it has no destination the text
 * allows. The install trashes an asset already in a remote's root when
 * installing another (CR 8.5.6a). The card is installed facedown and
 * unrezzed (CR 8.5.2).
 *
 * Setup: on turn 1 the Corp installs PAD Campaign (remote-1) and plays
 * Digital Rights Management (the Runner has had no turn, so made no run on
 * HQ); Hostile Takeover is the one agenda in R&D.
 *
 * Option ids: `choose-card:<id>` picks the card, `install-dest:<server>` or
 * `install-dest-trash:<server>` declares the destination
 * (`__new_remote__` for a new remote).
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

/** The board above, with Digital Rights Management's install open. */
function drmWithBoard(hq: string[]): GameState {
  let s = newGame({
    hq: ["digital-rights-management", "pad-campaign", ...hq],
    // The top card is drawn on turn 1; Hostile Takeover stays in R&D.
    rd: ["enigma", "hostile-takeover"],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = play(s, "digital-rights-management-1");
  // The search: the Corp picks the agenda it finds (CR 8.7.2).
  s = chooseCard(s, "hostile-takeover-1");
  expect(s.corp.hand).toContain("hostile-takeover-1");
  return s;
}

describe("Digital Rights Management installs from HQ in the root of a remote server (CR 8.5.2a, 8.5.6a, 8.5.16)", () => {
  it("offers an upgrade the root of an existing remote and a new remote, no central server (printed text, CR 8.5.2a)", () => {
    let s = drmWithBoard(["ash-2x3zb9cy"]);
    s = chooseCard(s, "ash-2x3zb9cy-1");
    expect(destinations(s)).toEqual(anyOrder([NEW, "remote-1"]));
  });

  it("does not offer ice, which is never installed in a root (CR 8.5.2d, 4.6.5a)", () => {
    const s = drmWithBoard(["ash-2x3zb9cy"]);
    expect(s.corp.hand).toContain("enigma-1");
    expect(optionIds(s)).toContain("choose-card:ash-2x3zb9cy-1");
    expect(optionIds(s)).not.toContain("choose-card:enigma-1");
  });

  it("installing an asset in a root that holds an asset trashes the old one, and the new one is facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    let s = drmWithBoard(["rashida-jaheem"]);
    s = chooseCard(s, "rashida-jaheem-1");
    expect(destinations(s)).toEqual(anyOrder([NEW, "remote-1"]));
    s = installTo(s, "remote-1", "pad-campaign-1");
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.servers["remote-1"]!.root).toEqual(["rashida-jaheem-1"]);
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === "remote-1")!
      .root.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: null, rezzed: false }]);
  });

  it("the agenda it found may be installed in a new remote, facedown (CR 8.5.2b, 8.5.2)", () => {
    let s = drmWithBoard([]);
    s = chooseCard(s, "hostile-takeover-1");
    s = installTo(s, NEW);
    expect(s.cards["hostile-takeover-1"]!.zone).toMatch(
      /^server:remote-\d+:root$/,
    );
    const where = s.cards["hostile-takeover-1"]!.zone.split(":")[1];
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === where)!
      .root.map((c) => c.title);
    expect(seen).toEqual([null]);
  });
});
