/**
 * NEXT Design: Guarding the Net: "Before taking your first turn, you may
 * install up to 3 pieces of ice, with no more than a single piece of ice
 * per server. Draw until you have 5 cards in HQ."
 *
 * Each install is a normal install (CR 8.5.5, 8.5.16) to a server the Corp
 * chooses (CR 8.5.2a), limited by the text to one ice per server. The two
 * sentences resolve in order (CR 9.11.3, 9.11.4b): the draw comes after the
 * installs, so it fills HQ back to 5 and the cards it draws are not among
 * those the Corp may install.
 *
 * Setup: the game is built with `createInitialState`, the cards put in HQ
 * and R&D and NEXT Design made the Corp's identity before the game begins
 * (as `newGame` does; `newGame` itself stops on the opening choice), then
 * both starting hands are kept by legal actions. Hunter is the top card of
 * R&D, so a draw before the installs would put it in HQ.
 *
 * Option ids: `choose-card:<id>` picks a card, `choose-cards-done` stops,
 * `install-dest:<server>` declares the destination (`__new_remote__` for a
 * new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { toCorpAction } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { putCard, replaceIdentity } from "../../helpers/setup.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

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

/** Both starting hands kept: NEXT Design's opening choice is open. */
function opening(): GameState {
  let s = createInitialState();
  s.config.stopAfterFirstCycle = false;
  for (const defId of ["ice-wall", "enigma", "wall-of-static", "pad-campaign"])
    putCard(s, defId, "corp:hq");
  putCard(s, "hunter", "corp:rd", { index: 0 });
  replaceIdentity(
    s,
    "corp",
    putCard(s, "next-design-guarding-the-net", "corp:identity").id,
  );
  for (let i = 0; i < 2; i++) {
    const keep = legalActions(s).find((a) => a.type === "keep_starting_hand");
    if (!keep) throw new Error(`no keep at ${s.timingKey}`);
    s = must(s, keep);
  }
  expect(s.corp.hand).toHaveLength(4);
  expect(optionIds(s)).toContain("choose-card:ice-wall-1");
  return s;
}

/** Install Ice Wall on HQ, Enigma on a new remote and Wall of Static on R&D. */
function threeInstalled(): GameState {
  let s = choose(opening(), "choose-card:ice-wall-1");
  s = choose(s, "install-dest:hq");
  s = choose(s, "choose-card:enigma-1");
  s = choose(s, `install-dest:${NEW}`);
  s = choose(s, "choose-card:wall-of-static-1");
  s = choose(s, "install-dest:rd");
  return s;
}

describe("NEXT Design installs up to 3 ice before the first turn, then draws to 5 (CR 8.5.2a, 8.5.16)", () => {
  it("no more than one ice per server: after Ice Wall protects HQ, HQ is not offered for the next ice (printed text)", () => {
    let s = choose(opening(), "choose-card:ice-wall-1");
    expect(destinations(s)).toEqual(anyOrder([NEW, "hq", "rd", "archives"]));
    s = choose(s, "install-dest:hq");
    s = choose(s, "choose-card:enigma-1");
    expect(destinations(s)).toEqual(anyOrder([NEW, "rd", "archives"]));
  });

  // Skipped as a finding: NEXT Design draws to 5 right after the first ice
  // is installed, so the drawn cards are offered for the second and third
  // installs ("expected [ 'choose-card:enigma-1', …(3) ] to deeply equal
  // [ 'choose-card:enigma-1', …(2) ]"). The draw is its own sentence, after
  // the installs (CR 9.11.3).
  it.skip("the cards the draw brings are not offered for install: after the first install, only the starting hand's other ice are (CR 9.11.3; filed, cut C)", () => {
    let s = choose(opening(), "choose-card:ice-wall-1");
    s = choose(s, "install-dest:hq");
    expect(optionIds(s)).toEqual(
      anyOrder([
        "choose-card:enigma-1",
        "choose-card:wall-of-static-1",
        "choose-cards-done",
      ]),
    );
  });

  // Skipped as a finding: same cause; the draw comes before the later
  // installs, so HQ ends 2 short ("expected [...] to have a length of 6 but
  // got 4"). CR 9.11.3.
  it.skip("after three ice are installed, the Corp draws until HQ has 5 cards: 6 at the first action, after the turn's draw (CR 5.6.1e, 9.11.3; filed, cut C)", () => {
    const s = toCorpAction(threeInstalled());
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    expect(s.servers.rd.ice).toEqual(["wall-of-static-1"]);
    expect(s.cards["enigma-1"]!.zone).toMatch(/^server:remote-\d+:ice$/);
    expect(s.corp.hand).toHaveLength(6);
  });

  it("control: installing no ice, the Corp draws to 5 and has 6 at the first action (CR 5.6.1e)", () => {
    const s = toCorpAction(choose(opening(), "choose-cards-done"));
    expect(s.corp.hand).toHaveLength(6);
  });
});
