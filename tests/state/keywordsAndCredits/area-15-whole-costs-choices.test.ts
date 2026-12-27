/**
 * A nested cost that cannot be paid in full is not offered (CR 1.16.1,
 * 1.16.11): "[instructions] unless [player] [cost]" carries out the
 * instructions, and "may [cost] to [instructions]" does nothing.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The labels of the open choice's options that `wanted` matches. */
const offered = (s: GameState, wanted: RegExp): string[] =>
  (s.pendingChoice?.options ?? [])
    .map((o) => o.label)
    .filter((label) => wanted.test(label));

describe("Funhouse during a Dorm Computer run (CR 1.16.1b, 1.16.11b, 9.9.5)", () => {
  /** A run on HQ, made with Dorm Computer or the basic action, up to the encounter with Funhouse. */
  function encounterFunhouse(withDorm: boolean): GameState {
    let s = newGame({ hq: ["funhouse"], grip: ["dorm-computer"] });
    // Credits to rez Funhouse (5); where they came from does not matter here.
    s.corp.credits = 10;
    s = corpInstall(s, "funhouse-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "dorm-computer-1");
    if (withDorm) {
      s = act(s, {
        type: "use_paid_ability",
        cardId: "dorm-computer-1",
        abilityId: "dorm-computer-run",
      });
      s = takeOffer(s, "run:hq");
    } else {
      s = act(s, { type: "basic_run", serverId: "hq" });
    }
    s = walk(s, (x) => !x.run || !!x.pendingChoice, { rez: ["funhouse-1"] });
    expect(s.cards["funhouse-1"]!.rezzed).toBe(true);
    return s;
  }

  it("taking the tag is not offered while Dorm Computer prevents tags, and the run ends (CR 1.16.1b, 1.16.11b)", () => {
    let s = encounterFunhouse(true);
    expect(offered(s, /take 1 tag/i)).toEqual([]);
    // Only ending the run is left, asked or not.
    if (s.run) s = takeOffer(s);
    expect(s.run).toBeNull();
    expect(s.runner.tags).toBe(0);
  });

  it("control: on a basic run the Runner may take the tag, and the run goes on (CR 1.16.11b)", () => {
    let s = encounterFunhouse(false);
    const before = snapshot(s);
    expect(offered(s, /take 1 tag/i)).toHaveLength(1);
    s = takeOffer(s, "Take 1 tag");
    expectStateDelta(before, s, { "runner.tags": 1 });
    expect(s.run?.attackedServerId).toBe("hq");
  });
});

describe("419: Amoral Scammer when the Corp cannot pay 1 credit (CR 1.16.1, 1.16.11b)", () => {
  /** The Corp's first install of the turn, with `credits` left, and the Runner uses 419. */
  function useAmoralScammer(credits: number): GameState {
    let s = newGame({
      hq: ["pad-campaign"],
      runnerIdentity: "419-amoral-scammer",
    });
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = credits;
    s = corpInstall(s, "pad-campaign-1", "new");
    return takeOffer(s);
  }
  const exposed = (s: GameState): string[] =>
    getPublicView(s, "runner").reveals.flatMap((r) =>
      r.cards.map((c) => c.title),
    );

  it("with 0 credits the Corp is not offered to pay, and the card is exposed (CR 1.16.1, 1.16.11b)", () => {
    let s = useAmoralScammer(0);
    expect(offered(s, /^pay/i)).toEqual([]);
    // The Corp may rez the card before it is exposed; it does not.
    if (s.pendingChoice) s = declineOffer(s);
    expect(exposed(toCorpAction(s))).toEqual(["PAD Campaign"]);
  });

  it("control: with 1 credit the Corp may pay it, and the card is not exposed (CR 1.16.11b)", () => {
    let s = useAmoralScammer(1);
    const before = snapshot(s);
    expect(offered(s, /^pay/i)).toHaveLength(1);
    s = toCorpAction(takeOffer(s, "Pay 1"));
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(exposed(s)).toEqual([]);
  });

  it("with 1 credit the Corp may let the card be exposed instead, and keeps the credit (CR 1.16.11b)", () => {
    let s = useAmoralScammer(1);
    expect(s.pendingChoice!.chooser).toBe("corp");
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Pay 1¢ to prevent expose",
      "Allow expose of PAD Campaign",
    ]);
    s = takeOffer(s, "Allow expose of PAD Campaign");
    // The Corp may rez the card before it is exposed; it does not.
    if (s.pendingChoice) s = declineOffer(s);
    s = toCorpAction(s);
    expect(s.corp.credits).toBe(1);
    expect(exposed(s)).toEqual(["PAD Campaign"]);
  });
});

describe("Shattered Remains when the Corp cannot pay 1 credit (CR 1.16.1, 1.16.11a)", () => {
  /** The Runner accesses Shattered Remains with 1 advancement counter, having 1 hardware installed. */
  function accessShattered(credits: number): GameState {
    let s = newGame({ hq: ["shattered-remains"], grip: ["dorm-computer"] });
    s = corpInstall(s, "shattered-remains-1", "new");
    s = advance(s, "shattered-remains-1");
    const remote = serverOf(s, "shattered-remains-1");
    s = runnerInstall(toRunnerAction(s), "dorm-computer-1");
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = credits;
    s = startRun(s, remote, "breach", null);
    return act(s, { type: "access_card", cardId: "shattered-remains-1" });
  }

  it("with 0 credits the Corp is not offered to pay, and no hardware is trashed (CR 1.16.1, 1.16.11a)", () => {
    let s = accessShattered(0);
    expect(offered(s, /^pay/i)).toEqual([]);
    if (s.pendingChoice) s = declineOffer(s);
    const after = toRunnerAction(s);
    expect(after.cards["dorm-computer-1"]!.zone).toBe("runner:installed");
    expect(after.corp.credits).toBe(0);
  });

  it("control: with 1 credit the Corp may pay it to trash the hardware (CR 1.16.11a)", () => {
    let s = accessShattered(1);
    const before = snapshot(s);
    expect(offered(s, /^pay/i)).toHaveLength(1);
    s = takeOffer(s, "Pay 1");
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "cards.dorm-computer-1.zone": {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
  });

  it("with 1 credit the Corp is the one asked, and may decline: nothing is paid or trashed (CR 1.16.11a)", () => {
    let s = accessShattered(1);
    expect(s.pendingChoice!.chooser).toBe("corp");
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Do not pay 1¢",
      "Pay 1¢ — trash 1 hardware",
    ]);
    s = declineOffer(s);
    expect(s.corp.credits).toBe(1);
    expect(s.cards["dorm-computer-1"]!.zone).toBe("runner:installed");
  });
});

describe("Two Snare! accessed in one breach of HQ (CR 1.16.1)", () => {
  it("on exactly 4 credits the Corp pays for the first and is not offered to pay for the second (CR 1.16.1)", () => {
    let s = newGame({
      hq: ["snare", "snare"],
      grip: ["hq-interface", ...Array<string>(6).fill("easy-mark")],
    });
    setZone(s, "corp:hq", ["snare-1", "snare-2"]);
    s = runnerInstall(toRunnerAction(s), "hq-interface-1");
    // Exactly the cost of one Snare!; where it came from does not matter.
    s.corp.credits = 4;
    s = startRun(s, "hq", "breach", null);
    const before = snapshot(s);

    const accessNext = (x: GameState): GameState =>
      act(
        x,
        legalActions(x).find((a) => a.type === "access_card")!,
      );
    s = accessNext(s);
    expect(offered(s, /^pay 4/i)).toHaveLength(1);
    s = takeOffer(s, "Pay 4");
    expectStateDelta(before, s, {
      "corp.credits": -4,
      "runner.tags": 1,
      "runner.hand.length": -3,
    });

    s = act(s, { type: "finish_access" });
    const second = snapshot(s);
    s = accessNext(s);
    expect(offered(s, /^pay/i)).toEqual([]);
    if (s.pendingChoice) s = declineOffer(s);
    s = toRunnerAction(s);
    expect(s.corp.credits).toBe(0);
    expect(s.runner.tags).toBe(1);
    expect(s.runner.hand).toEqual(second.runner.hand);
  });
});

describe("Focus Group with no card installed (CR 1.16.1, 1.16.11a, 1.15.2f)", () => {
  it("the Corp may still pay X, since the installed card is chosen only after the cost is paid (CR 1.16.11a, 9.11.4f, 1.15.2f)", () => {
    let s = newGame({
      hq: ["focus-group"],
      rd: Array<string>(6).fill("hedge-fund"),
      grip: ["easy-mark", "easy-mark"],
    });
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "archives" });
    s = toCorpAction(passRun(s));
    // Enough to play Focus Group (3) and pay X.
    s.corp.credits = 10;
    expect([...s.corp.installed, ...s.runner.installed]).toEqual([]);

    s = play(s, "focus-group-1");
    s = takeOffer(s, "event");
    s = takeOffer(s, "X=2");
    const before = snapshot(s);
    expect(offered(s, /^pay 2/i)).toHaveLength(1);
    s = takeOffer(s, "Pay 2");
    expectStateDelta(before, s, { "corp.credits": -2 });
  });
});
