/**
 * Director Haas's own ability while the Runner accesses it: the trash
 * procedure notes one pending record and runs the checkpoint that marks it
 * pending (CR 9.6.12, 10.3.1a). With a second Corp ability pending in the
 * same checkpoint, the Corp orders them (CR 9.2.8d), so the window holds
 * Haas's instance open to be read: the Corp controls it, it is mandatory,
 * and it is independent of Haas leaving play (CR 9.6.13c, 9.1.8g).
 */
import { describe, expect, it } from "vitest";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import {
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";
import { fresh, must } from "../../rulings/rulings-helpers.js";

describe("Director Haas's pending record (CR 9.6.12)", () => {
  it("is the Corp's, mandatory and independent of its source, and pending in the checkpoint after the trash", () => {
    let s = fresh();
    const server = newRemote(s);
    putCard(s, "director-haas", `server:${server}:root`, { id: "dh-1" });
    // The Runner runs Haas's server and accesses Haas in the root (CR 7.4.1a).
    s = startRunAt(playToRunnerAction(s), server, "breach", null);
    s = must(s, { type: "access_card", cardId: "dh-1" });
    expect(s.run?.accessingCardId).toBe("dh-1");
    // Calvin B4L3Y was trashed by the Runner in the same instruction: its
    // ability is pending at the same checkpoint (CR 9.6.4b).
    putCard(s, "calvin-b4l3y", "corp:archives", { id: "cb-1" });
    s.turn.storedConditionalPending = [
      {
        cardId: "cb-1",
        abilityKey: "on-trash",
        effectKey: "onTrash",
        controller: "corp",
        mandatory: true,
        logLine: "Calvin B4L3Y becomes pending — trashed.",
        independentOfSource: true,
      },
    ];
    trashCard(s, "dh-1", { by: "runner", cause: "access" });
    expect(s.pendingAbilities).toContainEqual(
      expect.objectContaining({
        sourceId: "dh-1",
        abilityKey: "on-trash-while-accessed",
        controller: "corp",
        mandatory: true,
        independentOfSource: true,
        status: "pending",
      }),
    );
    // One reaction window holds both; the Corp chooses which resolves first
    // (CR 9.2.8d).
    const windows = new Set(s.pendingAbilities.map((p) => p.windowId));
    expect(windows.size).toBe(1);
    expect(s.pendingChoice?.chooser).toBe("corp");
    // Not in Archives: it waits for its own ability (CR 1.19.1).
    expect(s.corp.discardPile).not.toContain("dh-1");
  });

  it("notes no record when Haas is trashed while the Runner is not accessing it, and it goes to Archives", () => {
    let s = fresh();
    putCard(s, "director-haas", `server:${newRemote(s)}:root`, { id: "dh-1" });
    const server = newRemote(s);
    putCard(s, "pad-campaign", `server:${server}:root`, { id: "pad-1" });
    s = startRunAt(playToRunnerAction(s), server, "breach", null);
    s = must(s, { type: "access_card", cardId: "pad-1" });
    // The Runner is accessing another card (CR 7.1.5): Haas's ability is
    // only "while being accessed", so it is not met.
    trashCard(s, "dh-1", { by: "corp" });
    expect(s.corp.discardPile).toContain("dh-1");
    expect(s.pendingAbilities).not.toContainEqual(
      expect.objectContaining({ sourceId: "dh-1" }),
    );
    expect(s.runner.scoreArea).not.toContain("dh-1");
  });
});
