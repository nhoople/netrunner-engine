/**
 * Official rulings on programs, TL-rulings-2 batch program-1 (CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * These rulings are NetrunnerDB FAQ or release-notes answers, not verified by
 * the NSG rules team; where a ruling's follow-up question was cut off, only
 * the answered part is tested and the title says so. Expected values come
 * from the ruling, the printed text and the CR (v26.03), never from the
 * engine. Where the current printed text contradicts an older ruling, the
 * printed text is tested (CR 1.2.1) and the title says so. Every board is
 * reached by legal moves with the game builder (tests/helpers/game.ts);
 * a credit pool is set directly only where how it got there is not what
 * the test is about, and each such line says so.
 */
import { placeCounters } from "../../src/state/counters/counters.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
  actFromCards,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { drive, settle, walkThrough } from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  return take(s, { type: "choose_option", optionId });
}

/** Choose the first option whose id contains `part`. */
function pick(s: GameState, part: string): GameState {
  const id = choiceIds(s).find((x) => x.includes(part));
  if (!id) {
    throw new Error(`no option with "${part}": ${choiceIds(s).join(", ")}`);
  }
  return choose(s, id);
}

/**
 * When a choice asks the Runner which of several simultaneous abilities to
 * resolve first (CR 9.2.8d), choose the one whose label names `title`.
 */
function resolveFirst(s: GameState, title: string): GameState {
  const option = (s.pendingChoice?.options ?? []).find(
    (o) => o.id.startsWith("trigger:") && (o.label ?? "").includes(title),
  );
  return option ? choose(s, option.id) : s;
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

const ability = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

const breakSub = (breakerId: string, subIndex?: number) => (a: Action) =>
  a.type === "break_subroutine" &&
  a.breakerId === breakerId &&
  (subIndex === undefined || a.subIndex === subIndex);

const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

const brk = (breakerId: string, subIndex: number): Action => ({
  type: "break_subroutine",
  breakerId,
  subIndex,
});

/** Walk the run, rezzing each ice the Corp may rez, until `stop`. */
function runRezzing(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 40 && !stop(s) && !s.pendingChoice; i++) {
    const rezIce = legalActions(s).find((a) => a.type === "rez_ice");
    s = rezIce
      ? take(s, rezIce)
      : drive(s, (x) => stop(x) || listed(x, (a) => a.type === "rez_ice"));
  }
  return s;
}

/** Spend the Corp's clicks and play on to the first choice of the Runner's turn. */
function toRunnerTurnBegin(s: GameState): GameState {
  s = toCorpAction(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, () => false);
}

describe("program rulings, batch program-1 (TL-rulings-2)", () => {
  // --- Afterimage -------------------------------------------------------

  it("control: Afterimage offers its bypass on a sentry, paid with Ghost Runner's stealth credits (CR 6.9.3a)", () => {
    let s = newGame({
      hq: ["rototurret"],
      grip: ["afterimage", "pelangi", "ghost-runner"],
    });
    s = corpInstall(s, "rototurret-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install costs, not what the test is about
    s = runnerInstall(s, "afterimage-1");
    s = runnerInstall(s, "pelangi-1");
    s = runnerInstall(s, "ghost-runner-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["rototurret-1"] });
    expect(listed(s, ability("afterimage-1", "afterimage-bypass"))).toBe(true);
  });

  it.skip("Afterimage: an Ice Wall made a sentry by Pelangi during the encounter cannot be bypassed, since Afterimage's trigger was at the start of the encounter (ruling 1; filed, area 11, CR 6.9.3a: a sentry made by Pelangi can be bypassed)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["afterimage", "pelangi", "ghost-runner"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install costs, not what the test is about
    s = runnerInstall(s, "afterimage-1");
    s = runnerInstall(s, "pelangi-1");
    s = runnerInstall(s, "ghost-runner-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, use("pelangi-1", "pelangi-grant-subtype"));
    s = pick(s, "sentry");
    expect(listed(s, ability("afterimage-1", "afterimage-bypass"))).toBe(false);
  });

  // --- Aghora -----------------------------------------------------------

  it("control: Aghora breaks a subroutine on Grim, printed rez cost 5", () => {
    let s = newGame({
      hq: ["grim"],
      grip: ["aghora"],
      runnerIdentity: "reina-roja-freedom-fighter",
    });
    s.corp.credits = 10; // rez cost, not what the test is about
    s = corpInstall(s, "grim-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 15; // install and pump costs
    s = runnerInstall(s, "aghora-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["grim-1"] });
    for (let i = 0; i < 3; i++) s = act(s, use("aghora-1", "aghora-pump"));
    expect(listed(s, breakSub("aghora-1", 0))).toBe(true);
  });

  it("Aghora: Rototurret, printed rez cost 4, rezzed for 5 under Reina Roja, still cannot have its subroutines broken by Aghora (ruling 3)", () => {
    let s = newGame({
      hq: ["rototurret"],
      grip: ["aghora"],
      runnerIdentity: "reina-roja-freedom-fighter",
    });
    s.corp.credits = 10; // rez cost, not what the test is about
    s = corpInstall(s, "rototurret-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 15; // install and pump costs
    s = runnerInstall(s, "aghora-1");
    s = toRunnerAction(s);
    const before = snapshot(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["rototurret-1"] });
    // Reina Roja: the first ice rezzed this turn costs 1 more.
    expectStateDelta(before, s, { "corp.credits": -5 });
    for (let i = 0; i < 3; i++) s = act(s, use("aghora-1", "aghora-pump"));
    expect(listed(s, breakSub("aghora-1"))).toBe(false);
  });

  it("Aghora: its swap can bring in another copy of Aghora from the grip (ruling 2)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["aghora", "aghora"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 20; // install and swap costs
    s = runnerInstall(s, "aghora-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, use("aghora-1", "aghora-swap"));
    if (s.pendingChoice) s = pick(s, "aghora-2");
    expect(s.runner.installed).toContain("aghora-2");
    expect(s.runner.hand).toContain("aghora-1");
  });

  // --- Ankusa -----------------------------------------------------------

  it.skip("Ankusa: fully breaking Paper Wall on the Runner's turn returns it to HQ, and it is not trashed (ruling 1; filed, area 11, CR 9.2.8b: a fully broken ice goes to Archives, not HQ)", () => {
    let s = newGame({ hq: ["paper-wall"], grip: ["ankusa"] });
    s = corpInstall(s, "paper-wall-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 20; // install, pump and break costs
    s = runnerInstall(s, "ankusa-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["paper-wall-1"] });
    s = act(s, use("ankusa-1", "ankusa-pump"));
    s = act(s, brk("ankusa-1", 0));
    s = take(s, { type: "pass_window" });
    s = settle(s, (x) => !x.run || x.run.phase === "movement");
    expect(s.cards["paper-wall-1"]?.zone).toBe("corp:hq");
    expect(s.corp.discardPile).not.toContain("paper-wall-1");
  });

  it.skip("Ankusa: on a Knifed run, the first barrier Ankusa fully breaks goes to HQ, and Knifed then trashes no later barrier (ruling 1; follow-up; filed, area 11, CR 9.2.8b: a fully broken ice goes to Archives, not HQ)", () => {
    let s = newGame({
      hq: ["ice-wall", "ice-wall"],
      grip: ["ankusa", "corroder", "knifed"],
    });
    s.corp.credits = 10; // rez costs
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 30; // install, event and break costs
    s = runnerInstall(s, "ankusa-1");
    s = runnerInstall(s, "corroder-1");
    const [outer, inner] = s.servers.hq.ice;
    s = act(s, { type: "play_event", cardId: "knifed-1", serverId: "hq" });
    s = runRezzing(s, (x) => x.timingKey === "run.encounterPaw");
    s = act(s, use("ankusa-1", "ankusa-pump"));
    s = act(s, brk("ankusa-1", 0));
    s = take(s, { type: "pass_window" });
    s = drive(s, (x) => !x.run || x.run.phase === "movement");
    s = resolveFirst(s, "Ankusa");
    s = settle(s, (x) => !x.run || x.run.phase === "movement");
    expect(s.cards[outer!]?.zone).toBe("corp:hq");
    s = runRezzing(
      s,
      (x) =>
        !x.run ||
        (x.timingKey === "run.encounterPaw" &&
          x.cards[inner!]?.rezzed === true),
    );
    s = act(s, brk("corroder-1", 0));
    s = take(s, { type: "pass_window" });
    s = settle(s, (x) => !x.run || x.run.phase === "movement");
    expect(s.cards[inner!]?.zone).toBe("server:hq:ice");
  });

  // --- Aumakua ----------------------------------------------------------

  // The ruling (2017-10-17, Michael Boggs FAQ, not verified) is no longer on
  // the card's netrunnerdb.com page. The printed text gives the same answer
  // on its own: the counter is placed "whenever you finish breaching a
  // server", once per breach, however many cards were accessed.
  it("Aumakua: breaching HQ with an upgrade in its root, it gets 1 virus counter once, after the whole access step (ruling 1; answered part)", () => {
    let s = newGame({ hq: ["manta-grid", "hedge-fund"], grip: ["aumakua"] });
    s = corpInstall(s, "manta-grid-1", { root: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "aumakua-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    const { state, accessed } = walkThrough(s);
    expect(accessed.length).toBe(2);
    expect(state.cards["aumakua-1"]?.virusCounters ?? 0).toBe(1);
  });

  // --- Berserker --------------------------------------------------------

  it("Berserker: its strength boost from Eli 1.0's 2 subroutines ends with that encounter, so it cannot break the next barrier, Bastion (strength 4) (ruling 1)", () => {
    let s = newGame({ hq: ["bastion", "eli-1-0"], grip: ["berserker"] });
    s.corp.credits = 20; // rez costs, not what the test is about
    s = corpInstall(s, "bastion-1", { ice: "hq" });
    // Bastion is rezzed on this run and ends it.
    s = passRun(
      startRun(endTurn(s), "hq", "encounter_ice", 0, { rez: ["bastion-1"] }),
    );
    s = toCorpAction(s);
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 20; // install and break costs
    s = runnerInstall(s, "berserker-1");
    const eli = s.servers.hq.ice.indexOf("eli-1-0-1");
    s = startRun(s, "hq", "encounter_ice", eli, { rez: ["eli-1-0-1"] });
    // Berserker 2 + 2 = 4 matches Eli 1.0's strength 4.
    s = act(s, brk("berserker-1", 0));
    s = act(s, brk("berserker-1", 1));
    s = drive(
      s,
      (x) =>
        x.timingKey === "run.encounterPaw" &&
        x.run?.position === x.servers.hq.ice.indexOf("bastion-1"),
    );
    // Against Bastion (1 subroutine) it is 2 + 1 = 3, below 4.
    expect(listed(s, breakSub("berserker-1"))).toBe(false);
  });

  /**
   * Galahad (strength 1) on HQ, Helheim Servers rezzed in its root, Lancelot
   * and Merlin in HQ for Galahad to reveal. On the Runner's turn Berserker
   * encounters Galahad and the Corp uses Helheim `boosts` times (+2 each).
   */
  function galahadEncounter(boosts: number): GameState {
    let s = newGame({
      hq: [
        "galahad",
        "helheim-servers",
        "lancelot",
        "merlin",
        "hedge-fund",
        "hedge-fund",
      ],
      grip: ["berserker"],
    });
    s.corp.credits = 20; // rez costs
    s = corpInstall(s, "galahad-1", { ice: "hq" });
    s = rez(
      corpInstall(s, "helheim-servers-1", { root: "hq" }),
      "helheim-servers-1",
    );
    s = endTurn(s);
    s.runner.credits = 20; // install cost
    s = runnerInstall(s, "berserker-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["galahad-1"] });
    s = resolveFirst(s, "Berserker");
    // The Corp reveals both grail ice; Galahad gains their subroutines.
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      const card = ids.find((id) => id.startsWith("choose-card:"));
      s = choose(s, card ?? ids.find((id) => id !== "choose-cards-done")!);
    }
    for (let i = 0; i < boosts; i++) {
      if (s.priorityStack.at(-1)?.priorityHolder !== "corp")
        s = take(s, { type: "pass_window" });
      s = take(s, use("helheim-servers-1", "helheim-boost"));
      if (s.pendingChoice) s = pick(s, "hedge-fund");
    }
    if (s.priorityStack.at(-1)?.priorityHolder !== "runner")
      s = take(s, { type: "pass_window" });
    return s;
  }

  it("control: Berserker matches Galahad boosted once by Helheim Servers (strength 3), and Galahad has gained the 2 grail subroutines", () => {
    const s = galahadEncounter(1);
    expect(s.servers.hq.ice).toEqual(["galahad-1"]);
    expect(listed(s, breakSub("berserker-1", 2))).toBe(true);
  });

  it("Berserker: on the Runner's turn it counts only Galahad's printed subroutine before Galahad gains more, so at strength 3 it cannot break Galahad boosted to 5 (ruling 1; follow-up, CR 9.2.8b)", () => {
    const s = galahadEncounter(2);
    expect(listed(s, breakSub("berserker-1"))).toBe(false);
  });

  // --- Bishop -----------------------------------------------------------

  it("Bishop: hosted on ice protecting a central server it moves only to ice protecting a remote server, and from there only to ice protecting a central server (ruling 3)", () => {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "ice-wall"],
      grip: ["bishop"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = corpInstall(s, "ice-wall-3", "new");
    s = endTurn(s);
    s = runnerInstall(s, "bishop-1");
    s = act(s, use("bishop-1", "bishop-host"));
    s = choose(s, "host:ice-wall-1");
    s = act(s, use("bishop-1", "bishop-host"));
    // From HQ's ice the only legal host is the remote server's ice.
    if (s.pendingChoice) {
      expect(choiceIds(s)).toEqual(["host:ice-wall-3"]);
      s = choose(s, "host:ice-wall-3");
    }
    expect(s.cards["bishop-1"]?.hostId).toBe("ice-wall-3");
    s = toRunnerAction(endTurn(s));
    s = act(s, use("bishop-1", "bishop-host"));
    expect(anyOrder(choiceIds(s))).toEqual(
      anyOrder(["host:ice-wall-1", "host:ice-wall-2"]),
    );
  });

  it("Bishop: hosted on a non-ice card (Djinn), it can move to ice protecting any server (ruling 3)", () => {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "ice-wall"],
      grip: ["djinn", "bishop"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = corpInstall(s, "ice-wall-3", "new");
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "djinn-1");
    s = act(s, {
      type: "basic_install",
      cardId: "bishop-1",
      destination: { kind: "host_card", hostId: "djinn-1" },
    });
    expect(s.cards["bishop-1"]?.hostId).toBe("djinn-1");
    s = act(s, use("bishop-1", "bishop-host"));
    expect(anyOrder(choiceIds(s))).toEqual(
      anyOrder(["host:ice-wall-1", "host:ice-wall-2", "host:ice-wall-3"]),
    );
  });

  // --- Brahman ----------------------------------------------------------

  it("Brahman: after Brahman and Faerie both break subroutines, resolving Brahman first puts Faerie on top of the stack instead of in the heap (ruling 1; CR 9.2.8d)", () => {
    let s = newGame({ hq: ["rototurret"], grip: ["brahman", "faerie"] });
    s = corpInstall(s, "rototurret-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install and break costs
    s = runnerInstall(s, "brahman-1");
    s = runnerInstall(s, "faerie-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["rototurret-1"] });
    s = act(s, brk("faerie-1", 0));
    s = act(s, brk("brahman-1", 1));
    s = take(s, { type: "pass_window" });
    s = drive(s, () => false);
    s = resolveFirst(s, "Brahman");
    s = pick(s, "faerie");
    expect(s.runner.deck[0]).toBe("faerie-1");
    expect(s.runner.discardPile).not.toContain("faerie-1");
  });

  // --- Bukhgalter, Makler -----------------------------------------------

  it("Bukhgalter: it still gains 2 credits for fully breaking Guard when Datasucker lowered Guard's strength in that encounter (ruling 1)", () => {
    let s = newGame({ hq: ["guard"], grip: ["datasucker", "bukhgalter"] });
    s.corp.credits = 10; // rez cost
    s = corpInstall(s, "guard-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "datasucker-1");
    s = runnerInstall(s, "bukhgalter-1");
    // A successful run on R&D gives Datasucker its counter.
    s = passRun(act(s, { type: "basic_run", serverId: "rd" }));
    s = toRunnerAction(endTurn(endTurn(s)));
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["guard-1"] });
    s = act(s, use("datasucker-1", "datasucker-weaken"));
    const before = snapshot(s);
    s = act(s, brk("bukhgalter-1", 0));
    s = take(s, { type: "pass_window" });
    s = drive(s, (x) => !x.run || x.run.phase === "movement");
    // 1 credit to break, then 2 gained.
    expectStateDelta(before, s, { "runner.credits": 1 });
  });

  it("Makler: it still gains 1 credit for fully breaking Wall of Static when Datasucker lowered its strength in that encounter (ruling 1)", () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: ["datasucker", "makler"],
    });
    s.corp.credits = 10; // rez cost
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "datasucker-1");
    s = runnerInstall(s, "makler-1");
    s = passRun(act(s, { type: "basic_run", serverId: "rd" }));
    s = toRunnerAction(endTurn(endTurn(s)));
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wall-of-static-1"] });
    s = act(s, use("datasucker-1", "datasucker-weaken"));
    const before = snapshot(s);
    s = act(s, brk("makler-1", 0));
    s = take(s, { type: "pass_window" });
    s = drive(s, (x) => !x.run || x.run.phase === "movement");
    // 2 credits to break, then 1 gained.
    expectStateDelta(before, s, { "runner.credits": -1 });
  });

  /**
   * Masvingo on HQ, rezzed in the run (1 advancement counter, 1 subroutine),
   * with Mumbad Construction Co. holding a token. The Runner fully breaks it
   * with `breaker` (Bukhgalter after Pelangi makes it a sentry), then the
   * Corp moves Mumbad's token onto Masvingo, which gains a subroutine.
   * Returns the Runner's credit change from the break, the credits right
   * after it, and the state once the encounter is over.
   */
  function masvingoGainsSub(breaker: "makler" | "bukhgalter") {
    let s = newGame({
      hq: ["masvingo", "mumbad-construction-co"],
      grip: [breaker, "pelangi"],
    });
    s.corp.credits = 20; // install and rez costs
    s = corpInstall(s, "masvingo-1", { ice: "hq" });
    s = corpInstall(s, "mumbad-construction-co-1", "new");
    s = rez(s, "mumbad-construction-co-1");
    // Mumbad gets its token as the Corp's next turn begins.
    s = endTurn(toCorpAction(endTurn(s)));
    s.runner.credits = 20; // install, pump and break costs
    s = runnerInstall(s, `${breaker}-1`);
    if (breaker === "bukhgalter") s = runnerInstall(s, "pelangi-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["masvingo-1"] });
    if (breaker === "bukhgalter") {
      s = act(s, use("pelangi-1", "pelangi-grant-subtype"));
      s = choose(s, "pelangi:sentry");
      s = act(s, use("bukhgalter-1", "bukhgalter-pump"));
      s = act(s, use("bukhgalter-1", "bukhgalter-pump"));
    } else {
      s = act(s, use("makler-1", "makler-pump"));
    }
    const beforeBreak = snapshot(s);
    s = act(s, brk(`${breaker}-1`, 0));
    const broke = s.runner.credits - beforeBreak.runner.credits;
    const afterBreak = s.runner.credits;
    s = take(s, { type: "pass_window" });
    s = take(s, use("mumbad-construction-co-1", "mcc-move-adv"));
    if (s.pendingChoice) s = pick(s, "masvingo-1");
    expect(s.cards["masvingo-1"]?.advancementCounters).toBe(2);
    s = settle(s, (x) => !x.run || x.run.phase === "movement");
    return { broke, s, afterBreak };
  }

  it("Bukhgalter: when the fully broken ice gains another subroutine, the Runner keeps the 2 credits and gains none again (ruling 1; follow-up)", () => {
    const { broke, s, afterBreak } = masvingoGainsSub("bukhgalter");
    expect(broke).toBe(1); // 1 to break, 2 gained
    // Nothing is gained again and nothing is paid back.
    expect(s.runner.credits).toBe(afterBreak);
  });

  it("Makler: when the fully broken ice gains another subroutine, the Runner keeps the credit and gains none again (ruling 1; follow-up)", () => {
    const { broke, s, afterBreak } = masvingoGainsSub("makler");
    expect(broke).toBe(-1); // 2 to break, 1 gained
    // Nothing is gained again and nothing is paid back.
    expect(s.runner.credits).toBe(afterBreak);
  });

  // --- Chisel -----------------------------------------------------------

  // The netrunnerdb.com page today gives this ruling with Leech and Devil
  // Charm as its examples (our data has Datasucker and Null: Whistleblower);
  // these tests follow the page.
  it("Chisel: Leech used in the encounter's paid ability window comes after Chisel's check, so Enigma brought to 0 strength is not trashed (ruling 4; CR 6.9.3b)", () => {
    let s = newGame({ hq: ["enigma"], grip: ["leech", "chisel"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "leech-1");
    s = act(s, {
      type: "basic_install",
      cardId: "chisel-1",
      destination: { kind: "host_ice", iceId: "enigma-1" },
    });
    // A successful run on R&D gives Leech its counter.
    s = passRun(act(s, { type: "basic_run", serverId: "rd" }));
    s = toRunnerAction(endTurn(endTurn(s)));
    expect(s.cards["leech-1"]?.virusCounters ?? 0).toBe(1);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    // Enigma (2) has 1 counter from Chisel's check: strength 1, so Leech takes it to 0.
    expect(s.cards["chisel-1"]?.virusCounters ?? 0).toBe(1);
    s = act(s, use("leech-1", "leech-weaken"));
    s = take(s, { type: "pass_window" });
    s = settle(s, (x) => !x.run || x.run.phase === "movement");
    expect(s.cards["enigma-1"]?.zone).toBe("server:hq:ice");
  });

  it.skip("Chisel: with Devil Charm's −6 resolved first, Chisel sees Enigma below 0 strength and trashes it (ruling 4; filed, area 11, CR 9.2.8d: Devil Charm loss does not trigger Chisel)", () => {
    let s = newGame({ hq: ["enigma"], grip: ["chisel", "devil-charm"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "devil-charm-1");
    s = act(s, {
      type: "basic_install",
      cardId: "chisel-1",
      destination: { kind: "host_ice", iceId: "enigma-1" },
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    // Both abilities meet their condition as the encounter begins; the
    // Runner resolves Devil Charm first and uses it.
    s = resolveFirst(s, "Devil Charm");
    if (s.pendingChoice?.sourceId === "devil-charm-1") {
      const use = choiceIds(s).find((id) => id !== "decline");
      s = choose(s, use!);
    }
    s = settle(s, (x) => x.timingKey === "run.encounterPaw" || !x.run);
    expect(s.cards["enigma-1"]?.zone).toBe("corp:archives");
    expect(s.runner.installed).not.toContain("devil-charm-1");
  });

  // Scaled: Chisel's 3 counters from Contaminate plus the −1 of Ice Carver
  // and of The Tungsten Tailor bring Seraph (5) to 0, as 5 counters would.
  it.skip("Chisel: on the Runner's turn, Chisel trashes Seraph at 0 strength before Seraph's own encounter ability resolves, so the Runner pays nothing (ruling 4; follow-up; filed, area 11, CR 9.2.8b: Seraph encounter ability still resolves first)", () => {
    let s = newGame({
      hq: ["seraph"],
      grip: ["chisel", "contaminate", "ice-carver", "the-tungsten-tailor"],
    });
    s.corp.credits = 15; // Seraph's rez cost
    s = corpInstall(s, "seraph-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 30; // install and event costs
    s = act(s, {
      type: "basic_install",
      cardId: "chisel-1",
      destination: { kind: "host_ice", iceId: "seraph-1" },
    });
    s = act(s, { type: "play_event", cardId: "contaminate-1" });
    if (s.pendingChoice) s = choose(s, "contaminate:chisel-1");
    expect(s.cards["chisel-1"]?.virusCounters ?? 0).toBe(3);
    s = runnerInstall(s, "ice-carver-1");
    s = runnerInstall(s, "the-tungsten-tailor-1");
    s = toRunnerAction(endTurn(endTurn(s)));
    const before = snapshot(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = take(s, { type: "rez_ice", cardId: "seraph-1" });
    s = drive(s, (x) => !!x.pendingChoice || x.run?.phase !== "approach_ice");
    expect(
      s.pendingChoice?.sourceId,
      "Seraph's encounter ability is offered",
    ).not.toBe("seraph-1");
    expect(s.cards["seraph-1"]?.zone).toBe("corp:archives");
    expectStateDelta(before, s, { "runner.clicks": -1 });
  });

  it("control: without The Tungsten Tailor, Chisel on a rezzed Ice Wall places a counter and the ice stays (CR 6.9.3a)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["chisel"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }));
    s = act(s, {
      type: "basic_install",
      cardId: "chisel-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = passRun(act(s, { type: "basic_run", serverId: "hq" }));
    expect(s.cards["ice-wall-1"]?.zone).toBe("server:hq:ice");
    expect(s.cards["chisel-1"]?.virusCounters ?? 0).toBe(1);
  });

  // The page today names The Tungsten Tailor (our data: Ice Carver).
  it("Chisel: The Tungsten Tailor's −1 already applies as the encounter begins, so Chisel sees Ice Wall at 0 strength and trashes it (ruling 3)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["chisel", "the-tungsten-tailor"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }));
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "the-tungsten-tailor-1");
    s = act(s, {
      type: "basic_install",
      cardId: "chisel-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = passRun(act(s, { type: "basic_run", serverId: "hq" }));
    expect(s.cards["ice-wall-1"]?.zone).toBe("corp:archives");
  });

  // --- Consume ----------------------------------------------------------

  it.skip("Consume: with 1 counter on Consume and 1 on Hivemind, Consume gains 2 credits for each (4) and removes only its own counter (ruling 1; scaled from 2 and 2; outdated in that part, CR 1.9.4; filed, area 12, CR 1.2.1: it does not count the counters on Hivemind)", () => {
    let s = newGame({ hq: ["pad-campaign"], grip: ["consume", "hivemind"] });
    s = endTurn(s);
    s.runner.credits = 10; // install and trash costs
    s = runnerInstall(s, "consume-1");
    s = runnerInstall(s, "hivemind-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = accessFromHq(s, "pad-campaign-1");
    s = take(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    if (s.pendingChoice) s = pick(s, "place");
    s = toRunnerAction(s);
    expect(s.cards["consume-1"]?.virusCounters ?? 0).toBe(1);
    expect(s.cards["hivemind-1"]?.virusCounters ?? 0).toBe(1);
    const before = snapshot(s);
    s = act(s, use("consume-1", "consume-cash"));
    expectStateDelta(before, s, {
      "runner.credits": 4,
      "cards.consume-1.virusCounters": -1,
    });
  });

  it("Consume: when Apocalypse trashes a Corp card, Consume gets its virus counter before it is turned facedown, and keeps it facedown (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["pad-campaign", "hedge-fund", "hedge-fund"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["consume", "apocalypse"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = endTurn(s);
    s.runner.credits = 20; // install and event costs
    s = runnerInstall(s, "consume-1");
    s = toRunnerAction(endTurn(endTurn(s)));
    for (const server of ["hq", "rd", "archives"] as const) {
      s = walkThrough(act(s, { type: "basic_run", serverId: server })).state;
    }
    s = act(s, { type: "play_event", cardId: "apocalypse-1" });
    if (s.pendingChoice) s = pick(s, "place");
    expect(s.cards["pad-campaign-1"]?.zone).toBe("corp:archives");
    expect(s.cards["consume-1"]?.faceup).toBe(false);
    expect(s.cards["consume-1"]?.virusCounters ?? 0).toBe(1);
  });

  // --- Copycat ----------------------------------------------------------

  it("Copycat: ice bypassed with Inside Job is also passed, so Copycat triggers and the run continues from the copy on R&D (ruling 2)", () => {
    let s = newGame({
      hq: ["ice-wall", "ice-wall"],
      grip: ["copycat", "inside-job"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = endTurn(s);
    s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }));
    s = passRun(startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-2"] }));
    s = runnerInstall(s, "copycat-1");
    s = act(s, { type: "play_event", cardId: "inside-job-1", serverId: "hq" });
    s = drive(s, () => false);
    expect(anyOrder(choiceIds(s))).toEqual(anyOrder(["decline", "jump"]));
    s = choose(s, "jump");
    expect(s.cards["copycat-1"]?.zone).toBe("runner:heap");
    expect(s.run?.attackedServerId).toBe("rd");
  });

  // --- Cordyceps --------------------------------------------------------

  /**
   * Awakening Center in a remote server hosts Eli 1.0 facedown; another Eli
   * 1.0 protects HQ and Ice Wall protects R&D. On the Runner's turn Cordyceps
   * and Corroder are installed.
   */
  function cordycepsBoard(): GameState {
    let s = newGame({
      hq: ["awakening-center", "eli-1-0", "eli-1-0", "ice-wall"],
      grip: ["cordyceps", "corroder"],
    });
    s.corp.credits = 20; // rez costs
    s = rez(corpInstall(s, "awakening-center-1", "new"), "awakening-center-1");
    s = act(s, {
      type: "basic_install",
      cardId: "eli-1-0-1",
      destination: { kind: "host_upgrade", hostId: "awakening-center-1" },
    });
    s = corpInstall(s, "eli-1-0-2", { ice: "hq" });
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    s.runner.credits = 15; // install and break costs
    s = runnerInstall(s, "cordyceps-1");
    s = runnerInstall(s, "corroder-1");
    return s;
  }

  it("Cordyceps: a rezzed bioroid protecting HQ can be swapped with the ice hosted on Awakening Center (ruling 1)", () => {
    let s = cordycepsBoard();
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-2"] });
    s = act(s, use("corroder-1", "corroder-pump"));
    s = act(s, use("corroder-1", "corroder-pump"));
    s = act(s, brk("corroder-1", 0));
    s = act(s, brk("corroder-1", 1));
    s = passRun(s);
    s = choose(s, "swap");
    if (s.pendingChoice && choiceIds(s).some((id) => id.includes("eli-1-0-2")))
      s = pick(s, "eli-1-0-2");
    expect(choiceIds(s)).toContain("swap-other:eli-1-0-1");
    s = choose(s, "swap-other:eli-1-0-1");
    expect(s.cards["eli-1-0-2"]?.hostId).toBe("awakening-center-1");
    expect(s.servers.hq.ice).toEqual(["eli-1-0-1"]);
  });

  it("Cordyceps: an unrezzed piece of ice protecting HQ cannot be swapped onto Awakening Center, only with other installed ice (ruling 1)", () => {
    let s = cordycepsBoard();
    s = passRun(act(s, { type: "basic_run", serverId: "hq" }));
    s = choose(s, "swap");
    if (s.pendingChoice && choiceIds(s).some((id) => id.includes("eli-1-0-2")))
      s = pick(s, "eli-1-0-2");
    if (s.pendingChoice) {
      expect(choiceIds(s)).not.toContain("swap-other:eli-1-0-1");
      s = pick(s, "ice-wall-1");
    }
    expect(s.cards["eli-1-0-1"]?.hostId).toBe("awakening-center-1");
    expect(s.servers.rd.ice).toEqual(["eli-1-0-2"]);
  });

  // --- Customized Secretary ---------------------------------------------

  it.skip("Customized Secretary: a program installed from it moves off it and is installed in the rig (ruling 1; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = newGame({
      grip: ["customized-secretary"],
      stack: ["datasucker", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "customized-secretary-1");
    s = choose(s, "host:datasucker-1");
    if (s.pendingChoice) s = choose(s, "done");
    expect(s.cards["datasucker-1"]?.hostId).toBe("customized-secretary-1");
    s = act(s, use("customized-secretary-1", "customized-secretary-install"));
    if (choiceIds(s).includes("install:datasucker-1"))
      s = choose(s, "install:datasucker-1");
    if (choiceIds(s).includes("choose-cards-done"))
      s = choose(s, "choose-cards-done");
    expect(s.cards["datasucker-1"]?.zone).toBe("runner:installed");
    expect(s.cards["datasucker-1"]?.hostId).toBeUndefined();
    expect(s.cards["customized-secretary-1"]?.hostedCardIds ?? []).toEqual([]);
  });

  // --- Datasucker -------------------------------------------------------

  it("Datasucker: it cannot be used on an unrezzed Archangel encountered from HQ, while Leech can (ruling 1)", () => {
    let s = newGame({ hq: ["archangel"], grip: ["datasucker", "leech"] });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "datasucker-1");
    s = runnerInstall(s, "leech-1");
    s = passRun(act(s, { type: "basic_run", serverId: "rd" }));
    s = settle(s);
    expect(s.cards["datasucker-1"]?.virusCounters ?? 0).toBe(1);
    expect(s.cards["leech-1"]?.virusCounters ?? 0).toBe(1);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = settle(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = accessFromHq(s, "archangel-1");
    s = choose(s, "accept"); // the Corp pays 3 to make the Runner encounter it
    s = drive(s, (x) => x.timingKey === "run.encounterPaw");
    expect(s.cards["archangel-1"]?.rezzed).toBe(false);
    expect(listed(s, ability("datasucker-1", "datasucker-weaken"))).toBe(false);
    expect(listed(s, ability("leech-1", "leech-weaken"))).toBe(true);
  });

  // --- Dhegdheer --------------------------------------------------------

  it("Dhegdheer: a program installed onto it costs 1 credit less (ruling 2)", () => {
    let s = newGame({ grip: ["dhegdheer", "aumakua"] });
    s = endTurn(s);
    s = runnerInstall(s, "dhegdheer-1");
    s = toRunnerAction(s);
    const before = snapshot(s);
    s = act(s, {
      type: "basic_install",
      cardId: "aumakua-1",
      destination: { kind: "host_card", hostId: "dhegdheer-1" },
    });
    // Aumakua's install cost is 3.
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(s.cards["aumakua-1"]?.hostId).toBe("dhegdheer-1");
  });

  // --- Disrupter --------------------------------------------------------

  it("control: Hunter's Trace[3] against 0 link gives the Runner 1 tag (CR 10.8.6)", () => {
    let s = newGame({ hq: ["hunter"] });
    s = corpInstall(s, "hunter-1", { ice: "hq" });
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hunter-1"] });
    s = take(s, { type: "pass_window" });
    s = settle(s, (x) => !x.run || x.run.phase === "movement");
    expect(s.runner.tags).toBe(1);
  });

  // The ruling (2017-04-09, Official FAQ, not verified) is no longer on the
  // card's netrunnerdb.com page. The printed text and the CR give the same
  // answer: Disrupter is an interrupt to the trace, whose "when a trace is
  // initiated" moment comes before either player spends (CR 10.8.6a-d), and
  // a trace strength of 0 does not exceed a link strength of 0, so the trace
  // is unsuccessful (CR 10.8.4).
  it.skip("Disrupter: it is used as Hunter's trace is initiated, and the trace at base strength 0 against 0 link gives no tag (ruling 1; initiation part; filed, area 11, CR 10.8.6a: it is not offered when the trace initiates)", () => {
    let s = newGame({ hq: ["hunter"], grip: ["disrupter"] });
    s = corpInstall(s, "hunter-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "disrupter-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hunter-1"] });
    let offered: Action | undefined;
    for (let i = 0; i < 20 && s.run?.phase === "encounter_ice"; i++) {
      offered = legalActions(s).find(ability("disrupter-1"));
      if (offered || s.pendingChoice) break;
      s = take(s, { type: "pass_window" });
    }
    expect(offered, "Disrupter offered when the trace initiates").toBeDefined();
    s = take(s, offered!);
    s = settle(s, (x) => !x.run || x.run.phase === "movement");
    expect(s.runner.tags).toBe(0);
    expect(s.cards["disrupter-1"]?.zone).toBe("runner:heap");
  });

  // --- Diwan ------------------------------------------------------------

  it("control: Diwan choosing HQ makes ice installed protecting HQ cost the Corp 1 more (CR 1.16.10)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["diwan"] });
    s = endTurn(s);
    s = runnerInstall(s, "diwan-1");
    s = choose(s, "diwan:hq");
    s = toCorpAction(s);
    const before = snapshot(s);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    // The first ice on HQ has install cost 0.
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  // Printed text against the ruling: the ruling (2017-05-01, FAQ by Damon
  // Stone, not verified by the NSG rules team) said upgrades in a central
  // server's root are not "in" that server. It is no longer on the card's
  // netrunnerdb.com page. The printed text at the cards pin says "in the
  // root of or protecting that server", and card text wins (CR 1.2.1).
  it("Diwan: its current printed text names the root of the chosen server, so an upgrade installed in the root of HQ costs 1 more, superseding the older ruling (ruling 1; CR 1.2.1)", () => {
    let s = newGame({ hq: ["manta-grid"], grip: ["diwan"] });
    s = endTurn(s);
    s = runnerInstall(s, "diwan-1");
    s = choose(s, "diwan:hq");
    s = toCorpAction(s);
    const before = snapshot(s);
    s = corpInstall(s, "manta-grid-1", { root: "hq" });
    // An upgrade has no install cost: the 1 credit is Diwan's.
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  // --- Djinn ------------------------------------------------------------

  it("Djinn: installing Djinn does not move an already installed program onto it, and no action can later (ruling 3)", () => {
    let s = newGame({ grip: ["djinn", "exer"] });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "exer-1");
    s = runnerInstall(s, "djinn-1");
    expect(s.pendingChoice).toBeNull();
    s = toRunnerAction(s);
    expect(s.cards["exer-1"]?.hostId).toBeUndefined();
    expect(s.cards["djinn-1"]?.hostedCardIds ?? []).toEqual([]);
    expect(
      listed(
        s,
        (a) =>
          ("cardId" in a && a.cardId === "exer-1") ||
          ("hostId" in a && (a as { hostId?: string }).hostId === "djinn-1"),
      ),
    ).toBe(false);
  });

  it("Djinn: installing a non-icebreaker program, the Runner may install it in the rig or onto Djinn (ruling 3)", () => {
    let s = newGame({ grip: ["djinn", "datasucker"] });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "djinn-1");
    s = toRunnerAction(s);
    const installs = legalActions(s).filter(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === "datasucker-1" &&
        !a.trashFirst,
    );
    expect(
      anyOrder(
        installs.map((a) =>
          a.type === "basic_install"
            ? `${a.destination.kind}:${"hostId" in a.destination ? a.destination.hostId : ""}`
            : "",
        ),
      ),
    ).toEqual(anyOrder(["installed:", "host_card:djinn-1"]));
  });

  // --- Eater ------------------------------------------------------------

  it("Eater: after Eater breaks on the Archives run, the cards in Archives are turned faceup but none is accessed (ruling 2)", () => {
    let s = newGame({
      hq: [
        "ice-wall",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      rd: ["hostile-takeover"],
      grip: ["eater"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    // The Corp ends its turn over hand size and discards the agenda it drew.
    s = endTurn(s);
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    expect(s.cards["hostile-takeover-1"]?.faceup).toBe(false);
    s.runner.credits = 10; // install and break costs
    s = runnerInstall(s, "eater-1");
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, brk("eater-1", 0));
    s = passRun(s);
    expect(s.cards["hostile-takeover-1"]?.faceup).toBe(true);
    expect(s.cards["hostile-takeover-1"]?.zone).toBe("corp:archives");
    expect(s.runner.scoreArea).toEqual([]);
  });

  // --- Endless Hunger ---------------------------------------------------

  /** A run on HQ through `ice`, Endless Hunger used once, the Runner with no credits. */
  function endlessHungerRun(ice: string): string[] {
    let s = newGame({
      hq: [ice],
      grip: ["endless-hunger", "armitage-codebusting"],
    });
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "endless-hunger-1");
    s = runnerInstall(s, "armitage-codebusting-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
    // No credits: Pop-up Window's "unless the Runner pays 1" cannot be paid.
    s.runner.credits = 0;
    const hunger = legalActions(s).find(
      ability("endless-hunger-1", "endless-hunger-break"),
    );
    if (hunger) {
      s = take(s, hunger);
      if (choiceIds(s).includes("eh:armitage-codebusting-1"))
        s = choose(s, "eh:armitage-codebusting-1");
    }
    return walkThrough(s).accessed;
  }

  it("control: Endless Hunger breaks Ice Wall's End the run, and the run reaches HQ", () => {
    expect(endlessHungerRun("ice-wall").length).toBe(1);
  });

  it.skip("Endless Hunger: it cannot break Pop-up Window's subroutine, which only includes the words end the run, so the run ends (ruling 2; filed, area 11, CR 1.2.1: it breaks a subroutine it cannot break)", () => {
    expect(endlessHungerRun("pop-up-window")).toEqual([]);
  });

  // --- eXer -------------------------------------------------------------

  /** Run R&D (Hostile Takeover on top) with Pantograph; install eXer before or from Pantograph. */
  function exerRun(preinstalled: boolean): string[] {
    let s = newGame({
      rd: ["hedge-fund", "hostile-takeover", "hedge-fund"],
      grip: ["pantograph", "exer"],
    });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "pantograph-1");
    if (preinstalled) s = runnerInstall(s, "exer-1");
    s = passRun(act(s, { type: "basic_run", serverId: "rd" }));
    // Pantograph after the steal: install eXer now, or nothing.
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    s = choose(s, preinstalled ? "decline" : "exer-1");
    expect(s.cards["exer-1"]?.zone).toBe("runner:installed");
    return walkThrough(s).accessed;
  }

  it("control: with eXer installed before the run, the Runner accesses a second card from R&D", () => {
    expect(exerRun(true)).toEqual(["hedge-fund-2"]);
  });

  it("eXer: installed with Pantograph after the first R&D access, it is too late to add an access to that breach (ruling 1)", () => {
    expect(exerRun(false)).toEqual([]);
  });

  // --- Femme Fatale -----------------------------------------------------

  /** Femme Fatale installed choosing Bastion on HQ. */
  function femmeBoard(extra: string[] = []): GameState {
    let s = newGame({
      hq: ["bastion", "bastion"],
      grip: ["femme-fatale", ...extra],
    });
    s.corp.credits = 20; // install and rez costs
    s = corpInstall(s, "bastion-1", { ice: "hq" });
    s = corpInstall(s, "bastion-2", { ice: "rd" });
    s = endTurn(s);
    s.runner.credits = 20; // Femme Fatale costs 9
    s = runnerInstall(s, "femme-fatale-1");
    return choose(s, "chosen-ice:bastion-1");
  }

  it("Femme Fatale: its bypass needs no strength match, so strength 2 Femme Fatale bypasses strength 4 Bastion (ruling 1)", () => {
    let s = femmeBoard();
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    expect(s.pendingChoice?.sourceId).toBe("femme-fatale-1");
    expect(choiceIds(s)).toContain("bypass");
    s = choose(s, "bypass");
    expect(s.run?.phase).toBe("movement");
  });

  it("Femme Fatale: a Runner who cannot pay for the bypass is not offered it (CR 1.16.1)", () => {
    let s = femmeBoard();
    s.runner.credits = 0;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.pendingChoice).toBeNull();
  });

  it("Femme Fatale: the credit on Cyberfeeder can pay for its bypass (ruling 2)", () => {
    let s = femmeBoard(["cyberfeeder"]);
    s = runnerInstall(s, "cyberfeeder-1");
    // Only Cyberfeeder's recurring credit is left to pay with.
    s.runner.credits = 0;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    expect(s.pendingChoice?.sourceId).toBe("femme-fatale-1");
    expect(choiceIds(s)).toContain("bypass");
  });

  it.skip("Femme Fatale: reinstalled with Rejig, it forgets the ice chosen at its first install and cannot bypass it (ruling 3; filed, area 11, CR 1.12.1: it still remembers the ice after a reinstall)", () => {
    let s = femmeBoard(["rejig"]);
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "rejig-1" });
    s = choose(s, "install-femme-fatale-1");
    if (s.pendingChoice?.sourceId === "femme-fatale-1")
      s = choose(s, "chosen-ice:bastion-2");
    expect(s.cards["femme-fatale-1"]?.zone).toBe("runner:installed");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    expect(s.pendingChoice?.sourceId).not.toBe("femme-fatale-1");
  });

  it.skip("Femme Fatale: the chosen ice, trashed, returned to HQ and installed again, is a new object it cannot bypass (ruling 4; filed, area 11, CR 1.12.1: it still remembers a new ice object)", () => {
    let s = newGame({
      hq: ["bastion", "ice-wall", "archived-memories"],
      grip: ["femme-fatale"],
    });
    s.corp.credits = 20; // install and rez costs
    s = corpInstall(s, "bastion-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 20; // Femme Fatale costs 9
    s = runnerInstall(s, "femme-fatale-1");
    s = choose(s, "chosen-ice:bastion-1");
    s = toCorpAction(s);
    // Installing Ice Wall on HQ, the Corp first trashes Bastion (CR 8.5.6b).
    s = act(s, {
      type: "basic_install",
      cardId: "ice-wall-1",
      destination: { kind: "protect", serverId: "hq" },
      trashFirst: true,
    });
    s = choose(s, "cost-card:bastion-1");
    expect(s.cards["bastion-1"]?.zone).toBe("corp:archives");
    s = play(s, "archived-memories-1");
    if (s.pendingChoice) s = pick(s, "bastion-1");
    expect(s.cards["bastion-1"]?.zone).toBe("corp:hq");
    s = corpInstall(s, "bastion-1", { ice: "hq" });
    s = endTurn(s);
    const at = s.servers.hq.ice.indexOf("bastion-1");
    s = startRun(s, "hq", "encounter_ice", at, { rez: ["bastion-1"] });
    expect(s.pendingChoice?.sourceId).not.toBe("femme-fatale-1");
  });

  // --- Flashbang --------------------------------------------------------

  it("Flashbang: it must match Hunter's strength to derez it (ruling 1; CR 3.9.5g)", () => {
    let s = newGame({ hq: ["hunter"], grip: ["flashbang"] });
    s = corpInstall(s, "hunter-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 30; // install, pump and derez costs
    s = runnerInstall(s, "flashbang-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hunter-1"] });
    const derez = use("flashbang-1", "flashbang-derez");
    expect(applyAction(s, derez).ok).toBe(false);
    for (let i = 0; i < 4; i++)
      s = act(s, use("flashbang-1", "flashbang-pump"));
    s = take(s, derez);
    expect(s.cards["hunter-1"]?.rezzed).toBe(false);
  });

  // --- Gauss ------------------------------------------------------------

  /** Install Gauss, reinstall it with Rejig, then encounter `ice` on HQ. */
  function gaussReinstalled(ice: string): GameState {
    let s = newGame({ hq: [ice], grip: ["gauss", "rejig"] });
    s.corp.credits = 20; // rez cost
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "gauss-1");
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "rejig-1" });
    s = choose(s, "install-gauss-1");
    expect(s.cards["gauss-1"]?.zone).toBe("runner:installed");
    return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  }

  it("control: Gauss reinstalled the same turn has its +3, so it breaks strength 4 Bastion", () => {
    const s = gaussReinstalled("bastion");
    expect(listed(s, breakSub("gauss-1", 0))).toBe(true);
  });

  it("Gauss: uninstalled and reinstalled in one turn it is a new object with +3 only, not +6, so it cannot break strength 7 Hadrian's Wall (ruling 1; CR 1.12.1)", () => {
    const s = gaussReinstalled("hadrians-wall");
    expect(listed(s, breakSub("gauss-1"))).toBe(false);
  });

  // --- God of War -------------------------------------------------------

  /** God of War and Decoy installed, played to the Runner's next turn begins. */
  function godOfWarTurnBegins(): GameState {
    let s = newGame({ grip: ["god-of-war", "decoy"] });
    s = endTurn(s);
    s.runner.credits = 10; // install costs
    s = runnerInstall(s, "god-of-war-1");
    s = runnerInstall(s, "decoy-1");
    s = toRunnerTurnBegin(endTurn(s));
    expect(s.pendingChoice?.sourceId).toBe("god-of-war-1");
    return choose(s, "accept");
  }

  it("God of War: taking the tag is a cost, so Decoy cannot avoid it and the 2 virus counters are placed (ruling 1; outdated, docs/cr-removed-rules.md: a cost can no longer be prevented; CR 1.16.1a)", () => {
    const s = settle(godOfWarTurnBegins());
    expect(s.runner.tags).toBe(1);
    expect(s.cards["decoy-1"]?.zone).toBe("runner:installed");
    expect(s.cards["god-of-war-1"]?.virusCounters ?? 0).toBe(2);
  });

  // --- Golden -----------------------------------------------------------

  it("control: after Golden fully breaks Rototurret, its derez ability can be used", () => {
    let s = newGame({ hq: ["rototurret"], grip: ["golden"] });
    s.corp.credits = 10; // rez cost
    s = corpInstall(s, "rototurret-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 15; // install and break costs
    s = runnerInstall(s, "golden-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["rototurret-1"] });
    s = act(s, brk("golden-1", 0));
    if (listed(s, breakSub("golden-1", 1))) s = act(s, brk("golden-1", 1));
    expect(listed(s, ability("golden-1", "golden-derez"))).toBe(true);
  });

  it("Golden: it cannot derez Troll, which has no subroutines for Golden to fully break (ruling 1)", () => {
    let s = newGame({ hq: ["troll"], grip: ["golden"] });
    s.corp.credits = 10; // rez cost
    s = corpInstall(s, "troll-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 15; // install costs
    s = runnerInstall(s, "golden-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["troll-1"] });
    // Troll's trace succeeds against 0 link: the Runner loses a click.
    if (s.pendingChoice) s = choose(s, "troll-lose-click");
    s = drive(s, (x) => x.timingKey === "run.encounterPaw");
    expect(listed(s, ability("golden-1", "golden-derez"))).toBe(false);
  });

  // --- Hivemind ---------------------------------------------------------

  /**
   * Hivemind (1 counter) and Cookbook installed, Ice Wall rezzed on HQ, then
   * Tranquilizer installed on it, resolving `first`'s ability first.
   */
  function tranquilize(first: "Cookbook" | "Tranquilizer"): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["hivemind", "cookbook", "tranquilizer"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 15; // install costs
    s = runnerInstall(s, "hivemind-1");
    s = runnerInstall(s, "cookbook-1");
    expect(s.cards["hivemind-1"]?.virusCounters ?? 0).toBe(1);
    s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }));
    s = act(s, {
      type: "basic_install",
      cardId: "tranquilizer-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      const before = s.pendingChoice;
      s = resolveFirst(s, first);
      if (s.pendingChoice === before) {
        if (choiceIds(s).includes("place")) s = choose(s, "place");
        else break;
      }
    }
    return s;
  }

  it.skip("Hivemind: with Cookbook resolved before Tranquilizer, Tranquilizer counts 3 hosted counters and derezzes its host ice right away (ruling 1; filed, area 11, CR 9.2.8d: Tranquilizer does not count the hosted counters)", () => {
    const s = tranquilize("Cookbook");
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
  });

  it("Hivemind: with Tranquilizer resolved before Cookbook, Tranquilizer counts only 2 hosted counters and its host ice stays rezzed (ruling 1; CR 9.2.8d)", () => {
    const s = tranquilize("Tranquilizer");
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  });

  // --- Inversificator ---------------------------------------------------

  it("Inversificator: ice in Archives cannot be chosen for its swap, only installed ice (ruling 1)", () => {
    let s = newGame({
      hq: ["enigma", "ice-wall", "ice-wall"],
      grip: ["inversificator"],
    });
    s.corp.credits = 10; // install and rez costs
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    // Installing a second Ice Wall on R&D, the Corp first trashes the first (CR 8.5.6b).
    s = act(s, {
      type: "basic_install",
      cardId: "ice-wall-2",
      destination: { kind: "protect", serverId: "rd" },
      trashFirst: true,
    });
    s = choose(s, "cost-card:ice-wall-1");
    s = endTurn(s);
    expect(s.corp.discardPile).toContain("ice-wall-1");
    s.runner.credits = 15; // install and break costs
    s = runnerInstall(s, "inversificator-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    s = act(s, brk("inversificator-1", 0));
    s = act(s, brk("inversificator-1", 1));
    s = take(s, { type: "pass_window" });
    s = drive(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("inversificator-1");
    expect(anyOrder(choiceIds(s))).toEqual(
      anyOrder(["decline", "swap:ice-wall-2"]),
    );
  });

  // --- Keyhole ----------------------------------------------------------

  /** A Keyhole run on R&D, the Corp rezzing `rezzing` on approach; trashes PAD Campaign. */
  function keyholeRun(withGrim: boolean): GameState {
    let s = newGame({
      hq: ["grim"],
      rd: ["hedge-fund", "pad-campaign", "ice-wall", "enigma", "hedge-fund"],
      grip: ["keyhole"],
    });
    s.corp.credits = 10; // rez cost
    if (withGrim) s = corpInstall(s, "grim-1", { ice: "rd" });
    s = endTurn(s);
    s.runner.credits = 15; // install cost
    s = runnerInstall(s, "keyhole-1");
    s = toRunnerAction(s);
    const run = legalActions(s).find(ability("keyhole-1", "keyhole-run"));
    s = take(s, run!);
    for (let i = 0; i < 40 && s.run && !s.pendingChoice; i++) {
      const rezIce = legalActions(s).find((a) => a.type === "rez_ice");
      s = rezIce
        ? take(s, rezIce)
        : drive(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    }
    expect(s.pendingChoice?.sourceId).toBe("keyhole-1");
    return choose(s, "keyhole-trash:pad-campaign-1");
  }

  it.skip("Keyhole: the card it trashes goes to Archives faceup (ruling 3; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    const s = keyholeRun(false);
    expect(s.cards["pad-campaign-1"]?.zone).toBe("corp:archives");
    expect(s.cards["pad-campaign-1"]?.faceup).toBe(true);
  });

  it.skip("Keyhole: trashed by Grim during its own run, its replacement still happens and a card from R&D is trashed (ruling 3; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    const s = keyholeRun(true);
    expect(s.cards["keyhole-1"]?.zone).toBe("runner:heap");
    expect(s.cards["pad-campaign-1"]?.zone).toBe("corp:archives");
  });

  // --- Knight -----------------------------------------------------------

  it("Knight: hosted on the outermost ice of HQ it cannot move to the ice next to it, but can move to other ice, including on R&D (ruling 3)", () => {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "ice-wall", "ice-wall"],
      grip: ["knight"],
    });
    s.corp.credits = 10; // install costs
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    s = corpInstall(s, "ice-wall-3", { ice: "hq" });
    s = toCorpAction(endTurn(endTurn(s)));
    s = corpInstall(s, "ice-wall-4", { ice: "rd" });
    s = endTurn(s);
    s.runner.credits = 15; // install cost
    s = runnerInstall(s, "knight-1");
    const [outer, next] = s.servers.hq.ice;
    s = act(s, use("knight-1", "knight-host"));
    s = choose(s, `host:${outer}`);
    s = act(s, use("knight-1", "knight-host"));
    expect(choiceIds(s)).not.toContain(`host:${next}`);
    expect(choiceIds(s)).toContain("host:ice-wall-4");
  });

  it("Knight: hosted on a non-ice card (Dhegdheer), it can move to any ice (ruling 3)", () => {
    let s = newGame({
      hq: ["ice-wall", "ice-wall"],
      grip: ["knight", "dhegdheer"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 15; // install costs
    s = runnerInstall(s, "dhegdheer-1");
    s = act(s, {
      type: "basic_install",
      cardId: "knight-1",
      destination: { kind: "host_card", hostId: "dhegdheer-1" },
    });
    s = act(s, use("knight-1", "knight-host"));
    expect(anyOrder(choiceIds(s))).toEqual(
      anyOrder(["host:ice-wall-1", "host:ice-wall-2"]),
    );
  });

  // --- Laamb ------------------------------------------------------------

  /** Encounter Lotus Field (code gate, strength 4) with Laamb (strength 2). */
  function laambEncounter(): GameState {
    let s = newGame({ hq: ["lotus-field"], grip: ["laamb"] });
    s.corp.credits = 10; // rez cost
    s = corpInstall(s, "lotus-field-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 15; // install, ability and pump costs
    s = runnerInstall(s, "laamb-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["lotus-field-1"] });
    expect(s.pendingChoice?.sourceId).toBe("laamb-1");
    return s;
  }

  it("control: Laamb declined, Lotus Field stays a code gate and Laamb cannot break it even pumped", () => {
    let s = laambEncounter();
    s = pick(s, "engolo-skip");
    s = act(s, use("laamb-1", "laamb-pump"));
    expect(listed(s, breakSub("laamb-1"))).toBe(false);
  });

  it("Laamb: it gives a stronger ice barrier without matching strength, and then breaks it once pumped (ruling 1)", () => {
    let s = laambEncounter();
    s = pick(s, "barrier");
    s = act(s, use("laamb-1", "laamb-pump"));
    expect(listed(s, breakSub("laamb-1", 0))).toBe(true);
  });

  /** Paperclip trashed from the rig to the heap as `other` is installed (CR 8.5.6c). */
  function paperclipInHeap(ice: string, other: string): GameState {
    let s = newGame({ hq: [ice], grip: ["paperclip", other] });
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 30; // install and ability costs
    s = runnerInstall(s, "paperclip-1");
    s = act(s, {
      type: "basic_install",
      cardId: `${other}-1`,
      destination: { kind: "installed" },
      trashFirst: true,
    });
    s = choose(s, "cost-card:paperclip-1");
    if (s.pendingChoice) s = pick(s, "done");
    expect(s.runner.discardPile).toContain("paperclip-1");
    return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  }

  it("control: encountering a printed barrier (Ice Wall), Paperclip offers to install itself from the heap", () => {
    const s = paperclipInHeap("ice-wall", "corroder");
    expect(s.pendingChoice?.sourceId).toBe("paperclip-1");
  });

  it("Laamb: Paperclip cannot install from the heap for ice Laamb made a barrier, which was not a barrier as the encounter began (ruling 1; follow-up)", () => {
    let s = paperclipInHeap("enigma", "laamb");
    expect(s.pendingChoice?.sourceId).toBe("laamb-1");
    s = pick(s, "barrier");
    expect(s.pendingChoice?.sourceId).not.toBe("paperclip-1");
    s = settle(s, (x) => !x.run || x.timingKey === "run.encounterPaw");
    expect(s.runner.discardPile).toContain("paperclip-1");
  });

  // --- Mammon -----------------------------------------------------------

  it("Mammon: when Dr. Lovegood blanks it, the counters already on it stay after the discard phase, and go at the end of the next one (ruling 1; CR 9.12.1d)", () => {
    let s = newGame({ grip: ["mammon", "dr-lovegood"] });
    s = endTurn(s);
    s.runner.credits = 15; // install costs
    s = runnerInstall(s, "mammon-1");
    s = runnerInstall(s, "dr-lovegood-1");
    s = toRunnerTurnBegin(endTurn(s));
    // What Mammon's own ability pays for. The engine does not offer it (the
    // next test), so the counters are placed here.
    placeCounters(s, "mammon-1", "power", 3);
    const blankMammon = (from: GameState, target: string): GameState => {
      for (let i = 0; i < 8 && from.pendingChoice; i++) {
        from = choose(
          from,
          from.pendingChoice.sourceId === "dr-lovegood-1"
            ? `love:${target}`
            : choiceIds(from)[0]!,
        );
        from = drive(from, (x) => x.timingKey === "runner.takeAction");
      }
      return from;
    };
    s = blankMammon(s, "mammon-1");
    s = endTurn(s);
    expect(s.cards["mammon-1"]!.powerCounters).toBe(3);

    // The blank ended with that turn: the next one takes them.
    s = blankMammon(toRunnerTurnBegin(s), "dr-lovegood-1");
    expect(s.cards["mammon-1"]!.powerCounters).toBe(3);
    s = endTurn(s);
    expect(s.cards["mammon-1"]!.powerCounters ?? 0).toBe(0);
  });

  it.skip("Mammon: when the Runner's turn begins, its ability becomes pending and the Runner may order it with Dr. Lovegood's (filed, area 11, CR 9.6.9a)", () => {
    let s = newGame({ grip: ["mammon", "dr-lovegood"] });
    s = endTurn(s);
    s.runner.credits = 15; // install costs and credits to spend on Mammon
    s = runnerInstall(s, "mammon-1");
    s = runnerInstall(s, "dr-lovegood-1");
    s = toRunnerTurnBegin(endTurn(s));
    expect(
      (s.pendingChoice?.options ?? []).filter((o) =>
        o.id.startsWith("trigger:"),
      ),
    ).toHaveLength(2);
  });

  // --- Mass-Driver ------------------------------------------------------

  it("Mass-Driver: after it fully breaks Enigma, the Runner can still break the subroutines of the next ice (ruling 1)", () => {
    let s = newGame({ hq: ["enigma", "enigma"], grip: ["mass-driver"] });
    s.corp.credits = 10; // install and rez costs
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "enigma-2", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 20; // install, pump and break costs
    s = runnerInstall(s, "mass-driver-1");
    const [outer, inner] = s.servers.hq.ice;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [outer!] });
    s = act(s, use("mass-driver-1", "mass-driver-pump"));
    s = act(s, brk("mass-driver-1", 0));
    s = act(s, brk("mass-driver-1", 1));
    s = take(s, { type: "pass_window" });
    s = drive(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = take(s, { type: "rez_ice", cardId: inner! });
    s = drive(s, (x) => x.timingKey === "run.encounterPaw");
    s = act(s, use("mass-driver-1", "mass-driver-pump"));
    expect(listed(s, breakSub("mass-driver-1", 0))).toBe(true);
    expect(listed(s, breakSub("mass-driver-1", 1))).toBe(true);
  });

  /**
   * Enigma outside Hive on HQ; the Corp has scored a 1-point agenda, so
   * Hive has 4 End the run subroutines. Mass-Driver fully breaks Enigma,
   * then Corroder breaks Hive's subroutine `hiveSub`. Returns the cards
   * accessed.
   */
  function massDriverThenHive(hiveSub: number): string[] {
    let s = newGame({
      hq: ["hive", "enigma", "hostile-takeover"],
      grip: ["mass-driver", "corroder"],
    });
    s.corp.credits = 20; // install and rez costs
    s = installAndScore(s, "hostile-takeover-1");
    if (s.pendingChoice) s = choose(s, "decline");
    s = toCorpAction(s);
    s = corpInstall(s, "hive-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 30; // install, pump and break costs
    s = runnerInstall(s, "mass-driver-1");
    s = runnerInstall(s, "corroder-1");
    expect(s.servers.hq.ice).toEqual(["enigma-1", "hive-1"]);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    s = actFromCards(s, use("mass-driver-1", "mass-driver-pump"));
    s = actFromCards(s, brk("mass-driver-1", 0));
    s = actFromCards(s, brk("mass-driver-1", 1));
    s = take(s, { type: "pass_window" });
    s = drive(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = take(s, { type: "rez_ice", cardId: "hive-1" });
    s = drive(s, (x) => x.timingKey === "run.encounterPaw");
    s = actFromCards(s, use("corroder-1", "corroder-pump"));
    s = actFromCards(s, brk("corroder-1", hiveSub));
    return walkThrough(take(s, { type: "pass_window" })).accessed;
  }

  it("control: breaking Hive's 4th subroutine after Mass-Driver fully broke Enigma, the first 3 do not resolve and the Runner accesses HQ", () => {
    expect(massDriverThenHive(3).length).toBeGreaterThan(0);
  });

  it("Mass-Driver: breaking one of Hive's first 3 subroutines does not move Mass-Driver's effect on to the 4th, which still ends the run (ruling 1; follow-up)", () => {
    expect(massDriverThenHive(0)).toEqual([]);
  });
});
