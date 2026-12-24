/**
 * Breaches a card gives, during or outside a run (TL-survivors-3a), from the
 * Comprehensive Rules and the printed text alone.
 *
 * - CR 7.3.1: an ability can directly instruct a player to breach a server.
 *   CR 7.4.1a to 7.4.1d: the candidates are each card in the server's root,
 *   and each card in HQ, the top card of R&D, or each card in Archives. CR
 *   7.3.5a: from HQ and R&D only 1, plus additional cards. CR 7.4.2: a card
 *   the Runner is prohibited from accessing is not a candidate.
 * - Virtuoso: "The first time each turn you make a successful run on your
 *   mark, if that server is HQ, access 1 additional card when you breach HQ.
 *   Otherwise, breach HQ when the run ends." The mark is a random central
 *   server for the turn (CR 10.11.2, 10.11.3).
 * - Cataloguer: "[click], hosted power counter: Breach R&D. Use this ability
 *   only if you made a successful run on R&D this turn." and "When it is
 *   empty, trash it." Mind's Eye: "[click], 3 hosted power counters: Breach
 *   R&D. You cannot access cards in the root of R&D during this breach."
 * - Gang Sign: "Whenever the Corp scores an agenda, breach HQ." Raymond
 *   Flint: "Whenever the Corp takes bad publicity, breach HQ." Both: "You
 *   cannot access cards in the root of HQ during this breach."
 *
 * Every game is set up by legal actions (tests/helpers/game.ts). Credits are
 * set to 20, since how the players got them is not what the tests are about.
 * The cards accessed have no trash cost paid and are no agendas, so every
 * breach leaves the server as it was.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { setRng } from "../../../src/state/rng.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  walkThrough,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

const HQ = ["enigma-1", "vanilla-1", "quandary-1", "ice-wall-1"];
const UPGRADE = "red-herrings-1";

interface Hands {
  hq: readonly string[];
  /** Top first. */
  rd: readonly string[];
  grip: readonly string[];
}

/** The Corp's first action of turn 1 with exactly these cards dealt. */
function start({ hq, rd, grip }: Hands): GameState {
  // The Syndicate has no ability.
  const s = newGame({ corpIdentity: "the-syndicate-profit-over-principle" });
  for (const [zone, ids] of [
    ["corp:hq", hq],
    ["corp:rd", rd],
    ["runner:grip", grip],
  ] as const) {
    setZone(
      s,
      zone,
      ids.map((d) => putCard(s, d, zone).id),
    );
  }
  s.corp.credits = 20;
  s.runner.credits = 20;
  return s;
}

/** Red Herrings from HQ, rezzed in the root of `server`. */
const upgradeIn = (s: GameState, server: ServerId): GameState =>
  rez(corpInstall(s, UPGRADE, { root: server }), UPGRADE);

/** Run `server` to its end, and any breach that follows: the cards accessed. */
function run(s: GameState, server: ServerId) {
  s = act(s, { type: "basic_run", serverId: server });
  const { state, accessed } = walkThrough(s);
  expect(state.run).toBeNull();
  return { s: state, accessed };
}

const ability = (s: GameState, id: string): Action | undefined =>
  legalActions(toRunnerAction(s)).find(
    (a) => a.type === "use_paid_ability" && a.abilityId === id,
  );

/** The number of `accessed` from the four cards in HQ. */
const fromHq = (accessed: readonly string[]) =>
  accessed.filter((id) => HQ.includes(id)).length;

describe("Virtuoso (CR 10.11.2, 7.3.5, 7.3.1)", () => {
  /**
   * The Runner's turn 2, Virtuoso installed and `mark` identified as the turn
   * began (the random draw steered to it). HQ holds the four ice of `HQ`,
   * Archives one played Hedge Fund, and Wall of Static is on top of R&D.
   */
  const marked = (mark: ServerId): GameState => {
    let s = start({
      hq: ["hedge-fund", ...HQ.map((id) => id.slice(0, -2))],
      rd: ["beanstalk-royalties", "wall-of-static", "neural-katana"],
      grip: ["virtuoso"],
    });
    s = play(s, "hedge-fund-1");
    s = runnerInstall(endTurn(s), "virtuoso-1");
    s = endTurn(s);
    s = play(s, "beanstalk-royalties-1");
    for (const at of [0.1, 0.5, 0.9]) {
      setRng(() => at);
      const turn = toRunnerAction(endTurn(s));
      setRng(null);
      if (getPublicView(turn, "runner").markServerId === mark) return turn;
    }
    throw new Error(`the mark was never ${mark}`);
  };
  const ARCHIVES = ["beanstalk-royalties-1", "hedge-fund-1"];

  it("the mark is HQ: the first successful run accesses 2 cards from HQ, the second only 1 (CR 7.3.5b)", () => {
    const first = run(marked("hq"), "hq");
    expect(first.accessed).toHaveLength(2);
    expect(new Set(first.accessed).size).toBe(2);
    expect(fromHq(first.accessed)).toBe(2);
    const second = run(first.s, "hq");
    expect(second.accessed).toHaveLength(1);
    expect(fromHq(second.accessed)).toBe(1);
  });

  it("the mark is R&D: the run breaches R&D, then HQ is breached for 1 card as the run ends; a second run breaches only R&D (CR 7.3.1)", () => {
    const first = run(marked("rd"), "rd");
    expect(first.accessed).toHaveLength(2);
    expect(first.accessed[0]).toBe("wall-of-static-1");
    expect(fromHq(first.accessed.slice(1))).toBe(1);
    expect(first.s.runner.clicks).toBe(3);
    const second = run(first.s, "rd");
    expect(second.accessed).toEqual(["wall-of-static-1"]);
  });

  it("the mark is Archives: the run breaches Archives, then HQ is breached for 1 card as the run ends; a second run breaches only Archives (CR 7.3.1)", () => {
    const first = run(marked("archives"), "archives");
    expect(first.accessed).toHaveLength(3);
    expect(anyOrder(first.accessed.slice(0, 2))).toEqual(ARCHIVES);
    expect(fromHq(first.accessed.slice(2))).toBe(1);
    const second = run(first.s, "archives");
    expect(anyOrder(second.accessed)).toEqual(ARCHIVES);
  });

  it("the mark is R&D: a successful run on HQ accesses 1 card, and the run on R&D after it still breaches HQ (CR 10.11.3)", () => {
    const first = run(marked("rd"), "hq");
    expect(first.accessed).toHaveLength(1);
    const second = run(first.s, "rd");
    expect(second.accessed).toHaveLength(2);
    expect(fromHq(second.accessed)).toBe(1);
  });

  it("the mark is R&D: the Runner jacks out of a run there, so HQ is not breached, and the next, successful run is the first (CR 6.7.2)", () => {
    let s = act(marked("rd"), { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "jack_out"));
    const out = walkThrough(act(s, { type: "jack_out" }));
    expect(out.accessed).toEqual([]);
    const next = run(out.state, "rd");
    expect(next.accessed).toHaveLength(2);
    expect(fromHq(next.accessed)).toBe(1);
  });
});

/** Use the listed ability and play out its breach. */
function breachWith(s: GameState, id: string) {
  const use = ability(s, id);
  if (!use) throw new Error(`${id} is not a legal action`);
  s = act(s, use);
  expect(s.pendingChoice).toBeNull();
  const { state, accessed } = walkThrough(
    s,
    (x) => atRunnerAction(x) || x.activeSide === "corp",
  );
  return { s: state, accessed };
}

describe("Cataloguer's breach of R&D (CR 7.3.1, 7.4.1a, 7.4.1c, 1.16.1)", () => {
  const ABILITY = "cataloguer-breach-rd";
  /**
   * The Runner's turn 1, Cataloguer (2 counters) and Desperado installed and
   * Red Herrings rezzed in the root of R&D; 2 clicks left.
   */
  const ready = (ice: boolean): GameState => {
    let s = start({
      hq: ["red-herrings", "ice-wall"],
      rd: ["enigma", "vanilla", "hedge-fund"],
      grip: ["cataloguer", "desperado"],
    });
    s = upgradeIn(s, "rd");
    if (ice) s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    s = runnerInstall(s, "cataloguer-1");
    return toRunnerAction(s);
  };
  /** A successful run on R&D whose breach is not replaced. */
  const breached = (s: GameState) => {
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, () => false);
    // Desperado sees the run too: the Runner takes its credit first.
    const desperado = s.pendingChoice!.options.find(
      (o) => o.label === "Desperado",
    );
    if (desperado) {
      s = act(s, { type: "choose_option", optionId: desperado.id });
      s = drive(s, () => false);
    }
    s = act(s, { type: "choose_option", optionId: "breach" });
    return walkThrough(s);
  };

  it("a click and a counter: the Runner accesses the top card of R&D and the upgrade in its root, though no run is made (CR 7.3.1, 7.4.1a)", () => {
    const first = breached(runnerInstall(ready(false), "desperado-1"));
    expect(anyOrder(first.accessed)).toEqual(["enigma-1", UPGRADE]);
    const before = first.state;
    expect(before.cards["cataloguer-1"]!.powerCounters).toBe(2);
    const { s, accessed } = breachWith(before, ABILITY);
    expect(anyOrder(accessed)).toEqual(["enigma-1", UPGRADE]);
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(1);
    // No successful run: Desperado gains nothing.
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.corp.deck).toEqual(before.corp.deck);
  });

  it("the click is spent, and with the last counter Cataloguer is trashed while the breach still happens (CR 1.16.1, 1.2.1)", () => {
    const first = breached(ready(false));
    const one = breachWith(first.state, ABILITY);
    expect(one.s.runner.clicks).toBe(first.state.runner.clicks - 1);
    expect(one.s.cards["cataloguer-1"]!.zone).toBe("runner:installed");
    // The turn's last click.
    const two = breachWith(one.s, ABILITY);
    expect(anyOrder(two.accessed)).toEqual(["enigma-1", UPGRADE]);
    expect(two.s.cards["cataloguer-1"]!.zone).toBe("runner:heap");
  });

  it("the ability cannot be used before a successful run on R&D, nor after a successful run on HQ (CR 1.2.1)", () => {
    const s = ready(false);
    expect(ability(s, ABILITY)).toBeUndefined();
    expect(ability(run(s, "hq").s, ABILITY)).toBeUndefined();
  });

  it("the ability cannot be used after a run on R&D that Ice Wall ended (CR 6.7.2, 6.9.6c)", () => {
    let s = act(ready(true), { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    const { state, accessed } = walkThrough(rez(s, "ice-wall-1"));
    expect(accessed).toEqual([]);
    expect(ability(state, ABILITY)).toBeUndefined();
  });

  it("a successful run on R&D last turn does not count (CR 1.2.1)", () => {
    const { state } = breached(ready(false));
    expect(ability(state, ABILITY)).toBeDefined();
    const s = toRunnerAction(endTurn(toCorpAction(endTurn(state))));
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(2);
    expect(ability(s, ABILITY)).toBeUndefined();
  });
});

describe("Mind's Eye's breach of R&D (CR 7.3.1, 7.4.2)", () => {
  const ABILITY = "minds-eye-breach-rd";
  /** The Runner's turn 2: Mind's Eye installed, Red Herrings in R&D's root. */
  const ready = (): GameState => {
    let s = start({
      hq: ["red-herrings"],
      rd: ["hedge-fund", "enigma", "vanilla", "quandary"],
      grip: ["minds-eye"],
    });
    s = endTurn(upgradeIn(s, "rd"));
    s = runnerInstall(s, "minds-eye-1");
    return toRunnerAction(endTurn(toCorpAction(endTurn(s))));
  };
  /** A successful run on R&D that places a counter and breaches. */
  const counterRun = (s: GameState) => {
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, () => false);
    s = act(s, { type: "choose_option", optionId: "place-power" });
    return walkThrough(s);
  };

  it("3 counters and a click: the Runner accesses only the top card of R&D, not the rezzed upgrade in its root (CR 7.4.2)", () => {
    let s = ready();
    for (let i = 1; i <= 3; i++) {
      // Fewer than 3 counters cannot pay the cost (CR 1.16.1).
      expect(ability(s, ABILITY)).toBeUndefined();
      const made = counterRun(s);
      // Control: each run's breach accesses the upgrade too.
      expect(anyOrder(made.accessed)).toEqual(["enigma-1", UPGRADE]);
      s = made.state;
      expect(s.cards["minds-eye-1"]!.powerCounters).toBe(i);
    }
    expect(s.runner.clicks).toBe(1);
    const credits = s.runner.credits;
    const deck = s.corp.deck;
    const { state, accessed } = walkThrough(
      act(s, ability(s, ABILITY)!),
      (x) => x.activeSide === "corp",
    );
    expect(accessed).toEqual(["enigma-1"]);
    expect(state.cards["minds-eye-1"]!.powerCounters ?? 0).toBe(0);
    expect(state.cards["minds-eye-1"]!.zone).toBe("runner:installed");
    expect(state.runner.credits).toBe(credits);
    expect(state.corp.deck).toEqual(deck);
    expect(state.cards[UPGRADE]!.zone).toBe("server:rd:root");
  });

  it("the counter may be declined: none is placed and R&D is breached (CR 9.6.9c)", () => {
    let s = act(ready(), { type: "basic_run", serverId: "rd" });
    s = drive(s, () => false);
    s = act(s, { type: "choose_option", optionId: "decline" });
    const { state, accessed } = walkThrough(s);
    expect(anyOrder(accessed)).toEqual(["enigma-1", UPGRADE]);
    expect(state.cards["minds-eye-1"]!.powerCounters ?? 0).toBe(0);
  });
});

describe("Gang Sign and Raymond Flint: a breach of HQ in the Corp's turn (CR 7.3.1, 7.4.2)", () => {
  /**
   * The Corp's turn 2: Red Herrings is rezzed in HQ's root and the Runner has
   * `resource`. Hostile Takeover, advanced once, needs one more; scoring it
   * gives 1 bad publicity. `hand` is in HQ.
   */
  const ready = (resource: string, hand: readonly string[]): GameState => {
    let s = start({
      hq: ["red-herrings", "hostile-takeover", ...hand],
      rd: ["beanstalk-royalties", "wall-of-static"],
      grip: [resource],
    });
    s = upgradeIn(s, "hq");
    s = advance(
      corpInstall(s, "hostile-takeover-1", "new"),
      "hostile-takeover-1",
    );
    s = runnerInstall(endTurn(s), `${resource}-1`);
    return play(toCorpAction(endTurn(s)), "beanstalk-royalties-1");
  };
  const scoreIt = (s: GameState) => {
    s = score(advance(s, "hostile-takeover-1"), "hostile-takeover-1");
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    return walkThrough(s, atCorpAction);
  };
  const cards = [
    ["Gang Sign", "gang-sign"],
    ["Raymond Flint", "raymond-flint"],
  ] as const;
  const hand = HQ.map((id) => id.slice(0, -2));

  it.each(cards)(
    "%s: Hostile Takeover is scored for 1 bad publicity: the Runner accesses 1 card from HQ and not the rezzed upgrade in its root, and the Corp's turn goes on (CR 7.4.2, 7.3.5a)",
    (_title, resource) => {
      const { state, accessed } = scoreIt(ready(resource, hand));
      expect(accessed).toHaveLength(1);
      expect(fromHq(accessed)).toBe(1);
      expect(state.corp.badPublicity).toBe(1);
      expect(state.corp.hand).toEqual(HQ);
      expect(state.cards[UPGRADE]).toMatchObject({
        zone: "server:hq:root",
        rezzed: true,
      });
      expect(state.activeSide).toBe("corp");
      expect(state.corp.clicks).toBe(1);
      expect(state.runner.scoreArea).toEqual([]);
    },
  );

  it.each(cards)(
    "%s: with HQ empty the breach accesses nothing, not even the upgrade, and the Corp's turn goes on (CR 7.4.2, 1.2.4)",
    (_title, resource) => {
      const { state, accessed } = scoreIt(ready(resource, []));
      expect(accessed).toEqual([]);
      expect(state.activeSide).toBe("corp");
      expect(state.corp.clicks).toBe(1);
    },
  );

  it.each(cards)(
    "control: with %s installed, a run on HQ accesses 1 card from HQ and the upgrade in its root (CR 7.4.1a)",
    (_title, resource) => {
      const s = toRunnerAction(endTurn(ready(resource, hand)));
      expect(atRunnerAction(s)).toBe(true);
      const { accessed } = run(s, "hq");
      expect(accessed).toHaveLength(2);
      expect(accessed).toContain(UPGRADE);
      expect(fromHq(accessed)).toBe(1);
    },
  );
});
