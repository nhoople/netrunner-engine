/**
 * Janaína "JK" Dumont Kindelán: "[click], add this asset to HQ: Take all
 * credits from this asset. You may install 1 card from HQ."
 *
 * The install is a normal install (CR 8.5.16): the Corp declares any legal
 * destination, an existing server or a new remote (CR 8.5.2a), trashes an
 * asset already in a remote's root when installing another (CR 8.5.6a),
 * pays the install cost (CR 1.16.6b), and "when installed" abilities meet
 * their trigger conditions (CR 8.5.16f). The card is installed facedown
 * and unrezzed (CR 8.5.2).
 *
 * Setup: on turn 1 the Corp installs and rezzes JK (remote-1) and installs
 * PAD Campaign with an Ice Wall protecting it (remote-2); on turn 2 it uses
 * JK's ability.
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
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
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

const JK = "janaina-jk-dumont-kindelan-1";

/** The board above, at the Corp's turn 2 with JK's ability used. */
function jkWithBoard(hq: string[], identity?: string): GameState {
  let s = newGame({
    hq: ["janaina-jk-dumont-kindelan", "pad-campaign", "ice-wall", ...hq],
    ...(identity ? { corpIdentity: identity } : {}),
  });
  s = corpInstall(s, JK, "new");
  s = rez(s, JK);
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "remote-2" });
  s = toCorpAction(endTurn(s));
  return act(s, {
    type: "use_paid_ability",
    cardId: JK,
    abilityId: "janaina-take",
  });
}

describe("JK's ability installs from HQ as a normal install (CR 8.5.2a, 8.5.6a, 8.5.16)", () => {
  it("offers ice every server to protect and a new remote (CR 8.5.2a, 8.5.2d)", () => {
    let s = jkWithBoard(["enigma"]);
    s = chooseCard(s, "enigma-1");
    expect(destinations(s)).toEqual(
      expect.arrayContaining([NEW, "hq", "rd", "archives", "remote-2"]),
    );
  });

  it("installing an asset in a root that holds an asset trashes the old one, and the new one is facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    let s = jkWithBoard(["rashida-jaheem"]);
    s = chooseCard(s, "rashida-jaheem-1");
    s = installTo(s, "remote-2", "pad-campaign-1");
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.servers["remote-2"]!.root).toEqual(["rashida-jaheem-1"]);
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === "remote-2")!
      .root.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: null, rezzed: false }]);
  });

  it("installing ice protecting a server with 1 ice costs 1 credit (CR 1.16.6b, 8.5.16d)", () => {
    let s = jkWithBoard(["enigma"]);
    s = chooseCard(s, "enigma-1");
    const before = snapshot(s);
    s = installTo(s, "remote-2");
    expect(s.servers["remote-2"]!.ice).toContain("enigma-1");
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  it("the install meets Engineering the Future's trigger: the first install of the turn gains 1 credit (CR 8.5.16f)", () => {
    let s = jkWithBoard(
      ["rashida-jaheem"],
      "haas-bioroid-engineering-the-future",
    );
    s = chooseCard(s, "rashida-jaheem-1");
    const before = snapshot(s);
    s = installTo(s, NEW);
    expect(s.cards["rashida-jaheem-1"]!.zone).toMatch(
      /^server:remote-\d+:root$/,
    );
    expectStateDelta(before, s, { "corp.credits": 1 });
  });
});
