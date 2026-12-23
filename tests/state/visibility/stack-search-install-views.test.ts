/**
 * A search of the stack that installs a program does not tell the Corp or a
 * spectator what the stack holds.
 *
 * Self-modifying Code: "2[credit], [trash]: Search your stack for 1
 * program. Install it. (Shuffle your stack after searching it.)"
 * Into the Depths: "Run any server. If successful, for each time you
 * passed ice this run, resolve 1 of the following that you have not yet
 * resolved this run: ... Search your stack for a program. Install it."
 *
 * The cards in the stack are hidden information (CR 10.2.2a), which the
 * Corp may not learn without a game effect or rule (CR 10.2.2b). The
 * searching player need not reveal what they find (CR 8.7.2c), and when
 * searching a deck with criteria "they may choose to fail to find anything,
 * even if one or more cards matching the criteria exist in that deck"
 * (CR 8.7.2e). So the Runner is asked whatever the stack holds, and up to
 * their answer the Corp and a spectator see the same game, with the same
 * legal actions for the Corp, whether the stack holds no program the Runner
 * can install, one, or several.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). The games of
 * a comparison differ only in the definitions of the three stack cards,
 * given the same ids (`stack-card-1` to `-3`) in each. Every step is taken
 * with `applyAction` on a listed action, with no test driver answering the
 * Runner's question.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
  queryLegality,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * The stacks compared: no program (two events and a resource), one program
 * (Corroder, 2 credits), three programs (Corroder; Datasucker and Cache,
 * 1 credit each). The Runner can afford each program when asked.
 */
const STACKS = {
  "no program": ["sure-gamble", "easy-mark", "armitage-codebusting"],
  "one program": ["corroder", "easy-mark", "armitage-codebusting"],
  "three programs": ["corroder", "datasucker", "cache"],
} as const;
type StackName = keyof typeof STACKS;
const STACK_NAMES = Object.keys(STACKS) as StackName[];
const STACK_IDS = ["stack-card-1", "stack-card-2", "stack-card-3"];

/** Make the stack exactly `defs`, top first, as `stack-card-1` to `-3`. */
function dealStack(s: GameState, defs: readonly string[]): void {
  const ids = defs.map(
    (def, i) => putCard(s, def, "runner:stack", { id: STACK_IDS[i] }).id,
  );
  setZone(s, "runner:stack", ids);
}

/** One move as the match host takes it, with no driver answering what follows. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

const corpLegal = (s: GameState) =>
  queryLegality(s)
    .legal.filter((e) => e.actor === "corp")
    .map((e) => e.action);

// --- Self-modifying Code ---------------------------------------------------

/**
 * The Runner's action with Self-modifying Code installed and `stack` as the
 * stack; and the state once its ability is used.
 */
function smcSteps(stack: StackName): GameState[] {
  let s = newGame({ grip: ["self-modifying-code"] });
  dealStack(s, STACKS[stack]);
  s = toRunnerAction(s);
  s = runnerInstall(s, "self-modifying-code-1");
  const used = hostStep(s, {
    type: "use_paid_ability",
    cardId: "self-modifying-code-1",
    abilityId: "smc-search",
  });
  return [s, used];
}

// --- Into the Depths -------------------------------------------------------

/**
 * From the Runner's action with Ice Wall protecting Archives unrezzed and
 * `stack` as the stack: play Into the Depths on Archives, pass the ice
 * (CR 6.9.4), and when the run is successful choose to resolve Into the
 * Depths and its search option. Returns every state up to the first Runner
 * question that offers no search option and no Into the Depths ability:
 * the search's own question, or wherever the run stops asking.
 */
function intoTheDepthsSteps(stack: StackName): GameState[] {
  let s = newGame({ grip: ["into-the-depths"], hq: ["ice-wall"] });
  dealStack(s, STACKS[stack]);
  s = corpInstall(s, "ice-wall-1", { ice: "archives" });
  s = toRunnerAction(s);
  s = hostStep(s, {
    type: "play_event",
    cardId: "into-the-depths-1",
    serverId: "archives",
  });
  const steps = [s];
  for (let step = 0; step < 40; step++) {
    if (s.pendingChoice?.chooser === "runner") {
      // The Runner resolves Into the Depths, choosing its search option.
      const option =
        s.pendingChoice.options.find((o) => /search/i.test(o.label)) ??
        s.pendingChoice.options.find((o) => o.label === "Into the Depths");
      if (!option) return steps;
      s = hostStep(s, { type: "choose_option", optionId: option.id });
    } else {
      if (!s.run) return steps;
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) return steps;
      s = hostStep(s, next);
    }
    steps.push(s);
  }
  throw new Error("Into the Depths did not reach its search");
}

const lastOf = (steps: GameState[]) => steps[steps.length - 1]!;

/** The programs of each stack, by id: those the search may find (CR 8.7.2a). */
const PROGRAMS_IN: Record<StackName, string[]> = {
  "no program": [],
  "one program": ["stack-card-1"],
  "three programs": ["stack-card-1", "stack-card-2", "stack-card-3"],
};

/** Whether every stack card is still in the stack. */
const allInStack = (s: GameState) =>
  STACK_IDS.every((id) => s.cards[id]?.zone === "runner:stack");

/** The stack cards that some answer to the Runner's open question installs, as the Runner sees the rig. */
function installableFrom(paused: GameState): string[] {
  const answers = legalActions(paused).filter(
    (a) => a.type === "choose_option",
  );
  return STACK_IDS.filter((id) =>
    answers.some((answer) =>
      engineIdView(hostStep(paused, answer), "runner").self.installed.includes(
        id,
      ),
    ),
  );
}

/**
 * Whether a Runner question is still open from which some chain of up to
 * `depth` answers takes a stack card out of the stack: the search, or a
 * follow-up to it (paying, making room), is not over.
 */
function canStillTakeStackCard(s: GameState, depth: number): boolean {
  if (s.pendingChoice?.chooser !== "runner" || depth === 0) return false;
  return legalActions(s)
    .filter((a) => a.type === "choose_option")
    .some((answer) => {
      const after = hostStep(s, answer);
      return !allInStack(after) || canStillTakeStackCard(after, depth - 1);
    });
}

const SEARCHES = [
  ["Self-modifying Code", smcSteps],
  ["Into the Depths", intoTheDepthsSteps],
] as const;

for (const [card, stepsOf] of SEARCHES) {
  describe(`${card}: searching the stack for a program to install (CR 8.7.2e, 8.7.2c, 10.2.2a, 10.2.2b)`, () => {
    for (const stack of STACK_NAMES) {
      it(`the Runner is asked the search's question when the stack holds ${stack}: each program in the stack, and only those, can be found and installed (CR 8.7.2a, 8.7.2b, 8.7.2e)`, () => {
        const paused = lastOf(stepsOf(stack));
        expect(paused.pendingChoice?.chooser).toBe("runner");
        expect(engineIdView(paused, "runner").self.deckCount).toBe(3);
        expect(installableFrom(paused)).toEqual(PROGRAMS_IN[stack]);
        if (stack === "no program") {
          // With nothing to find, the question is still the search: the
          // Runner sees the same question as when Corroder can be found.
          const question = (s: GameState) => {
            const choice = engineIdView(s, "runner").pendingChoice;
            return { sourceId: choice?.sourceId, prompt: choice?.prompt };
          };
          expect(question(paused)).toEqual(
            question(lastOf(stepsOf("one program"))),
          );
        }
      });
    }

    for (const viewer of ["corp", "spectator"] as const satisfies Viewer[]) {
      for (const stack of ["one program", "three programs"] as const) {
        it(`the ${viewer} sees every step up to the Runner's answer the same whether the stack holds no program or ${stack} (CR 10.2.2b)`, () => {
          const none = stepsOf("no program");
          const some = stepsOf(stack);
          expect(none.length).toBe(some.length);
          expect(none.map((s) => getPublicView(s, viewer))).toEqual(
            some.map((s) => getPublicView(s, viewer)),
          );
        });
      }
    }

    it("the Corp has the same legal actions at every step up to the Runner's answer, whatever the stack holds (CR 10.2.2b)", () => {
      const legal = (stack: StackName) => stepsOf(stack).map(corpLegal);
      expect(legal("one program")).toEqual(legal("no program"));
      expect(legal("three programs")).toEqual(legal("no program"));
    });

    it("the Runner may find nothing though the stack holds programs: some answer ends the search with every stack card still in the stack (CR 8.7.2e)", () => {
      const paused = lastOf(stepsOf("three programs"));
      const answers = legalActions(paused).filter(
        (a) => a.type === "choose_option",
      );
      const findsNothing = answers.some((answer) => {
        const after = hostStep(paused, answer);
        return allInStack(after) && !canStillTakeStackCard(after, 3);
      });
      expect(findsNothing).toBe(true);
    });

    it("control: the Runner may find and install a program the stack holds (CR 8.7.2b)", () => {
      const paused = lastOf(stepsOf("one program"));
      const answers = legalActions(paused).filter(
        (a) => a.type === "choose_option",
      );
      const installsCorroder = answers.some((answer) =>
        engineIdView(
          hostStep(paused, answer),
          "runner",
        ).self.installed.includes("stack-card-1"),
      );
      expect(installsCorroder).toBe(true);
    });
  });
}
