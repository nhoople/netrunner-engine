/**
 * Power counters placed on a card by another card (CR 1.9.2b, 10.10).
 *
 * - CR 10.10.1: "To charge is to place 1 power counter on a card that already
 *   has at least 1", so a card that counts its hosted power counters counts a
 *   charged one like its own.
 * - CR 10.10.2: a card with no power counter is not a valid target.
 * - CR 9.6.7b, 10.3.1: "When there are N or more hosted power counters" is a
 *   static condition, met at the checkpoint after the counter is placed.
 * - CR 10.3.1e: programs over the memory limit are trashed at a checkpoint.
 *
 * Kasi String is in area-15-gaps-10-10.test.ts. Every position is played with
 * the game builder (tests/helpers/game.ts). Both players' credits are set
 * once, at the first action, since how they got them is not what the tests
 * are about. Written from the rules and the printed text alone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { placePowerCounters } from "../../../src/state/counters/powerCounters.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const TESTING = "environmental-testing-1";
const HELIUM = "helium-3-deposit-1";
const rooms = (n: number) => Array<string>(n).fill("stoneship-chart-room");
const room = (n: number) => `stoneship-chart-room-${n}`;

/** The Corp's first action, with exactly these cards in HQ and the grip. */
function start(
  hq: readonly string[],
  grip: readonly string[],
  runnerIdentity = "the-catalyst-convention-breaker",
): GameState {
  const s = newGame({
    // Neither default identity has an ability.
    corpIdentity: "the-syndicate-profit-over-principle",
    runnerIdentity,
    // Enough to draw from, and nothing the Runner can steal or trash.
    rd: Array<string>(12).fill("hedge-fund"),
    stack: Array<string>(12).fill("sure-gamble"),
  });
  const deal = (zone: "corp:hq" | "runner:grip", defIds: readonly string[]) =>
    setZone(
      s,
      zone,
      defIds.map((d) => putCard(s, d, zone).id),
    );
  deal("corp:hq", hq);
  deal("runner:grip", grip);
  s.corp.credits = 40;
  s.runner.credits = 40;
  return s;
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});
const install = (s: GameState, ...ids: string[]) =>
  ids.reduce(runnerInstall, s);

/** The option that charges `id`; the open choice's option ids name cards. */
const names = (optionId: string, id: string) =>
  optionId === id || new RegExp(`[-:]${id}$`).test(optionId);

/** Which program to trash over the memory limit (CR 10.3.1e). */
const overLimit = (s: GameState) =>
  s.pendingChoice?.options.every((o) => o.id.startsWith("restrict:")) ?? false;

/** Choose `id` for the charge or placement that is open, if it is asked. */
function choose(s: GameState, id: string): GameState {
  if (!s.pendingChoice || overLimit(s)) return s;
  const option = s.pendingChoice.options.find((o) => names(o.id, id));
  if (!option)
    throw new Error(
      `${id} is not offered (${s.pendingChoice.options.map((o) => o.id).join()})`,
    );
  return act(s, { type: "choose_option", optionId: option.id });
}

/** Trash the `n`th Stoneship Chart Room to charge `id`. */
const charge = (s: GameState, id: string, n = 1) =>
  choose(act(s, use(room(n), "stoneship-charge")), id);

const GAIN: Action = { type: "basic_gain_credit" };
const times = (n: number, s: GameState, f: (s: GameState) => GameState) => {
  for (let i = 0; i < n; i++) s = f(s);
  return s;
};
const nextTurn = (s: GameState) => toRunnerAction(endTurn(s));
const installed = (s: GameState, id: string) =>
  zone(s, id) === "runner:installed";

/** Install each card, going on to the next turn when the clicks run out. */
const installAll = (s: GameState, ...ids: string[]) =>
  ids.reduce(
    (x, id) => runnerInstall(x.runner.clicks === 0 ? nextTurn(x) : x, id),
    s,
  );

/** The Runner's paid ability window after a click for a credit. */
const window = (s: GameState) =>
  act(s.runner.clicks === 0 ? nextTurn(s) : s, GAIN);

/** Say yes to an open "you may charge", for `id`. */
function acceptCharge(s: GameState, id: string): GameState {
  const direct = s.pendingChoice?.options.some((o) => names(o.id, id));
  return direct ? choose(s, id) : choose(takeOffer(s), id);
}

/** The subroutines `breakerId` may break right now. */
const breakable = (s: GameState, breakerId: string) =>
  legalActions(s).filter(
    (a) => a.type === "break_subroutine" && a.breakerId === breakerId,
  ).length;

/** The Runner's action, with `ice` installed unrezzed on Archives. */
const behindIce = (ice: string, grip: readonly string[], hq: string[] = []) =>
  toRunnerAction(
    corpInstall(start([ice, ...hq], grip), `${ice}-1`, { ice: "archives" }),
  );

const meet = (s: GameState, ice: string) =>
  startRun(
    s,
    "archives",
    "encounter_ice",
    0,
    s.cards[`${ice}-1`]!.rezzed ? {} : { rez: [`${ice}-1`] },
  );

describe("Environmental Testing's fourth power counter comes from a charge (CR 10.10.1, 1.9.2b, 9.6.7b, 10.3.5)", () => {
  /** Environmental Testing saw `n` programs installed; `others` came first. */
  const testing = (s: GameState, n: number, ...others: string[]) =>
    installAll(
      s,
      TESTING,
      ...others,
      ...[1, 2, 3].slice(0, n).map((i) => `corroder-${i}`),
    );
  const HAND = ["environmental-testing", ...Array<string>(3).fill("corroder")];

  interface Source {
    by: string;
    /** `n` counters, just before the charge. */
    ready: (n: number) => GameState;
    charge: (s: GameState) => GameState;
  }
  const accept = (s: GameState) => acceptCharge(s, TESTING);
  const sources: Source[] = [
    {
      by: "Stoneship Chart Room",
      ready: (n) =>
        window(
          testing(
            toRunnerAction(start([], [...HAND, ...rooms(1)])),
            n,
            room(1),
          ),
        ),
      charge: (s) => charge(s, TESTING),
    },
    {
      by: "Daeg, First Net-Cat, as the Corp scores",
      ready: (n) =>
        installAndScore(
          toCorpAction(
            endTurn(
              testing(
                toRunnerAction(
                  start(["hostile-takeover"], [...HAND, "daeg-first-net-cat"]),
                ),
                n,
                "daeg-first-net-cat-1",
              ),
            ),
          ),
          "hostile-takeover-1",
        ),
      charge: accept,
    },
    {
      by: "Flux Capacitor, in the middle of an encounter",
      ready: (n) => {
        let s = behindIce("ice-wall", [...HAND, "flux-capacitor"]);
        s = testing(s, n - 1);
        // Flux Capacitor is a program too: the last of the `n` installs.
        s = act(s.runner.clicks === 0 ? nextTurn(s) : s, {
          type: "basic_install",
          cardId: "flux-capacitor-1",
          destination: { kind: "host_ice", iceId: "ice-wall-1" },
        });
        return act(meet(nextTurn(s), "ice-wall"), {
          type: "break_subroutine",
          breakerId: "corroder-1",
          subIndex: 0,
        });
      },
      charge: accept,
    },
    {
      by: "Captain Padma Isbister, as a run on R&D begins",
      ready: (n) =>
        act(
          nextTurn(
            testing(
              toRunnerAction(
                start([], HAND, "captain-padma-isbister-intrepid-explorer"),
              ),
              n,
            ),
          ),
          { type: "basic_run", serverId: "rd" },
        ),
      charge: accept,
    },
  ];

  it.each(sources)(
    "charged by $by with 3, it is trashed and gives 9 credits at once",
    ({ ready, charge: chargeIt }) => {
      const s = ready(3);
      expect(power(s, TESTING)).toBe(3);
      const after = chargeIt(s);
      expect(zone(after, TESTING)).toBe("runner:heap");
      expect(after.runner.discardPile.filter((x) => x === TESTING)).toEqual([
        TESTING,
      ]);
      expect(after.runner.credits - s.runner.credits).toBe(9);
    },
  );

  it.each(sources)(
    "control: charged by $by with 2, it stays installed with 3 and gives nothing",
    ({ ready, charge: chargeIt }) => {
      const s = ready(2);
      expect(power(s, TESTING)).toBe(2);
      const after = chargeIt(s);
      expect(power(after, TESTING)).toBe(3);
      expect(installed(after, TESTING)).toBe(true);
      expect(after.runner.credits).toBe(s.runner.credits);
    },
  );

  it("while Fall Guy keeps it installed with 4 counters its condition is still true: it gives 9 credits, then does it all once more (CR 9.6.7, 9.6.7c)", () => {
    let s = toRunnerAction(start([], [...HAND, ...rooms(1), "fall-guy"]));
    s = window(testing(s, 3, room(1), "fall-guy-1"));
    const asked = charge(s, TESTING);
    const after = act(asked, use("fall-guy-1", "fall-guy-prevent"));
    expect(zone(after, TESTING)).toBe("runner:heap");
    expect(after.runner.credits - s.runner.credits).toBe(18);
  });
});

describe("Respirocytes' third power counter comes from a charge (CR 10.10.1, 9.6.7b)", () => {
  const RESPIRO = "respirocytes-1";
  /**
   * Its meat damage emptied the grip: it drew a Sure Gamble and has 1 counter.
   */
  function withOne(): GameState {
    let s = toRunnerAction(
      start([], [...rooms(1), "respirocytes", "sure-gamble"]),
    );
    s = install(s, room(1), RESPIRO);
    expect(power(s, RESPIRO)).toBe(1);
    expect(s.runner.hand).toHaveLength(1);
    return s;
  }

  it("charged by Stoneship Chart Room with 2, it is trashed at once", () => {
    let s = nextTurn(withOne());
    // Playing the card it drew empties the grip again.
    s = act(s, { type: "play_event", cardId: s.runner.hand[0]! });
    expect(power(s, RESPIRO)).toBe(2);
    const after = charge(s, RESPIRO);
    expect(zone(after, RESPIRO)).toBe("runner:heap");
    expect(after.runner.hand).toEqual(s.runner.hand);
  });

  it("control: charged with 1, it stays installed with 2", () => {
    const after = charge(window(withOne()), RESPIRO);
    expect(power(after, RESPIRO)).toBe(2);
    expect(installed(after, RESPIRO)).toBe(true);
  });
});

describe("a charge moves the count a card checks only as the Runner's turn begins (CR 10.10.1, 5.7.1)", () => {
  const FILE = "the-black-file-1";
  const BOMB = "time-bomb-1";
  const DEALER = "stim-dealer-1";

  /** The Black File at the Runner's action `turns` turn begins after its install. */
  function file(turns: number): GameState {
    let s = toRunnerAction(start([], ["the-black-file", ...rooms(1)]));
    s = install(s, FILE, room(1));
    for (let i = 0; i < turns; i++) s = nextTurn(s);
    expect(power(s, FILE)).toBe(turns);
    return s;
  }

  it("The Black File, charged from 1 to 2, gets its third counter as the next turn begins and is removed from the game", () => {
    const s = charge(window(file(1)), FILE);
    expect(power(s, FILE)).toBe(2);
    expect(zone(nextTurn(s), FILE)).toBe("removed-from-game");
  });

  it("The Black File, charged from 2 to 3, stays installed until the next turn begins", () => {
    const s = charge(window(file(2)), FILE);
    expect(power(s, FILE)).toBe(3);
    expect(installed(toRunnerAction(s), FILE)).toBe(true);
    expect(zone(nextTurn(s), FILE)).toBe("removed-from-game");
  });

  it("control: The Black File with no charge is still installed with 2 as its second turn begins", () => {
    expect(installed(file(2), FILE)).toBe(true);
  });

  /** Time Bomb with 1 counter, and two Stoneship Chart Rooms. */
  function bomb(): GameState {
    let s = toRunnerAction(start([], ["time-bomb", ...rooms(2)]));
    s = install(s, room(1), room(2));
    s = toRunnerAction(
      walk(act(s, { type: "basic_run", serverId: "archives" }), (x) => !x.run),
    );
    s = install(s, BOMB);
    expect(power(s, BOMB)).toBe(1);
    return s;
  }

  it("Time Bomb, charged twice to 3, stays installed until the next turn begins, then is trashed and the Corp trashes 3 cards", () => {
    let s = charge(charge(bomb(), BOMB, 1), BOMB, 2);
    expect(power(s, BOMB)).toBe(3);
    expect(installed(s, BOMB)).toBe(true);
    s = toCorpAction(endTurn(s));
    const sabotaging = (x: GameState) =>
      legalActions(x).some((a) => a.type === "resolve_sabotage");
    while (s.corp.clicks > 0) s = act(s, GAIN);
    s = walk(s, (x) => sabotaging(x) || x.timingKey === "runner.takeAction");
    expect(sabotaging(s)).toBe(true);
    const cards = (x: GameState) => x.corp.hand.length + x.corp.deck.length;
    const after = toRunnerAction(
      step(s, {
        type: "resolve_sabotage",
        hqCardIds: s.corp.hand.slice(0, 3),
      }),
    );
    expect(cards(s) - cards(after)).toBe(3);
    expect(zone(after, BOMB)).toBe("runner:heap");
  });

  it("control: Time Bomb, charged once to 2, gets its third counter as the next turn begins and stays", () => {
    const after = nextTurn(charge(bomb(), BOMB));
    expect(power(after, BOMB)).toBe(3);
    expect(installed(after, BOMB)).toBe(true);
  });

  /** Stim Dealer after its first turn began: 1 counter, a fifth click. */
  function dealer(): GameState {
    let s = toRunnerAction(
      start([], ["stim-dealer", "corroder", "corroder", ...rooms(1)]),
    );
    s = nextTurn(install(s, DEALER, room(1)));
    expect(power(s, DEALER)).toBe(1);
    expect(s.runner.clicks).toBe(5);
    return s;
  }

  it("Stim Dealer, charged from 1 to 2, does 1 core damage as the next turn begins and gives no click", () => {
    const s = charge(window(dealer()), DEALER);
    expect(s.runner.coreDamage).toBe(0);
    const after = nextTurn(s);
    expect(after.runner.coreDamage).toBe(1);
    expect(after.runner.clicks).toBe(4);
    expect(power(after, DEALER)).toBe(0);
  });

  it("control: Stim Dealer with no charge gives its second click and does no damage", () => {
    const after = nextTurn(dealer());
    expect(after.runner.coreDamage).toBe(0);
    expect(after.runner.clicks).toBe(5);
    expect(power(after, DEALER)).toBe(2);
  });

  it("Earthrise Hotel, charged from 1 to 2, lasts one turn more: 2 cards on each of two turns, then it is trashed (CR 10.9.1)", () => {
    const HOTEL = "earthrise-hotel-1";
    let s = toRunnerAction(start([], ["earthrise-hotel", ...rooms(1)]));
    s = nextTurn(nextTurn(install(s, HOTEL, room(1))));
    expect(power(s, HOTEL)).toBe(1);
    s = charge(window(s), HOTEL);
    for (const left of [1, 0]) {
      const next = nextTurn(s);
      expect(s.runner.deck.length - next.runner.deck.length).toBe(2);
      expect(power(next, HOTEL)).toBe(left);
      expect(zone(next, HOTEL)).toBe(left ? "runner:installed" : "runner:heap");
      s = next;
    }
  });
});

describe("an icebreaker's strength counts a charged counter at once (CR 10.10.1, 3.9.5a)", () => {
  interface Row {
    breaker: string;
    ice: string;
    /** From the Runner's first action to the breaker with `counters`. */
    ready: (s: GameState, id: string) => GameState;
    counters: number;
    /** Subroutines it can break before and after the charge. */
    before: number;
    after: number;
  }
  const rows: Row[] = [
    {
      breaker: "hyperbaric", // 0, +1 each, against strength 2
      ice: "enigma",
      ready: (s, id) => install(s, id),
      counters: 1,
      before: 0,
      after: 2,
    },
    {
      breaker: "study-guide",
      ice: "enigma",
      ready: (s, id) => act(install(s, id), use(id, "study-guide-power")),
      counters: 1,
      before: 0,
      after: 2,
    },
    {
      breaker: "atman", // "only ... ice of exactly equal strength"
      ice: "enigma",
      ready: (s, id) =>
        act(
          act(s, {
            type: "basic_install",
            cardId: id,
            destination: { kind: "installed" },
          }),
          { type: "choose_option", optionId: "spend-power:2" },
        ),
      counters: 2,
      before: 2,
      after: 0,
    },
    {
      breaker: "puffer", // 2, +1 each, against strength 4
      ice: "ichi-1-0",
      ready: (s, id) => takeOffer(act(install(s, id), use(id, "puffer-power"))),
      counters: 1,
      before: 0,
      after: 3,
    },
  ];

  it.each(rows)(
    "$breaker with $counters, charged as it encounters $ice: it could break $before subroutines, and now $after",
    ({ breaker, ice, ready, counters, before, after }) => {
      const id = `${breaker}-1`;
      let s = ready(behindIce(ice, [breaker, ...rooms(1)]), id);
      s = meet(nextTurn(install(s, room(1))), ice);
      expect(power(s, id)).toBe(counters);
      expect(breakable(s, id)).toBe(before);
      const charged = charge(s, id);
      expect(power(charged, id)).toBe(counters + 1);
      expect(breakable(charged, id)).toBe(after);
    },
  );
});

describe("a charge changes the Runner's hand size and memory at once (CR 10.10.1, 3.9.3c, 10.3.1e)", () => {
  it("Hippocampic Mechanocytes: 2 counters give a maximum hand size of 7, and a charge 8, for both seats", () => {
    const HIPPO = "hippocampic-mechanocytes-1";
    const size = (s: GameState) => [
      getPublicView(s, "runner").self.maxHandSize,
      getPublicView(s, "corp").opponent.maxHandSize,
    ];
    const s = install(
      toRunnerAction(
        start([], ["hippocampic-mechanocytes", "corroder", ...rooms(1)]),
      ),
      room(1),
      HIPPO,
    );
    expect(size(s)).toEqual([7, 7]);
    const after = charge(s, HIPPO);
    expect(power(after, HIPPO)).toBe(3);
    expect(size(after)).toEqual([8, 8]);
  });

  const PUFFER = "puffer-1";
  /** Puffer (1 counter, 2 MU) beside `others`, 1 MU each; the limit is 4. */
  function puffer(...others: string[]): GameState {
    let s = toRunnerAction(start([], ["puffer", ...others, ...rooms(1)]));
    s = installAll(s, PUFFER, room(1), ...others.map((d) => `${d}-1`));
    s = nextTurn(s);
    return takeOffer(act(s, use(PUFFER, "puffer-power")));
  }

  it.each([
    { others: ["corroder", "study-guide"], how: "is the only card to charge" },
    { others: ["corroder", "hyperbaric"], how: "is chosen over Hyperbaric" },
  ])(
    "Puffer $how: charged to 3 MU beside two other programs it goes over the limit of 4, and the Runner must trash a program before anything else",
    ({ others }) => {
      const s = puffer(...others);
      expect(s.runner.discardPile).toEqual([]);
      const charged = charge(s, PUFFER);
      expect(power(charged, PUFFER)).toBe(2);
      expect(overLimit(charged)).toBe(true);
      const after = act(charged, {
        type: "choose_option",
        optionId: charged.pendingChoice!.options.find((o) =>
          o.id.includes("corroder-1"),
        )!.id,
      });
      expect(after.runner.discardPile).toEqual([room(1), "corroder-1"]);
      expect(after.pendingChoice).toBeNull();
    },
  );

  it("control: beside one other program, Puffer charged to 3 MU fills the limit exactly and nothing is trashed", () => {
    const after = charge(puffer("corroder"), PUFFER);
    expect(power(after, PUFFER)).toBe(2);
    expect(after.pendingChoice).toBeNull();
    expect(after.runner.discardPile).toEqual([room(1)]);
    expect(installed(after, "corroder-1")).toBe(true);
  });
});

describe("Helium-3 Deposit places 2 power counters on another Corp card that counts them (CR 1.9.2b)", () => {
  const placeNone: Action = {
    type: "choose_option",
    optionId: "helium3-decline",
  };
  const place = (n: number, id: string): Action => ({
    type: "choose_option",
    optionId: `helium3-${n}:${id}`,
  });

  it("Dr. Vientiane Keeling: the Runner's maximum hand size drops by 2 at once", () => {
    const KEELING = "dr-vientiane-keeling-1";
    const size = (s: GameState) => getPublicView(s, "runner").self.maxHandSize;
    let s = start(["dr-vientiane-keeling", "helium-3-deposit"], []);
    s = rez(corpInstall(s, KEELING, "new"), KEELING);
    expect(size(s)).toBe(4);
    s = installAndScore(s, HELIUM);
    const before = size(s);
    expect(before).toBe(5 - power(s, KEELING));
    const after = act(s, place(2, KEELING));
    expect(size(after)).toBe(before - 2);
  });

  /** `ice` was met and rezzed once on Archives; then Helium-3 is scored. */
  function scored(ice: string): GameState {
    let s = behindIce(ice, ["corroder"], ["helium-3-deposit"]);
    s = meet(install(s, "corroder-1"), ice);
    s = toRunnerAction(walk(s, (x) => !x.run));
    return installAndScore(toCorpAction(endTurn(s)), HELIUM);
  }

  // Printed subroutines besides those the counters give, and the pumps
  // Corroder needs to reach the ice's strength.
  const GAINERS = [
    { ice: "echo", printed: 0, pumps: 0 },
    { ice: "envelopment", printed: 1, pumps: 3 },
  ];
  /** How many of `ice`'s subroutines Corroder can break when it is next met. */
  function subroutines(s: GameState, ice: string, pumps: number): number {
    const met = times(pumps, meet(toRunnerAction(s), ice), (x) =>
      act(x, use("corroder-1", "corroder-pump")),
    );
    return breakable(met, "corroder-1");
  }

  it.each(GAINERS)(
    "$ice gains 2 more 'End the run' subroutines, all there in the next encounter",
    ({ ice, printed, pumps }) => {
      const s = scored(ice);
      const had = power(s, `${ice}-1`);
      expect(had).toBeGreaterThan(0);
      const placed = act(s, place(2, `${ice}-1`));
      expect(power(placed, `${ice}-1`)).toBe(had + 2);
      expect(subroutines(placed, ice, pumps)).toBe(had + 2 + printed);
    },
  );

  it.each(GAINERS)(
    "control: with nothing placed, $ice has one for each counter it had",
    ({ ice, printed, pumps }) => {
      const s = scored(ice);
      expect(subroutines(act(s, placeNone), ice, pumps)).toBe(
        power(s, `${ice}-1`) + printed,
      );
    },
  );

  it("Quicksand, met once, is at strength 4 when it is met again: Corroder (2) needs 2 pumps", () => {
    const s = scored("quicksand");
    expect(power(s, "quicksand-1")).toBe(1);
    const placed = act(s, place(2, "quicksand-1"));
    expect(subroutines(placed, "quicksand", 1)).toBe(0);
    expect(subroutines(placed, "quicksand", 2)).toBe(1);
  });

  it("control: with nothing placed, Quicksand is at strength 2 when it is met again and Corroder needs no pump", () => {
    const s = act(scored("quicksand"), placeNone);
    expect(subroutines(s, "quicksand", 0)).toBe(1);
  });

  it("Cold Site Server with 1 counter and 2 more: a run there costs 3 more clicks and 3 credits, and nothing extra once its counters are gone (CR 1.16.1)", () => {
    const SITE = "cold-site-server-1";
    let s = start(["cold-site-server", "helium-3-deposit"], []);
    s = rez(corpInstall(s, SITE, "new"), SITE);
    s = advance(corpInstall(s, HELIUM, "new"), HELIUM);
    s = toCorpAction(endTurn(toRunnerAction(s)));
    s = advance(advance(s, HELIUM), HELIUM);
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = act(s, use(SITE, "cold-site-power"));
    s = score(advance(s, HELIUM), HELIUM);
    expect(power(s, SITE)).toBe(1);

    const run: Action = { type: "basic_run", serverId: serverOf(s, SITE) };
    const cost = (x: GameState) => {
      const after = act(x, run);
      return [
        x.runner.clicks - after.runner.clicks,
        x.runner.credits - after.runner.credits,
      ];
    };
    // 1 click for the run, and 1 more and 1 credit for each counter.
    const placed = toRunnerAction(endTurn(act(s, place(2, SITE))));
    expect(cost(placed)).toEqual([4, 3]);
    expect(cost(toRunnerAction(endTurn(act(s, placeNone))))).toEqual([2, 1]);
    // "When your turn begins, remove all hosted power counters."
    const cleared = toCorpAction(endTurn(placed));
    expect(power(cleared, SITE)).toBe(0);
    expect(cost(toRunnerAction(endTurn(cleared)))).toEqual([1, 0]);
  });
});

/**
 * CR 9.5.5: counters on a card its own [trash] cost uninstalls are set aside,
 * and the ability still finds them as if they were hosted. Estelle Moon is in
 * tests/rulings/rulings-2-asset-1.test.ts.
 */
describe("a [trash] ability counts the power counters its own cost set aside (CR 9.5.5)", () => {
  /** A rezzed asset with `n` power counters, at the Corp's action. */
  function asset(defId: string, n: number): GameState {
    const id = `${defId}-1`;
    const s = rez(corpInstall(start([defId], []), id, "new"), id);
    placePowerCounters(s, s.cards[id]!, n);
    return s;
  }

  it.each([
    ["nasx", "nasx-cash-out"],
    ["alix-t4lb07", "alix-cash"],
  ])("%s with 3 counters gains 6 credits", (defId, abilityId) => {
    const s = asset(defId, 3);
    const after = act(s, use(`${defId}-1`, abilityId));
    expect(after.corp.credits - s.corp.credits).toBe(6);
    expect(zone(after, `${defId}-1`)).toBe("corp:archives");
    expect(power(after, `${defId}-1`)).toBe(0);
  });

  it("Prāna Condenser with 3 counters does 3 net damage", () => {
    const s = asset("prana-condenser", 3);
    setZone(
      s,
      "runner:grip",
      Array.from({ length: 5 }, () =>
        putCard(s, "sure-gamble", "runner:grip"),
      ).map((c) => c.id),
    );
    const after = act(s, use("prana-condenser-1", "prana-discharge"));
    const done = after.pendingDamage
      ? act(after, { type: "accept_damage" })
      : after;
    expect(done.runner.hand).toHaveLength(2);
  });

  it("Clan Vengeance with 2 counters trashes 2 cards from HQ, and nothing later counts them again", () => {
    let s = toRunnerAction(
      endTurn(start(Array<string>(4).fill("hedge-fund"), ["clan-vengeance"])),
    );
    s = install(s, "clan-vengeance-1");
    placePowerCounters(s, s.cards["clan-vengeance-1"]!, 2);
    const before = s.corp.hand.length;
    s = act(s, use("clan-vengeance-1", "clan-vengeance-trash-hq"));
    expect(before - s.corp.hand.length).toBe(2);
    expect(zone(s, "clan-vengeance-1")).toBe("runner:heap");
    expect(s.resolvingSetAsidePower).toBeUndefined();
  });
});
