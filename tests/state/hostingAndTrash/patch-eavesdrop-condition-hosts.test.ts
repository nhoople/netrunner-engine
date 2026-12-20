/**
 * Operations that install themselves on ice as hosted condition counters:
 * Patch on rezzed ice, Eavesdrop on any ice, and Tithonium, which cannot
 * host. Written from the printed text and the Comprehensive Rules alone.
 *
 * - Patch (operation, play 0): "Install Patch on a rezzed piece of ice as a
 *   hosted condition counter with the text 'Host ice has +2 strength.'"
 * - Eavesdrop (operation, play 1): "Install Eavesdrop on a piece of ice as
 *   a hosted condition counter with the text 'Whenever the Runner
 *   encounters host ice, Trace[3]. If successful, give the Runner 1 tag.'"
 * - Tithonium (ice, rez 9, strength 5): "Tithonium cannot host cards."
 * - CR 1.13.6d: "Some operations and events convert themselves into
 *   condition counters and install themselves hosted onto other cards."
 * - CR 1.2.4: "as much of that instruction as possible is carried out. Any
 *   parts of the instruction that are not possible to carry out are
 *   ignored."
 * - CR 1.9.5j, 1.13.6d: a condition counter is a counter, not a card, so
 *   "cannot host cards" does not refuse it.
 * - CR 10.2.2a: unrezzed ice is hidden information to the Runner.
 */
import { describe, expect, it } from "vitest";
import { effectiveIceStrength, getPublicView } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

describe("Patch, Eavesdrop and Tithonium (card text; CR 1.13.6d, 1.2.4, 10.2.2a)", () => {
  it("with no rezzed ice, playing Patch opens no choice and Patch goes to Archives faceup", () => {
    let s = newGame({ hq: ["patch", "ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    s = play(s, "patch-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["patch-1"]!.hostId).toBeUndefined();
    expect(s.corp.discardPile).toContain("patch-1");
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(
      "patch-1",
    );
  });

  it("with Tithonium the only rezzed ice, playing Patch hosts it on Tithonium: a condition counter is not a card (CR 1.9.5j, 1.13.6d)", () => {
    let s = newGame({ hq: ["tithonium", "patch"] });
    s = corpInstall(s, "tithonium-1", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    // Enough for Tithonium's printed rez cost; how the Corp came by the
    // credits is not what the test is about.
    s.corp.credits = 9;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tithonium-1"] });
    s = passRun(s);
    s = toCorpAction(s);
    expect(s.cards["tithonium-1"]!.rezzed).toBe(true);
    expect(effectiveIceStrength(s, "tithonium-1")).toBe(5);

    s = play(s, "patch-1");
    // "Cannot host cards" does not refuse a condition counter, and a
    // checkpoint does not trash it (CR 1.9.5j, 1.13.6d, 10.3.1e).
    const offer = s.pendingChoice?.options.find((o) =>
      o.label.includes("Tithonium"),
    );
    if (offer) s = act(s, { type: "choose_option", optionId: offer.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["patch-1"]!.hostId).toBe("tithonium-1");
    expect(s.corp.discardPile).not.toContain("patch-1");
  });

  it("with Enigma unrezzed protecting HQ, playing Eavesdrop asks the Corp, whose option names Enigma while the Runner's view does not; Eavesdrop is then hosted on Enigma faceup", () => {
    let s = newGame({ hq: ["enigma", "eavesdrop"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = play(s, "eavesdrop-1");
    const choice = s.pendingChoice;
    expect(choice?.chooser).toBe("corp");
    expect(choice!.options).toHaveLength(1);
    const corpSees = getPublicView(s, "corp").pendingChoice!.options;
    expect(corpSees.map((o) => o.label).join(" ")).toContain("Enigma");
    const runnerSees = getPublicView(s, "runner").pendingChoice;
    expect(runnerSees).not.toBeNull();
    expect(JSON.stringify(runnerSees)).not.toContain("Enigma");

    s = act(s, { type: "choose_option", optionId: choice!.options[0]!.id });
    expect(s.cards["eavesdrop-1"]!.hostId).toBe("enigma-1");
    expect(s.cards["eavesdrop-1"]!.faceup).toBe(true);
    const enigmaSeen = engineIdView(s, "runner")
      .servers.find((x) => x.id === "hq")!
      .ice.find((i) => i.id === "enigma-1")!;
    expect(enigmaSeen.title).toBeNull();
    expect(enigmaSeen.hostedCards).toEqual([
      expect.objectContaining({
        id: "eavesdrop-1",
        title: "Eavesdrop",
        faceup: true,
      }),
    ]);
  });
});
