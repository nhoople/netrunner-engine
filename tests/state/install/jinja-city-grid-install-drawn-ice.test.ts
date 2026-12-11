/**
 * Jinja City Grid installs a drawn piece of ice as a normal install (R33).
 *
 * Jinja City Grid: "Whenever you draw a piece of ice, you may reveal it and
 * install it protecting this server, paying 4[credit] less."
 *
 * - The destination is the one the text allows: this server only
 *   (CR 8.5.2a), in the outermost position (CR 8.5.2d).
 * - The ice is installed facedown and unrezzed (CR 8.5.2).
 * - Its install cost is 1 per ice already protecting the server
 *   (CR 8.5.11a), lowered by 4 and floored at 0 (CR 1.16.2a): with one ice
 *   there, 1 - 4 is 0, and no credit is gained or paid.
 * - The install meets "whenever you install" conditions (CR 8.5.16f):
 *   Haas-Bioroid: Engineering the Future, "The first time you install a
 *   card each turn, gain 1[credit]."
 */
import { describe, expect, it } from "vitest";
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
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

const JINJA = "jinja-city-grid-1";
const ICE_WALL = "ice-wall-1";
const ENIGMA = "enigma-1";

/** The servers a destination choice offers, each once. */
function offeredServers(s: GameState): string[] {
  const ids = optionIds(s).filter((id) => id.startsWith("install-dest"));
  return anyOrder([...new Set(ids.map((id) => id.split(":")[1]!))]);
}

/**
 * Turn 1: Jinja City Grid in a new remote, rezzed, with Ice Wall protecting
 * that server. R&D holds `rd` (the first card is drawn at turn 1's start).
 */
function jinjaWithOneIce(rd: string[], corpIdentity?: string) {
  let s = newGame({
    hq: ["jinja-city-grid", "ice-wall"],
    rd,
    ...(corpIdentity ? { corpIdentity } : {}),
  });
  s = corpInstall(s, JINJA, "new");
  const server = serverOf(s, JINJA);
  s = rez(s, JINJA);
  s = corpInstall(s, ICE_WALL, { ice: server });
  return { s, server };
}

describe("Jinja City Grid installs drawn ice as a normal install (CR 8.5.2, 8.5.2a, 8.5.2d, 1.16.2a)", () => {
  it("offers only Jinja City Grid's server and installs the ice there, outermost, facedown and unrezzed, paying 0 (CR 8.5.2a, 8.5.2d, 8.5.2)", () => {
    const setup = jinjaWithOneIce(["hedge-fund", "enigma"]);
    let s = setup.s;
    const { server } = setup;
    const credits = s.corp.credits;
    s = act(s, { type: "basic_draw" });
    s = pick(s, "accept");
    expect(offeredServers(s)).toEqual([server]);
    s = pick(s, `install-dest:${server}`);
    s = toCorpAction(s);

    expect(s.servers[server]!.ice).toEqual([ENIGMA, ICE_WALL]);
    expect(s.cards[ENIGMA]!.faceup).toBe(false);
    expect(s.cards[ENIGMA]!.rezzed).toBe(false);
    // Install cost 1 (one ice there) less 4, floored at 0 (CR 1.16.2a).
    expect(s.corp.credits).toBe(credits);
  });

  it("control: declining leaves the drawn ice in HQ and the server unchanged", () => {
    const setup = jinjaWithOneIce(["hedge-fund", "enigma"]);
    let s = setup.s;
    const { server } = setup;
    s = act(s, { type: "basic_draw" });
    s = pick(s, "decline");
    s = toCorpAction(s);

    expect(s.cards[ENIGMA]!.zone).toBe("corp:hq");
    expect(s.servers[server]!.ice).toEqual([ICE_WALL]);
  });

  it("the install is the first install of the turn, so Engineering the Future gains 1 (CR 8.5.16f)", () => {
    const setup = jinjaWithOneIce(
      ["hedge-fund", "hedge-fund", "enigma"],
      "haas-bioroid-engineering-the-future",
    );
    let s = setup.s;
    const { server } = setup;
    s = toCorpAction(endTurn(s));
    const credits = s.corp.credits;
    s = act(s, { type: "basic_draw" });
    s = pick(s, "accept");
    s = pick(s, `install-dest:${server}`);
    s = toCorpAction(s);

    expect(s.servers[server]!.ice).toEqual([ENIGMA, ICE_WALL]);
    // Install cost 0 (1 - 4, floored), plus 1 from Engineering the Future.
    expect(s.corp.credits).toBe(credits + 1);
  });

  it("control: the same drawn ice installed by the install action gains 1 from Engineering the Future", () => {
    let { s } = jinjaWithOneIce(
      ["hedge-fund", "hedge-fund", "enigma"],
      "haas-bioroid-engineering-the-future",
    );
    s = toCorpAction(endTurn(s));
    s = act(s, { type: "basic_draw" });
    s = pick(s, "decline");
    s = toCorpAction(s);
    const credits = s.corp.credits;
    // R&D has no ice protecting it: install cost 0 (CR 8.5.11a).
    s = corpInstall(s, ENIGMA, { ice: "rd" });

    expect(s.corp.credits).toBe(credits + 1);
  });
});
