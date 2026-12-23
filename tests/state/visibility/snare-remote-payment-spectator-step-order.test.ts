/**
 * A spectator watching a run on a remote does not learn from the step it
 * is shown that the facedown card the Runner accesses there opened a
 * Corp choice; once the Corp has paid, the spectator sees the payment no
 * later than it sees the step where the payment's damage is pending.
 *
 * CR 7.1.2: "While the Runner is accessing a card, the Runner is allowed to
 * look at that card, even if it would normally not be visible to them.
 * While the Runner is accessing a card, the Corp is allowed to look at it
 * as well, except when the card is being accessed from R&D." No one else
 * may look. CR 7.2.1 (11.6_1): "The card is accessed. Conditions related
 * to accessing this card are met." CR 7.2.2 (11.6_2): "The Runner may use
 * a single mid-access ability, such as the basic trash ability."
 * CR 10.2.2a: "facedown cards in play" are hidden information. CR 10.2.2b:
 * "A player cannot learn hidden information without the aid of a game
 * effect, rule, or another player verbally communicating the information."
 * CR 10.2.3a: open information includes "the number of credits in a
 * credit pool".
 *
 * Printed text:
 * - Snare! (asset): "While the Runner is accessing this asset in R&D, they
 *   must reveal it. When the Runner accesses this asset anywhere except in
 *   Archives, you may pay 4[credit]. If you do, give the Runner 1 tag and
 *   do 3 net damage."
 * - Feedback Filter (hardware): "[interrupt] → 3[credit]: Prevent 1 net
 *   damage."
 *
 * So while the Corp's choice is open, a spectator is shown neither the
 * choice nor step 11.6_1 (showing it would tell the spectator the facedown
 * card has an access ability). After the Corp pays 4[credit], the damage
 * the payment does is pending at 11.6_1 with the Runner's interrupt
 * offered; the Corp's credits are open (CR 10.2.3a), so any spectator view
 * at 11.6_1 already shows them down by 4. When the Corp declines, nothing
 * happens at 11.6_1 and the spectator never sees that step.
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
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { PublicView } from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SNARE_ID = "hidden-card";
const FILTER_ID = "feedback-filter-1";
const CARD_ACCESSED = "access.cardAccessed";
const MID_ACCESS = "access.midAccess";

type Answer = "pay" | "decline";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

/**
 * The Runner's second action: Snare! facedown in a new remote, Feedback
 * Filter installed by the Runner's first action.
 */
function build(): GameState {
  // Three Sure Gambles besides the Runner's default card, so 3 net damage
  // does not flatline the Runner.
  let s = newGame({
    grip: ["feedback-filter", "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // Set directly: enough for Snare!'s 4[credit]; how the Corp came by them
  // is not what the test is about.
  s.corp.credits = 10;
  putCard(s, "snare", "corp:hq", { id: SNARE_ID });
  s = corpInstall(s, SNARE_ID, "new");
  s = toRunnerAction(s);
  s = toRunnerAction(runnerInstall(s, FILTER_ID));
  // Set directly: enough to use Feedback Filter's 3[credit] interrupt;
  // how the Runner came by them is not what the test is about.
  s.runner.credits = 10;
  return s;
}

/** The Corp's Snare! choice: listed options, one of them "decline". */
function snareChoiceOpen(s: GameState): boolean {
  const legal = legalActions(s);
  return (
    s.pendingChoice?.chooser === "corp" &&
    legal.some((a) => a.type === "choose_option" && a.optionId === "decline")
  );
}

function answerOf(
  s: GameState,
  answer: Answer,
): Extract<Action, { type: "choose_option" }> | undefined {
  return legalActions(s).find(
    (a): a is Extract<Action, { type: "choose_option" }> =>
      a.type === "choose_option" &&
      (answer === "decline"
        ? a.optionId === "decline"
        : a.optionId !== "decline"),
  );
}

interface Stop {
  s: GameState;
  view: PublicView;
  /** The Corp's Snare! choice is open at this stop. */
  choiceOpen: boolean;
  /** The Corp has answered the Snare! choice before this stop. */
  answered: boolean;
}

/**
 * Run on the remote and walk the run to its end with listed actions,
 * keeping the spectator's view at every stop: the Runner does not jack
 * out, accesses the card, uses no mid-access ability and no interrupt
 * (it accepts the damage and the tag), every window is passed, and the Corp answers Snare! with `answer`.
 */
function walk(answer: Answer): Stop[] {
  const start = build();
  let s = step(start, {
    type: "basic_run",
    serverId: serverOf(start, SNARE_ID),
  });
  let answered = false;
  const stops: Stop[] = [];
  const keep = () =>
    stops.push({
      s,
      view: getPublicView(s, "spectator"),
      choiceOpen: snareChoiceOpen(s),
      answered,
    });
  keep();
  for (let i = 0; i < 80; i++) {
    if (!s.run) return stops;
    const legal = legalActions(s);
    let next: Action | undefined;
    if (snareChoiceOpen(s)) {
      next = answerOf(s, answer);
      answered = true;
    } else {
      next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find(
          (a) => a.type === "choose_option" && a.optionId === "breach",
        ) ??
        // The Runner uses no interrupt: the damage and the tag are taken.
        legal.find((a) => a.type === "accept_damage") ??
        legal.find((a) => a.type === "accept_tags") ??
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "pass_window");
    }
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
    keep();
  }
  throw new Error(`the run did not end (at ${s.timingKey})`);
}

/** Feedback Filter's net damage interrupt is listed for the Runner. */
function filterOffered(s: GameState): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === FILTER_ID &&
      a.abilityId === "ff-net",
  );
}

describe("Snare! accessed facedown in a remote: a spectator is not shown the Corp's choice or step 11.6_1 before the Corp pays, and sees the payment no later than the pending damage (CR 7.1.2, 7.2.1, 7.2.2, 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: accessing Snare! opens the Corp's choice of two options, and after the Corp pays 4[credit] the Runner is offered Feedback Filter's interrupt for the net damage (Snare!, Feedback Filter)", () => {
    const stops = walk("pay");
    const asked = stops.find((x) => x.choiceOpen);
    expect(asked, "the Corp's Snare! choice opens").toBeDefined();
    expect(getPublicView(asked!.s, "corp").pendingChoice?.options).toHaveLength(
      2,
    );
    expect(
      stops.some((x) => x.answered && filterOffered(x.s)),
      "Feedback Filter's interrupt offered after the Corp pays",
    ).toBe(true);
  });

  it("Corp pays: while the choice is open the spectator sees no choice and not step 11.6_1; every spectator view at 11.6_1 already shows the Corp's credits down by 4 (CR 7.1.2, 7.2.1, 10.2.2b, 10.2.3a)", () => {
    const stops = walk("pay");
    const before = stops[0]!.view.self.credits;
    const open = stops.filter((x) => x.choiceOpen);
    expect(open.length, "stops with the Corp's choice open").toBeGreaterThan(0);
    for (const [i, x] of open.entries()) {
      expect(x.view.pendingChoice, `open-choice stop ${i}: choice`).toBeNull();
      expect(x.view.timingKey, `open-choice stop ${i}: step`).not.toBe(
        CARD_ACCESSED,
      );
    }
    // Whenever the spectator's step goes from mid-access back to 11.6_1,
    // the Corp's payment is already visible; and no view shows 11.6_1
    // before it.
    stops.forEach((x, i) => {
      if (x.view.timingKey !== CARD_ACCESSED) return;
      const prev = stops[i - 1]?.view.timingKey;
      expect(
        x.view.self.credits,
        `spectator view ${i} at ${CARD_ACCESSED} (previous ${prev ?? "none"}${prev === MID_ACCESS ? ", back from mid-access" : ""}): Corp credits`,
      ).toBe(before - 4);
    });
    // Wherever the damage is pending (the Runner's interrupt offered), the
    // spectator already sees the payment.
    const pending = stops.filter((x) => filterOffered(x.s));
    expect(pending.length, "stops with the net damage pending").toBeGreaterThan(
      0,
    );
    for (const [i, x] of pending.entries()) {
      expect(
        x.view.self.credits,
        `damage-pending stop ${i} (spectator at ${x.view.timingKey}): Corp credits`,
      ).toBe(before - 4);
    }
    // The payment is open information: the spectator sees it by the end.
    expect(stops[stops.length - 1]!.view.self.credits).toBe(before - 4);
  });

  it("Corp declines: the spectator never sees step 11.6_1 during the access, nor the Corp's choice (CR 7.1.2, 7.2.1, 10.2.2a, 10.2.2b)", () => {
    const stops = walk("decline");
    expect(
      stops.some((x) => x.choiceOpen),
      "the Corp's Snare! choice opens",
    ).toBe(true);
    stops.forEach((x, i) => {
      expect(
        x.view.timingKey,
        `spectator view ${i} (engine at ${x.s.timingKey})`,
      ).not.toBe(CARD_ACCESSED);
      if (x.choiceOpen) {
        expect(x.view.pendingChoice, `spectator view ${i}: choice`).toBeNull();
      }
    });
    expect(stops[stops.length - 1]!.view.self.credits).toBe(
      stops[0]!.view.self.credits,
    );
  });
});
