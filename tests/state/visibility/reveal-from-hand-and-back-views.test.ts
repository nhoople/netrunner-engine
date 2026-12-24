/**
 * Cards revealed from HQ or the grip and returned there, and the record of
 * a reveal each seat's view keeps.
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 1.21.6: it "remains visible to
 * the relevant player(s) until the entire ability is finished resolving or
 * the card moves to a different location." CR 1.21.3a: revealing a facedown
 * card does not count as turning it faceup; cards in a hidden zone are
 * neither (CR 1.21.1a). CR 10.2.2a: cards in HQ and the grip are hidden
 * information.
 * CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 * out its effects [...] If a player is specified to perform all or part of
 * an effect, the specified player carries out that part of the effect". CR
 * 1.14.5a: a condition about a particular player's effects is met only when
 * that player carries the effect out.
 *
 * - Celebrity Gift (Corp): "Reveal up to 5 cards in HQ. Gain 2 credits for
 *   each card you revealed this way." The Corp reveals its own cards.
 * - Focus Group (Corp): "Choose a card type, then reveal the grip. Choose a
 *   value for X [...]" The Corp reveals the Runner's cards.
 * - Enhanced Vision (Runner): "The first time you make a successful run each
 *   turn, the Corp reveals 1 card at random from HQ." The Corp is named.
 * - Embezzle (Runner): "[...] name asset, ice, operation or upgrade, then
 *   reveal 2 cards from HQ at random. Trash each revealed card that has the
 *   named type [...]" No player is named, so the Runner reveals.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const VIEWERS = ["corp", "runner", "spectator"] as const;

/** Whether `viewer`'s view carries `text` (a title or a quoted engine id). */
function names(s: GameState, viewer: Viewer, text: string): boolean {
  return JSON.stringify(engineIdView(s, viewer)).includes(text);
}

/** The same, leaving out the lists of past reveals and looks: what a player remembers. */
function namesOutsideRecords(
  s: GameState,
  viewer: Viewer,
  text: string,
): boolean {
  const view = { ...engineIdView(s, viewer), reveals: [], looks: [] };
  return JSON.stringify(view).includes(text);
}

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** The titles in `viewer`'s record of reveals by `source`, each reveal's cards together. */
function revealedTitles(s: GameState, viewer: Viewer, source: string) {
  return getPublicView(s, viewer)
    .reveals.filter((r) => r.sourceTitle === source)
    .flatMap((r) => r.cards.map((card) => card.title));
}

/** Each reveal in `viewer`'s record: its source, who carried it out and whose cards they were. */
function revealers(s: GameState, viewer: Viewer) {
  return getPublicView(s, viewer).reveals.map((r) => ({
    source: r.sourceTitle,
    revealedBy: r.revealedBy,
    cardsOf: r.by,
  }));
}

const HQ = ["enigma-1", "ice-wall-1", "tollbooth-1", "hostile-takeover-1"];

/** Neither the Runner's nor a spectator's view shows any card in HQ; the Corp's does. */
function expectHqHidden(s: GameState): void {
  expect(s.corp.hand.length).toBeGreaterThan(0);
  for (const id of s.corp.hand) {
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, `"${id}"`), `${viewer}: ${id}`).toBe(false);
      expect(
        namesOutsideRecords(s, viewer, s.cards[id]!.title),
        `${viewer}: ${s.cards[id]!.title}`,
      ).toBe(false);
    }
    expect(names(s, "corp", `"${id}"`), `corp: ${id}`).toBe(true);
  }
}

describe("Celebrity Gift: the Corp reveals 3 cards from HQ", () => {
  /** Celebrity Gift played, Enigma, Ice Wall and Tollbooth revealed; Hostile Takeover not. */
  function revealed(): GameState {
    let s = newGame({
      hq: [
        "celebrity-gift",
        "enigma",
        "ice-wall",
        "tollbooth",
        "hostile-takeover",
      ],
    });
    s = play(s, "celebrity-gift-1");
    for (const id of HQ.slice(0, 3)) s = choose(s, `choose-card:${id}`);
    s = choose(s, "choose-cards-done");
    expect(s.pendingChoice).toBeFalsy();
    return s;
  }

  it("every seat's record of the reveal names all 3 cards and not the card kept back (CR 1.21.3)", () => {
    const s = revealed();
    for (const viewer of VIEWERS) {
      expect(
        anyOrder(revealedTitles(s, viewer, "Celebrity Gift")),
        viewer,
      ).toEqual(anyOrder(["Enigma", "Ice Wall", "Tollbooth"]));
    }
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "Hostile Takeover"), viewer).toBe(false);
    }
  });

  it("the record names Celebrity Gift as the source and the Corp as the player who revealed its own cards (CR 1.14.5)", () => {
    const s = revealed();
    for (const viewer of VIEWERS) {
      const records = revealers(s, viewer);
      expect(records.length, viewer).toBeGreaterThan(0);
      for (const record of records) {
        expect(record, viewer).toEqual({
          source: "Celebrity Gift",
          revealedBy: "corp",
          cardsOf: "corp",
        });
      }
    }
  });

  it("once the ability has finished, the revealed cards are in HQ and hidden from the Runner and a spectator again (CR 1.21.3a, 1.21.6, 1.21.1a)", () => {
    const s = revealed();
    expect(s.corp.hand).toEqual(expect.arrayContaining(HQ));
    expectHqHidden(s);
  });
});

describe("Enhanced Vision: a Runner card makes the Corp reveal a card from HQ", () => {
  /** The Runner's first successful run of the turn, on empty Archives, has ended. */
  function afterRun(): GameState {
    let s = newGame({
      hq: ["enigma", "ice-wall", "tollbooth", "hostile-takeover"],
      grip: ["enhanced-vision"],
    });
    // The default cards leave HQ, so each card there has a printed title.
    setZone(s, "corp:hq", HQ);
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "enhanced-vision-1");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = drive(s, (x) => !x.run && x.timingKey === "runner.takeAction");
    expect(s.pendingChoice).toBeFalsy();
    return s;
  }

  it("every seat learns the same 1 card, a card in HQ (CR 1.21.3)", () => {
    const s = afterRun();
    const shown = revealedTitles(s, "runner", "Enhanced Vision");
    expect(shown).toHaveLength(1);
    expect(s.corp.hand.map((id) => s.cards[id]!.title)).toContain(shown[0]);
    for (const viewer of VIEWERS) {
      expect(revealedTitles(s, viewer, "Enhanced Vision"), viewer).toEqual(
        shown,
      );
    }
  });

  it("the record names Enhanced Vision as the source and the Corp as the player who revealed, since the card says the Corp reveals (CR 1.14.5, 1.14.5a)", () => {
    const s = afterRun();
    for (const viewer of VIEWERS) {
      expect(revealers(s, viewer), viewer).toEqual([
        { source: "Enhanced Vision", revealedBy: "corp", cardsOf: "corp" },
      ]);
    }
  });

  it("once the ability has finished, the revealed card is in HQ and hidden from the Runner and a spectator again (CR 1.21.3a, 1.21.6)", () => {
    const s = afterRun();
    expect(anyOrder(s.corp.hand)).toEqual(expect.arrayContaining(HQ));
    expectHqHidden(s);
  });
});

describe("Embezzle: the Runner reveals 2 cards from HQ at random", () => {
  /** The Runner names operation, which no card in HQ is, so both revealed cards stay in HQ. */
  function afterRun(): GameState {
    let s = newGame({
      hq: ["enigma", "ice-wall", "tollbooth", "hostile-takeover"],
      grip: ["embezzle"],
    });
    // The default cards leave HQ, so no card there is an operation.
    setZone(s, "corp:hq", HQ);
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "play_event", cardId: "embezzle-1", serverId: "hq" });
    s = drive(s, () => false);
    s = choose(s, "embezzle:operation");
    s = drive(s, (x) => !x.run && x.timingKey === "runner.takeAction");
    expect(s.pendingChoice).toBeFalsy();
    return s;
  }

  it("every seat's record names both cards, the source, and the Runner as the player who revealed, though they are the Corp's cards (CR 1.21.3, 1.14.5)", () => {
    const s = afterRun();
    const shown = revealedTitles(s, "runner", "Embezzle");
    expect(new Set(shown).size).toBe(2);
    expect(s.corp.hand.map((id) => s.cards[id]!.title)).toEqual(
      expect.arrayContaining(shown),
    );
    for (const viewer of VIEWERS) {
      expect(anyOrder(revealedTitles(s, viewer, "Embezzle")), viewer).toEqual(
        anyOrder(shown),
      );
      for (const record of revealers(s, viewer)) {
        expect(record, viewer).toEqual({
          source: "Embezzle",
          revealedBy: "runner",
          cardsOf: "corp",
        });
      }
    }
  });

  it("once the ability has finished, both cards are in HQ and hidden from the Runner and a spectator again (CR 1.21.3a, 1.21.6)", () => {
    const s = afterRun();
    expect(s.corp.hand).toEqual(expect.arrayContaining(HQ));
    expectHqHidden(s);
  });
});

describe("Focus Group: the Corp reveals the grip, which the Runner keeps", () => {
  const GRIP = ["sure-gamble-1", "diesel-1", "corroder-1"];
  const TITLES = ["Sure Gamble", "Diesel", "Corroder"];

  /** The Corp's turn after the Runner ran Archives, Focus Group in HQ. */
  function before(): GameState {
    let s = newGame({
      hq: ["focus-group"],
      grip: ["sure-gamble", "diesel", "corroder"],
    });
    // The default card leaves the grip, so the grip is these 3 cards.
    setZone(s, "runner:grip", GRIP);
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = drive(s, (x) => !x.run && x.timingKey === "runner.takeAction");
    return endTurn(s);
  }

  /** Focus Group played naming event; the grip is revealed and the Corp chooses X. */
  function choosingX(): GameState {
    const s = choose(play(before(), "focus-group-1"), "fg-type:event");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(s.runner.hand)).toEqual(anyOrder(GRIP));
    return s;
  }

  function finished(): GameState {
    const s = choose(choosingX(), "fg-x:0");
    expect(s.pendingChoice).toBeFalsy();
    return s;
  }

  it("control: before the operation, neither the Corp nor a spectator sees a card in the grip (CR 10.2.2a)", () => {
    const s = before();
    for (const viewer of ["corp", "spectator"] as const) {
      for (const text of [...TITLES, ...GRIP.map((id) => `"${id}"`)]) {
        expect(names(s, viewer, text), `${viewer}: ${text}`).toBe(false);
      }
    }
  });

  it("while the ability resolves, both players and a spectator learn every card in the grip (CR 1.21.3, 1.21.6)", () => {
    const s = choosingX();
    for (const viewer of VIEWERS) {
      for (const title of TITLES) {
        expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(true);
      }
    }
  });

  it("every seat's record names all 3 cards, the source, and the Corp as the player who revealed the Runner's cards (CR 1.21.3, 1.14.5)", () => {
    const s = finished();
    for (const viewer of VIEWERS) {
      expect(
        anyOrder(revealedTitles(s, viewer, "Focus Group")),
        viewer,
      ).toEqual(anyOrder(TITLES));
      for (const record of revealers(s, viewer)) {
        expect(record, viewer).toEqual({
          source: "Focus Group",
          revealedBy: "corp",
          cardsOf: "runner",
        });
      }
    }
  });

  it("once the ability has finished, the grip is hidden from the Corp and a spectator again, and the Runner still sees it (CR 1.21.3a, 1.21.6)", () => {
    const s = finished();
    expect(anyOrder(s.runner.hand)).toEqual(anyOrder(GRIP));
    for (const id of GRIP) {
      for (const viewer of ["corp", "spectator"] as const) {
        expect(names(s, viewer, `"${id}"`), `${viewer}: ${id}`).toBe(false);
        expect(
          namesOutsideRecords(s, viewer, s.cards[id]!.title),
          `${viewer}: ${s.cards[id]!.title}`,
        ).toBe(false);
      }
      expect(names(s, "runner", `"${id}"`), `runner: ${id}`).toBe(true);
    }
  });
});
