/**
 * Second reader, area 12: the cases of `area-12.json` on which cards an
 * advancement counter may be moved to or taken from (a scored agenda, a
 * Runner card), on an upgrade another card moved, on two copies of one
 * optional ability, on counters set aside through a breach their cost sets
 * off, and on power counters on a card that is hosted. One
 * driver per case. A driver builds the position by legal moves
 * (tests/helpers/game.ts), sets only the credit pools, the Runner's tag and
 * an empty Archives,
 * plays the listed steps and reports. It does not say what should happen.
 * Where the engine does not offer a step, the driver reports that and plays on.
 *
 * The batch's own keys used here (each explained in its `why`):
 * - `legal(<step>)`: whether the open question has the card as an answer the
 *   engine accepts.
 * - `chooser(<step>)`: the player asked the question the step answers, or
 *   "nobody" when play reaches the Corp's next action with no question.
 * - `offers(corp)`: how many times a Reconstruction Contract asks the Corp its
 *   "you may" when the Corp says yes every time. A question of which ability
 *   to trigger first has another source and is not counted.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import {
  advancements,
  cardOption,
  chooser,
  position,
  QUIET,
  TWENTY,
} from "./area-12-corp.drivers.js";
import { meet, runOver } from "./area-12-abilities.drivers.js";
import {
  accessInRemote,
  attempt,
  inRemote,
  names,
  option,
  playStep,
  runnerAction,
  withNumbers,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import {
  ability,
  accessedAfter,
  accessMark,
  debug,
  idle,
  raw,
  spendClicks,
  what,
} from "./driving.js";
import type { Report } from "./harness.js";

const CONTRACTS = ["reconstruction-contract-1", "reconstruction-contract-2"];
const COURIERS = "red-planet-couriers-1";
const CUPELLATION = "cupellation-1";
const GRID = "satellite-grid-1";
const ICE_WALL = "ice-wall-1";
const ISAAC = "isaac-liberdade-1";
const ISOBEL = "api-s-keeper-isobel-1";
const KATI = "kati-jones-1";
const LOTUS = "lotus-haze-1";
const MUMBAD = "mumbad-construction-co-1";
const OBERTH = "oberth-protocol-1";
const PAD = "pad-campaign-1";
const REX = "rex-campaign-1";
const TAKEOVER = "hostile-takeover-1";

/** What the engine waits for, with the open question's answers. */
const shown = (s: GameState): string =>
  `${what(s)} ${s.pendingChoice?.sourceId ?? ""} ${(s.pendingChoice?.options ?? []).map((o) => `${o.id} "${o.label}"`).join(" | ")}`;

/** The Corp's next turn, at its first action, both players on 20 credits. */
const nextTurn = (s: GameState): GameState =>
  withNumbers(toCorpAction(endTurn(s)), TWENTY);

/**
 * The paid ability window after the Corp's first action of the turn (CR
 * 5.6.2), both players on 20 credits. No window comes before that action.
 */
const inWindow = (s: GameState): GameState =>
  withNumbers(raw(s, { type: "basic_gain_credit" }), TWENTY);

/** The Corp uses `cardId`'s paid ability, if the engine offers it. */
function useAbility(
  r: Report,
  label: string,
  s: GameState,
  cardId: string,
): GameState {
  s = playStep(r, label, s, ability(s, cardId));
  debug(label, shown(s));
  return s;
}

/**
 * Answer the open question with `cardId`. With no question open, the engine
 * may have taken its only card without asking: the card's counters differ
 * from `before`, and that is the same choice made.
 */
function pickCard(
  r: Report,
  label: string,
  before: GameState,
  s: GameState,
  cardId: string,
): void {
  if (
    !s.pendingChoice &&
    advancements(s, cardId) !== advancements(before, cardId)
  ) {
    r.fact(`legal(${label})`, true, label);
    r.snap(label, s);
    return;
  }
  playStep(r, label, s, cardOption(s, cardId));
}

// ---------------------------------------------------------------------------
// Which cards a counter may move to or come from
// ---------------------------------------------------------------------------

const mumbadScored: Driver = (r) => {
  let s = newGame({
    ...QUIET,
    hq: ["hostile-takeover", "mumbad-construction-co", "satellite-grid"],
  });
  s = nextTurn(installAndScore(s, TAKEOVER));
  s = rez(corpInstall(s, MUMBAD, "new"), MUMBAD);
  s = nextTurn(rez(corpInstall(s, GRID, "new"), GRID));
  names(r, s, TAKEOVER, MUMBAD, GRID);
  position(s.corp.scoreArea.includes(TAKEOVER), "Hostile Takeover is scored");
  position(advancements(s, TAKEOVER) === 0, "no counter on Hostile Takeover");
  position(advancements(s, MUMBAD) === 1, "1 counter on Mumbad");
  position(!!s.cards[GRID]!.rezzed, "Satellite Grid is rezzed");
  const before = inWindow(s);
  s = useAbility(r, "use-mumbad", before, MUMBAD);
  // Only a probe: the play goes on from the same question.
  playStep(r, "choose-hostile-takeover", s, cardOption(s, TAKEOVER));
  pickCard(r, "choose-satellite-grid", before, s, GRID);
};

const mumbadRunner: Driver = (r) => {
  let s = newGame({
    ...QUIET,
    hq: ["mumbad-construction-co"],
    grip: ["kati-jones"],
  });
  s = endTurn(rez(corpInstall(s, MUMBAD, "new"), MUMBAD));
  s = withNumbers(toCorpAction(runnerInstall(s, KATI)), TWENTY);
  names(r, s, MUMBAD, KATI);
  position(advancements(s, MUMBAD) === 1, "1 counter on Mumbad");
  const before = inWindow(s);
  s = useAbility(r, "use-mumbad", before, MUMBAD);
  pickCard(r, "choose-kati-jones", before, s, KATI);
};

/**
 * The Corp's action, Ice Wall protecting HQ, Kati Jones installed with the 2
 * counters Jemison Astronautics placed there when the rez of Oberth Protocol
 * forfeited Hostile Takeover (1 agenda point plus 1), and `hq` in HQ.
 */
function twoOnKati(...hq: string[]): GameState {
  let s = newGame({
    ...QUIET,
    corpIdentity: "jemison-astronautics-sacrifice-audacity-success",
    hq: ["ice-wall", "hostile-takeover", "oberth-protocol", ...hq],
    grip: ["kati-jones"],
  });
  s = endTurn(corpInstall(s, ICE_WALL, { ice: "hq" }));
  s = withNumbers(toCorpAction(runnerInstall(s, KATI)), TWENTY);
  s = nextTurn(installAndScore(s, TAKEOVER));
  s = rez(corpInstall(s, OBERTH, "new"), OBERTH);
  const onKati = cardOption(s, KATI);
  if (!onKati) throw new Error(`no counters for Kati Jones: ${shown(s)}`);
  return raw(s, onKati);
}

/** Kati Jones has the only advancement counters, 2. */
function onlyKati(s: GameState): void {
  const on = Object.keys(s.cards).filter((id) => advancements(s, id) > 0);
  position(on.join() === KATI, `counters on ${on.join()}`);
  position(advancements(s, KATI) === 2, "2 counters on Kati Jones");
}

const couriers: Driver = (r) => {
  let s = nextTurn(twoOnKati("red-planet-couriers"));
  names(r, s, ICE_WALL, KATI);
  onlyKati(s);
  position(s.corp.clicks === 3, "3 clicks");
  s = attempt(s, { type: "play_operation", cardId: COURIERS });
  debug("couriers", shown(s), `Corp ${s.corp.credits} credits`);
  const onIceWall = cardOption(s, ICE_WALL);
  r.snap("couriers", onIceWall ? attempt(s, onIceWall) : s);
};

const isobel: Driver = (r) => {
  let s = twoOnKati("api-s-keeper-isobel");
  s = rez(corpInstall(s, ISOBEL, "new"), ISOBEL);
  s = withNumbers(spendClicks(endTurn(s)), { corp: 20, runner: 19 });
  s = raw(s, { type: "basic_gain_credit" });
  names(r, s, ISOBEL, KATI);
  onlyKati(s);
  position(!!s.cards[ISOBEL]!.rezzed, "Isobel is rezzed");
  position(s.runner.clicks === 0, "the Runner's last click is spent");
  position(s.runner.credits === 20 && s.corp.credits === 20, "20 credits each");
  const before = s;
  s = walk(s, (x) => x.activeSide === "corp" && (!!x.pendingChoice || idle(x)));
  debug("turn-begins", shown(s));
  r.snap("turn-begins", s);
  r.fact("chooser(isobel-asked)", chooser(s), "isobel-asked");
  r.snap("isobel-asked", s);
  // The engine may ask yes or no first, and which card after that.
  const yes = option(s, /^accept/);
  if (yes && !cardOption(s, KATI)) s = raw(s, yes);
  pickCard(r, "remove-from-kati", before, s, KATI);
};

// ---------------------------------------------------------------------------
// Offers to place 1 counter
// ---------------------------------------------------------------------------

const isaacMoved: Driver = (r) => {
  let s = newGame({
    ...QUIET,
    hq: ["lotus-haze", "isaac-liberdade", "pad-campaign", "ice-wall"],
  });
  s = corpInstall(s, ISAAC, { root: "rd" });
  s = corpInstall(s, PAD, "new");
  s = corpInstall(s, ICE_WALL, { ice: serverOf(s, PAD) });
  s = installAndScore(nextTurn(s), LOTUS);
  s = withNumbers(rez(s, ISAAC), TWENTY);
  names(r, s, LOTUS, ISAAC, PAD, ICE_WALL);
  const remote = serverOf(s, PAD);
  position(s.activeSide === "corp" && !s.pendingChoice, "the Corp's turn");
  position(s.cards[LOTUS]!.agendaCounters === 3, "3 counters on Lotus Haze");
  position(serverOf(s, ISAAC) === "rd", "Isaac is in the root of R&D");
  position(advancements(s, ICE_WALL) === 0, "no counter on Ice Wall");
  const use = ability(s, LOTUS);
  if (!use) throw new Error(`Lotus Haze is not offered: ${shown(s)}`);
  s = raw(s, use);
  // The engine asks which upgrade, then which server.
  for (const part of [new RegExp(`${ISAAC}$`), new RegExp(`${remote}$`)]) {
    debug("lotus-haze", shown(s));
    const answer = option(s, part);
    if (answer) s = raw(s, answer);
  }
  r.snap("lotus-haze", s);
  s = walk(s, (x) => !!x.pendingChoice || idle(x));
  debug("asked-next", shown(s));
  r.fact("chooser(asked-next)", chooser(s), "asked-next");
  r.snap("asked-next", s);
  playStep(r, "place-on-ice-wall", s, option(s, /^place-ice/));
};

const twoContracts: Driver = (r) => {
  let s = newGame({
    ...QUIET,
    hq: [
      "reconstruction-contract",
      "reconstruction-contract",
      "scorched-earth",
    ],
    grip: Array<string>(4).fill("sure-gamble"),
  });
  for (const id of CONTRACTS) s = rez(corpInstall(s, id, "new"), id);
  s = withNumbers(toCorpAction(s), TWENTY);
  // How the Runner got the tag is not part of the case.
  s.runner.tags = 1;
  r.ids.set("Reconstruction Contract A", CONTRACTS[0]!);
  r.ids.set("Reconstruction Contract B", CONTRACTS[1]!);
  position(s.runner.hand.length === 5, `${s.runner.hand.length} cards in grip`);
  for (const id of CONTRACTS) {
    position(!!s.cards[id]!.rezzed && !advancements(s, id), `${id} is ready`);
  }
  s = raw(s, { type: "play_operation", cardId: "scorched-earth-1" });
  r.snap("scorched-earth", s);
  let offers = 0;
  s = walk(s, (x) => idle(x) && !x.pendingDamage, {
    answer: (x) => {
      debug("accept-all", shown(x));
      const { sourceId, options } = x.pendingChoice!;
      const mayDecline = options.some((o) => o.id === "decline");
      if (CONTRACTS.includes(sourceId) && mayDecline) offers += 1;
      return options.find((o) => o.id !== "decline")?.id;
    },
  });
  r.fact("offers(corp)", offers, "accept-all");
  r.snap("accept-all", s);
};

/**
 * Reconstruction Contract's [trash] cost sets off Ob's search for Reality
 * Threedee, whose bad publicity makes the Runner breach HQ (Raymond Flint).
 * `inHq` is the one card there; its question is answered "no".
 */
const contractBreach =
  (inHq: string): Driver =>
  (r) => {
    const CONTRACT = CONTRACTS[0]!;
    const REALITY = "reality-threedee-1";
    const FLINT = "raymond-flint-1";
    let s = newGame({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      hq: ["mushin-no-shin", "reconstruction-contract", "ice-wall"],
      // Enigma is drawn first and installed; the other card stays in HQ.
      rd: [
        "enigma",
        inHq,
        "reality-threedee",
        ...Array<string>(8).fill("hedge-fund"),
      ],
      grip: ["raymond-flint", ...Array<string>(4).fill("sure-gamble")],
      stack: QUIET.stack!,
    });
    s = takeOffer(play(s, "mushin-no-shin-1"), `choose-card:${CONTRACT}`);
    if (s.pendingChoice) s = takeOffer(s); // A new server is the only place.
    s = endTurn(corpInstall(s, ICE_WALL, { ice: "hq" }));
    // Ice Wall is rezzed on approach, and ends that run.
    s = walk(
      meet(toRunnerAction(runnerInstall(s, FLINT)), "hq", ICE_WALL),
      runOver,
    );
    s = corpInstall(toCorpAction(endTurn(s)), "enigma-1", { ice: "rd" });
    s = rez(s, CONTRACT);
    // The case has nothing in Archives: how the counters got there is not
    // part of it.
    setZone(s, "corp:archives", []);
    s = withNumbers(s, { corp: 10, runner: 10 });
    names(r, s, CONTRACT, REALITY, FLINT, ICE_WALL, `${inHq}-1`);
    position(advancements(s, CONTRACT) === 3, "3 counters on the Contract");
    position(s.corp.hand.length === 1, `${s.corp.hand.length} cards in HQ`);
    position(s.runner.hand.length === 5, `${s.runner.hand.length} in grip`);
    const mark = accessMark(s);

    const move = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === CONTRACT,
    );
    position(!!move, "Reconstruction Contract's ability is offered");
    s = r.snap("trash", raw(s, move!));
    s = takeOffer(takeOffer(s, "search"), `choose-card:${REALITY}`);
    s = raw(s, {
      type: "choose_option",
      optionId: "install-dest:__new_remote__",
    });
    r.snap("ob", s);
    /** Every question but the Contract's own is answered "no". */
    const answer = (x: GameState) =>
      x.pendingChoice!.options.find((o) => o.id === "decline")?.id;
    s = walk(s, (x) => x.pendingChoice?.sourceId === CONTRACT || idle(x), {
      answer,
    });
    debug("flint", shown(s));
    r.fact("accessed", accessedAfter(s, mark), "flint");
    r.snap("flint", s);
    const most = option(s, new RegExp(`:${ICE_WALL}:3$`));
    if (!most) debug("resolve", `no such answer; ${shown(s)}`);
    r.snap("resolve", walk(most ? raw(s, most) : s, idle, { answer }));
  };

// ---------------------------------------------------------------------------
// Power counters on a card that is hosted
// ---------------------------------------------------------------------------

const cupellation: Driver = (r) => {
  let s = runnerAction(
    { ...QUIET, hq: ["rex-campaign"], grip: ["cupellation"] },
    { ...TWENTY },
    (x) => rez(inRemote("rex-campaign")(x), REX),
    [CUPELLATION],
  );
  names(r, s, CUPELLATION, REX);
  position(s.cards[REX]!.powerCounters === 3, "3 counters on Rex Campaign");
  position(!s.corp.badPublicity, "0 bad publicity");
  s = r.snap("access", accessInRemote(s, REX));
  const host = legalActions(s).find(
    (a) => a.type === "access_host_non_agenda_faceup",
  );
  if (!host) debug(`Cupellation is not offered; ${shown(s)}`);
  s = walk(host ? raw(s, host) : s, idle);
  debug("host", shown(s));
  r.snap("host", s);
};

export const drivers: Record<string, Driver> = {
  "mumbad-scored-agenda": mumbadScored,
  "mumbad-runner-card": mumbadRunner,
  "couriers-runner-card": couriers,
  "isobel-runner-card": isobel,
  "isaac-lotus-haze": isaacMoved,
  "two-reconstruction-contracts": twoContracts,
  "9.5.5-reconstruction-contract-breach-pad-campaign":
    contractBreach("pad-campaign"),
  "9.5.5-reconstruction-contract-breach-snare": contractBreach("snare"),
  "cupellation-power-counters": cupellation,
};
