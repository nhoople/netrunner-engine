/**
 * TL-rulings batch f: cards seen in TL-backfill-6 (engine #1229, #1230)
 * with no test against their printed text. Expected values come from the
 * CR (v26.03) and the printed card text only.
 */
import { runnerLink } from "../../src/state/keywordsAndCredits/link.js";
import { describe, expect, it } from "vitest";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { applyAction, getPublicView, legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  return take(s, { type: "choose_option", optionId });
}

function find(s: GameState, match: (a: Action) => boolean): Action | undefined {
  return legalActions(s).find(match);
}

const ability = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

/** Pass priority until `stop` holds, a choice opens, or nothing passes. */
function passUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 40 && !stop(s) && !s.pendingChoice; i++) {
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "continue_run");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

const encountering = (s: GameState) => s.run?.phase === "encounter_ice";
const breakListed = (s: GameState) =>
  legalActions(s).some((a) => a.type === "break_subroutine");

describe("Anansi: '[subroutine] Look at the top 5 cards of R&D and arrange them in any order'", () => {
  // TL-rulings finding: after Anansi's arrange subroutine, R&D's top 5 are replaced by new card objects and the arranged Hedge Funds are left in corp:rd outside the R&D list (invariant NO_ZONE), CR 4.1.2b, 9.12 (filed, area 13)
  it.skip("after the Corp arranges the top 5 in reverse, R&D's top 5 are those same cards in that order (CR 4.1.2b; filed, area 13)", () => {
    let s = newGame({
      hq: ["anansi"],
      rd: Array<string>(6).fill("hedge-fund"),
    });
    s.corp.credits = 20; // pool for the rez
    s = corpInstall(s, "anansi-1", { ice: "hq" });
    const top5 = s.corp.deck.slice(0, 5);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["anansi-1"] });
    s = passUntil(s, () => false);
    const order = [...top5].reverse();
    for (const id of order) s = choose(s, `rd-arrange:${id}`);
    expect(s.corp.deck.slice(0, 5)).toEqual(order);
  });
});

describe("Brahman: when an encounter ends in which it broke a subroutine, add 1 installed non-virus program to the top of the stack", () => {
  it("after Brahman breaks Ice Wall's subroutine, the Runner chooses Brahman or Corroder and the chosen one goes on top of the stack", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["brahman", "corroder"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the installs and the break
    s = runnerInstall(s, "brahman-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passUntil(s, breakListed);
    s = take(
      s,
      find(
        s,
        (a) => a.type === "break_subroutine" && a.breakerId === "brahman-1",
      )!,
    );
    s = passUntil(s, (x) => !encountering(x));
    expect([...choiceIds(s)].sort()).toEqual([
      "brahman:brahman-1",
      "brahman:corroder-1",
    ]);
    s = choose(s, "brahman:corroder-1");
    expect(s.runner.deck[0]).toBe("corroder-1");
    expect(s.runner.installed).not.toContain("corroder-1");
    expect(s.runner.installed).toContain("brahman-1");
  });
});

describe("Reflection: +1[mu] +1[link]; whenever the Runner jacks out, the Corp reveals 1 card from HQ at random", () => {
  function withReflection(): GameState {
    let s = newGame({
      hq: ["hedge-fund", "pad-campaign"],
      grip: ["reflection", "brahman", "audrey-v2", "corroder"],
    });
    // corp-asset-1 leaves HQ, so HQ holds only Hedge Fund and PAD Campaign.
    s = corpInstall(s, "corp-asset-1", "new");
    s = toRunnerAction(s);
    s.runner.credits = 30; // pool for the installs
    return runnerInstall(s, "reflection-1");
  }

  it("gives 1 link and room for 5 MU of programs", () => {
    let s = withReflection();
    expect(runnerLink(s)).toBe(1);
    expect(getPublicView(s, "corp").opponent.link).toBe(1);
    s = runnerInstall(s, "brahman-1");
    s = runnerInstall(s, "audrey-v2-1");
    s = endTurn(s);
    s = endTurn(s);
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    expect(s.runner.discardPile).toEqual([]);
    for (const id of ["brahman-1", "audrey-v2-1", "corroder-1"]) {
      expect(s.runner.installed).toContain(id);
    }
  });

  it("on jack out, a card from HQ is revealed to both seats", () => {
    let s = withReflection();
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) => !!find(x, (a) => a.type === "jack_out"));
    s = take(s, { type: "jack_out" });
    expect(s.run).toBeFalsy();
    for (const seat of ["corp", "runner"] as const) {
      const titles = getPublicView(s, seat).reveals.flatMap(
        (r) => JSON.stringify(r).match(/Hedge Fund|PAD Campaign/g) ?? [],
      );
      expect(titles, seat).toHaveLength(1);
    }
  });
});

describe("Banner: 2[credit]: subroutines on the barrier cannot end the run for the remainder of this encounter", () => {
  function encounterIceWall(useBanner: boolean): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["banner"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the install and the ability
    s = runnerInstall(s, "banner-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    if (useBanner) {
      s = passUntil(s, (x) => !!find(x, ability("banner-1")));
      s = take(s, find(s, ability("banner-1"))!);
    }
    return passUntil(s, (x) => !x.run || x.run.phase === "movement");
  }

  it("control: without Banner's ability, Ice Wall's subroutine ends the run", () => {
    expect(encounterIceWall(false).run).toBeFalsy();
  });

  it("with it used, the subroutine resolves but the run goes on past Ice Wall", () => {
    const s = encounterIceWall(true);
    expect(s.run?.phase).toBe("movement");
  });
});

describe("Audrey v2: whenever the Runner trashes a card they are accessing, place 1 virus counter on it", () => {
  it("trashing an accessed PAD Campaign places 1 virus counter", () => {
    let s = newGame({ hq: ["pad-campaign"], grip: ["audrey-v2"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the install and the trash cost
    s = runnerInstall(s, "audrey-v2-1");
    expect(s.cards["audrey-v2-1"]!.virusCounters ?? 0).toBe(0);
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    s = passUntil(s, (x) => !!find(x, (a) => a.type === "trash_accessed"));
    for (
      let i = 0;
      i < 4 && !find(s, (a) => a.type === "trash_accessed");
      i++
    ) {
      const next = find(s, (a) => a.type === "access_card");
      if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
      else if (next) s = take(s, next);
      else break;
    }
    s = take(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.cards["audrey-v2-1"]!.virusCounters).toBe(1);
  });
});

describe("Lobisomem: a power counter when installed and whenever it fully breaks a code gate", () => {
  it("installed it has 1 power counter, and 2 after it fully breaks Enigma", () => {
    let s = newGame({ hq: ["enigma"], grip: ["lobisomem"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 30; // pool for the install, strength and breaks
    s = runnerInstall(s, "lobisomem-1");
    expect(s.cards["lobisomem-1"]!.powerCounters).toBe(1);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    s = passUntil(s, (x) => !!find(x, ability("lobisomem-1")));
    for (let i = 0; i < 8; i++) {
      const brk =
        find(
          s,
          (a) => a.type === "break_subroutine" && a.breakerId === "lobisomem-1",
        ) ?? find(s, ability("lobisomem-1", "lobisomem-break-cg"));
      if (!brk) break;
      s = take(s, brk);
      if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
    }
    s = passUntil(s, (x) => !encountering(x));
    expect(s.cards["lobisomem-1"]!.powerCounters).toBe(2);
  });
});

describe("Living Mural and Umbrella: Umbrella interfaces only with ice hosting a trojan; breaking a subroutine lets each player draw 1", () => {
  function encounterEnigma(withMural: boolean): GameState {
    let s = newGame({ hq: ["enigma"], grip: ["living-mural", "umbrella"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 30; // pool for the installs and the breaks
    s = runnerInstall(s, "umbrella-1");
    if (withMural) {
      s = act(s, {
        type: "basic_install",
        cardId: "living-mural-1",
        destination: { kind: "host_ice", iceId: "enigma-1" },
      } as Action);
    }
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    return passUntil(
      s,
      (x) => !!find(x, ability("umbrella-1")) || breakListed(x),
    );
  }

  it("control: with no trojan on Enigma, Umbrella offers no break", () => {
    const s = encounterEnigma(false);
    expect(find(s, ability("umbrella-1", "umbrella-break"))).toBeUndefined();
  });

  it("with Living Mural hosted on Enigma, Umbrella breaks, and each player may draw 1", () => {
    let s = encounterEnigma(true);
    const handBefore = [s.corp.hand.length, s.runner.hand.length];
    s = take(s, find(s, ability("umbrella-1", "umbrella-break"))!);
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      s = choose(
        s,
        choiceIds(s).find((id) => id.includes("draw")) ?? choiceIds(s)[0]!,
      );
    }
    expect([s.corp.hand.length, s.runner.hand.length]).toEqual([
      handBefore[0]! + 1,
      handBefore[1]! + 1,
    ]);
  });
});

/** Play the Corp's turn on (gaining credits) to the Runner's first choice or action. */
function corpTurnToRunner(s: GameState): GameState {
  for (let i = 0; i < 40 && !s.pendingChoice; i++) {
    if (s.timingKey === "runner.takeAction") break;
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "basic_gain_credit") ??
      l.find((a) => a.type === "discard_to_hand_size");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

describe("Mind Game: if the psi bids differ, the Corp chooses another server and the Runner moves to its outermost position; jacking out costs 1 installed card to the bottom of the stack", () => {
  function afterMindGame(): GameState {
    let s = newGame({ hq: ["mind-game", "ice-wall"] });
    s = corpInstall(s, "mind-game-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install and the bid
    s = runnerInstall(s, "runner-program-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["mind-game-1"] });
    return psiBids(s, 0, 1);
  }

  it("the Corp's choice is of another server, not HQ; choosing R&D puts the Runner at R&D's outermost ice (CR 6.2.8b)", () => {
    let s = afterMindGame();
    const ids = choiceIds(s);
    expect(ids.some((id) => id.endsWith(":rd"))).toBe(true);
    expect(ids.some((id) => id.endsWith(":hq"))).toBe(false);
    s = choose(
      s,
      ids.find((id) => id.endsWith(":rd"))!,
    );
    // "The Runner may jack out."
    expect(choiceIds(s)).toContain("jack_out");
    s = choose(s, "continue");
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.run?.position).toBe(0);
    expect(engineRun(s)).toEqual(["rd", "approach_ice", 0]);
  });

  it("jacking out after it adds the installed Marjanah to the bottom of the stack", () => {
    let s = afterMindGame();
    s = choose(
      s,
      choiceIds(s).find((id) => id.endsWith(":rd"))!,
    );
    s = choose(s, "jack_out");
    // Marjanah is the only installed card, so the only one to choose.
    if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
    expect(s.run).toBeFalsy();
    expect(s.runner.installed).not.toContain("runner-program-1");
    expect(s.runner.deck.at(-1)).toBe("runner-program-1");
  });
});

/**
 * Play on (passing, continuing the run) to the psi game, then bid. The
 * engine takes the Runner's secret bid first; the order is not under test.
 */
function psiBids(s: GameState, corp: number, runner: number): GameState {
  for (let i = 0; i < 40; i++) {
    if (find(s, (a) => a.type === "psi_runner_bid")) break;
    const cont = choiceIds(s).find((id) => id.includes("continue"));
    if (cont) s = choose(s, cont);
    else
      s = passUntil(
        s,
        (x) =>
          !!find(x, (a) => a.type === "psi_runner_bid") || !!x.pendingChoice,
      );
  }
  s = take(s, { type: "psi_runner_bid", amount: runner });
  return take(s, { type: "psi_corp_bid", amount: corp });
}

/** The run as the Runner's seat sees it: server, phase, position. */
function engineRun(s: GameState): unknown[] {
  const run = getPublicView(s, "runner").run;
  return [run?.attackedServerId, run?.phase, run?.position];
}

describe("Mirāju: when an encounter ends and its printed subroutine was broken, the Runner moves to Archives' outermost position, may jack out, and Mirāju is derezzed", () => {
  it("after Gordian Blade breaks its subroutine, the Runner is at Archives' outermost ice and Mirāju is unrezzed", () => {
    let s = newGame({ hq: ["miraju", "ice-wall"], grip: ["gordian-blade"] });
    s = corpInstall(s, "miraju-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the install and the break
    s = runnerInstall(s, "gordian-blade-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["miraju-1"] });
    s = passUntil(s, breakListed);
    s = take(
      s,
      find(
        s,
        (a) =>
          a.type === "break_subroutine" && a.breakerId === "gordian-blade-1",
      )!,
    );
    s = passUntil(s, (x) => !encountering(x));
    expect(s.cards["miraju-1"]!.rezzed).toBe(false);
    expect(s.run?.attackedServerId).toBe("archives");
    expect(getPublicView(s, "runner").run?.attackedServerId).toBe("archives");
    // "They may jack out."
    expect(choiceIds(s).some((id) => id.includes("jack"))).toBe(true);
    s = choose(
      s,
      choiceIds(s).find((id) => id.includes("continue"))!,
    );
    s = passUntil(s, (x) => x.run?.phase === "approach_ice");
    expect(engineRun(s)).toEqual(["archives", "approach_ice", 0]);
  });
});

describe("Letheia Nisei: the first time the Runner approaches its server, a psi game; if the bids differ the Corp may trash it to move the Runner to the outermost position", () => {
  it("bids 0 and 1: trashing it puts the Runner at HQ's outermost ice", () => {
    let s = newGame({ hq: ["letheia-nisei", "ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "letheia-nisei-1", { root: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the bid
    s = startRun(s, "hq", "approach_ice", 0);
    s = take(s, { type: "pass_window" });
    s = take(s, { type: "rez_asset", cardId: "letheia-nisei-1" });
    s = psiBids(s, 0, 1);
    s = choose(
      s,
      choiceIds(s).find((id) => id.includes("trash"))!,
    );
    expect(s.corp.discardPile).toContain("letheia-nisei-1");
    s = passUntil(s, (x) => x.run?.phase === "approach_ice");
    // "They may jack out."
    expect(choiceIds(s).some((id) => id.includes("jack"))).toBe(true);
    s = choose(
      s,
      choiceIds(s).find((id) => id.includes("continue"))!,
    );
    s = passUntil(s, (x) => x.run?.phase === "approach_ice");
    expect(engineRun(s)).toEqual(["hq", "approach_ice", 0]);
  });
});

describe("Light the Fire! with Security Testing on the same remote server", () => {
  it("the cost deals 1 core damage; on success the root is trashed and Security Testing's 2 credits replace the breach", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["light-the-fire", "security-testing", "sure-gamble"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the installs
    s = runnerInstall(s, "light-the-fire-1");
    s = runnerInstall(s, "security-testing-1");
    s = endTurn(s);
    s = corpTurnToRunner(s);
    s = choose(s, "st-server:remote-1");
    s = corpTurnToRunner(s);
    const credits = s.runner.credits;
    const coreDamage = s.runner.coreDamage;
    s = take(s, {
      type: "use_paid_ability",
      cardId: "light-the-fire-1",
      abilityId: "ltf-run",
      serverId: "remote-1",
    });
    expect(s.runner.coreDamage).toBe(coreDamage + 1);
    expect(s.runner.discardPile).toContain("light-the-fire-1");
    for (let i = 0; i < 8 && s.run; i++) {
      s = passUntil(s, (x) => !x.run);
      if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
    }
    expect(s.run).toBeFalsy();
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.runner.credits).toBe(credits + 2);
  });
});
