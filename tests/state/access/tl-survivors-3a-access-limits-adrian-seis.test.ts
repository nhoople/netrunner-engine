/**
 * Adrian Seis decides which cards of the server the Runner may access, for
 * that run only (written from the rules and the printed text alone).
 *
 * Adrian Seis: "Whenever the Runner makes a successful run on this server,
 * play a Psi Game. (Players secretly bid 0-2[credit]. Then each player
 * reveals and spends their bid.) If the bids differ, the Runner cannot access
 * cards other than this upgrade for the remainder of that run. If the bids
 * match, the Runner cannot access this upgrade for the remainder of that
 * run." Its trash cost is 2.
 *
 * - CR 7.4.2: "If at any time the Runner is prohibited from accessing an
 *   object, that object ceases to be a candidate. It cannot become a
 *   candidate as long as accessing it remains prohibited."
 * - CR 7.3.2: "When the Runner breaches Archives, all the facedown cards in
 *   the Corp's discard pile are turned faceup before the Runner accesses any
 *   cards."
 * - CR 7.3.4: the process of choosing and accessing "repeats until there are
 *   no longer any candidates."
 * - CR 1.12.1, 1.12.2: a card that changes zones is a new object, and effects
 *   on a card apply only while it is the same object.
 * - CR 10.1.5: a card that names itself without the word "copy" means "this
 *   object" (Ash 2X3ZB9CY).
 * - CR 1.2.2: "cannot" takes precedence.
 * - CR 10.2.2a: facedown cards, and cards in HQ and R&D, are hidden.
 *
 * Every game is played forward with actions `legalActions` lists. Pools of
 * credits are set directly: how the players got them is not tested.
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE as HQ_RANDOM,
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

const ADRIAN = "adrian-seis-1";
const ADRIAN_2 = "adrian-seis-2";
const ASH = "ash-2x3zb9cy-1";
const PAD = "pad-campaign-1";

/** The cards the breach offers for access now. */
function offers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

const listed = (s: GameState, type: Action["type"]): boolean =>
  legalActions(s).some((a) => a.type === type);

/** The Runner may not access `cardId`: the action is refused. */
function refused(s: GameState, cardId: string): boolean {
  return !applyAction(s, { type: "access_card", cardId }).ok;
}

/** What `viewer` sees, as one string to look for a card's title in. */
const seen = (s: GameState, viewer: Viewer): string =>
  JSON.stringify(getPublicView(s, viewer));

/** Play on to the next card offered for access, or to the end of the run. */
const toOffer = (s: GameState): GameState =>
  walk(s, (x) => !x.run || offers(x).length > 0);

/**
 * Run `server`, rezzing `rez` on the way, up to the Runner's first psi bid,
 * the first card offered, or the end of the run.
 */
function run(
  s: GameState,
  server: ServerId,
  rez: readonly string[] = [],
): GameState {
  return walk(
    act(s, { type: "basic_run", serverId: server }),
    (x) => !x.run || listed(x, "psi_runner_bid") || offers(x).length > 0,
    { rez },
  );
}

/** Both players bid, and spend their bids (CR 10.14). */
function psi(s: GameState, runner: number, corp: number): GameState {
  const before = { corp: s.corp.credits, runner: s.runner.credits };
  s = step(s, { type: "psi_runner_bid", amount: runner });
  s = step(s, { type: "psi_corp_bid", amount: corp });
  expect(s.runner.credits).toBe(before.runner - runner);
  expect(s.corp.credits).toBe(before.corp - corp);
  return s;
}

/** Access `offer` and leave the card there. Returns the card accessed. */
function access(s: GameState, offer: string): { s: GameState; card: string } {
  const result = applyAction(s, { type: "access_card", cardId: offer });
  if (!result.ok) throw new Error(`access ${offer}: ${result.error}`);
  s = result.state;
  if (listed(s, "finish_access")) s = step(s, { type: "finish_access" });
  return { s: toOffer(s), card: result.accessedCardId ?? offer };
}

/** Access Adrian Seis, or another card with a trash cost, and pay to trash it. */
function accessAndTrash(s: GameState, cardId: string, cost: number): GameState {
  s = step(s, { type: "access_card", cardId });
  const credits = s.runner.credits;
  s = step(s, { type: "trash_accessed", cardId });
  expect(s.runner.credits).toBe(credits - cost);
  expect(s.cards[cardId]!.zone).toBe("corp:archives");
  return toOffer(s);
}

/** Access the first card offered until none is, and return the cards accessed. */
function accessAll(s: GameState): { s: GameState; cards: string[] } {
  const cards: string[] = [];
  while (offers(s).length > 0) {
    const next = access(s, offers(s)[0]!);
    cards.push(next.card);
    s = next.s;
  }
  return { s, cards };
}

/**
 * `hq` in HQ and `rd` on top of R&D and nothing else, no agendas, on the
 * Corp's first turn. The Runner has only `grip`.
 */
function game(
  hq: readonly string[],
  rd: readonly string[] = [],
  grip: readonly string[] = [],
  identity: Pick<Deal, "runnerIdentity"> = {},
): GameState {
  // The mandatory draw takes the first Hedge Fund; it is not kept.
  const s = newGame({
    hq,
    rd: ["hedge-fund", ...rd, ...Array(6).fill("ice-wall")],
    grip,
    ...identity,
  });
  const count: Record<string, number> = {};
  setZone(
    s,
    "corp:hq",
    hq.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`),
  );
  setZone(
    s,
    "runner:grip",
    grip.map((id) => `${id}-1`),
  );
  s.corp.credits = 20;
  return s;
}

/** End the Corp's turn; the Runner installs `rig` and has 10 credits. */
function runnerTurn(s: GameState, ...rig: string[]): GameState {
  s = endTurn(s);
  s.runner.credits = 20;
  for (const id of rig) s = runnerInstall(s, id);
  s.runner.credits = 10;
  return s;
}

describe("Adrian Seis in the root of a remote with another card (CR 7.4.2)", () => {
  function remoteGame(): { s: GameState; remote: ServerId } {
    let s = game(["adrian-seis", "pad-campaign", "hedge-fund"]);
    s = corpInstall(s, ADRIAN, "new");
    const remote = serverOf(s, ADRIAN);
    s = corpInstall(s, PAD, { root: remote });
    return { s: runnerTurn(s), remote };
  }

  it("bids differ: only Adrian Seis is offered, PAD Campaign is refused and stays facedown and unknown to the Runner and a spectator, and the run ends after 1 access (CR 7.4.2, 10.2.2a)", () => {
    const { s: ready, remote } = remoteGame();
    let s = psi(run(ready, remote, [ADRIAN]), 1, 2);
    s = toOffer(s);
    expect(offers(s)).toEqual([ADRIAN]);
    for (const viewer of ["runner", "spectator"] as const) {
      expect(getPublicView(s, viewer).run?.accessCandidates).toHaveLength(1);
      expect(seen(s, viewer)).not.toContain("PAD Campaign");
    }
    expect(refused(s, PAD)).toBe(true);
    const first = access(s, ADRIAN);
    expect(first.card).toBe(ADRIAN);
    expect(first.s.run).toBeNull();
    expect(first.s.servers[remote]!.root).toEqual([ADRIAN, PAD]);
    expect(first.s.cards[PAD]!.faceup).toBe(false);
    expect(seen(first.s, "runner")).not.toContain("PAD Campaign");
    expect(seen(first.s, "corp")).toContain("PAD Campaign");
    // Play goes on: the Runner takes their next action.
    const credits = first.s.runner.credits;
    const next = act(first.s, { type: "basic_gain_credit" });
    expect(next.runner.credits).toBe(credits + 1);
  });

  it("bids match: only PAD Campaign is offered, Adrian Seis is refused, and the run ends after 1 access (CR 7.4.2)", () => {
    const { s: ready, remote } = remoteGame();
    let s = psi(run(ready, remote, [ADRIAN]), 2, 2);
    s = toOffer(s);
    expect(offers(s)).toEqual([PAD]);
    expect(refused(s, ADRIAN)).toBe(true);
    s = step(s, { type: "access_card", cardId: PAD });
    expect(seen(s, "runner")).toContain("PAD Campaign");
    expect(seen(s, "spectator")).not.toContain("PAD Campaign");
    s = toOffer(step(s, { type: "finish_access" }));
    expect(s.run).toBeNull();
    expect(s.servers[remote]!.root).toEqual([ADRIAN, PAD]);
  });

  it("control: with Adrian Seis unrezzed there is no Psi Game and the Runner accesses both cards (CR 7.4.1a)", () => {
    const { s: ready, remote } = remoteGame();
    const s = run(ready, remote);
    expect(listed(s, "psi_runner_bid")).toBe(false);
    expect(anyOrder(offers(s))).toEqual(anyOrder([ADRIAN, PAD]));
    expect(anyOrder(accessAll(s).cards)).toEqual(anyOrder([ADRIAN, PAD]));
  });

  it("each run has its own Psi Game: after a run with different bids, a second run that turn with matching bids lets the Runner access PAD Campaign and not Adrian Seis, and a third with different bids only Adrian Seis (CR 7.4.2)", () => {
    const { s: ready, remote } = remoteGame();
    let s = accessAll(toOffer(psi(run(ready, remote, [ADRIAN]), 0, 1))).s;
    s = toOffer(psi(run(s, remote), 0, 0));
    expect(offers(s)).toEqual([PAD]);
    const second = accessAll(s);
    expect(second.cards).toEqual([PAD]);
    s = toOffer(psi(run(second.s, remote), 1, 0));
    expect(offers(s)).toEqual([ADRIAN]);
    expect(accessAll(s).cards).toEqual([ADRIAN]);
  });

  it("the restriction lasts for the rest of the run after Adrian Seis is trashed, and is gone in the next run on that server (CR 7.4.2, 9.10.1)", () => {
    const { s: ready, remote } = remoteGame();
    let s = toOffer(psi(run(ready, remote, [ADRIAN]), 0, 2));
    s = accessAndTrash(s, ADRIAN, 2);
    // PAD Campaign was not offered: the run is over.
    expect(s.run).toBeNull();
    expect(s.servers[remote]!.root).toEqual([PAD]);
    s = run(s, remote);
    expect(offers(s)).toEqual([PAD]);
    expect(accessAll(s).cards).toEqual([PAD]);
  });

  it("the restriction does not reach a run on another server in the same turn: the Runner accesses a card from HQ (CR 7.4.2)", () => {
    const { s: ready, remote } = remoteGame();
    let s = accessAll(toOffer(psi(run(ready, remote, [ADRIAN]), 0, 1))).s;
    s = run(s, "hq");
    expect(listed(s, "psi_runner_bid")).toBe(false);
    expect(offers(s)).toEqual([HQ_RANDOM]);
    expect(accessAll(s).cards).toEqual(["hedge-fund-1"]);
  });
});

describe("Adrian Seis in the root of a central server, with an additional-access card (CR 7.4.2, 1.2.2)", () => {
  /** Adrian Seis and Strongbox in the root of `server`; 3 cards in HQ; the matching Interface installed. */
  function centralGame(server: "hq" | "rd"): GameState {
    const rig = server === "hq" ? "hq-interface" : "r-d-interface";
    let s = game(
      ["adrian-seis", "strongbox", "enigma", "rototurret", "wall-of-static"],
      ["quandary", "eli-1-0", "neural-katana"],
      [rig],
    );
    s = corpInstall(s, ADRIAN, { root: server });
    s = corpInstall(s, "strongbox-1", { root: server });
    return runnerTurn(s, `${rig}-1`);
  }

  for (const server of ["hq", "rd"] as const) {
    const zone = server === "hq" ? "HQ" : "R&D";
    const inZone = (s: GameState): string =>
      server === "hq" ? HQ_RANDOM : s.corp.deck[0]!;

    it(`${zone}, bids differ: only Adrian Seis is offered, before and after the Runner accesses it, though they have 2 cards of ${zone} to access; no card there is shown to the Runner (CR 7.4.2, 10.2.2a)`, () => {
      const ready = centralGame(server);
      let s = toOffer(psi(run(ready, server, [ADRIAN]), 2, 0));
      expect(offers(s)).toEqual([ADRIAN]);
      expect(getPublicView(s, "runner").run?.accessCandidates).toHaveLength(1);
      expect(refused(s, inZone(s))).toBe(true);
      expect(refused(s, "strongbox-1")).toBe(true);
      const hq = [...s.corp.hand];
      const rd = [...s.corp.deck];
      const done = accessAll(s);
      expect(done.cards).toEqual([ADRIAN]);
      s = done.s;
      expect(s.run).toBeNull();
      expect(s.corp.hand).toEqual(hq);
      expect(s.corp.deck).toEqual(rd);
      // Adrian Seis is the only one of these cards the Runner may identify.
      const held = JSON.stringify(engineIdView(s, "runner"));
      expect(held).toContain(ADRIAN);
      for (const id of [...hq, ...rd]) expect(held).not.toContain(id);
      expect(seen(s, "runner")).not.toContain("Strongbox");
    });

    it(`${zone}, bids match: Strongbox and 2 cards of ${zone} are accessed, and Adrian Seis is never offered (CR 7.4.2)`, () => {
      const ready = centralGame(server);
      let s = toOffer(psi(run(ready, server, [ADRIAN]), 1, 1));
      const cards: string[] = [];
      while (offers(s).length > 0) {
        expect(offers(s)).not.toContain(ADRIAN);
        expect(refused(s, ADRIAN)).toBe(true);
        // The zone's cards first, Strongbox last.
        const offer = offers(s).find((id) => id !== "strongbox-1");
        const next = access(s, offer ?? "strongbox-1");
        cards.push(next.card);
        s = next.s;
      }
      expect(cards).toHaveLength(3);
      expect(new Set(cards).size).toBe(3);
      expect(cards[2]).toBe("strongbox-1");
      if (server === "rd")
        expect(cards.slice(0, 2)).toEqual(ready.corp.deck.slice(0, 2));
      else
        for (const id of cards.slice(0, 2))
          expect(ready.corp.hand).toContain(id);
      expect(s.run).toBeNull();
    });

    it(`${zone}: after Adrian Seis is trashed in a run with different bids, the next run there gives Strongbox and 2 cards of ${zone} (CR 7.4.2)`, () => {
      const ready = centralGame(server);
      let s = toOffer(psi(run(ready, server, [ADRIAN]), 1, 0));
      s = accessAndTrash(s, ADRIAN, 2);
      expect(s.run).toBeNull();
      s = run(s, server);
      expect(listed(s, "psi_runner_bid")).toBe(false);
      expect(anyOrder(offers(s))).toEqual(anyOrder([inZone(s), "strongbox-1"]));
      const { cards } = accessAll(s);
      expect(cards).toHaveLength(3);
      expect(cards).toContain("strongbox-1");
    });
  }
});

/**
 * `upgrade` in the root of Archives and `cards` facedown in Archives: the
 * Corp installs the upgrade with 5 other cards and `cards` left in HQ, and
 * discards down to 5 as its turn ends.
 */
function discarded(upgrade: string, cards: readonly string[]): GameState {
  let s = game([
    upgrade.slice(0, -2),
    ...Array(5).fill("hedge-fund"),
    ...cards.map((id) => id.slice(0, -2)),
  ]);
  s = runnerTurn(corpInstall(s, upgrade, { root: "archives" }));
  expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([...cards]));
  for (const id of cards) expect(s.cards[id]!.faceup).toBe(false);
  return s;
}

describe("Adrian Seis in the root of Archives (CR 7.4.2, 7.3.2)", () => {
  /** Archives holds 2 facedown cards; Adrian Seis is in its root. */
  const archivesGame = () => discarded(ADRIAN, ["enigma-1", "rototurret-1"]);

  it("bids differ: both facedown cards turn faceup, but only Adrian Seis is offered and accessed (CR 7.4.2, 7.3.2)", () => {
    let s = toOffer(psi(run(archivesGame(), "archives", [ADRIAN]), 0, 1));
    expect(offers(s)).toEqual([ADRIAN]);
    expect(refused(s, "enigma-1")).toBe(true);
    expect(refused(s, "rototurret-1")).toBe(true);
    for (const id of ["enigma-1", "rototurret-1"])
      expect(s.cards[id]!.faceup).toBe(true);
    const done = accessAll(s);
    expect(done.cards).toEqual([ADRIAN]);
    s = done.s;
    expect(s.run).toBeNull();
    expect(s.cards[ADRIAN]!.zone).toBe("server:archives:root");
  });

  it.skip('bids differ and the Runner trashes Adrian Seis: in Archives it is a new object, not "this upgrade", so nothing more is offered (filed, area 11, CR 7.4.5, 1.12.1, 1.12.2, 7.4.2)', () => {
    let s = toOffer(psi(run(archivesGame(), "archives", [ADRIAN]), 0, 1));
    s = accessAndTrash(s, ADRIAN, 2);
    expect(offers(s)).toEqual([]);
    expect(s.run).toBeNull();
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["enigma-1", "rototurret-1", ADRIAN]),
    );
  });

  it("bids match: both cards in Archives are accessed and Adrian Seis is not (CR 7.4.2)", () => {
    const s = toOffer(psi(run(archivesGame(), "archives", [ADRIAN]), 2, 2));
    expect(anyOrder(offers(s))).toEqual(anyOrder(["enigma-1", "rototurret-1"]));
    expect(refused(s, ADRIAN)).toBe(true);
    const done = accessAll(s);
    expect(anyOrder(done.cards)).toEqual(
      anyOrder(["enigma-1", "rototurret-1"]),
    );
    expect(done.s.run).toBeNull();
  });

  it("control: with Adrian Seis unrezzed all 3 cards are accessed (CR 7.4.1a, 7.4.1d)", () => {
    const s = run(archivesGame(), "archives");
    expect(anyOrder(accessAll(s).cards)).toEqual(
      anyOrder([ADRIAN, "enigma-1", "rototurret-1"]),
    );
  });
});

describe("Ash 2X3ZB9CY in the root of Archives (CR 7.4.2, 10.1.5)", () => {
  /** The Runner, with 0 link against Trace[4], runs Archives (1 facedown card) with Ash in its root, up to the first card offered. */
  function ashTraced(): GameState {
    let s = discarded(ASH, ["enigma-1"]);
    s = act(s, { type: "basic_run", serverId: "archives" });
    return walk(s, (x) => !x.run || offers(x).length > 0, { rez: [ASH] });
  }

  it.skip('trashed by the Runner there, Ash is a new object in Archives, not "this object", so it is not offered again (filed, area 11, CR 7.4.5, 10.1.5, 1.12.1, 1.12.2, 7.4.2)', () => {
    let s = ashTraced();
    expect(offers(s)).toEqual([ASH]);
    s = accessAndTrash(s, ASH, 3);
    expect(offers(s)).toEqual([]);
    expect(s.run).toBeNull();
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder(["enigma-1", ASH]));
  });

  it("control: left in the root, Ash is accessed once and nothing else is (CR 7.4.2)", () => {
    const done = accessAll(ashTraced());
    expect(done.cards).toEqual([ASH]);
    expect(done.s.run).toBeNull();
  });
});

describe("a second restriction on the server Adrian Seis is in (CR 7.4.2, 1.2.2)", () => {
  /**
   * Adrian Seis, Ash and PAD Campaign in the root of a remote, both upgrades
   * rezzed during the Runner's run. Ash: "Whenever there is a successful run
   * on this server, Trace[4]. If successful, the Runner cannot access any
   * cards other than Ash 2X3ZB9CY for the remainder of this run." The Runner
   * bids `bids[0]` and the Corp `bids[1]`. The Runner is Sunny Lebeau
   * (2 link); with Access to Globalsec and Reflection they have 4 link, and
   * Ash's trace fails (CR 10.8.4). The Corp puts `first` first.
   */
  function ashAndAdrian(
    first: "adrian" | "ash",
    bids: readonly [number, number],
    ashSucceeds: boolean,
  ): GameState {
    const link = ["access-to-globalsec", "reflection"];
    let s = game(["adrian-seis", "ash-2x3zb9cy", "pad-campaign"], [], link, {
      runnerIdentity: "sunny-lebeau-security-specialist",
    });
    s = corpInstall(s, ADRIAN, "new");
    const remote = serverOf(s, ADRIAN);
    s = corpInstall(s, ASH, { root: remote });
    s = corpInstall(s, PAD, { root: remote });
    s = runnerTurn(s, ...(ashSucceeds ? [] : link.map((id) => `${id}-1`)));
    s = act(s, { type: "basic_run", serverId: remote });
    let ordered = 0;
    s = walk(s, (x) => !x.run || listed(x, "psi_runner_bid"), {
      rez: [ADRIAN, ASH],
      // The Corp orders its two pending abilities (CR 9.2.8d).
      answer: (x) => {
        expect(x.pendingChoice!.chooser).toBe("corp");
        const options = x.pendingChoice!.options;
        expect(options).toHaveLength(2);
        ordered++;
        const title = first === "adrian" ? "Adrian Seis" : "Ash 2X3ZB9CY";
        return options.find((o) => o.label.includes(title))?.id;
      },
    });
    expect(ordered).toBe(1);
    return toOffer(psi(s, ...bids));
  }

  for (const first of ["adrian", "ash"] as const) {
    const order = first === "adrian" ? "Adrian Seis first" : "Ash first";

    it.skip(`${order}: bids differ and Ash's trace succeeds: each prohibits the other, so no card can be accessed, and the run ends (filed, area 11)`, () => {
      const s = ashAndAdrian(first, [0, 1], true);
      expect(offers(s)).toEqual([]);
      expect(s.run).toBeNull();
      expect(s.corp.discardPile).toEqual([]);
      expect(seen(s, "runner")).not.toContain("PAD Campaign");
    });

    it.skipIf(first === "adrian")(
      `${order}: bids match and Ash's trace succeeds: only Ash can be accessed (Adrian Seis first: filed, area 11)`,
      () => {
        const s = ashAndAdrian(first, [1, 1], true);
        expect(offers(s)).toEqual([ASH]);
        expect(accessAll(s).cards).toEqual([ASH]);
      },
    );

    it(`${order}: bids differ and Ash's trace fails: only Adrian Seis can be accessed`, () => {
      const s = ashAndAdrian(first, [0, 1], false);
      expect(offers(s)).toEqual([ADRIAN]);
      expect(accessAll(s).cards).toEqual([ADRIAN]);
    });

    it(`${order}: bids match and Ash's trace fails: Ash and PAD Campaign can be accessed, not Adrian Seis`, () => {
      const s = ashAndAdrian(first, [2, 2], false);
      expect(anyOrder(offers(s))).toEqual(anyOrder([ASH, PAD]));
      expect(anyOrder(accessAll(s).cards)).toEqual(anyOrder([ASH, PAD]));
    });
  }

  /** A rezzed and an unrezzed Adrian Seis and PAD Campaign in the root of a remote (Adrian Seis is unique, so two cannot be rezzed: CR 10.1.1). */
  function rezzedAndUnrezzed(bids: readonly [number, number]): GameState {
    let s = game(["adrian-seis", "adrian-seis", "pad-campaign"]);
    s = corpInstall(s, ADRIAN, "new");
    const remote = serverOf(s, ADRIAN);
    s = corpInstall(s, ADRIAN_2, { root: remote });
    s = corpInstall(s, PAD, { root: remote });
    s = toOffer(psi(run(runnerTurn(s), remote, [ADRIAN]), ...bids));
    expect(s.cards[ADRIAN_2]!.rezzed).toBe(false);
    return s;
  }

  it('bids differ: "this upgrade" is the rezzed Adrian Seis only, so a second, unrezzed copy cannot be accessed (CR 7.4.2)', () => {
    const s = rezzedAndUnrezzed([2, 1]);
    expect(offers(s)).toEqual([ADRIAN]);
    expect(refused(s, ADRIAN_2)).toBe(true);
    expect(accessAll(s).cards).toEqual([ADRIAN]);
  });

  it("bids match: the second, unrezzed copy can be accessed, with PAD Campaign, and the rezzed one cannot (CR 7.4.2)", () => {
    const s = rezzedAndUnrezzed([2, 2]);
    expect(anyOrder(offers(s))).toEqual(anyOrder([ADRIAN_2, PAD]));
    expect(anyOrder(accessAll(s).cards)).toEqual(anyOrder([ADRIAN_2, PAD]));
  });
});
