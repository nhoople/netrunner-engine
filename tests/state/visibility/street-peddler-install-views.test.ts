/**
 * Street Peddler's install does not tell the Corp or a spectator how many
 * of its hosted cards can be installed.
 *
 * Street Peddler: "When you install Street Peddler, host the top 3 cards
 * of your stack facedown on Street Peddler (you may look at these cards at
 * any time). [trash]: Install 1 card hosted on Street Peddler, lowering its
 * install cost by 1."
 *
 * The hosted cards are facedown: hidden information (CR 10.2.2a) the Corp
 * may not learn without a game effect or rule (CR 10.2.2b). Events are
 * never installed (CR 8.5.1), so how many hosted cards can be installed
 * depends on what they are. The Runner is asked which card to install,
 * and up to their answer the Corp and a spectator see the same game, with
 * the same legal actions for the Corp, whether no hosted card, one or all
 * three can be installed.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). The games of
 * a comparison differ only in the definitions of the stack cards, given
 * the same ids (`stack-card-1` to `-4`) in each. Every step is taken with
 * `applyAction` on a listed action, with no test driver answering the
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
import { newGame, toRunnerAction } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PEDDLER = "street-peddler-1";
const HOSTED_IDS = ["stack-card-1", "stack-card-2", "stack-card-3"];

/**
 * The stacks compared, top first; the top 3 are hosted. None installable:
 * three events. One: Corroder and two events. All three: Corroder,
 * Datasucker and Cache. The fourth card stays in the stack.
 */
const STACKS = {
  "no hosted card": ["sure-gamble", "easy-mark", "dirty-laundry", "cache"],
  "one hosted card": ["corroder", "easy-mark", "sure-gamble", "cache"],
  "all three hosted cards": ["corroder", "datasucker", "cache", "easy-mark"],
} as const;
type StackName = keyof typeof STACKS;
const STACK_NAMES = Object.keys(STACKS) as StackName[];

/** One move as the match host takes it, with no driver answering what follows. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * From the Runner's action with `stack` as the stack: install Street
 * Peddler, pass until its ability is listed, and use it. Returns every
 * state, the last at the first Runner question after the ability is used.
 */
function peddlerSteps(stack: StackName): GameState[] {
  let s = newGame({ grip: ["street-peddler"] });
  const ids = STACKS[stack].map(
    (def, i) =>
      putCard(s, def, "runner:stack", { id: `stack-card-${i + 1}` }).id,
  );
  setZone(s, "runner:stack", ids);
  s = toRunnerAction(s);
  const steps = [s];
  s = hostStep(s, {
    type: "basic_install",
    cardId: PEDDLER,
    destination: { kind: "installed" },
  });
  steps.push(s);
  for (let step = 0; step < 10; step++) {
    const legal = legalActions(s);
    const use = legal.find(
      (a) => a.type === "use_paid_ability" && a.cardId === PEDDLER,
    );
    const pass = legal.find((a) => a.type === "pass_window");
    if (!use && !pass) {
      throw new Error(`no step at ${s.timingKey}`);
    }
    s = hostStep(s, use ?? pass!);
    steps.push(s);
    if (use) return steps;
  }
  throw new Error("Street Peddler's ability was not listed");
}

const lastOf = (steps: GameState[]) => steps[steps.length - 1]!;

const corpLegal = (s: GameState) =>
  queryLegality(s)
    .legal.filter((e) => e.actor === "corp")
    .map((e) => e.action);

describe("Street Peddler: installing a hosted card (CR 10.2.2a, 10.2.2b, 8.5.1)", () => {
  for (const stack of STACK_NAMES) {
    it(`the Runner is asked which hosted card to install when ${stack} can be installed (Street Peddler, CR 10.2.2b)`, () => {
      const paused = lastOf(peddlerSteps(stack));
      expect(paused.pendingChoice?.chooser).toBe("runner");
    });
  }

  for (const viewer of ["corp", "spectator"] as const satisfies Viewer[]) {
    for (const stack of [
      "one hosted card",
      "all three hosted cards",
    ] as const) {
      it(`the ${viewer} sees every step up to the Runner's answer the same whether no hosted card or ${stack} can be installed (CR 10.2.2b)`, () => {
        const none = peddlerSteps("no hosted card");
        const some = peddlerSteps(stack);
        expect(none.length).toBe(some.length);
        expect(none.map((s) => getPublicView(s, viewer))).toEqual(
          some.map((s) => getPublicView(s, viewer)),
        );
      });
    }
  }

  it("the Corp has the same legal actions at every step up to the Runner's answer, whatever is hosted (CR 10.2.2b)", () => {
    const legal = (stack: StackName) => peddlerSteps(stack).map(corpLegal);
    expect(legal("one hosted card")).toEqual(legal("no hosted card"));
    expect(legal("all three hosted cards")).toEqual(legal("no hosted card"));
  });

  it("control: the three hosted cards are the top 3 of the stack, and the Runner may install the hosted Corroder (Street Peddler)", () => {
    const steps = peddlerSteps("one hosted card");
    const runner = engineIdView(steps[1]!, "runner");
    expect(runner.self.installed).toContain(PEDDLER);
    expect(runner.self.deckCount).toBe(1);
    const paused = lastOf(steps);
    const installsCorroder = legalActions(paused)
      .filter((a) => a.type === "choose_option")
      .some((answer) =>
        engineIdView(
          hostStep(paused, answer),
          "runner",
        ).self.installed.includes(HOSTED_IDS[0]!),
      );
    expect(installsCorroder).toBe(true);
  });
});
