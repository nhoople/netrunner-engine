/**
 * BANGUN: When Disaster Strikes: "You may install agendas faceup. (This
 * does not make their abilities active.)"
 *
 * Corp cards are installed facedown (CR 8.5.2); the card text lets the
 * Corp choose faceup for an agenda, and card text wins (CR 1.2.1). "May"
 * leaves facedown open. The choice is part of any install of an agenda,
 * the basic install action (CR 5.6.2b) and an ability's install from HQ
 * (CR 8.5.16a: the card is placed with the face it will have). A faceup
 * card is open to both players (CR 1.21.1); a facedown installed card is
 * not open to the Runner (CR 10.2.2a).
 *
 * Setup by legal moves: BANGUN is the Corp's identity, the Corp at its
 * first action of turn 1, with agendas, an asset and Top-Down Solutions in
 * HQ.
 *
 * Option ids: `choose-card:<id>` picks a card, `install-dest:<server>`
 * installs facedown and `install-dest:<server>:faceup` faceup
 * (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { act, newGame, play, serverOf } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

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

const HQ = [
  "top-down-solutions",
  "hostile-takeover",
  "project-atlas",
  "pad-campaign",
];

/** The basic install actions listed for `cardId` into a new remote. */
function installs(s: GameState, cardId: string) {
  return legalActions(s).filter(
    (a): a is Extract<Action, { type: "basic_install" }> =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.destination.kind === "new_remote",
  );
}

/** The title the Runner sees on `cardId` in its server's root. */
function runnerSeesTitle(s: GameState, cardId: string): string | null {
  const server = serverOf(s, cardId);
  const view = engineIdView(s, "runner").servers.find((x) => x.id === server);
  expect(view?.root.length, `cards the Runner sees in ${server}`).toBe(1);
  return view!.root[0]!.title;
}

describe("BANGUN lets the Corp install agendas faceup or facedown (CR 1.2.1, 8.5.2)", () => {
  it("the basic install action offers an agenda faceup and facedown, an asset facedown only", () => {
    const s = newGame({ corpIdentity: "bangun-when-disaster-strikes", hq: HQ });
    const agenda = installs(s, "hostile-takeover-1");
    expect(agenda.map((a) => a.faceup === true).sort()).toEqual([false, true]);
    const asset = installs(s, "pad-campaign-1");
    expect(asset.some((a) => a.faceup === true)).toBe(false);
    expect(asset.length).toBeGreaterThan(0);
  });

  it("control: without BANGUN, the basic install action offers an agenda facedown only (CR 8.5.2)", () => {
    const s = newGame({ hq: HQ });
    const agenda = installs(s, "hostile-takeover-1");
    expect(agenda.length).toBeGreaterThan(0);
    expect(agenda.some((a) => a.faceup === true)).toBe(false);
  });

  it("an agenda installed faceup by the basic action is faceup and the Runner sees it (CR 1.21.1)", () => {
    let s = newGame({ corpIdentity: "bangun-when-disaster-strikes", hq: HQ });
    s = act(s, {
      type: "basic_install",
      cardId: "hostile-takeover-1",
      destination: { kind: "new_remote" },
      faceup: true,
    });
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(true);
    expect(runnerSeesTitle(s, "hostile-takeover-1")).toBe("Hostile Takeover");
  });

  it("an agenda installed facedown by the basic action stays hidden from the Runner (CR 10.2.2a)", () => {
    let s = newGame({ corpIdentity: "bangun-when-disaster-strikes", hq: HQ });
    s = act(s, {
      type: "basic_install",
      cardId: "hostile-takeover-1",
      destination: { kind: "new_remote" },
    });
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(false);
    expect(runnerSeesTitle(s, "hostile-takeover-1")).toBeNull();
  });

  it("an ability's install from HQ (Top-Down Solutions) offers an agenda faceup and facedown, and installs it faceup when chosen (CR 8.5.16a)", () => {
    let s = newGame({ corpIdentity: "bangun-when-disaster-strikes", hq: HQ });
    s = play(s, "top-down-solutions-1");
    s = choose(s, "choose-card:project-atlas-1");
    expect(optionIds(s)).toContain(`install-dest:${NEW}`);
    expect(optionIds(s)).toContain(`install-dest:${NEW}:faceup`);
    s = choose(s, `install-dest:${NEW}:faceup`);
    expect(s.cards["project-atlas-1"]!.faceup).toBe(true);
    expect(runnerSeesTitle(s, "project-atlas-1")).toBe("Project Atlas");
  });

  it("an ability's install from HQ installs the agenda facedown when the Corp does not choose faceup (CR 8.5.2)", () => {
    let s = newGame({ corpIdentity: "bangun-when-disaster-strikes", hq: HQ });
    s = play(s, "top-down-solutions-1");
    s = choose(s, "choose-card:project-atlas-1");
    s = choose(s, `install-dest:${NEW}`);
    expect(s.cards["project-atlas-1"]!.faceup).toBe(false);
    expect(runnerSeesTitle(s, "project-atlas-1")).toBeNull();
  });
});
