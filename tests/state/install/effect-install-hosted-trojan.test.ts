/**
 * An install from a card effect follows the same install procedure as the
 * install action (CR 8.5.16), including the choice of destination and host
 * (CR 8.5.16b). Egret reads "Install only on a rezzed piece of ice.": it is
 * installed onto a rezzed piece of ice, and while there is none it cannot be
 * installed at all (CR 1.13.6c). A trojan with no such limit, Ika, installs
 * in the rig like any program.
 *
 * The rezzed ice is an Ice Wall protecting HQ, which the Corp installs and
 * rezzes as the Runner approaches it on a run; its "End the run." ends that
 * run. Each control leaves the Ice Wall unrezzed.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";

/** The open choice's options, as ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function names(optionId: string, cardId: string): boolean {
  return (
    optionId === cardId ||
    optionId.endsWith(`:${cardId}`) ||
    optionId.endsWith(`-${cardId}`)
  );
}

/** Whether the open choice offers `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return optionIds(s).some((o) => names(o, cardId));
}

/** Choose the option of the open choice that names `cardId`. */
function choose(s: GameState, cardId: string): GameState {
  const id = optionIds(s).find((o) => names(o, cardId));
  if (!id) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey}: ${optionIds(s).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: id });
}

/**
 * The Corp installs Ice Wall protecting HQ; with `rezzed`, the Runner runs
 * HQ and the Corp rezzes it on approach (CR 6.9.2b), and its subroutine ends
 * the run. Returns at the Runner's next action.
 */
function iceWall(rezzed: boolean, deal: Deal): GameState {
  let s = newGame({ ...deal, hq: ["ice-wall", ...(deal.hq ?? [])] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(s);
  // Credits for the installs; how they got there is not under test.
  s.runner.credits = 20;
  if (rezzed) {
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
    s = toRunnerAction(s);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  }
  return s;
}

function expectEgretOnIceWall(s: GameState) {
  expect(s.cards["egret-1"]?.hostId).toBe("ice-wall-1");
  expect(s.runner.hand).not.toContain("egret-1");
}

/**
 * Each card's way from the Runner's action to its open choice of what to
 * install, with Egret (in the grip, or for The Price on top of the stack)
 * among the cards it may install if the rules allow it. `other` is a
 * program the choice offers either way: Marjanah, the Runner's default
 * card in the grip, or for The Price, Corroder.
 */
const CARDS: Array<{
  title: string;
  deal: Deal;
  other?: string;
  toChoice: (s: GameState) => GameState;
}> = [
  {
    title: "Rigging Up",
    deal: { grip: ["egret", "rigging-up"] },
    toChoice: (s) => play(s, "rigging-up-1"),
  },
  {
    title: "The Artist",
    deal: { grip: ["egret", "the-artist"] },
    toChoice: (s) =>
      act(runnerInstall(s, "the-artist-1"), {
        type: "use_paid_ability",
        cardId: "the-artist-1",
        abilityId: "the-artist-install",
      }),
  },
  {
    title: "Rejig",
    deal: { grip: ["egret", "plascrete-carapace", "rejig"] },
    // The additional cost: Plascrete Carapace, the one installed card that
    // can pay it, back to the grip (the choice opens only if it is asked).
    toChoice: (s) => {
      s = play(runnerInstall(s, "plascrete-carapace-1"), "rejig-1");
      return s.runner.installed.includes("plascrete-carapace-1")
        ? choose(s, "plascrete-carapace-1")
        : s;
    },
  },
  {
    title: "Bahia Bands",
    deal: { grip: ["egret", "bahia-bands"] },
    toChoice: (s) => {
      s = act(s, {
        type: "play_event",
        cardId: "bahia-bands-1",
        serverId: "archives",
      });
      s = passRun(s);
      return act(s, { type: "choose_option", optionId: "install-discount" });
    },
  },
  {
    title: "The Price",
    deal: {
      grip: ["the-price"],
      stack: ["egret", "corroder", "sure-gamble", "sure-gamble"],
    },
    other: "corroder-1",
    toChoice: (s) => play(s, "the-price-1"),
  },
  {
    title: "Window of Opportunity",
    deal: { grip: ["egret", "window-of-opportunity"] },
    toChoice: (s) =>
      act(s, {
        type: "play_event",
        cardId: "window-of-opportunity-1",
        serverId: "archives",
      }),
  },
];

for (const card of CARDS) {
  describe(`${card.title} installs Egret only onto a rezzed piece of ice (CR 1.13.6c, 8.5.16b)`, () => {
    it(`${card.title} installs Egret hosted on the rezzed Ice Wall`, () => {
      let s = card.toChoice(iceWall(true, card.deal));
      expect(offers(s, "egret-1")).toBe(true);
      s = choose(s, "egret-1");
      expectEgretOnIceWall(s);
    });

    it(`control: with no rezzed ice, ${card.title} cannot install Egret`, () => {
      const s = card.toChoice(iceWall(false, card.deal));
      // The choice is open, offering another program.
      expect(offers(s, card.other ?? "runner-program-1")).toBe(true);
      expect(offers(s, "egret-1")).toBe(false);
    });
  });
}

describe("Arissana Rocha Nahu installs Egret only onto a rezzed piece of ice, and keeps it when the run ends (CR 1.13.6c, 8.5.16b)", () => {
  const deal: Deal = {
    grip: ["egret"],
    runnerIdentity: "arissana-rocha-nahu-street-artist",
  };
  const useArissana = (s: GameState) =>
    act(s, {
      type: "use_paid_ability",
      cardId: "arissana-rocha-nahu-street-artist-1",
      abilityId: "arissana-install-program",
    });

  it("during the encounter with the rezzed Ice Wall, Arissana installs Egret hosted on it, and Egret, a trojan, stays when the run ends", () => {
    let s = iceWall(false, deal);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = useArissana(s);
    expect(offers(s, "egret-1")).toBe(true);
    s = choose(s, "egret-1");
    expectEgretOnIceWall(s);
    // "When that run ends, trash that program if it is not a trojan."
    s = passRun(s);
    expect(s.run).toBeFalsy();
    expectEgretOnIceWall(s);
    expect(s.runner.discardPile).not.toContain("egret-1");
  });

  it("control: approaching the unrezzed Ice Wall, Arissana cannot install Egret", () => {
    let s = iceWall(false, deal);
    s = startRun(s, "hq", "approach_ice", 0);
    s = useArissana(s);
    // The choice is open, offering Marjanah, the Runner's default card.
    expect(offers(s, "runner-program-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(false);
  });
});

describe("A trojan with no install limit, Ika, installs in the rig like any program (CR 1.13.6c, 8.5.16b)", () => {
  it("with no rezzed ice, Rigging Up installs Ika into the rig", () => {
    let s = iceWall(false, { grip: ["ika", "rigging-up"] });
    s = play(s, "rigging-up-1");
    s = choose(s, "ika-1");
    expect(s.runner.installed).toContain("ika-1");
    expect(s.cards["ika-1"]?.hostId).toBeUndefined();
    expect(s.runner.hand).not.toContain("ika-1");
  });

  const arissana = (program: string) => {
    let s = newGame({
      grip: [program],
      runnerIdentity: "arissana-rocha-nahu-street-artist",
    });
    s = toRunnerAction(s);
    // Credits for the install; how they got there is not under test.
    s.runner.credits = 20;
    s = startRun(s, "archives", "movement", null);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "arissana-rocha-nahu-street-artist-1",
      abilityId: "arissana-install-program",
    });
    s = choose(s, `${program}-1`);
    expect(s.runner.installed).toContain(`${program}-1`);
    return passRun(s);
  };

  it("Arissana installs Ika into the rig during a run, and Ika, a trojan, stays when the run ends", () => {
    const s = arissana("ika");
    expect(s.run).toBeFalsy();
    expect(s.runner.installed).toContain("ika-1");
    expect(s.runner.discardPile).not.toContain("ika-1");
  });

  it("control: Corroder, not a trojan, installed by Arissana is trashed when the run ends", () => {
    const s = arissana("corroder");
    expect(s.run).toBeFalsy();
    expect(s.runner.installed).not.toContain("corroder-1");
    expect(s.runner.discardPile).toContain("corroder-1");
  });
});
