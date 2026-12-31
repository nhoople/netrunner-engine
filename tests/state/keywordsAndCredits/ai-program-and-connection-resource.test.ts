/**
 * Cards that count "an installed AI program" and "each unique connection
 * resource" count only cards of that type, written from the CR and the
 * printed text alone.
 *
 * - Bulwark (ice): "When the Runner encounters this ice, if there is an
 *   installed AI program, gain 2[credit]."
 * - IP Block (ice): "When the Runner encounters this ice, give them 1 tag if
 *   there is an installed AI program."
 * - Paule's Café (resource): "1[credit]: Install 1 hosted card. The first
 *   card you install this way during each of your turns costs 1[credit] less
 *   to install for each unique (♦) connection resource you have installed."
 * - CR 8.1.4a: a facedown installed Runner card has no card type and no
 *   subtypes.
 * - CR 2.16.4: a card keeps its subtypes while inactive, so an AI program in
 *   the grip or heap is one, but it is not installed.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  takeOffer,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";

/** What the encounter gave: credits the Corp gained and tags the Runner took. */
interface Gave {
  credits: number;
  tags: number;
}

/**
 * Run HQ and encounter `ice`, which the Corp rezzes on approach for its
 * printed `rezCost`. Returns what its "when the Runner encounters this ice"
 * ability gave.
 */
function encounter(s: GameState, ice: string, rezCost: number): Gave {
  s = toRunnerAction(s);
  const { credits } = s.corp;
  const { tags } = s.runner;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  return {
    credits: s.corp.credits - (credits - rezCost),
    tags: s.runner.tags - tags,
  };
}

/** The Runner's turn 1, with `ice` protecting HQ and Ice Wall protecting R&D. */
function board(ice: string, grip: string[], runnerIdentity?: string) {
  let s = newGame({ hq: [ice, "ice-wall"], grip, runnerIdentity });
  // Credits for the rezzes and installs: not what is under test.
  s.corp.credits = 20;
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s.runner.credits = 20;
  return s;
}

for (const { title, ice, rezCost, with: counted } of [
  {
    title: "Bulwark",
    ice: "bulwark",
    rezCost: 10,
    with: { credits: 2, tags: 0 },
  },
  {
    title: "IP Block",
    ice: "ip-block",
    rezCost: 2,
    with: { credits: 0, tags: 1 },
  },
]) {
  const none = { credits: 0, tags: 0 };
  const gives =
    ice === "bulwark" ? "the Corp gains 2[credit]" : "the Runner takes 1 tag";

  describe(`${title} counts an installed AI program (card text; CR 1.2.1)`, () => {
    it(`control: with Mayfly, an AI program, installed, ${gives}`, () => {
      const s = runnerInstall(endTurn(board(ice, ["mayfly"])), "mayfly-1");
      expect(encounter(s, ice, rezCost)).toEqual(counted);
    });

    it("control: with only Corroder, a program without AI, installed, nothing happens", () => {
      const s = runnerInstall(endTurn(board(ice, ["corroder"])), "corroder-1");
      expect(encounter(s, ice, rezCost)).toEqual(none);
    });

    it(`with Corroder made AI by Adjusted Matrix, ${gives}`, () => {
      let s = endTurn(board(ice, ["corroder", "adjusted-matrix"]));
      s = runnerInstall(s, "corroder-1");
      s = act(s, {
        type: "basic_install",
        cardId: "adjusted-matrix-1",
        destination: { kind: "host_card", hostId: "corroder-1" },
      });
      expect(s.cards["adjusted-matrix-1"]!.hostId).toBe("corroder-1");
      expect(encounter(s, ice, rezCost)).toEqual(counted);
    });

    it("with Mayfly in the grip, nothing happens", () => {
      const s = endTurn(board(ice, ["mayfly"]));
      expect(s.runner.hand).toContain("mayfly-1");
      expect(encounter(s, ice, rezCost)).toEqual(none);
    });

    it("with Mayfly in the heap, nothing happens", () => {
      let s = runnerInstall(endTurn(board(ice, ["mayfly"])), "mayfly-1");
      // Mayfly breaks Ice Wall on R&D, so it is trashed when that run ends.
      s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      s = act(s, {
        type: "break_subroutine",
        breakerId: "mayfly-1",
        subIndex: 0,
      });
      s = toRunnerAction(s);
      expect(s.runner.discardPile).toContain("mayfly-1");
      expect(encounter(s, ice, rezCost)).toEqual(none);
    });

    it("with Mayfly installed facedown, which has no type or subtypes, nothing happens (CR 8.1.4a)", () => {
      // Apex: "When your turn begins, you may install 1 card from your grip
      // facedown."
      let s = board(ice, ["mayfly"], "apex-invasive-predator");
      s = takeOffer(toTurnBeginChoice(s, "runner"));
      if (s.pendingChoice) s = takeOffer(s, "Mayfly");
      expect(s.runner.installed).toEqual(["mayfly-1"]);
      expect(s.cards["mayfly-1"]!.faceup).toBe(false);
      expect(encounter(s, ice, rezCost)).toEqual(none);
    });
  });
}

describe("Paule's Café: 1[credit] less for each unique connection resource installed (card text; CR 1.2.1)", () => {
  /**
   * What the Runner pays to install Gordian Blade (install cost 4) from
   * Paule's Café, the ability's own 1[credit] left out, with `installed` in
   * the rig and `inGrip` left in the grip.
   */
  function gordianBladeCost(installed: string[], inGrip: string[] = []) {
    let s = newGame({
      grip: ["paules-cafe", "gordian-blade", ...installed, ...inGrip],
    });
    s = endTurn(s);
    // Credits and clicks for the installs: not what is under test.
    s.runner.credits = 20;
    s.runner.clicks = 8;
    s = runnerInstall(s, "paules-cafe-1");
    for (const defId of installed) s = runnerInstall(s, `${defId}-1`);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "paules-cafe-1",
      abilityId: "paules-cafe-host",
    });
    s = takeOffer(s, "Gordian Blade");
    const before = s.runner.credits;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "paules-cafe-1",
      abilityId: "paules-cafe-install",
    });
    if (s.pendingChoice) s = takeOffer(s, "Gordian Blade");
    expect(s.runner.installed).toContain("gordian-blade-1");
    return before - s.runner.credits - 1;
  }

  it("control: with no other card installed, Gordian Blade costs its full 4[credit]", () => {
    expect(gordianBladeCost([])).toBe(4);
  });

  it("control: with Kati Jones, a unique connection resource, it costs 1 less", () => {
    expect(gordianBladeCost(["kati-jones"])).toBe(3);
  });

  it("control: with Kati Jones and Mr. Li, 2 unique connection resources, it costs 2 less", () => {
    expect(gordianBladeCost(["kati-jones", "mr-li"])).toBe(2);
  });

  it("with Fall Guy, a connection resource that is not unique, there is no discount", () => {
    expect(gordianBladeCost(["fall-guy"])).toBe(4);
  });

  it("with Kati Jones in the grip and not installed, there is no discount", () => {
    expect(gordianBladeCost([], ["kati-jones"])).toBe(4);
  });
});
