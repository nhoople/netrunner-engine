/**
 * New Construction: "Whenever you advance this agenda, you may install 1
 * card from HQ in the root of a new server. If there are 5 or more hosted
 * advancement counters, rez that card, ignoring all costs."
 *
 * The install is a normal install (CR 8.5.16) limited by the text to a new
 * remote server (CR 8.5.2a, 8.5.16e): no existing server, and no central
 * server's root even for an upgrade, which could otherwise go there
 * (CR 8.5.2c). The card is installed facedown and unrezzed (CR 8.5.2)
 * unless New Construction has 5 or more advancement counters; then it is
 * rezzed ignoring all costs, so the rez costs nothing (CR 1.16.5c).
 *
 * Setup: on turn 1 the Corp installs PAD Campaign (remote-1) and New
 * Construction (remote-2) and advances it.
 *
 * Option ids: `accept`/`decline` answer the "you may", `choose-card:<id>`
 * picks the card, `install-dest:<server>` declares the destination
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
  advance,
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

const NC = "new-construction-1";

/** Advance New Construction and answer its "you may install" with `answer`. */
function advanceNc(s: GameState, answer: "accept" | "decline"): GameState {
  s = advance(s, NC);
  return must(s, { type: "choose_option", optionId: answer });
}

/** Turn 1: the board above, New Construction advanced once, the install accepted. */
function advancedOnce(hq: string[]): GameState {
  let s = newGame({ hq: ["new-construction", "pad-campaign", ...hq] });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, NC, "new");
  return advanceNc(s, "accept");
}

describe("New Construction installs from HQ in the root of a new server (CR 8.5.2a, 8.5.16e, 1.16.5c)", () => {
  it("offers an upgrade only a new remote: no existing server, no central server (printed text, CR 8.5.2a)", () => {
    let s = advancedOnce(["ash-2x3zb9cy"]);
    s = chooseCard(s, "ash-2x3zb9cy-1");
    expect(destinations(s)).toEqual([NEW]);
  });

  it("offers an asset only a new remote, not the existing remote (printed text, CR 8.5.2a)", () => {
    let s = advancedOnce(["rashida-jaheem"]);
    s = chooseCard(s, "rashida-jaheem-1");
    expect(destinations(s)).toEqual([NEW]);
  });

  it("with fewer than 5 counters the card goes to a new server facedown and unrezzed (CR 8.5.16e, 8.5.2)", () => {
    let s = advancedOnce(["rashida-jaheem"]);
    s = chooseCard(s, "rashida-jaheem-1");
    s = installTo(s, NEW);
    const where = /^server:(remote-\d+):root$/.exec(
      s.cards["rashida-jaheem-1"]!.zone,
    )?.[1];
    expect(where).toBeDefined();
    expect(["remote-1", "remote-2"]).not.toContain(where);
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === where)!
      .root.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: null, rezzed: false }]);
  });

  it("with 5 counters the card is rezzed, ignoring its rez cost (CR 1.16.5c)", () => {
    let s = newGame({ hq: ["new-construction", "pad-campaign"] });
    s = corpInstall(s, NC, "new");
    s = advanceNc(s, "decline");
    s = advanceNc(s, "decline");
    s = toCorpAction(endTurn(s));
    s = advanceNc(s, "decline");
    s = advanceNc(s, "decline");
    s = advanceNc(s, "accept");
    expect(s.cards[NC]!.advancementCounters).toBe(5);
    s = chooseCard(s, "pad-campaign-1");
    const credits = s.corp.credits;
    s = installTo(s, NEW);
    const where = /^server:(remote-\d+):root$/.exec(
      s.cards["pad-campaign-1"]!.zone,
    )?.[1];
    expect(where).toBeDefined();
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === where)!
      .root.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: "PAD Campaign", rezzed: true }]);
    expect(s.corp.credits).toBe(credits);
  });
});
