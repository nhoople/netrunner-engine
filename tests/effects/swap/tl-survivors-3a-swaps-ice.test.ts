/**
 * Swapping ice (CR 8.8) with Midori, Mitra Aman, Cordyceps, Reshape,
 * Metamorph, Tenma Line, ezaM and Thimblerig: which ice may be picked, who
 * picks, where each piece ends up, and where a run goes on (CR 6.2.7).
 *
 * Written from the rules and the printed text only. Every game is set up by
 * legal actions (tests/helpers/game.ts). A board built in one turn sets the
 * clicks and credits it needs: how they got there is not what is tested.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * A new game whose HQ holds exactly `cards.hq` at the Corp's first action,
 * over an R&D of Hedge Funds, with clicks and credits to build the board.
 */
function start(cards: Deal & { hq: readonly string[] }): GameState {
  const s = newGame({ rd: Array<string>(8).fill("hedge-fund"), ...cards });
  setZone(s, "corp:hq", s.corp.hand.slice(0, cards.hq.length));
  s.corp.clicks = 12;
  s.corp.credits = 40;
  return s;
}

/** To the Runner's first action, then the credits the test starts from. */
function runnersTurn(s: GameState, corpCredits = 10): GameState {
  s = endTurn(s);
  s.corp.credits = corpCredits;
  s.runner.credits = 5;
  return s;
}

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** The cards the open choice's options name, whoever is choosing. */
function named(s: GameState): string[] {
  const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
  return anyOrder(
    Object.keys(s.cards).filter((c) => ids.some((id) => id.includes(c))),
  );
}

/** Choose the option that names `cardId`. */
function pickCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) throw new Error(`no option names ${cardId}: ${named(s)}`);
  return choose(s, option.id);
}

/** The ice and root of every server that holds a card, and what is hosted there. */
function layout(s: GameState): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const server of Object.values(s.servers)) {
    if (server.ice.length) out[`${server.id} ice`] = [...server.ice];
    if (server.root.length) out[`${server.id} root`] = anyOrder(server.root);
    for (const id of server.root) {
      const hosted = s.cards[id]?.hostedCardIds ?? [];
      if (hosted.length) out[`on ${id}`] = anyOrder(hosted);
    }
  }
  return out;
}

/** Every state `sourceId`'s open choices can lead to, one per way to answer them. */
function endings(s: GameState, sourceId: string): GameState[] {
  if (s.pendingChoice?.sourceId !== sourceId) return [s];
  return s.pendingChoice.options.flatMap((o) =>
    endings(choose(s, o.id), sourceId),
  );
}

/** The different layouts in `states`, as sorted text, for comparing sets. */
const layouts = (states: readonly GameState[]) => [
  ...new Set(states.map((x) => JSON.stringify(layout(x)))),
];
const sameLayouts = (
  states: readonly GameState[],
  expected: readonly Record<string, string[]>[],
) =>
  expect([...layouts(states)].sort()).toEqual(
    expected.map((x) => JSON.stringify(x)).sort(),
  );

/** The ice in the Runner's position. */
const iceHere = (s: GameState) =>
  s.run && s.run.position !== null
    ? s.servers[s.run.attackedServerId]?.ice[s.run.position]
    : undefined;

/** Play the run on until the Runner approaches `iceId`, or a choice opens. */
const toApproach = (s: GameState, iceId: string) =>
  drive(
    s,
    (x) => !x.run || (x.run.phase === "approach_ice" && iceHere(x) === iceId),
  );

const canRez = (s: GameState, cardId: string) =>
  legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === cardId);

/** Play on to the Corp's chance to rez the approached `iceId` (CR 6.9.2b). */
const toRezWindow = (s: GameState, iceId: string) =>
  drive(s, (x) => !x.run || canRez(x, iceId));

const run = (s: GameState, serverId: ServerId) =>
  act(s, { type: "basic_run", serverId });

/** Play the run out; returns the ice approached and encountered on the way. */
function walk(s: GameState): { s: GameState; seen: string[] } {
  const seen: string[] = [];
  s = drive(s, (x) => {
    const ice = iceHere(x);
    const at =
      x.run?.phase === "approach_ice" || x.run?.phase === "encounter_ice"
        ? `${x.run.phase} ${ice}`
        : "";
    if (at && seen.at(-1) !== at) seen.push(at);
    return !x.run;
  });
  return { s, seen };
}

/** Each player can still take an action: the Runner now, then the Corp. */
function expectPlayGoesOn(s: GameState): void {
  s = toRunnerAction(s);
  expect(s.done).toBe(false);
  expect(legalActions(s).some((a) => a.type === "basic_run")).toBe(true);
}

describe("Midori: once per run, at any ice of the server", () => {
  /** Midori rezzed in the root of R&D, which Ice Wall and Enigma protect. */
  function board(): GameState {
    let s = start({
      hq: ["midori", "enigma", "ice-wall", "quandary", "hedge-fund"],
    });
    s = rez(corpInstall(s, "midori-1", { root: "rd" }), "midori-1");
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = runnersTurn(s);
    expect(layout(s)).toEqual({
      "rd ice": ["ice-wall-1", "enigma-1"],
      "rd root": ["midori-1"],
    });
    expect(anyOrder(s.corp.hand)).toEqual(["hedge-fund-1", "quandary-1"]);
    return s;
  }

  it("declined at the outer ice, it is offered again at the inner ice, and swaps that ice (CR 9.6.9, 9.1.6, 6.4.2)", () => {
    let s = run(board(), "rd");
    expect(s.pendingChoice?.sourceId).toBe("midori-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(iceHere(s)).toBe("ice-wall-1");
    s = choose(s, "decline");
    expect(s.servers.rd.ice).toEqual(["ice-wall-1", "enigma-1"]);

    s = toApproach(s, "enigma-1");
    expect(iceHere(s)).toBe("enigma-1");
    expect(s.pendingChoice?.sourceId).toBe("midori-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(named(s)).toEqual(["quandary-1"]);
    s = pickCard(s, "quandary-1");

    expect(layout(s)).toEqual({
      "rd ice": ["ice-wall-1", "quandary-1"],
      "rd root": ["midori-1"],
    });
    expect(anyOrder(s.corp.hand)).toEqual(["enigma-1", "hedge-fund-1"]);
    expect(s.cards["quandary-1"]?.rezzed).toBe(false);
    // No install cost is paid for the new ice (CR 8.8.4b).
    expect(s.corp.credits).toBe(10);
    // Still approaching the inner position, now Quandary (CR 6.2.7b).
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.run?.position).toBe(1);
    // The Runner may jack out, or stay.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual([
      "continue",
      "jack_out",
    ]);

    const out = choose(s, "jack_out");
    expect(out.run).toBeNull();
    expect(out.servers.rd.ice).toEqual(["ice-wall-1", "quandary-1"]);

    s = toRezWindow(choose(s, "continue"), "quandary-1");
    expect(iceHere(s)).toBe("quandary-1");
    expect(canRez(s, "quandary-1")).toBe(true);
    expect(canRez(s, "enigma-1")).toBe(false);
    expectPlayGoesOn(s);
  });

  it("used once, it is not offered again that run, for the new ice or the next; the next run offers it again (printed text, CR 1.2.1, 6.2.7b)", () => {
    let s = run(board(), "rd");
    s = choose(pickCard(s, "quandary-1"), "continue");
    expect(s.servers.rd.ice).toEqual(["quandary-1", "enigma-1"]);
    expect(anyOrder(s.corp.hand)).toEqual(["hedge-fund-1", "ice-wall-1"]);

    // Ice Wall is in HQ to swap in, but no choice opens in the whole run.
    const first = walk(s);
    expect(first.seen).toEqual([
      "approach_ice quandary-1",
      "approach_ice enigma-1",
    ]);
    expect(first.s.pendingChoice).toBeNull();
    s = first.s;
    expect(s.run).toBeNull();
    expect(s.servers.rd.ice).toEqual(["quandary-1", "enigma-1"]);

    s = run(toRunnerAction(s), "rd");
    expect(iceHere(s)).toBe("quandary-1");
    expect(s.pendingChoice?.sourceId).toBe("midori-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(named(s)).toEqual(["ice-wall-1"]);
    s = choose(pickCard(s, "ice-wall-1"), "continue");
    expect(s.servers.rd.ice).toEqual(["ice-wall-1", "enigma-1"]);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    expect(anyOrder(s.corp.hand)).toEqual(["hedge-fund-1", "quandary-1"]);
    expect(s.corp.credits).toBe(10);
    expectPlayGoesOn(s);
  });
});

describe("Mitra Aman: trash it, gain 3 credits, and swap with ice from HQ or Archives", () => {
  /**
   * Mitra Aman rezzed in the root of R&D behind Ice Wall; HQ holds `hq` and
   * Archives `archives`. Cerebral Imaging's maximum hand size is the Corp's
   * credits, so the Corp discards `archives` in its discard step, and the
   * Runner's run on Archives turns them faceup.
   */
  function board(hq: string[], archives: string[]): GameState {
    let s = start({
      corpIdentity: "cerebral-imaging-infinite-frontiers",
      hq: ["mitra-aman", "ice-wall", ...hq, ...archives],
    });
    s = rez(corpInstall(s, "mitra-aman-1", { root: "rd" }), "mitra-aman-1");
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    // One click left, spent for a credit: the maximum hand size at the end.
    s.corp.clicks = 1;
    s.corp.credits = hq.length - 1;
    s = endTurn(s);
    s = passRun(run(s, "archives"));
    s = toRunnerAction(s);
    s.corp.credits = 5;
    expect(anyOrder(s.corp.hand)).toEqual(anyOrder(hq.map((d) => `${d}-1`)));
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(archives.map((d) => `${d}-1`)),
    );
    for (const id of s.corp.discardPile) expect(s.cards[id]?.faceup).toBe(true);
    s = run(s, "rd");
    expect(iceHere(s)).toBe("ice-wall-1");
    expect(s.pendingChoice?.sourceId).toBe("mitra-aman-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    return s;
  }
  const accept = (s: GameState) => {
    const yes = s.pendingChoice!.options.filter((o) => o.id !== "decline");
    expect(yes).toHaveLength(1);
    return choose(s, yes[0]!.id);
  };

  it("offers the ice in HQ and Archives and nothing else; Ice Wall goes facedown to Archives (CR 1.14.5, 8.8.4a, 8.8.4b)", () => {
    let s = board(["enigma", "hedge-fund"], ["quandary", "pad-campaign"]);
    s = accept(s);
    expect(s.corp.credits).toBe(8);
    expect(s.cards["mitra-aman-1"]?.zone).toBe("corp:archives");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(named(s)).toEqual(["enigma-1", "quandary-1"]);

    s = pickCard(s, "quandary-1");
    expect(layout(s)).toEqual({ "rd ice": ["quandary-1"] });
    expect(s.cards["quandary-1"]?.rezzed).toBe(false);
    expect(anyOrder(s.corp.hand)).toEqual(["enigma-1", "hedge-fund-1"]);
    expect(anyOrder(s.corp.discardPile)).toEqual([
      "ice-wall-1",
      "mitra-aman-1",
      "pad-campaign-1",
    ]);
    // The Runner never saw Ice Wall, so it is facedown there (CR 8.8.4a).
    expect(s.cards["ice-wall-1"]?.faceup).toBe(false);
    expect(
      anyOrder(engineIdView(s, "runner").opponent.discardPileFaceup),
    ).toEqual(["mitra-aman-1", "pad-campaign-1"]);
    expect(s.corp.credits).toBe(8);
    // The Runner approaches Quandary in the same position (CR 6.2.7b).
    s = toRezWindow(s, "quandary-1");
    expect(s.run?.phase).toBe("approach_ice");
    expect(iceHere(s)).toBe("quandary-1");
    expectPlayGoesOn(s);
  });

  it("the ice from HQ may be picked instead: the ice in Archives stays there (CR 8.8.1)", () => {
    let s = board(["enigma", "hedge-fund"], ["quandary", "pad-campaign"]);
    s = pickCard(accept(s), "enigma-1");
    expect(layout(s)).toEqual({ "rd ice": ["enigma-1"] });
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
    expect(anyOrder(s.corp.hand)).toEqual(["hedge-fund-1", "ice-wall-1"]);
    expect(anyOrder(s.corp.discardPile)).toEqual([
      "mitra-aman-1",
      "pad-campaign-1",
      "quandary-1",
    ]);
    expect(s.corp.credits).toBe(8);
  });

  it("the Corp may decline to trash it: no credits, no swap, and it stays (CR 9.6.9a)", () => {
    let s = board(["enigma", "hedge-fund"], ["quandary", "pad-campaign"]);
    s = choose(s, "decline");
    expect(s.pendingChoice).toBeNull();
    expect(layout(s)).toEqual({
      "rd ice": ["ice-wall-1"],
      "rd root": ["mitra-aman-1"],
    });
    expect(s.corp.credits).toBe(5);
    expect(anyOrder(s.corp.discardPile)).toEqual([
      "pad-campaign-1",
      "quandary-1",
    ]);
  });

  it("with no ice in HQ or Archives it may still be trashed for 3 credits, and nothing is swapped (CR 1.2.4)", () => {
    let s = board(["hedge-fund"], ["pad-campaign"]);
    s = accept(s);
    // A question with nothing to pick may still be asked (CR 10.2.2b).
    expect(named(s)).toEqual([]);
    for (const end of endings(s, "mitra-aman-1")) {
      expect(end.corp.credits).toBe(8);
      expect(layout(end)).toEqual({ "rd ice": ["ice-wall-1"] });
      expect(end.cards["ice-wall-1"]?.rezzed).toBe(false);
      expect(end.corp.hand).toEqual(["hedge-fund-1"]);
      expect(anyOrder(end.corp.discardPile)).toEqual([
        "mitra-aman-1",
        "pad-campaign-1",
      ]);
      // The run goes on: still approaching Ice Wall, then the server.
      const at = toRezWindow(end, "ice-wall-1");
      expect(iceHere(at)).toBe("ice-wall-1");
      expectPlayGoesOn(at);
    }
  });
});

describe("Cordyceps: one of the two ice must protect the attacked server", () => {
  /**
   * Ice Wall and Enigma protect HQ, Quandary R&D, Palisade a remote, all
   * unrezzed. The Runner's run on HQ is successful, and Cordyceps asks.
   */
  function board(): { s: GameState; remote: string } {
    let s = start({
      hq: ["enigma", "ice-wall", "quandary", "palisade", "hedge-fund"],
      grip: ["cordyceps"],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "quandary-1", { ice: "rd" });
    s = corpInstall(s, "palisade-1", "new");
    const remote = `${serverOf(s, "palisade-1")} ice`;
    s = runnerInstall(runnersTurn(s), "cordyceps-1");
    expect(s.cards["cordyceps-1"]?.virusCounters).toBe(2);
    s = drive(run(s, "hq"), (x) => !x.run);
    expect(s.pendingChoice?.sourceId).toBe("cordyceps-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    return { s, remote };
  }

  it("offers every pair with an HQ ice, never Quandary with Palisade; the picked pair moves, for 1 counter (CR 8.8.3, 1.14.5)", () => {
    const { s, remote } = board();
    const at = (hq: string[], rd: string, far: string) => ({
      "hq ice": hq,
      "rd ice": [rd],
      [remote]: [far],
    });
    const unchanged = at(
      ["ice-wall-1", "enigma-1"],
      "quandary-1",
      "palisade-1",
    );
    const ends = endings(s, "cordyceps-1");
    sameLayouts(ends, [
      unchanged,
      at(["enigma-1", "ice-wall-1"], "quandary-1", "palisade-1"),
      at(["quandary-1", "enigma-1"], "ice-wall-1", "palisade-1"),
      at(["palisade-1", "enigma-1"], "quandary-1", "ice-wall-1"),
      at(["ice-wall-1", "quandary-1"], "enigma-1", "palisade-1"),
      at(["ice-wall-1", "palisade-1"], "quandary-1", "enigma-1"),
    ]);
    for (const end of ends) {
      if (JSON.stringify(layout(end)) === JSON.stringify(unchanged)) continue;
      expect(end.cards["cordyceps-1"]?.virusCounters).toBe(1);
    }

    const picked = at(["ice-wall-1", "quandary-1"], "enigma-1", "palisade-1");
    const end = ends.find(
      (x) => JSON.stringify(layout(x)) === JSON.stringify(picked),
    )!;
    for (const id of ["ice-wall-1", "enigma-1", "quandary-1", "palisade-1"]) {
      expect(end.cards[id]?.rezzed).toBe(false);
    }
    // The run was successful: the Runner still breaches HQ.
    expect(end.run?.successful).toBe(true);
    expectPlayGoesOn(end);
  });
  it.skip("once the counter is removed the swap is made: it cannot be paid for and then declined (filed, cut C, CR 1.16.11a)", () => {
    const { s } = board();
    const before = JSON.stringify(layout(s));
    const ends = endings(s, "cordyceps-1");
    const paid = ends.filter(
      (x) => x.cards["cordyceps-1"]?.virusCounters === 1,
    );
    const kept = ends.filter(
      (x) => x.cards["cordyceps-1"]?.virusCounters === 2,
    );
    // Control: declining to pay is allowed, and moves nothing.
    expect(kept.map((x) => JSON.stringify(layout(x)))).toEqual([before]);
    expect(paid.length).toBeGreaterThan(0);
    expect(paid.map((x) => JSON.stringify(layout(x)))).not.toContain(before);
  });
});

describe("Reshape: any 2 unrezzed ice", () => {
  it("offers the three unrezzed pairs, never the rezzed Palisade; the third ice stays (CR 8.8.3, 1.14.5)", () => {
    let s = start({
      hq: ["ice-wall", "enigma", "palisade", "quandary", "hedge-fund"],
      grip: ["reshape"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "palisade-1", "new");
    const server = serverOf(s, "palisade-1");
    s = corpInstall(s, "quandary-1", { ice: server });
    s = runnersTurn(s);
    // Palisade is rezzed as the Runner approaches it, and ends that run.
    s = toRezWindow(run(s, server), "palisade-1");
    s = act(s, { type: "rez_ice", cardId: "palisade-1" });
    s = toRunnerAction(s);
    expect(s.cards["palisade-1"]?.rezzed).toBe(true);
    s.runner.credits = 5;

    s = play(s, "reshape-1");
    expect(s.runner.credits).toBe(2);
    expect(s.pendingChoice?.chooser).toBe("runner");
    // The Runner may not see which ice is which (CR 10.2.2a).
    const labels = engineIdView(s, "runner").pendingChoice?.options.map(
      (o) => o.label,
    );
    expect(labels?.join()).not.toMatch(/Ice Wall|Enigma|Quandary/);

    const board = (hq: string, rd: string, outer: string) => ({
      "hq ice": [hq],
      "rd ice": [rd],
      [`${server} ice`]: [outer, "palisade-1"],
    });
    const ends = endings(s, "reshape-1");
    sameLayouts(ends, [
      board("ice-wall-1", "quandary-1", "enigma-1"),
      board("enigma-1", "ice-wall-1", "quandary-1"),
      board("quandary-1", "enigma-1", "ice-wall-1"),
    ]);
    for (const end of ends) {
      expect(end.cards["palisade-1"]?.rezzed).toBe(true);
      for (const id of ["ice-wall-1", "enigma-1", "quandary-1"]) {
        expect(end.cards[id]?.rezzed).toBe(false);
      }
      expect(end.runner.credits).toBe(2);
      expect(end.runner.discardPile).toEqual(["reshape-1"]);
    }
    expectPlayGoesOn(ends[0]!);
  });
});

describe("Metamorph: 2 non-ice cards, each to a place it may be", () => {
  it("PAD Campaign and Shock! trade servers and keep their rez state; neither can go to the root of HQ, and no ice moves (CR 8.8.2, 8.8.3)", () => {
    let s = start({
      hq: ["metamorph", "pad-campaign", "shock", "ash-2x3zb9cy", "hedge-fund"],
    });
    s = corpInstall(s, "metamorph-1", { ice: "rd" });
    s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
    const server1 = `${serverOf(s, "pad-campaign-1")} root`;
    s = corpInstall(s, "shock-1", "new");
    const server2 = `${serverOf(s, "shock-1")} root`;
    s = corpInstall(s, "ash-2x3zb9cy-1", { root: "hq" });
    s = runnersTurn(s);
    s = toRezWindow(run(s, "rd"), "metamorph-1");
    s = act(s, { type: "rez_ice", cardId: "metamorph-1" });
    s = drive(s, (x) => !x.run);
    expect(s.pendingChoice?.sourceId).toBe("metamorph-1");
    expect(s.pendingChoice?.chooser).toBe("corp");

    const board = (first: string, second: string) => ({
      "hq root": ["ash-2x3zb9cy-1"],
      "rd ice": ["metamorph-1"],
      [server1]: [first],
      [server2]: [second],
    });
    const same = (a: unknown, b: unknown) =>
      JSON.stringify(a) === JSON.stringify(b);
    const ends = endings(s, "metamorph-1");
    const swapped = board("shock-1", "pad-campaign-1");
    for (const end of ends) {
      expect([swapped, board("pad-campaign-1", "shock-1")]).toContainEqual(
        layout(end),
      );
      expect(end.cards["pad-campaign-1"]?.rezzed).toBe(true);
      expect(end.cards["shock-1"]?.rezzed).toBe(false);
      expect(end.cards["ash-2x3zb9cy-1"]?.rezzed).toBe(false);
    }
    const end = ends.find((x) => same(layout(x), swapped));
    expect(end, "the Corp can swap PAD Campaign and Shock!").toBeDefined();
    // The encounter ends and the run goes on to R&D.
    const done = drive(end!, (x) => !x.run);
    expect(done.run).toBeNull();
    expectPlayGoesOn(done);
  });
});

describe("Tenma Line with bioroid ice hosted on Awakening Center", () => {
  /**
   * Tenma Line rezzed in a remote Enigma protects, Ice Wall on R&D, Viktor
   * 1.0 on Archives, and Eli 1.0 hosted on the rezzed Awakening Center in
   * the root of HQ. The Corp's turn, 3 clicks.
   */
  function board(): { s: GameState; remote: ServerId } {
    let s = start({
      hq: [
        "tenma-line",
        "awakening-center",
        "eli-1-0",
        "viktor-1-0",
        "ice-wall",
        "enigma",
      ],
    });
    s = rez(corpInstall(s, "tenma-line-1", "new"), "tenma-line-1");
    const remote = serverOf(s, "tenma-line-1");
    s = corpInstall(s, "enigma-1", { ice: remote });
    s = rez(
      corpInstall(s, "awakening-center-1", { root: "hq" }),
      "awakening-center-1",
    );
    s = act(s, {
      type: "basic_install",
      cardId: "eli-1-0-1",
      destination: { kind: "host_upgrade", hostId: "awakening-center-1" },
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "viktor-1-0-1", { ice: "archives" });
    s = toCorpAction(endTurn(s));
    expect(s.corp.clicks).toBe(3);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "tenma-line-1",
      abilityId: "tenma-swap",
    });
    expect(s.corp.clicks).toBe(2);
    expect(s.pendingChoice?.sourceId).toBe("tenma-line-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    return { s, remote };
  }
  const at = (
    remote: ServerId,
    rd: string,
    archives: string,
    remoteIce: string,
    hosted: string,
  ) => ({
    "hq root": ["awakening-center-1"],
    "on awakening-center-1": [hosted],
    "rd ice": [rd],
    "archives ice": [archives],
    [`${remote} ice`]: [remoteIce],
    [`${remote} root`]: ["tenma-line-1"],
  });

  it("only Viktor 1.0 can trade with the hosted Eli 1.0: Awakening Center hosts only bioroid ice (CR 8.8.2, 1.13.6a)", () => {
    const { s, remote } = board();
    expect(named(s)).toEqual(
      anyOrder(["eli-1-0-1", "enigma-1", "ice-wall-1", "viktor-1-0-1"]),
    );
    const eliFirst = endings(pickCard(s, "eli-1-0-1"), "tenma-line-1");
    const swapped = at(
      remote,
      "ice-wall-1",
      "eli-1-0-1",
      "enigma-1",
      "viktor-1-0-1",
    );
    const start = at(
      remote,
      "ice-wall-1",
      "viktor-1-0-1",
      "enigma-1",
      "eli-1-0-1",
    );
    expect(eliFirst.map(layout)).toContainEqual(swapped);
    for (const end of eliFirst) {
      expect([swapped, start]).toContainEqual(layout(end));
    }
  });

  it("after Ice Wall, the second card is Viktor 1.0 or Enigma, never Eli 1.0 or Ice Wall itself (CR 8.8.2)", () => {
    const { s, remote } = board();
    const second = pickCard(s, "ice-wall-1");
    expect(named(second)).toEqual(["enigma-1", "viktor-1-0-1"]);
    const done = pickCard(second, "enigma-1");
    expect(done.pendingChoice).toBeNull();
    expect(layout(done)).toEqual(
      at(remote, "enigma-1", "viktor-1-0-1", "ice-wall-1", "eli-1-0-1"),
    );
    expect(done.corp.clicks).toBe(2);
    expectPlayGoesOn(done);
  });

  it("Viktor 1.0 picked first, then Eli 1.0: they trade places, both unrezzed, and Viktor 1.0 is hosted (CR 8.8.3, 1.13.2)", () => {
    const { s, remote } = board();
    const second = pickCard(s, "viktor-1-0-1");
    expect(named(second)).toEqual(
      anyOrder(["eli-1-0-1", "enigma-1", "ice-wall-1"]),
    );
    const done = pickCard(second, "eli-1-0-1");
    expect(layout(done)).toEqual(
      at(remote, "ice-wall-1", "eli-1-0-1", "enigma-1", "viktor-1-0-1"),
    );
    expect(done.cards["eli-1-0-1"]?.rezzed).toBe(false);
    expect(done.cards["viktor-1-0-1"]?.rezzed).toBe(false);
    const servers = engineIdView(done, "corp").servers;
    expect(
      servers
        .find((x) => x.id === "hq")
        ?.root.flatMap((c) => c.hostedCards.map((h) => h.id)),
    ).toEqual(["viktor-1-0-1"]);
    expect(
      servers.find((x) => x.id === "archives")?.ice.map((c) => c.id),
    ).toEqual(["eli-1-0-1"]);
    expect(done.corp.clicks).toBe(2);
    expectPlayGoesOn(done);
  });

  it("the swap is not a 'may': used with 2 legal ice installed, it always swaps one of the four legal pairs (printed text, CR 1.2.4, 8.8.2)", () => {
    const { s, remote } = board();
    sameLayouts(endings(s, "tenma-line-1"), [
      at(remote, "ice-wall-1", "eli-1-0-1", "enigma-1", "viktor-1-0-1"),
      at(remote, "viktor-1-0-1", "ice-wall-1", "enigma-1", "eli-1-0-1"),
      at(remote, "enigma-1", "viktor-1-0-1", "ice-wall-1", "eli-1-0-1"),
      at(remote, "ice-wall-1", "enigma-1", "viktor-1-0-1", "eli-1-0-1"),
    ]);
  });
});

describe("ezaM and Thimblerig swap themselves with one of two other ice", () => {
  it("ezaM: the picked Quandary takes its place on R&D, the rezzed ezaM goes to Quandary's server, Ice Wall stays (CR 8.8.3, 1.14.5)", () => {
    let s = start({ hq: ["ezam", "ice-wall", "quandary", "hedge-fund"] });
    s = corpInstall(s, "ezam-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "quandary-1", "new");
    const remote = serverOf(s, "quandary-1");
    s = runnersTurn(s);
    // The Corp rezzes ezaM as the Runner approaches it; its subroutines
    // resolve and the run goes on.
    s = toRezWindow(run(s, "rd"), "ezam-1");
    s = act(s, { type: "rez_ice", cardId: "ezam-1" });
    s = drive(s, (x) => !x.run);
    while (s.run) {
      s = choose(s, s.pendingChoice!.options[0]!.id);
      s = drive(s, (x) => !x.run);
    }
    s = toCorpAction(endTurn(toRunnerAction(s)));
    expect(s.corp.clicks).toBe(3);

    s = act(s, {
      type: "use_paid_ability",
      cardId: "ezam-1",
      abilityId: "ezam-swap",
    });
    expect(s.corp.clicks).toBe(2);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(named(s)).toEqual(["ice-wall-1", "quandary-1"]);
    s = pickCard(s, "quandary-1");
    expect(layout(s)).toEqual({
      "hq ice": ["ice-wall-1"],
      "rd ice": ["quandary-1"],
      [`${remote} ice`]: ["ezam-1"],
    });
    expect(s.cards["ezam-1"]?.rezzed).toBe(true);
    expect(s.cards["quandary-1"]?.rezzed).toBe(false);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    expect(s.corp.clicks).toBe(2);
    expectPlayGoesOn(s);
  });

  /**
   * Thimblerig then Ice Wall protect R&D, Quandary HQ. The Corp rezzes
   * Thimblerig on approach; the Runner bypasses it with Inside Job or breaks
   * its subroutine with Gordian Blade, and so passes it. Thimblerig's
   * ability is then the Corp's to use.
   */
  function passedThimblerig(how: "bypassed" | "broken"): GameState {
    let s = start({
      hq: ["thimblerig", "ice-wall", "quandary", "hedge-fund"],
      grip: ["inside-job", "gordian-blade"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "thimblerig-1", { ice: "rd" });
    s = corpInstall(s, "quandary-1", { ice: "hq" });
    s = runnersTurn(s);
    if (how === "bypassed") {
      s = act(s, {
        type: "play_event",
        cardId: "inside-job-1",
        serverId: "rd",
      });
      expect(s.runner.credits).toBe(3);
    } else {
      s = run(runnerInstall(s, "gordian-blade-1"), "rd");
    }
    s = toRezWindow(s, "thimblerig-1");
    s = act(s, { type: "rez_ice", cardId: "thimblerig-1" });
    if (how === "broken") {
      s = drive(s, (x) => x.run?.phase === "encounter_ice");
      s = act(s, {
        type: "break_subroutine",
        breakerId: "gordian-blade-1",
        subIndex: 0,
      });
    }
    s = drive(
      s,
      (x) => !x.run || (x.run.phase === "approach_ice" && x.run.position === 1),
    );
    expect(
      s.pendingChoice?.sourceId,
      "Thimblerig's ability is offered as the Runner passes it",
    ).toBe("thimblerig-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.run?.position).toBe(0);
    expect(named(s)).toEqual(["ice-wall-1", "quandary-1"]);
    return s;
  }

  type Way = "bypassed" | "broken";

  function tradesWithQuandary(how: Way): void {
    let s = pickCard(passedThimblerig(how), "quandary-1");
    expect(layout(s)).toEqual({
      "hq ice": ["thimblerig-1"],
      "rd ice": ["quandary-1", "ice-wall-1"],
    });
    expect(s.cards["thimblerig-1"]?.rezzed).toBe(true);
    expect(s.cards["quandary-1"]?.rezzed).toBe(false);
    const rest = walk(s);
    expect(rest.seen).toEqual(["approach_ice ice-wall-1"]);
    s = rest.s;
    expect(s.run).toBeNull();
    expect(s.servers.hq.ice).toEqual(["thimblerig-1"]);
    expectPlayGoesOn(s);
  }

  it("Thimblerig, passed (broken), trades with Quandary on HQ after its subroutine was broken with Gordian Blade (CR 6.9.4a): the Runner next approaches Ice Wall, not Quandary (CR 6.2.7e)", () => {
    tradesWithQuandary("broken");
  });

  it.skip("Thimblerig, passed (bypassed), trades with Quandary on HQ after Inside Job bypassed it (CR 6.5.8a, 6.9.4a): the Runner next approaches Ice Wall, not Quandary (filed, area 11, CR 6.2.7e)", () => {
    tradesWithQuandary("bypassed");
  });

  function tradesWithIceWall(how: Way): void {
    const s = pickCard(passedThimblerig(how), "ice-wall-1");
    expect(layout(s)).toEqual({
      "hq ice": ["quandary-1"],
      "rd ice": ["ice-wall-1", "thimblerig-1"],
    });
    expect(s.cards["thimblerig-1"]?.rezzed).toBe(true);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    // Inside Job bypasses only the first ice encountered (printed text).
    const rest = walk(s);
    expect(rest.seen).toEqual([
      "approach_ice thimblerig-1",
      "encounter_ice thimblerig-1",
    ]);
    // The run ended before R&D: no choice to swap again, and no access.
    expect(rest.s.pendingChoice).toBeNull();
    expect(rest.s.run).toBeNull();
    expect(rest.s.servers.rd.ice).toEqual(["ice-wall-1", "thimblerig-1"]);
    expectPlayGoesOn(rest.s);
  }

  it("Thimblerig, passed (broken), trades with Ice Wall behind it after its subroutine was broken with Gordian Blade (CR 6.9.4a): the Runner approaches and encounters it again, and its subroutine ends the run (CR 6.2.7e, 8.8.3)", () => {
    tradesWithIceWall("broken");
  });

  it.skip("Thimblerig, passed (bypassed), trades with Ice Wall behind it after Inside Job bypassed it (CR 6.5.8a, 6.9.4a): the Runner approaches and encounters it again, and its subroutine ends the run (filed, area 11, CR 6.2.7e, 8.8.3)", () => {
    tradesWithIceWall("bypassed");
  });

  it("Thimblerig's swap may be declined: nothing moves and the Runner next approaches Ice Wall (CR 9.6.9a)", () => {
    const s = choose(passedThimblerig("broken"), "decline");
    expect(s.servers.rd.ice).toEqual(["thimblerig-1", "ice-wall-1"]);
    expect(s.servers.hq.ice).toEqual(["quandary-1"]);
    expect(walk(s).seen).toEqual(["approach_ice ice-wall-1"]);
  });
});
