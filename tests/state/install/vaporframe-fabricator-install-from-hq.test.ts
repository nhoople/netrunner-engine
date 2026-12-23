/**
 * Vaporframe Fabricator: "Once per turn → [click]: Install 1 card from HQ,
 * ignoring all costs. When the Runner trashes this asset, you may install
 * 1 card from HQ, ignoring all costs. You cannot install that card in the
 * root of this server."
 *
 * Each install is a normal install (CR 8.5.16): the Corp declares any legal
 * destination, an existing server or a new remote (CR 8.5.2a), except
 * where the text forbids one; it trashes an asset already in a remote's
 * root when installing another (CR 8.5.6a); "ignoring all costs" makes the
 * install cost 0 (CR 1.16.5c), so ice protecting a server with ice costs
 * nothing (against CR 1.16.6b's 1 credit per ice). The card is installed
 * facedown and unrezzed (CR 8.5.2).
 *
 * Setup: on turn 1 the Corp installs and rezzes Vaporframe Fabricator
 * (remote-1) with an Ice Wall protecting it, and installs PAD Campaign
 * (remote-2).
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
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  atRunnerAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";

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

const VF = "vaporframe-fabricator-1";

/** The board above, at the end of the Corp's turn 1 actions. */
function board(hq: string[]): GameState {
  let s = newGame({
    hq: ["vaporframe-fabricator", "ice-wall", "pad-campaign", ...hq],
  });
  s = corpInstall(s, VF, "new");
  s = rez(s, VF);
  s = corpInstall(s, "ice-wall-1", { ice: "remote-1" });
  return corpInstall(s, "pad-campaign-1", "new");
}

/** The board, at the Corp's turn 2 with the click ability used. */
function clickInstall(hq: string[]): GameState {
  const s = toCorpAction(endTurn(board(hq)));
  return act(s, {
    type: "use_paid_ability",
    cardId: VF,
    abilityId: "vaporframe-click-install",
  });
}

/**
 * The board, the Runner's turn 1: a run on remote-1 past the unrezzed Ice
 * Wall, Vaporframe Fabricator accessed and trashed (paying its trash cost),
 * on to the Corp's install choice.
 */
function runnerTrashes(hq: string[]): GameState {
  let s = startRun(board(hq), "remote-1", "breach", null);
  s = must(s, { type: "access_card", cardId: VF });
  s = must(s, { type: "trash_accessed", cardId: VF });
  expect(s.corp.discardPile).toContain(VF);
  s = drive(s, atRunnerAction);
  expect(s.pendingChoice?.chooser).toBe("corp");
  return s;
}

describe("Vaporframe Fabricator's click ability installs from HQ ignoring all costs (CR 8.5.2a, 8.5.6a, 1.16.5c)", () => {
  it("offers ice every server to protect and a new remote (CR 8.5.2a, 8.5.2d)", () => {
    let s = clickInstall(["enigma"]);
    s = chooseCard(s, "enigma-1");
    expect(destinations(s)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", "remote-1", "remote-2"]),
    );
  });

  it("installing an asset in a root that holds an asset trashes the old one, and the new one is facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    let s = clickInstall(["rashida-jaheem"]);
    s = chooseCard(s, "rashida-jaheem-1");
    s = installTo(s, "remote-2", "pad-campaign-1");
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.servers["remote-2"]!.root).toEqual(["rashida-jaheem-1"]);
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === "remote-2")!
      .root.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: null, rezzed: false }]);
  });

  it("ice protecting a server with 1 ice costs nothing, ignoring all costs (CR 1.16.5c)", () => {
    let s = clickInstall(["enigma"]);
    s = chooseCard(s, "enigma-1");
    const credits = s.corp.credits;
    s = installTo(s, "remote-1");
    expect(s.servers["remote-1"]!.ice).toContain("enigma-1");
    expect(s.corp.credits).toBe(credits);
  });
});

describe("When the Runner trashes Vaporframe Fabricator, the Corp may install from HQ, not in the root of its server (CR 8.5.2a, 1.16.5c)", () => {
  it("offers an upgrade the root of every server but Vaporframe's own, and a new remote (CR 8.5.2c, printed text)", () => {
    let s = runnerTrashes(["ash-2x3zb9cy"]);
    s = chooseCard(s, "ash-2x3zb9cy-1");
    expect(destinations(s)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", "remote-2"]),
    );
  });

  it("offers ice every server to protect, Vaporframe's own included, and a new remote (CR 8.5.2a, 8.5.2d)", () => {
    let s = runnerTrashes(["enigma"]);
    s = chooseCard(s, "enigma-1");
    expect(destinations(s)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", "remote-1", "remote-2"]),
    );
  });

  it("ice protecting Vaporframe's server, which has 1 ice, costs nothing, ignoring all costs (CR 1.16.5c)", () => {
    let s = runnerTrashes(["enigma"]);
    s = chooseCard(s, "enigma-1");
    const credits = s.corp.credits;
    s = installTo(s, "remote-1");
    expect(s.servers["remote-1"]!.ice).toContain("enigma-1");
    expect(s.corp.credits).toBe(credits);
  });
});
