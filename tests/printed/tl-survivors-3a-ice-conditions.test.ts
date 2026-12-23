/**
 * Conditions printed on ice, and on the Runner's cards that look at ice: just
 * below, at and above the number or state each names, and the exact result.
 *
 * CR 8.1.4a: a facedown card has none of its printed characteristics, so a
 * facedown resource, piece of hardware or program is none of the three.
 * CR 9.1.2: the instructions of an ability are carried out in order; a
 * condition a subroutine prints is read when that subroutine resolves.
 * CR 1.14.5: the player who carries out an instruction makes its choices.
 * CR 6.9.4a, 6.6.2: the Runner passes the ice in their position when the
 * Movement Phase begins, from an encounter or straight from an approach.
 *
 * Kamali 1.0: "Do 1 core damage unless the Runner trashes 1 installed
 * resource" (then hardware, then program). Wotan: "End the run unless the
 * Runner" spends two clicks, pays 3 credits, trashes 1 installed program,
 * suffers 1 core damage. Doomscroll: 1 tag; 1 net damage; "Do 2 net damage
 * if the Runner has at least 2 tags." Diviner: "Do 1 net damage. If you
 * trash a card this way with a printed play or install cost that is an odd
 * number, end the run. (0 is not odd.)" Valentão: gain 2; the Runner loses 2;
 * "End the run if you have more credits than the Runner." Piranhas: "You may
 * draw 1 card."; 1 net damage; "End the run if there are more cards in HQ
 * than in the grip." Zed 1.0 and 2.0: core damage "If the Runner has lost
 * [click] to break a subroutine during this run". Virtual Service Agent: a
 * tag when passed after an encounter "if they did not break its printed
 * subroutine with a decoder during that encounter". Chisel: "Whenever you
 * encounter host ice, if its strength is 0 or less, trash it. Otherwise,
 * place 1 virus counter on this program." Pichação: "Whenever you pass host
 * ice, you may gain [click]. If this is not the first time you gained [click]
 * during a run this turn, add this program to your grip." Take a Dive: "Run
 * HQ or R&D. If successful, and if a subroutine resolved during this run,
 * give the Corp 1 bad publicity. Remove this event from the game."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { act, corpInstall, newGame, runnerInstall } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { step, walk } from "../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A choice that opened: who chose, and between which options. */
interface Asked {
  chooser: string;
  options: string[];
}

/** The one passive action `walk` leaves to its caller, if any is due now. */
function idleAction(s: GameState): Action | undefined {
  if (s.pendingChoice) return undefined;
  const legal = legalActions(s);
  return legal.find(
    (a) =>
      a.type === "accept_damage" ||
      (a.type === "basic_gain_credit" && s.timingKey.endsWith(".takeAction")),
  );
}

/**
 * Play on passively until `stop`, spending spare clicks for credits and
 * preventing no damage, and answer the choices that open with `picks` in
 * order, each by its label. Fails on a choice past the last pick: the rules
 * give no player that choice there.
 */
function playOut(
  s: GameState,
  stop: (s: GameState) => boolean,
  picks: readonly RegExp[] = [],
  rez: readonly string[] = [],
): { s: GameState; asked: Asked[] } {
  const asked: Asked[] = [];
  const answer = (x: GameState) => {
    const { chooser, options } = x.pendingChoice!;
    const labels = options.map((o) => o.label);
    const pick = picks[asked.length];
    if (!pick) {
      expect.fail(
        `choice ${asked.length + 1} is one too many: the ${chooser} is asked at ${x.timingKey} to choose between ${labels.join(" / ")}`,
      );
    }
    asked.push({ chooser, options: labels });
    return options.find((o) => pick.test(o.label))?.id;
  };
  for (;;) {
    s = walk(s, (x) => x.done || stop(x) || !!idleAction(x), { answer, rez });
    if (s.done || stop(s)) return { s, asked };
    s = step(s, idleAction(s)!);
  }
}

const runOver = (s: GameState) => !s.run;
const runnerActs = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.run;
const corpActs = (s: GameState) => s.timingKey === "corp.takeAction";
const pastTheIce = (s: GameState) => s.run?.phase !== "encounter_ice";
const pickingACard = (s: GameState) => s.pendingTrashProgram !== null;
const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/** A game at the Runner's first action with `ice` protecting HQ, outermost first. */
function atRunner(
  setup: Parameters<typeof newGame>[0],
  ice: readonly string[],
): GameState {
  let s = newGame(setup);
  // How the players got their credits is not what these tests are about.
  s.corp.credits = 40;
  s.runner.credits = 40;
  for (const id of [...ice].reverse()) s = corpInstall(s, id, { ice: "hq" });
  return playOut(s, runnerActs, setup?.runnerIdentity ? [/Decline/] : []).s;
}

/** Take the run action on `server` and walk to the encounter with `ice`, rezzing it. */
function encounter(
  s: GameState,
  ice: string,
  picks: readonly RegExp[] = [],
  server: "hq" | "rd" | "archives" = "hq",
): GameState {
  s = playOut(s, runnerActs).s;
  s = step(s, { type: "basic_run", serverId: server });
  return playOut(
    s,
    (x) =>
      x.run?.phase === "encounter_ice" &&
      x.timingKey === "run.encounterPaw" &&
      zone(x, ice).endsWith(":ice") &&
      x.servers[server]!.ice[x.run.position!] === ice,
    picks,
    [ice],
  ).s;
}

const APEX = "apex-invasive-predator";
/** The Corp identity that prints no ability of use here. */
const NO_TEXT = "the-syndicate-profit-over-principle";

/** Apex, with one card of the grip installed facedown at each of `ids.length` turns. */
function apexFacedown(
  grip: string[],
  ids: readonly string[],
  ice: string,
): GameState {
  let s = newGame({ hq: [ice], grip, runnerIdentity: APEX });
  // How the players got their credits is not what these tests are about.
  s.corp.credits = 40;
  s.runner.credits = 40;
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  for (const title of ids) {
    if (runnerActs(s)) s = playOut(s, corpActs).s;
    s = playOut(s, runnerActs, [/Install/, new RegExp(title)]).s;
  }
  return s;
}

describe("a facedown installed card is no resource, hardware or program (CR 8.1.4a)", () => {
  it("Kamali 1.0 offers the Runner nothing to trash when their only resource, hardware and program are facedown: 3 core damage (CR 8.1.4a)", () => {
    const s = encounter(
      apexFacedown(
        [
          "daily-casts",
          "sports-hopper",
          "sure-gamble",
          "sure-gamble",
          "sure-gamble",
        ],
        ["Daily Casts", "Sports Hopper", "Marjanah"],
        "kamali-1-0",
      ),
      "kamali-1-0-1",
    );
    const facedown = ["daily-casts-1", "sports-hopper-1", "runner-program-1"];
    for (const id of facedown) {
      expect(zone(s, id)).toBe("runner:installed");
      expect(s.cards[id]!.faceup).toBe(false);
    }
    const { s: after, asked } = playOut(s, pastTheIce);
    expect(asked).toEqual([]);
    expect(after.runner.coreDamage).toBe(3);
    expect(after.runner.hand).toEqual([]);
    expect([...after.runner.discardPile].sort()).toEqual([
      "sure-gamble-1",
      "sure-gamble-2",
      "sure-gamble-3",
    ]);
    for (const id of facedown) expect(zone(after, id)).toBe("runner:installed");
    // The subroutines do not end the run.
    expect(after.run?.phase).toBe("movement");
  });

  it("control: beside a facedown resource, Kamali 1.0 lets the Runner trash either faceup one, and only those (CR 8.1.4a, 1.14.5)", () => {
    let s = apexFacedown(
      ["daily-casts", "fencer-fueno", "trickster-taka", "sure-gamble"],
      ["Daily Casts"],
      "kamali-1-0",
    );
    s = runnerInstall(s, "fencer-fueno-1");
    s = runnerInstall(s, "trickster-taka-1");
    s = encounter(s, "kamali-1-0-1");
    const first = playOut(s, pickingACard, [/[Tt]rash/]);
    expect(first.asked).toHaveLength(1);
    expect(first.asked[0]!.chooser).toBe("runner");
    expect(first.asked[0]!.options).toHaveLength(2);
    s = first.s;
    expect(s.pendingTrashProgram?.chooser).toBe("runner");
    expect([...s.pendingTrashProgram!.candidates].sort()).toEqual([
      "fencer-fueno-1",
      "trickster-taka-1",
    ]);
    s = act(s, { type: "choose_trash_program", cardId: "trickster-taka-1" });
    expect(zone(s, "trickster-taka-1")).toBe("runner:heap");
    // No hardware and no program: the other two subroutines each do 1 core.
    const rest = playOut(s, pastTheIce);
    expect(rest.asked).toEqual([]);
    expect(rest.s.runner.coreDamage).toBe(2);
    expect(rest.s.runner.hand).toEqual([]);
    expect([...rest.s.runner.installed].sort()).toEqual([
      "daily-casts-1",
      "fencer-fueno-1",
    ]);
  });

  it("Wotan does not offer a facedown program: with only that one the third subroutine ends the run (CR 8.1.4a)", () => {
    const s = encounter(
      apexFacedown(
        ["sure-gamble", "sure-gamble", "sure-gamble"],
        ["Marjanah"],
        "wotan",
      ),
      "wotan-1",
    );
    const { clicks, credits } = s.runner;
    // Asked for two clicks and for 3 credits, and for nothing after that.
    const { s: after, asked } = playOut(s, runOver, [
      /[Ss]pend|[Ll]ose|[Pp]ay/,
      /[Pp]ay/,
    ]);
    expect(asked.map((a) => a.chooser)).toEqual(["runner", "runner"]);
    expect(after.runner.clicks).toBe(clicks - 2);
    expect(after.runner.credits).toBe(credits - 3);
    expect(after.runner.coreDamage).toBe(0);
    expect(after.runner.hand).toHaveLength(3);
    expect(zone(after, "runner-program-1")).toBe("runner:installed");
  });
});

describe("Kamali 1.0 and Wotan with faceup cards", () => {
  it("Kamali 1.0 asks for hardware and for a program, each trashed from the rig without core damage, and for no resource (CR 9.1.2)", () => {
    let s = atRunner(
      {
        hq: ["kamali-1-0"],
        grip: ["sports-hopper", "sure-gamble", "sure-gamble"],
      },
      ["kamali-1-0-1"],
    );
    s = runnerInstall(s, "sports-hopper-1");
    s = runnerInstall(s, "runner-program-1");
    s = encounter(s, "kamali-1-0-1");
    const { s: after, asked } = playOut(s, pastTheIce, [
      /[Tt]rash.*hardware/,
      /[Tt]rash.*program/,
    ]);
    expect(asked.map((a) => a.chooser)).toEqual(["runner", "runner"]);
    // Only the resource subroutine did its damage.
    expect(after.runner.coreDamage).toBe(1);
    expect(after.runner.hand).toHaveLength(1);
    expect(after.runner.installed).toEqual([]);
    expect(zone(after, "sports-hopper-1")).toBe("runner:heap");
    expect(zone(after, "runner-program-1")).toBe("runner:heap");
    expect(after.runner.discardPile).toHaveLength(3);
  });

  it("the Runner may keep the resource and suffer the core damage (CR 1.14.5)", () => {
    let s = atRunner(
      {
        hq: ["kamali-1-0"],
        grip: ["fencer-fueno", ...Array<string>(3).fill("sure-gamble")],
      },
      ["kamali-1-0-1"],
    );
    s = runnerInstall(s, "fencer-fueno-1");
    s = encounter(s, "kamali-1-0-1");
    const { s: after, asked } = playOut(s, pastTheIce, [/core/]);
    // One for the resource kept, two for the hardware and program not there.
    expect(asked).toHaveLength(1);
    expect(after.runner.coreDamage).toBe(3);
    expect(zone(after, "fencer-fueno-1")).toBe("runner:installed");
    expect(after.runner.hand).toHaveLength(1);
    expect(after.runner.discardPile).toHaveLength(3);
  });

  it("Wotan: the Runner picks which of two installed programs to trash, and the run goes on (CR 1.14.5)", () => {
    let s = atRunner(
      { hq: ["wotan"], grip: ["bukhgalter", "sure-gamble", "sure-gamble"] },
      ["wotan-1"],
    );
    // Two installs, the run and Wotan's first cost take 5 clicks.
    s.runner.clicks = 5;
    s = runnerInstall(s, "bukhgalter-1");
    s = runnerInstall(s, "runner-program-1");
    s = encounter(s, "wotan-1");
    const picking = playOut(s, pickingACard, [
      /[Ss]pend|[Ll]ose|[Pp]ay/,
      /[Pp]ay/,
      /[Tt]rash.*program/,
    ]);
    expect(picking.asked.map((a) => a.chooser)).toEqual([
      "runner",
      "runner",
      "runner",
    ]);
    expect(picking.s.pendingTrashProgram?.chooser).toBe("runner");
    expect([...picking.s.pendingTrashProgram!.candidates].sort()).toEqual([
      "bukhgalter-1",
      "runner-program-1",
    ]);
    s = act(picking.s, {
      type: "choose_trash_program",
      cardId: "runner-program-1",
    });
    expect(s.runner.installed).toEqual(["bukhgalter-1"]);
    expect(s.runner.discardPile).toEqual(["runner-program-1"]);
    const last = playOut(s, pastTheIce, [/core|[Ss]uffer|[Pp]ay/]);
    expect(last.s.runner.coreDamage).toBe(1);
    expect(last.s.run?.phase).toBe("movement");
    expect(last.s.runner.clicks).toBe(0);
  });
});

describe("Above the Law trashes an installed resource (CR 8.1.4a, 9.1.6)", () => {
  /** Score Above the Law in the Corp's second turn; the Runner's cards are down. */
  function scoreIt(s: GameState): GameState {
    s = playOut(s, corpActs).s;
    for (let i = 0; i < 3; i++) {
      s = act(s, { type: "advance", cardId: "above-the-law-1" });
    }
    return act(s, { type: "score_agenda", cardId: "above-the-law-1" });
  }
  function installed(grip: string[], resources: string[]): GameState {
    let s = newGame({ hq: ["above-the-law"], grip, corpIdentity: NO_TEXT });
    s.runner.credits = 40; // how they got them is not what the test is about
    s = corpInstall(s, "above-the-law-1", "new");
    s = playOut(s, runnerActs).s;
    for (const id of resources) s = runnerInstall(s, id);
    return s;
  }

  it("asks nothing when the Runner has no resource, and scores as usual (CR 1.2.4)", () => {
    const before = installed(["sports-hopper"], ["sports-hopper-1"]);
    const s = scoreIt(before);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.scoreArea).toEqual(["above-the-law-1"]);
    expect(s.runner.installed).toEqual(["sports-hopper-1"]);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("asks nothing when the Runner's only resource is facedown (CR 8.1.4a)", () => {
    let s = newGame({
      hq: ["above-the-law"],
      grip: ["daily-casts"],
      runnerIdentity: APEX,
      corpIdentity: NO_TEXT,
    });
    s = corpInstall(s, "above-the-law-1", "new");
    s = playOut(s, runnerActs, [/Install/, /Daily Casts/]).s;
    s = scoreIt(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.scoreArea).toEqual(["above-the-law-1"]);
    expect(zone(s, "daily-casts-1")).toBe("runner:installed");
    expect(s.runner.discardPile).toEqual([]);
  });

  it("the Corp may trash the one resource, or decline (CR 9.1.6)", () => {
    const s = scoreIt(installed(["fencer-fueno"], ["fencer-fueno-1"]));
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(2);
    const trashed = playOut(s, (x) => !x.pendingChoice, [/[Tt]rash/]);
    expect(trashed.s.runner.discardPile).toEqual(["fencer-fueno-1"]);
    expect(trashed.s.runner.installed).toEqual([]);
    const kept = playOut(s, (x) => !x.pendingChoice, [/Decline/]);
    expect(kept.s.runner.installed).toEqual(["fencer-fueno-1"]);
    expect(kept.s.runner.discardPile).toEqual([]);
  });

  it("the Corp picks which of two resources, and may not pick hardware (CR 1.14.5)", () => {
    let s = scoreIt(
      installed(
        ["dreamnet", "wasteland", "sports-hopper"],
        ["dreamnet-1", "wasteland-1", "sports-hopper-1"],
      ),
    );
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options.find((o) => /[Tt]rash/.test(o.label))!
        .id,
    });
    expect(s.pendingTrashProgram?.chooser).toBe("corp");
    expect([...s.pendingTrashProgram!.candidates].sort()).toEqual([
      "dreamnet-1",
      "wasteland-1",
    ]);
    s = act(s, { type: "choose_trash_program", cardId: "wasteland-1" });
    expect(s.runner.discardPile).toEqual(["wasteland-1"]);
    expect(s.runner.installed).toEqual(["dreamnet-1", "sports-hopper-1"]);
  });
});

describe("Doomscroll's third subroutine counts tags when it resolves (CR 9.1.2)", () => {
  for (const { start, breakFirst, tags, net } of [
    { start: 0, breakFirst: true, tags: 0, net: 1 },
    { start: 0, breakFirst: false, tags: 1, net: 1 },
    { start: 1, breakFirst: true, tags: 1, net: 1 },
    { start: 1, breakFirst: false, tags: 2, net: 3 },
    { start: 2, breakFirst: false, tags: 3, net: 3 },
  ]) {
    it(`${start} tags before the encounter, first subroutine ${breakFirst ? "broken" : "unbroken"}: ${tags} tags and ${net} net damage (CR 9.1.2)`, () => {
      let s = atRunner(
        {
          hq: ["doomscroll"],
          grip: ["bukhgalter", ...Array<string>(4).fill("sure-gamble")],
        },
        ["doomscroll-1"],
      );
      s = runnerInstall(s, "bukhgalter-1");
      // How the Runner got the tags is not what the test is about.
      s.runner.tags = start;
      s = encounter(s, "doomscroll-1");
      if (breakFirst) {
        for (let i = 0; i < 2; i++) {
          s = act(s, {
            type: "use_paid_ability",
            cardId: "bukhgalter-1",
            abilityId: "bukhgalter-pump",
          });
        }
        s = act(s, {
          type: "break_subroutine",
          breakerId: "bukhgalter-1",
          subIndex: 0,
        });
      }
      const { s: after, asked } = playOut(s, pastTheIce);
      expect(asked).toEqual([]);
      expect(after.runner.tags).toBe(tags);
      expect(after.runner.discardPile).toHaveLength(net);
      expect(after.runner.hand).toHaveLength(5 - net);
      expect(after.runner.coreDamage).toBe(0);
      expect(after.run?.phase).toBe("movement");
    });
  }
});

describe("Diviner ends the run only for a trashed card with an odd printed cost (CR 9.1.2)", () => {
  it("a card whose cost is X is not odd: the run goes on (CR 9.1.2)", () => {
    // Brute-Force-Hack is the pool's Runner card whose cost is X.
    let s = atRunner({ hq: ["diviner"], grip: ["brute-force-hack"] }, [
      "diviner-1",
    ]);
    s = runnerInstall(s, "runner-program-1");
    s = encounter(s, "diviner-1");
    s = playOut(s, pastTheIce).s;
    expect(s.runner.discardPile).toEqual(["brute-force-hack-1"]);
    expect(s.runner.hand).toEqual([]);
    expect(s.run?.phase).toBe("movement");
  });

  function withNetShield(): GameState {
    let s = atRunner(
      { hq: ["diviner"], grip: ["net-shield", "sure-gamble", "sure-gamble"] },
      ["diviner-1"],
    );
    s = runnerInstall(s, "runner-program-1");
    s = runnerInstall(s, "net-shield-1");
    s = encounter(s, "diviner-1");
    return playOut(s, (x) => x.pendingDamage !== null).s;
  }

  it("nothing was trashed when the damage was prevented: the run goes on (CR 9.1.2)", () => {
    let s = withNetShield();
    const credits = s.runner.credits;
    const prevent = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "net-shield-1",
    );
    s = playOut(step(s, prevent!), pastTheIce).s;
    expect(s.runner.credits).toBe(credits - 1);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.run?.phase).toBe("movement");
  });

  it("control: the same damage not prevented trashes a cost-5 card and ends the run (CR 9.1.2)", () => {
    const s = playOut(withNetShield(), pastTheIce).s;
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.run).toBeNull();
    expect(s.done).toBe(false);
  });

  it("an empty grip trashes nothing: the Runner is flatlined (CR 1.7.2b)", () => {
    let s = atRunner({ hq: ["diviner"] }, ["diviner-1"]);
    s = runnerInstall(s, "runner-program-1");
    s = encounter(s, "diviner-1");
    s = playOut(s, pastTheIce).s;
    expect(s.runner.discardPile).toEqual([]);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
  });
});

describe("Valentão compares credit pools after both its other subroutines (CR 9.1.2)", () => {
  for (const { corp, runner, fund, ends, why } of [
    { corp: 5, runner: 10, fund: 0, ends: false, why: "one credit fewer" },
    { corp: 6, runner: 10, fund: 0, ends: false, why: "equal credits" },
    { corp: 7, runner: 10, fund: 0, ends: true, why: "one credit more" },
    {
      corp: 7,
      runner: 10,
      fund: 1,
      ends: true,
      why: "one credit more, the Runner's bad publicity credit aside",
    },
  ]) {
    it(`${why}: the run ${ends ? "ends" : "goes on"} (CR 9.1.2)`, () => {
      let s = atRunner({ hq: ["valentao"], grip: [] }, ["valentao-1"]);
      // How the Runner got the tag, and the Corp its bad publicity, is not
      // what the test is about.
      s.runner.tags = 1;
      if (fund) s.corp.badPublicity = fund;
      s = encounter(s, "valentao-1", [/[Tt]ag/]);
      expect(s.runner.tags).toBe(0);
      s.corp.credits = corp;
      s.runner.credits = runner;
      s = playOut(s, pastTheIce).s;
      expect(s.corp.credits).toBe(corp + 2);
      // With a bad publicity credit too, the Runner may lose that one first.
      if (!fund) expect(s.runner.credits).toBe(runner - 2);
      expect(s.run === null).toBe(ends);
    });
  }
});

describe("Piranhas compares HQ with the grip after the draw and the damage (CR 9.1.2)", () => {
  /** At Piranhas with 3 cards in HQ and `grip` in the grip. */
  function dealt(grip: number): GameState {
    const s = atRunner(
      {
        hq: ["piranhas", "hedge-fund", "hedge-fund"],
        grip: Array<string>(grip - 1).fill("sure-gamble"),
      },
      ["piranhas-1"],
    );
    s.runner.tags = 1; // to pay the rez cost with
    return encounter(s, "piranhas-1", [/[Tt]ag/]);
  }
  for (const { grip, draw, ends } of [
    { grip: 5, draw: true, ends: false },
    { grip: 4, draw: false, ends: false },
    { grip: 4, draw: true, ends: true },
    { grip: 3, draw: false, ends: true },
  ]) {
    const hq = draw ? 4 : 3;
    it(`${hq} cards in HQ and ${grip - 1} in the grip: the run ${ends ? "ends" : "goes on"} (CR 9.1.2, 9.1.6)`, () => {
      const s = dealt(grip);
      expect(s.corp.hand).toHaveLength(3);
      expect(s.runner.hand).toHaveLength(grip);
      const { s: after, asked } = playOut(s, pastTheIce, [
        draw ? /[Dd]raw/ : /Decline/,
      ]);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.chooser).toBe("corp");
      expect(asked[0]!.options).toHaveLength(2);
      expect(after.corp.hand).toHaveLength(hq);
      expect(after.runner.hand).toHaveLength(grip - 1);
      expect(after.runner.discardPile).toHaveLength(1);
      expect(after.run === null).toBe(ends);
    });
  }
});

describe("Zed looks for a [click] lost to break a subroutine during this run (CR 9.1.2)", () => {
  const grip = Array<string>(4).fill("sure-gamble");

  it("Zed 1.0 does nothing when the Runner lost no [click] in the run (CR 9.1.2)", () => {
    const s = encounter(
      atRunner({ hq: ["zed-1-0"], grip }, ["zed-1-0-1"]),
      "zed-1-0-1",
    );
    const { s: after, asked } = playOut(s, pastTheIce);
    expect(asked).toEqual([]);
    expect(after.runner.coreDamage).toBe(0);
    expect(after.runner.hand).toHaveLength(5);
    expect(after.runner.clicks).toBe(3);
    expect(after.run?.phase).toBe("movement");
  });

  it("Zed 1.0: breaking one of its subroutines with a [click] lets the other do 1 core damage (CR 9.1.2)", () => {
    let s = encounter(
      atRunner({ hq: ["zed-1-0"], grip }, ["zed-1-0-1"]),
      "zed-1-0-1",
    );
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = playOut(s, pastTheIce).s;
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.coreDamage).toBe(1);
    expect(s.runner.hand).toHaveLength(4);
  });

  it("Zed 1.0: a [click] lost to break another ice's subroutines earlier in the run counts for both (CR 9.1.2)", () => {
    let s = encounter(
      atRunner({ hq: ["eli-1-0", "zed-1-0"], grip }, [
        "eli-1-0-1",
        "zed-1-0-1",
      ]),
      "eli-1-0-1",
    );
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    s = playOut(
      s,
      (x) => x.run?.phase === "encounter_ice" && x.run.position === 1,
      [],
      ["zed-1-0-1"],
    ).s;
    expect(s.runner.coreDamage).toBe(0);
    s = playOut(s, pastTheIce).s;
    expect(s.runner.coreDamage).toBe(2);
    expect(s.runner.hand).toHaveLength(3);
  });

  it("Zed 1.0: a [click] lost to break in an earlier run this turn does not count (CR 9.1.2)", () => {
    let s = newGame({ hq: ["eli-1-0", "zed-1-0"], grip });
    s.corp.credits = 40;
    s = corpInstall(s, "eli-1-0-1", { ice: "archives" });
    s = corpInstall(s, "zed-1-0-1", { ice: "hq" });
    s = playOut(s, runnerActs).s;
    s = encounter(s, "eli-1-0-1", [], "archives");
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    s = playOut(s, runOver).s;
    expect(s.runner.clicks).toBe(1);
    s = encounter(s, "zed-1-0-1");
    s = playOut(s, pastTheIce).s;
    expect(s.runner.coreDamage).toBe(0);
    expect(s.runner.hand).toHaveLength(5);
  });

  function atZed2(hardware: readonly string[]): GameState {
    let s = atRunner(
      {
        hq: ["zed-2-0"],
        grip: ["sports-hopper", "rabbit-hole", "sure-gamble", "sure-gamble"],
      },
      ["zed-2-0-1"],
    );
    s.runner.clicks = 5;
    for (const id of hardware) {
      s = act(s, {
        type: "basic_install",
        cardId: id,
        destination: { kind: "installed" },
      });
    }
    return encounter(s, "zed-2-0-1");
  }

  it("Zed 2.0 with no [click] lost: the Corp trashes the hardware there is, one per subroutine, and does no damage (CR 1.2.4, 1.14.5)", () => {
    let s = atZed2(["sports-hopper-1"]);
    const hand = s.runner.hand.length;
    s = playOut(s, pastTheIce).s;
    // One piece of hardware: the first subroutine takes it, the second nothing.
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual(["sports-hopper-1"]);
    expect(s.runner.coreDamage).toBe(0);
    expect(s.runner.hand).toHaveLength(hand);
    expect(s.run?.phase).toBe("movement");
  });

  it("Zed 2.0: losing [click][click] to break both trash subroutines saves the hardware and does 2 core damage (CR 9.1.2)", () => {
    let s = atZed2(["sports-hopper-1"]);
    const { clicks, hand } = s.runner;
    s = act(s, { type: "break_bioroid_subroutines", subIndexes: [0, 1] });
    expect(s.runner.clicks).toBe(clicks - 2);
    s = playOut(s, pastTheIce).s;
    expect(s.runner.installed).toEqual(["sports-hopper-1"]);
    expect(s.runner.coreDamage).toBe(2);
    expect(s.runner.hand).toHaveLength(hand.length - 2);
  });
});

// Each prints "Lose [click][click]: Break up to 2 subroutines on this ice".
describe("A 2.0 bioroid's subroutines are broken for [click][click], never one (CR 9.5.1)", () => {
  for (const ice of ["zed-2-0", "eli-2-0", "ichi-2-0", "heimdall-2-0"]) {
    /** At the encounter with `ice`, with `clicks` left of the turn's four. */
    const withClicks = (clicks: number): GameState => {
      let s = atRunner({ hq: [ice] }, [`${ice}-1`]);
      for (let i = 0; i < 3 - clicks; i++) {
        s = act(s, { type: "basic_gain_credit" });
      }
      s = encounter(s, `${ice}-1`);
      expect(s.runner.clicks).toBe(clicks);
      return s;
    };
    const breaks = (s: GameState) =>
      legalActions(s).filter((a) => a.type.startsWith("break_bioroid"));

    it.skip(`${ice}: with one [click] left the Runner cannot pay [click][click] to break even one subroutine (filed, area 11, CR 9.5.1)`, () => {
      const s = withClicks(1);
      expect(breaks(s)).toEqual([]);
      expect(
        applyAction(s, { type: "break_bioroid_subroutine", subIndex: 0 }).ok,
      ).toBe(false);
    });

    it.skip(`${ice}: with two left, every way to break one or two subroutines costs both (filed, area 11, CR 9.5.1)`, () => {
      const s = withClicks(2);
      const listed = breaks(s);
      expect(listed.length).toBeGreaterThan(0);
      expect(
        listed.filter((a) => step(s, a).runner.clicks !== 0),
        "breaks that leave the Runner a click",
      ).toEqual([]);
    });
  }
});

describe("Virtual Service Agent tags unless a decoder broke its subroutine (CR 6.9.4a)", () => {
  function setup(): GameState {
    let s = atRunner(
      {
        hq: ["virtual-service-agent"],
        grip: ["gordian-blade", "crypsis"],
      },
      ["virtual-service-agent-1"],
    );
    s = runnerInstall(s, "gordian-blade-1");
    return runnerInstall(s, "crypsis-1");
  }

  it("unbroken: the Runner loses 1 credit and takes 1 tag (CR 6.9.4a)", () => {
    let s = encounter(setup(), "virtual-service-agent-1");
    const credits = s.runner.credits;
    s = playOut(s, (x) => x.timingKey === "run.jackOutWindow").s;
    expect(s.runner.credits).toBe(credits - 1);
    expect(s.runner.tags).toBe(1);
  });

  it("broken by a decoder: no credit lost and no tag (CR 6.9.4a)", () => {
    let s = encounter(setup(), "virtual-service-agent-1");
    s = act(s, {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 0,
    });
    const credits = s.runner.credits;
    s = playOut(s, runOver).s;
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.tags).toBe(0);
  });

  it("broken by an AI icebreaker that is no decoder: no credit lost, but 1 tag (CR 6.9.4a)", () => {
    let s = encounter(setup(), "virtual-service-agent-1");
    for (let i = 0; i < 2; i++) {
      s = act(s, {
        type: "use_paid_ability",
        cardId: "crypsis-1",
        abilityId: "crypsis-pump",
      });
    }
    s = act(s, {
      type: "break_subroutine",
      breakerId: "crypsis-1",
      subIndex: 0,
    });
    const credits = s.runner.credits;
    s = playOut(s, runOver).s;
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.tags).toBe(1);
  });

  it("passed without an encounter, unrezzed: no tag (CR 6.9.2c)", () => {
    let s = step(playOut(setup(), runnerActs).s, {
      type: "basic_run",
      serverId: "hq",
    });
    s = playOut(s, runOver).s;
    expect(s.cards["virtual-service-agent-1"]!.rezzed).toBe(false);
    expect(s.runner.tags).toBe(0);
  });
});

/** Install the trojan `cardId` on `ice`. */
function installOn(s: GameState, cardId: string, ice: string): GameState {
  return act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "host_ice", iceId: ice },
  });
}

describe("Chisel trashes host ice at strength 0 or less, else adds a counter (CR 9.1.2)", () => {
  for (const { ice, strength } of [
    { ice: "vanilla", strength: 0 },
    { ice: "ice-wall", strength: 1 },
    { ice: "virtual-service-agent", strength: 2 },
  ]) {
    it(`host ice of strength ${strength}: ${strength} counters, then it is trashed at encounter ${strength + 1} (CR 9.1.2)`, () => {
      let s = atRunner({ hq: [ice], grip: ["chisel"] }, [`${ice}-1`]);
      s = installOn(s, "chisel-1", `${ice}-1`);
      for (let counters = 1; counters <= strength; counters++) {
        s = encounter(s, `${ice}-1`);
        expect(s.cards["chisel-1"]!.virusCounters).toBe(counters);
        expect(zone(s, "chisel-1")).toBe("runner:installed");
        s = playOut(s, runOver).s;
        expect(s.corp.discardPile).toEqual([]);
      }
      s = playOut(s, runnerActs).s;
      s = step(s, { type: "basic_run", serverId: "hq" });
      s = playOut(s, (x) => x.corp.discardPile.length > 0, [], [`${ice}-1`]).s;
      expect(s.corp.discardPile).toEqual([`${ice}-1`]);
      // Its trojan goes with it (CR 1.12.8).
      expect(zone(s, "chisel-1")).toBe("runner:heap");
      const { credits, tags } = s.runner;
      // The trashed ice's subroutines do not resolve: the run reaches HQ.
      s = playOut(s, (x) => !x.run || !!x.run.breaching).s;
      expect(s.run?.attackedServerId).toBe("hq");
      expect(s.runner.credits).toBe(credits);
      expect(s.runner.tags).toBe(tags);
    });
  }
});

describe("Pichação offers a [click] whenever the Runner passes host ice (CR 6.6.2, 6.9.4a)", () => {
  function setup(): GameState {
    // Ice Wall would end the run; Virtual Service Agent does not.
    const s = atRunner({ hq: ["virtual-service-agent"], grip: ["pichacao"] }, [
      "virtual-service-agent-1",
    ]);
    return installOn(s, "pichacao-1", "virtual-service-agent-1");
  }
  const ice = ["virtual-service-agent-1"];
  function runHq(s: GameState, picks: RegExp[], rez: string[] = ice) {
    s = playOut(s, runnerActs).s;
    s = step(s, { type: "basic_run", serverId: "hq" });
    return playOut(s, runOver, picks, rez);
  }

  it("after an encounter: gaining the first [click] keeps the program installed (CR 6.9.4a)", () => {
    const { s, asked } = runHq(setup(), [/Gain/]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.chooser).toBe("runner");
    expect(asked[0]!.options).toHaveLength(2);
    // 4 clicks, less the install and the run, plus 1.
    expect(s.runner.clicks).toBe(3);
    expect(zone(s, "pichacao-1")).toBe("runner:installed");
  });

  it("declining gains nothing and keeps the program installed (CR 9.1.6)", () => {
    const { s, asked } = runHq(setup(), [/Decline/]);
    expect(asked).toHaveLength(1);
    expect(s.runner.clicks).toBe(2);
    expect(zone(s, "pichacao-1")).toBe("runner:installed");
  });

  it.skip("host ice left unrezzed is passed too, straight from the approach (filed, area 11, CR 6.6.2, 6.9.2c, 6.9.4a)", () => {
    const { s, asked } = runHq(setup(), [/Gain/], []);
    expect(s.cards["virtual-service-agent-1"]!.rezzed).toBe(false);
    expect(asked.map((a) => a.chooser)).toEqual(["runner"]);
    expect(s.runner.clicks).toBe(3);
    expect(zone(s, "pichacao-1")).toBe("runner:installed");
  });

  it.skip("the second [click] gained during a run this turn, in a later run, returns the program to the grip (filed, area 11, CR 9.1.2)", () => {
    const first = runHq(setup(), [/Gain/]);
    expect(first.s.runner.hand).not.toContain("pichacao-1");
    const { s } = runHq(first.s, [/Gain/]);
    expect(s.runner.clicks).toBe(3);
    expect(zone(s, "pichacao-1")).toBe("runner:grip");
    expect(s.runner.hand).toContain("pichacao-1");
  });

  it("a [click] gained in a run of an earlier turn does not count (CR 9.1.2)", () => {
    let s = runHq(setup(), [/Gain/]).s;
    s = playOut(s, corpActs).s;
    s = playOut(s, runnerActs).s;
    s = runHq(s, [/Gain/]).s;
    expect(s.runner.clicks).toBe(4);
    expect(zone(s, "pichacao-1")).toBe("runner:installed");
  });
});

describe("Take a Dive needs a successful run in which a subroutine resolved (CR 9.1.2)", () => {
  function dive(ice: string, rez: boolean, breakIt = false): GameState {
    let s = atRunner(
      {
        hq: [ice, "virtual-service-agent"],
        grip: ["take-a-dive", "gordian-blade"],
      },
      [`${ice}-1`],
    );
    s = runnerInstall(s, "gordian-blade-1");
    s = playOut(s, runnerActs).s;
    const servers = legalActions(s).flatMap((a) =>
      a.type === "play_event" && a.cardId === "take-a-dive-1"
        ? [a.serverId]
        : [],
    );
    expect(anyOrder(servers as string[])).toEqual(["hq", "rd"]);
    s = act(s, {
      type: "play_event",
      cardId: "take-a-dive-1",
      serverId: "hq",
    });
    const rezzed = rez ? [`${ice}-1`] : [];
    if (breakIt) {
      s = playOut(s, (x) => x.timingKey === "run.encounterPaw", [], rezzed).s;
      s = act(s, {
        type: "break_subroutine",
        breakerId: "gordian-blade-1",
        subIndex: 0,
      });
      return playOut(s, runOver).s;
    }
    return playOut(s, runOver, [], rezzed).s;
  }

  for (const { name, ice, rez, breakIt, bp } of [
    {
      name: "a subroutine resolved and the run succeeded: 1 bad publicity",
      ice: "virtual-service-agent",
      rez: true,
      breakIt: false,
      bp: 1,
    },
    {
      name: "the only subroutine was broken: none",
      ice: "virtual-service-agent",
      rez: true,
      breakIt: true,
      bp: 0,
    },
    {
      name: "the ice stayed unrezzed: none",
      ice: "virtual-service-agent",
      rez: false,
      breakIt: false,
      bp: 0,
    },
    {
      name: "a subroutine resolved and ended the run: none",
      ice: "vanilla",
      rez: true,
      breakIt: false,
      bp: 0,
    },
  ]) {
    it(`${name}, and the event is removed from the game (CR 9.1.2)`, () => {
      const s = dive(ice, rez, breakIt);
      expect(s.corp.badPublicity ?? 0).toBe(bp);
      expect(zone(s, "take-a-dive-1")).toBe("removed-from-game");
      expect(s.runner.discardPile).not.toContain("take-a-dive-1");
    });
  }
});
