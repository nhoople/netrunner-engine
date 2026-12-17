/**
 * Divested Trust returns only the agenda the Runner just stole (written
 * from the rules and the printed text alone).
 *
 * Divested Trust: "Whenever the Runner steals another agenda, you may
 * forfeit this agenda to gain 5[credit] and add the stolen agenda to HQ."
 * Hostile Takeover is worth 1 agenda point; Priority Requisition 3.
 *
 * "the stolen agenda" is the one whose steal met the trigger condition
 * (CR 9.6.2), not an agenda stolen earlier. CR 8.2.5: "To forfeit an
 * agenda is to move it from a player's score area to the removed-from-game
 * zone." CR 10.2.2a: "cards in HQ" are hidden information, so the Runner
 * may not see Priority Requisition once it is in HQ.
 */
import { describe, expect, it } from "vitest";
import {
  act,
  advance,
  corpInstall,
  newGame,
  score,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

describe("Divested Trust adds only the agenda just stolen to HQ (Divested Trust, CR 9.6.2, 8.2.5, 10.2.2a)", () => {
  it("the Runner steals Priority Requisition with Hostile Takeover already stolen; the Corp forfeits Divested Trust, gains 5 credits, and Priority Requisition goes to HQ hidden while Hostile Takeover stays", () => {
    let s = newGame({
      hq: ["divested-trust", "hostile-takeover", "priority-requisition"],
    });
    // Corp turn 1: install Divested Trust and advance it twice.
    s = corpInstall(s, "divested-trust-1", "new");
    s = advance(s, "divested-trust-1");
    s = advance(s, "divested-trust-1");
    // Runner turn 1: run HQ and steal Hostile Takeover.
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "hostile-takeover-1");
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    expect(s.pendingChoice).toBeNull();
    // Corp turn 2: advance and score Divested Trust (the Corp identity's
    // own optional ability on the score is declined), then install
    // Priority Requisition in a new remote.
    s = toCorpAction(s);
    s = advance(s, "divested-trust-1");
    s = score(s, "divested-trust-1");
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(s.corp.scoreArea).toEqual(["divested-trust-1"]);
    s = corpInstall(s, "priority-requisition-1", "new");
    const remote = serverOf(s, "priority-requisition-1");

    // Runner turn 2: run that remote and steal Priority Requisition.
    s = startRun(s, remote, "breach", null);
    s = act(s, { type: "access_card", cardId: "priority-requisition-1" });
    s = act(s, { type: "steal_agenda", cardId: "priority-requisition-1" });

    expect(engineIdView(s, "corp").pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe("divested-trust-1");
    // Forfeit or decline: the ability is optional ("you may").
    expect(s.pendingChoice?.options).toHaveLength(2);
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("decline");
    const forfeit = s.pendingChoice!.options.find((o) => o.id !== "decline")!;
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: forfeit.id });

    expectStateDelta(before, s, {
      "corp.credits": 5,
      "cards.priority-requisition-1.zone": { to: "corp:hq" },
    });
    expect(s.corp.hand).toContain("priority-requisition-1");
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.cards["divested-trust-1"]!.zone).toBe("removed-from-game");

    const runnerView = engineIdView(s, "runner");
    expect(runnerView.self.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(runnerView.self.scorePoints).toBe(1);
    expect(runnerView.opponent.scoreArea).toEqual([]);
    expect(runnerView.opponent.revealedHand).toBeUndefined();
    const seen = JSON.stringify(runnerView);
    expect(seen).not.toContain("priority-requisition-1");
    expect(seen).not.toContain("Priority Requisition");
    expect(engineIdView(s, "corp").self.hand).toContain(
      "priority-requisition-1",
    );
  });
});
