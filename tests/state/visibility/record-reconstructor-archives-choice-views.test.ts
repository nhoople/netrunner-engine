/**
 * Record Reconstructor: "Whenever you make a successful run on Archives,
 * instead of breaching Archives, you may add 1 faceup card from Archives to
 * the top of R&D."
 *
 * The faceup cards in Archives are open information; the facedown cards
 * are visible only to the Corp, and the Runner cannot look at them
 * (CR 4.4.6c, 10.2.2a). A card the Corp plays goes to Archives faceup, and
 * one it discards from HQ goes facedown (CR 4.4.6b). So the Runner's choice
 * offers breaching and each faceup card, names no facedown card, and is
 * the same whatever the facedown cards are (CR 10.2.2b).
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

type Facedown = "hostile-takeover" | "beanstalk-royalties";

/**
 * The Corp plays Hedge Fund (`hedge-fund-1`, to Archives faceup) and holds
 * `down-x` (added to HQ last) with five other cards; it discards down to
 * five at the end of its turn, `down-x` first, so `down-x` goes to Archives
 * facedown (CR 4.4.6b, 5.6.3a). With `playDownX`, the Corp plays `down-x`
 * (an operation) instead, so it is faceup in Archives. The Runner installs
 * Record Reconstructor and runs Archives; returns the state at the first
 * choice of the run, at its success.
 */
function runArchives(defId: Facedown, playDownX = false): GameState {
  let s = newGame({
    hq: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["record-reconstructor"],
  });
  putCard(s, defId, "corp:hq", { id: "down-x" });
  s = play(s, "hedge-fund-1");
  if (playDownX) s = play(s, "down-x");
  s = endTurn(s);
  const corpArchives = engineIdView(s, "corp").self.discardPile;
  if (
    !corpArchives.includes("down-x") ||
    !corpArchives.includes("hedge-fund-1")
  ) {
    throw new Error(
      `Archives does not hold the cards: ${corpArchives.join(", ")}`,
    );
  }
  s = runnerInstall(s, "record-reconstructor-1");
  s = act(s, { type: "basic_run", serverId: "archives" });
  return passRun(s);
}

describe("Record Reconstructor's choice offers the faceup cards in Archives only (CR 4.4.6c, 10.2.2a)", () => {
  it("the Runner is offered breaching and the faceup Hedge Fund, and nothing that names the facedown card", () => {
    const s = runArchives("hostile-takeover");
    const runnerView = engineIdView(s, "runner");
    expect(runnerView.run?.phase).toBe("success");
    const choice = runnerView.pendingChoice;
    expect(choice?.chooser).toBe("runner");
    expect(choice?.options).toHaveLength(2);
    // One option is to breach, the other names the faceup Hedge Fund.
    expect(choice?.options.some((o) => o.label.includes("Breach"))).toBe(true);
    expect(choice?.options.some((o) => o.label.includes("Hedge Fund"))).toBe(
      true,
    );
    const text = JSON.stringify(choice);
    expect(text).not.toContain("down-x");
    expect(text).not.toContain("Hostile Takeover");
  });

  it("the Runner's view of the choice is the same whatever the facedown card is (CR 10.2.2b)", () => {
    const agenda = runArchives("hostile-takeover");
    const operation = runArchives("beanstalk-royalties");
    expect(getPublicView(agenda, "runner").pendingChoice?.chooser).toBe(
      "runner",
    );
    expect(getPublicView(agenda, "runner").pendingChoice).toEqual(
      getPublicView(operation, "runner").pendingChoice,
    );
  });

  it("a spectator's view of the choice is the same whatever the facedown card is (CR 10.2.3a)", () => {
    const agenda = runArchives("hostile-takeover");
    const operation = runArchives("beanstalk-royalties");
    expect(getPublicView(agenda, "spectator").pendingChoice?.chooser).toBe(
      "runner",
    );
    expect(getPublicView(agenda, "spectator").pendingChoice).toEqual(
      getPublicView(operation, "spectator").pendingChoice,
    );
  });

  it("control: with the same card played and so faceup in Archives, the Runner is offered it too (CR 4.4.6b, 4.4.6c)", () => {
    const s = runArchives("beanstalk-royalties", true);
    const choice = engineIdView(s, "runner").pendingChoice;
    expect(choice?.chooser).toBe("runner");
    expect(choice?.options).toHaveLength(3);
    const labels = (choice?.options ?? []).map((o) => o.label);
    expect(labels.some((l) => l.includes("Hedge Fund"))).toBe(true);
    expect(labels.some((l) => l.includes("Beanstalk Royalties"))).toBe(true);
  });
});
