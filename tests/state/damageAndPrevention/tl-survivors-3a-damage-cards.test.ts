/**
 * Damage and what stops or changes it: Self-destruct, Sacrificial Clone,
 * Shi.Kyū and Tori Hanzō. Which cards leave play and which stay, how much
 * damage is done, who is asked, and what it costs.
 *
 * Written from the rules and the printed text only. Every game is set up by
 * legal actions (tests/helpers/game.ts). A board built in one turn sets the
 * clicks and credits it needs, and the credits and tags a situation starts
 * from are set directly: how they got there is not what is tested.
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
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
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { accessFromHq, setZone } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Five cards with no ability outside being played. */
const GRIP = [
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
  "diesel",
  "diesel",
] as const;
const GRIP_IDS = [
  "sure-gamble-1",
  "sure-gamble-2",
  "sure-gamble-3",
  "diesel-1",
  "diesel-2",
];

/** The ids `newGame` gives cards dealt in this order. */
function idsOf(defIds: readonly string[]): string[] {
  const seen: Record<string, number> = {};
  return defIds.map((d) => `${d}-${(seen[d] = (seen[d] ?? 0) + 1)}`);
}

/**
 * The Corp's first action with exactly `hq` in HQ and `grip` in the grip,
 * and the clicks and credits to build a board in one turn.
 */
function start(hq: readonly string[], grip: readonly string[]): GameState {
  const s = newGame({
    hq,
    grip,
    rd: Array<string>(10).fill("hedge-fund"),
    stack: Array<string>(10).fill("easy-mark"),
  });
  setZone(s, "corp:hq", idsOf(hq));
  setZone(s, "runner:grip", idsOf(grip));
  s.corp.clicks = 12;
  s.corp.credits = 40;
  return s;
}

const has = (s: GameState, test: (a: Action) => boolean) =>
  legalActions(s).some(test);

const run = (s: GameState, serverId: ServerId) =>
  act(s, { type: "basic_run", serverId });

/** Play the run on until the Corp may rez `iceId`, and rez it (CR 6.9.2b). */
function rezOnApproach(s: GameState, iceId: string): GameState {
  const mayRez = (a: Action) => a.type === "rez_ice" && a.cardId === iceId;
  s = drive(s, (x) => !x.run || has(x, mayRez));
  return act(s, { type: "rez_ice", cardId: iceId });
}

/** The open choice's option whose outcome fits `test`. */
function chooseWhere(
  s: GameState,
  test: (after: GameState) => boolean,
): GameState {
  const fits = (s.pendingChoice?.options ?? [])
    .map((o) => act(s, { type: "choose_option", optionId: o.id }))
    .filter(test);
  if (fits.length !== 1) {
    throw new Error(
      `${fits.length} options fit: ${s.pendingChoice?.options.map((o) => o.label)}`,
    );
  }
  return fits[0]!;
}

/** No player adds to the imminent damage or stops it, so it is done. */
function takeDamage(s: GameState): GameState {
  for (let i = 0; i < 4 && has(s, (a) => a.type === "accept_damage"); i++) {
    s = act(s, { type: "accept_damage" });
  }
  return s;
}

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;
const heap = (s: GameState) =>
  anyOrder(engineIdView(s, "corp").opponent.discardPileFaceup);
const archives = (s: GameState) =>
  anyOrder(engineIdView(s, "corp").self.discardPile);
/** The cards in Archives the Runner can see (CR 4.4.6c). */
const archivesFaceup = (s: GameState) =>
  anyOrder(engineIdView(s, "runner").opponent.discardPileFaceup);

/** What both players see of the Runner's hand, damage and credits. */
function runnerSeen(s: GameState) {
  const { handCount, maxHandSize, coreDamage, credits, tags } = engineIdView(
    s,
    "corp",
  ).opponent;
  return { handCount, maxHandSize, coreDamage, credits, tags };
}

describe("Self-destruct", () => {
  const SD = "self-destruct-1";
  const maySelfDestruct = (a: Action) =>
    a.type === "use_paid_ability" && a.cardId === SD;

  /** While the Runner approaches `iceId`, the Corp uses Self-destruct. */
  function selfDestruct(s: GameState, iceId: string): GameState {
    s = drive(
      s,
      (x) =>
        !x.run ||
        (x.run.phase === "approach_ice" &&
          x.servers[x.run.attackedServerId]?.ice[x.run.position!] === iceId &&
          has(x, maySelfDestruct)),
    );
    return act(s, legalActions(s).find(maySelfDestruct)!);
  }

  /** The Corp spends `corp` on the trace and the Runner `runner`, where asked. */
  function finishTrace(s: GameState, corp = 0, runner = 0): GameState {
    for (let i = 0; i < 6 && s.trace; i++) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "boost_trace" && a.credits === corp) ??
        legal.find((a) => a.type === "spend_link" && a.amount === runner) ??
        legal.find((a) => a.type === "resolve_trace");
      if (!next) break;
      s = act(s, next);
    }
    expect(s.trace, "the trace is over").toBeFalsy();
    return takeDamage(s);
  }

  /** The Runner's turn: `links` copies of Access to Globalsec, then no credits. */
  function withLink(s: GameState, links: number): GameState {
    for (let n = 1; n <= links; n++) {
      s = runnerInstall(s, `access-to-globalsec-${n}`);
    }
    expect(runnerLink(s)).toBe(links);
    s.runner.credits = 0;
    return s;
  }
  const grip = (links: number) => [
    ...GRIP,
    ...Array<string>(links).fill("access-to-globalsec"),
  ];

  describe("with two ice and an asset on its server, and cards on others", () => {
    /** The Runner approaches Ice Wall on Server 1 and Self-destruct fires. */
    function fired(links: number, runnerCredits = 0) {
      let s = start(
        [
          "self-destruct",
          "pad-campaign",
          "enigma",
          "ice-wall",
          "shock",
          "quandary",
          "palisade",
        ],
        grip(links),
      );
      s = corpInstall(s, SD, "new");
      const server = serverOf(s, SD);
      s = corpInstall(s, "pad-campaign-1", { root: server });
      s = corpInstall(s, "enigma-1", { ice: server });
      s = corpInstall(s, "ice-wall-1", { ice: server });
      s = corpInstall(s, "shock-1", "new");
      const other = serverOf(s, "shock-1");
      s = corpInstall(s, "quandary-1", { ice: other });
      s = corpInstall(s, "palisade-1", { ice: "hq" });
      s = rez(s, SD);
      s = rez(s, "pad-campaign-1");
      s = withLink(endTurn(s), links);
      s.corp.credits = 10;
      s.runner.credits = runnerCredits;
      s = selfDestruct(run(s, server), "ice-wall-1");
      return { s, server, other };
    }

    /** Server 1 is empty and gone, the other servers are as they were. */
    function expectOnlyServer1Trashed(
      s: GameState,
      server: ServerId,
      other: ServerId,
    ) {
      expect(archives(s)).toEqual(
        anyOrder([SD, "pad-campaign-1", "ice-wall-1", "enigma-1"]),
      );
      // The two unrezzed ice were not visible to the Runner (CR 4.4.6b).
      expect(archivesFaceup(s)).toEqual(anyOrder([SD, "pad-campaign-1"]));
      expect(zoneOf(s, "shock-1")).toBe(`server:${other}:root`);
      expect(zoneOf(s, "quandary-1")).toBe(`server:${other}:ice`);
      expect(zoneOf(s, "palisade-1")).toBe("server:hq:ice");
      s = drive(s, (x) => !x.run);
      expect(s.run).toBeNull();
      expect(
        engineIdView(s, "runner").servers.some((v) => v.id === server),
      ).toBe(false);
      s = toRunnerAction(s);
      expect(s.activeSide).toBe("runner");
      expect(s.done).toBe(false);
    }

    it("trashes the 3 other cards on its server and none elsewhere; X is 3, so it beats 2 link and does 3 net damage (CR 1.2.1, 10.8.4, 10.4.2a)", () => {
      const { s: at, server, other } = fired(2);
      const s = finishTrace(at);
      expect(runnerSeen(s)).toEqual({
        handCount: 2,
        maxHandSize: 5,
        coreDamage: 0,
        credits: 0,
        tags: 0,
      });
      expect(heap(s)).toHaveLength(3);
      expect(s.corp.credits).toBe(10);
      expectOnlyServer1Trashed(s, server, other);
    });

    it("trashes the same cards but does no damage to a Runner with 3 link: X is 3, not 4 (CR 1.2.1, 10.8.4)", () => {
      const { s: at, server, other } = fired(3);
      const s = finishTrace(at);
      expect(runnerSeen(s).handCount).toBe(5);
      expect(heap(s)).toEqual([]);
      expect(s.corp.credits).toBe(10);
      expectOnlyServer1Trashed(s, server, other);
    });

    it.skip("lets the Corp spend credits on its trace: 1 credit beats 3 link (filed, area 11, CR 10.8.2, 10.8.4)", () => {
      const { s: at } = fired(3);
      const s = finishTrace(at, 1);
      expect(s.corp.credits).toBe(9);
      expect(runnerSeen(s).handCount).toBe(2);
    });

    it.skip("lets the Runner spend credits on its trace: 1 credit and 2 link tie strength 3, and there is no damage (filed, area 11, CR 10.8.3, 10.8.4)", () => {
      const { s: at } = fired(2, 1);
      const s = finishTrace(at, 0, 1);
      expect(runnerSeen(s)).toMatchObject({ handCount: 5, credits: 0 });
    });
  });

  describe("with ice that cannot be trashed", () => {
    /**
     * Self-destruct behind Ice Wall (outermost, unrezzed) and `inner`, which
     * the Corp rezzed in an earlier run this turn: the Runner bypassed it
     * with Inside Job, so none of its subroutines resolved.
     */
    function fired(inner: "architect" | "quandary", links: number) {
      const ice = `${inner}-1`;
      let s = start(
        ["self-destruct", inner, "ice-wall"],
        [...grip(links), "inside-job"],
      );
      s = corpInstall(s, SD, "new");
      const server = serverOf(s, SD);
      s = corpInstall(s, ice, { ice: server });
      s = corpInstall(s, "ice-wall-1", { ice: server });
      s = rez(s, SD);
      s = endTurn(s);
      s = act(s, {
        type: "play_event",
        cardId: "inside-job-1",
        serverId: server,
      });
      s = passRun(rezOnApproach(s, ice));
      expect(s.run).toBeNull();
      expect(s.cards[ice]!.rezzed).toBe(true);
      s = withLink(toRunnerAction(s), links);
      expect(runnerSeen(s).handCount).toBe(5);
      s = finishTrace(selfDestruct(run(s, server), "ice-wall-1"));
      return { s, server };
    }

    it("Architect stays installed and rezzed and is not counted: X is 1, which does not beat 1 link, and the run goes on to Architect (CR 1.2.2, 1.2.4, 10.8.4)", () => {
      const { s: at, server } = fired("architect", 1);
      expect(zoneOf(at, "architect-1")).toBe(`server:${server}:ice`);
      expect(at.cards["architect-1"]!.rezzed).toBe(true);
      expect(archives(at)).toEqual(anyOrder([SD, "ice-wall-1"]));
      expect(archivesFaceup(at)).toEqual([SD]);
      expect(runnerSeen(at).handCount).toBe(5);
      expect(heap(at)).toEqual(["inside-job-1"]);
      // The server still exists, so the run is not over (CR 4.6.8d, 6.2.5b).
      const s = drive(at, (x) => !x.run || x.run.phase === "encounter_ice");
      expect(s.run?.phase).toBe("encounter_ice");
      expect(
        engineIdView(s, "runner").servers.find((v) => v.id === server)?.ice,
      ).toMatchObject([{ id: "architect-1", rezzed: true }]);
    });

    it("X is 1, not 0, with Architect there: it beats 0 link and does 3 net damage (CR 1.2.2, 1.2.4, 10.8.4)", () => {
      const { s } = fired("architect", 0);
      expect(zoneOf(s, "architect-1")).toMatch(/^server:.*:ice$/);
      expect(runnerSeen(s).handCount).toBe(2);
    });

    it("control: Quandary in its place is trashed and counted: X is 2, which beats 1 link, and 3 net damage is done (CR 1.2.1, 10.8.4)", () => {
      const { s } = fired("quandary", 1);
      expect(archives(s)).toEqual(anyOrder([SD, "ice-wall-1", "quandary-1"]));
      expect(archivesFaceup(s)).toEqual(anyOrder([SD, "quandary-1"]));
      expect(runnerSeen(s).handCount).toBe(2);
    });
  });

  describe("with a rezzed Marilyn Campaign on its server", () => {
    const MARILYN = "marilyn-campaign-1";

    /** Self-destruct fires, and the Corp shuffles Marilyn Campaign or not. */
    function fired(links: number, shuffle: boolean) {
      let s = start(
        ["self-destruct", "marilyn-campaign", "ice-wall"],
        grip(links),
      );
      s = corpInstall(s, SD, "new");
      const server = serverOf(s, SD);
      s = corpInstall(s, MARILYN, { root: server });
      s = corpInstall(s, "ice-wall-1", { ice: server });
      s = rez(s, SD);
      s = rez(s, MARILYN);
      s = withLink(endTurn(s), links);
      // Through the Corp's next turn, which takes 2 of the 8 credits.
      s = endTurn(endTurn(s));
      s.runner.credits = 0;
      const root = engineIdView(s, "runner").servers.find(
        (v) => v.id === server,
      );
      expect(root?.root.find((c) => c.id === MARILYN)?.hostedCredits).toBe(6);
      expect(runnerSeen(s).handCount).toBe(5);
      const deck = s.corp.deck.length;
      s = selfDestruct(run(s, server), "ice-wall-1");
      // Only the Corp is asked, about Marilyn Campaign alone.
      expect(s.pendingChoice).toMatchObject({
        chooser: "corp",
        sourceId: MARILYN,
      });
      expect(s.pendingChoice!.options).toHaveLength(2);
      s = chooseWhere(
        s,
        (x) => zoneOf(x, MARILYN) === (shuffle ? "corp:rd" : "corp:archives"),
      );
      s = finishTrace(s);
      expect(s.corp.deck).toHaveLength(deck + (shuffle ? 1 : 0));
      return s;
    }

    it.skip("shuffled into R&D, Marilyn Campaign still counts as trashed: X is 2, which beats 1 link, and 3 net damage is done (filed, area 11, CR 1.2.1, 8.2.2, 10.8.4)", () => {
      const s = fired(1, true);
      expect(archives(s)).toEqual(anyOrder([SD, "ice-wall-1"]));
      expect(runnerSeen(s)).toMatchObject({ handCount: 2, maxHandSize: 5 });
      expect(heap(s)).toHaveLength(3);
      expect(drive(s, (x) => !x.run).run).toBeNull();
    });

    it.skip("added to Archives instead, the outcome is the same: X is 2 and 3 net damage is done (filed, area 11, CR 1.2.1, 10.8.4)", () => {
      const s = fired(1, false);
      expect(archives(s)).toEqual(anyOrder([SD, "ice-wall-1", MARILYN]));
      expect(archivesFaceup(s)).toEqual(anyOrder([SD, MARILYN]));
      expect(runnerSeen(s)).toMatchObject({ handCount: 2, maxHandSize: 5 });
      expect(heap(s)).toHaveLength(3);
    });

    it("X is 2, not 3: a Runner with 2 link takes no damage (CR 8.2.2, 10.8.4)", () => {
      const s = fired(2, true);
      expect(zoneOf(s, MARILYN)).toBe("corp:rd");
      expect(runnerSeen(s).handCount).toBe(5);
    });
  });
});

describe("Sacrificial Clone", () => {
  const CLONE = "sacrificial-clone-1";
  const mayClone = (a: Action) =>
    a.type === "use_paid_ability" && a.cardId === CLONE;
  const installed = (s: GameState) =>
    anyOrder(engineIdView(s, "corp").opponent.installed);

  describe("against Scorched Earth, with a full rig and 2 tags", () => {
    const RIG = [
      "sacrificial-clone",
      "akamatsu-mem-chip",
      "clone-chip",
      "daily-casts",
      "kati-jones",
      "the-turning-wheel",
      "corroder",
    ];
    const HAND = ["sure-gamble-1", "sure-gamble-2", "diesel-1"];

    /** The Corp has played Scorched Earth: its 4 meat damage is imminent. */
    function scorched(): GameState {
      let s = start(
        ["scorched-earth"],
        [...RIG, "sure-gamble", "sure-gamble", "diesel"],
      );
      s = endTurn(s);
      s.runner.clicks = 10;
      s.runner.credits = 30;
      for (const id of idsOf(RIG)) s = runnerInstall(s, id);
      s = endTurn(s);
      s.corp.credits = 10;
      s.runner.credits = 7;
      s.runner.tags = 2;
      expect(anyOrder(s.runner.hand)).toEqual(anyOrder(HAND));
      s = play(s, "scorched-earth-1");
      expect(s.corp.credits).toBe(7);
      return s;
    }

    it("prevents all 4 damage; hardware, non-virtual resources, the grip, credits and tags go; the virtual resource and the program stay (CR 1.2.1, 9.9.7b, 10.5.2)", () => {
      let s = scorched();
      expect(has(s, mayClone)).toBe(true);
      s = takeDamage(act(s, legalActions(s).find(mayClone)!));
      expect(heap(s)).toEqual(
        anyOrder([
          CLONE,
          "akamatsu-mem-chip-1",
          "clone-chip-1",
          "daily-casts-1",
          "kati-jones-1",
          ...HAND,
        ]),
      );
      expect(installed(s)).toEqual(
        anyOrder(["the-turning-wheel-1", "corroder-1"]),
      );
      expect(runnerSeen(s)).toEqual({
        handCount: 0,
        maxHandSize: 5,
        coreDamage: 0,
        credits: 0,
        tags: 0,
      });
      expect(s.corp.credits).toBe(7);
      expect(archivesFaceup(s)).toEqual(["scorched-earth-1"]);
      // Not flatlined: the game goes on to the Runner's turn.
      expect(s.done).toBe(false);
      expect(toRunnerAction(s).activeSide).toBe("runner");
    });

    it("control: not used, 4 damage to a grip of 3 flatlines the Runner (CR 10.4.4, 1.7.2b)", () => {
      const s = takeDamage(scorched());
      expect(engineIdView(s, "runner")).toMatchObject({
        done: true,
        winner: "corp",
      });
    });
  });

  describe("against Neural Katana, with no tags and no hardware", () => {
    /** Neural Katana's 3 net damage is imminent in a run on HQ. */
    function atKatana(): GameState {
      let s = start(
        ["neural-katana", "hedge-fund"],
        [
          "sacrificial-clone",
          "the-turning-wheel",
          "corroder",
          ...GRIP.slice(0, 4),
        ],
      );
      s = corpInstall(s, "neural-katana-1", { ice: "hq" });
      s = endTurn(s);
      s.runner.credits = 30;
      for (const id of [CLONE, "the-turning-wheel-1", "corroder-1"]) {
        s = runnerInstall(s, id);
      }
      s.runner.credits = 5;
      s = rezOnApproach(run(s, "hq"), "neural-katana-1");
      s = drive(s, (x) => !x.run || has(x, (a) => a.type === "accept_damage"));
      expect(runnerSeen(s)).toMatchObject({ handCount: 4, tags: 0 });
      return s;
    }

    it("does all it can: the grip and the credits go, nothing else is there to trash, and the run goes on to a card in HQ (CR 1.2.1, 1.2.4)", () => {
      let s = atKatana();
      expect(has(s, mayClone)).toBe(true);
      s = takeDamage(act(s, legalActions(s).find(mayClone)!));
      expect(heap(s)).toEqual(anyOrder([CLONE, ...GRIP_IDS.slice(0, 4)]));
      expect(installed(s)).toEqual(
        anyOrder(["the-turning-wheel-1", "corroder-1"]),
      );
      expect(runnerSeen(s)).toEqual({
        handCount: 0,
        maxHandSize: 5,
        coreDamage: 0,
        credits: 0,
        tags: 0,
      });
      expect(s.done).toBe(false);
      s = drive(s, (x) => !x.run || has(x, (a) => a.type === "access_card"));
      expect(s.run?.attackedServerId).toBe("hq");
      s = passRun(accessFromHq(s, "hedge-fund-1"));
      expect(s.run).toBeNull();
      expect(toRunnerAction(s).activeSide).toBe("runner");
    });

    it("control: not used, 3 net damage leaves 1 card, and the credits and the rig stay (CR 10.4.2a)", () => {
      const s = takeDamage(atKatana());
      expect(runnerSeen(s)).toMatchObject({ handCount: 1, credits: 5 });
      expect(heap(s)).toHaveLength(3);
      expect(installed(s)).toEqual(
        anyOrder([CLONE, "the-turning-wheel-1", "corroder-1"]),
      );
    });
  });
});

describe("Shi.Kyū", () => {
  const SHI = "shi-kyu-1";
  const inRunnerScore = (s: GameState) =>
    engineIdView(s, "runner").self.scoreArea.includes(SHI);

  /** The Corp is asked how many credits to spend: exactly 0 to `most`. */
  function expectMaySpendUpTo(s: GameState, most: number) {
    expect(s.pendingChoice).toMatchObject({ chooser: "corp", sourceId: SHI });
    const left = s
      .pendingChoice!.options.map(
        (o) => act(s, { type: "choose_option", optionId: o.id }).corp.credits,
      )
      .sort((a, b) => a - b);
    expect(left).toEqual(Array.from({ length: most + 1 }, (_, i) => i));
  }

  /** The Corp spends `n` credits. */
  const spend = (s: GameState, n: number) =>
    chooseWhere(s, (x) => x.corp.credits === s.corp.credits - n);

  /** The Runner answers, if asked, by adding Shi.Kyū to their score area or not. */
  function answer(s: GameState, add: boolean): GameState {
    if (!s.pendingChoice) return s;
    expect(s.pendingChoice).toMatchObject({ chooser: "runner", sourceId: SHI });
    return takeDamage(chooseWhere(s, (x) => inRunnerScore(x) === add));
  }

  describe("in the root of a remote, the Corp with 3 credits", () => {
    function accessed(): GameState {
      let s = start(["shi-kyu"], GRIP);
      s = corpInstall(s, SHI, "new");
      const server = serverOf(s, SHI);
      s = endTurn(s);
      s.corp.credits = 3;
      s = drive(run(s, server), (x) =>
        has(x, (a) => a.type === "access_card" && a.cardId === SHI),
      );
      return act(s, { type: "access_card", cardId: SHI });
    }

    it("the Corp, not the Runner, chooses to spend 0, 1, 2 or 3 credits, and no more (CR 1.2.1, 1.14.5)", () => {
      expectMaySpendUpTo(accessed(), 3);
    });

    for (const n of [0, 1, 2, 3]) {
      it(`the Corp spends ${n} and the Runner does not take Shi.Kyū: ${n} net damage (CR 1.2.1, 10.4.1, 10.4.2a)`, () => {
        let s = spend(accessed(), n);
        // With credits spent, the Runner is the one who decides (CR 1.14.5).
        if (n > 0) expect(s.pendingChoice?.options).toHaveLength(2);
        s = answer(s, false);
        expect(s.corp.credits).toBe(3 - n);
        expect(runnerSeen(s)).toMatchObject({
          handCount: 5 - n,
          maxHandSize: 5,
          credits: 5,
        });
        expect(heap(s)).toHaveLength(n);
        s = passRun(s);
        expect(s.run).toBeNull();
        expect(zoneOf(s, SHI)).toMatch(/^server:.*:root$/);
        expect(engineIdView(s, "corp").opponent.scorePoints).toBe(0);
      });
    }

    it("the Corp spends 3 and the Runner takes Shi.Kyū as an agenda worth -1: no damage, and the credits stay spent (CR 1.2.1, 1.16.11b, 10.1.3)", () => {
      let s = answer(spend(accessed(), 3), true);
      expect(s.corp.credits).toBe(0);
      expect(runnerSeen(s)).toMatchObject({ handCount: 5, credits: 5 });
      expect(heap(s)).toEqual([]);
      expect(archives(s)).toEqual([]);
      expect(inRunnerScore(s)).toBe(true);
      expect(engineIdView(s, "runner").self.scorePoints).toBe(-1);
      expect(engineIdView(s, "corp").opponent.scorePoints).toBe(-1);
      expect(engineIdView(s, "corp").self.scorePoints).toBe(0);
      // Server 1 is gone with its only card, so the run may be over by now.
      if (s.run) s = passRun(s);
      expect(s.run).toBeNull();
      expect(toRunnerAction(s).activeSide).toBe("runner");
    });
  });

  describe("in HQ", () => {
    function accessed(corpCredits: number): GameState {
      let s = endTurn(start(["shi-kyu"], GRIP));
      s.corp.credits = corpCredits;
      s = drive(run(s, "hq"), (x) => has(x, (a) => a.type === "access_card"));
      return accessFromHq(s, SHI);
    }

    it("the Corp with 2 credits may spend up to 2; it spends 2 and does 2 net damage (CR 1.2.1, 10.4.2a)", () => {
      let s = accessed(2);
      expectMaySpendUpTo(s, 2);
      s = answer(spend(s, 2), false);
      expect(s.corp.credits).toBe(0);
      expect(runnerSeen(s).handCount).toBe(3);
      expect(heap(s)).toHaveLength(2);
      s = passRun(s);
      expect(s.run).toBeNull();
      expect(zoneOf(s, SHI)).toBe("corp:hq");
    });

    it("with 0 credits the Corp can spend none: no damage, and the access finishes (CR 1.2.1, 10.4.2a)", () => {
      let s = accessed(0);
      if (s.pendingChoice?.chooser === "corp") {
        expectMaySpendUpTo(s, 0);
        s = spend(s, 0);
      }
      s = answer(s, false);
      s = passRun(s);
      expect(s.run).toBeNull();
      expect(s.corp.credits).toBe(0);
      expect(runnerSeen(s).handCount).toBe(5);
      expect(zoneOf(s, SHI)).toBe("corp:hq");
      expect(toRunnerAction(s).activeSide).toBe("runner");
    });
  });

  it("on top of R&D: nobody is asked anything, no credits are spent and no damage is done (CR 1.2.1)", () => {
    let s = endTurn(start(["shi-kyu"], GRIP));
    setZone(s, "corp:rd", [SHI, ...s.corp.deck]);
    s.corp.credits = 2;
    s = drive(run(s, "rd"), (x) => has(x, (a) => a.type === "access_card"));
    const access = legalActions(s).filter((a) => a.type === "access_card");
    expect(access).toHaveLength(1);
    const result = applyAction(s, access[0]!);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
    // The Runner is looking at Shi.Kyū (CR 7.1.2).
    expect(JSON.stringify(engineIdView(s, "runner").run)).toContain(SHI);
    expect(s.pendingChoice).toBeNull();
    s = passRun(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(s.corp.credits).toBe(2);
    expect(runnerSeen(s).handCount).toBe(5);
    expect(s.corp.deck[0]).toBe(SHI);
  });
});

describe("Tori Hanzō in the root of R&D", () => {
  const TORI = "tori-hanzo-1";
  const mayTori = (a: Action) =>
    (a.type === "use_paid_ability" && a.cardId === TORI) ||
    (a.type === "choose_option" && a.optionId.includes(TORI));

  /**
   * The Runner runs R&D, protected by `ice` (outermost first), and the Corp
   * has `credits`. Tori Hanzō is rezzed.
   */
  function running(ice: readonly string[], credits: number): GameState {
    let s = start(["tori-hanzo", ...ice], GRIP);
    s = corpInstall(s, TORI, { root: "rd" });
    for (const defId of [...ice].reverse()) {
      s = corpInstall(s, `${defId}-1`, { ice: "rd" });
    }
    s = rez(s, TORI);
    s = endTurn(s);
    s.corp.credits = credits;
    return run(s, "rd");
  }

  /** Play on to the next imminent damage, or `stop`, or the end of the run. */
  const toDamage = (
    s: GameState,
    stop: (s: GameState) => boolean = () => false,
  ) =>
    drive(
      s,
      (x) =>
        !x.run ||
        stop(x) ||
        has(x, (a) => a.type === "accept_damage" || mayTori(a)),
    );
  const payTori = (s: GameState) =>
    takeDamage(act(s, legalActions(s).find(mayTori)!));

  /** The run goes on into R&D and ends, and the game with it does not. */
  function expectRunFinishes(s: GameState) {
    s = drive(s, (x) => !x.run || has(x, (a) => a.type === "access_card"));
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.run?.phase).toBe("success");
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(toRunnerAction(s).activeSide).toBe("runner");
  }

  it("the Corp pays 2: 1 core damage in place of all 3 net damage (CR 9.9.8, 9.9.2, 10.4.2b)", () => {
    let s = running(["neural-katana"], 9);
    s = toDamage(rezOnApproach(s, "neural-katana-1"));
    expect(s.corp.credits).toBe(5);
    expect(has(s, mayTori)).toBe(true);
    s = payTori(s);
    expect(s.corp.credits).toBe(3);
    expect(runnerSeen(s)).toMatchObject({
      handCount: 4,
      maxHandSize: 4,
      coreDamage: 1,
    });
    expect(heap(s)).toHaveLength(1);
    expect(zoneOf(s, TORI)).toBe("server:rd:root");
    expectRunFinishes(s);
  });

  it("a Corp with 1 credit cannot pay: the 3 net damage is done (CR 1.2.1, 10.4.2a)", () => {
    let s = running(["neural-katana"], 5);
    s = toDamage(rezOnApproach(s, "neural-katana-1"));
    expect(s.corp.credits).toBe(1);
    expect(has(s, mayTori)).toBe(false);
    s = takeDamage(s);
    expect(s.corp.credits).toBe(1);
    expect(runnerSeen(s)).toMatchObject({
      handCount: 2,
      maxHandSize: 5,
      coreDamage: 0,
    });
  });

  it("is not offered for core damage, and that damage does not use up the first net damage of the run (CR 9.9.5a, 1.2.1, 10.4.2b)", () => {
    let s = running(["viktor-1-0", "neural-katana"], 12);
    s = rezOnApproach(s, "viktor-1-0-1");
    const breakEnd = { type: "break_bioroid_subroutine", subIndex: 1 } as const;
    s = drive(s, (x) =>
      has(x, (a) => a.type === breakEnd.type && a.subIndex === 1),
    );
    expect(s.runner.clicks).toBe(3);
    s = act(s, breakEnd);
    expect(s.runner.clicks).toBe(2);

    const atKatana = (x: GameState) =>
      has(x, (a) => a.type === "rez_ice" && a.cardId === "neural-katana-1");
    s = toDamage(s, atKatana);
    expect(has(s, mayTori)).toBe(false);
    s = toDamage(takeDamage(s), atKatana);
    expect(has(s, mayTori)).toBe(false);
    expect(atKatana(s)).toBe(true);
    expect(runnerSeen(s)).toMatchObject({
      handCount: 4,
      maxHandSize: 4,
      coreDamage: 1,
    });
    expect(s.corp.credits).toBe(9);

    s = toDamage(rezOnApproach(s, "neural-katana-1"));
    expect(s.corp.credits).toBe(5);
    expect(has(s, mayTori)).toBe(true);
    s = payTori(s);
    expect(s.corp.credits).toBe(3);
    expect(runnerSeen(s)).toMatchObject({
      handCount: 3,
      maxHandSize: 3,
      coreDamage: 2,
    });
    expect(heap(s)).toHaveLength(2);
    expectRunFinishes(s);
  });

  it("declined for the run's first net damage, it is not offered for the second (CR 9.9.5a, 1.2.1, 10.4.2a)", () => {
    let s = running(["neural-katana", "data-mine"], 9);
    s = toDamage(rezOnApproach(s, "neural-katana-1"));
    expect(has(s, mayTori)).toBe(true);
    s = takeDamage(s);
    expect(runnerSeen(s)).toMatchObject({ handCount: 2, coreDamage: 0 });

    s = rezOnApproach(s, "data-mine-1");
    s = toDamage(s, (x) => zoneOf(x, "data-mine-1") === "corp:archives");
    expect(has(s, mayTori)).toBe(false);
    s = takeDamage(s);
    expect(runnerSeen(s)).toMatchObject({
      handCount: 1,
      maxHandSize: 5,
      coreDamage: 0,
    });
    expect(heap(s)).toHaveLength(4);
    expect(s.corp.credits).toBe(5);
    expect(archivesFaceup(s)).toEqual(["data-mine-1"]);
    expectRunFinishes(s);
  });
});
