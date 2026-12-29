/**
 * Who is asked, and what they may answer, for five choices next to the credit
 * gains: Dean Lister, Security Chip, Political Dealings, Möbius and Jinteki
 * Biotech. The field check (docs/field-check.md) named the settings that no
 * test caught.
 *
 * Credits and link are set directly, since how the players got them is not
 * what the tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
  setupGame,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setLink } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

/** The player asked, and every answer with the words that player reads. */
function asked(s: GameState): { chooser?: Side; answers: string[][] } {
  return {
    chooser: s.pendingChoice?.chooser,
    answers: (s.pendingChoice?.options ?? []).map((o) => [o.id, o.label]),
  };
}

const asks = (sourceId: string) => (s: GameState) =>
  s.pendingChoice?.sourceId === sourceId;

/** In a run on HQ with these cards installed, the Runner uses `cardId`. */
function usedInRun(installed: readonly string[], cardId: string): GameState {
  let s = toRunnerAction(
    newGame({
      hq: ["hedge-fund"],
      grip: [...installed.map((id) => id.replace(/-1$/, "")), "sure-gamble"],
    }),
  );
  s.runner.credits = 30;
  s.runner.clicks = 8;
  for (const id of installed) s = runnerInstall(s, id);
  setLink(s, 2);
  const use = (now: GameState) =>
    legalActions(now).find(
      (a) => a.type === "use_paid_ability" && a.cardId === cardId,
    );
  s = walk(act(s, { type: "basic_run", serverId: "hq" }), (x) => !!use(x));
  return walk(act(s, use(s)!), asks(cardId));
}

describe.skipIf(!crDataPresent() || !cardsDataPresent())(
  "offers next to credit gains: who is asked, and every answer",
  () => {
    beforeAll(() => {
      assertPinnedTag("v26.03");
      assertCardsPinnedTag("v1.148.10");
    });

    it("Dean Lister: the Runner chooses one of the icebreakers, and must (CR 1.15.2)", () => {
      const s = usedInRun(
        ["corroder-1", "gordian-blade-1", "daily-casts-1", "dean-lister-1"],
        "dean-lister-1",
      );
      // Sure Gamble, and the filler card a draw put beside it.
      expect(s.runner.hand).toHaveLength(2);
      expect(asked(s)).toEqual({
        chooser: "runner",
        answers: [
          ["boost:corroder-1", "+2 strength on Corroder"],
          ["boost:gordian-blade-1", "+2 strength on Gordian Blade"],
        ],
      });
    });

    it("Security Chip: only icebreakers are offered, and only cloud ones as a group (CR 1.15.2)", () => {
      let s = usedInRun(
        [
          "corroder-1",
          "creeper-1",
          "zu-13-key-master-1",
          "daily-casts-1",
          "security-chip-1",
        ],
        "security-chip-1",
      );
      expect(asked(s).answers.map(([id]) => id)).toEqual([
        "sc-clouds",
        "sc:corroder-1",
        "sc:creeper-1",
        "sc:zu-13-key-master-1",
      ]);
      s = step(s, { type: "choose_option", optionId: "sc-clouds" });
      expect(asked(s).answers.map(([id]) => id)).toEqual([
        "choose-card:creeper-1",
        "choose-card:zu-13-key-master-1",
        "choose-cards-done",
      ]);
    });

    it("Political Dealings: the Corp may install the agenda it drew, and is offered no other card (CR 9.6.9c)", () => {
      let s = newGame({
        hq: ["political-dealings", "hostile-takeover"],
        rd: ["hedge-fund", "priority-requisition", "hedge-fund"],
      });
      s = rez(
        corpInstall(s, "political-dealings-1", "new"),
        "political-dealings-1",
      );
      s = walk(act(toCorpAction(s), { type: "basic_draw" }), (x) =>
        asks("political-dealings-1")(x),
      );
      expect(asked(s)).toEqual({
        chooser: "corp",
        answers: [
          ["pd:install", "Reveal and install Priority Requisition"],
          ["pd:decline", "Decline"],
        ],
      });
    });

    it("Möbius: the Runner may run R&D again, and gains nothing by declining (CR 9.6.9c)", () => {
      let s = toRunnerAction(
        newGame({ rd: ["hedge-fund", "hedge-fund"], grip: ["mobius"] }),
      );
      s = act(s, { type: "play_event", cardId: "mobius-1", serverId: "rd" });
      s = walk(s, asks("mobius-1"));
      expect(asked(s)).toEqual({
        chooser: "runner",
        answers: [
          ["run-rd", "Run R&D again"],
          ["decline", "Decline"],
        ],
      });
      const { credits } = s.runner;
      s = act(s, { type: "choose_option", optionId: "decline" });
      expect(s.runner.credits).toBe(credits);
    });

    it("Jinteki Biotech: the Corp must choose one of its three copies before its first turn (CR 1.2.1)", () => {
      const cards = (side: string, defId: string) =>
        Array.from({ length: 45 }, (_, i) => ({
          id: `${side}-${i}`,
          defId,
        }));
      let s = setupGame({
        corp: {
          identityId: "jinteki-biotech-life-imagined",
          cards: cards("c", "hedge-fund"),
        },
        runner: {
          identityId: "the-catalyst-convention-breaker",
          cards: cards("r", "sure-gamble"),
        },
        random: () => 0.5,
      });
      s = step(s, { type: "keep_starting_hand" });
      s = step(s, { type: "keep_starting_hand" });
      s = walk(s, (x) => !!x.pendingChoice);
      const { chooser, answers } = asked(s);
      expect(chooser).toBe("corp");
      expect(answers.map(([id]) => id)).toEqual([
        "jb-face:brewery",
        "jb-face:agriculture",
        "jb-face:warehouse",
      ]);
    });
  },
);
