/**
 * Director Haas' Pet Project: "When you score this agenda, you may create a
 * new remote server by installing up to 3 cards from HQ and/or Archives in
 * the root of and/or protecting that server, ignoring all install costs."
 *
 * Each install is a normal install (CR 8.5.5, 8.5.16): facedown and
 * unrezzed (CR 8.5.2), ice outermost (CR 8.5.2d), an asset where an asset
 * already is trashes it (CR 8.5.6a), and "when installed" and "first time
 * you install" abilities meet their conditions (CR 8.5.16f). The text sends
 * every card to the one new server and removes the install costs
 * (CR 1.16.5a). The server exists only once a card goes in it (CR 8.5.16e).
 *
 * Setup by legal moves: turn 1, PAD Campaign in a new remote, Adonis
 * Campaign installed over it (PAD Campaign goes to Archives, CR 8.5.6a), and
 * the agenda in another new remote; turn 2, three advances and the score.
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
  advance,
  corpInstall,
  endTurn,
  newGame,
  score,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  atCorpAction,
  drive,
  optionIds,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HAAS = "director-haas-pet-project-1";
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

/** Declare `server` without asking to trash cards there first. */
function declare(s: GameState, server: string): GameState {
  const plain = `install-dest:${server}`;
  if (optionIds(s).includes(plain)) return choose(s, plain);
  return choose(s, `install-dest-trash:${server}`);
}

/**
 * Test-local: from the Corp's turn to the Corp's next action. The Runner
 * takes a credit with each click; at the Corp's turn start a one-option
 * "continue" choice can open while a card is in Archives, which this
 * answers (no shared helper does yet).
 */
function nextCorpTurn(s: GameState): GameState {
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  if (s.pendingChoice) {
    expect(optionIds(s)).toEqual(["continue"]);
    s = act(s, { type: "choose_option", optionId: "continue" });
  }
  return toCorpAction(s);
}

/**
 * Turn 2, the agenda just scored: the Corp is choosing the first card to
 * install. PAD Campaign is in Archives, Adonis Campaign in `adonisServer`.
 */
function scored(corpIdentity?: string): {
  s: GameState;
  adonisServer: string;
} {
  let s = newGame({
    ...(corpIdentity ? { corpIdentity } : {}),
    hq: [
      "director-haas-pet-project",
      "pad-campaign",
      "adonis-campaign",
      "ice-wall",
      "enigma",
      "launch-campaign",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  const adonisServer = serverOf(s, "pad-campaign-1");
  s = corpInstall(s, "adonis-campaign-1", { root: adonisServer });
  if (s.pendingChoice) {
    s = act(s, {
      type: "choose_option",
      optionId: "cost-card:pad-campaign-1",
    });
  }
  expect(s.corp.discardPile).toContain("pad-campaign-1");
  s = corpInstall(s, HAAS, "new");
  s = nextCorpTurn(s);
  for (let i = 0; i < 3; i++) s = advance(s, HAAS);
  s = score(s, HAAS);
  expect(s.corp.scoreArea).toContain(HAAS);
  return { s, adonisServer };
}

describe("Director Haas' Pet Project installs into one new remote server (CR 8.5.2a, 8.5.16)", () => {
  it("a card from Archives and two ice from HQ all go to the one new server: root card in its root, the later ice outermost, all facedown and unrezzed (CR 8.5.2, 8.5.2d, 8.5.16e)", () => {
    const { s, adonisServer } = scored();
    expect(optionIds(s)).toContain("choose-card:pad-campaign-1");
    let t = choose(s, "choose-card:pad-campaign-1");
    expect(destinations(t)).toEqual([NEW]);
    t = declare(t, NEW);
    const server = serverOf(t, "pad-campaign-1");
    expect(server).not.toBe(adonisServer);
    t = choose(t, "choose-card:ice-wall-1");
    // Only the server the first card created: not Adonis Campaign's, not a central.
    expect(destinations(t)).toEqual([server]);
    t = declare(t, server);
    t = choose(t, "choose-card:enigma-1");
    expect(destinations(t)).toEqual([server]);
    t = declare(t, server);
    expect(t.servers[server as never]).toEqual({
      id: server,
      kind: "remote",
      ice: ["enigma-1", "ice-wall-1"],
      root: ["pad-campaign-1"],
    });
    for (const id of ["pad-campaign-1", "ice-wall-1", "enigma-1"]) {
      expect(t.cards[id]!.faceup, id).toBe(false);
      expect(t.cards[id]!.rezzed, id).toBe(false);
    }
  });

  it("ignoring all install costs: Enigma, the second ice protecting the server, costs no credits (CR 1.16.5a, 1.16.6b)", () => {
    const { s } = scored();
    const credits = s.corp.credits;
    let t = choose(s, "choose-card:ice-wall-1");
    t = declare(t, NEW);
    const server = serverOf(t, "ice-wall-1");
    t = choose(t, "choose-card:enigma-1");
    t = declare(t, server);
    expect(t.servers[server as never]!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(t.corp.credits).toBe(credits);
  });

  it("installing no card creates no server (CR 8.5.16e)", () => {
    const { s } = scored();
    const servers = Object.keys(s.servers);
    const t = choose(s, "choose-cards-done");
    expect(t.pendingChoice).toBeFalsy();
    expect(anyOrder(Object.keys(t.servers))).toEqual(anyOrder(servers));
    expect(t.corp.hand).toEqual(s.corp.hand);
  });

  it("a second asset installed in the new server's root trashes the first (CR 8.5.6a)", () => {
    const { s } = scored();
    let t = choose(s, "choose-card:pad-campaign-1");
    t = declare(t, NEW);
    const server = serverOf(t, "pad-campaign-1");
    t = choose(t, "choose-card:launch-campaign-1");
    t = declare(t, server);
    // The trash is required: answer a one-card pick if the engine asks.
    if (optionIds(t).includes("choose-card:pad-campaign-1")) {
      t = choose(t, "choose-card:pad-campaign-1");
    }
    expect(t.servers[server as never]!.root).toEqual(["launch-campaign-1"]);
    expect(t.corp.discardPile).toContain("pad-campaign-1");
  });

  it('with Engineering the Future, "the first time you install a card each turn, gain 1" fires once, on the first of these installs (CR 8.5.16f)', () => {
    const { s } = scored("haas-bioroid-engineering-the-future");
    const credits = s.corp.credits;
    let t = choose(s, "choose-card:ice-wall-1");
    t = declare(t, NEW);
    expect(t.corp.credits).toBe(credits + 1);
    const server = serverOf(t, "ice-wall-1");
    t = choose(t, "choose-card:pad-campaign-1");
    t = declare(t, server);
    t = choose(t, "choose-card:enigma-1");
    t = declare(t, server);
    expect(t.corp.credits).toBe(credits + 1);
  });
});
