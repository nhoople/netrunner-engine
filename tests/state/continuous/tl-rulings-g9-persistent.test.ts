/**
 * TL-rulings batch g9, items G9-4 to G9-6: persistent abilities of an
 * upgrade the Runner trashes while accessing it (CR 9.12.5), met in the
 * accesses of CR 7.1 and 7.2.
 *
 * CR 9.12.5a: "When the Runner trashes a rezzed card they are accessing, its
 * persistent abilities persist through a lingering effect that is created as
 * the source card is trashed."
 * CR 9.12.5b: "A persistent ability begins to persist simultaneously with
 * the trashing of its source card."
 * CR 9.12.5c: "An ability only persists until just after the end of the run
 * during which it began to persist."
 * CR 7.1.6a: "Some abilities can create additional costs to steal an agenda.
 * The Runner can decline to pay such costs and not steal the agenda."
 * CR 1.16.10b: "If they cannot pay for all of the costs at once, then they do
 * not pay any of the costs and the corresponding effects cannot occur."
 *
 * Old Hollywood Grid: "Persistent → The Runner cannot steal agendas from this
 * server or its root. Ignore this ability for any agenda the Runner has a
 * copy of in their score area." Trash cost 4, rez cost 5.
 * Red Herrings: "Persistent → As an additional cost to steal an agenda from
 * this server or its root, the Runner must pay 5[credit]." Trash cost 1.
 * Overseer Matrix: "Persistent → Whenever the Runner trashes a card from this
 * server or its root, you may pay 1[credit] to give the Runner 1 tag."
 * Trash cost 2.
 * PAD Campaign: trash cost 4. Project Beale: an agenda, 2 points.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

const steal = (cardId: string): Action => ({ type: "steal_agenda", cardId });

/** The Runner may not steal `cardId` now: not listed, and refused. */
function expectNoSteal(s: GameState, cardId: string): void {
  expect(legalActions(s)).not.toContainEqual(steal(cardId));
  expect(applyAction(s, steal(cardId)).ok).toBe(false);
}

/** Play the rest of the run passively (`passRun`) to its end. */
function endRun(s: GameState): GameState {
  for (let i = 0; i < 10 && s.run; i++) {
    if (s.pendingChoice) throw new Error("endRun: a choice opened");
    s = passRun(s);
  }
  return s;
}

describe("Old Hollywood Grid keeps the Runner from stealing in its server for the rest of the run it is trashed in (CR 9.12.5a, 9.12.5c)", () => {
  /**
   * Project Beale and a rezzed Old Hollywood Grid in one remote; the Runner
   * first steals the other copy of Project Beale from HQ when `copyStolen`,
   * then reaches the breach of the remote.
   */
  function toRemoteBreach(copyStolen: boolean): GameState {
    let s = newGame({
      hq: ["project-beale", "old-hollywood-grid", "project-beale"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "project-beale-1", "new");
    s = corpInstall(s, "old-hollywood-grid-1", { root: "remote-1" });
    s = rez(s, "old-hollywood-grid-1");
    if (copyStolen) {
      s = startRun(s, "hq", "breach", null);
      s = accessFromHq(s, "project-beale-2");
      s = step(s, steal("project-beale-2"));
      expect(s.runner.scoreArea).toContain("project-beale-2");
      s = endRun(s);
    }
    return startRun(s, "remote-1", "breach", null);
  }

  it("G9-4 (a): the Runner accessing the agenda in the Grid's server cannot steal it", () => {
    let s = toRemoteBreach(false);
    s = act(s, { type: "access_card", cardId: "project-beale-1" });
    expectNoSteal(s, "project-beale-1");
  });

  // TL-rulings finding (cut C, CR 9.12.5a, 9.12.5c): once Old Hollywood Grid is trashed mid-run, the engine lets the Runner steal the agenda later in the same run; its lasting effect should hold for the rest of the run.
  it.skip("G9-4 (b): after paying 4 to trash the Grid, the agenda accessed later in the same run still cannot be stolen (filed, cut C)", () => {
    let s = toRemoteBreach(false);
    s = act(s, { type: "access_card", cardId: "old-hollywood-grid-1" });
    const before = snapshot(s);
    s = act(s, { type: "trash_accessed", cardId: "old-hollywood-grid-1" });
    expectStateDelta(before, s, {
      "runner.credits": -4,
      "cards.old-hollywood-grid-1.zone": { to: "corp:archives" },
    });
    s = act(s, { type: "access_card", cardId: "project-beale-1" });
    expectNoSteal(s, "project-beale-1");
  });

  it("G9-4 (c) control: in a later run, with the Grid gone, the agenda is stolen", () => {
    let s = toRemoteBreach(false);
    // The agenda first, while the Grid is rezzed: not stolen (as in (a)).
    s = act(s, { type: "access_card", cardId: "project-beale-1" });
    if (legalActions(s).some((a) => a.type === "finish_access")) {
      s = act(s, { type: "finish_access" });
    }
    s = act(s, { type: "access_card", cardId: "old-hollywood-grid-1" });
    s = act(s, { type: "trash_accessed", cardId: "old-hollywood-grid-1" });
    s = endRun(s);
    expect(s.cards["project-beale-1"]!.zone).toBe("server:remote-1:root");
    s = startRun(s, "remote-1", "breach", null);
    s = act(s, { type: "access_card", cardId: "project-beale-1" });
    s = step(s, steal("project-beale-1"));
    expect(s.runner.scoreArea).toContain("project-beale-1");
  });

  it("G9-4 (d) control: with a copy of the agenda in the Runner's score area, it is stolen with the Grid rezzed", () => {
    let s = toRemoteBreach(true);
    expect(s.cards["old-hollywood-grid-1"]!.rezzed).toBe(true);
    s = act(s, { type: "access_card", cardId: "project-beale-1" });
    s = step(s, steal("project-beale-1"));
    expect(s.runner.scoreArea).toContain("project-beale-1");
  });
});

describe("Red Herrings' 5 to steal still applies for the rest of the run it is trashed in (CR 9.12.5a, 9.12.5b, 9.12.5c, 1.16.10b)", () => {
  /**
   * Project Beale and a rezzed Red Herrings in one remote; the Runner, with
   * `credits`, reaches the breach.
   */
  function redHerringsBreach(credits: number): GameState {
    let s = newGame({
      hq: ["project-beale", "red-herrings"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "project-beale-1", "new");
    s = corpInstall(s, "red-herrings-1", { root: "remote-1" });
    s = rez(s, "red-herrings-1");
    s = toRunnerAction(s);
    // The Runner's credits; how they got them is not the point.
    s.runner.credits = credits;
    return startRun(s, "remote-1", "breach", null);
  }

  /**
   * From `redHerringsBreach`, the Runner accesses Red Herrings, pays 1 to
   * trash it and then accesses Project Beale.
   */
  function trashThenAccess(credits: number): GameState {
    let s = redHerringsBreach(credits);
    s = act(s, { type: "access_card", cardId: "red-herrings-1" });
    s = act(s, { type: "trash_accessed", cardId: "red-herrings-1" });
    expect(s.cards["red-herrings-1"]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(credits - 1);
    return act(s, { type: "access_card", cardId: "project-beale-1" });
  }

  // TL-rulings finding (cut C, CR 9.12.5a, 9.12.5b, 1.16.10b): once Red Herrings is trashed mid-run, the engine drops its additional cost of 5 to steal for the rest of that run.
  it.skip("G9-5: with 5 credits left after the trash, the Runner pays 5 more to steal and ends at 0 (filed, cut C)", () => {
    let s = trashThenAccess(6);
    const before = snapshot(s);
    s = step(s, steal("project-beale-1"));
    expectStateDelta(before, s, {
      "runner.credits": -5,
      "cards.project-beale-1.zone": { to: "runner:score" },
    });
  });

  // TL-rulings finding (cut C, CR 9.12.5a, 9.12.5b, 1.16.10b): once Red Herrings is trashed mid-run, the engine lets the Runner steal without the 5 it can no longer pay.
  it.skip("G9-5: with 4 credits left after the trash, the Runner cannot steal (filed, cut C)", () => {
    const s = trashThenAccess(5);
    expectNoSteal(s, "project-beale-1");
  });

  it("G9-5 control: in the next run, with Red Herrings gone, stealing costs nothing more", () => {
    let s = redHerringsBreach(5);
    // The agenda first, while Red Herrings is rezzed: the Runner declines
    // its 5 (CR 7.1.6a), then trashes Red Herrings.
    s = act(s, { type: "access_card", cardId: "project-beale-1" });
    s = act(s, { type: "finish_access" });
    s = act(s, { type: "access_card", cardId: "red-herrings-1" });
    s = act(s, { type: "trash_accessed", cardId: "red-herrings-1" });
    s = endRun(s);
    expect(s.cards["project-beale-1"]!.zone).toBe("server:remote-1:root");
    s = startRun(s, "remote-1", "breach", null);
    s = act(s, { type: "access_card", cardId: "project-beale-1" });
    const before = snapshot(s);
    s = step(s, steal("project-beale-1"));
    expectStateDelta(before, s, {
      "cards.project-beale-1.zone": { to: "runner:score" },
    });
    expect(s.runner.credits).toBe(before.runner.credits);
  });
});

describe("Overseer Matrix offers the Corp a tag for each card the Runner trashes from its server in the run it is trashed in, itself included (CR 9.12.5a, 9.12.5b, 9.12.5c)", () => {
  /**
   * Take `action`, then answer each offer Overseer Matrix makes the Corp by
   * paying (the option that is not the decline), counting the offers.
   */
  function trashAndPay(
    s: GameState,
    action: Action,
  ): { s: GameState; offers: number } {
    s = act(s, action);
    let offers = 0;
    for (
      let i = 0;
      i < 5 && s.pendingChoice?.sourceId === "overseer-matrix-1";
      i++
    ) {
      const pay = s.pendingChoice.options.find(
        (o) => !o.id.includes("decline"),
      );
      if (!pay) break;
      offers++;
      s = act(s, { type: "choose_option", optionId: pay.id });
    }
    return { s, offers };
  }

  function boardAtBreach(): GameState {
    let s = newGame({
      hq: ["overseer-matrix", "pad-campaign", "red-herrings"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "overseer-matrix-1", { root: "remote-1" });
    s = corpInstall(s, "red-herrings-1", { root: "remote-1" });
    s = rez(s, "overseer-matrix-1");
    s = toRunnerAction(s);
    // Two clicks for credits: 7, enough for 2 + 4 + 1 in trash costs.
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    return startRun(s, "remote-1", "breach", null);
  }

  // TL-rulings finding (cut C, CR 9.12.5a, 9.12.5b): once Overseer Matrix is trashed, the engine gives the Corp no offer for that trash or for a later trash in its server that run.
  it.skip("G9-6: trashing the Matrix (2) and then PAD Campaign (4) gives the Corp an offer at each; paying gives 2 tags (filed, cut C)", () => {
    let s = boardAtBreach();
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "overseer-matrix-1" });
    const first = trashAndPay(s, {
      type: "trash_accessed",
      cardId: "overseer-matrix-1",
    });
    s = act(first.s, { type: "access_card", cardId: "pad-campaign-1" });
    const second = trashAndPay(s, {
      type: "trash_accessed",
      cardId: "pad-campaign-1",
    });
    s = second.s;
    expect(first.offers, "an offer as the Matrix itself is trashed").toBe(1);
    expect(second.offers, "an offer as PAD Campaign is trashed").toBe(1);
    expectStateDelta(before, s, {
      "runner.tags": 2,
      "corp.credits": -2,
      "runner.credits": -6,
    });
  });

  it("G9-6 control: with the Matrix still installed and rezzed, trashing PAD Campaign gives the Corp an offer, and paying gives 1 tag", () => {
    let s = boardAtBreach();
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
    const pad = trashAndPay(s, {
      type: "trash_accessed",
      cardId: "pad-campaign-1",
    });
    expect(pad.offers).toBe(1);
    expectStateDelta(before, pad.s, { "runner.tags": 1, "corp.credits": -1 });
  });

  it("G9-6 control: in a later run on that server, trashing Red Herrings gives the Corp no offer", () => {
    let s = boardAtBreach();
    s = act(s, { type: "access_card", cardId: "overseer-matrix-1" });
    s = trashAndPay(s, {
      type: "trash_accessed",
      cardId: "overseer-matrix-1",
    }).s;
    s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = trashAndPay(s, { type: "trash_accessed", cardId: "pad-campaign-1" }).s;
    s = endRun(s);
    expect(s.cards["red-herrings-1"]!.zone).toBe("server:remote-1:root");
    s = startRun(s, "remote-1", "breach", null);
    s = act(s, { type: "access_card", cardId: "red-herrings-1" });
    const before = snapshot(s);
    const later = trashAndPay(s, {
      type: "trash_accessed",
      cardId: "red-herrings-1",
    });
    expect(
      later.offers,
      "no offer after the run the Matrix was trashed in",
    ).toBe(0);
    expect(later.s.runner.tags).toBe(before.runner.tags);
    expect(later.s.cards["red-herrings-1"]!.zone).toBe("corp:archives");
  });
});
