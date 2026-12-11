/**
 * Political Dealings installs a drawn agenda as a normal install (R33).
 *
 * Political Dealings: "Whenever you draw an agenda, you may reveal and
 * install it."
 *
 * - The Corp chooses the destination (CR 8.5.2a): the root of an existing
 *   remote server or a new remote; an agenda always goes in a remote root
 *   (CR 8.5.2b).
 * - Into a root that holds an asset or agenda, that card must be trashed
 *   first (CR 8.5.6a, 8.5.16c).
 * - The agenda is installed facedown and unrezzed (CR 8.5.2).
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

const PD = "political-dealings-1";
const PAD = "pad-campaign-1";
const SLEEPERS = "domestic-sleepers-1";

/** The servers a destination choice offers, each once ("__new_remote__" for a new one). */
function offeredServers(s: GameState): string[] {
  const ids = optionIds(s).filter((id) => id.startsWith("install-dest"));
  return anyOrder([...new Set(ids.map((id) => id.split(":")[1]!))]);
}

/**
 * Turn 1: Political Dealings rezzed in one new remote, PAD Campaign in
 * another, then the Corp draws Domestic Sleepers (an agenda) with its last
 * click and accepts the offer to reveal and install it.
 */
function drawAgendaAndAccept() {
  let s = newGame({
    hq: ["political-dealings", "pad-campaign"],
    rd: ["hedge-fund", "domestic-sleepers"],
  });
  s = corpInstall(s, PD, "new");
  s = rez(s, PD);
  s = corpInstall(s, PAD, "new");
  const pdServer = serverOf(s, PD);
  const padServer = serverOf(s, PAD);
  s = act(s, { type: "basic_draw" });
  s = pick(s, "install");
  return { s, pdServer, padServer };
}

describe("Political Dealings installs a drawn agenda as a normal install (CR 8.5.2, 8.5.2a, 8.5.2b, 8.5.6a)", () => {
  it("offers a new remote and the root of each remote server, and no central root (CR 8.5.2a, 8.5.2b)", () => {
    const { s, pdServer, padServer } = drawAgendaAndAccept();
    expect(offeredServers(s)).toEqual(
      anyOrder(["__new_remote__", pdServer, padServer]),
    );
  });

  it("into PAD Campaign's root, trashes PAD Campaign and installs the agenda facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    const setup = drawAgendaAndAccept();
    let s = setup.s;
    const { padServer } = setup;
    s = pick(s, `:${padServer}`);
    if (s.pendingChoice) s = pick(s, PAD);

    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.servers[padServer]!.root).toEqual([SLEEPERS]);
    expect(s.cards[SLEEPERS]!.faceup).toBe(false);
    expect(s.cards[SLEEPERS]!.rezzed).toBe(false);
  });

  it("into a new remote, creates the server with the agenda facedown in its root (CR 8.5.16e, 8.5.2)", () => {
    const setup = drawAgendaAndAccept();
    let s = setup.s;
    const { pdServer, padServer } = setup;
    s = pick(s, "install-dest:__new_remote__");

    const server = serverOf(s, SLEEPERS);
    expect([pdServer, padServer]).not.toContain(server);
    expect(s.servers[server]!.root).toEqual([SLEEPERS]);
    expect(s.cards[SLEEPERS]!.faceup).toBe(false);
    expect(s.cards[PAD]!.zone).toBe(`server:${padServer}:root`);
  });

  it("as the first install of the turn, gains 1 from Engineering the Future (CR 8.5.16f)", () => {
    let s = newGame({
      hq: ["political-dealings"],
      rd: ["hedge-fund", "hedge-fund", "domestic-sleepers"],
      corpIdentity: "haas-bioroid-engineering-the-future",
    });
    s = corpInstall(s, PD, "new");
    s = rez(s, PD);
    s = toCorpAction(endTurn(s));
    const credits = s.corp.credits;
    s = act(s, { type: "basic_draw" });
    s = pick(s, "install");
    s = pick(s, "install-dest:__new_remote__");

    expect(s.cards[SLEEPERS]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.corp.credits).toBe(credits + 1);
  });
});
