/**
 * TL-survivors-3a, topic ice-install-by-ability: ice installed by a card's
 * ability instead of the install action. What may be chosen, where it may go,
 * its place in the row, what it costs, and where the run goes next. Expected
 * values come from the printed texts and CR 6.2, 8.5 and 9.1.6.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { legalActions } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

const choose = (s: GameState, optionId: string) =>
  must(s, { type: "choose_option", optionId });

const offered = (s: GameState) =>
  anyOrder(s.pendingChoice?.options.map((o) => o.id));

/** The option ids of "choose one of these cards, or none". */
const cardsOrNone = (...ids: string[]) =>
  anyOrder([...ids.map((id) => `choose-card:${id}`), "choose-cards-done"]);

/** Each server's plain destination and the same one with cards trashed first (CR 8.5.6b). */
const plainDestinations = (s: GameState) =>
  offered(s)?.filter((id) => !id.startsWith("install-dest-trash:"));

/**
 * A game whose pools let the Corp make the installs a test needs in one turn:
 * how the Corp came by the credits and clicks is not what is tested.
 */
function richGame(deal: Deal): GameState {
  const s = newGame(deal);
  s.corp.credits = 40;
  s.corp.clicks = 20;
  return s;
}

/** Install `ice` on `server` so the last one named is outermost (CR 8.5.2d). */
function protect(s: GameState, server: ServerId, ...ice: string[]): GameState {
  for (const id of ice) s = corpInstall(s, id, { ice: server });
  return s;
}

/** The ice is at `index` of the row, unrezzed, and the Runner does not see what it is. */
function expectFacedownAt(
  s: GameState,
  server: ServerId,
  index: number,
  id: string,
): void {
  expect(s.servers[server]!.ice[index]).toBe(id);
  expect(s.cards[id]!.rezzed).toBe(false);
  const shown = engineIdView(s, "runner").servers.find((x) => x.id === server)!;
  expect(shown.ice[index]).toMatchObject({ title: null, rezzed: false });
}

/** Play on until the Runner approaches ice, and return its id (CR 6.9.2). */
function nextApproached(s: GameState): { s: GameState; ice: string } {
  s = drive(s, (x) => x.run?.phase === "approach_ice");
  const run = s.run!;
  return { s, ice: s.servers[run.attackedServerId]!.ice[run.position!]! };
}

const runnerChoice = (s: GameState) => engineIdView(s, "runner").pendingChoice;

describe("Minelayer: install ice from HQ protecting this server, ignoring the install cost (CR 8.5.2d, 8.5.11a, 1.16.5a)", () => {
  /** HQ protected by Minelayer, Palisade, Ice Wall (outermost first); the Runner's encounter with Minelayer has reached its subroutine. */
  function atSubroutine(hq: string[]): GameState {
    let s = richGame({ hq: ["ice-wall", "palisade", "minelayer", ...hq] });
    s = protect(s, "hq", "ice-wall-1", "palisade-1", "minelayer-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["minelayer-1"] });
    // The Corp's pool: with no credits, only a free install can happen.
    s.corp.credits = 0;
    return passRun(s);
  }

  it("the Corp is offered only the ice in HQ, and only HQ to protect with it (CR 8.5.2a)", () => {
    let s = atSubroutine(["vanilla", "enigma", "pad-campaign", "hedge-fund"]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).toEqual(cardsOrNone("vanilla-1", "enigma-1"));
    s = choose(s, "choose-card:vanilla-1");
    expect(offered(s)).toEqual(
      anyOrder(["install-dest:hq", "install-dest-trash:hq"]),
    );
  });

  it("with 3 ice already there and no credits, the ice is installed facedown in the outermost position; the Runner goes on to the next ice inward, not the new one (CR 8.5.11a, 6.2.6a)", () => {
    let s = atSubroutine(["vanilla", "hedge-fund"]);
    const before = snapshot(s);
    s = choose(s, "choose-card:vanilla-1");
    s = choose(s, "install-dest:hq");
    expectStateDelta(before, s, {
      "corp.hand": {
        to: before.corp.hand.filter((id) => id !== "vanilla-1"),
      },
      "servers.hq.ice": {
        from: ["minelayer-1", "palisade-1", "ice-wall-1"],
        to: ["vanilla-1", "minelayer-1", "palisade-1", "ice-wall-1"],
      },
    });
    expectFacedownAt(s, "hq", 0, "vanilla-1");
    expect(s.corp.credits).toBe(0);
    expect(s.corp.discardPile).toEqual([]);
    const next = nextApproached(s);
    expect(next.ice).toBe("palisade-1");
    expect(nextApproached(passFrom(next.s)).ice).toBe("ice-wall-1");
  });

  it("the Corp may trash ice protecting HQ first; unrezzed Ice Wall goes to Archives facedown (CR 8.5.6b, 8.5.7)", () => {
    let s = atSubroutine(["vanilla"]);
    s = choose(s, "choose-card:vanilla-1");
    s = choose(s, "install-dest-trash:hq");
    s = choose(s, "choose-card:ice-wall-1");
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(s.servers.hq!.ice).toEqual([
      "vanilla-1",
      "minelayer-1",
      "palisade-1",
    ]);
    expect(s.corp.discardPile).toEqual(["ice-wall-1"]);
    expect(s.cards["ice-wall-1"]!.faceup).toBe(false);
    expect(s.corp.credits).toBe(0);
  });

  it("the Corp may decline: nothing is installed and the run goes on to Palisade (CR 9.6.9c)", () => {
    let s = atSubroutine(["vanilla"]);
    const hand = [...s.corp.hand];
    s = choose(s, "choose-cards-done");
    expect(s.corp.hand).toEqual(hand);
    expect(s.servers.hq!.ice).toEqual([
      "minelayer-1",
      "palisade-1",
      "ice-wall-1",
    ]);
    expect(nextApproached(s).ice).toBe("palisade-1");
  });

  it("with no ice in HQ nothing is installed and the run goes on; the Runner sees the same choice as when HQ holds ice (CR 1.2.4, 10.2.2a, 10.2.2b)", () => {
    const withIce = atSubroutine(["vanilla", "hedge-fund"]);
    let s = atSubroutine(["pad-campaign", "hedge-fund"]);
    expect(offered(s)).toEqual(cardsOrNone());
    expect(runnerChoice(withIce)).not.toBeNull();
    expect(runnerChoice(s)).toEqual(runnerChoice(withIce));
    s = choose(s, "choose-cards-done");
    expect(s.servers.hq!.ice).toHaveLength(3);
    expect(nextApproached(s).ice).toBe("palisade-1");
  });
});

/** From the approach of unrezzed ice: pass it, so the Runner moves on (CR 6.9.2c). */
function passFrom(s: GameState): GameState {
  const at = s.run!.position;
  return drive(s, (x) => x.run?.position !== at);
}

describe("Bloom: ice on another server, and ice directly inward from Bloom, ignoring all costs (CR 6.2.2c, 4.6.6j)", () => {
  /** HQ: Enigma, Bloom, Ice Wall (outermost first). R&D has Palisade and Wall of Static; PAD Campaign is in a remote. Bloom's first subroutine is resolving. */
  function atFirst(hq: string[]): GameState {
    let s = richGame({
      hq: [
        "ice-wall",
        "bloom",
        "enigma",
        "palisade",
        "wall-of-static",
        "pad-campaign",
        ...hq,
      ],
    });
    s = protect(s, "hq", "ice-wall-1", "bloom-1", "enigma-1");
    s = protect(s, "rd", "palisade-1", "wall-of-static-1");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = startRun(s, "hq", "encounter_ice", 1, { rez: ["bloom-1"] });
    // The Corp's pool: with no credits, only a free install can happen.
    s.corp.credits = 0;
    return passRun(s);
  }

  it("the first subroutine offers every server but the attacked one, and a new remote (CR 8.5.2a)", () => {
    let s = atFirst(["vanilla", "hedge-fund"]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).toEqual(cardsOrNone("vanilla-1"));
    s = choose(s, "choose-card:vanilla-1");
    expect(plainDestinations(s)).toEqual(
      anyOrder([
        "install-dest:rd",
        "install-dest:archives",
        "install-dest:remote-1",
        "install-dest:__new_remote__",
      ]),
    );
    expect(offered(s)).not.toContain("install-dest-trash:hq");
  });

  it("with no credits, ice goes outermost on R&D over 2 ice, and the second subroutine puts ice between Bloom and Ice Wall, where the Runner approaches it next (CR 8.5.2d, 6.2.6b)", () => {
    let s = atFirst(["vanilla", "enigma"]);
    s = choose(s, "choose-card:vanilla-1");
    s = choose(s, "install-dest:rd");
    expect(s.servers.rd!.ice).toEqual([
      "vanilla-1",
      "wall-of-static-1",
      "palisade-1",
    ]);
    expectFacedownAt(s, "rd", 0, "vanilla-1");
    expect(offered(s)).toEqual(cardsOrNone("enigma-2"));
    s = choose(s, "choose-card:enigma-2");
    expect(plainDestinations(s)).toEqual(["install-dest:hq"]);
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq!.ice).toEqual([
      "enigma-1",
      "bloom-1",
      "enigma-2",
      "ice-wall-1",
    ]);
    expectFacedownAt(s, "hq", 2, "enigma-2");
    expect(s.corp.credits).toBe(0);
    const next = nextApproached(s);
    expect(next.ice).toBe("enigma-2");
    expect(nextApproached(passFrom(next.s)).ice).toBe("ice-wall-1");
  });

  it("ignoring the install cost does not rez the new ice: as the Runner approaches Enigma the Corp may rez it for 3, and may not with 2 (CR 8.5.2, 6.9.2b)", () => {
    let s = atFirst(["enigma"]);
    s = choose(s, "choose-cards-done");
    s = choose(s, "choose-card:enigma-2");
    s = choose(s, "install-dest:hq");
    const rezListed = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "enigma-2",
      );
    const approachWith = (credits: number) => {
      const t = snapshot(s);
      t.corp.credits = credits;
      return drive(
        nextApproached(t).s,
        (x) => rezListed(x) || x.run?.phase !== "approach_ice",
      );
    };
    expect(rezListed(approachWith(2))).toBe(false);
    let t = approachWith(3);
    expect(rezListed(t)).toBe(true);
    t = rez(t, "enigma-2");
    expect(t.corp.credits).toBe(0);
    expect(t.cards["enigma-2"]!.rezzed).toBe(true);
  });

  it("the Corp may decline both subroutines: nothing moves and the Runner approaches Ice Wall next (CR 9.6.9c)", () => {
    let s = atFirst(["vanilla"]);
    const before = snapshot(s);
    s = choose(s, "choose-cards-done");
    expect(offered(s)).toEqual(cardsOrNone("vanilla-1"));
    s = choose(s, "choose-cards-done");
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(s.servers).toEqual(before.servers);
    expect(nextApproached(s).ice).toBe("ice-wall-1");
  });

  it("with no ice in HQ both subroutines do nothing, and the Runner sees the same first choice as with ice there (CR 1.2.4, 10.2.2a)", () => {
    const withIce = atFirst(["vanilla"]);
    let s = atFirst(["hedge-fund"]);
    const before = snapshot(s);
    expect(offered(s)).toEqual(cardsOrNone());
    expect(runnerChoice(s)).toEqual(runnerChoice(withIce));
    s = choose(s, "choose-cards-done");
    expect(offered(s)).toEqual(cardsOrNone());
    s = choose(s, "choose-cards-done");
    expect(s.servers).toEqual(before.servers);
    expect(nextApproached(s).ice).toBe("ice-wall-1");
  });
});

describe("Tributary: moves to the attacked server on the first run each turn; its subroutine draws and installs elsewhere (CR 6.2.2a, 4.6.6j)", () => {
  const MOVE = anyOrder(["move", "decline"]);

  /** Tributary rezzed on R&D on an earlier Runner turn; Ice Wall protects Archives. It is the Runner's first action of a later turn. */
  function rezzedEarlier(hq: string[], rd: string[] = []): GameState {
    let s = richGame({ hq: ["ice-wall", "tributary", ...hq], rd });
    s = protect(s, "archives", "ice-wall-1");
    s = protect(s, "rd", "tributary-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["tributary-1"] });
    s = choose(passRun(s), "skip-draw");
    s = passRun(choose(s, "choose-cards-done"));
    return toRunnerAction(endTurn(endTurn(s)));
  }

  it("moved to Archives it is outermost and approached first, and its subroutine then offers R&D but not Archives (CR 6.2.8a, 8.5.2a)", () => {
    let s = rezzedEarlier(["vanilla"]);
    s = act(s, { type: "basic_run", serverId: "archives" });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).toEqual(MOVE);
    s = choose(s, "move");
    expect(s.servers.archives!.ice).toEqual(["tributary-1", "ice-wall-1"]);
    expect(s.servers.rd!.ice).toEqual([]);
    expect(s.cards["tributary-1"]!.rezzed).toBe(true);
    const next = nextApproached(s);
    expect(next.ice).toBe("tributary-1");
    s = choose(passRun(next.s), "skip-draw");
    s = choose(s, "choose-card:vanilla-1");
    expect(plainDestinations(s)).toEqual(
      anyOrder([
        "install-dest:hq",
        "install-dest:rd",
        "install-dest:__new_remote__",
      ]),
    );
  });

  it("declined on the first run, it stays on R&D and is not offered on a second run that turn (CR 9.3.2b, 9.6.9a)", () => {
    let s = rezzedEarlier([]);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = choose(s, "decline");
    expect(s.servers.rd!.ice).toEqual(["tributary-1"]);
    expect(nextApproached(s).ice).toBe("ice-wall-1");
    s = passRun(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    expect(s.pendingChoice).toBeNull();
    expect(s.servers.rd!.ice).toEqual(["tributary-1"]);
  });

  it.skip("rezzed during the turn's first run, it is not offered on the second run: that is not the first time a run begins this turn (filed, area 11, CR 9.3.2b, 9.6.5c)", () => {
    let s = richGame({ hq: ["ice-wall", "tributary"] });
    s = protect(s, "archives", "ice-wall-1");
    s = protect(s, "rd", "tributary-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["tributary-1"] });
    s = choose(passRun(s), "skip-draw");
    s = passRun(choose(s, "choose-cards-done"));
    expect(s.run).toBeNull();
    s = act(s, { type: "basic_run", serverId: "archives" });
    expect(s.pendingChoice).toBeNull();
    expect(s.servers.rd!.ice).toEqual(["tributary-1"]);
  });

  /** Tributary alone on HQ; the Runner meets it on turn 1 and its first subroutine is resolving, the Corp with no credits. */
  function atDraw(hq: string[], rd: string[]): GameState {
    let s = richGame({ hq: ["tributary", "ice-wall", ...hq], rd });
    s = protect(s, "rd", "ice-wall-1");
    s = protect(s, "hq", "tributary-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tributary-1"] });
    s.corp.credits = 0;
    return passRun(s);
  }

  it("the Corp may draw first and install the ice it drew, free and outermost on R&D (CR 9.3.4, 8.5.2d)", () => {
    let s = atDraw(["hedge-fund"], ["pad-campaign", "vanilla"]);
    expect(offered(s)).toEqual(anyOrder(["draw", "skip-draw"]));
    const deck = [...s.corp.deck];
    expect(deck[0]).toBe("vanilla-1");
    s = choose(s, "draw");
    expect(s.corp.deck).toEqual(deck.slice(1));
    expect(offered(s)).toEqual(cardsOrNone("vanilla-1"));
    s = choose(s, "choose-card:vanilla-1");
    expect(plainDestinations(s)).toEqual(
      anyOrder([
        "install-dest:rd",
        "install-dest:archives",
        "install-dest:__new_remote__",
      ]),
    );
    s = choose(s, "install-dest:rd");
    expect(s.servers.rd!.ice).toEqual(["vanilla-1", "ice-wall-1"]);
    expectFacedownAt(s, "rd", 0, "vanilla-1");
    expect(s.corp.credits).toBe(0);
  });

  it("the Corp may decline the draw and still install, or draw and decline the install (CR 9.6.9c)", () => {
    const start = atDraw(["enigma"], ["pad-campaign", "vanilla"]);
    const deck = [...start.corp.deck];
    let s = choose(start, "skip-draw");
    expect(offered(s)).toEqual(cardsOrNone("enigma-1"));
    s = choose(choose(s, "choose-card:enigma-1"), "install-dest:archives");
    expect(s.corp.deck).toEqual(deck);
    expect(s.servers.archives!.ice).toEqual(["enigma-1"]);
    let t = choose(start, "draw");
    expect(offered(t)).toEqual(cardsOrNone("enigma-1", "vanilla-1"));
    t = choose(t, "choose-cards-done");
    expect(t.corp.hand).toContain("vanilla-1");
    expect(t.corp.hand).toContain("enigma-1");
    expect(t.servers.archives!.ice).toEqual([]);
    expect(t.servers.rd!.ice).toEqual(["ice-wall-1"]);
  });
});

describe("Brân 1.0: install ice from HQ or Archives directly inward (CR 6.2.2c, 6.2.6b, 1.16.5c)", () => {
  /**
   * R&D: Enigma, Brân, Ice Wall (outermost first). Wall of Static is
   * facedown in Archives: the Corp discarded it to its hand size on turn 1.
   * The Runner has broken both "End the run." and Brân's first subroutine is
   * resolving, the Corp with no credits.
   */
  function atInstall(hq: string[], drawn = "wall-of-static"): GameState {
    let s = richGame({
      hq: ["ice-wall", "bran-1-0", "enigma", ...hq],
      rd: [drawn],
    });
    s = protect(s, "rd", "ice-wall-1", "bran-1-0-1", "enigma-1");
    s = startRun(s, "rd", "encounter_ice", 1, { rez: ["bran-1-0-1"] });
    expect(s.corp.discardPile).toEqual([`${drawn}-1`]);
    s.corp.credits = 0;
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 2 });
    return passRun(s);
  }
  const FIVE_WITH_ICE = [
    "vanilla",
    "hedge-fund",
    "hedge-fund",
    "pad-campaign",
    "anonymous-tip",
  ];
  const FIVE_NO_ICE = ["pad-campaign", ...FIVE_WITH_ICE.slice(1)];

  it("the Corp is offered the ice in HQ and in Archives and nothing else, and only the attacked server (CR 8.5.2a)", () => {
    let s = atInstall(FIVE_WITH_ICE);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).toEqual(cardsOrNone("vanilla-1", "wall-of-static-1"));
    s = choose(s, "choose-card:vanilla-1");
    expect(plainDestinations(s)).toEqual(["install-dest:rd"]);
  });

  it("ice from Archives goes facedown between Brân and Ice Wall for no credits; the Runner approaches it next, and it no longer is in Archives (CR 8.5.2, 6.2.8a)", () => {
    let s = atInstall(FIVE_WITH_ICE);
    const hand = [...s.corp.hand];
    s = choose(s, "choose-card:wall-of-static-1");
    s = choose(s, "install-dest:rd");
    expect(s.servers.rd!.ice).toEqual([
      "enigma-1",
      "bran-1-0-1",
      "wall-of-static-1",
      "ice-wall-1",
    ]);
    expectFacedownAt(s, "rd", 2, "wall-of-static-1");
    expect(s.corp.discardPile).toEqual([]);
    expect(s.corp.hand).toEqual(hand);
    expect(s.corp.credits).toBe(0);
    expect(nextApproached(s).ice).toBe("wall-of-static-1");
  });

  it("the Corp may decline: Archives and HQ keep their ice and the Runner approaches Ice Wall (CR 9.6.9c)", () => {
    let s = atInstall(FIVE_WITH_ICE);
    const before = snapshot(s);
    s = choose(s, "choose-cards-done");
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(s.corp.discardPile).toEqual(["wall-of-static-1"]);
    expect(s.servers).toEqual(before.servers);
    expect(nextApproached(s).ice).toBe("ice-wall-1");
  });

  it("the Runner's view of the choice is the same whether HQ and Archives hold ice, only Archives does, or neither (CR 10.2.2a, 10.2.2b)", () => {
    const both = runnerChoice(atInstall(FIVE_WITH_ICE));
    expect(both).not.toBeNull();
    expect(runnerChoice(atInstall(FIVE_NO_ICE))).toEqual(both);
    const neither = atInstall(FIVE_NO_ICE, "hostile-takeover");
    expect(offered(neither)).toEqual(cardsOrNone());
    expect(runnerChoice(neither)).toEqual(both);
    expect(nextApproached(choose(neither, "choose-cards-done")).ice).toBe(
      "ice-wall-1",
    );
  });
});

describe("Mti Mwekundu: Life Improved: once per turn, ice from HQ in the innermost position as the Runner approaches the server (CR 6.2.2b, 6.2.8a, 9.3.6g)", () => {
  const MTI = "mti-mwekundu-life-improved";
  const OFFER = anyOrder(["accept", "decline"]);

  function runOn(s: GameState, server: ServerId): GameState {
    return passRun(act(s, { type: "basic_run", serverId: server }));
  }

  it("the Corp picks from the ice in HQ only; with no credits it goes innermost behind 2 ice and the Runner approaches it, facedown (CR 8.5.11a, 1.16.5c)", () => {
    let s = richGame({
      corpIdentity: MTI,
      hq: ["ice-wall", "palisade", "vanilla", "enigma", "hedge-fund"],
    });
    s = toRunnerAction(protect(s, "rd", "ice-wall-1", "palisade-1"));
    s.corp.credits = 0;
    s = runOn(s, "rd");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).toEqual(OFFER);
    s = choose(s, "accept");
    expect(offered(s)?.filter((id) => id.startsWith("choose-card:"))).toEqual(
      anyOrder(["choose-card:enigma-1", "choose-card:vanilla-1"]),
    );
    s = choose(s, "choose-card:enigma-1");
    expect(plainDestinations(s)).toEqual(["install-dest:rd"]);
    s = choose(s, "install-dest:rd");
    expect(s.servers.rd!.ice).toEqual(["palisade-1", "ice-wall-1", "enigma-1"]);
    expectFacedownAt(s, "rd", 2, "enigma-1");
    expect(s.corp.credits).toBe(0);
    expect(s.corp.hand).toContain("vanilla-1");
    // Ice was approached before in this run, so the Runner may jack out.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual(anyOrder(["continue", "jack_out"]));
    expect(nextApproached(choose(s, "continue")).ice).toBe("enigma-1");
    const out = choose(s, "jack_out");
    expect(out.run).toBeNull();
    expect(out.servers.rd!.ice).toHaveLength(3);
  });

  it("the first ice approached in the run gives no jack out; left unrezzed, the Runner passes it and breaches (CR 6.2.8a, 6.9.2c)", () => {
    let s = richGame({
      corpIdentity: MTI,
      hq: ["vanilla"],
      rd: ["hedge-fund", "hostile-takeover"],
    });
    s = runOn(toRunnerAction(s), "rd");
    s = choose(s, "accept");
    s = choose(s, "choose-card:vanilla-1");
    s = choose(s, "install-dest:rd");
    expect(s.pendingChoice).toBeNull();
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.run?.position).toBe(0);
    expect(legalActions(s).some((a) => a.type === "jack_out")).toBe(false);
    s = passRun(s);
    // Approaching the server again gives no second offer this turn.
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  it("declining does not use it up: a second run that turn gets the offer again; once used, a third run does not, and the next turn's run does (CR 9.1.6b, 9.6.9d, 9.3.6g)", () => {
    let s = richGame({ corpIdentity: MTI, hq: ["vanilla", "enigma"] });
    s = runOn(toRunnerAction(s), "archives");
    expect(offered(s)).toEqual(OFFER);
    s = choose(s, "decline");
    if (s.run) s = passRun(s);
    expect(s.servers.archives!.ice).toEqual([]);
    s = runOn(s, "archives");
    expect(offered(s)).toEqual(OFFER);
    s = choose(s, "accept");
    s = choose(s, "choose-card:vanilla-1");
    s = passRun(choose(s, "install-dest:archives"));
    expect(s.run).toBeNull();
    s = runOn(s, "hq");
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    s = toRunnerAction(endTurn(endTurn(s)));
    s = runOn(s, "hq");
    expect(offered(s)).toEqual(OFFER);
  });

  it("the Runner sees the same offer, and the same choice after it, whether or not HQ holds ice; with none, the breach goes on (CR 10.2.2a, 10.2.2b, 1.2.4)", () => {
    const start = (card: string) =>
      runOn(
        toRunnerAction(richGame({ corpIdentity: MTI, hq: [card] })),
        "archives",
      );
    const withIce = start("vanilla");
    let s = start("hedge-fund");
    expect(offered(s)).toEqual(OFFER);
    expect(runnerChoice(s)).toEqual(runnerChoice(withIce));
    s = choose(s, "accept");
    expect(runnerChoice(s)).toEqual(runnerChoice(choose(withIce, "accept")));
    s = choose(s, "choose-cards-done");
    if (s.run) s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.servers.archives!.ice).toEqual([]);
  });
});

describe("Jinja City Grid: reveal drawn ice and install it on this server for 4 less (CR 1.16.2a, 8.5.11a, 1.21.3)", () => {
  const FIVE_ICE = [
    "ice-wall",
    "enigma",
    "vanilla",
    "palisade",
    "wall-of-static",
  ];

  /** Jinja in the root of R&D under 5 ice, the Corp at an action with `rd` as the top of R&D. */
  function grid(rd: string[], opts: { rezzed: boolean }): GameState {
    let s = richGame({
      hq: ["jinja-city-grid", "anonymous-tip", ...FIVE_ICE],
      rd: ["hedge-fund", ...rd],
    });
    s = corpInstall(s, "jinja-city-grid-1", { root: "rd" });
    s = protect(s, "rd", ...FIVE_ICE.map((id) => `${id}-1`));
    return opts.rezzed ? rez(s, "jinja-city-grid-1") : s;
  }

  it("Enigma drawn with 5 ice there costs 1 (5 less 4), is revealed to the Runner, and is installed outermost and facedown on R&D only (CR 8.5.2d)", () => {
    let s = grid(["enigma"], { rezzed: true });
    // The Corp's pool: exactly the reduced cost.
    s.corp.credits = 1;
    s = act(s, { type: "basic_draw" });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).toEqual(anyOrder(["accept", "decline"]));
    s = choose(s, "accept");
    expect(offered(s)).toEqual(
      anyOrder(["install-dest:rd", "install-dest-trash:rd"]),
    );
    s = choose(s, "install-dest:rd");
    expect(s.corp.credits).toBe(0);
    expect(s.servers.rd!.ice[0]).toBe("enigma-2");
    expect(s.servers.rd!.ice).toHaveLength(6);
    expect(s.cards["enigma-2"]!.rezzed).toBe(false);
    expect(s.corp.hand).not.toContain("enigma-2");
    const reveals = engineIdView(s, "runner").reveals ?? [];
    expect(reveals.flatMap((r) => r.cards.map((c) => c.title))).toContain(
      "Enigma",
    );
  });

  it("with no credits, the reduced cost of 1 cannot be paid: the Corp may install only by trashing ice on R&D first (CR 8.5.6b, 1.16.1)", () => {
    let s = grid(["enigma"], { rezzed: true });
    s.corp.credits = 0;
    s = act(s, { type: "basic_draw" });
    s = choose(s, "accept");
    expect(offered(s)).toEqual(["install-dest-trash:rd"]);
    s = choose(s, "install-dest-trash:rd");
    s = choose(s, "choose-card:vanilla-1");
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(s.servers.rd!.ice).toEqual([
      "enigma-2",
      "wall-of-static-1",
      "palisade-1",
      "enigma-1",
      "ice-wall-1",
    ]);
    expect(s.corp.discardPile).toContain("vanilla-1");
    expect(s.corp.credits).toBe(0);
  });

  it("two ice in one draw each get an offer: the first costs 1, the second, over 6 ice, costs 2; the drawn asset goes to HQ (CR 8.4.5a, 8.5.11a)", () => {
    let s = grid(["enigma", "pad-campaign", "ice-wall"], { rezzed: true });
    s.corp.credits = 3;
    s = play(s, "anonymous-tip-1");
    // The Corp orders the two instances.
    expect(offered(s)).toHaveLength(2);
    s = choose(s, s.pendingChoice!.options[0]!.id);
    s = choose(choose(s, "accept"), "install-dest:rd");
    expect(s.corp.credits).toBe(2);
    s = choose(choose(s, "accept"), "install-dest:rd");
    expect(s.corp.credits).toBe(0);
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.servers.rd!.ice.slice(0, 2))).toEqual(
      anyOrder(["enigma-2", "ice-wall-2"]),
    );
    expect(s.servers.rd!.ice).toHaveLength(7);
    expect(s.corp.hand).toContain("pad-campaign-1");
  });

  it("a drawn operation gets no offer and goes to HQ (CR 9.6.5c)", () => {
    let s = grid(["hedge-fund"], { rezzed: true });
    const before = snapshot(s);
    s = act(s, { type: "basic_draw" });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual([...before.corp.hand, "hedge-fund-2"]);
    expect(s.servers).toEqual(before.servers);
  });

  it("declined, the drawn ice goes to HQ, costs nothing, and is not shown to the Runner (CR 10.2.2a)", () => {
    let s = grid(["enigma"], { rezzed: true });
    const before = snapshot(s);
    s = choose(act(s, { type: "basic_draw" }), "decline");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual([...before.corp.hand, "enigma-2"]);
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.servers).toEqual(before.servers);
    expect(engineIdView(s, "runner").reveals ?? []).toEqual([]);
  });

  it("while Jinja City Grid is unrezzed, drawn ice gets no offer (CR 9.1.7)", () => {
    let s = grid(["enigma"], { rezzed: false });
    s = act(s, { type: "basic_draw" });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toContain("enigma-2");
    expect(s.servers.rd!.ice).toHaveLength(5);
  });
});
