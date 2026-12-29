/**
 * Official rulings on upgrades, TL-rulings-3c batch upgrade-2 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the expected values come
 * from the CR (v26.03) and the printed text, not from the engine. A pool
 * (credits) is set directly only where how it got there is not what the test
 * is about, and a comment says so.
 */
import { runnerLink } from "../../src/state/keywordsAndCredits/link.js";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { setZone } from "../helpers/setup.js";
import { step, walk } from "../helpers/walk.js";
import { optionIds, pick } from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/** A Corp identity whose one ability (bioroid strength) touches nothing here. */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/**
 * A new game at the Corp's first action. HQ holds exactly `cards.hq`, in that
 * order, and `cards.rd` is what the Corp draws from its second turn on. The
 * Corp's 30 credits are for costs; a test about credits sets its own.
 */
function game(cards: Deal & { hq: readonly string[] }): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: ["hedge-fund", ...(cards.rd ?? []), ...copies("hedge-fund", 12)],
    stack: [...(cards.stack ?? []), ...copies("sure-gamble", 12)],
  });
  const count: Record<string, number> = {};
  setZone(
    s,
    "corp:hq",
    cards.hq.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`),
  );
  s.corp.credits = 30;
  return s;
}

const copies = (id: string, n: number) => Array<string>(n).fill(id);

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const isRezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;
const iceOn = (s: GameState, server: ServerId) => s.servers[server]!.ice;

/** The Corp's next turn; a prompt about its facedown cards in Archives is answered. */
function nextCorpTurn(s: GameState): GameState {
  s = endTurn(s);
  s = walkTurn(s);
  return toCorpAction(s);
}

/** From the Corp's action to the Runner's turn, or a choice as it begins. */
function nextRunnerTurn(s: GameState): GameState {
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return walk(
    s,
    (x) => !!x.pendingChoice || x.timingKey === "runner.takeAction",
  );
}

/** The Runner's turn passes: a credit for each click. */
function walkTurn(s: GameState): GameState {
  for (let i = 0; i < 60 && s.activeSide === "runner"; i++) {
    s = step(
      s,
      legalActions(s).find((a) => a.type === "basic_gain_credit") ??
        legalActions(s).find((a) => a.type === "choose_option") ??
        legalActions(s).find((a) => a.type === "discard_to_hand_size") ?? {
          type: "pass_window",
        },
    );
  }
  s = walk(s, (x) => !!x.pendingChoice || x.timingKey === "corp.takeAction");
  return s.pendingChoice ? pick(s, "continue") : s;
}

const listed = (s: GameState, match: (a: Action) => boolean): boolean =>
  legalActions(s).some(match);

/** Every card the Runner has been shown by a reveal or an expose. */
const shownToRunner = (s: GameState): string[] =>
  getPublicView(s, "runner").reveals.flatMap((r) =>
    r.cards.map((c) => c.defId),
  );

/** A choice other than the one-option question that begins a breach. */
const asks = (s: GameState) =>
  !!s.pendingChoice && optionIds(s).join() !== "breach";

/** Walk the run until a choice, `stop`, or its end; the Corp rezzes `rezIds`. */
const goOn = (
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
  rezIds: readonly string[] = [],
) => walk(s, (x) => !x.run || !!x.done || asks(x) || stop(x), { rez: rezIds });

const run = (s: GameState, serverId: ServerId) =>
  act(s, { type: "basic_run", serverId });

/** The Runner has passed the ice, or its old position, and may jack out. */
const jackOut = (s: GameState) => listed(s, (a) => a.type === "jack_out");

const canAccess = (s: GameState) => listed(s, (a) => a.type === "access_card");

const access = (s: GameState, cardId: string) =>
  step(goOn(s, canAccess), { type: "access_card", cardId });

const trashAccessed = (s: GameState, cardId: string) =>
  step(s, { type: "trash_accessed", cardId });

// ---------------------------------------------------------------------------
// Tranquility Home Grid
// ---------------------------------------------------------------------------

describe("Tranquility Home Grid (CR 9.6.5b, 9.6.5c)", () => {
  const GRID = "tranquility-home-grid-1";
  const PADC = "pad-campaign-1";
  const HAZE = "lotus-haze-1";
  const MAVIRUS = "mavirus-1";

  /** Whether the Corp has just been asked for its 2 credits or 1 card. */
  const gridAsks = (s: GameState) =>
    s.pendingChoice?.sourceId === GRID && s.pendingChoice.chooser === "corp";

  /** Taking the credits gives 2, and drawing gives 1 card, from `s`. */
  function expectGain(s: GameState): GameState {
    expect(gridAsks(s)).toBe(true);
    const paid = pick(s, "credits");
    expect(paid.corp.credits).toBe(s.corp.credits + 2);
    const drew = pick(s, "draw");
    expect(drew.corp.credits).toBe(s.corp.credits);
    expect(drew.corp.hand).toHaveLength(s.corp.hand.length + 1);
    return paid;
  }

  /**
   * A later Corp turn with Lotus Haze scored, the rezzed Grid in remote `a`
   * and an Ice Wall protecting the otherwise empty remote `b`. PAD Campaign
   * has just been installed beside the Grid, for 2 credits.
   */
  function firstInstallInA() {
    let s = game({
      hq: [
        "lotus-haze",
        "tranquility-home-grid",
        "ice-wall",
        "pad-campaign",
        "mavirus",
      ],
    });
    s = nextCorpTurn(installAndScore(s, HAZE));
    s = rez(corpInstall(s, GRID, "new"), GRID);
    s = nextCorpTurn(corpInstall(s, "ice-wall-1", "new"));
    const a = serverOf(s, GRID);
    const b = serverOf(s, "ice-wall-1");
    expect(a).not.toBe(b);
    s = expectGain(corpInstall(s, PADC, { root: a }));
    return { s, a, b };
  }

  it.skip("Tranquility Home Grid: moved to another remote by Lotus Haze after it resolved, it resolves again for the first install in that remote's root (ruling 2; filed, area 10, CR 4.6.6i, 9.3.6g: it does not resolve a second time that turn)", () => {
    const { s: before, b } = firstInstallInA();
    let s = act(before, {
      type: "use_paid_ability",
      cardId: HAZE,
      abilityId: "lotus-haze-move",
    });
    s = pick(s, `pick-upgrade:${GRID}`);
    s = pick(s, `:${b}`);
    expect(s.servers[b]!.root).toEqual([GRID]);
    expect(isRezzed(s, GRID)).toBe(true);
    s = corpInstall(s, MAVIRUS, { root: b });
    expect(anyOrder(s.servers[b]!.root)).toEqual(anyOrder([GRID, MAVIRUS]));
    expectGain(s);
  });

  it("Tranquility Home Grid: control, left where it is, it gives nothing for the second install in that root this turn (ruling 2; CR 9.6.5c)", () => {
    const { s: before, a } = firstInstallInA();
    const s = corpInstall(before, MAVIRUS, { root: a });
    expect(anyOrder(s.servers[a]!.root)).toEqual(
      anyOrder([GRID, PADC, MAVIRUS]),
    );
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("Tranquility Home Grid: installed and rezzed by Restore as the first install of the turn, it does not resolve for its own install (ruling 3; CR 8.5.15, 8.1.2e)", () => {
    // The sixth card in HQ is discarded as the first turn ends.
    let s = game({
      hq: ["restore", ...copies("hedge-fund", 4), "tranquility-home-grid"],
    });
    s = nextCorpTurn(s);
    expect(s.corp.discardPile).toEqual([GRID]);
    const before = s;
    s = pick(play(s, "restore-1"), GRID);
    if (asks(s)) s = pick(s, "new_remote");
    expect(s.servers[serverOf(s, GRID)]!.root).toEqual([GRID]);
    expect(isRezzed(s, GRID)).toBe(true);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(before.corp.credits - 2);
    expect(s.corp.hand).toHaveLength(before.corp.hand.length - 1);
    expect(s.corp.deck).toHaveLength(before.corp.deck.length);
  });

  it("Tranquility Home Grid: control, already rezzed, it gives 2 credits or 1 card for the turn's first install in its root (ruling 3)", () => {
    let s = game({ hq: ["tranquility-home-grid", "pad-campaign"] });
    s = nextCorpTurn(rez(corpInstall(s, GRID, "new"), GRID));
    expectGain(corpInstall(s, PADC, { root: serverOf(s, GRID) }));
  });
});

// ---------------------------------------------------------------------------
// Tucana
// ---------------------------------------------------------------------------

describe("Tucana (CR 8.5.15, 1.16.4b)", () => {
  const ATLAS = "project-atlas-1";

  interface Search {
    /** The ice in R&D that Tucana finds. */
    ice: string;
    /** The Corp's credits as it scores. */
    credits: number;
    /** Ice Wall already protects HQ. */
    iceWall?: boolean;
    deal?: Partial<Deal>;
    /** What the Corp does first on the turn it scores (by default, takes a credit). */
    first?: (s: GameState) => GameState;
  }

  /**
   * Project Atlas is scored from a remote with a rezzed Tucana, and the Corp
   * finds the ice and installs it protecting HQ. The agenda and Tucana were
   * installed two turns before.
   */
  function found({
    ice,
    credits,
    iceWall,
    deal,
    first = (x) => act(x, { type: "basic_gain_credit" }),
  }: Search): GameState {
    let s = game({
      ...deal,
      hq: ["tucana", "project-atlas", "ice-wall"],
      rd: [...copies("hedge-fund", 3), ice],
    });
    const settle419 = (x: GameState) =>
      x.pendingChoice?.chooser === "runner" ? pick(x, "decline") : x;
    s = settle419(corpInstall(s, ATLAS, "new"));
    s = corpInstall(s, "tucana-1", { root: serverOf(s, ATLAS) });
    if (iceWall) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = nextCorpTurn(rez(s, "tucana-1"));
    for (let i = 0; i < 3; i++) s = advance(s, ATLAS);
    s = nextCorpTurn(s);
    s = settle419(first(s));
    s.corp.credits = credits; // the pool is what the rulings are about
    s = pick(score(s, ATLAS), "search");
    s = pick(s, `${ice}-1`);
    return pick(s, "install-dest:hq");
  }

  /** Take `n` of the discount of 3 off the install cost, the rest off the rez cost. */
  const split = (s: GameState, n: number) => pick(s, `split-install:${n}`);

  /** Every way the Corp's open choices can end. */
  function endings(s: GameState): GameState[] {
    if (!s.pendingChoice) return [s];
    expect(s.pendingChoice.chooser).toBe("corp");
    return optionIds(s).flatMap((id) => endings(pick(s, id)));
  }

  /** The ice is on HQ, unrezzed, and the Runner was shown it. */
  function expectShownUnrezzed(s: GameState, ice: string): void {
    expect(iceOn(s, "hq")).toContain(`${ice}-1`);
    expect(isRezzed(s, `${ice}-1`)).toBe(false);
    expect(shownToRunner(s)).toContain(ice);
  }

  it("Tucana: a Corp with 1 credit has to rez the Biawak it found, by forfeiting its only agenda for 10 of the 11 left to pay (ruling 1; CR 1.16.2e, 1.16.4b)", () => {
    const all = endings(split(found({ ice: "biawak", credits: 1 }), 0));
    expect(all.length).toBeGreaterThan(0);
    for (const s of all) {
      expect(iceOn(s, "hq")).toEqual(["biawak-1"]);
      expect(isRezzed(s, "biawak-1")).toBe(true);
      expect(s.corp.scoreArea).toEqual([]);
      expect(s.corp.credits).toBe(0);
    }
  });

  it("Tucana: control, with 0 credits even the forfeit is not enough, so Biawak is shown and left unrezzed and the agenda is kept (ruling 1; CR 1.16.4b, 8.5.13d)", () => {
    const all = endings(split(found({ ice: "biawak", credits: 0 }), 0));
    expect(all.length).toBeGreaterThan(0);
    for (const s of all) {
      expectShownUnrezzed(s, "biawak");
      expect(s.corp.scoreArea).toEqual([ATLAS]);
      expect(s.corp.credits).toBe(0);
    }
  });

  it("Tucana: control, with 11 credits the Corp may pay for Biawak with credits alone and keep the agenda (ruling 1; CR 1.16.2e)", () => {
    const all = endings(split(found({ ice: "biawak", credits: 11 }), 0));
    expect(all.every((s) => isRezzed(s, "biawak-1"))).toBe(true);
    const ways = all.map((s) => [s.corp.scoreArea.length, s.corp.credits]);
    expect(ways).toContainEqual([1, 0]);
    expect(ways).toContainEqual([0, 10]);
  });

  /** Tucana installs Hortum against 419: Amoral Scammer; the Corp has 2 credits, 1 for the rez. */
  const hortumAgainst419 = (first?: Search["first"]) =>
    split(
      found({
        ice: "hortum",
        credits: 2,
        deal: { runnerIdentity: "419-amoral-scammer" },
        first,
      }),
      0,
    );

  it.skip("Tucana: when its install is the Corp's first of the turn, 419: Amoral Scammer may expose the ice while it is still facedown, and only then is it rezzed (ruling 2; filed, area 11, CR 8.5.15, 1.21.4: the ice is already rezzed when the expose is offered)", () => {
    let s = hortumAgainst419();
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(iceOn(s, "hq")).toEqual(["hortum-1"]);
    expect(isRezzed(s, "hortum-1")).toBe(false);
    s = pick(s, "accept");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(isRezzed(s, "hortum-1")).toBe(false);
    expect(shownToRunner(s)).not.toContain("hortum");
    s = pick(s, "expose");
    expect(shownToRunner(s)).toContain("hortum");
    expect(isRezzed(s, "hortum-1")).toBe(true);
    expect(s.corp.credits).toBe(1);
  });

  it("Tucana: control, after another install the same turn 419: Amoral Scammer is not offered, and the ice is rezzed (ruling 2; CR 9.6.5c)", () => {
    const s = hortumAgainst419((x) =>
      corpInstall(x, "ice-wall-1", { ice: "rd" }),
    );
    expect(s.pendingChoice).toBeNull();
    expect(isRezzed(s, "hortum-1")).toBe(true);
    expect(s.corp.credits).toBe(1);
  });

  it("Tucana: a Corp with 0 credits may find and install Pharos, which it shows and leaves unrezzed (ruling 3; CR 8.7.2b, 1.16.4b, 8.5.13d)", () => {
    const s = split(found({ ice: "pharos", credits: 0 }), 0);
    expect(s.pendingChoice).toBeNull();
    expectShownUnrezzed(s, "pharos");
    expect(s.corp.credits).toBe(0);
  });

  it("Tucana: control, a Corp with 4 credits rezzes Pharos for all 4 (ruling 3)", () => {
    const s = split(found({ ice: "pharos", credits: 4 }), 0);
    expect(s.pendingChoice).toBeNull();
    expect(isRezzed(s, "pharos-1")).toBe(true);
    expect(s.corp.credits).toBe(0);
  });

  it("Tucana: a Corp that can pay for the Hortum it found has to rez it (ruling 4; CR 1.16.4b)", () => {
    const all = endings(split(found({ ice: "hortum", credits: 5 }), 0));
    expect(all.length).toBeGreaterThan(0);
    for (const s of all) {
      expect(isRezzed(s, "hortum-1")).toBe(true);
      expect(s.corp.credits).toBe(4);
    }
  });

  it("Tucana: the Corp may refuse the forfeit Archer asks for, and then pays no rez cost, shows Archer and leaves it unrezzed (ruling 4; CR 1.16.4c, 8.5.13d)", () => {
    const start = split(found({ ice: "archer", credits: 5 }), 0);
    const all = endings(start);
    const refused = all.filter((s) => !isRezzed(s, "archer-1"));
    expect(refused.length).toBeGreaterThan(0);
    for (const s of refused) {
      expectShownUnrezzed(s, "archer");
      expect(s.corp.credits).toBe(5);
      expect(s.corp.scoreArea).toEqual([ATLAS]);
    }
    // Control: the Corp accepts the forfeit.
    const paid = all.filter((s) => isRezzed(s, "archer-1"));
    expect(paid.length).toBeGreaterThan(0);
    for (const s of paid) {
      expect(s.corp.credits).toBe(4);
      expect(s.corp.scoreArea).toEqual([]);
    }
  });

  const logjam = (credits: number, off: number, iceWall = true) => {
    const s = split(found({ ice: "logjam", credits, iceWall }), off);
    expect(s.pendingChoice).toBeNull();
    expect(iceOn(s, "hq")[0]).toBe("logjam-1");
    return { left: s.corp.credits, rezzed: isRezzed(s, "logjam-1") };
  };

  it("Tucana: the Corp divides the discount between the install and the rez cost of Logjam, and pays 4 in all rather than 7 (ruling 5; CR 1.16.2f)", () => {
    expect(logjam(4, 1)).toEqual({ left: 0, rezzed: true });
    expect(logjam(4, 0)).toEqual({ left: 0, rezzed: true });
    // With 3 credits the rez is out of reach, which leaves the install cost to see.
    expect(logjam(3, 1)).toEqual({ left: 3, rezzed: false });
    expect(logjam(3, 0)).toEqual({ left: 2, rezzed: false });
  });

  it("Tucana: control, on a server with no ice what the Corp takes off the install cost of 0 is wasted (ruling 5; CR 1.16.2f)", () => {
    expect(logjam(10, 0, false)).toEqual({ left: 7, rezzed: true });
    expect(logjam(10, 1, false)).toEqual({ left: 6, rezzed: true });
    expect(logjam(10, 3, false)).toEqual({ left: 4, rezzed: true });
  });
});

// ---------------------------------------------------------------------------
// Vovô Ozetti
// ---------------------------------------------------------------------------

describe("Vovô Ozetti (CR 9.1.7)", () => {
  const VOVO = "vovo-ozetti-1";
  const PADC = "pad-campaign-1";

  const rezzes = (cardId: string) => (a: Action) =>
    a.type === "rez_asset" && a.cardId === cardId;

  /**
   * The Corp has scored `agendas` copies of Project Atlas (2 points each), and
   * Vovô Ozetti and PAD Campaign are unrezzed in one remote, in a window where
   * the Corp may rez. It has `credits`.
   */
  function window(agendas: 1 | 2, credits: number): GameState {
    let s = game({
      hq: [...copies("project-atlas", agendas), "vovo-ozetti", "pad-campaign"],
    });
    for (let i = 1; i <= agendas; i++) {
      s = installAndScore(s, `project-atlas-${i}`);
    }
    s = nextCorpTurn(s);
    expect(getPublicView(s, "corp").self.scorePoints).toBe(2 * agendas);
    s = corpInstall(s, VOVO, "new");
    s = corpInstall(s, PADC, { root: serverOf(s, VOVO) });
    s.corp.credits = credits; // the pool is what the ruling is about
    return s;
  }

  it("Vovô Ozetti: at threat 4 it does not lower its own rez cost, so a Corp with 0 credits cannot rez it and a Corp with 1 pays it (ruling 1; CR 9.1.7)", () => {
    const broke = window(2, 0);
    expect(listed(broke, rezzes(VOVO))).toBe(false);
    expect(applyAction(broke, { type: "rez_asset", cardId: VOVO }).ok).toBe(
      false,
    );
    const able = window(2, 1);
    expect(listed(able, rezzes(VOVO))).toBe(true);
    const s = rez(able, VOVO);
    expect(isRezzed(s, VOVO)).toBe(true);
    expect(s.corp.credits).toBe(0);
  });

  it("Vovô Ozetti: control, once rezzed at threat 4 it makes PAD Campaign in the same root free to rez; below threat 4 it does not (ruling 1; CR 9.3.6f)", () => {
    let s = rez(window(2, 1), VOVO);
    s = rez(s, PADC);
    expect(isRezzed(s, PADC)).toBe(true);
    expect(s.corp.credits).toBe(0);

    s = rez(window(1, 1), VOVO);
    expect(isRezzed(s, VOVO)).toBe(true);
    expect(listed(s, rezzes(PADC))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Yakov Erikovich Avdakov
// ---------------------------------------------------------------------------

describe("Yakov Erikovich Avdakov (CR 10.3.1d, 9.1.8g)", () => {
  const YAKOV = "yakov-erikovich-avdakov-1";
  const YAKOV2 = "yakov-erikovich-avdakov-2";
  const PADC = "pad-campaign-1";

  it("Yakov Erikovich Avdakov: rezzing a second copy loses the first to the uniqueness rule, which counts as no player trashing it, so the Corp pays only the 2 to rez (ruling 1; CR 10.1.1, 10.3.1d)", () => {
    let s = game({ hq: copies("yakov-erikovich-avdakov", 2) });
    s = rez(corpInstall(s, YAKOV, "new"), YAKOV);
    const remote = serverOf(s, YAKOV);
    s = corpInstall(s, YAKOV2, { root: remote });
    expect(anyOrder(s.servers[remote]!.root)).toEqual(
      anyOrder([YAKOV, YAKOV2]),
    );
    const { credits } = s.corp;
    s = rez(s, YAKOV2);
    expect(s.corp.discardPile).toEqual([YAKOV]);
    expect(s.servers[remote]!.root).toEqual([YAKOV2]);
    expect(isRezzed(s, YAKOV2)).toBe(true);
    expect(s.corp.credits).toBe(credits - 2);
  });

  /** The Runner breaches a remote with the rezzed Yakov and PAD Campaign, with 10 credits. */
  function breach(): GameState {
    let s = game({ hq: ["yakov-erikovich-avdakov", "pad-campaign"] });
    s = rez(corpInstall(s, YAKOV, "new"), YAKOV);
    const remote = serverOf(s, YAKOV);
    s = endTurn(corpInstall(s, PADC, { root: remote }));
    s.runner.credits = 10; // pool for the trash costs of 2 and 4
    return goOn(run(s, remote), canAccess);
  }

  /** The Corp's credit gain as the Runner accesses and trashes `cardId`. */
  function trash(s: GameState, cardId: string) {
    const { credits } = s.corp;
    const paid = s.runner.credits;
    s = trashAccessed(access(s, cardId), cardId);
    expect(zone(s, cardId)).toBe("corp:archives");
    expect(paid - s.runner.credits).toBe(cardId === YAKOV ? 2 : 4);
    return { s, gain: s.corp.credits - credits };
  }

  it("Yakov Erikovich Avdakov: control, trashed by the Runner on access it gives the Corp 2 credits (ruling 1; CR 9.1.8g)", () => {
    expect(trash(breach(), YAKOV).gain).toBe(2);
  });

  it("Yakov Erikovich Avdakov: trashed first, it pays for itself but not for the PAD Campaign trashed after it in the same breach (ruling 2; CR 9.12.5a)", () => {
    const first = trash(breach(), YAKOV);
    expect(first.gain).toBe(2);
    expect(trash(first.s, PADC).gain).toBe(0);
  });

  it("Yakov Erikovich Avdakov: control, trashed after PAD Campaign it pays 2 credits for each (ruling 2)", () => {
    const first = trash(breach(), PADC);
    expect(first.gain).toBe(2);
    expect(trash(first.s, YAKOV).gain).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// ZATO City Grid
// ---------------------------------------------------------------------------

describe("ZATO City Grid (CR 6.2.7c, 8.5.10, 9.1.4)", () => {
  const ZATO = "zato-city-grid-1";

  const zatoAsks = (s: GameState) =>
    s.pendingChoice?.sourceId === ZATO && s.pendingChoice.chooser === "corp";

  interface Setup {
    /** Ice from HQ protecting the remote, innermost first. */
    ice: readonly string[];
    /** More cards in HQ. */
    hq?: readonly string[];
    deal?: Partial<Deal>;
    /** The rest of the setup, from the Corp's action to the Runner's. */
    then?: (s: GameState, remote: ServerId) => GameState;
  }

  /**
   * A remote with a rezzed ZATO City Grid and the given ice, at the Runner's
   * action. The Runner's 20 credits are for installs.
   */
  function ready({ ice, hq = [], deal, then }: Setup) {
    let s = game({ ...deal, hq: ["zato-city-grid", ...ice, ...hq] });
    s = rez(corpInstall(s, ZATO, "new"), ZATO);
    const remote = serverOf(s, ZATO);
    for (const id of ice) {
      if (s.corp.clicks === 0) s = nextCorpTurn(s);
      s = corpInstall(s, `${id}-1`, { ice: remote });
    }
    s = then ? then(s, remote) : s;
    s = toRunnerAction(s);
    s.runner.credits = 20;
    return { s, remote };
  }

  /** Run `remote` until ZATO City Grid asks at the encounter with `iceId`, rezzed on approach. */
  function encounter(s: GameState, remote: ServerId, iceId: string): GameState {
    s = goOn(run(s, remote), undefined, [iceId]);
    // A choice as the ice is rezzed (Wave's search) is declined.
    if (asks(s) && !zatoAsks(s)) s = goOn(pick(s, "decline"));
    expect(zatoAsks(s)).toBe(true);
    expect(isRezzed(s, iceId)).toBe(true);
    expect(iceOn(s, remote)).toContain(iceId);
    return s;
  }

  /** The Corp trashes the encountered ice to resolve its subroutine at `index`. */
  function trashFor(s: GameState, iceId: string, index: number): GameState {
    const next = pick(s, `zato:${index}`);
    expect(zone(next, iceId)).toBe("corp:archives");
    return next;
  }

  const keepIce = (s: GameState) => pick(s, "decline");

  /**
   * Play on, answering each choice with the first of `answers` it offers, and
   * choosing a program to trash the same way.
   */
  function finish(
    s: GameState,
    answers: readonly string[] = [],
    stop: (s: GameState) => boolean = canAccess,
    rezIds: readonly string[] = [],
  ): GameState {
    const trashes = (x: GameState) =>
      legalActions(x).filter((a) => a.type === "choose_trash_program");
    for (let i = 0; i < 20; i++) {
      s = goOn(s, (x) => stop(x) || trashes(x).length > 0, rezIds);
      const program = trashes(s).find((a) => answers.includes(a.cardId));
      if (program) {
        s = step(s, program);
        continue;
      }
      if (!asks(s)) return s;
      const ids = optionIds(s);
      const answer = answers
        .map((a) => ids.find((id) => id.includes(a)))
        .find(Boolean);
      if (!answer) throw new Error(`answer one of ${ids.join(", ")}`);
      s = pick(s, answer);
    }
    throw new Error("finish: too many choices");
  }

  // -- ruling 1 -------------------------------------------------------------

  /** The Runner encounters Enigma, with Ice Wall behind it and Wraparound in R&D. */
  function obEncounter() {
    const { s, remote } = ready({
      ice: ["ice-wall", "enigma"],
      deal: {
        corpIdentity: "ob-superheavy-logistics-extract-export-excel",
        rd: [...copies("hedge-fund", 2), "wraparound"],
      },
    });
    return { s: encounter(s, remote, "enigma-1"), remote };
  }

  /** Ob Superheavy Logistics installs and rezzes Wraparound on the remote. */
  function obInstalls(s: GameState, remote: ServerId): GameState {
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(pick(s, "search"), "wraparound-1");
    return pick(s, `install-dest:${remote}`);
  }

  it("ZATO City Grid: Wraparound installed by Ob Superheavy Logistics as Enigma is trashed is outward from the Runner, who stays in Enigma's old position, may jack out, and goes on to Ice Wall (ruling 1; outdated: CR 6.2.4)", () => {
    const { s: before, remote } = obEncounter();
    let s = trashFor(before, "enigma-1", 0);
    expect(s.run).not.toBeNull();
    s = obInstalls(s, remote);
    expect(iceOn(s, remote)).toEqual(["wraparound-1", "ice-wall-1"]);
    expect(isRezzed(s, "wraparound-1")).toBe(true);
    expect(s.runner.clicks).toBe(before.runner.clicks - 1);
    // The old position is passed: the Runner may jack out before Ice Wall.
    expect(listed(s, (a) => a.type === "jack_out")).toBe(true);
    expect(isRezzed(s, "ice-wall-1")).toBe(false);
    const out = step(s, { type: "jack_out" });
    expect(goOn(out).run).toBeNull();
    // The next ice met is Ice Wall, the one the Corp can now trash.
    s = goOn(s, undefined, ["ice-wall-1"]);
    expect(zatoAsks(s)).toBe(true);
    expect(isRezzed(s, "ice-wall-1")).toBe(true);
    s = trashFor(s, "ice-wall-1", 0);
    expect(iceOn(s, remote)).toEqual(["wraparound-1"]);
  });

  it("ZATO City Grid: control, on the next run at that server the Runner meets Wraparound first (ruling 1; CR 6.2.6a)", () => {
    const { s: before, remote } = obEncounter();
    let s = obInstalls(trashFor(before, "enigma-1", 0), remote);
    s = goOn(step(s, { type: "jack_out" }));
    expect(s.run).toBeNull();
    s = goOn(run(toRunnerAction(s), remote));
    expect(zatoAsks(s)).toBe(true);
    s = trashFor(s, "wraparound-1", 0);
    expect(iceOn(s, remote)).toEqual(["ice-wall-1"]);
    expect(isRezzed(s, "ice-wall-1")).toBe(false);
  });

  // -- ruling 2 -------------------------------------------------------------

  /** The Runner, with 0 link, encounters Surveyor, the outermost of 3 ice. */
  function atSurveyor(): GameState {
    const { s, remote } = ready({ ice: ["ice-wall", "enigma", "surveyor"] });
    expect(runnerLink(s)).toBe(0);
    return encounter(s, remote, "surveyor-1");
  }

  it("ZATO City Grid: Surveyor trashed for its tag subroutine traces at 0, so against 0 link it fails and gives no tags (ruling 2; CR 9.12.2e)", () => {
    const s = finish(trashFor(atSurveyor(), "surveyor-1", 0), [], jackOut);
    expect(jackOut(s)).toBe(true);
    expect(s.runner.tags).toBe(0);
  });

  it("ZATO City Grid: control, Surveyor kept and unbroken traces at 6 and gives 2 tags (ruling 2; CR 9.12.2e)", () => {
    const s = finish(keepIce(atSurveyor()), []);
    expect(s.runner.tags).toBe(2);
    expect(s.run).toBeNull();
  });

  /** NEXT Bronze is rezzed on HQ, and the Runner encounters NEXT Sapphire. */
  function atSapphire(): GameState {
    const { s, remote } = ready({
      ice: ["next-sapphire"],
      hq: ["next-bronze"],
      then: (x) => corpInstall(x, "next-bronze-1", { ice: "hq" }),
    });
    const next = goOn(run(s, "hq"), undefined, ["next-bronze-1"]);
    expect(next.run).toBeNull();
    expect(isRezzed(next, "next-bronze-1")).toBe(true);
    return encounter(toRunnerAction(next), remote, "next-sapphire-1");
  }

  /** The Corp takes the largest draw NEXT Sapphire offers. */
  function drawMost(s: GameState): GameState {
    const draws = optionIds(s).filter((id) => id.startsWith("sapphire-draw:"));
    expect(draws.length).toBeGreaterThan(0);
    return pick(s, draws.sort().at(-1)!);
  }

  it.skip("ZATO City Grid: NEXT Sapphire trashed for its draw subroutine draws nothing, though NEXT Bronze is rezzed (ruling 2; filed, area 11, CR 9.12.2e: X counts the rezzed NEXT Bronze and 1 card is drawn)", () => {
    const at = atSapphire();
    let s = trashFor(at, "next-sapphire-1", 0);
    if (asks(s)) s = drawMost(s);
    s = goOn(s, jackOut);
    expect(jackOut(s)).toBe(true);
    expect(s.corp.hand).toHaveLength(at.corp.hand.length);
    expect(s.corp.deck).toHaveLength(at.corp.deck.length);
  });

  it("ZATO City Grid: control, NEXT Sapphire kept beside a rezzed NEXT Bronze draws up to 2 cards (ruling 2; CR 9.12.2e)", () => {
    const at = atSapphire();
    const s = drawMost(goOn(keepIce(at)));
    expect(s.corp.hand).toHaveLength(at.corp.hand.length + 2);
  });

  // -- ruling 3 -------------------------------------------------------------

  /** One Wave is rezzed on HQ, and the Runner encounters the other. */
  function atWave(): GameState {
    const { s, remote } = ready({
      ice: ["wave"],
      hq: ["wave"],
      then: (x) => corpInstall(x, "wave-2", { ice: "hq" }),
    });
    const next = finish(run(s, "hq"), ["decline"], () => false, ["wave-2"]);
    expect(next.run).toBeNull();
    expect(isRezzed(next, "wave-2")).toBe(true);
    return encounter(toRunnerAction(next), remote, "wave-1");
  }

  it("ZATO City Grid: Wave trashed for its subroutine does not count itself, so the Corp gains 1 credit for the other rezzed Wave (ruling 3; CR 8.1.1, 10.3.4)", () => {
    const at = atWave();
    const s = goOn(trashFor(at, "wave-1", 0), jackOut);
    expect(jackOut(s)).toBe(true);
    expect(s.corp.credits).toBe(at.corp.credits + 1);
  });

  it("ZATO City Grid: control, Wave kept counts itself, and the Corp gains 2 credits (ruling 3; CR 8.1.1)", () => {
    const at = atWave();
    const s = goOn(keepIce(at), jackOut);
    expect(jackOut(s)).toBe(true);
    expect(s.corp.credits).toBe(at.corp.credits + 2);
  });

  // -- ruling 4 -------------------------------------------------------------

  function atMeridian(): GameState {
    const { s, remote } = ready({ ice: ["meridian"] });
    return encounter(s, remote, "meridian-1");
  }

  it.skip("ZATO City Grid: Meridian trashed for its subroutine stays in Archives whatever the Runner answers, and the Corp gains 4 credits and ends the run (ruling 4; filed, area 11, CR 1.12.1, 1.12.2: the Runner can still add it to their score area from Archives)", () => {
    const at = atMeridian();
    const trashed = goOn(trashFor(at, "meridian-1", 0), jackOut);
    const ends = asks(trashed)
      ? optionIds(trashed).map((id) => goOn(pick(trashed, id), jackOut))
      : [trashed];
    expect(ends.length).toBeGreaterThan(0);
    for (const s of ends) {
      expect(zone(s, "meridian-1")).toBe("corp:archives");
      expect(s.runner.scoreArea).toEqual([]);
      expect(s.corp.credits).toBe(at.corp.credits + 4);
      expect(s.run).toBeNull();
    }
  });

  it("ZATO City Grid: control, the Runner may take the kept Meridian as an agenda worth -1 point, and then the Corp gains nothing and the run goes on (ruling 4; CR 9.1.4)", () => {
    const at = atMeridian();
    const asked = goOn(keepIce(at));
    expect(asked.pendingChoice?.chooser).toBe("runner");
    const s = goOn(pick(asked, "take-neg1"), canAccess);
    expect(s.runner.scoreArea).toEqual(["meridian-1"]);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(-1);
    expect(s.corp.credits).toBe(at.corp.credits);
    expect(canAccess(s)).toBe(true);
  });

  // -- ruling 5 -------------------------------------------------------------

  /** Tsakhia named the remote as this turn began, and the Runner meets Enigma there. */
  function atEnigmaWithTsakhia(): GameState {
    const TSAKHIA = "tsakhia-bankhar-gantulga-1";
    let s = game({
      hq: ["zato-city-grid", "enigma"],
      grip: ["tsakhia-bankhar-gantulga", ...copies("sure-gamble", 3)],
    });
    s = rez(corpInstall(s, ZATO, "new"), ZATO);
    const remote = serverOf(s, ZATO);
    s = endTurn(corpInstall(s, "enigma-1", { ice: remote }));
    s.runner.credits = 20; // pool for the install
    s = nextRunnerTurn(nextCorpTurn(runnerInstall(s, TSAKHIA)));
    expect(s.pendingChoice?.sourceId).toBe(TSAKHIA);
    s = toRunnerAction(pick(s, `server:${remote}`));
    return encounter(s, remote, "enigma-1");
  }

  it('ZATO City Grid: Enigma trashed to end the run is no longer encountered, so Tsakhia "Bankhar" Gantulga replaces nothing: the run ends with no net damage (ruling 5; CR 6.2.7c, 8.5.10, 9.9.8b)', () => {
    const at = atEnigmaWithTsakhia();
    const s = goOn(trashFor(at, "enigma-1", 1), jackOut);
    expect(s.run).toBeNull();
    expect(s.runner.hand).toHaveLength(at.runner.hand.length);
  });

  it("ZATO City Grid: control, with Enigma kept each of its 2 subroutines does 1 net damage instead, and the run goes on (ruling 5; CR 9.9.8b)", () => {
    const at = atEnigmaWithTsakhia();
    const s = goOn(keepIce(at), jackOut);
    expect(jackOut(s)).toBe(true);
    expect(s.runner.hand).toHaveLength(at.runner.hand.length - 2);
  });

  // -- ruling 6 -------------------------------------------------------------

  it("ZATO City Grid: Envelopment trashed for an End the run subroutine its counters gave it still ends the run (ruling 6; CR 1.15.4)", () => {
    const { s: at, remote } = ready({ ice: ["envelopment"] });
    let s = encounter(at, remote, "envelopment-1");
    expect(s.cards["envelopment-1"]!.powerCounters).toBe(4);
    expect(optionIds(s)).toHaveLength(6); // 4 granted, 1 printed, decline
    s = goOn(trashFor(s, "envelopment-1", 0), jackOut);
    expect(s.run).toBeNull();
  });

  it("ZATO City Grid: control, with no counters left on Envelopment only the subroutine that trashes it can be chosen, and the run goes on (ruling 6; CR 1.15.4)", () => {
    const { s: at, remote } = ready({ ice: ["envelopment"] });
    let s = goOn(keepIce(encounter(at, remote, "envelopment-1")));
    expect(s.run).toBeNull();
    expect(isRezzed(s, "envelopment-1")).toBe(true);
    // Each of the next 4 Corp turns removes a counter as it begins.
    for (let i = 0; i < 4; i++) s = nextCorpTurn(toRunnerAction(s));
    s = goOn(run(endTurn(s), remote));
    expect(s.cards["envelopment-1"]!.powerCounters ?? 0).toBe(0);
    expect(zatoAsks(s)).toBe(true);
    expect(optionIds(s)).toHaveLength(2);
    s = goOn(trashFor(s, "envelopment-1", 0), jackOut);
    expect(jackOut(s)).toBe(true);
  });

  // -- ruling 7 -------------------------------------------------------------

  /** Colossus has 3 advancement counters; the Runner has 2 programs and a resource. */
  function atColossus(): GameState {
    const { s, remote } = ready({
      ice: ["colossus"],
      deal: { grip: [...copies("corroder", 2), "daily-casts"] },
      then: (x) => {
        for (let i = 0; i < 3; i++) {
          if (x.corp.clicks === 0) x = nextCorpTurn(x);
          x = advance(x, "colossus-1");
        }
        return x;
      },
    });
    let next = s;
    for (const id of ["corroder-1", "corroder-2", "daily-casts-1"]) {
      next = runnerInstall(next, id);
    }
    next = encounter(next, remote, "colossus-1");
    expect(next.cards["colossus-1"]!.advancementCounters).toBe(3);
    expect(next.runner.tags).toBe(0);
    return next;
  }

  const installed = (s: GameState) =>
    ["corroder-1", "corroder-2", "daily-casts-1"].filter(
      (id) => zone(s, id) !== "runner:heap",
    );

  it.skip("ZATO City Grid: Colossus trashed with 3 advancement counters has none as its first subroutine resolves, so it gives 1 tag (ruling 7; filed, area 12, CR 10.3.1g, 10.3.4: the subroutine still counts the 3 counters and gives 2 tags)", () => {
    const s = goOn(trashFor(atColossus(), "colossus-1", 0), jackOut);
    expect(jackOut(s)).toBe(true);
    expect(s.runner.tags).toBe(1);
  });

  it.skip("ZATO City Grid: Colossus trashed with 3 advancement counters for its second subroutine trashes 1 program and no resource (ruling 7; filed, area 12, CR 10.3.1g, 10.3.4: the subroutine still counts the 3 counters and a resource is trashed too)", () => {
    const s = finish(
      trashFor(atColossus(), "colossus-1", 1),
      ["corroder-1", "daily-casts-1"],
      jackOut,
    );
    expect(jackOut(s)).toBe(true);
    expect(installed(s)).toEqual(["corroder-2", "daily-casts-1"]);
  });

  it("ZATO City Grid: control, Colossus kept with 3 advancement counters gives 2 tags and trashes a program and a resource (ruling 7)", () => {
    const s = finish(
      keepIce(atColossus()),
      ["corroder-1", "daily-casts-1"],
      jackOut,
    );
    expect(s.runner.tags).toBe(2);
    expect(installed(s)).toEqual(["corroder-2"]);
  });

  // -- ruling 8 -------------------------------------------------------------

  /**
   * Chief Slee is rezzed in another remote, and the Runner encounters
   * Masvingo, advanced `advances` times; its rez adds 1 counter.
   */
  function atMasvingo(advances: number): GameState {
    const { s, remote } = ready({
      ice: ["masvingo"],
      hq: ["chief-slee"],
      then: (x) => {
        x = rez(corpInstall(x, "chief-slee-1", "new"), "chief-slee-1");
        for (let i = 0; i < advances; i++) {
          if (x.corp.clicks === 0) x = nextCorpTurn(x);
          x = advance(x, "masvingo-1");
        }
        return x;
      },
    });
    const at = encounter(s, remote, "masvingo-1");
    expect(at.cards["masvingo-1"]!.advancementCounters).toBe(advances + 1);
    expect(sleeCounters(at)).toBe(0);
    return at;
  }

  const sleeCounters = (s: GameState) =>
    s.cards["chief-slee-1"]!.powerCounters ?? 0;

  it("ZATO City Grid: Masvingo trashed with 5 unbroken subroutines puts 5 power counters on Chief Slee, and the chosen one ends the run (ruling 8; CR 8.5.10, 9.8.4c)", () => {
    const s = goOn(trashFor(atMasvingo(4), "masvingo-1", 0), jackOut);
    expect(s.run).toBeNull();
    expect(sleeCounters(s)).toBe(5);
  });

  it("ZATO City Grid: control, Masvingo trashed with 2 unbroken subroutines puts 2 power counters on Chief Slee (ruling 8)", () => {
    const s = goOn(trashFor(atMasvingo(1), "masvingo-1", 0), jackOut);
    expect(s.run).toBeNull();
    expect(sleeCounters(s)).toBe(2);
  });

  // -- ruling 9 -------------------------------------------------------------

  /** The Runner has 5 cards in the grip and encounters Anansi. */
  function atAnansi(): GameState {
    const { s, remote } = ready({
      ice: ["anansi"],
      deal: { grip: copies("sure-gamble", 5) },
    });
    setZone(
      s,
      "runner:grip",
      [1, 2, 3, 4, 5].map((n) => `sure-gamble-${n}`),
    );
    // Nothing to look at: Anansi's first subroutine is not what is tested.
    setZone(s, "corp:rd", []);
    return encounter(s, remote, "anansi-1");
  }

  it("ZATO City Grid: Anansi trashed for its net damage subroutine is inactive as the encounter ends, so the Runner takes 1 net damage and not 3 more (ruling 9; CR 8.5.10, 9.6.5b, 9.1.8g)", () => {
    const s = goOn(trashFor(atAnansi(), "anansi-1", 2), jackOut);
    expect(jackOut(s)).toBe(true);
    expect(s.runner.hand).toHaveLength(4);
  });

  it("ZATO City Grid: control, Anansi kept and unbroken does 1 net damage, then 3 more as the encounter ends (ruling 9; CR 9.6.5b)", () => {
    // Both players decline to draw.
    const s = finish(keepIce(atAnansi()), ["decline"], jackOut);
    expect(jackOut(s)).toBe(true);
    expect(s.runner.hand).toHaveLength(1);
  });
});
