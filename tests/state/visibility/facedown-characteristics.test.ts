/**
 * The shared facedown check (src/state/visibility/facedown.ts).
 *
 * CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 * characteristics (name, card type, faction, cost, subtypes, influence,
 * etc), and their abilities are not active."
 *
 * A facedown installed Runner card has no characteristics and its
 * abilities are off. The same card faceup, a Runner card facedown outside
 * the rig (not installed), and an unrezzed Corp card (whose
 * characteristics are hidden from the Runner but not gone) all have them.
 */
import { describe, expect, it } from "vitest";
import { abilitiesSuppressed } from "../../../src/state/continuous/abilities.js";
import {
  hasNoCharacteristics,
  withCharacteristics,
} from "../../../src/state/visibility/facedown.js";
import { newGame } from "../../helpers/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";

describe("a facedown installed Runner card has no characteristics (CR 8.1.4a)", () => {
  it("facedown in the rig: no characteristics, abilities off", () => {
    const s = newGame({});
    putCard(s, "corroder", "runner:installed", { id: "fd" }).faceup = false;
    expect(hasNoCharacteristics(s, "fd")).toBe(true);
    expect(withCharacteristics(s, "fd")).toBeUndefined();
    expect(abilitiesSuppressed(s, "fd")).toBe(true);
  });

  it("faceup in the rig: its card type is read", () => {
    const s = newGame({});
    putCard(s, "corroder", "runner:installed", { id: "fu" });
    expect(hasNoCharacteristics(s, "fu")).toBe(false);
    expect(withCharacteristics(s, "fu")?.type).toBe("program");
    expect(abilitiesSuppressed(s, "fu")).toBe(false);
  });

  it("not installed: a grip card keeps its characteristics", () => {
    const s = newGame({ grip: ["corroder"] });
    expect(withCharacteristics(s, "corroder-1")?.type).toBe("program");
  });

  it("an unrezzed Corp card keeps its characteristics (CR 8.1.4a is about Runner cards)", () => {
    const s = newGame({});
    newRemote(s, "remote-1");
    putCard(s, "pad-campaign", "server:remote-1:root", { id: "uc" });
    expect(hasNoCharacteristics(s, "uc")).toBe(false);
    expect(withCharacteristics(s, "uc")?.type).toBe("asset");
  });
});
