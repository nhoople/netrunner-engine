/**
 * Charge (CR 10.10): "To charge is to place 1 power counter on a card that
 * already has at least 1 hosted power counter." These positions charge in the
 * middle of an encounter and on the Corp's turn, charge in one window with
 * abilities that place counters, and try to charge cards that have run out,
 * have left play, have lost their abilities or are not installed. Written from
 * the Comprehensive Rules and the printed cards alone.
 *
 * Every game is set up by legal actions from the starting hands
 * (tests/helpers/game.ts). Both players' credits are set once, at the first
 * action, since how they got them is not what the tests are about.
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
import type { ServerId } from "../../../src/state/types/servers.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  optionFor,
  passRun,
  rez,
  runToAccess,
  runnerInstall,
  score,
  serverOf,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const AARON = "aaron-marron-1";
const ABOVE = "above-the-law-1";
const CERBERUS = "cerberus-lady-h1-1";
const CORRODER = "corroder-1";
const CURUPIRA = "curupira-1";
const D4V1D = "d4v1d-1";
const DAEG = "daeg-first-net-cat-1";
const ENIGMA = "enigma-1";
const FLUX = "flux-capacitor-1";
const GORDIAN = "gordian-blade-1";
const HADRIAN = "hadrians-wall-1";
const HOTEL = "earthrise-hotel-1";
const ICE_WALL = "ice-wall-1";
const KASI = "kasi-string-1";
const MAGNET = "magnet-1";
const PAD = "pad-campaign-1";
const REX = "rex-campaign-1";
const SPREE = "spree-1";
const STONESHIP = "stoneship-chart-room-1";
const TAKEOVER = "hostile-takeover-1";
const WORKSHOP = "personal-workshop-1";

/** The Corp's first action, with exactly these cards in HQ and the grip. */
function start(
  hq: readonly string[],
  grip: readonly string[],
  runnerIdentity = "the-catalyst-convention-breaker",
): GameState {
  const s = newGame({
    // Neither identity has an ability, unless the test names one.
    corpIdentity: "the-syndicate-profit-over-principle",
    runnerIdentity,
    // Enough to draw from, and nothing the Runner can steal or trash.
    rd: Array<string>(12).fill("hedge-fund"),
    stack: Array<string>(8).fill("sure-gamble"),
  });
  setZone(
    s,
    "corp:hq",
    hq.map((d) => putCard(s, d, "corp:hq").id),
  );
  setZone(
    s,
    "runner:grip",
    grip.map((d) => putCard(s, d, "runner:grip").id),
  );
  s.corp.credits = 40;
  s.runner.credits = 40;
  return s;
}

const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/** Whether the option `optionId` names the card `id`. */
const names = (optionId: string, id: string) =>
  optionId === id || new RegExp(`[-:|]${id}$`).test(optionId);

/** Which of `ids` the open choice names in its options. */
const offered = (s: GameState, ...ids: string[]) =>
  anyOrder(
    ids.filter((id) =>
      (s.pendingChoice?.options ?? []).some((o) => names(o.id, id)),
    ),
  );

/** Install a trojan from the grip on a piece of ice. */
const installOnIce = (s: GameState, cardId: string, iceId: string) =>
  act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "host_ice", iceId },
  });

/** Use the paid ability `abilityId` of an installed card, listed right now. */
const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

const STONESHIP_CHARGE = use(STONESHIP, "stoneship-charge");

/** Run `server` to the encounter with its one piece of ice, `ice`. */
const encounter = (s: GameState, server: ServerId, ice: string) =>
  startRun(s, server, "encounter_ice", 0, { rez: [ice] });

/** The cards in play with at least 1 power counter, and how many. */
const counters = (s: GameState) =>
  Object.fromEntries(
    Object.keys(s.cards)
      .filter((id) => power(s, id) > 0 && zone(s, id) !== "runner:heap")
      .map((id) => [id, power(s, id)]),
  );

/**
 * From the point where a player is charging a card (their offer accepted):
 * which cards could be chosen, and the state once `wanted` is charged. With
 * one valid target no question need open: the card charged is the choice, the
 * one with more counters than in `without`, the state with no charge.
 */
function chargeOne(without: GameState, s: GameState, wanted: string) {
  if (!s.pendingChoice) {
    const charged = Object.keys(s.cards).filter(
      (id) => power(s, id) > power(without, id),
    );
    return { choices: charged, s };
  }
  const choices = offered(s, ...Object.keys(s.cards));
  const option = s.pendingChoice.options.find((o) => names(o.id, wanted));
  if (!option) {
    throw new Error(`${wanted} cannot be charged (${choices.join(", ")})`);
  }
  return { choices, s: act(s, { type: "choose_option", optionId: option.id }) };
}

/** Accept the open "you may charge" and charge `wanted`. */
const acceptCharge = (s: GameState, wanted: string) =>
  chargeOne(declineOffer(s), takeOffer(s), wanted);

/** Trash Stoneship Chart Room to charge `wanted`, right now. */
const stoneshipCharge = (s: GameState, wanted: string) =>
  chargeOne(s, act(s, STONESHIP_CHARGE), wanted);

describe("Stoneship Chart Room charges outside the Runner's own action window (CR 9.5.2f, 10.10.1, 10.10.2)", () => {
  /** The Runner's turn 1: Stoneship and Cerberus "Lady" H1 (4 counters) installed, unrezzed Ice Wall on HQ. */
  function ready(): GameState {
    let s = corpInstall(
      start(
        ["ice-wall", "hedge-fund"],
        ["stoneship-chart-room", "cerberus-lady-h1"],
      ),
      ICE_WALL,
      { ice: "hq" },
    );
    s = runnerInstall(endTurn(s), STONESHIP);
    s = runnerInstall(s, CERBERUS);
    expect(power(s, CERBERUS)).toBe(4);
    return s;
  }

  it("in the middle of an encounter the Runner may charge Cerberus and spend a counter at once to break Ice Wall, and the run goes on (CR 9.5.2f, 10.10.1)", () => {
    const s = encounter(ready(), "hq", ICE_WALL);
    const charged = stoneshipCharge(s, CERBERUS);
    expect(charged.choices).toEqual([CERBERUS]);
    expectStateDelta(s, charged.s, {
      [`cards.${CERBERUS}.powerCounters`]: { from: 4, to: 5 },
      [`cards.${STONESHIP}.zone`]: { to: "runner:heap" },
    });
    const broken = act(charged.s, use(CERBERUS, "cerberus-lady-h1-break"));
    expect(power(broken, CERBERUS)).toBe(4);
    // Ice Wall's "End the run" does not resolve: the run reaches HQ.
    const inside = walk(broken, (x) => !x.run || !!x.run.successful);
    expect(inside.run?.successful).toBe(true);
  });

  it("control: without the charge the same break leaves Cerberus with 3 counters", () => {
    const s = encounter(ready(), "hq", ICE_WALL);
    const broken = act(s, use(CERBERUS, "cerberus-lady-h1-break"));
    expect(power(broken, CERBERUS)).toBe(3);
    expect(zone(broken, STONESHIP)).toBe("runner:installed");
  });

  it("in a paid ability window on the Corp's turn the Runner may charge Cerberus (CR 9.5.2f)", () => {
    let s = endTurn(ready());
    expect(s.activeSide).toBe("corp");
    s = step(s, { type: "basic_gain_credit" });
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "use_paid_ability" && a.cardId === STONESHIP,
      ),
    );
    expect(s.activeSide).toBe("corp");
    const charged = stoneshipCharge(s, CERBERUS);
    expectStateDelta(s, charged.s, {
      [`cards.${CERBERUS}.powerCounters`]: { from: 4, to: 5 },
      [`cards.${STONESHIP}.zone`]: { to: "runner:heap" },
    });
  });
});

describe("Daeg, First Net-Cat and Aaron Marrón both see one agenda (CR 9.2.8d, 10.10.2, 1.15.2)", () => {
  const LABELS = ["Aaron Marrón", "Daeg, First Net-Cat"];
  const labels = (s: GameState) =>
    anyOrder(s.pendingChoice?.options.map((o) => o.label));

  /** Aaron (no counters), Daeg and Earthrise Hotel are installed. */
  function installed(s: GameState): GameState {
    for (const id of [AARON, DAEG, HOTEL]) s = runnerInstall(s, id);
    expect(counters(s)).toEqual({ [HOTEL]: 3 });
    return s;
  }
  const hands = () =>
    start(
      ["hostile-takeover"],
      ["aaron-marron", "daeg-first-net-cat", "earthrise-hotel"],
    );

  /** The Runner has just stolen Hostile Takeover. */
  function stolen(): GameState {
    let s = installed(endTurn(corpInstall(hands(), TAKEOVER, "new")));
    s = runToAccess(s, serverOf(s, TAKEOVER), TAKEOVER);
    return takeListed(s, { type: "steal_agenda", cardId: TAKEOVER }).state;
  }

  /** The Corp has just scored Hostile Takeover, and gained its 7 credits. */
  function scored(): GameState {
    let s = installAndScore(installed(endTurn(hands())), TAKEOVER);
    // The Corp's own ability resolves first (CR 9.2.8b).
    if (s.pendingChoice?.chooser === "corp") s = takeOffer(s);
    expect(s.corp.scoreArea).toEqual([TAKEOVER]);
    return s;
  }

  for (const [how, position] of [
    ["stolen", stolen],
    ["scored", scored],
  ] as const) {
    it(`an agenda is ${how}, Aaron Marrón first: he has 2 counters, and Daeg may charge him to 3 (CR 9.2.8d, 10.10.1)`, () => {
      const s = position();
      const hotel = power(s, HOTEL);
      expect(labels(s)).toEqual(LABELS);
      const aaron = act(s, optionFor(s, "Aaron Marrón"));
      expect(counters(aaron)).toEqual({ [AARON]: 2, [HOTEL]: hotel });
      const daeg = acceptCharge(aaron, AARON);
      expect(daeg.choices).toEqual(anyOrder([AARON, HOTEL]));
      expect(counters(daeg.s)).toEqual({ [AARON]: 3, [HOTEL]: hotel });
    });

    it(`an agenda is ${how}, Daeg first: Aaron Marrón has no counter and cannot be charged, only Earthrise Hotel can, and he ends with 2 (CR 10.10.2, 1.15.2)`, () => {
      const s = position();
      const hotel = power(s, HOTEL);
      expect(labels(s)).toEqual(LABELS);
      const first = act(s, optionFor(s, "Daeg, First Net-Cat"));
      // Aaron Marrón's ability is still waiting (CR 9.2.8d).
      expect(power(first, AARON)).toBe(0);
      const daeg = acceptCharge(first, HOTEL);
      expect(daeg.choices).toEqual([HOTEL]);
      expect(counters(daeg.s)).toEqual({ [AARON]: 2, [HOTEL]: hotel + 1 });
    });
  }
});

describe("one break is both the first break for Flux Capacitor and Curupira's full break (CR 6.5.7a, 6.5.7b, 9.2.8d, 10.10.2)", () => {
  /** Curupira has just broken Ice Wall's one subroutine, with Flux Capacitor hosted there and Earthrise Hotel (3) installed. */
  function broken(): GameState {
    let s = corpInstall(
      start(["ice-wall"], ["curupira", "earthrise-hotel", "flux-capacitor"]),
      ICE_WALL,
      { ice: "hq" },
    );
    s = runnerInstall(runnerInstall(endTurn(s), CURUPIRA), HOTEL);
    s = installOnIce(s, FLUX, ICE_WALL);
    s = encounter(s, "hq", ICE_WALL);
    expect(counters(s)).toEqual({ [HOTEL]: 3 });
    return takeListed(s, use(CURUPIRA, "curupira-break")).state;
  }

  it("Curupira first: it has 1 counter, and Flux Capacitor may then charge it to 2 (CR 9.2.8d, 10.10.1)", () => {
    let s = broken();
    if (s.pendingChoice?.options.some((o) => o.label === "Curupira")) {
      s = act(s, optionFor(s, "Curupira"));
    }
    expect(counters(s)).toEqual({ [CURUPIRA]: 1, [HOTEL]: 3 });
    expect(s.pendingChoice?.sourceId).toBe(FLUX);
    const flux = acceptCharge(s, CURUPIRA);
    expect(flux.choices).toEqual(anyOrder([CURUPIRA, HOTEL]));
    expect(counters(flux.s)).toEqual({ [CURUPIRA]: 2, [HOTEL]: 3 });
  });

  it.skip("the Runner may instead resolve Flux Capacitor first: Curupira has no counter yet and cannot be charged, only Earthrise Hotel can, and Curupira ends with 1 (filed, area 11, CR 10.10.2, 9.2.8d)", () => {
    let s = broken();
    if (s.pendingChoice?.options.some((o) => o.label === "Flux Capacitor")) {
      s = act(s, optionFor(s, "Flux Capacitor"));
    }
    expect(s.pendingChoice?.sourceId).toBe(FLUX);
    expect(power(s, CURUPIRA)).toBe(0);
    const flux = acceptCharge(s, HOTEL);
    expect(flux.choices).toEqual([HOTEL]);
    // Curupira's ability needs no answer; it resolves on the way on.
    const after = walk(flux.s, (x) => !x.run);
    expect(counters(after)).toEqual({ [CURUPIRA]: 1, [HOTEL]: 4 });
  });
});

describe("the last power counter pays for the break that lets Flux Capacitor charge (CR 10.10.1, 10.10.2, 9.5.7b)", () => {
  /**
   * D4v1d broke `spent` of Hadrian's Wall's 2 subroutines on the Runner's
   * first turn. On the next, the Runner encounters it again; Earthrise Hotel
   * has 2 counters.
   */
  function secondRun(spent: 1 | 2): GameState {
    let s = corpInstall(
      start(["hadrians-wall"], ["d4v1d", "earthrise-hotel", "flux-capacitor"]),
      HADRIAN,
      { ice: "hq" },
    );
    s = runnerInstall(runnerInstall(endTurn(s), D4V1D), HOTEL);
    s = installOnIce(s, FLUX, HADRIAN);
    s = encounter(s, "hq", HADRIAN);
    for (let i = 0; i < spent; i++) {
      s = act(s, use(D4V1D, "d4v1d-break"));
      if (s.pendingChoice?.sourceId === D4V1D) s = pickFirstSub(s);
      // Flux Capacitor's offer, at the first break only.
      if (i === 0) s = declineOffer(s);
      expect(s.pendingChoice).toBeNull();
    }
    s = walk(s, (x) => !x.run);
    s = toRunnerAction(endTurn(s));
    s = encounter(s, "hq", HADRIAN);
    expect(counters(s)).toEqual({ [D4V1D]: 3 - spent, [HOTEL]: 2 });
    return s;
  }
  const pickFirstSub = (s: GameState) =>
    act(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options[0]!.id,
    });
  function breakOne(s: GameState): GameState {
    s = act(s, use(D4V1D, "d4v1d-break"));
    return s.pendingChoice?.sourceId === D4V1D ? pickFirstSub(s) : s;
  }

  it("D4v1d spends its last counter to break a subroutine: Flux Capacitor may charge Earthrise Hotel but not D4v1d, which stays at 0 (CR 10.10.2)", () => {
    const s = breakOne(secondRun(2));
    expect(s.pendingChoice?.sourceId).toBe(FLUX);
    expect(power(s, D4V1D)).toBe(0);
    const flux = acceptCharge(s, HOTEL);
    expect(flux.choices).toEqual([HOTEL]);
    expect(counters(flux.s)).toEqual({ [HOTEL]: 3 });
  });

  it("control: with 2 counters before the break, D4v1d has 1 left and may be charged back to 2 (CR 10.10.1)", () => {
    const s = breakOne(secondRun(1));
    expect(s.pendingChoice?.sourceId).toBe(FLUX);
    expect(power(s, D4V1D)).toBe(1);
    const flux = acceptCharge(s, D4V1D);
    expect(flux.choices).toEqual(anyOrder([D4V1D, HOTEL]));
    expect(counters(flux.s)).toEqual({ [D4V1D]: 2, [HOTEL]: 2 });
  });
});

describe("Above the Law resolves before Daeg, First Net-Cat (CR 9.2.8b, 9.6.10)", () => {
  /**
   * The Corp has just scored Above the Law. Earthrise Hotel, with 3
   * counters, is installed, and so is Daeg unless `withDaeg` is false.
   */
  function scored(withDaeg = true): GameState {
    let s = corpInstall(
      start(["above-the-law"], ["daeg-first-net-cat", "earthrise-hotel"]),
      ABOVE,
      "new",
    );
    s = endTurn(s);
    if (withDaeg) s = runnerInstall(s, DAEG);
    s = endTurn(runnerInstall(s, HOTEL));
    for (let i = 0; i < 3; i++) s = advance(s, ABOVE);
    s = score(s, ABOVE);
    expect(s.corp.scoreArea).toEqual([ABOVE]);
    expect(counters(s)).toEqual({ [HOTEL]: 3 });
    return s;
  }

  /** Who is asked, and by which card. */
  const asked = (s: GameState) =>
    s.pendingChoice && {
      chooser: s.pendingChoice.chooser,
      sourceId: s.pendingChoice.sourceId,
    };

  /** The Corp trashes `id` with Above the Law. */
  function trashing(id: string, withDaeg = true): GameState {
    let s = scored(withDaeg);
    // The active player's abilities come first (CR 9.2.8b).
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: ABOVE });
    if (offered(s, id).length === 0) s = takeOffer(s);
    // With one resource installed, no second question need open.
    const option = s.pendingChoice?.options.find((o) => names(o.id, id));
    if (option) s = act(s, { type: "choose_option", optionId: option.id });
    expect(zone(s, id)).toBe("runner:heap");
    return s;
  }

  it.skip("the Corp trashes Daeg: its waiting ability is lost, no charge is offered, and Earthrise Hotel keeps 3 counters (filed, area 11, CR 9.6.10)", () => {
    const s = trashing(DAEG);
    expect(s.pendingChoice).toBeNull();
    expect(counters(s)).toEqual({ [HOTEL]: 3 });
    // No choice opens before the Runner's next action either, where the
    // Hotel has removed 1 as the turn began.
    expect(counters(toRunnerAction(s))).toEqual({ [HOTEL]: 2 });
  });

  it("control: with no Daeg installed, the Corp may trash Earthrise Hotel with Above the Law", () => {
    expect(counters(trashing(HOTEL, false))).toEqual({});
  });

  it.skip("the Corp is asked first, trashes nothing, and then Daeg may charge Earthrise Hotel to 4 (filed, area 11, CR 9.2.8b, 10.10.1)", () => {
    let s = scored();
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: ABOVE });
    s = declineOffer(s);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: DAEG });
    const daeg = acceptCharge(s, HOTEL);
    expect(daeg.choices).toEqual([HOTEL]);
    expect(counters(daeg.s)).toEqual({ [HOTEL]: 4 });
  });

  it.skip("the Corp trashes Earthrise Hotel, the only card with counters: Daeg stays installed and nothing can be charged (filed, area 11, CR 10.10.1, 10.10.2)", () => {
    let s = trashing(HOTEL);
    // Daeg's ability may still ask, but it has no card to name.
    if (s.pendingChoice) {
      expect(s.pendingChoice.sourceId).toBe(DAEG);
      s = takeOffer(s);
      expect(s.pendingChoice).toBeNull();
    }
    expect(zone(s, DAEG)).toBe("runner:installed");
    expect(counters(s)).toEqual({});
  });
});

describe('a card with power counters that is not one of "your installed cards" cannot be charged (CR 10.10.2)', () => {
  /** As Captain Padma Isbister, Spree is played on R&D: the first run on R&D this turn has begun. */
  function spreeOnRd(withHotel: boolean): GameState {
    let s = endTurn(
      start(
        [],
        ["spree", "earthrise-hotel"],
        "captain-padma-isbister-intrepid-explorer",
      ),
    );
    if (withHotel) s = runnerInstall(s, HOTEL);
    s = act(s, { type: "play_event", cardId: SPREE, serverId: "rd" });
    expect(s.run?.attackedServerId).toBe("rd");
    expect(power(s, SPREE)).toBe(3);
    return s;
  }

  it("Captain Padma Isbister may charge Earthrise Hotel as Spree's run on R&D begins, but not Spree, an event in the play area (CR 8.6.7a)", () => {
    const s = spreeOnRd(true);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const padma = acceptCharge(s, HOTEL);
    expect(padma.choices).toEqual([HOTEL]);
    expect(counters(padma.s)).toEqual({ [HOTEL]: 4, [SPREE]: 3 });
  });

  it("with no installed card to charge, Spree still has exactly 3 counters once the run has begun (CR 8.6.7a, 10.10.2)", () => {
    let s = spreeOnRd(false);
    if (s.pendingChoice) s = takeOffer(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).not.toBeNull();
    expect(counters(s)).toEqual({ [SPREE]: 3 });
  });

  it("Corroder hosted on Personal Workshop with 2 counters is not installed: Stoneship may charge Earthrise Hotel but not Corroder (CR 1.13.2a)", () => {
    let s = endTurn(
      start(
        [],
        [
          "personal-workshop",
          "stoneship-chart-room",
          "earthrise-hotel",
          "corroder",
        ],
      ),
    );
    for (const id of [HOTEL, WORKSHOP, STONESHIP]) s = runnerInstall(s, id);
    s = act(s, use(WORKSHOP, "personal-workshop-host"));
    if (s.pendingChoice) s = takeOffer(s);
    expect(s.cards[CORRODER]!.hostId).toBe(WORKSHOP);
    expect(counters(s)).toEqual({ [CORRODER]: 2, [HOTEL]: 3 });
    const { choices, s: after } = stoneshipCharge(s, HOTEL);
    expect(choices).toEqual([HOTEL]);
    expect(counters(after)).toEqual({ [CORRODER]: 2, [HOTEL]: 4 });
  });

  it("the Corp's rezzed Rex Campaign with 3 counters is not the Runner's card: Stoneship may charge Earthrise Hotel but not Rex Campaign (CR 10.10.2)", () => {
    let s = corpInstall(
      start(["rex-campaign"], ["stoneship-chart-room", "earthrise-hotel"]),
      REX,
      "new",
    );
    s = endTurn(rez(s, REX));
    s = runnerInstall(runnerInstall(s, STONESHIP), HOTEL);
    expect(counters(s)).toEqual({ [HOTEL]: 3, [REX]: 3 });
    const { choices, s: after } = stoneshipCharge(s, HOTEL);
    expect(choices).toEqual([HOTEL]);
    expect(counters(after)).toEqual({ [HOTEL]: 4, [REX]: 3 });
  });
});

describe("a charge gives Kasi String its 4th counter (CR 10.10.1, 10.3.1c, 1.17.3f)", () => {
  /**
   * The Runner stole Merger (3 points for the Runner) and `second` on turn 1,
   * then on each of `turns` turns breached PAD Campaign's server without
   * trashing it, and Kasi String was given a counter each time. Daeg and
   * Earthrise Hotel are installed too, after the steals.
   */
  function afterBreaches(
    second: "merger" | "offworld-office",
    turns = 3,
  ): GameState {
    const other = second === "merger" ? "merger-2" : "offworld-office-1";
    let s = start(
      ["pad-campaign", "merger", second],
      [
        "kasi-string",
        "stoneship-chart-room",
        "daeg-first-net-cat",
        "earthrise-hotel",
      ],
    );
    for (const id of [PAD, "merger-1", other]) s = corpInstall(s, id, "new");
    s = runnerInstall(runnerInstall(endTurn(s), KASI), STONESHIP);
    for (const id of ["merger-1", other]) {
      s = act(s, { type: "basic_run", serverId: serverOf(s, id) });
      s = walk(s, (x) => !x.run);
    }
    expect(anyOrder(s.runner.scoreArea)).toEqual(anyOrder(["merger-1", other]));
    for (let turn = 1; turn <= turns; turn++) {
      s = toRunnerAction(endTurn(toCorpAction(s)));
      if (turn === 1) s = runnerInstall(s, DAEG);
      if (turn === 3) s = runnerInstall(s, HOTEL);
      s = act(s, { type: "basic_run", serverId: serverOf(s, PAD) });
      s = walk(s, (x) => !x.run || !!x.pendingChoice);
      if (s.done) return s;
      // "You may place 1 power counter on this resource."
      if (s.pendingChoice) s = takeOffer(s);
      if (s.done) return s;
      s = toRunnerAction(s);
      if (turn < 4) expect(power(s, KASI)).toBe(turn);
    }
    // Another action, so that the paid ability window after it is open.
    s = step(s, { type: "basic_gain_credit" });
    return s;
  }
  const points = (s: GameState) => getPublicView(s, "runner").self.scorePoints;

  it("with 6 points, charging Kasi String from 3 counters to 4 adds it to the Runner's score area worth 1, and the Runner wins at once with 7 (CR 10.3.1c)", () => {
    const s = afterBreaches("merger");
    expect(points(s)).toBe(6);
    const { choices, s: after } = stoneshipCharge(s, KASI);
    expect(choices).toEqual(anyOrder([HOTEL, KASI]));
    expect(after.runner.scoreArea).toContain(KASI);
    expect(points(after)).toBe(7);
    expect(after.done).toBe(true);
    expect(getPublicView(after, "corp").winner).toBe("runner");
  });

  it("control: a 4th counter from the Runner's 4th such run adds Kasi String to their score area", () => {
    const s = afterBreaches("offworld-office", 4);
    expect(s.runner.scoreArea).toContain(KASI);
    expect(zone(s, KASI)).toBe("runner:score");
  });

  it("Kasi String leaves its power counters behind when it goes to the score area (CR 1.12.1, 10.1.3)", () => {
    const s = afterBreaches("offworld-office", 4);
    expect(zone(s, KASI)).toBe("runner:score");
    expect(power(s, KASI)).toBe(0);
  });

  it("without a charge too, Kasi String is worth 1 point in the Runner's score area: 5 points become 6 (CR 1.17.3f)", () => {
    expect(points(afterBreaches("offworld-office", 4))).toBe(6);
  });

  it("without a charge too, Kasi String takes the Runner from 6 points to 7, which wins (CR 1.17.3f, 10.3.1c)", () => {
    const won = afterBreaches("merger", 4);
    expect(points(won)).toBe(7);
    expect(getPublicView(won, "corp").winner).toBe("runner");
  }, 20_000);

  it("with 5 points, the charge gives the Runner 6 and the game goes on, and Daeg does not see Kasi String as an agenda scored or stolen (CR 1.17.3f)", () => {
    const s = afterBreaches("offworld-office");
    expect(points(s)).toBe(5);
    const { s: after } = stoneshipCharge(s, KASI);
    expect(after.runner.scoreArea).toContain(KASI);
    expect(zone(after, KASI)).not.toBe("runner:installed");
    expect(points(after)).toBe(6);
    expect(after.done).toBe(false);
    // Daeg could charge Earthrise Hotel, but is not asked.
    expect(zone(after, DAEG)).toBe("runner:installed");
    expect(after.pendingChoice).toBeNull();
    expect(power(after, HOTEL)).toBe(3);
  });
});

describe("Magnet takes Flux Capacitor's ability away before the break (CR 9.6.5b)", () => {
  /**
   * Flux Capacitor is hosted on `host`; the Runner has run R&D, protected by
   * `ice`, and broken its first subroutine with Gordian Blade.
   */
  function broken(ice: "magnet" | "enigma", host: string): GameState {
    let s = start(
      ["ice-wall", ice],
      ["flux-capacitor", "earthrise-hotel", "gordian-blade"],
    );
    s = corpInstall(s, ICE_WALL, { ice: "hq" });
    s = corpInstall(s, `${ice}-1`, { ice: "rd" });
    s = installOnIce(endTurn(s), FLUX, host);
    s = runnerInstall(runnerInstall(s, HOTEL), GORDIAN);
    s = startRun(s, "rd", "encounter_ice", 0, {
      rez: [`${ice}-1`],
      // Magnet: "choose 1 installed program hosted on a piece of ice".
      answer: (x) =>
        x.pendingChoice!.options.find((o) => o.id.includes(FLUX))?.id,
    });
    if (ice === "magnet") s = act(s, use(GORDIAN, "gordian-pump"));
    expect(s.cards[FLUX]!.hostId).toBe(`${ice}-1`);
    expect(counters(s)).toEqual({ [HOTEL]: 3 });
    return act(s, {
      type: "break_subroutine",
      breakerId: GORDIAN,
      subIndex: 0,
    });
  }

  it("Magnet is rezzed and takes Flux Capacitor from Ice Wall: breaking Magnet's subroutine offers no charge (CR 9.6.5b)", () => {
    const s = broken("magnet", ICE_WALL);
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, FLUX)).toBe("runner:installed");
    // The run goes on into R&D with no question asked.
    const after = passRun(s);
    expect(after.pendingChoice).toBeNull();
    expect(after.run).toBeNull();
    expect(counters(after)).toEqual({ [HOTEL]: 3 });
    expect(after.cards[FLUX]!.hostId).toBe(MAGNET);
  });

  it("control: on Enigma, a code gate that takes no abilities away, the first break lets Flux Capacitor charge Earthrise Hotel to 4 (CR 10.10.1)", () => {
    const s = broken("enigma", ENIGMA);
    expect(s.pendingChoice?.sourceId).toBe(FLUX);
    const flux = acceptCharge(s, HOTEL);
    expect(flux.choices).toEqual([HOTEL]);
    expect(counters(flux.s)).toEqual({ [HOTEL]: 4 });
  });
});
