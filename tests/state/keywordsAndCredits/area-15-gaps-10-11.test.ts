/**
 * The mark (CR 10.11): "The mark is a designation that can be applied to a
 * particular server. It has no inherent effect, but abilities can refer to
 * it." These positions use the cards that refer to it where the moment
 * matters: before and after another ability of the same encounter, when the
 * attacked server changes, on the Corp's turn, and when the card that refers
 * to the mark is trashed or loses its abilities during the run. Written from
 * the Comprehensive Rules and the printed cards alone.
 *
 * Every game is set up by legal actions from the starting hands
 * (tests/helpers/game.ts). Both players' credits are set once, at the first
 * action, since how they got them is not what the tests are about. The mark is
 * random (CR 10.11.2a): the Runner's turn begins with one draw after another
 * until the wanted server is the mark (`setRng`, src/state/rng.ts).
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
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
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  play,
  rez,
  runToAccess,
  runnerInstall,
  startRun,
  takeOffer,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";
import {
  atCorpAction,
  atRunnerAction,
  walkThrough,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

const BACKSTITCHING = "backstitching-1";
const ENIGMA = "enigma-1";
const GORDIAN = "gordian-blade-1";
const ICE_WALL = "ice-wall-1";
const INFO_BOUNTY = "info-bounty-1";
const JAK = "jak-sinclair-1";
const KONJIN = "konjin-1";
const OFFER = "an-offer-you-cant-refuse-1";
const SANSAN = "sansan-city-grid-1";
const SNEAKDOOR = "sneakdoor-beta-1";
const TAURUS = "taurus-1";
const TOLLBOOTH = "tollbooth-1";
const TRACKER = "warroid-tracker-1";
const VIRTUOSO = "virtuoso-1";
const VISION = "tunnel-vision-1";

const NYUSHA = "nyusha-sable-sintashta-symphonic-prodigy";
/** An identity without an ability. */
const CATALYST = "the-catalyst-convention-breaker";

/** The Corp's first action, with exactly these cards in HQ and the grip. */
function start(
  hq: readonly string[],
  grip: readonly string[],
  runnerIdentity = CATALYST,
): GameState {
  const s = newGame({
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

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const markOf = (s: GameState) => getPublicView(s, "runner").markServerId;

/** Use the paid ability `abilityId` of an installed card. */
const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

/** From the Corp's action: end the turn, and the Runner's abilities as theirs begins resolve in the order listed. */
function runnerTurn(s: GameState, severalAbilities: boolean): GameState {
  if (!severalAbilities) return toRunnerAction(endTurn(s));
  return walk(toTurnBeginChoice(s, "runner"), atRunnerAction, {
    answer: (x) => x.pendingChoice!.options[0]!.id,
  });
}

/** `play` played with each random draw until `mark` is the mark in the state it returns. */
function withMark(mark: ServerId, playOn: () => GameState): GameState {
  for (const at of [0.1, 0.5, 0.9]) {
    setRng(() => at);
    const s = playOn();
    setRng(null);
    if (markOf(s) === mark) return s;
  }
  throw new Error(`the mark was never ${mark}`);
}

/** Play the run in progress on to `stop` (by default the Runner's next action); the cards accessed, in order, and how many of them came from HQ. */
function finishRun(s: GameState, stop = atRunnerAction) {
  const hq = new Set(s.corp.hand);
  const { state, accessed } = walkThrough(s, stop);
  return {
    s: state,
    accessed,
    fromHq: accessed.filter((id) => hq.has(id)).length,
  };
}

/** The Runner's basic run on `server`, to their next action. */
const basicRun = (s: GameState, server: ServerId) =>
  finishRun(act(s, { type: "basic_run", serverId: server }));

const BYPASS = use(BACKSTITCHING, "backstitching-bypass");
const lists = (s: GameState, action: Action) =>
  legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action));

/** Whether the Runner may use Backstitching right now, however it is put to them. */
const bypassOffered = (s: GameState) =>
  s.pendingChoice?.sourceId === BACKSTITCHING ||
  !!s.pendingChoice?.options.some((o) => o.label === "Backstitching") ||
  legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === BACKSTITCHING,
  );

/** Open Backstitching's own question, if it waits in an order choice. */
const toQuestion = (s: GameState) =>
  s.pendingChoice?.options.some((o) => o.label === "Backstitching")
    ? act(s, optionFor(s, "Backstitching"))
    : s;

function useBypass(s: GameState): GameState {
  s = toQuestion(s);
  return s.pendingChoice ? takeOffer(s) : step(s, BYPASS);
}
function declineBypass(s: GameState): GameState {
  s = toQuestion(s);
  return s.pendingChoice?.sourceId === BACKSTITCHING ? declineOffer(s) : s;
}

/** Whether Tunnel Vision may break the subroutine `subIndex` right now. */
const visionBreaks = (s: GameState, subIndex: number) =>
  lists(s, { type: "break_subroutine", breakerId: VISION, subIndex });

describe("Backstitching bypasses Tollbooth before Tollbooth's cost is paid (CR 6.9.3a, 9.2.8b, 9.2.8f, 6.5.8a)", () => {
  /** The Runner has run the mark, HQ, with `credits`: the first point where Backstitching may be used, or where the run ended. */
  function run(credits: number): GameState {
    let s = corpInstall(
      start(["tollbooth", "hedge-fund", "hedge-fund"], ["backstitching"]),
      TOLLBOOTH,
      { ice: "hq" },
    );
    s = endTurn(runnerInstall(endTurn(s), BACKSTITCHING));
    s = withMark("hq", () => runnerTurn(s, false));
    s.runner.credits = credits; // How they got there is not the subject.
    return walk(
      act(s, { type: "basic_run", serverId: "hq" }),
      (x) => !x.run || bypassOffered(x),
      { rez: [TOLLBOOTH] },
    );
  }

  for (const credits of [2, 5]) {
    it.skip(`with ${credits} credits, the Runner may trash Backstitching before anything is paid: Tollbooth is passed, no credits are lost and the run goes on (filed, cut C, CR 9.2.8b, 9.2.8f)`, () => {
      const s = run(credits);
      expect({
        offered: bypassOffered(s),
        credits: s.runner.credits,
      }).toEqual({ offered: true, credits });
      const passed = walk(
        useBypass(s),
        (x) => !x.run || x.run.phase !== "encounter_ice",
      );
      expect(zone(passed, BACKSTITCHING)).toBe("runner:heap");
      expect(passed.run?.attackedServerId).toBe("hq");
      expect(passed.runner.credits).toBe(credits);
      expect(finishRun(passed).fromHq).toBe(1);
    });
  }

  it("control: the Runner declines with 5 credits, pays 3 for Tollbooth, and its subroutine ends the run", () => {
    const s = declineBypass(run(5));
    const window = walk(s, (x) => !x.run || x.timingKey === "run.encounterPaw");
    expect(window.run?.phase).toBe("encounter_ice");
    expect(window.runner.credits).toBe(2);
    const after = finishRun(window);
    expect(after.accessed).toEqual([]);
    expect(after.s.runner.credits).toBe(2);
    expect(zone(after.s, BACKSTITCHING)).toBe("runner:installed");
  });
});

describe("Backstitching can be used only as the encounter begins (CR 6.9.3a, 6.9.3b, 9.2.8e, 9.6.11)", () => {
  const PUMP = use(GORDIAN, "gordian-pump");
  const breakSub = (subIndex: number): Action => ({
    type: "break_subroutine",
    breakerId: GORDIAN,
    subIndex,
  });
  /** The Runner's turn with HQ the mark, Enigma protecting it, and Backstitching and Gordian Blade installed. */
  function ready(): GameState {
    let s = corpInstall(
      start(
        ["enigma", "hedge-fund", "hedge-fund"],
        ["backstitching", "gordian-blade"],
      ),
      ENIGMA,
      { ice: "hq" },
    );
    s = runnerInstall(endTurn(s), BACKSTITCHING);
    s = endTurn(runnerInstall(s, GORDIAN));
    return withMark("hq", () => runnerTurn(s, false));
  }
  /** Run HQ to the first point of the encounter where Backstitching may be used. */
  const encounter = (s: GameState) =>
    walk(
      act(s, { type: "basic_run", serverId: "hq" }),
      (x) => !x.run || bypassOffered(x),
      { rez: [ENIGMA] },
    );
  /** The paid ability window of that encounter, Backstitching declined. */
  const declined = () =>
    walk(
      declineBypass(encounter(ready())),
      (x) => !x.run || lists(x, breakSub(1)),
    );

  it.skip("the Runner is asked as the encounter begins, before the window where icebreakers may be used (filed, cut C, CR 6.9.3a, 6.9.3b)", () => {
    const s = encounter(ready());
    expect(bypassOffered(s)).toBe(true);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(lists(s, PUMP)).toBe(false);
    expect(lists(s, breakSub(1))).toBe(false);
  });

  it.skip("once declined, Backstitching cannot be used in the paid ability window, before or after a subroutine is broken (filed, cut C, CR 6.9.3b, 9.2.8e)", () => {
    let s = declined();
    expect(lists(s, breakSub(1))).toBe(true);
    expect(bypassOffered(s)).toBe(false);
    expect(applyAction(s, BYPASS).ok).toBe(false);
    s = step(s, breakSub(1));
    expect(bypassOffered(s)).toBe(false);
    expect(applyAction(s, BYPASS).ok).toBe(false);
  });

  it("once declined, Backstitching stays installed and Enigma's unbroken subroutine takes a click; at the next encounter on the mark Backstitching may be used again (CR 6.9.3c)", () => {
    // "End the run" is broken, "The Runner loses [click]" is not.
    const first = finishRun(step(declined(), breakSub(1)));
    expect(first.fromHq).toBe(1);
    expect(zone(first.s, BACKSTITCHING)).toBe("runner:installed");
    expect(first.s.runner.clicks).toBe(2);
    const again = encounter(first.s);
    expect(bypassOffered(again)).toBe(true);
    const second = finishRun(useBypass(again));
    expect(second.fromHq).toBe(1);
    expect(second.s.runner.clicks).toBe(1);
    expect(zone(second.s, BACKSTITCHING)).toBe("runner:heap");
  });
});

describe("Sneakdoor Beta moves the run onto the mark, or off it, as it succeeds (CR 6.1.2b, 6.9.5a, 9.6.5c)", () => {
  /**
   * Nyusha's turn with 4 clicks, Sneakdoor Beta, Virtuoso and Backstitching
   * installed, a card in Archives and Ice Wall protecting it if `ice`.
   */
  function ready(mark: ServerId, ice = false): GameState {
    let s = start(
      ["hedge-fund", "hedge-fund", "hedge-fund", "ice-wall"],
      ["sneakdoor-beta", "virtuoso", "backstitching"],
      NYUSHA,
    );
    s = play(s, s.corp.hand[0]!);
    if (ice) s = corpInstall(s, ICE_WALL, { ice: "archives" });
    s = endTurn(s);
    for (const id of [SNEAKDOOR, VIRTUOSO, BACKSTITCHING]) {
      s = runnerInstall(s, id);
    }
    s = endTurn(s);
    s = withMark(mark, () => runnerTurn(s, true));
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(3);
    expect(s.corp.discardPile).toHaveLength(1);
    expect(s.runner.clicks).toBe(4);
    return s;
  }
  const sneak = (s: GameState) =>
    act(s, {
      type: "use_paid_ability",
      cardId: SNEAKDOOR,
      abilityId: "sneakdoor-run",
      serverId: "archives",
    });

  /** The run made with Sneakdoor Beta, and what each seat saw on the way. */
  function watched(mark: ServerId) {
    const s = sneak(ready(mark));
    const seats = ["corp", "runner", "spectator"] as const;
    const open = { corp: [], runner: [], spectator: [] } as Record<
      (typeof seats)[number],
      string[]
    >;
    const seen = { runner: new Set<string>(), spectator: new Set<string>() };
    const hq = s.corp.hand;
    const end = finishRun(s, (x) => {
      for (const seat of seats) {
        const view = engineIdView(x, seat);
        open[seat].push(`${view.run?.attackedServerId} ${view.markServerId}`);
        if (seat === "corp") continue;
        const text = JSON.stringify(view);
        for (const id of hq) if (text.includes(`"${id}"`)) seen[seat].add(id);
      }
      return atRunnerAction(x);
    });
    return { ...end, open, seen };
  }

  it("the mark is HQ: the run succeeds on the mark, so the Runner accesses 2 cards from HQ and gains a click (CR 6.9.5a, 9.6.5c)", () => {
    const { s, accessed, fromHq } = watched("hq");
    expect(fromHq).toBe(2);
    expect(accessed).toHaveLength(2);
    expect(s.runner.clicks).toBe(4);
  });

  it("the mark is Archives: the run succeeds on HQ, not on the mark, so the Runner accesses 1 card from HQ, once, and gains no click (CR 6.1.2b, 9.6.5c)", () => {
    const { s, accessed, fromHq } = watched("archives");
    expect(fromHq).toBe(1);
    expect(accessed).toHaveLength(1);
    expect(s.runner.clicks).toBe(3);
  });

  it("the mark is Archives: a later basic run on Archives is the first successful run on the mark, so it gives a click and breaches HQ as it ends (CR 6.9.5a)", () => {
    const before = watched("archives").s;
    const later = basicRun(before, "archives");
    expect(later.fromHq).toBe(1);
    expect(later.accessed).toContain(before.corp.discardPile[0]);
    expect(later.s.runner.clicks).toBe(3);
  });

  for (const mark of ["hq", "archives"] as const) {
    it(`the mark is ${mark === "hq" ? "HQ" : "Archives"}: every seat sees the same mark and attacked server, and the Runner and a spectator see no HQ card but those accessed (CR 1.21, 10.2.2a)`, () => {
      const { accessed, open, seen } = watched(mark);
      expect(open.corp[0]).toBe(`archives ${mark}`);
      expect(open.corp).toContain(`hq ${mark}`);
      expect(open.runner).toEqual(open.corp);
      expect(open.spectator).toEqual(open.corp);
      expect([...seen.runner].sort()).toEqual([...new Set(accessed)].sort());
      for (const id of seen.spectator) expect(accessed).toContain(id);
    });
  }

  /** The credits Info Bounty gives for a run with Sneakdoor Beta, and for a basic run on Archives after it if `again`. */
  function bountyFrom(mark: ServerId, again = false): number {
    let s = start(
      ["hedge-fund", "hedge-fund", "hedge-fund"],
      ["sneakdoor-beta", "info-bounty"],
    );
    s = endTurn(play(s, s.corp.hand[0]!));
    for (const id of [SNEAKDOOR, INFO_BOUNTY]) s = runnerInstall(s, id);
    s = endTurn(s);
    s = withMark(mark, () => runnerTurn(s, false));
    const before = s.runner.credits;
    s = finishRun(sneak(s)).s;
    if (again) s = basicRun(s, "archives").s;
    return s.runner.credits - before;
  }

  it("the mark is HQ: the run is on HQ when it ends and HQ was breached, so Info Bounty gives 2 credits (CR 6.1.2b, 9.6.5c)", () => {
    expect(bountyFrom("hq")).toBe(2);
  });

  it("the mark is Archives: the run is on HQ when it ends, so Info Bounty gives nothing, and a later basic run on Archives gives its 2 credits (CR 6.1.2b, 9.6.5c)", () => {
    expect(bountyFrom("archives")).toBe(0);
    expect(bountyFrom("archives", true)).toBe(2);
  });

  it("the mark is HQ: Backstitching cannot bypass ice protecting Archives, since Archives is still the attacked server (CR 6.1.2b)", () => {
    let offered = false;
    let met = false;
    const s = walk(
      sneak(ready("hq", true)),
      (x) => {
        offered ||= bypassOffered(x);
        met ||= x.run?.phase === "encounter_ice";
        return !x.run;
      },
      { rez: [ICE_WALL] },
    );
    expect(met).toBe(true);
    expect(offered).toBe(false);
    expect(zone(s, BACKSTITCHING)).toBe("runner:installed");
  });

  it("control: the mark is Archives, and Backstitching bypasses that ice; the run goes on and succeeds on HQ", () => {
    const s = walk(
      sneak(ready("archives", true)),
      (x) => !x.run || bypassOffered(x),
      { rez: [ICE_WALL] },
    );
    expect(bypassOffered(s)).toBe(true);
    const end = finishRun(useBypass(s));
    expect(end.fromHq).toBe(1);
    expect(zone(end.s, BACKSTITCHING)).toBe("runner:heap");
  });
});

describe("Jak Sinclair's run and Virtuoso's mark as the turn begins (CR 9.2.8d, 10.11.5)", () => {
  /** The Runner's turn has begun, with Jak Sinclair's and Virtuoso's abilities both waiting. */
  function waiting(): GameState {
    let s = endTurn(
      start(
        ["hedge-fund", "hedge-fund", "hedge-fund"],
        ["jak-sinclair", "virtuoso"],
      ),
    );
    s = endTurn(runnerInstall(runnerInstall(s, JAK), VIRTUOSO));
    return toTurnBeginChoice(s, "runner");
  }

  /** From Jak Sinclair's question, accept and run R&D. */
  function jakRunsRd(s: GameState): GameState {
    expect(s.pendingChoice?.sourceId).toBe(JAK);
    const accept = s.pendingChoice!.options.find(
      (o) => !/^decline/.test(o.id),
    )!;
    s = step(s, { type: "choose_option", optionId: accept.id });
    // The server, if it is asked for next.
    const rd = s.pendingChoice?.options.find((o) => /(^|[^a-z])rd$/.test(o.id));
    if (rd) s = step(s, { type: "choose_option", optionId: rd.id });
    const run = { attacked: s.run?.attackedServerId, clicks: s.runner.clicks };
    expect(run).toEqual({ attacked: "rd", clicks: 4 });
    return s;
  }

  /** Virtuoso's ability resolved first, and R&D is the mark. */
  const virtuosoFirst = () =>
    withMark("rd", () => {
      const s = waiting();
      return act(s, optionFor(s, "Virtuoso"));
    });

  /** Jak Sinclair's run on R&D was made first, and then R&D became the mark. */
  function jakFirst() {
    const s = waiting();
    const running = jakRunsRd(step(s, optionFor(s, "Jak Sinclair")));
    expect(markOf(running)).toBeNull();
    let end!: ReturnType<typeof finishRun>;
    const after = withMark("rd", () => {
      end = finishRun(running);
      return end.s;
    });
    return { ...end, s: after };
  }

  it.skip("Virtuoso first, and R&D is the mark: Jak Sinclair's run on R&D is the first on the mark, so HQ is breached as it ends; a later run on R&D breaches only R&D (filed, area 10, CR 9.2.8d)", () => {
    const first = finishRun(jakRunsRd(virtuosoFirst()));
    expect(first.accessed).toHaveLength(2);
    expect(first.fromHq).toBe(1);
    const second = basicRun(first.s, "rd");
    expect(second.accessed).toHaveLength(1);
    expect(second.fromHq).toBe(0);
  });

  it.skip("Jak Sinclair first: no server is the mark during his run on R&D, so HQ is not breached, and then Virtuoso's waiting ability identifies the mark (filed, area 10, CR 9.2.8d, 10.11.5)", () => {
    const { s, accessed, fromHq } = jakFirst();
    expect(accessed).toHaveLength(1);
    expect(fromHq).toBe(0);
    expect(markOf(s)).toBe("rd");
    expect(s.runner.clicks).toBe(4);
  });

  it.skip("Jak Sinclair first, and then R&D becomes the mark: a later basic run on R&D is the first on the mark, so HQ is breached as it ends (filed, area 10, CR 10.11.5)", () => {
    const later = basicRun(jakFirst().s, "rd");
    expect(later.accessed).toHaveLength(2);
    expect(later.fromHq).toBe(1);
  });

  it("control: the Runner declines Jak Sinclair's run, and a basic run on R&D, the mark, breaches HQ as it ends", () => {
    const s = declineOffer(virtuosoFirst());
    const run = basicRun(s, "rd");
    expect(run.accessed).toHaveLength(2);
    expect(run.fromHq).toBe(1);
    expect(run.s.runner.clicks).toBe(3);
  });
});

describe("Konjin has the Runner encounter ice protecting another server (CR 6.1.3c, 6.5.9a)", () => {
  /** The Runner's turn with Tunnel Vision and Backstitching installed, Konjin protecting HQ, and Enigma, rezzed in a run last turn, protecting R&D. */
  function ready(mark: ServerId): GameState {
    let s = start(
      ["konjin", "enigma", "hedge-fund"],
      ["tunnel-vision", "backstitching"],
    );
    s = corpInstall(s, KONJIN, { ice: "hq" });
    s = endTurn(corpInstall(s, ENIGMA, { ice: "rd" }));
    s = runnerInstall(runnerInstall(s, VISION), BACKSTITCHING);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: [ENIGMA] });
    s = endTurn(walk(s, (x) => !x.run));
    return withMark(mark, () => runnerTurn(s, true));
  }

  /** The Runner runs HQ, bids 0 to the Corp's 1, and encounters Enigma: the window where they may use paid abilities. */
  function forced(mark: ServerId): GameState {
    const bidding = (x: GameState) =>
      legalActions(x).some((a) => a.type === "psi_runner_bid");
    let s = act(ready(mark), { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run || bidding(x), {
      rez: [KONJIN],
      // On the mark, Backstitching may ask first about Konjin.
      answer: (x) =>
        x.pendingChoice!.options.find((o) => o.id.startsWith("decline"))?.id,
    });
    s = step(s, { type: "psi_runner_bid", amount: 0 });
    s = step(s, { type: "psi_corp_bid", amount: 1 });
    s = takeOffer(s, `konjin-encounter:${ENIGMA}`);
    s = walk(
      s,
      (x) =>
        !x.run ||
        legalActions(x).some(
          (a) => a.type === "use_paid_ability" && a.cardId === VISION,
        ),
      {
        answer: (x) =>
          x.pendingChoice!.options.find((o) => o.id.startsWith("decline"))?.id,
      },
    );
    expect(s.run?.attackedServerId).toBe("hq");
    return s;
  }

  it("the mark is HQ: Tunnel Vision cannot break Enigma, which protects R&D, not the mark (CR 6.1.3c)", () => {
    const s = forced("hq");
    expect([visionBreaks(s, 0), visionBreaks(s, 1)]).toEqual([false, false]);
  });

  it("the mark is R&D: Tunnel Vision may break both of Enigma's subroutines for 2 credits, though the run is on HQ (CR 6.1.3c)", () => {
    const s = forced("rd");
    expect([visionBreaks(s, 0), visionBreaks(s, 1)]).toEqual([true, true]);
    const { credits, clicks } = s.runner;
    let broken = step(s, {
      type: "break_subroutine",
      breakerId: VISION,
      subIndex: 0,
    });
    broken = step(broken, {
      type: "break_subroutine",
      breakerId: VISION,
      subIndex: 1,
    });
    expect(broken.runner.credits).toBe(credits - 2);
    // Neither "loses [click]" nor "End the run" resolves.
    const end = finishRun(broken);
    expect(end.fromHq).toBe(1);
    expect(end.s.runner.clicks).toBe(clicks);
  });

  it("the mark is R&D: Backstitching cannot bypass Enigma, since the run is on HQ, not on the mark (CR 6.1.3c)", () => {
    const s = forced("rd");
    expect(bypassOffered(s)).toBe(false);
    expect(applyAction(s, BYPASS).ok).toBe(false);
  });

  it("control: the mark is R&D and the Runner runs it: both Tunnel Vision and Backstitching may be used on Enigma", () => {
    let s = act(ready("rd"), { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => !x.run || bypassOffered(x));
    expect(bypassOffered(s)).toBe(true);
    s = walk(declineBypass(s), (x) => !x.run || visionBreaks(x, 0));
    expect([visionBreaks(s, 0), visionBreaks(s, 1)]).toEqual([true, true]);
  });
});

describe("on the Corp's turn there is no mark, so An Offer You Can't Refuse sends the Runner to a server that is not theirs (CR 10.11.4)", () => {
  /** Nyusha's turn, 4 clicks, with R&D the mark, `rig` installed and Enigma protecting R&D if `ice`. */
  function ready(rig: readonly string[], ice = false): GameState {
    let s = start(
      [
        "an-offer-you-cant-refuse",
        "hedge-fund",
        "hedge-fund",
        ...(ice ? ["enigma"] : []),
      ],
      rig,
      NYUSHA,
    );
    if (ice) s = corpInstall(s, ENIGMA, { ice: "rd" });
    s = endTurn(s);
    for (const id of rig) s = runnerInstall(s, `${id}-1`);
    s = endTurn(s);
    return withMark("rd", () => runnerTurn(s, true));
  }

  /** The turn ends without a run; the Corp plays the operation on R&D and the Runner runs it. */
  function offerRun(s: GameState): GameState {
    s = play(endTurn(s), OFFER);
    s = takeOffer(s, "offer-central:rd");
    s = takeOffer(s, "offer-run");
    expect(s.activeSide).toBe("corp");
    expect(s.run?.attackedServerId).toBe("rd");
    return s;
  }

  it("the run on R&D, last turn's mark, succeeds: Nyusha gains no click, Virtuoso does not breach HQ and Info Bounty pays nothing (CR 10.11.4)", () => {
    const run = offerRun(ready(["virtuoso", "info-bounty"]));
    const { credits, clicks } = run.runner;
    const end = finishRun(run, atCorpAction);
    expect(end.accessed).toHaveLength(1);
    expect(end.fromHq).toBe(0);
    expect(end.s.runner.clicks).toBe(clicks);
    expect(end.s.runner.credits).toBe(credits);
    for (const seat of ["corp", "runner"] as const) {
      expect(getPublicView(run, seat).markServerId).toBeNull();
    }
  });

  it("control: the same run on the Runner's own turn is on the mark: a click, a breach of HQ, and 2 credits", () => {
    const s = ready(["virtuoso", "info-bounty"]);
    expect(zone(s, INFO_BOUNTY)).toBe("runner:installed");
    const end = basicRun(s, "rd");
    expect(end.accessed).toHaveLength(2);
    expect(end.fromHq).toBe(1);
    expect(end.s.runner.clicks).toBe(4);
    expect(end.s.runner.credits).toBe(s.runner.credits + 2);
  });

  /** Which of the two cards could be used at any point of the run in progress, against Enigma. */
  function usable(s: GameState) {
    const found = { backstitching: false, vision: false, met: false };
    walk(
      s,
      (x) => {
        found.backstitching ||= bypassOffered(x);
        found.vision ||= visionBreaks(x, 0) || visionBreaks(x, 1);
        found.met ||= x.run?.phase === "encounter_ice";
        return !x.run;
      },
      {
        rez: [ENIGMA],
        answer: (x) =>
          x.pendingChoice!.options.find((o) => o.id.startsWith("decline"))?.id,
      },
    );
    return found;
  }

  it("with Enigma protecting R&D, Backstitching cannot bypass it and Tunnel Vision cannot break it (CR 10.11.4)", () => {
    const s = offerRun(ready(["backstitching", "tunnel-vision"], true));
    expect(usable(s)).toEqual({
      backstitching: false,
      vision: false,
      met: true,
    });
  });

  it("control: on the Runner's own turn both may be used on that Enigma", () => {
    const s = act(ready(["backstitching", "tunnel-vision"], true), {
      type: "basic_run",
      serverId: "rd",
    });
    expect(usable(s)).toEqual({
      backstitching: true,
      vision: true,
      met: true,
    });
  });
});

describe("Virtuoso is trashed during the run on the mark, R&D (CR 9.6.5b, 9.6.12, 9.10.1)", () => {
  /** Neither player spends credits on the open trace, if one waits for them. */
  function nobodySpends(s: GameState): GameState {
    if (!s.trace) return s;
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: 0 });
    return step(s, { type: "resolve_trace" });
  }

  /** In the breach of R&D, the mark, the Runner has just paid 5 to trash SanSan City Grid. They have 2 installed cards and no link. */
  function sansanTrashed(): GameState {
    let s = start(
      ["warroid-tracker", "sansan-city-grid", "hedge-fund", "hedge-fund"],
      ["virtuoso", "gordian-blade"],
    );
    s = corpInstall(s, TRACKER, { root: "rd" });
    s = corpInstall(s, SANSAN, { root: "rd" });
    s = endTurn(rez(rez(s, TRACKER), SANSAN));
    s = endTurn(runnerInstall(runnerInstall(s, VIRTUOSO), GORDIAN));
    s = withMark("rd", () => runnerTurn(s, false));
    expect(getPublicView(s, "runner").self.link).toBe(0);
    s = runToAccess(s, "rd", SANSAN);
    const { credits } = s.runner;
    s = step(s, { type: "trash_accessed", cardId: SANSAN });
    expect(zone(s, SANSAN)).toBe("corp:archives");
    expect(s.runner.credits).toBe(credits - 5);
    return s;
  }

  it("after the run is successful, by Warroid Tracker as the Runner trashes SanSan City Grid: HQ is still breached as the run ends, for 1 card (CR 9.6.12, 9.10.1)", () => {
    const end = finishRun(nobodySpends(sansanTrashed()));
    expect(zone(end.s, VIRTUOSO)).toBe("runner:heap");
    expect(zone(end.s, GORDIAN)).toBe("runner:heap");
    expect(end.accessed).toHaveLength(1);
    expect(end.fromHq).toBe(1);
  });

  it.skip("the Runner may spend 4 credits on Warroid Tracker's trace[4] to keep both cards, and HQ is breached as the run ends (filed, area 11, CR 10.8.3, 10.8.4)", () => {
    let s = sansanTrashed();
    expect(legalActions(s).map((a) => a.type)).toContain("boost_trace");
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: 4 });
    s = step(s, { type: "resolve_trace" });
    const end = finishRun(s);
    expect(zone(end.s, VIRTUOSO)).toBe("runner:installed");
    expect(zone(end.s, GORDIAN)).toBe("runner:installed");
    expect(end.fromHq).toBe(1);
  });

  /** The Runner has run R&D, the mark, past the approach to Taurus, which the Corp rezzes if `rezzed`. */
  function taurus(rezzed: boolean): GameState {
    let s = corpInstall(
      start(["taurus", "hedge-fund", "hedge-fund"], ["virtuoso"]),
      TAURUS,
      { ice: "rd" },
    );
    s = endTurn(runnerInstall(endTurn(s), VIRTUOSO));
    s = withMark("rd", () => runnerTurn(s, false));
    return walk(
      act(s, { type: "basic_run", serverId: "rd" }),
      // Through Taurus's paid ability window, to its trace or past it.
      (x) => !!x.trace || x.run?.phase === "movement",
      { rez: rezzed ? [TAURUS] : [] },
    );
  }

  it("before the run is successful, by Taurus's trace: HQ is not breached as the run ends (CR 9.6.5b)", () => {
    const s = nobodySpends(taurus(true));
    expect(zone(s, VIRTUOSO)).toBe("runner:heap");
    const end = finishRun(s);
    expect(end.accessed).toHaveLength(1);
    expect(end.fromHq).toBe(0);
  });

  it.skip("the Runner may spend 2 credits on Taurus's trace[2] to keep Virtuoso, and HQ is breached as the run ends (filed, area 11, CR 10.8.3, 10.8.4)", () => {
    let s = taurus(true);
    expect(legalActions(s).map((a) => a.type)).toContain("boost_trace");
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: 2 });
    s = step(s, { type: "resolve_trace" });
    expect(zone(s, VIRTUOSO)).toBe("runner:installed");
    expect(finishRun(s).fromHq).toBe(1);
  });

  it("control: the Corp does not rez Taurus, Virtuoso stays installed, and HQ is breached as the run ends", () => {
    const s = taurus(false);
    expect(zone(s, VIRTUOSO)).toBe("runner:installed");
    const end = finishRun(s);
    expect(end.accessed).toHaveLength(2);
    expect(end.fromHq).toBe(1);
  });
});

describe("Direct Access takes Nyusha's ability away during the first successful run on the mark (CR 9.6.5b, 9.3.2b)", () => {
  /** Nyusha's turn, 4 clicks, with R&D the mark, Direct Access in the grip, and Virtuoso installed if `virtuoso`. */
  function ready(virtuoso: boolean): GameState {
    let s = endTurn(
      start(
        ["hedge-fund", "hedge-fund", "hedge-fund"],
        ["direct-access", "virtuoso"],
        NYUSHA,
      ),
    );
    if (virtuoso) s = runnerInstall(s, VIRTUOSO);
    s = endTurn(s);
    s = withMark("rd", () => runnerTurn(s, virtuoso));
    expect(s.runner.clicks).toBe(4);
    return s;
  }
  const direct = (s: GameState) =>
    finishRun(
      act(s, { type: "play_event", cardId: "direct-access-1", serverId: "rd" }),
    );

  it("neither the Direct Access run on the mark nor the next basic run there gives a click: the second is not the first successful run on the mark (CR 9.6.5b, 9.3.2b)", () => {
    const first = direct(ready(false));
    expect(first.accessed).toHaveLength(1);
    expect(first.s.runner.clicks).toBe(3);
    const second = basicRun(first.s, "rd");
    expect(second.accessed).toHaveLength(1);
    expect(second.s.runner.clicks).toBe(2);
  });

  it("with Virtuoso installed, the Direct Access run still breaches HQ as it ends, since only identities lose their abilities, and gives no click", () => {
    const first = direct(ready(true));
    expect(first.accessed).toHaveLength(2);
    expect(first.fromHq).toBe(1);
    expect(first.s.runner.clicks).toBe(3);
  });

  it("control: of two basic runs on the mark, the first gives a click and the second does not", () => {
    const first = basicRun(ready(false), "rd");
    expect(first.s.runner.clicks).toBe(4);
    expect(basicRun(first.s, "rd").s.runner.clicks).toBe(3);
  });
});
