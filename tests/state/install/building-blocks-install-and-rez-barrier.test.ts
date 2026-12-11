/**
 * Building Blocks installs and rezzes a barrier as a normal install (R33).
 *
 * Building Blocks (operation, play cost 5): "Reveal a barrier from HQ.
 * Install and rez it, ignoring all costs."
 *
 * - Only a barrier from HQ may be chosen (the printed text).
 * - "Install and rez" is a normal install followed by a rez (CR 8.5.15):
 *   the Corp chooses any server for the ice, an existing one or a new
 *   remote (CR 8.5.2a), and it goes outermost (CR 8.5.2d).
 * - "Ignoring all costs" makes the install cost (1 per ice already
 *   protecting the server, CR 8.5.11a) and the rez cost 0 (CR 1.16.5c).
 * - The install meets "whenever you install" conditions (CR 8.5.16f):
 *   Haas-Bioroid: Engineering the Future, "The first time you install a
 *   card each turn, gain 1[credit]."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  play,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

const BB = "building-blocks-1";

/** The servers a destination choice offers, each once ("__new_remote__" for a new one). */
function offeredServers(s: GameState): string[] {
  const ids = optionIds(s).filter((id) => id.startsWith("install-dest"));
  return anyOrder([...new Set(ids.map((id) => id.split(":")[1]!))]);
}

/**
 * Turn 1: Enigma protecting HQ and PAD Campaign in a new remote, then
 * Building Blocks played with its whole play cost (the Corp's 5 credits).
 * HQ still holds Ice Wall and Wall of Static (barriers), Tollbooth (a code
 * gate) and Hostile Takeover (an agenda).
 */
function playBuildingBlocks() {
  let s = newGame({
    hq: [
      "building-blocks",
      "enigma",
      "pad-campaign",
      "ice-wall",
      "wall-of-static",
      "tollbooth",
      "hostile-takeover",
    ],
  });
  s = corpInstall(s, "enigma-1", { ice: "hq" });
  s = corpInstall(s, "pad-campaign-1", "new");
  expect(s.corp.credits).toBe(5);
  s = play(s, BB);
  return s;
}

describe("Building Blocks installs and rezzes a barrier from HQ, ignoring all costs (CR 8.5.15, 8.5.2a, 1.16.5c)", () => {
  it("offers only the barriers in HQ", () => {
    const s = playBuildingBlocks();
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["choose-card:ice-wall-1", "choose-card:wall-of-static-1"]),
    );
  });

  it("offers every server, existing or new, as the destination (CR 8.5.2a)", () => {
    let s = playBuildingBlocks();
    s = pick(s, "wall-of-static-1");
    expect(offeredServers(s)).toEqual(
      anyOrder(["__new_remote__", "hq", "rd", "archives", "remote-1"]),
    );
  });

  it("installs the barrier outermost on HQ and rezzes it, paying nothing for the install (1) or the rez (3) (CR 8.5.15, 8.5.2d, 1.16.5c)", () => {
    let s = playBuildingBlocks();
    // The play cost took all 5 credits.
    expect(s.corp.credits).toBe(0);
    s = pick(s, "wall-of-static-1");
    s = pick(s, "install-dest:hq");
    s = toCorpAction(s);

    expect(s.servers.hq.ice).toEqual(["wall-of-static-1", "enigma-1"]);
    expect(s.cards["wall-of-static-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
  });

  it("installs the barrier in a new remote, which it creates (CR 8.5.16e)", () => {
    let s = playBuildingBlocks();
    s = pick(s, "ice-wall-1");
    s = pick(s, "install-dest:__new_remote__");
    s = toCorpAction(s);

    const server = serverOf(s, "ice-wall-1");
    expect(server).not.toBe("remote-1");
    expect(s.servers[server]!.ice).toEqual(["ice-wall-1"]);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  });

  it("as the first install of the turn, gains 1 from Engineering the Future (CR 8.5.16f)", () => {
    let s = newGame({
      hq: ["building-blocks", "ice-wall"],
      corpIdentity: "haas-bioroid-engineering-the-future",
    });
    expect(s.corp.credits).toBe(5);
    s = play(s, BB);
    s = pick(s, "ice-wall-1");
    s = pick(s, "install-dest:rd");
    s = toCorpAction(s);

    expect(s.servers.rd.ice).toEqual(["ice-wall-1"]);
    // 5 - 5 (play cost) + 1 (Engineering the Future).
    expect(s.corp.credits).toBe(1);
  });
});
