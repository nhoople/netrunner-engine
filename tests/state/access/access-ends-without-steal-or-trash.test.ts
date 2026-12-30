/**
 * An access that ends because its card went somewhere, neither stolen nor
 * trashed (CR 7.1.7, 7.2.4): MaW, Aeneas Informant and Aumakua each see a
 * card the Runner accessed and did not steal or trash.
 */
import { describe, expect, it } from "vitest";
import {
  legalActions,
  type Action,
  type GameState,
} from "../../../src/index.js";
import { suppressAbilities } from "../../../src/state/continuous/lingeringEffects.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

const labels = (s: GameState) => s.pendingChoice!.options.map((o) => o.label);

/** Play on, taking `take`'s action or option when there is one, until the run is over. */
function toRunEnd(
  s: GameState,
  take: (a: Action) => boolean,
  option: RegExp = /^accept$/,
): { s: GameState; asked: string[] } {
  const asked: string[] = [];
  for (let i = 0; i < 80; i++) {
    if (!s.run && !s.pendingChoice) return { s, asked };
    if (s.pendingChoice) {
      const { options, sourceId } = s.pendingChoice;
      asked.push(sourceId!);
      const o =
        options.find((x) => option.test(x.id) || option.test(x.label)) ??
        options[0]!;
      s = act(s, { type: "choose_option", optionId: o.id });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find(take) ??
      (
        [
          "access_card",
          "finish_access",
          "finish_breach",
          "continue_run",
          "pass_window",
        ] as const
      )
        .map((t) => legal.find((a) => a.type === t))
        .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error("the run did not end");
}

const never = () => false;

/** `cards` installed by the Runner in their first turn, the Corp's `hq` in HQ. */
function runnerWith(
  hq: string[],
  cards: string[],
  extra: { grip?: string[]; remote?: boolean } = {},
): GameState {
  let s = newGame({ hq, grip: [...cards, ...(extra.grip ?? [])] });
  if (extra.remote) s = corpInstall(s, `${hq[0]!}-1`, "new");
  s = endTurn(s);
  // How the Runner got the credits and clicks is not under test.
  s.runner.credits = 40;
  s.runner.clicks = 10;
  for (const id of cards) s = runnerInstall(s, `${id}-1`);
  return s;
}

describe("a card removed from the game as it is accessed was not trashed (Watch the World Burn)", () => {
  /** PAD Campaign, alone in a remote, is removed by Watch the World Burn's run. */
  function burn(...installed: string[]) {
    const s = runnerWith(["pad-campaign", "hedge-fund"], installed, {
      grip: ["watch-the-world-burn"],
      remote: true,
    });
    const server = serverOf(s, "pad-campaign-1");
    const before = s.runner.credits;
    const end = toRunEnd(
      act(s, {
        type: "play_event",
        cardId: "watch-the-world-burn-1",
        serverId: server,
      }),
      never,
    );
    expect(end.s.cards["pad-campaign-1"]!.zone).toBe("removed-from-game");
    return { ...end, before };
  }

  it("MaW: the Corp trashes a card from HQ", () => {
    const hq = burn("maw").s.corp;
    expect(hq.discardPile).toHaveLength(1);
  });

  it("control: without MaW, HQ loses nothing", () => {
    expect(burn("aumakua").s.corp.discardPile).toHaveLength(0);
  });

  it("Aeneas Informant: the Runner may gain 1 credit", () => {
    const { s, asked, before } = burn("aeneas-informant");
    expect(asked).toContain("aeneas-informant-1");
    // 3 to play the event, 1 gained.
    expect(s.runner.credits).toBe(before - 3 + 1);
  });

  it("Aumakua: the breach stole and trashed nothing, so it gets 1 virus counter (CR 7.5.7)", () => {
    expect(burn("aumakua").s.cards["aumakua-1"]!.virusCounters).toBe(1);
  });
});

describe("a card the Runner hosts as they access it was not trashed (Cupellation)", () => {
  const hosts = (a: Action) => /host/.test(a.type);

  it("MaW and Aeneas Informant meet their conditions together, and the Runner orders them (CR 9.2.8d)", () => {
    const s = runnerWith(
      ["pad-campaign"],
      ["cupellation", "maw", "aeneas-informant"],
    );
    let t = act(s, { type: "basic_run", serverId: "hq" });
    let seen: string[] | null = null;
    for (let i = 0; i < 40 && !seen; i++) {
      if (t.pendingChoice) {
        seen = labels(t);
        break;
      }
      const legal = legalActions(t);
      const next =
        legal.find(hosts) ??
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window")!;
      t = act(t, next);
    }
    expect(seen).toEqual(expect.arrayContaining(["Maw", "Aeneas Informant"]));
    expect(t.cards["pad-campaign-1"]!.hostId).toBe("cupellation-1");
  });

  it("accessed in Archives and hosted, it sets off neither", () => {
    let s = runnerWith(
      ["pad-campaign", "hedge-fund"],
      ["cupellation", "maw", "aeneas-informant"],
      { remote: true },
    );
    const server = serverOf(s, "pad-campaign-1");
    // Trashed first by paying its trash cost, so it is in Archives.
    s = toRunEnd(
      act(s, { type: "basic_run", serverId: server }),
      (a) => a.type === "trash_accessed",
    ).s;
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    const hq = s.corp.hand.length;
    const end = toRunEnd(
      act(s, { type: "basic_run", serverId: "archives" }),
      hosts,
    );
    expect(end.s.cards["pad-campaign-1"]!.hostId).toBe("cupellation-1");
    expect(end.asked).toEqual([]);
    expect(end.s.corp.hand).toHaveLength(hq);
  });
});

describe("a card in Archives that leaves it as it is accessed sets off neither", () => {
  it("Watch the World Burn removes another copy from the game: no card from HQ, no credit", () => {
    let s = runnerWith(
      ["pad-campaign", "hedge-fund"],
      ["maw", "aeneas-informant"],
      { remote: true, grip: ["watch-the-world-burn"] },
    );
    // Archives holds the second copy; how it got there is not under test.
    const copy = putCard(s, "pad-campaign", "corp:archives").id;
    s = toRunEnd(
      act(s, {
        type: "play_event",
        cardId: "watch-the-world-burn-1",
        serverId: serverOf(s, "pad-campaign-1"),
      }),
      never,
    ).s;
    expect(s.cards["pad-campaign-1"]!.zone).toBe("removed-from-game");
    const later = toRunnerAction(endTurn(toCorpAction(s)));
    const hq = later.corp.hand.length;
    const end = toRunEnd(
      act(later, { type: "basic_run", serverId: "archives" }),
      never,
    );
    expect(end.s.cards[copy]!.zone).toBe("removed-from-game");
    expect(end.asked).toEqual([]);
    expect(end.s.corp.hand).toHaveLength(hq);
  });

  it("Film Critic hosts an agenda: no card from HQ, no credit", () => {
    const s = runnerWith(
      ["hedge-fund", "ice-wall"],
      ["film-critic", "maw", "aeneas-informant"],
    );
    const agenda = putCard(s, "hostile-takeover", "corp:archives").id;
    const hq = s.corp.hand.length;
    const end = toRunEnd(
      act(s, { type: "basic_run", serverId: "archives" }),
      (a) => /host/.test(a.type),
    );
    expect(end.s.cards[agenda]!.hostId).toBe("film-critic-1");
    expect(end.asked).toEqual([]);
    expect(end.s.corp.hand).toHaveLength(hq);
  });
});

describe("a card added to the Runner's score area as it is accessed was not stolen (News Team)", () => {
  it("MaW: the Corp trashes a card from HQ", () => {
    let s = newGame({
      hq: ["hedge-fund"],
      rd: ["ice-wall", "news-team"],
      grip: ["maw"],
    });
    s = endTurn(s);
    s.runner.credits = 40;
    s = runnerInstall(s, "maw-1");
    const end = toRunEnd(
      act(s, { type: "basic_run", serverId: "rd" }),
      never,
      /score area/i,
    ).s;
    expect(end.runner.scoreArea).toEqual(["news-team-1"]);
    expect(end.corp.discardPile).toHaveLength(1);
  });

  it("MaW: News Team accessed in Archives does not make the Corp trash a card from HQ", () => {
    let s = newGame({ hq: ["hedge-fund"], rd: ["ice-wall"], grip: ["maw"] });
    putCard(s, "news-team", "corp:archives", { id: "news-team-1" });
    s = endTurn(s);
    s.runner.credits = 40;
    s = runnerInstall(s, "maw-1");
    const inHq = s.corp.hand.length;
    const end = toRunEnd(
      act(s, { type: "basic_run", serverId: "archives" }),
      never,
      /score area/i,
    ).s;
    expect(end.runner.scoreArea).toEqual(["news-team-1"]);
    expect(end.corp.discardPile).toEqual([]);
    expect(end.corp.hand).toHaveLength(inHq);
  });
});

describe("a card the Runner trashes as it is accessed was trashed, though it is added to their score area (Director Haas)", () => {
  function trashDirectorHaas(card: "maw" | "aeneas-informant") {
    let s = newGame({
      hq: ["hedge-fund"],
      rd: ["ice-wall", "director-haas"],
      grip: [card],
    });
    s = endTurn(s);
    s.runner.credits = 40;
    s = runnerInstall(s, `${card}-1`);
    const run = toRunEnd(
      act(s, { type: "basic_run", serverId: "rd" }),
      (a) => a.type === "trash_accessed",
    );
    expect(run.s.runner.scoreArea).toEqual(["director-haas-1"]);
    return run;
  }

  it("MaW: the Corp trashes no card from HQ", () => {
    expect(trashDirectorHaas("maw").s.corp.discardPile).toEqual([]);
  });

  it("Aeneas Informant: nothing is offered", () => {
    expect(trashDirectorHaas("aeneas-informant").asked).not.toContain(
      "aeneas-informant-1",
    );
  });
});

describe("a card the Corp trashes as it is accessed was not trashed by the Runner (Ganked!)", () => {
  /** The Runner accesses Ganked! in a remote; the Corp trashes it to have a rezzed Tour Guide encountered. */
  function ganked(...installed: string[]) {
    let s = newGame({
      hq: ["ganked", "tour-guide", "hedge-fund", "hedge-fund"],
      grip: installed,
    });
    s = corpInstall(s, "ganked-1", "new");
    const server = serverOf(s, "ganked-1");
    s = corpInstall(s, "tour-guide-1", { ice: server });
    s = endTurn(s);
    s.runner.credits = 40;
    for (const id of installed) s = runnerInstall(s, `${id}-1`);
    s.cards["tour-guide-1"]!.rezzed = true;
    // With no rezzed asset, Tour Guide has no subroutine to end the run.
    const before = s.runner.credits;
    const hq = s.corp.hand.length;
    const end = toRunEnd(
      act(s, { type: "basic_run", serverId: server }),
      never,
      /^accept$|tour-guide/i,
    );
    expect(end.s.cards["ganked-1"]!.zone).toBe("corp:archives");
    return { ...end, before, hq };
  }

  it("MaW: the Corp trashes a card from HQ", () => {
    const { s, hq } = ganked("maw");
    expect(s.corp.hand).toHaveLength(hq - 1);
  });

  it("control: without MaW, HQ loses nothing", () => {
    const { s, hq } = ganked();
    expect(s.corp.hand).toHaveLength(hq);
  });

  it("Aeneas Informant: the Runner may gain 1 credit", () => {
    const { s, asked, before } = ganked("aeneas-informant");
    expect(asked).toContain("aeneas-informant-1");
    expect(s.runner.credits).toBe(before + 1);
  });
});

describe("what the Runner's access of Ganked! met comes before the encounter it forces (CR 1.16.3, 7.1.7)", () => {
  /**
   * The Corp trashes Ganked! for an encounter with Ice Wall, whose subroutine
   * ends the run. `also` is a second rezzed ice, so the Corp chooses.
   */
  function gankedAt(installed: string[], also: string[] = []) {
    const ice = ["ice-wall", ...also];
    let s = newGame({
      hq: ["ganked", ...ice, "hedge-fund", "hedge-fund"],
      grip: installed,
    });
    s = corpInstall(s, "ganked-1", "new");
    const server = serverOf(s, "ganked-1");
    for (const id of ice) s = corpInstall(s, `${id}-1`, { ice: server });
    s = endTurn(s);
    s.runner.credits = 40;
    for (const id of installed) s = runnerInstall(s, `${id}-1`);
    s = act(s, { type: "basic_run", serverId: server });
    // The ice is rezzed only once the Runner is past it.
    s = walk(s, (now) => now.pendingChoice?.sourceId === "ganked-1");
    for (const id of ice) s.cards[`${id}-1`]!.rezzed = true;
    return act(s, { type: "choose_option", optionId: "trash-encounter" });
  }

  /** The ice the Runner encounters next. */
  const encountered = (s: GameState) =>
    walk(s, (now) => !now.run || Boolean(now.run.encounter)).run?.encounter
      ?.iceId;

  it("MaW: HQ has lost a card as the Runner encounters Ice Wall, which ends the run", () => {
    const control = gankedAt([]);
    const s = gankedAt(["maw"]);
    expect(encountered(s)).toBe("ice-wall-1");
    expect(s.corp.hand).toHaveLength(control.corp.hand.length - 1);
    const over = walk(s, (now) => !now.run);
    expect(over.corp.hand).toHaveLength(control.corp.hand.length - 1);
  });

  it("Aeneas Informant is asked first, and then Ice Wall is encountered", () => {
    let s = gankedAt(["aeneas-informant"]);
    expect(s.pendingChoice?.sourceId).toBe("aeneas-informant-1");
    expect(s.run?.encounter ?? null).toBeNull();
    const before = s.runner.credits;
    s = takeOffer(s);
    expect(s.runner.credits).toBe(before + 1);
    expect(encountered(s)).toBe("ice-wall-1");
    expect(walk(s, (now) => !now.run).runner.credits).toBe(before + 1);
  });

  it("with two pieces of rezzed ice, the Corp chooses one after Aeneas Informant", () => {
    let s = gankedAt(["aeneas-informant"], ["enigma"]);
    expect(s.pendingChoice?.sourceId).toBe("aeneas-informant-1");
    s = takeOffer(s);
    expect(s.pendingChoice?.sourceId).toBe("ganked-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = act(s, {
      type: "choose_option",
      optionId: "ganked-encounter:enigma-1",
    });
    expect(encountered(s)).toBe("enigma-1");
  });
});

describe("a blanked Aeneas Informant", () => {
  it("is not asked about (CR 9.1.8)", () => {
    const s = runnerWith(["pad-campaign"], ["aeneas-informant"]);
    suppressAbilities(s, "aeneas-informant-1");
    const end = toRunEnd(act(s, { type: "basic_run", serverId: "hq" }), never);
    expect(end.asked).toEqual([]);
  });
});

describe("a card that leaves the server as it is accessed was not stolen or trashed (CR 7.1.7)", () => {
  /** Toshiyuki Sakai, accessed in his remote, is swapped with PAD Campaign from HQ. */
  function swapped(...installed: string[]): {
    s: GameState;
    asked: string[];
    before: number;
  } {
    const s = runnerWith(["toshiyuki-sakai", "pad-campaign"], installed, {
      remote: true,
    });
    const run = act(s, {
      type: "basic_run",
      serverId: serverOf(s, "toshiyuki-sakai-1"),
    });
    const end = toRunEnd(run, never, /swap.*pad-campaign|^accept$|:no/);
    expect(end.s.cards["toshiyuki-sakai-1"]!.zone).toBe("corp:hq");
    return { ...end, before: s.runner.credits };
  }

  it("Aeneas Informant: the Runner may gain 1 credit for Toshiyuki Sakai", () => {
    const { s, asked, before } = swapped("aeneas-informant");
    expect(asked.filter((id) => id === "aeneas-informant-1")).toHaveLength(1);
    expect(s.runner.credits).toBe(before + 1);
  });
});

describe("a card the Corp draws while it is accessed (Snare! with NBN: Reality Plus, CR 7.1.7)", () => {
  /** Snare!, on top of R&D, is accessed; its tag has the Corp draw 2 cards, Snare! first. */
  function drawnAway(...installed: string[]) {
    let s = newGame({
      hq: ["hedge-fund", "ice-wall"],
      grip: [...installed, "sure-gamble", "sure-gamble", "sure-gamble"],
      corpIdentity: "nbn-reality-plus",
    });
    s = endTurn(s);
    s.runner.credits = 40;
    s.corp.credits = 20;
    for (const id of installed) s = runnerInstall(s, `${id}-1`);
    putCard(s, "snare", "corp:rd", { index: 0 });
    const hq = s.corp.hand.length;
    const end = toRunEnd(
      act(s, { type: "basic_run", serverId: "rd" }),
      never,
      /accept|pay|Draw 2/i,
    ).s;
    return { s: end, hq };
  }

  it("MaW: the Corp trashes a card from HQ", () => {
    const { s, hq } = drawnAway("maw");
    expect(s.runner.tags).toBe(1);
    expect(s.corp.hand).toHaveLength(hq + 2 - 1);
    expect(s.corp.discardPile).toHaveLength(1);
  });

  it("control: without MaW, HQ keeps both cards drawn, Snare! among them", () => {
    const { s, hq } = drawnAway();
    expect(s.runner.tags).toBe(1);
    expect(s.corp.hand).toHaveLength(hq + 2);
    expect(s.corp.hand).toContain("snare-1");
  });
});

describe("accesses that do not meet the condition (CR 9.6.5)", () => {
  it("MaW: a card accessed in Archives and left there costs HQ nothing", () => {
    const s = runnerWith(["hedge-fund", "ice-wall"], ["maw"]);
    putCard(s, "pad-campaign", "corp:archives");
    const hq = s.corp.hand.length;
    const end = toRunEnd(
      act(s, { type: "basic_run", serverId: "archives" }),
      never,
    ).s;
    expect(end.corp.hand).toHaveLength(hq);
    expect(end.corp.discardPile).toEqual(["pad-campaign-1"]);
  });

  it("MaW: only the first access of the turn costs HQ a card (CR 9.3.2b)", () => {
    let s = runnerWith(["hedge-fund", "ice-wall", "hedge-fund"], ["maw"]);
    const hq = s.corp.hand.length;
    for (let run = 0; run < 2; run++) {
      s = toRunnerAction(s);
      s = toRunEnd(act(s, { type: "basic_run", serverId: "hq" }), never).s;
      expect(s.corp.hand).toHaveLength(hq - 1);
    }
  });

  it("MaW: a stolen agenda is not left, though Freedom Through Equality joins it in the score area", () => {
    let s = runnerWith(["hostile-takeover", "hedge-fund"], ["maw"], {
      grip: ["freedom-through-equality"],
      remote: true,
    });
    s = act(s, { type: "play_event", cardId: "freedom-through-equality-1" });
    s = toRunnerAction(s);
    const hq = s.corp.hand.length;
    const end = toRunEnd(
      act(s, {
        type: "basic_run",
        serverId: serverOf(s, "hostile-takeover-1"),
      }),
      (a) => /steal/.test(a.type),
    ).s;
    expect(end.runner.scoreArea).toEqual([
      "hostile-takeover-1",
      "freedom-through-equality-1",
    ]);
    expect(end.corp.hand).toHaveLength(hq);
  });
});
