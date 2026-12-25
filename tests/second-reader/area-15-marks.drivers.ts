/**
 * Second reader, area 15: the cases from Apocalypse to Taurus in
 * `area-15.json` (link and facedown Runner cards, sabotage during an access,
 * Dividends, charging, identified marks, and spending on a trace). One driver
 * per case. A driver builds the position by legal moves
 * (tests/helpers/game.ts, tests/helpers/walk.ts), sets only pools and the
 * cards a zone starts the step with, plays the listed steps and reports. It
 * does not say what should happen. Where the engine never offers a step, it
 * reports the state as it stands.
 *
 * The batch's own keys (each explained in its `why`):
 * - `runner.link`: the Runner's link, as the Runner's view shows it.
 * - `corp.rd`: the number of cards in R&D.
 * - `mark`: the server that is the Runner's mark, or null.
 * - `accessing`: whether the Runner is accessing a card.
 * - `accessed`: the titles accessed since the step began, in order.
 * - `game.winner`, `game.over`: the winner (or null), and whether the game
 *   has ended.
 * - `chooser(<step>)`: the player the game waits on for a decision, or
 *   "nobody" when it waits on none.
 * - `legal(<step>)`: whether the engine lists the step and accepts it. For
 *   an ability that asks a question, whether that question is open with the
 *   option in it.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { Action, GameState } from "../../src/index.js";
import { getPublicView, legalActions } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import type { ServerId } from "../../src/state/types/servers.js";
import type { ZoneId } from "../../src/state/types/shared.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runnerInstall,
  runToAccess,
  score,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../helpers/game.js";
import { putCard, setZone } from "../helpers/setup.js";
import { step, walk } from "../helpers/walk.js";
import type { Driver } from "./driving.js";
import { accessedAfter, accessMark } from "./driving.js";
import type { Report } from "./harness.js";
import { accepts, offered } from "./harness.js";

const hedgeFunds = (n: number): string[] => Array<string>(n).fill("hedge-fund");

/** The position the case names is the one built, or the driver stops. */
function position(ok: boolean, what: string): void {
  if (!ok) throw new Error(`the position is off: ${what}`);
}

/** At the Corp's first action of turn 1, HQ and the grip exactly as given, 40 credits each. */
function start(
  hq: readonly string[],
  grip: readonly string[],
  runnerIdentity = "the-catalyst-convention-breaker",
): GameState {
  const s = newGame({
    corpIdentity: "the-syndicate-profit-over-principle",
    runnerIdentity,
    rd: hedgeFunds(12),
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

/** HQ or R&D holds exactly `n` cards: its first ones, and Hedge Funds if it is short. */
function holdExactly(
  s: GameState,
  zone: "corp:hq" | "corp:rd",
  n: number,
): void {
  const now = zone === "corp:hq" ? s.corp.hand : s.corp.deck;
  const ids = now.slice(0, n);
  while (ids.length < n) ids.push(putCard(s, "hedge-fund", zone).id);
  setZone(s, zone, ids);
}

/** `zone` holds exactly one card, a new `defId`. */
function holdOnly(s: GameState, zone: ZoneId, defId: string): string {
  const { id } = putCard(s, defId, zone);
  setZone(s, zone, [id]);
  return id;
}

const power = (s: GameState, id: string): number =>
  s.cards[id]?.powerCounters ?? 0;
const link = (s: GameState): number => getPublicView(s, "runner").self.link!;
const markOf = (s: GameState): ServerId | null =>
  getPublicView(s, "runner").markServerId;

const asksFrom = (s: GameState, sourceId: string): boolean =>
  s.pendingChoice?.sourceId === sourceId;

/** The player the game waits on for a decision, if it waits on one. */
function chooser(s: GameState): string {
  if (s.pendingChoice) return s.pendingChoice.chooser;
  if (sabotageOpen(s) || offered(s, "boost_trace").length > 0) return "corp";
  return offered(s, "spend_link").length > 0 ? "runner" : "nobody";
}

/** The open choice's option that names `cardId` (`choose-card:<id>`, `charge:<id>`). */
const optionNaming = (s: GameState, cardId: string): Action | undefined => {
  const found = s.pendingChoice?.options.find((o) =>
    new RegExp(`(^|[-:|])${cardId}$`).test(o.id),
  );
  return found && { type: "choose_option", optionId: found.id };
};

const legalOption = (s: GameState, cardId: string): boolean => {
  const option = optionNaming(s, cardId);
  return !!option && accepts(s, option);
};

/** The listed action of `type` that `fits`, if the engine also accepts it. */
function listed(
  s: GameState,
  type: Action["type"],
  fits: (a: Action) => boolean = () => true,
): Action | undefined {
  return legalActions(s).find(
    (a) => a.type === type && fits(a) && accepts(s, a),
  );
}

const breakWith = (
  s: GameState,
  breakerId: string,
  subIndex: number,
): Action | undefined =>
  listed(
    s,
    "break_subroutine",
    (a) =>
      a.type === "break_subroutine" &&
      a.breakerId === breakerId &&
      a.subIndex === subIndex,
  );

const atRunnerAction = (s: GameState): boolean =>
  s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice;

/** The number of advancement counters on `id` is brought to `n`, over as many turns as that takes. */
function advanceTo(s: GameState, id: string, n: number): GameState {
  while ((s.cards[id]!.advancementCounters ?? 0) < n) {
    s = s.corp.clicks > 0 ? advance(s, id) : toCorpAction(endTurn(s));
  }
  return s;
}

const sabotageOpen = (s: GameState): boolean =>
  legalActions(s).some(
    (a) =>
      a.type === "resolve_sabotage" ||
      (a.type === "choose_option" && a.optionId.startsWith("sabotage-hq:")),
  );

/**
 * The sabotage resolved with exactly `hqCardIds` named from HQ, or undefined
 * where the engine does not let the Corp name just those. The engine lists
 * the cards one at a time, then the finish with those named.
 */
function sabotageNaming(
  s: GameState,
  hqCardIds: readonly string[],
): GameState | undefined {
  for (const id of hqCardIds) {
    const pick = listed(
      s,
      "choose_option",
      (a) => a.type === "choose_option" && a.optionId === `sabotage-hq:${id}`,
    );
    if (!pick) return undefined;
    s = step(s, pick);
  }
  const finish = listed(s, "resolve_sabotage");
  return finish && step(s, finish);
}

/** The open sabotage, the Corp naming no card from HQ. */
function sabotageNamingNone(s: GameState): GameState {
  const next = sabotageNaming(s, []);
  if (!next) throw new Error("the Corp may not name no card from HQ");
  return next;
}

/** `playOn` replayed with the random draw set until the mark it gives is `mark`. */
function withMark(mark: ServerId, playOn: () => GameState): GameState {
  try {
    for (const at of [0.1, 0.5, 0.9]) {
      setRng(() => at);
      const s = playOn();
      if (markOf(s) === mark) return s;
    }
  } finally {
    setRng(null);
  }
  throw new Error(`the mark was never ${mark}`);
}

/** Esâ Afontov with Kill Switch active, up to the core damage of the first access in R&D. */
function esaDamaged(makersEye: boolean): { s: GameState; mark: number } {
  let s = newGame({
    corpIdentity: "nbn-making-news",
    runnerIdentity: "esa-afontov-eco-insurrectionist",
    hq: ["kill-switch"],
    rd: ["hedge-fund"],
    stack: Array<string>(8).fill("sure-gamble"),
  });
  s = endTurn(play(s, "kill-switch-1"));
  holdExactly(s, "corp:hq", 2);
  setZone(s, "corp:archives", []);
  setZone(
    s,
    "corp:rd",
    [
      "hostile-takeover",
      "pad-campaign",
      "ice-wall",
      "hedge-fund",
      ...hedgeFunds(5),
    ].map((d) => putCard(s, d, "corp:rd").id),
  );
  const grip = ["sure-gamble", "sure-gamble"];
  if (makersEye) grip.push("the-makers-eye");
  setZone(
    s,
    "runner:grip",
    grip.map((d) => putCard(s, d, "runner:grip").id),
  );
  position(s.runner.clicks === 4, "4 clicks");
  position(s.runner.deck.length >= 3, "3 cards in the stack");
  const mark = accessMark(s);
  s = makersEye
    ? act(s, {
        type: "play_event",
        cardId: "the-makers-eye-1",
        serverId: "rd",
      })
    : step(s, { type: "basic_run", serverId: "rd" });
  s = walk(
    s,
    (x) => !!x.pendingChoice?.options.some((o) => o.id === "draw-sabotage"),
    { answer: () => undefined },
  );
  return { s, mark };
}

function nameEsaCards(r: Report, s: GameState): void {
  r.ids.set("Hostile Takeover", "hostile-takeover-1");
  r.ids.set("PAD Campaign", "pad-campaign-1");
  position(
    s.cards["hostile-takeover-1"]!.title === "Hostile Takeover",
    "Hostile Takeover",
  );
}

/** Play the run on to its end, or to where the engine lists no action at all. */
function esaRunOn(s: GameState): GameState {
  return walk(s, (x) => !x.run || legalActions(x).length === 0);
}

/** Marrow installed and Kimberlite Field ready to score, PAD Campaign rezzed. */
function kimberliteReady(r: Report): GameState {
  let s = newGame({
    corpIdentity: "nbn-making-news",
    hq: ["kimberlite-field", "pad-campaign"],
    rd: hedgeFunds(25),
    grip: ["marrow"],
  });
  r.ids.set("Marrow", "marrow-1");
  r.ids.set("PAD Campaign", "pad-campaign-1");
  s = corpInstall(s, "kimberlite-field-1", "new");
  s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
  s = toCorpAction(endTurn(runnerInstall(endTurn(s), "marrow-1")));
  s = advanceTo(s, "kimberlite-field-1", 4);
  holdExactly(s, "corp:hq", 3);
  holdExactly(s, "corp:rd", 20);
  setZone(s, "corp:archives", []);
  return s;
}

/** Big Deal played on `agendaId` with 17 credits, which is then scored with it. */
function bigDealScore(
  r: Report,
  agenda: string,
  title: string,
  archives: readonly string[],
): GameState {
  let s = newGame({
    corpIdentity: "nbn-making-news",
    hq: [agenda, "big-deal"],
    rd: hedgeFunds(30),
  });
  const id = `${agenda}-1`;
  r.ids.set(title, id);
  r.ids.set("Big Deal", "big-deal-1");
  s = corpInstall(s, id, "new");
  setZone(
    s,
    "corp:archives",
    archives.map((d) => putCard(s, d, "corp:archives").id),
  );
  s.corp.credits = 17;
  s = play(s, "big-deal-1");
  s = step(s, { type: "choose_option", optionId: `adv:${id}` });
  s = step(s, { type: "choose_option", optionId: `score:${id}` });
  return r.snap("play", s);
}

/** The first choice the Corp is given as this turn's discard phase ends, or the Runner's turn. */
const toDiscardEnd = (s: GameState): GameState =>
  walk(s, (x) => !!x.pendingChoice || x.activeSide === "runner");

const accept = (s: GameState): Action | undefined => {
  const yes = s.pendingChoice?.options.find(
    (o) => !/^(decline|done|none)(-|$)/.test(o.id),
  );
  return yes && { type: "choose_option", optionId: yes.id };
};

/** Flux Capacitor on a rezzed Ice Wall on HQ, Curupira and Earthrise Hotel; the subroutine is broken. */
function curupiraBreaks(r: Report): GameState {
  let s = start(
    ["ice-wall"],
    ["curupira", "earthrise-hotel", "flux-capacitor"],
  );
  r.ids.set("Curupira", "curupira-1");
  r.ids.set("Earthrise Hotel", "earthrise-hotel-1");
  s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
  s = runnerInstall(s, "curupira-1");
  s = runnerInstall(s, "earthrise-hotel-1");
  s = act(s, {
    type: "basic_install",
    cardId: "flux-capacitor-1",
    destination: { kind: "host_ice", iceId: "ice-wall-1" },
  });
  s.runner.credits = 40;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  position(power(s, "earthrise-hotel-1") === 3, "Earthrise Hotel's counters");
  position(power(s, "curupira-1") === 0, "Curupira's counters");
  s = step(s, {
    type: "use_paid_ability",
    cardId: "curupira-1",
    abilityId: "curupira-break",
  });
  // The first question it leads to, whoever is asked, or a window with none.
  return r.snap("break", s);
}

/** Take the order question's `label` first, when the engine asks for an order. */
function goFirst(s: GameState, label: string): GameState {
  return s.pendingChoice?.options.some((o) => o.label === label)
    ? step(s, optionFor(s, label))
    : s;
}

/** Charge `cardId` with the open ability, if the engine offers it. */
function charge(s: GameState, cardId: string): GameState {
  if (!s.pendingChoice) return s;
  if (!optionNaming(s, cardId)) {
    // "You may" first, then the card.
    const yes = accept(s);
    if (!yes) return s;
    const next = step(s, yes);
    if (!optionNaming(next, cardId)) return next;
    s = next;
  }
  return step(s, optionNaming(s, cardId)!);
}

/** Whether charging `cardId` is offered by the open ability, after its "you may" if it has one. */
function mayCharge(s: GameState, sourceId: string, cardId: string): boolean {
  if (!asksFrom(s, sourceId)) return false;
  if (legalOption(s, cardId)) return true;
  const yes = accept(s);
  if (!yes || s.pendingChoice!.options.length > 2) return false;
  const next = step(s, yes);
  // One card to charge: the engine may charge it without asking which. It then
  // has more counters than if the offer had been declined.
  if (!asksFrom(next, sourceId)) {
    return power(next, cardId) > power(declineOffer(s), cardId);
  }
  return legalOption(next, cardId);
}

/** Above the Law with 3 advancement counters, Daeg and Earthrise Hotel installed; it is scored. */
function aboveTheLawScored(r: Report): GameState {
  let s = start(["above-the-law"], ["daeg-first-net-cat", "earthrise-hotel"]);
  r.ids.set("Daeg, First Net-Cat", "daeg-first-net-cat-1");
  r.ids.set("Earthrise Hotel", "earthrise-hotel-1");
  s = endTurn(corpInstall(s, "above-the-law-1", "new"));
  s = runnerInstall(s, "daeg-first-net-cat-1");
  s = toCorpAction(endTurn(runnerInstall(s, "earthrise-hotel-1")));
  s = advanceTo(s, "above-the-law-1", 3);
  position(power(s, "earthrise-hotel-1") === 3, "Earthrise Hotel's counters");
  s = step(s, { type: "score_agenda", cardId: "above-the-law-1" });
  s = walk(s, (x) => !!x.pendingChoice || atCorpAction(x));
  r.fact("chooser(score)", chooser(s), "score");
  return r.snap("score", s);
}

const DAEG = "daeg-first-net-cat-1";

/** Passively to the next choice or sabotage, the Corp's next action, or the end of their turn. */
const toChoice = (s: GameState): GameState =>
  walk(
    s,
    (x) =>
      !!x.pendingChoice ||
      sabotageOpen(x) ||
      atCorpAction(x) ||
      x.activeSide === "runner",
  );

const atCorpAction = (s: GameState): boolean =>
  s.timingKey === "corp.takeAction" && !s.pendingChoice;

/**
 * Kasi String with 3 power counters from three turns' runs on PAD Campaign's
 * remote, and the points of Merger (3) and `second` in the Runner's score
 * area. Ice Wall, unrezzed, protects HQ and hosts Flux Capacitor.
 */
function kasiWithThree(r: Report, second: string, points: number): GameState {
  let s = start(
    ["pad-campaign", "merger", second, "ice-wall"],
    ["kasi-string", "corroder", "flux-capacitor", "aaron-marron"],
  );
  const [pad, first, other] = [
    s.corp.hand[0]!,
    s.corp.hand[1]!,
    s.corp.hand[2]!,
  ];
  r.ids.set("Kasi String", "kasi-string-1");
  r.ids.set("Aaron Marrón", "aaron-marron-1");
  for (const id of [pad, first, other]) s = corpInstall(s, id, "new");
  s = runnerInstall(endTurn(s), "kasi-string-1");
  for (const id of [first, other]) {
    s = act(s, { type: "basic_run", serverId: serverOf(s, id) });
    s = walk(s, (x) => !x.run && !x.pendingChoice);
  }
  s = toRunnerAction(s);
  s = toCorpAction(endTurn(runnerInstall(s, "corroder-1")));
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  for (let turn = 1; turn <= 3; turn++) {
    s = toRunnerAction(endTurn(toCorpAction(s)));
    s = runPad(s, pad);
    position(power(s, "kasi-string-1") === turn, `Kasi String on run ${turn}`);
    if (turn === 1) {
      s = act(s, {
        type: "basic_install",
        cardId: "flux-capacitor-1",
        destination: { kind: "host_ice", iceId: "ice-wall-1" },
      });
      if (second !== "merger") s = runnerInstall(s, "aaron-marron-1");
    }
    if (turn < 3) s = toCorpAction(endTurn(s));
  }
  position(
    getPublicView(s, "runner").self.scorePoints === points,
    "agenda points",
  );
  position(power(s, "aaron-marron-1") === 0, "Aaron Marrón's counters");
  return s;
}

/** Run PAD Campaign's remote, leave it there, and give Kasi String its counter. */
function runPad(s: GameState, padId: string): GameState {
  s = act(s, { type: "basic_run", serverId: serverOf(s, padId) });
  s = walk(s, (x) => !x.run || !!x.pendingChoice);
  return toRunnerAction(s.pendingChoice ? takeOffer(s) : s);
}

/** Break Ice Wall on HQ with Corroder and charge Kasi String with Flux Capacitor. */
function chargeKasi(s: GameState): GameState {
  s.runner.credits = 40;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = step(s, {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  });
  position(asksFrom(s, "flux-capacitor-1"), "Flux Capacitor asks");
  s = charge(s, "kasi-string-1");
  // Whatever became pending resolves: no question may be left open.
  position(!s.pendingChoice, "nothing left to choose");
  return s;
}

/** Backstitching's bypass, where the engine offers it now. */
const bypass = (s: GameState): Action | undefined =>
  asksFrom(s, "backstitching-1")
    ? accept(s)
    : (optionByLabel(s, "Backstitching") ??
      listed(
        s,
        "use_paid_ability",
        (a) => a.type === "use_paid_ability" && a.cardId === "backstitching-1",
      ));

const optionByLabel = (s: GameState, label: string): Action | undefined => {
  const found = s.pendingChoice?.options.find((o) => o.label === label);
  return found && { type: "choose_option", optionId: found.id };
};

/** Trash Backstitching to bypass the ice, through its order question if there is one. */
function useBypass(s: GameState): GameState {
  s = step(s, bypass(s)!);
  return asksFrom(s, "backstitching-1") ? step(s, accept(s)!) : s;
}

/** The Runner's turn with HQ their mark, `ice` alone on it and Backstitching installed. */
function backstitchingTurn(ice: string, grip: readonly string[]): GameState {
  let s = start([ice, "hedge-fund"], grip);
  s = endTurn(corpInstall(s, `${ice}-1`, { ice: "hq" }));
  for (const d of grip) s = runnerInstall(s, `${d}-1`);
  s = endTurn(s);
  s = withMark("hq", () => toRunnerAction(endTurn(s)));
  holdOnly(s, "corp:hq", "hedge-fund");
  position(s.runner.clicks === 4, "4 clicks");
  return s;
}

/** Run HQ, the Corp rezzing `iceId`, to the first point of the encounter where a player decides. */
function toEncounter(s: GameState, iceId: string): GameState {
  return walk(
    act(s, { type: "basic_run", serverId: "hq" }),
    (x) =>
      !x.run ||
      (x.cards[iceId]!.rezzed === true &&
        (!!x.pendingChoice ||
          (x.run.phase === "encounter_ice" &&
            x.timingKey === "run.encounterPaw"))),
    { rez: [iceId] },
  );
}

function tollbooth(r: Report, credits: number): void {
  let s = backstitchingTurn("tollbooth", ["backstitching"]);
  r.ids.set("Backstitching", "backstitching-1");
  s.runner.credits = credits;
  s = toEncounter(s, "tollbooth-1");
  r.fact("chooser(encounter)", chooser(s), "encounter");
  r.snap("encounter", s);
  if (credits >= 3) {
    // Pay for Tollbooth first, where the engine lets that come first.
    const paid =
      bypass(s) && asksFrom(s, "backstitching-1") ? declineOffer(s) : s;
    const after = walk(paid, (x) => !x.run || x.runner.credits < credits, {
      answer: (x) => {
        const yes = accept(x);
        return yes?.type === "choose_option" ? yes.optionId : undefined;
      },
    });
    const late = walk(
      after,
      (x) => !x.run || !!bypass(x) || x.timingKey === "run.encounterPaw",
    );
    r.fact(
      "legal(probe-pay-first)",
      late.runner.credits === credits - 3 && !!bypass(late),
      "probe-pay-first",
    );
  }
  r.fact("legal(bypass)", !!bypass(s), "bypass");
  if (bypass(s)) s = useBypass(s);
  r.snap("bypass", s);
  if (s.run) s = walk(s, (x) => !x.run);
  r.snap("finish", s);
}

/** The Runner's turn begins with Jak Sinclair and Virtuoso pending. */
function jakAndVirtuoso(): GameState {
  let s = start(hedgeFunds(3), ["jak-sinclair", "virtuoso"]);
  s = runnerInstall(endTurn(s), "jak-sinclair-1");
  s = endTurn(runnerInstall(s, "virtuoso-1"));
  s = toTurnBeginChoice(s, "runner");
  holdOnly(s, "corp:hq", "hedge-fund");
  putCard(s, "ice-wall", "corp:rd", { index: 0 });
  position(markOf(s) === null, "no mark");
  position(!!optionByLabel(s, "Virtuoso"), "Virtuoso may go first");
  position(!!optionByLabel(s, "Jak Sinclair"), "Jak Sinclair may go first");
  return s;
}

/**
 * Jak Sinclair's run on R&D, to the end of that run and what follows from it.
 * Where the engine starts no run, the state after the Runner accepts.
 */
function jakRun(s: GameState): GameState {
  s = goFirst(s, "Jak Sinclair");
  const toRd = (x: GameState) =>
    x.pendingChoice?.options.find((o) => /(^|[^a-z])rd$/.test(o.id));
  if (!toRd(s) && asksFrom(s, "jak-sinclair-1")) s = step(s, accept(s)!);
  const rd = toRd(s);
  if (rd) s = step(s, { type: "choose_option", optionId: rd.id });
  return s.run ? walk(s, (x) => !x.run) : s;
}

/** Konjin's Psi Game won by the Corp, up to the forced encounter with Enigma. */
function konjinEncounter(mark: ServerId): GameState {
  let s = start(["konjin", "enigma", "hedge-fund"], ["tunnel-vision"]);
  s = corpInstall(s, "konjin-1", { ice: "hq" });
  s = endTurn(corpInstall(s, "enigma-1", { ice: "rd" }));
  s = runnerInstall(s, "tunnel-vision-1");
  s = startRun(s, "rd", "encounter_ice", 0, { rez: ["enigma-1"] });
  s = endTurn(toRunnerAction(walk(s, (x) => !x.run)));
  s = withMark(mark, () => toRunnerAction(endTurn(s)));
  s.runner.credits = 40;
  position(s.runner.clicks === 4, "4 clicks");
  s = walk(
    act(s, { type: "basic_run", serverId: "hq" }),
    (x) => offered(x, "psi_runner_bid").length > 0,
    { rez: ["konjin-1"] },
  );
  s = step(s, { type: "psi_runner_bid", amount: 0 });
  s = step(s, { type: "psi_corp_bid", amount: 1 });
  s = takeOffer(s, "konjin-encounter:enigma-1");
  return walk(s, (x) => !x.run || x.timingKey === "run.encounterPaw");
}

/** Passively to the open trace, or to the choice or run end after it. */
const toTrace = (s: GameState): GameState =>
  walk(s, (x) => !!x.trace || !!x.pendingChoice || !x.run);

/**
 * The Corp spends `corp` on the open trace, then the Runner `runner`: each
 * step taken where the engine offers it, and the trace resolved.
 */
function spendOnTrace(
  r: Report,
  s: GameState,
  corp: number,
  runner: number,
): void {
  const boost = listed(
    s,
    "boost_trace",
    (a) => a.type === "boost_trace" && a.credits === corp,
  );
  if (boost) s = step(s, boost);
  r.fact("legal(corp-spend)", !!boost, "corp-spend");
  r.snap("corp-spend", s);
  if (s.trace && offered(s, "spend_link").length === 0) {
    const go = listed(s, "resolve_trace");
    const next = go && step(s, go);
    if (next && offered(next, "spend_link").length > 0) s = next;
  }
  const spend = listed(
    s,
    "spend_link",
    (a) => a.type === "spend_link" && a.amount === runner,
  );
  if (spend) s = step(s, spend);
  r.fact("legal(runner-spend)", !!spend, "runner-spend");
  while (s.trace && listed(s, "resolve_trace")) {
    s = step(s, listed(s, "resolve_trace")!);
  }
  // What a successful trace has the Runner trash.
  while (s.pendingChoice?.options.every((o) => o.id.startsWith("trash:"))) {
    s = step(s, accept(s)!);
  }
  r.snap("runner-spend", s);
}

export const drivers: Record<string, Driver> = {
  "8.1.4a-apocalypse-globalsec": (r) => {
    let s = newGame({
      runnerIdentity: "kate-mac-mccaffrey-digital-tinker",
      grip: ["access-to-globalsec", "apocalypse"],
    });
    r.ids.set("Access to Globalsec", "access-to-globalsec-1");
    s = runnerInstall(endTurn(s), "access-to-globalsec-1");
    s = toRunnerAction(endTurn(endTurn(s)));
    position(link(s) === 2, "link 2");
    for (const serverId of ["hq", "rd", "archives"] as const) {
      s = passRun(act(s, { type: "basic_run", serverId }));
    }
    s = r.snap("play", play(s, "apocalypse-1"));
    r.fact("runner.link", link(s), "play");
  },

  "8.1.4e-assimilator-dyson": (r) => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["assimilator", "dyson-mem-chip"],
    });
    r.ids.set("Dyson Mem Chip", "dyson-mem-chip-1");
    s = toRunnerAction(declineOffer(toTurnBeginChoice(s, "runner")));
    s.runner.credits = 30;
    s = runnerInstall(s, "assimilator-1");
    s = takeOffer(toTurnBeginChoice(s, "runner"));
    if (s.pendingChoice) s = takeOffer(s, "apex-fd:dyson-mem-chip-1");
    s = r.snap("before", toRunnerAction(s));
    position(s.runner.clicks === 4, "4 clicks");
    r.fact("runner.link", link(s), "before");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "assimilator-1",
      abilityId: "assimilator-faceup",
    });
    if (s.pendingChoice) s = takeOffer(s, "faceup:dyson-mem-chip-1");
    s = r.snap("assimilate", toRunnerAction(s));
    r.fact("runner.link", link(s), "assimilate");
  },

  "1.10.5a-net-police-refill": (r) => {
    let s = newGame({
      runnerIdentity: "kate-mac-mccaffrey-digital-tinker",
      hq: ["net-police"],
      grip: ["access-to-globalsec", "forger"],
    });
    r.ids.set("Net Police", "net-police-1");
    s = toRunnerAction(corpInstall(s, "net-police-1", "new"));
    s = runnerInstall(s, "access-to-globalsec-1");
    s = runnerInstall(s, "forger-1");
    position(link(s) === 3, "link 3");
    s.runner.tags = 1;
    s.corp.credits = 10;
    s = rez(s, "net-police-1");
    position(
      s.cards["net-police-1"]!.recurringCredits === 3,
      "3 credits on Net Police",
    );
    s = act(s, {
      type: "use_paid_ability",
      cardId: "forger-1",
      abilityId: "forger-remove-tag",
    });
    position(link(s) === 2, "link 2");
    r.snap("turn-begins", toCorpAction(s));
  },

  "10.12.3a-two-time-bombs": (r) => {
    let s = newGame({ grip: ["time-bomb", "time-bomb"] });
    s = passRun(step(endTurn(s), { type: "basic_run", serverId: "archives" }));
    s = runnerInstall(runnerInstall(s, "time-bomb-1"), "time-bomb-2");
    // Installing the second trashes the first: the card is unique.
    position(
      s.runner.discardPile.includes("time-bomb-1"),
      "the first Time Bomb is trashed",
    );
    for (const observe of [
      "corp.rd",
      "corp.archives",
      "corp.hq",
      "runner.heap",
      "chooser(second)",
      "legal(probe-one)",
      "legal(finish)",
    ]) {
      r.cannotObserve(
        observe,
        "Time Bomb is unique: two cannot be installed (CR 10.3.1d)",
      );
    }
  },

  "7.1.7-esa-mid-access": (r) => {
    const { s: damaged, mark } = esaDamaged(false);
    nameEsaCards(r, damaged);
    r.snap("access", damaged);
    let s = sabotageNamingNone(takeOffer(damaged, "draw-sabotage"));
    r.snap("sabotage", s);
    r.fact("accessing", !!s.run?.accessingCardId, "sabotage");
    r.fact("legal(probe-steal)", !!listed(s, "steal_agenda"), "probe-steal");
    s = r.snap("after", esaRunOn(s));
    r.fact("accessed", accessedAfter(s, mark), "after");
    // The paid ability window after the run comes before the next action.
    s = walk(
      s,
      (x) =>
        x.timingKey === "runner.takeAction" || legalActions(x).length === 0,
    );
    r.fact("legal(after)", !!listed(s, "basic_gain_credit"), "after");
  },

  "10.12.2a-esa-accessed-card-facing": (r) => {
    const { s } = esaDamaged(false);
    nameEsaCards(r, s);
    r.snap("access", s);
    r.snap("sabotage", sabotageNamingNone(takeOffer(s, "draw-sabotage")));
  },

  "7.4.7a-esa-mid-access-makers-eye": (r) => {
    const { s: damaged, mark } = esaDamaged(true);
    nameEsaCards(r, damaged);
    r.snap("access", damaged);
    let s = sabotageNamingNone(takeOffer(damaged, "draw-sabotage"));
    r.snap("sabotage", s);
    s = r.snap("after", esaRunOn(s));
    r.fact("accessed", accessedAfter(s, mark), "after");
  },

  "9.2.8b-marrow-regenesis": (r) => {
    let s = newGame({
      corpIdentity: "nbn-making-news",
      hq: ["regenesis", ...hedgeFunds(5)],
      rd: ["hostile-takeover", ...hedgeFunds(25)],
      grip: ["marrow", "sure-gamble", "sure-gamble"],
    });
    r.ids.set("Hostile Takeover", "hostile-takeover-1");
    s = endTurn(corpInstall(s, "regenesis-1", "new"));
    position(s.corp.discardPile.includes("hostile-takeover-1"), "the discard");
    s = runnerInstall(s, "marrow-1");
    s = toTurnBeginChoice(s, "corp");
    // The engine stops here once for the agenda in Archives.
    s = act(s, { type: "choose_option", optionId: "continue" });
    s = advanceTo(toCorpAction(s), "regenesis-1", 3);
    setZone(s, "corp:archives", ["hostile-takeover-1"]);
    position(!s.cards["hostile-takeover-1"]!.faceup, "facedown");
    holdExactly(s, "corp:hq", 3);
    holdExactly(s, "corp:rd", 20);
    s.corp.credits = 5;
    s = r.snap("score", score(s, "regenesis-1"));
    r.fact("chooser(score)", chooser(s), "score");
    s = toChoice(r.snap("regenesis", takeOffer(s, "Hostile Takeover")));
    r.fact("chooser(sabotage)", chooser(s), "sabotage");
    if (sabotageOpen(s)) s = sabotageNamingNone(s);
    r.snap("sabotage", s);
  },

  "9.6.10-marrow-kimberlite#a": (r) => {
    let s = r.snap("score", score(kimberliteReady(r), "kimberlite-field-1"));
    s = toChoice(declineOffer(s));
    if (sabotageOpen(s)) s = sabotageNamingNone(s);
    r.snap("sabotage", s);
  },

  "9.6.10-marrow-kimberlite#b": (r) => {
    let s = r.snap("score", score(kimberliteReady(r), "kimberlite-field-1"));
    s = takeOffer(s, "trash:pad-campaign-1");
    if (s.pendingChoice) s = takeOffer(s, "Marrow");
    r.snap("kimberlite", s);
    if (sabotageOpen(s)) s = sabotageNamingNone(s);
    s = r.snap("done", toCorpAction(s));
    r.fact("corp.rd", s.corp.deck.length, "done");
  },

  "10.13.1-big-deal-dividends#a": (r) => {
    let s = bigDealScore(r, "project-ingatan", "Project Ingatan", [
      "pad-campaign",
    ]);
    s = toDiscardEnd(s);
    const yes = asksFrom(s, "project-ingatan-1") ? accept(s) : undefined;
    let legal = false;
    if (yes) {
      s = step(s, yes);
      // One card in Archives may be installed without asking which.
      legal = !s.pendingChoice || legalOption(s, "pad-campaign-1");
    }
    r.fact("legal(discard-end)", legal, "discard-end");
    r.snap("discard-end", s);
  },

  "10.13.1-big-deal-dividends#b": (r) => {
    let s = bigDealScore(r, "embedded-reporting", "Embedded Reporting", []);
    s = toDiscardEnd(s);
    const yes = asksFrom(s, "embedded-reporting-1") ? accept(s) : undefined;
    let legal = false;
    if (yes) {
      s = step(s, yes);
      const found = s.pendingChoice?.options.find((o) =>
        o.label.includes("Hedge Fund"),
      );
      legal = !!found;
      if (found) {
        s = step(s, { type: "choose_option", optionId: found.id });
      }
    }
    r.fact("legal(discard-end)", legal, "discard-end");
    r.snap("discard-end", s);
  },

  "10.10.2-daeg-aaron": (r) => {
    let s = start(
      ["hostile-takeover"],
      ["aaron-marron", "daeg-first-net-cat", "earthrise-hotel"],
    );
    const [aaron, daeg, hotel] = [
      "aaron-marron-1",
      "daeg-first-net-cat-1",
      "earthrise-hotel-1",
    ];
    r.ids.set("Aaron Marrón", aaron);
    r.ids.set("Earthrise Hotel", hotel);
    s = endTurn(corpInstall(s, "hostile-takeover-1", "new"));
    for (const id of [aaron, daeg, hotel]) s = runnerInstall(s, id);
    s = runToAccess(s, serverOf(s, "hostile-takeover-1"), "hostile-takeover-1");
    position(power(s, aaron) === 0, "Aaron Marrón's counters");
    position(power(s, hotel) === 3, "Earthrise Hotel's counters");
    s = step(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    r.snap("steal", s);
    r.fact("chooser(steal)", chooser(s), "steal");
    s = goFirst(s, "Daeg, First Net-Cat");
    r.fact(
      "legal(probe-charge-aaron)",
      mayCharge(s, daeg, aaron),
      "probe-charge-aaron",
    );
    r.fact("legal(daeg)", mayCharge(s, daeg, hotel), "daeg");
    s = r.snap("daeg", charge(s, hotel));
    r.snap(
      "aaron",
      walk(s, (x) => !x.run && !x.pendingChoice),
    );
  },

  "10.10.2-flux-curupira#a": (r) => {
    let s = curupiraBreaks(r);
    r.fact("chooser(break)", chooser(s), "break");
    s = goFirst(s, "Flux Capacitor");
    r.fact(
      "legal(probe-charge-curupira)",
      mayCharge(s, "flux-capacitor-1", "curupira-1"),
      "probe-charge-curupira",
    );
    r.fact(
      "legal(flux)",
      mayCharge(s, "flux-capacitor-1", "earthrise-hotel-1"),
      "flux",
    );
    s = r.snap("flux", charge(s, "earthrise-hotel-1"));
    r.snap("curupira", s);
  },

  "10.10.2-flux-curupira#b": (r) => {
    let s = goFirst(curupiraBreaks(r), "Curupira");
    r.snap("curupira", s);
    r.fact(
      "legal(flux)",
      mayCharge(s, "flux-capacitor-1", "curupira-1"),
      "flux",
    );
    s = charge(s, "curupira-1");
    r.snap("flux", s);
  },

  "9.6.10-above-the-law-daeg#a": (r) => {
    let s = aboveTheLawScored(r);
    // Where the engine asks the Runner first, they decline.
    if (asksFrom(s, DAEG)) s = toChoice(declineOffer(s));
    if (s.pendingChoice && !optionNaming(s, DAEG)) s = step(s, accept(s)!);
    if (optionNaming(s, DAEG)) s = step(s, optionNaming(s, DAEG)!);
    r.snap("trash-daeg", s);
    s = toChoice(s);
    r.fact(
      "legal(probe-charge)",
      mayCharge(s, DAEG, "earthrise-hotel-1"),
      "probe-charge",
    );
    r.snap("probe-charge", s);
  },

  "9.6.10-above-the-law-daeg#b": (r) => {
    let s = aboveTheLawScored(r);
    let legal = false;
    const chargeHotel = () => {
      if (!asksFrom(s, DAEG)) return;
      legal = mayCharge(s, DAEG, "earthrise-hotel-1");
      s = toChoice(charge(s, "earthrise-hotel-1"));
    };
    // Where the engine asks the Runner first, they charge first.
    chargeHotel();
    if (asksFrom(s, "above-the-law-1")) s = declineOffer(s);
    s = toChoice(r.snap("decline", s));
    chargeHotel();
    r.fact("legal(charge)", legal, "charge");
    r.snap("charge", s);
  },

  "1.17.3f-kasi-charge#a": (r) => {
    const s = chargeKasi(kasiWithThree(r, "merger", 6));
    r.snap("charge", s);
    r.fact("game.winner", getPublicView(s, "corp").winner, "charge");
  },

  "1.17.3f-kasi-charge#b": (r) => {
    const s = chargeKasi(kasiWithThree(r, "offworld-office", 5));
    r.snap("charge", s);
    r.fact("game.over", !!s.done, "charge");
  },

  "1.17.3f-kasi-run": (r) => {
    let s = kasiWithThree(r, "offworld-office", 5);
    s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
    s = runPad(s, "pad-campaign-1");
    r.snap("run", s);
  },

  "9.1.9a-magnet-flux": (r) => {
    let s = start(
      ["ice-wall", "magnet"],
      ["flux-capacitor", "earthrise-hotel", "gordian-blade"],
    );
    const flux = "flux-capacitor-1";
    r.ids.set("Flux Capacitor", flux);
    r.ids.set("Magnet", "magnet-1");
    r.ids.set("Earthrise Hotel", "earthrise-hotel-1");
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(corpInstall(s, "magnet-1", { ice: "hq" }));
    s = act(s, {
      type: "basic_install",
      cardId: flux,
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = toRunnerAction(walk(s, (x) => !x.run));
    s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
    s = runnerInstall(s, "earthrise-hotel-1");
    s = runnerInstall(s, "gordian-blade-1");
    s.corp.credits = 40;
    s.runner.credits = 40;
    position(s.cards["ice-wall-1"]!.rezzed === true, "Ice Wall is rezzed");
    s = startRun(s, "hq", "encounter_ice", 0, {
      rez: ["magnet-1"],
      answer: (x) => {
        const it = optionNaming(x, flux);
        return it?.type === "choose_option" ? it.optionId : undefined;
      },
    });
    r.snap("rez", s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "gordian-blade-1",
      abilityId: "gordian-pump",
    });
    s = step(s, breakWith(s, "gordian-blade-1", 0)!);
    r.snap("break", s);
    const legal = mayCharge(s, flux, "earthrise-hotel-1");
    r.fact("legal(probe-charge)", legal, "probe-charge");
    r.snap("probe-charge", legal ? charge(s, "earthrise-hotel-1") : s);
  },

  "9.2.8f-tollbooth-backstitching#a": (r) => tollbooth(r, 2),
  "9.2.8f-tollbooth-backstitching#b": (r) => tollbooth(r, 5),

  "9.2.8e-backstitching-window": (r) => {
    let s = backstitchingTurn("enigma", ["backstitching", "gordian-blade"]);
    r.ids.set("Backstitching", "backstitching-1");
    s.runner.credits = 40;
    s = toEncounter(s, "enigma-1");
    r.snap("encounter", s);
    r.fact("chooser(encounter)", chooser(s), "encounter");
    r.fact(
      "legal(probe-break-first)",
      !!breakWith(s, "gordian-blade-1", 0),
      "probe-break-first",
    );
    if (asksFrom(s, "backstitching-1")) s = declineOffer(s);
    s = walk(s, (x) => !x.run || !!breakWith(x, "gordian-blade-1", 0));
    r.snap("decline", s);
    r.fact("legal(probe-late)", !!bypass(s), "probe-late");
    const first = breakWith(s, "gordian-blade-1", 0);
    if (first) s = step(s, first);
    const second = breakWith(s, "gordian-blade-1", 1);
    if (second) s = step(s, second);
    r.fact("legal(break)", !!first && !!second, "break");
    r.snap("break", s);
  },

  "10.11.5-jak-virtuoso#a": (r) => {
    const begins = jakAndVirtuoso();
    let s = withMark("rd", () => step(begins, optionFor(begins, "Virtuoso")));
    r.fact("mark", markOf(s), "virtuoso");
    const mark = accessMark(s);
    s = r.snap("jak", walk(jakRun(s), atRunnerAction));
    r.fact("accessed", accessedAfter(s, mark), "jak");
  },

  "10.11.5-jak-virtuoso#b": (r) => {
    const begins = jakAndVirtuoso();
    const mark = accessMark(begins);
    const ran = r.snap("jak", jakRun(begins));
    r.fact("accessed", accessedAfter(ran, mark), "jak");
    let s: GameState;
    try {
      s = withMark("rd", () => walk(ran, atRunnerAction));
    } catch (e) {
      if (!String(e).includes("the mark was never")) throw e;
      // Whatever is drawn, the engine identifies no mark here.
      s = walk(ran, atRunnerAction);
      position(markOf(s) === null, "a mark other than R&D");
    }
    r.snap("virtuoso", s);
    r.fact("mark", markOf(s), "virtuoso");
    r.fact("accessed", accessedAfter(s, mark), "virtuoso");
    const next = accessMark(s);
    s = walk(act(s, { type: "basic_run", serverId: "rd" }), atRunnerAction);
    r.snap("second-run", s);
    r.fact("accessed", accessedAfter(s, next), "second-run");
  },

  "6.1.3c-konjin-tunnel-vision#a": (r) => {
    const s = r.snap("konjin", konjinEncounter("hq"));
    r.fact(
      "legal(probe-break)",
      !!breakWith(s, "tunnel-vision-1", 0) ||
        !!breakWith(s, "tunnel-vision-1", 1),
      "probe-break",
    );
    r.snap(
      "subs",
      walk(s, (x) => !x.run),
    );
  },

  "6.1.3c-konjin-tunnel-vision#b": (r) => {
    let s = r.snap("konjin", konjinEncounter("rd"));
    const first = breakWith(s, "tunnel-vision-1", 0);
    if (first) s = step(s, first);
    const second = breakWith(s, "tunnel-vision-1", 1);
    if (second) s = step(s, second);
    r.fact("legal(break)", !!first && !!second, "break");
    r.snap("break", s);
    r.snap(
      "finish",
      walk(s, (x) => !x.run),
    );
  },

  "10.8.3-trace-spend-no-link#a": (r) => {
    let s = start(
      ["warroid-tracker", "pad-campaign"],
      ["cyberfeeder", "daily-casts"],
    );
    r.ids.set("Cyberfeeder", "cyberfeeder-1");
    r.ids.set("Daily Casts", "daily-casts-1");
    s = corpInstall(s, "warroid-tracker-1", "new");
    const remote = serverOf(s, "warroid-tracker-1");
    s = corpInstall(s, "pad-campaign-1", { root: remote });
    s = endTurn(rez(s, "warroid-tracker-1"));
    s = runnerInstall(runnerInstall(s, "cyberfeeder-1"), "daily-casts-1");
    s.corp.credits = 40;
    s.runner.credits = 40;
    position(link(s) === 0, "no link");
    s = runToAccess(s, remote, "pad-campaign-1");
    s = step(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    s = r.snap("trash", toTrace(s));
    r.fact("chooser(trash)", chooser(s), "trash");
    spendOnTrace(r, s, 1, 5);
  },

  "10.8.3-trace-spend-no-link#b": (r) => {
    let s = start(["taurus", ...hedgeFunds(2)], ["cyberfeeder"]);
    r.ids.set("Cyberfeeder", "cyberfeeder-1");
    s = endTurn(corpInstall(s, "taurus-1", { ice: "hq" }));
    s = runnerInstall(s, "cyberfeeder-1");
    position(link(s) === 0, "no link");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["taurus-1"] });
    s.corp.credits = 40;
    s.runner.credits = 40;
    s = r.snap("encounter", toTrace(s));
    r.fact("chooser(encounter)", chooser(s), "encounter");
    spendOnTrace(r, s, 0, 2);
  },
};
