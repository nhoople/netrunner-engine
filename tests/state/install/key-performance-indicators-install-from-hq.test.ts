/**
 * Key Performance Indicators: "Resolve 2 of the following in any order: …
 * Install 1 piece of ice from HQ, ignoring all costs. … Gain 2[credit]."
 *
 * The install is a normal install (CR 8.5.16) of ice: the Corp declares
 * any server to protect, an existing one or a new remote (CR 8.5.2a,
 * 8.5.2d, 4.6.8b), and "ignoring all costs" makes the install cost 0
 * (CR 1.16.5c), so ice protecting a server with ice costs nothing (against
 * CR 1.16.6b's 1 credit per ice). The ice is installed facedown and
 * unrezzed (CR 8.5.2).
 *
 * Setup: on turn 1 the Corp installs PAD Campaign with an Ice Wall
 * protecting it (remote-1) and plays Key Performance Indicators, resolving
 * "Gain 2[credit]" first, so the next choice is the install.
 *
 * Option ids: `credits` and `install-ice` pick a mode, `choose-card:<id>`
 * picks the card, `install-dest:<server>` or `install-dest-trash:<server>`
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

/** The board above, with the install open. */
function kpiWithBoard(hq: string[]): GameState {
  let s = newGame({
    hq: ["key-performance-indicators", "pad-campaign", "ice-wall", ...hq],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "remote-1" });
  s = play(s, "key-performance-indicators-1");
  s = must(s, { type: "choose_option", optionId: "credits" });
  return must(s, { type: "choose_option", optionId: "install-ice" });
}

describe("Key Performance Indicators installs ice from HQ ignoring all costs (CR 8.5.2a, 8.5.2d, 1.16.5c)", () => {
  it("offers the ice in HQ and no other card (printed text)", () => {
    const s = kpiWithBoard(["enigma", "rashida-jaheem"]);
    expect(optionIds(s)).toContain("choose-card:enigma-1");
    expect(optionIds(s)).not.toContain("choose-card:rashida-jaheem-1");
  });

  it("offers a new remote as well as every existing server to protect (CR 8.5.2a, 4.6.8b)", () => {
    let s = kpiWithBoard(["enigma"]);
    s = chooseCard(s, "enigma-1");
    expect(destinations(s)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", "remote-1"]),
    );
  });

  it("ice protecting a server with 1 ice costs nothing, ignoring all costs, and goes outermost (CR 1.16.5c, 8.5.2d)", () => {
    let s = kpiWithBoard(["enigma"]);
    s = chooseCard(s, "enigma-1");
    const credits = s.corp.credits;
    s = installTo(s, "remote-1");
    // Index 0 is outermost; new ice goes outermost (CR 8.5.2d).
    expect(s.servers["remote-1"]!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.corp.credits).toBe(credits);
  });

  it("ice installed in a new remote creates that server and is facedown and unrezzed (CR 8.5.16e, 8.5.2)", () => {
    let s = kpiWithBoard(["enigma"]);
    s = chooseCard(s, "enigma-1");
    s = installTo(s, NEW);
    const where = /^server:(remote-\d+):ice$/.exec(
      s.cards["enigma-1"]!.zone,
    )?.[1];
    expect(where).toBeDefined();
    expect(where).not.toBe("remote-1");
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === where)!
      .ice.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: null, rezzed: false }]);
  });
});
