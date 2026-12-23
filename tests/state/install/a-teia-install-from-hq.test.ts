/**
 * A Teia: IP Recovery: "Limit 2 remote servers. The first time each turn
 * you install a card in the root of or protecting a remote server, you may
 * install 1 card from HQ in the root of or protecting another remote
 * server, ignoring all costs. …"
 *
 * The second install is a normal install (CR 8.5.16) limited by the text:
 * the destination is a remote server other than the first card's, and a
 * new remote cannot be created above the limit of 2 (CR 4.6.8f). It trashes
 * an asset already in that remote's root when installing another
 * (CR 8.5.6a), and "ignoring all costs" makes the install cost 0
 * (CR 1.16.5c), so ice protecting a server with ice costs nothing (against
 * CR 1.16.6b's 1 credit per ice). The card is installed facedown and
 * unrezzed (CR 8.5.2).
 *
 * Setup: on turn 1 the Corp installs PAD Campaign (remote-1), declining A
 * Teia's install, then Rashida Jaheem with an Ice Wall protecting it
 * (remote-2). On turn 2 it installs Enigma protecting remote-1, the first
 * remote install of the turn, and A Teia's install opens.
 *
 * Option ids: `choose-card:<id>` picks the card, `choose-cards-done`
 * declines, `install-dest:<server>` or `install-dest-trash:<server>`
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
import {
  corpInstall,
  endTurn,
  newGame,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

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

/** The board above, at the Corp's turn 2 with A Teia's install open. */
function teiaWithBoard(hq: string[]): GameState {
  let s = newGame({
    hq: ["pad-campaign", "rashida-jaheem", "ice-wall", "enigma", ...hq],
    corpIdentity: "a-teia-ip-recovery",
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = must(s, { type: "choose_option", optionId: "choose-cards-done" });
  s = corpInstall(s, "rashida-jaheem-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "remote-2" });
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "enigma-1", { ice: "remote-1" });
  expect(s.pendingChoice?.chooser).toBe("corp");
  return s;
}

describe("A Teia installs from HQ in or protecting another remote server, ignoring all costs (CR 8.5.2a, 8.5.6a, 4.6.8f, 1.16.5c)", () => {
  it("offers ice only the other remote: not the first card's remote, no central server, no third remote (printed text, CR 4.6.8f)", () => {
    let s = teiaWithBoard(["ice-wall"]);
    s = chooseCard(s, "ice-wall-2");
    expect(destinations(s)).toEqual(["remote-2"]);
  });

  it("ice protecting the other remote, which has 1 ice, costs nothing, ignoring all costs (CR 1.16.5c)", () => {
    let s = teiaWithBoard(["ice-wall"]);
    s = chooseCard(s, "ice-wall-2");
    const credits = s.corp.credits;
    s = installTo(s, "remote-2");
    expect(s.servers["remote-2"]!.ice).toContain("ice-wall-2");
    expect(s.corp.credits).toBe(credits);
  });

  it("installing an asset in the other remote's root trashes the asset there, and the new one is facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    let s = teiaWithBoard(["pad-campaign"]);
    s = chooseCard(s, "pad-campaign-2");
    expect(destinations(s)).toEqual(["remote-2"]);
    s = installTo(s, "remote-2", "rashida-jaheem-1");
    expect(s.corp.discardPile).toContain("rashida-jaheem-1");
    expect(s.servers["remote-2"]!.root).toEqual(["pad-campaign-2"]);
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === "remote-2")!
      .root.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: null, rezzed: false }]);
  });
});
