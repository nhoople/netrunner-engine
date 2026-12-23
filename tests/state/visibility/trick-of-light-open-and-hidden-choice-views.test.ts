/**
 * Trick of Light: when the Corp is asked to choose, who answers, what the
 * Runner sees of the choice, and when nobody is asked at all.
 *
 * Trick of Light: "Choose 1 installed card you can advance. Move up to 2
 * advancement counters from 1 other card to the chosen card."
 *
 * - CR 1.18.3: "Agendas can always be advanced. If a card other than an
 *   agenda says that it "can be advanced" or that "you can advance" that
 *   card, the card can be advanced even while it is unrezzed." Ice Wall:
 *   "You can advance this ice." Enigma and Mumbad Construction Co. say no
 *   such thing, so they cannot be advanced.
 * - CR 1.2.4: "as much of that instruction as possible is carried out. Any
 *   parts of the instruction that are not possible to carry out are
 *   ignored." CR 1.15.2e: with not enough valid targets, the player
 *   "chooses as many distinct targets as possible".
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 *   CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." CR 10.2.3a: open information is "available to both
 *   players"; a rezzed card is faceup.
 *
 * Every board is reached by legal moves: the Corp installs from HQ and
 * advances with its actions, an ice is rezzed as the Runner approaches it
 * on a run, and an asset is rezzed after the Corp's action.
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
import type { GameState } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const TRICK = "trick-of-light-1";
const WALL_A = "ice-wall-1";
const WALL_B = "ice-wall-2";
const ATLAS = "project-atlas-1";
const MUMBAD = "mumbad-construction-co-1";
const ENIGMA = "enigma-1";

function step(s: GameState, action: Parameters<typeof applyAction>[1]) {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * From the Corp's action, play Trick of Light (passing the windows before
 * the action first). Returns the state the play leaves, nothing answered.
 */
function playTrick(s: GameState): GameState {
  for (let i = 0; i < 20 && s.timingKey !== "corp.takeAction"; i++) {
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) throw new Error(`no pass at ${s.timingKey}`);
    s = step(s, pass);
  }
  return step(s, { type: "play_operation", cardId: TRICK });
}

/**
 * Pass every window until the Corp's next action. Each choice that opens
 * on the way is recorded (chooser and option ids) and the walk stops there.
 */
function passToCorpAction(s: GameState): {
  asked: string[];
  end: GameState;
} {
  const asked: string[] = [];
  for (let i = 0; i < 50; i++) {
    if (s.pendingChoice) {
      asked.push(
        `${s.pendingChoice.chooser}: ${s.pendingChoice.options.map((o) => o.id).join(", ")}`,
      );
      return { asked, end: s };
    }
    if (s.timingKey === "corp.takeAction" && !s.run) return { asked, end: s };
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) throw new Error(`no pass at ${s.timingKey}`);
    s = step(s, pass);
  }
  throw new Error(`the Corp's action was not reached (at ${s.timingKey})`);
}

/** The advancement counters on an installed card, as the Corp sees them. */
function countersOn(s: GameState, cardId: string): number {
  for (const server of engineIdView(s, "corp").servers) {
    for (const card of [...server.ice, ...server.root]) {
      if (card.id === cardId) return card.advancementCounters ?? 0;
    }
  }
  throw new Error(`${cardId} is not installed`);
}

/** The Corp's Archives as the Corp sees them. */
const archives = (s: GameState) => engineIdView(s, "corp").self.discardPile;

/** The Runner's turn: run `server` and rez its only ice `ice` on approach. */
function runAndRez(s: GameState, server: "hq" | "rd", ice: string) {
  return passRun(startRun(s, server, "encounter_ice", 0, { rez: [ice] }));
}

describe("Trick of Light: who is asked, what the Runner sees, and when nobody is asked (CR 1.18.3, 1.2.4, 1.15.2e, 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("1. with no advancement counter on any installed Corp card, Trick of Light resolves without asking either player anything and every card keeps 0 counters, though a rezzed Ice Wall and a facedown agenda could be chosen (CR 1.2.4, 1.18.3)", () => {
    // Turn 1: Ice Wall protecting HQ, Project Atlas facedown in a remote;
    // the Runner runs HQ and the Corp rezzes Ice Wall on approach.
    let s = newGame({ hq: ["ice-wall", "project-atlas", "trick-of-light"] });
    s = corpInstall(s, WALL_A, { ice: "hq" });
    s = corpInstall(s, ATLAS, "new");
    s = runAndRez(endTurn(s), "hq", WALL_A);
    s = toCorpAction(endTurn(s));
    expect(engineIdView(s, "runner").servers.flatMap((x) => x.ice)).toEqual([
      expect.objectContaining({ id: WALL_A, rezzed: true }),
    ]);

    const { asked, end } = passToCorpAction(playTrick(s));
    expect(asked, "a choice opened").toEqual([]);
    expect(archives(end)).toContain(TRICK);
    expect(countersOn(end, WALL_A)).toBe(0);
    expect(countersOn(end, ATLAS)).toBe(0);
  });

  it("2. with two rezzed Ice Walls, one carrying 2 counters, the Corp (not the Runner) is asked which card gets the counters; the Runner sees the same options as the Corp, naming both Ice Walls; choosing the Ice Wall without counters moves both counters onto it (CR 10.2.3a, printed text)", () => {
    // Turn 1: an Ice Wall protecting HQ and one protecting R&D, the HQ one
    // advanced once; the Runner runs each server and the Corp rezzes each
    // Ice Wall on approach. Turn 2: the HQ Ice Wall is advanced again.
    let s = newGame({ hq: ["ice-wall", "ice-wall", "trick-of-light"] });
    s = corpInstall(s, WALL_A, { ice: "hq" });
    s = corpInstall(s, WALL_B, { ice: "rd" });
    s = advance(s, WALL_A);
    s = runAndRez(endTurn(s), "hq", WALL_A);
    s = runAndRez(s, "rd", WALL_B);
    s = toCorpAction(endTurn(s));
    s = advance(s, WALL_A);
    expect(countersOn(s, WALL_A)).toBe(2);
    expect(countersOn(s, WALL_B)).toBe(0);

    s = playTrick(s);
    const corp = engineIdView(s, "corp").pendingChoice;
    const runner = engineIdView(s, "runner").pendingChoice;
    expect(corp?.chooser).toBe("corp");
    expect(runner?.chooser).toBe("corp");
    expect(runner?.optionCountHidden ?? false).toBe(false);
    expect(runner?.options.length).toBe(corp?.options.length);
    expect(runner?.options.map((o) => [o.id, o.label])).toEqual(
      corp?.options.map((o) => [o.id, o.label]),
    );
    for (const wall of [WALL_A, WALL_B]) {
      expect(
        runner?.options.some((o) => o.id.includes(wall)),
        `an option names ${wall}`,
      ).toBe(true);
    }
    expect(
      runner?.options.every((o) => o.label.includes("Ice Wall")),
      "each option's label names Ice Wall",
    ).toBe(true);

    // The Corp chooses Ice Wall B, then the card the counters move from
    // (Ice Wall A), then moves 2.
    const answers = [WALL_B, WALL_A, "2"];
    for (const want of answers) {
      const choice = s.pendingChoice;
      if (!choice) throw new Error(`no choice open for ${want}`);
      const option = choice.options.find((o) =>
        want === "2" ? o.id.endsWith(":2") : o.id.includes(want),
      );
      if (!option) {
        throw new Error(
          `no option for ${want}: ${choice.options.map((o) => o.id).join(", ")}`,
        );
      }
      s = step(s, { type: "choose_option", optionId: option.id });
    }
    const { asked, end } = passToCorpAction(s);
    expect(asked).toEqual([]);
    expect(countersOn(end, WALL_A)).toBe(0);
    expect(countersOn(end, WALL_B)).toBe(2);
  });

  /**
   * Turn 1: Mumbad Construction Co. installed in a remote and rezzed after
   * the action, and, with `enigma`, Enigma installed facedown protecting
   * HQ. Turn 2 begins: Mumbad Construction Co. places 1 advancement counter
   * on itself ("When your turn begins, place 1 advancement token on Mumbad
   * Construction Co."). The Corp's first action of turn 2.
   */
  function mumbadBoard(enigma: boolean): GameState {
    let s = newGame({
      hq: ["mumbad-construction-co", "enigma", "trick-of-light"],
    });
    s = corpInstall(s, MUMBAD, "new");
    s = rez(s, MUMBAD);
    if (enigma) s = corpInstall(s, ENIGMA, { ice: "hq" });
    s = toCorpAction(endTurn(s));
    expect(countersOn(s, MUMBAD)).toBe(1);
    return s;
  }

  it("3. with every installed Corp card faceup, the only counter on a rezzed asset that cannot be advanced, and no installed card that can be advanced, Trick of Light resolves without asking either player anything and the counter stays (CR 1.18.3, 1.2.4, 1.15.2e)", () => {
    const s = mumbadBoard(false);
    const { asked, end } = passToCorpAction(playTrick(s));
    expect(asked, "a choice opened").toEqual([]);
    expect(archives(end)).toContain(TRICK);
    expect(countersOn(end, MUMBAD)).toBe(1);
  });

  it("4. with a facedown Enigma also installed, the Corp is asked one choice whose options the Runner does not see, the Corp's single option names no card, and taking it resolves Trick of Light with nothing moved (CR 10.2.2a, 10.2.2b, 1.2.4)", () => {
    let s = playTrick(mumbadBoard(true));
    const corp = engineIdView(s, "corp").pendingChoice;
    const runner = engineIdView(s, "runner").pendingChoice;
    expect(corp?.chooser).toBe("corp");
    expect(runner?.chooser).toBe("corp");

    // The Runner is not told how many cards are on offer, nor what they are.
    expect(runner?.optionCountHidden).toBe(true);
    const corpIds = corp?.options.map((o) => o.id) ?? [];
    const corpLabels = corp?.options.map((o) => o.label) ?? [];
    for (const o of runner?.options ?? []) {
      expect(corpIds).not.toContain(o.id);
      expect(corpLabels).not.toContain(o.label);
      expect(o.id).not.toContain(ENIGMA);
      expect(o.label).not.toContain("Enigma");
    }

    // The Corp's one option: no card can take the counters.
    expect(corp?.options.length).toBe(1);
    const only = corp!.options[0]!;
    for (const id of [ENIGMA, MUMBAD]) expect(only.id).not.toContain(id);
    expect(only.label).not.toMatch(/Enigma|Mumbad/);
    expect(only.label).toMatch(/no card/i);

    const r = applyAction(s, { type: "choose_option", optionId: only.id });
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
    if (!r.ok) return;
    s = r.state;
    const { asked, end } = passToCorpAction(s);
    expect(asked, "another choice opened").toEqual([]);
    expect(archives(end)).toContain(TRICK);
    expect(countersOn(end, MUMBAD)).toBe(1);
    expect(countersOn(end, ENIGMA)).toBe(0);
  });
});
