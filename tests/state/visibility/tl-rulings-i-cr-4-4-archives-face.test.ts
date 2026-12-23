/**
 * TL-rulings batch i: the discard piles (CR 4.4), from the gap-finder report
 * cr-4.4.md, situations 1 to 7. Situation 8 is in
 * tests/legality/tl-rulings-i-cr-4-4-heap-inactive.test.ts.
 *
 * CR 4.4.3: "The number of cards in a discard pile is open information. Any
 * player may count the number of cards in a discard pile at any time."
 * CR 4.4.6b: "If a Corp card is visible to the Runner when it is trashed or
 * discarded, it is put in Archives faceup." CR 4.4.6c: "The faceup cards in
 * Archives are open information … The facedown cards in Archives are visible
 * only to the Corp." CR 1.21.6: a revealed card "remains visible to the
 * relevant player(s) until the entire ability is finished resolving or the
 * card moves to a different location." CR 7.3.2: "When the Runner breaches
 * Archives, all the facedown cards in the Corp's discard pile are turned
 * faceup before the Runner accesses any cards."
 *
 * Every game is set up with `newGame` and played forward with actions
 * `legalActions` lists.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import type { Viewer } from "../../../src/state/types/publicView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok)
    throw new Error(`${action.type} refused at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function find(
  legal: Action[],
  match: Record<string, unknown>,
): Action | undefined {
  return legal.find((a) =>
    Object.entries(match).every(
      ([k, v]) => (a as unknown as Record<string, unknown>)[k] === v,
    ),
  );
}

/** The option of the open choice whose id passes `test`, as an action. */
function option(
  s: GameState,
  test: (id: string) => boolean,
): Action | undefined {
  const o = s.pendingChoice?.options.find((x) => test(x.id));
  return o ? { type: "choose_option", optionId: o.id } : undefined;
}

type Pick = (s: GameState, legal: Action[]) => Action | undefined;

/**
 * Play on: at each step take what `pick` returns; otherwise take the
 * "breach" option, continue the run, or pass. Stops when `done` holds.
 */
function playOn(
  s: GameState,
  pick: Pick,
  done: (s: GameState) => boolean,
): GameState {
  for (let i = 0; i < 200; i++) {
    if (done(s)) return s;
    const legal = legalActions(s);
    const next =
      pick(s, legal) ??
      option(s, (id) => id === "breach") ??
      // Simultaneous triggers of one player: the order is not under test.
      option(s, (id) => id.startsWith("trigger:")) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `playOn: stuck at ${s.timingKey}: ${s.pendingChoice?.options.map((o) => o.id).join(", ") ?? ""} / ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    s = step(s, next);
  }
  throw new Error("playOn: did not finish");
}

const runOver = (s: GameState) => !s.run && !s.pendingChoice;

/** Whether anything in `viewer`'s view carries the engine id `id`. */
function names(s: GameState, viewer: Viewer, id: string): boolean {
  return JSON.stringify(engineIdView(s, viewer)).includes(`"${id}"`);
}

/** The faceup Archives cards in `viewer`'s view (the Corp's own pile for the Corp). */
function archivesInView(s: GameState, viewer: Viewer): string[] {
  const v = engineIdView(s, viewer);
  return viewer === "runner"
    ? v.opponent.discardPileFaceup
    : v.self.discardPile;
}

describe("Every seat may count the cards in Archives, facedown ones included (CR 4.4.3, 4.4.6b, 4.4.6c) [4.4 situation 1]", () => {
  function archivesWithOneFaceupTwoFacedown(): GameState {
    let s = newGame({
      hq: [
        "hedge-fund",
        "enigma",
        "beanstalk-royalties",
        "pad-campaign",
        "ice-wall",
        "archer",
        "vanilla",
      ],
    });
    s = play(s, "hedge-fund-1");
    // The Corp ends the turn over its hand size and discards 2 facedown (CR 5.5.2).
    s = endTurn(s);
    expect(s.corp.discardPile.length).toBe(3);
    expect(s.corp.discardPile.filter((id) => s.cards[id]!.faceup)).toEqual([
      "hedge-fund-1",
    ]);
    return s;
  }

  it("the Runner's and the spectator's views name only Hedge Fund, and the Corp's names all 3", () => {
    const s = archivesWithOneFaceupTwoFacedown();
    const facedown = s.corp.discardPile.filter((id) => !s.cards[id]!.faceup);
    expect(archivesInView(s, "runner")).toEqual(["hedge-fund-1"]);
    expect(archivesInView(s, "spectator")).toEqual(["hedge-fund-1"]);
    expect([...archivesInView(s, "corp")].sort()).toEqual(
      [...s.corp.discardPile].sort(),
    );
    for (const id of facedown) {
      expect(names(s, "runner", id), id).toBe(false);
      expect(names(s, "spectator", id), id).toBe(false);
    }
  });

  // TL-rulings finding: no seat's view gives the number of cards in Archives; the Runner's and the spectator's views list the faceup cards only, so they cannot count the 2 facedown cards; area 1 is done (filed, cut C), CR 4.4.3
  it.skip("the Runner's and the spectator's views give 3 as the number of cards in Archives (filed, cut C)", () => {
    const s = archivesWithOneFaceupTwoFacedown();
    for (const viewer of ["runner", "spectator"] as const) {
      const v = engineIdView(s, viewer);
      const corpSide = viewer === "runner" ? v.opponent : v.self;
      // Any count of the Corp's discard pile the view carries.
      const counts = Object.entries(corpSide)
        .filter(([k, n]) => /discard|archive/i.test(k) && typeof n === "number")
        .map(([, n]) => n);
      expect(counts, `${viewer}'s count of Archives`).toContain(3);
    }
  });
});

describe("Embezzle's revealed card that it trashes goes to Archives faceup (CR 1.21.6, 4.4.6b) [4.4 situation 2]", () => {
  it("with PAD Campaign and Hedge Fund in HQ, naming asset trashes PAD Campaign faceup, Hedge Fund returns to hiding, and the Runner gains 4", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      rd: ["hedge-fund"],
      grip: ["embezzle"],
    });
    // The Corp installs everything else it holds, so HQ is exactly PAD
    // Campaign and Hedge Fund (no ice protects HQ).
    for (const id of [...s.corp.hand]) {
      if (id !== "pad-campaign-1" && id !== "hedge-fund-1")
        s = corpInstall(s, id, "new");
    }
    s = toRunnerAction(endTurn(s));
    expect([...s.corp.hand].sort()).toEqual(["hedge-fund-1", "pad-campaign-1"]);
    const playIt = legalActions(s).find(
      (a) => a.type === "play_event" && a.cardId === "embezzle-1",
    );
    expect(playIt, "Embezzle is playable").toBeDefined();
    s = step(s, playIt!);
    s = playOn(
      s,
      () => undefined,
      (st) => !!option(st, (id) => /asset/i.test(id)),
    );
    const credits = s.runner.credits;
    s = step(
      s,
      option(s, (id) => /asset/i.test(id))!,
    );
    s = playOn(
      s,
      () => undefined,
      (st) => runOver(st) && st.timingKey === "runner.takeAction",
    );
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    expect(s.cards["pad-campaign-1"]!.faceup).toBe(true);
    expect(archivesInView(s, "runner")).toContain("pad-campaign-1");
    expect(s.cards["hedge-fund-1"]!.zone).toBe("corp:hq");
    expect(names(s, "runner", "hedge-fund-1")).toBe(false);
    expect(s.runner.credits).toBe(credits + 4);
  });
});

describe("Drive By's exposed card that it trashes goes to Archives faceup (CR 1.21.4, 1.21.6, 4.4.6b) [4.4 situation 3]", () => {
  it("PAD Campaign unrezzed in a remote is exposed and trashed, faceup, and the Runner and a spectator see it", () => {
    let s = newGame({ hq: ["pad-campaign"], grip: ["drive-by"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = toRunnerAction(endTurn(s));
    const playIt = legalActions(s).find(
      (a) => a.type === "play_event" && a.cardId === "drive-by-1",
    );
    expect(playIt, "Drive By is playable").toBeDefined();
    s = step(s, playIt!);
    s = playOn(
      s,
      (st, legal) =>
        option(st, (id) => id.includes("pad-campaign-1")) ??
        option(st, (id) => /decline|no|pass/i.test(id)) ??
        find(legal, { type: "choose_card", cardId: "pad-campaign-1" }),
      (st) => !st.pendingChoice && st.timingKey === "runner.takeAction",
    );
    expect(remote).toBeTruthy();
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    expect(s.cards["pad-campaign-1"]!.faceup).toBe(true);
    expect(archivesInView(s, "runner")).toContain("pad-campaign-1");
    expect(archivesInView(s, "spectator")).toContain("pad-campaign-1");
  });
});

describe("A revealed R&D or HQ card that is trashed goes to Archives faceup (CR 1.21.6, 4.4.6b, 1.21.3a) [4.4 situation 4]", () => {
  // TL-rulings finding: Stargate's reveal holds R&D's top cards out of the deck list, so the game fails its zone check (NO_ZONE, ice-wall-1 in corp:rd) before the trashed card's face can be checked; same family as the area 13 look-and-arrange rows (filed, area 13), CR 4.1.2b, 4.4.6b
  it.skip("Stargate: the revealed card the Runner trashes is faceup in Archives, and the other 2 stay in R&D, not faceup (filed, area 13)", () => {
    let s = newGame({
      rd: ["hedge-fund", "ice-wall", "pad-campaign", "enigma", "archer"],
      grip: ["stargate"],
    });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "stargate-1");
    s = toRunnerAction(s);
    const top3 = s.corp.deck.slice(0, 3);
    const target = top3[1]!;
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "stargate-1",
    );
    expect(use, "Stargate's ability is offered").toBeDefined();
    s = step(s, use!);
    s = playOn(
      s,
      (st, legal) =>
        option(st, (id) => id.includes(target)) ??
        find(legal, { type: "choose_card", cardId: target }),
      (st) => runOver(st) && st.timingKey === "runner.takeAction",
    );
    expect(s.cards[target]!.zone).toBe("corp:archives");
    expect(s.cards[target]!.faceup).toBe(true);
    expect(archivesInView(s, "runner")).toContain(target);
    for (const id of top3.filter((x) => x !== target)) {
      expect(s.cards[id]!.zone, id).toBe("corp:rd");
      expect(s.cards[id]!.faceup, id).toBe(false);
    }
  });

  it("The Twins: the Ice Wall trashed from HQ is faceup in Archives, and the Runner encounters the installed Ice Wall again", () => {
    let s = newGame({
      hq: ["the-twins", "ice-wall", "ice-wall"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "the-twins-1", { root: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = rez(s, "the-twins-1");
    s = toRunnerAction(endTurn(s));
    expect(s.corp.hand).toContain("ice-wall-2");
    s = runnerInstall(s, "corroder-1");
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: "hq" });
    // Corroder breaks Ice Wall's one subroutine at each encounter, so the
    // breaks taken count the Runner's encounters with Ice Wall.
    let breaks = 0;
    let twinsUsed = false;
    s = playOn(
      s,
      (st, legal) => {
        // The Corp uses The Twins once ("you may"), on the copy in HQ.
        const twins = twinsUsed
          ? option(st, (id) => id === "twins:ice-wall-2")
          : (option(st, (id) => id === "accept") ??
            option(st, (id) => id === "twins:ice-wall-2"));
        if (twins) {
          twinsUsed = true;
          return twins;
        }
        const brk = find(legal, {
          type: "break_subroutine",
          breakerId: "corroder-1",
        });
        if (brk) {
          breaks += 1;
          return brk;
        }
        return (
          find(legal, { type: "rez_ice", cardId: "ice-wall-1" }) ??
          option(st, (id) => /decline|pass|no/i.test(id)) ??
          legal.find((a) => a.type === "access_card") ??
          legal.find((a) => a.type === "finish_access")
        );
      },
      (st) => runOver(st) && st.timingKey === "runner.takeAction",
    );
    expect(twinsUsed, "the Corp was offered The Twins").toBe(true);
    expect(s.cards["ice-wall-2"]!.zone).toBe("corp:archives");
    expect(s.cards["ice-wall-2"]!.faceup).toBe(true);
    expect(archivesInView(s, "runner")).toContain("ice-wall-2");
    expect(breaks).toBe(2);
  });
});

describe("A Corp card hosted on a Runner card goes to Archives faceup when its host leaves play (CR 1.13.13, 1.13.7b, 4.4.6b, 1.19.1) [4.4 situation 5]", () => {
  it("Film Critic hosting Hostile Takeover is trashed by the Corp: Film Critic is in the heap, Hostile Takeover faceup in Archives, and no score area changes", () => {
    let s = newGame({ hq: ["hostile-takeover"], grip: ["film-critic"] });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "film-critic-1");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = toRunnerAction(endTurn(s));
    s = step(s, { type: "basic_run", serverId: remote });
    s = playOn(
      s,
      (st, legal) =>
        find(legal, { type: "access_card", cardId: "hostile-takeover-1" }) ??
        legal.find((a) => a.type === "access_host_agenda_on_film_critic") ??
        option(st, (id) => /host|film/i.test(id)),
      (st) => st.cards["hostile-takeover-1"]!.zone === "hosted:film-critic-1",
    );
    s = toCorpAction(endTurn(s));
    const runnerScore = [...s.runner.scoreArea];
    const corpScore = [...s.corp.scoreArea];
    // Set directly: the Runner is tagged, so the Corp may trash a resource
    // (CR 5.2.6g); how the tag came is not what this tests.
    s.runner.tags = 1;
    s = act(s, { type: "basic_trash_resource", cardId: "film-critic-1" });
    s = playOn(
      s,
      () => undefined,
      (st) => !st.pendingChoice && st.timingKey === "corp.takeAction",
    );
    expect(s.cards["film-critic-1"]!.zone).toBe("runner:heap");
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("corp:archives");
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(true);
    expect(archivesInView(s, "runner")).toContain("hostile-takeover-1");
    expect(s.runner.scoreArea).toEqual(runnerScore);
    expect(s.corp.scoreArea).toEqual(corpScore);
  });
});

describe("A Corp card hosted on Detente goes to Archives faceup when Rejig returns Detente to the grip (CR 1.13.13, 1.13.7b, 4.4.6b) [4.4 situation 5, Detente variant]", () => {
  it("Detente hosts a random HQ card faceup; Rejig adds Detente to the grip, and the hosted card is faceup in Archives", () => {
    let s = newGame({
      hq: ["hedge-fund", "pad-campaign", "ice-wall"],
      grip: ["detente", "rejig"],
    });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "detente-1");
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: "hq" });
    s = playOn(
      s,
      (st, legal) =>
        option(st, (id) => /accept|host|yes/i.test(id)) ??
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access"),
      (st) => runOver(st) && st.timingKey === "runner.takeAction",
    );
    const hosted = Object.values(s.cards)
      .filter((c) => c.zone === "hosted:detente-1")
      .map((c) => c.id);
    expect(hosted.length, "Detente hosts 1 card").toBe(1);
    const card = hosted[0]!;
    const playIt = legalActions(s).find(
      (a) => a.type === "play_event" && a.cardId === "rejig-1",
    );
    expect(playIt, "Rejig is playable").toBeDefined();
    s = step(s, playIt!);
    s = playOn(
      s,
      (st, legal) =>
        option(st, (id) => id.includes("detente-1")) ??
        find(legal, { type: "choose_card", cardId: "detente-1" }) ??
        option(st, (id) => /decline|skip|none|no/i.test(id)),
      (st) => !st.pendingChoice && st.timingKey === "runner.takeAction",
    );
    expect(
      s.cards["detente-1"]!.zone === "runner:grip" ||
        s.cards["detente-1"]!.zone === "runner:installed",
    ).toBe(true);
    expect(s.cards[card]!.zone).toBe("corp:archives");
    expect(s.cards[card]!.faceup).toBe(true);
    expect(archivesInView(s, "runner")).toContain(card);
  });
});

describe("Industrial Genomics' trash cost follows the facedown count in Archives (CR 4.4.6b, 7.3.2) [4.4 situation 6]", () => {
  function pad2Facedown(): { s: GameState; remote: ServerId } {
    let s = newGame({
      corpIdentity: "industrial-genomics-growing-solutions",
      hq: [
        "pad-campaign",
        "enigma",
        "beanstalk-royalties",
        "hedge-fund",
        "ice-wall",
        "archer",
        "vanilla",
      ],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    // The Corp ends the turn over its hand size and discards 2 facedown (CR 5.5.2).
    s = endTurn(s);
    expect(s.corp.discardPile.filter((id) => !s.cards[id]!.faceup).length).toBe(
      2,
    );
    return { s: toRunnerAction(s), remote };
  }

  function trashOfferedAtAccess(
    s: GameState,
    remote: ServerId,
    credits: number,
  ): boolean {
    // Set directly: the Runner's credits are the point of the test; how they
    // came is not.
    s.runner.credits = credits;
    s = step(s, { type: "basic_run", serverId: remote });
    s = playOn(
      s,
      (_st, legal) =>
        find(legal, { type: "access_card", cardId: "pad-campaign-1" }),
      (st) =>
        st.run?.accessingCardId === "pad-campaign-1" ||
        legalActions(st).some((a) => a.type === "trash_accessed"),
    );
    return legalActions(s).some(
      (a) => a.type === "trash_accessed" && a.cardId === "pad-campaign-1",
    );
  }

  it("with 2 facedown cards in Archives, PAD Campaign costs 6 to trash: 5 credits cannot pay it", () => {
    const { s, remote } = pad2Facedown();
    expect(trashOfferedAtAccess(s, remote, 5)).toBe(false);
  });

  it("with 2 facedown cards in Archives, 6 credits pay PAD Campaign's trash cost", () => {
    const { s, remote } = pad2Facedown();
    expect(trashOfferedAtAccess(s, remote, 6)).toBe(true);
  });

  it("after the Runner breaches Archives, both cards are faceup and PAD Campaign costs 4: 4 credits pay it", () => {
    const start = pad2Facedown();
    const remote = start.remote;
    let s = step(start.s, { type: "basic_run", serverId: "archives" });
    s = playOn(
      s,
      (_st, legal) =>
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access"),
      (st) => runOver(st) && st.timingKey === "runner.takeAction",
    );
    expect(s.corp.discardPile.every((id) => s.cards[id]!.faceup)).toBe(true);
    expect(trashOfferedAtAccess(s, remote, 4)).toBe(true);
  });
});

describe("Armed Asset Protection counts only the faceup cards in Archives (CR 4.4.6b, 4.4.6c) [4.4 situation 7]", () => {
  it("with Hedge Fund faceup and Hostile Takeover and Ice Wall facedown, the Corp gains 3 + 1, a net 2 after the cost", () => {
    let s = newGame({
      hq: [
        "hedge-fund",
        "armed-asset-protection",
        "pad-campaign",
        "enigma",
        "beanstalk-royalties",
        "archer",
        "ice-wall",
      ],
      rd: ["hostile-takeover", "archer", "vanilla", "quandary"],
    });
    s = play(s, "hedge-fund-1");
    // The Corp ends the turn over its hand size and discards 2 facedown (CR 5.5.2).
    s = endTurn(s);
    const facedown = s.corp.discardPile
      .filter((id) => !s.cards[id]!.faceup)
      .sort();
    expect(facedown).toEqual(["hostile-takeover-1", "ice-wall-1"]);
    // The Runner's turn passes with credits taken; the Corp's turn-begin
    // choice is answered without acting.
    s = playOn(
      s,
      (st, legal) =>
        option(st, (id) => id === "continue") ??
        legal.find((a) => a.type === "basic_gain_credit") ??
        legal.find((a) => a.type === "discard_to_hand_size"),
      (st) => st.timingKey === "corp.takeAction" && !st.pendingChoice,
    );
    const credits = s.corp.credits;
    s = play(s, "armed-asset-protection-1");
    expect(s.corp.credits).toBe(credits + 2);
  });
});
