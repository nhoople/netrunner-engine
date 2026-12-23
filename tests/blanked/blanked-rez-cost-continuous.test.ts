/**
 * Blanked Xanadu, Cat's Cradle, Vovô Ozetti, Braintrust and Demolisher do
 * not change rez or trash costs (CR 9.12.1d). Each test sets the game up by
 * legal actions (tests/helpers/game.ts), rezzes or trashes a card with the
 * card as printed and then blanked (`unblankedThenBlanked`), and checks
 * what a player sees: the credits the rez cost, or whether the Runner can
 * afford the trash.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function must(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** The credits the Corp paid between `before` and `after`. */
const corpPaid = ({ before, after }: { before: GameState; after: GameState }) =>
  before.corp.credits - after.corp.credits;

/** The Runner's run on HQ, where the Corp rezzes `iceId` as the Runner approaches it. */
const runRezzing = (iceId: string) => (s: GameState) =>
  startRun(s, "hq", "encounter_ice", 0, { rez: [iceId] });

describe("blanked Runner rez cost increases (CR 9.12.1d)", () => {
  it("Xanadu: the rez cost of each piece of ice is increased by 1, and not once Xanadu is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall"], grip: ["xanadu"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        return runnerInstall(s, "xanadu-1");
      },
      "xanadu-1",
      // Ice Wall's rez cost is 1.
      runRezzing("ice-wall-1"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["ice-wall-1"]!.rezzed).toBe(true);
    }
    expect(corpPaid(unblanked)).toBe(2);
    expect(corpPaid(blanked)).toBe(1);
  });

  it("Cat's Cradle: the rez cost of each code gate is increased by 1, and not once Cat's Cradle is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["enigma"], grip: ["cats-cradle"] });
        s = corpInstall(s, "enigma-1", { ice: "hq" });
        s = endTurn(s);
        return runnerInstall(s, "cats-cradle-1");
      },
      "cats-cradle-1",
      // Enigma, a code gate, has rez cost 3.
      runRezzing("enigma-1"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["enigma-1"]!.rezzed).toBe(true);
    }
    expect(corpPaid(unblanked)).toBe(4);
    expect(corpPaid(blanked)).toBe(3);
  });
});

describe("blanked Corp rez cost reductions (CR 9.12.1d)", () => {
  it("Vovô Ozetti: the rez cost of each piece of ice protecting its server is lowered by 2, and not once Vovô is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      // Vovô is rezzed during the Runner's run, not on the Corp's turn: its
      // "when your turn ends, you may move this upgrade" offer reopens after
      // the Corp declines it (reported with this test).
      () => {
        let s = newGame({ hq: ["vovo-ozetti", "enigma"] });
        s = corpInstall(s, "vovo-ozetti-1", "new");
        s = corpInstall(s, "enigma-1", { ice: serverOf(s, "vovo-ozetti-1") });
        return toRunnerAction(endTurn(s));
      },
      "vovo-ozetti-1",
      // The Runner approaches Enigma (rez cost 3) and passes priority; the
      // Corp rezzes Vovô (rez cost 1), then Enigma.
      (s) => {
        s = startRun(s, serverOf(s, "vovo-ozetti-1"), "approach_ice", 0);
        s = must(s, { type: "pass_window" });
        s = must(s, { type: "rez_asset", cardId: "vovo-ozetti-1" });
        return must(s, { type: "rez_ice", cardId: "enigma-1" });
      },
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["vovo-ozetti-1"]!.rezzed).toBe(true);
      expect(after.cards["enigma-1"]!.rezzed).toBe(true);
    }
    expect(corpPaid(unblanked)).toBe(1 + 1);
    expect(corpPaid(blanked)).toBe(1 + 3);
  });

  it("Braintrust: the rez cost of all ice is lowered by 1 for each agenda counter on it, and not once Braintrust is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["braintrust", "enigma"] });
        // Advancing costs credits; they are not what this test is about.
        s.corp.credits = 20;
        s = corpInstall(s, "braintrust-1", "new");
        s = advance(s, "braintrust-1");
        s = advance(s, "braintrust-1");
        s = toCorpAction(endTurn(s));
        s = advance(s, "braintrust-1");
        s = advance(s, "braintrust-1");
        s = advance(s, "braintrust-1");
        // "When you score Braintrust, place 1 agenda counter on it for
        // every 2 advancement tokens on it over 3": 5 tokens, 1 counter.
        s = score(s, "braintrust-1");
        // Haas-Bioroid: Precision Design offers a card from Archives on a
        // score; the Corp declines.
        s = act(s, { type: "choose_option", optionId: "decline" });
        expect(s.cards["braintrust-1"]!.agendaCounters).toBe(1);
        s = toCorpAction(endTurn(s));
        s = corpInstall(s, "enigma-1", { ice: "hq" });
        return toRunnerAction(endTurn(s));
      },
      "braintrust-1",
      // Enigma's rez cost is 3.
      runRezzing("enigma-1"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["enigma-1"]!.rezzed).toBe(true);
    }
    expect(corpPaid(unblanked)).toBe(2);
    expect(corpPaid(blanked)).toBe(3);
  });
});

describe("blanked Runner trash cost reductions (CR 9.12.1d)", () => {
  it("Demolisher: the trash cost of each Corp card is lowered by 1, and not once Demolisher is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["pad-campaign"], grip: ["demolisher"] });
        s = corpInstall(s, "pad-campaign-1", "new");
        s = endTurn(s);
        s = runnerInstall(s, "demolisher-1");
        s = toRunnerAction(endTurn(s));
        // PAD Campaign's trash cost is 4: with 3 credits the Runner can pay
        // it only if it is lowered. How the Runner has 3 is not what this
        // test is about.
        s.runner.credits = 3;
        return s;
      },
      "demolisher-1",
      // The Runner runs PAD Campaign's server and accesses it.
      (s) => {
        s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
        return act(s, { type: "access_card", cardId: "pad-campaign-1" });
      },
    );
    const mayTrash = (s: GameState) =>
      legalActions(s).some(
        (a) => a.type === "trash_accessed" && a.cardId === "pad-campaign-1",
      );
    expect(mayTrash(unblanked.after)).toBe(true);
    expect(mayTrash(blanked.after)).toBe(false);
  });
});
