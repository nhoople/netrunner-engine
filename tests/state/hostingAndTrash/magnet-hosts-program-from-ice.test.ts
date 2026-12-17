/**
 * Magnet, when rezzed, takes a program hosted on a piece of ice. Written
 * from the printed text and the Comprehensive Rules alone.
 *
 * - Magnet (ice, code gate, rez 3): "When you rez this ice, choose 1
 *   installed program hosted on a piece of ice. Host that program on this
 *   ice."
 * - Hush (program, trojan, install 1) and Botulus (program, virus, trojan,
 *   install 2): "Install only on a piece of ice."
 * - Corroder: an icebreaker installed in the rig, on no ice.
 * - CR 1.2.4: "as much of that instruction as possible is carried out. Any
 *   parts of the instruction that are not possible to carry out are
 *   ignored."
 * - CR 1.13.2: the state of being hosted is distinct from, and not
 *   exclusive of, the state of being installed: a program moved from one
 *   ice to another stays installed.
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { must } from "../../rulings/rulings-helpers.js";

const MAGNET = "magnet-1";

/**
 * On a run on HQ, at the approach to Magnet: the Runner passes priority and
 * the Corp rezzes Magnet (CR 6.9.2b), paying its cost.
 */
function rezMagnet(s: GameState): GameState {
  s = startRun(s, "hq", "approach_ice", 0);
  s = must(s, { type: "pass_window" });
  return must(s, { type: "rez_ice", cardId: MAGNET });
}

describe("Magnet hosts a program from a piece of ice (card text; CR 1.2.4, 1.13.2)", () => {
  it("with no program on any ice, rezzing Magnet costs 3 credits, opens no choice, and leaves Corroder installed in the rig", () => {
    let s = newGame({ hq: ["magnet"], grip: ["corroder"] });
    s = corpInstall(s, MAGNET, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "corroder-1");
    const credits = s.corp.credits;
    s = rezMagnet(s);
    expect(s.cards[MAGNET]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits - 3);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["corroder-1"]!.hostId).toBeUndefined();
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("corroder-1");
  });

  it("with Hush on Ice Wall and Botulus on Enigma, the Corp is asked to choose between them; picking Botulus hosts it on Magnet, still installed", () => {
    let s = newGame({
      hq: ["magnet", "ice-wall", "enigma"],
      grip: ["hush", "botulus"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = corpInstall(s, MAGNET, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = act(s, {
      type: "basic_install",
      cardId: "hush-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = act(s, {
      type: "basic_install",
      cardId: "botulus-1",
      destination: { kind: "host_ice", iceId: "enigma-1" },
    });
    expect(s.cards["hush-1"]!.hostId).toBe("ice-wall-1");
    expect(s.cards["botulus-1"]!.hostId).toBe("enigma-1");

    const credits = s.corp.credits;
    s = rezMagnet(s);
    expect(s.corp.credits).toBe(credits - 3);
    const choice = s.pendingChoice;
    expect(choice?.chooser).toBe("corp");
    expect(choice!.options).toHaveLength(2);
    const labels = choice!.options.map((o) => o.label);
    expect(labels.filter((l) => l.includes("Hush"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("Botulus"))).toHaveLength(1);

    // The Hush option moves Hush and nothing else.
    const hush = choice!.options.find((o) => o.label.includes("Hush"))!;
    const r = applyAction(s, { type: "choose_option", optionId: hush.id });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.cards["hush-1"]!.hostId).toBe(MAGNET);
      expect(r.state.cards["botulus-1"]!.hostId).toBe("enigma-1");
    }

    const botulus = choice!.options.find((o) => o.label.includes("Botulus"))!;
    s = must(s, { type: "choose_option", optionId: botulus.id });
    expect(s.cards["botulus-1"]!.hostId).toBe(MAGNET);
    expect(s.runner.installed).toContain("botulus-1");
    expect(s.cards["hush-1"]!.hostId).toBe("ice-wall-1");
    const magnetSeen = engineIdView(s, "corp")
      .servers.find((x) => x.id === "hq")!
      .ice.find((i) => i.id === MAGNET)!;
    expect(magnetSeen.hostedCards.map((c) => c.id)).toEqual(["botulus-1"]);
  });
});
