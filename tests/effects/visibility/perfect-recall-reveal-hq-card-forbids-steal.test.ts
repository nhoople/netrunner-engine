/**
 * Perfect Recall: during a run the Corp may spend its hosted power counter
 * to reveal 1 card in HQ; for the rest of the run the Runner cannot steal
 * or trash copies of that card. Expected values come from the printed text
 * and the Comprehensive Rules (v26.03) alone.
 *
 * - Perfect Recall: "When you rez this upgrade and whenever an agenda is
 *   scored or stolen from this server or its root, place 1 power counter on
 *   this upgrade. Hosted power counter: Reveal 1 card in HQ. The Runner
 *   cannot steal or trash copies of that card for the remainder of this
 *   run. Use this ability only during a run." Rez cost 1.
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 * - CR 9.5.2f: a paid ability can be used as long as its cost is paid and
 *   its restrictions observed. With HQ empty the cost (the power counter)
 *   can be paid and the restriction (during a run) observed; the reveal is
 *   the part that cannot be carried out.
 *
 * Set up by legal play: Perfect Recall is installed in the root of HQ and
 * rezzed (placing its power counter); Hostile Takeover is the Corp's
 * first-turn draw. The Runner runs HQ with their first click.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { drive } from "../../rulings/rulings-helpers.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";

const RECALL = "perfect-recall-1";
const TAKEOVER = "hostile-takeover-1";
const USE_RECALL = {
  type: "use_paid_ability",
  cardId: RECALL,
  abilityId: "perfect-recall-reveal",
} as const;

function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

function optionId(s: GameState, label: RegExp): string {
  const all = (s.pendingChoice?.options ?? []).map((o) => o.label);
  const found = (s.pendingChoice?.options ?? []).filter((o) =>
    label.test(o.label),
  );
  expect(found, `${String(label)} among ${all.join(" | ")}`).toHaveLength(1);
  return found[0]!.id;
}

const recallUsable = (s: GameState) =>
  legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === RECALL &&
      a.abilityId === "perfect-recall-reveal",
  );

/** A run on HQ, just begun, with a rezzed Perfect Recall in HQ's root. */
function runOnHq(hqEmpty: boolean): GameState {
  let s = newGame(
    hqEmpty
      ? { hq: ["perfect-recall"], rd: ["pad-campaign"] }
      : { hq: ["hedge-fund", "perfect-recall"], rd: ["hostile-takeover"] },
  );
  s = corpInstall(s, RECALL, { root: "hq" });
  s = rez(s, RECALL);
  expect(s.cards[RECALL]!.powerCounters).toBe(1);
  if (hqEmpty) {
    // The Corp's first-turn draw, PAD Campaign, leaves HQ by install.
    s = toCorpAction(s);
    s = corpInstall(s, "pad-campaign-1", "new");
    expect(s.corp.hand).toEqual([]);
  } else {
    expect([...s.corp.hand].sort()).toEqual(["hedge-fund-1", TAKEOVER]);
  }
  s = toRunnerAction(s);
  s = applied(s, { type: "basic_run", serverId: "hq" });
  // The Runner passes priority in the paid ability window of the run's
  // initiation, giving the Corp its chance to act there.
  expect(s.timingKey).toBe("run.initiatePaw");
  s = applied(s, { type: "pass_window" });
  expect(s.timingKey).toBe("run.initiatePaw");
  return s;
}

function applied(s: GameState, action: Parameters<typeof applyAction>[1]) {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** Walk the run to HQ's breach and access Hostile Takeover. */
function accessTakeover(s: GameState): GameState {
  s = drive(
    s,
    (x) => legalActions(x).some((a) => a.type === "access_card") || !x.run,
  );
  expect(s.run).not.toBeNull();
  return accessFromHq(s, TAKEOVER);
}

describe("Perfect Recall reveals a card in HQ and the Runner cannot steal it for the rest of the run (card text, CR 1.2.4, 1.21.3, 9.5.2f)", () => {
  it.skip("the Corp picks Hostile Takeover: it is shown to both seats and stays in HQ, and the Runner who accesses it cannot steal it (CR 1.2.2, 7.2.3; filed, area 11)", () => {
    const start = runOnHq(false);
    expect(recallUsable(start)).toBe(true);
    let s = act(start, USE_RECALL);
    expect(s.cards[RECALL]!.powerCounters).toBe(0);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = act(s, {
      type: "choose_option",
      optionId: optionId(s, /Hostile Takeover/),
    });
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealsSince(start, s, viewer);
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.revealedBy).toBe("corp");
      expect(shown[0]!.cards.map((c) => c.title)).toEqual(["Hostile Takeover"]);
    }
    expect(s.cards[TAKEOVER]!.zone).toBe("corp:hq");
    s = accessTakeover(s);
    expect(
      legalActions(s).some(
        (a) => a.type === "steal_agenda" && a.cardId === TAKEOVER,
      ),
      "steal is listed",
    ).toBe(false);
    const steal = applyAction(s, { type: "steal_agenda", cardId: TAKEOVER });
    expect(steal.ok, "steal is refused").toBe(false);
  });

  it("control: when the Corp does not use Perfect Recall, the Runner who accesses Hostile Takeover steals it", () => {
    let s = accessTakeover(runOnHq(false));
    const steal = applyAction(s, { type: "steal_agenda", cardId: TAKEOVER });
    expect(steal.ok).toBe(true);
    if (!steal.ok) return;
    s = steal.state;
    expect(s.cards[TAKEOVER]!.zone).toBe("runner:score");
    expect(s.runner.scoreArea).toEqual([TAKEOVER]);
  });

  it("with HQ empty the Corp can still spend the counter during the run: nothing is revealed, no choice opens, and the run goes on (CR 1.2.4, 9.5.2f)", () => {
    const start = runOnHq(true);
    expect(recallUsable(start), "the ability is listed").toBe(true);
    const s = act(start, USE_RECALL);
    expect(s.cards[RECALL]!.powerCounters).toBe(0);
    expect(s.pendingChoice).toBeNull();
    expect(revealsSince(start, s, "corp")).toEqual([]);
    expect(revealsSince(start, s, "runner")).toEqual([]);
    expect(s.run).not.toBeNull();
  });
});
