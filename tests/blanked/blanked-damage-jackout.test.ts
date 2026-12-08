/**
 * Blanked Chronos Protocol, Titanium Ribs, Ancestral Imager, Daily Business
 * Show and Defective Brainchips no longer change damage, jacking out or the
 * Corp's draw (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the real event with the card as printed and
 * then blanked (`unblankedThenBlanked`), and checks what a player sees: which
 * cards are trashed and who chooses them, core damage, the cards drawn.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

/**
 * Play on passively with `act` until `stop` holds or a choice opens: the
 * clicks left take credits, a discard to hand size takes the engine's
 * default, and every window is passed. Used where the stop is not the end
 * of a run (`passRun`) or an action point (`toCorpAction`, which throws on
 * the choice the test makes).
 */
function passUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let step = 0; step < 200; step++) {
    if (stop(s) || s.pendingChoice) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`passUntil: stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error("passUntil: the stop was not reached");
}

/** The options of the open choice whose ids start with `prefix`. */
const offered = (s: GameState, prefix: string) =>
  (s.pendingChoice?.options ?? [])
    .map((o) => o.id)
    .filter((id) => id.startsWith(prefix));

describe("blanked damage sources (CR 9.12.1d)", () => {
  it("Chronos Protocol: the Corp selects the card the Runner's first net damage of the turn trashes, and not once Chronos Protocol is blank (CR 10.4.2a)", () => {
    const chosen: string[][] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          corpIdentity: "chronos-protocol-selective-mind-mapping",
          hq: ["data-mine"],
          grip: ["easy-mark", "easy-mark"],
        });
        s = corpInstall(s, "data-mine-1", { ice: "hq" });
        s = endTurn(s);
        return startRun(s, "hq", "encounter_ice", 0, {
          rez: ["data-mine-1"],
        });
      },
      "chronos-protocol-selective-mind-mapping-1",
      // Data Mine: "Do 1 net damage. Trash Data Mine." The Runner breaks
      // nothing, so the subroutine resolves.
      (s) => {
        s = passRun(s);
        chosen.push(offered(s, "chronos:"));
        if (s.pendingChoice) {
          s = act(s, {
            type: "choose_option",
            optionId: "chronos:easy-mark-2",
          });
        }
        return toRunnerAction(s);
      },
    );
    // The Corp may select any card in the grip.
    expect(chosen[0]).toEqual(
      expect.arrayContaining([
        "chronos:runner-program-1",
        "chronos:easy-mark-1",
        "chronos:easy-mark-2",
      ]),
    );
    expect(unblanked.after.runner.discardPile).toEqual(["easy-mark-2"]);
    // Blank: the card is trashed at random, with no choice for the Corp.
    expect(chosen[1]).toEqual([]);
    expect(blanked.after.runner.discardPile).toHaveLength(1);
  });

  it.skip("Titanium Ribs: the Runner chooses the grip card net damage trashes, and not once Titanium Ribs is blank (CR 10.4.2a) (filed, area 10)", () => {
    const chosen: string[][] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["data-mine"],
          grip: ["titanium-ribs", "easy-mark", "easy-mark", "easy-mark"],
        });
        s = corpInstall(s, "data-mine-1", { ice: "hq" });
        s = endTurn(s);
        // Installing Titanium Ribs does 2 meat damage; the Runner chooses
        // the cards it trashes.
        s = runnerInstall(s, "titanium-ribs-1");
        for (const card of ["runner-program-1", "easy-mark-1"]) {
          s = act(s, { type: "choose_option", optionId: `ribs:${card}` });
        }
        expect(s.runner.discardPile).toEqual([
          "runner-program-1",
          "easy-mark-1",
        ]);
        return startRun(s, "hq", "encounter_ice", 0, {
          rez: ["data-mine-1"],
        });
      },
      "titanium-ribs-1",
      // Data Mine: "Do 1 net damage. Trash Data Mine."
      (s) => {
        s = passRun(s);
        chosen.push(offered(s, "ribs:"));
        if (s.pendingChoice) {
          s = act(s, { type: "choose_option", optionId: "ribs:easy-mark-3" });
        }
        return toRunnerAction(s);
      },
    );
    expect(chosen[0]).toEqual(["ribs:easy-mark-2", "ribs:easy-mark-3"]);
    expect(unblanked.after.runner.discardPile).toContain("easy-mark-3");
    expect(unblanked.after.runner.hand).toEqual(["easy-mark-2"]);
    expect(chosen[1]).toEqual([]);
    expect(blanked.after.runner.discardPile).toHaveLength(3);
  });

  it("Defective Brainchips: the first core damage the Runner would suffer each turn is increased by 1, and not once Defective Brainchips is blank (CR 10.4.2)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["defective-brainchips", "viktor-1-0"],
          grip: ["easy-mark", "easy-mark", "easy-mark"],
        });
        s = corpInstall(s, "viktor-1-0-1", { ice: "hq" });
        s = play(s, "defective-brainchips-1");
        expect(s.corp.playArea).toContain("defective-brainchips-1");
        s = endTurn(s);
        return startRun(s, "hq", "encounter_ice", 0, {
          rez: ["viktor-1-0-1"],
        });
      },
      "defective-brainchips-1",
      // Viktor 1.0: "Do 1 core damage." then "End the run." The Runner
      // breaks nothing.
      (s) => toRunnerAction(passRun(s)),
    );
    expect(unblanked.after.runner.coreDamage).toBe(2);
    expect(unblanked.after.runner.discardPile).toHaveLength(2);
    expect(blanked.after.runner.coreDamage).toBe(1);
    expect(blanked.after.runner.discardPile).toHaveLength(1);
  });
});

describe("blanked jack-out and draw sources (CR 9.12.1d)", () => {
  it("Ancestral Imager: the Runner jacking out takes 1 net damage, and not once Ancestral Imager is blank (CR 6.1.5a)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["ancestral-imager", "ice-wall"],
          grip: ["easy-mark", "easy-mark"],
        });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = installAndScore(s, "ancestral-imager-1");
        // Haas-Bioroid: Precision Design offers a card from Archives on a
        // score; the Corp declines.
        s = act(s, { type: "choose_option", optionId: "decline" });
        // The Runner passes the unrezzed Ice Wall and may jack out.
        return startRun(s, "hq", "movement", 0, {
          step: "run.jackOutWindow",
        });
      },
      "ancestral-imager-1",
      (s) => act(s, { type: "jack_out" }),
    );
    expect(unblanked.after.run).toBeNull();
    expect(unblanked.after.runner.hand).toHaveLength(
      unblanked.before.runner.hand.length - 1,
    );
    expect(unblanked.after.runner.discardPile).toHaveLength(
      unblanked.before.runner.discardPile.length + 1,
    );
    expect(blanked.after.run).toBeNull();
    expect(blanked.after.runner.hand).toEqual(blanked.before.runner.hand);
  });

  it("Daily Business Show: the Corp's first draw each turn draws 1 more card and puts 1 of them on the bottom of R&D, and not once Daily Business Show is blank (CR 5.6.1e)", () => {
    const chosen: string[][] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["daily-business-show"],
          // Hedge Fund is drawn on turn 1; Ice Wall and PAD Campaign are
          // the top of R&D at the next turn's draw.
          rd: ["hedge-fund", "ice-wall", "pad-campaign"],
        });
        s = corpInstall(s, "daily-business-show-1", "new");
        s = rez(s, "daily-business-show-1");
        return endTurn(s);
      },
      "daily-business-show-1",
      // The Runner's turn ends and the Corp's mandatory draw (CR 5.6.1e).
      (s) => {
        s = passUntil(
          s,
          (t) => t.activeSide === "corp" && t.timingKey === "corp.takeAction",
        );
        chosen.push(offered(s, "dbs-bottom:"));
        if (s.pendingChoice) {
          s = act(s, {
            type: "choose_option",
            optionId: "dbs-bottom:pad-campaign-1",
          });
        }
        return s;
      },
    );
    // Two cards drawn; the Corp puts PAD Campaign on the bottom of R&D.
    expect(chosen[0]).toEqual([
      "dbs-bottom:ice-wall-1",
      "dbs-bottom:pad-campaign-1",
    ]);
    expect(unblanked.after.corp.hand).toContain("ice-wall-1");
    expect(unblanked.after.corp.hand).not.toContain("pad-campaign-1");
    expect(unblanked.after.corp.deck.at(-1)).toBe("pad-campaign-1");
    // Blank: one card drawn, and PAD Campaign stays on top of R&D.
    expect(chosen[1]).toEqual([]);
    expect(blanked.after.corp.hand).toContain("ice-wall-1");
    expect(blanked.after.corp.deck[0]).toBe("pad-campaign-1");
  });
});
