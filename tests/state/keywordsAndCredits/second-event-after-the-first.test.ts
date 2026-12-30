import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import { legalActions } from "../../../src/legality/query.js";
import { CR } from "../../../src/timing/labels.js";
import type { GameState } from "../../../src/state/types/game.js";
import {
  act,
  endTurn,
  newGame,
  play,
  runnerInstall,
  takeOffer,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";

/**
 * Comet: "The first time you play an event each turn, you may play another
 * event (without spending a [click]) after the first one resolves."
 */
const YES = "Play another event without spending a click";

const labels = (s: GameState) => s.pendingChoice?.options.map((o) => o.label);

/** The cards the Runner may play as events now. */
const playable = (s: GameState) =>
  [
    ...new Set(
      legalActions(s).flatMap((a) =>
        a.type === "play_event" ? [a.cardId] : [a.type],
      ),
    ),
  ].sort();

/** The Runner's turn with Comet installed, these cards in the grip. */
function withComet(grip: string[], clicks: number, stack?: string[]) {
  let s = runnerInstall(
    endTurn(newGame({ grip: ["comet", ...grip], ...(stack ? { stack } : {}) })),
    "comet-1",
  );
  s = toRunnerAction(s);
  s.runner.clicks = clicks;
  s.runner.credits = 20; // paying is not the subject
  return s;
}

describe("Comet: another event is played right after the first one resolves (CR 8.6.7h, 5.2.2b)", () => {
  it("the Runner is asked once the first event has resolved and is in the heap", () => {
    const s = play(withComet(["easy-mark", "sure-gamble"], 1), "easy-mark-1");
    expect(labels(s)).toEqual([YES, "Decline"]);
    expect(s.runner.credits).toBe(23);
    expect(s.runner.discardPile).toEqual(["easy-mark-1"]);
  });

  it("with no click left the second event is played, and brings no offer of its own", () => {
    let s = play(
      withComet(["easy-mark", "easy-mark", "easy-mark"], 1),
      "easy-mark-1",
    );
    s = play(takeOffer(s, YES), "easy-mark-2");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.clicks).toBe(0);
    expect(s.runner.credits).toBe(26);
    expect(playable(s)).not.toContain("easy-mark-3");
  });

  it("with clicks left nothing but an event may come next, and it costs no click", () => {
    const before = withComet(["easy-mark", "easy-mark"], 3);
    expect(playable(before)).not.toContain("pass_window");
    let s = play(before, "easy-mark-1");
    s = takeOffer(s, YES);
    expect(playable(s)).toEqual(["easy-mark-2", "pass_window"]);
    expect(applyAction(s, { type: "basic_gain_credit" })).toMatchObject({
      ok: false,
      error: "The Runner is playing another event with Comet.",
      cites: [CR.playEvent],
    });
    s = play(s, "easy-mark-2");
    expect(s.runner.clicks).toBe(2);
    expect(s.timingKey).toBe("runner.actionPaw");
  });

  it("an event the first one drew may be the second", () => {
    let s = play(
      withComet(["diesel"], 1, Array<string>(6).fill("easy-mark")),
      "diesel-1",
    );
    s = takeOffer(s, YES);
    const drawn = s.runner.hand.find((id) => id.startsWith("easy-mark"))!;
    s = play(s, drawn);
    expect(s.runner.credits).toBe(23);
    expect(s.runner.clicks).toBe(0);
  });

  it("the Runner may play none after all, and the first event's action is over", () => {
    let s = play(withComet(["easy-mark", "easy-mark"], 2), "easy-mark-1");
    s = act(takeOffer(s, YES), { type: "pass_window" });
    expect(s.runner.clicks).toBe(1);
    expect(s.timingKey).toBe("runner.actionPaw");
    s = play(toRunnerAction(s), "easy-mark-2");
    expect(s.runner.clicks).toBe(0);
  });

  it("the Corp cannot tell from the step whether the grip holds an event (CR 10.2.2a, 10.2.2b)", () => {
    const afterYes = (other: string) =>
      takeOffer(play(withComet(["easy-mark", other], 2), "easy-mark-1"), YES);
    const none = afterYes("corroder");
    const one = afterYes("easy-mark");
    expect(none.timingKey).toBe("runner.takeAction");
    expect(one.timingKey).toBe(none.timingKey);
    expect(playable(none)).toEqual(["pass_window"]);
    expect(engineIdView(none, "corp")).toEqual(engineIdView(one, "corp"));
    const s = act(none, { type: "pass_window" });
    expect(s.timingKey).toBe("runner.actionPaw");
    expect(s.runner.clicks).toBe(1);
  });

  it("the answer no leaves the next event of the turn costing a click", () => {
    let s = play(withComet(["easy-mark", "easy-mark"], 2), "easy-mark-1");
    s = play(takeOffer(s, "Decline"), "easy-mark-2");
    expect(s.runner.clicks).toBe(0);
    expect(s.pendingChoice).toBeFalsy();
  });

  it("a double event still costs its additional click (CR 1.16.10b)", () => {
    // Lawyer Up: "As an additional cost to play this event, spend [click]."
    const one = takeOffer(
      play(
        withComet(["easy-mark", "lawyer-up", "easy-mark"], 1),
        "easy-mark-1",
      ),
      YES,
    );
    expect(playable(one)).toEqual(["easy-mark-2", "pass_window"]);
    const two = takeOffer(
      play(withComet(["easy-mark", "lawyer-up"], 2), "easy-mark-1"),
      YES,
    );
    expect(playable(two)).toEqual(["lawyer-up-1", "pass_window"]);
    expect(play(two, "lawyer-up-1").runner.clicks).toBe(0);
  });

  it("as the turn's first event a double event needs both its clicks (CR 1.16.10b)", () => {
    const refused = applyAction(withComet(["lawyer-up"], 1), {
      type: "play_event",
      cardId: "lawyer-up-1",
    });
    expect(refused).toMatchObject({
      ok: false,
      error: "Event requires additional click(s).",
    });
  });

  it("after a run event the Runner is asked when the run is over, and may run again with a run event", () => {
    let s = withComet(["dirty-laundry", "dirty-laundry"], 1);
    const run = (id: string) =>
      legalActions(s).find(
        (a) =>
          a.type === "play_event" &&
          a.cardId === id &&
          a.serverId === "archives",
      )!;
    s = act(s, run("dirty-laundry-1"));
    expect(s.run).toBeTruthy();
    expect(labels(s) ?? []).not.toContain(YES);
    s = walk(s, (now) => !now.run, { answer: () => "breach" });
    expect(s.run).toBeFalsy();
    expect(s.runner.discardPile).toEqual(["dirty-laundry-1"]);
    s = takeOffer(s, YES);
    s = act(s, run("dirty-laundry-2"));
    expect(s.run).toBeTruthy();
    expect(s.runner.clicks).toBe(0);
  });
});
