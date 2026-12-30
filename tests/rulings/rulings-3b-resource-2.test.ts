/**
 * Official rulings on resources, TL-rulings-3b batch resource-1, part 2 of 2
 * (CR audit tool 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the numbers in the players' pools (credits, tags, bad
 * publicity: how they got there is not what a test is about) and which cards
 * each player starts with in HQ, R&D, the grip and the stack. The expected
 * values come from the printed text and the CR (v26.03), not from the engine.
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
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { RunOutcome } from "../../src/state/types/events.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { drive } from "./rulings-helpers.js";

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

/** Two identities with no ability at all. */
const PLAIN_CORP = "the-syndicate-profit-over-principle";
const PLAIN_RUNNER = "the-catalyst-convention-breaker";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

/** The listed action that matches, or a throw naming what is listed. */
function find(s: GameState, match: (a: Action) => boolean): Action {
  const found = legalActions(s).find(match);
  if (!found) {
    throw new Error(
      `not listed at ${s.timingKey}: ${JSON.stringify(legalActions(s))}`,
    );
  }
  return found;
}

const ability = (cardId: string) => (a: Action) =>
  a.type === "use_paid_ability" && a.cardId === cardId;

const rezzes = (cardId: string) => (a: Action) =>
  (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId;

const optionText = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => `${o.id} (${o.label})`);

/** Whether an open choice has an option whose id or label matches. */
const offered = (s: GameState, want: RegExp): boolean =>
  optionText(s).some((o) => want.test(o));

/** Answer the open choice with the first option whose id or label matches. */
function pick(s: GameState, want: RegExp): GameState {
  const option = (s.pendingChoice?.options ?? []).find(
    (o) => want.test(o.id) || want.test(o.label),
  );
  if (!option) {
    throw new Error(
      `no option ${want} at ${s.timingKey}: ${optionText(s).join(", ")}`,
    );
  }
  return take(s, { type: "choose_option", optionId: option.id });
}

/** The choice is only the breach itself, with nothing to decide. */
const onlyBreach = (s: GameState) =>
  s.pendingChoice?.options.length === 1 &&
  s.pendingChoice.options[0]!.id === "breach";

/**
 * Pass windows and go on with the run until `stop` holds, a choice opens, or
 * a player has to do something else (such as access a card).
 */
function pass(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
  step: typeof take = take,
): GameState {
  for (let i = 0; i < 60; i++) {
    if (onlyBreach(s)) {
      s = step(s, { type: "choose_option", optionId: "breach" });
      continue;
    }
    if (stop(s) || s.pendingChoice || s.done) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = step(s, next);
  }
  throw new Error(`pass: no stop at ${s.timingKey}`);
}

const atAction = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice;

/** The Runner's last click is spent: the turn is at its discard step. */
const turnOver = (s: GameState) =>
  s.timingKey === "runner.discard" && !s.run && !s.pendingChoice;

/** Where `finish` stopped, and what happened on the way. */
interface Walk {
  state: GameState;
  /** The cards accessed, in order. */
  accessed: string[];
  /** How each run that ended on the way ended (CR 6.7.2, 6.8.4). */
  outcomes: RunOutcome[];
}

/**
 * Go on to the Runner's next action, the end of their turn, or a choice,
 * leaving each card accessed.
 */
function finish(s: GameState): Walk {
  const accessed: string[] = [];
  const outcomes: RunOutcome[] = [];
  /** Take the action, noting a card accessed and a run that ended. */
  const step = (state: GameState, action: Action): GameState => {
    const r = applyAction(state, action);
    if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
    if (action.type === "access_card") {
      accessed.push(r.accessedCardId ?? action.cardId);
    }
    for (const e of r.events) {
      if (e.kind === "end_run") outcomes.push(e.outcome);
    }
    return r.state;
  };
  for (let i = 0; i < 40; i++) {
    s = pass(s, atAction, step);
    if (atAction(s) || turnOver(s) || s.pendingChoice) {
      return { state: s, accessed, outcomes };
    }
    const legal = legalActions(s);
    const next = (["finish_access", "access_card", "finish_breach"] as const)
      .map((t) => legal.find((a) => a.type === t))
      .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error("finish: no stop");
}

/** `finish` to the Runner's next action, with no choice on the way. */
function finished(s: GameState): GameState {
  s = finish(s).state;
  if (s.pendingChoice) {
    throw new Error(`a choice is open: ${optionText(s).join(", ")}`);
  }
  return s;
}

/** The server the Runner sees the run is on, or null with no run. */
const attacked = (s: GameState) =>
  getPublicView(s, "runner").run?.attackedServerId ?? null;

/** Pass on to where the Corp may rez `cardId`, and rez it. */
function rezOnApproach(s: GameState, cardId: string): GameState {
  s = pass(s, (x) => listed(x, rezzes(cardId)));
  return take(s, find(s, rezzes(cardId)));
}

/** Pass on to the encounter, and break the ice's one subroutine with `breakerId`. */
function breakWith(s: GameState, breakerId: string): GameState {
  const breaks = (a: Action) =>
    a.type === "break_subroutine" && a.breakerId === breakerId;
  s = pass(s, (x) => listed(x, breaks));
  return take(s, find(s, breaks));
}

/** Access the next card, whichever the breach offers first. */
function accessNext(s: GameState): GameState {
  s = pass(s);
  return take(
    s,
    find(s, (a) => a.type === "access_card"),
  );
}

/** Bad publicity is absent until the Corp first takes some. */
const badPublicity = (s: GameState) => s.corp.badPublicity ?? 0;

const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/** The remote servers the Runner sees. */
const remotes = (s: GameState) =>
  getPublicView(s, "runner")
    .servers.map((x) => x.id)
    .filter((id) => id.startsWith("remote"));

/**
 * A new game with exactly `cards.hq` in HQ and `cards.grip` in the grip at
 * the Corp's first action, and credits enough for the Corp's costs.
 */
function game(
  cards: Deal & { hq: readonly string[]; grip: readonly string[] },
): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    ...cards,
    rd: ["hedge-fund", ...(cards.rd ?? []), ...Array(8).fill("hedge-fund")],
    stack: [...(cards.stack ?? []), ...Array(8).fill("sure-gamble")],
  });
  for (const [zone, ids] of [
    ["corp:hq", cards.hq],
    ["runner:grip", cards.grip],
  ] as const) {
    const count: Record<string, number> = {};
    setZone(
      s,
      zone,
      ids.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`),
    );
  }
  s.corp.credits = 20;
  return s;
}

/** End the Corp's turn; the Runner has `credits`, then installs. */
function runnerTurn(
  s: GameState,
  credits: number,
  ...installs: string[]
): GameState {
  s = endTurn(s);
  s.runner.credits = credits;
  for (const id of installs) s = runnerInstall(s, id);
  return s;
}

/** Play an event, naming the server its run is on. */
function playRun(s: GameState, cardId: string, serverId?: ServerId): GameState {
  s = pass(s, atAction);
  return take(
    s,
    find(
      s,
      (a) =>
        a.type === "play_event" &&
        a.cardId === cardId &&
        (serverId === undefined || a.serverId === serverId),
    ),
  );
}

/** Start a run on `serverId` with the basic action. */
const run = (s: GameState, serverId: ServerId) =>
  take(pass(s, atAction), { type: "basic_run", serverId });

/** Use a card's paid ability, passing nothing first. */
const use = (s: GameState, cardId: string, abilityId?: string) =>
  take(
    s,
    find(
      s,
      (a) =>
        ability(cardId)(a) &&
        (abilityId === undefined ||
          (a.type === "use_paid_ability" && a.abilityId === abilityId)),
    ),
  );

const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;

/** Steal the agenda alone in the root of `serverId`. */
function steal(s: GameState, agendaId: string): GameState {
  s = accessNext(run(s, serverOf(s, agendaId)));
  return take(s, { type: "steal_agenda", cardId: agendaId });
}

/** The windows after an action are passed: what the action did is over. */
const settled = (s: GameState) => pass(s, atAction);

/** Take credits to the end of the Corp's turn; stop where a choice opens. */
function corpPasses(s: GameState): GameState {
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atAction);
}

describe("Resource rulings, batch resource-1: Eru Ayase-Pessoa and Fransofia Ward (CR 6.1.2, 6.3.4, 6.9.5a, 7.3.5b, 6.9.3a)", () => {
  // --- Eru Ayase-Pessoa -------------------------------------------------

  const ERU = "eru-ayase-pessoa-1";

  /**
   * The Corp set Méliès U to the copy for `face`, with Hedge Fund in
   * Archives. Eru's run on Archives is on, or its first choice is open.
   */
  function eruAgainstMelies(face: "rd" | "archives"): GameState {
    let s = game({
      corpIdentity: "melies-u-only-the-brightest",
      hq: ["pad-campaign", "hedge-fund"],
      grip: ["eru-ayase-pessoa"],
    });
    s = play(s, "hedge-fund-1");
    s = corpPasses(s);
    s = pick(s, new RegExp(`^melies-face:${face}$`));
    s = runnerInstall(pass(s, atAction), ERU);
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    s = use(pass(s, atAction), ERU);
    expect(attacked(s)).toBe("archives");
    return pass(s);
  }
  const flipped = (s: GameState) =>
    s.cards[s.corp.identityId]!.identityFlipped === true;

  it.skip("Eru Ayase-Pessoa: her successful run on Archives lets Méliès U's Archives copy resolve before the breach: the Corp may trash the top card of R&D and take a card from Archives, then R&D is breached (ruling 1; filed, area 11, CR 6.1.2, 6.9.5a: the run is treated as a run on R&D, so the copy flips and does nothing)", () => {
    let s = eruAgainstMelies("archives");
    const [top, next] = s.corp.deck;
    const hand = s.corp.hand.length;
    expect(flipped(s)).toBe(true);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    s = pass(pick(s, /^trash-top/));
    s = pick(s, /^choose-card:hedge-fund-1$/);
    expect(s.corp.hand).toHaveLength(hand + 1);
    expect(s.corp.hand).toContain("hedge-fund-1");
    const { state, accessed } = finish(s);
    expect(state.corp.discardPile).toEqual([top]);
    expect(accessed).toEqual([next]);
  });

  it.skip("Eru Ayase-Pessoa: control, Méliès U's R&D copy flips on her run on Archives but its ability does not resolve, although R&D is breached (ruling 1; filed, area 11, CR 6.1.2, 6.7.4b: the run is treated as a run on R&D, so the ability resolves)", () => {
    const s = eruAgainstMelies("rd");
    const top = s.corp.deck[0];
    const hand = [...s.corp.hand];
    expect(flipped(s)).toBe(true);
    const { state, accessed } = finish(s);
    expect(state.pendingChoice).toBeNull();
    expect(accessed).toEqual([top]);
    expect(state.corp.hand).toEqual(hand);
  });

  it("Eru Ayase-Pessoa: with no subroutine broken on her run on Archives, Mercury may access 1 additional card in the breach of R&D (ruling 2; CR 6.3.4, 7.3.5b)", () => {
    let s = game({
      runnerIdentity: "mercury-chrome-libertador",
      hq: ["enigma"],
      grip: ["eru-ayase-pessoa"],
    });
    s = pass(runnerTurn(s, 10, ERU), atAction);
    const top = s.corp.deck.slice(0, 2);
    s = pass(use(s, ERU));
    expect(s.pendingChoice?.sourceId).toBe(s.runner.identityId);
    expect(finish(pick(s, /^mercury-bonus$/)).accessed).toEqual(top);
    expect(finish(pick(s, /^decline$/)).accessed).toEqual(top.slice(0, 1));
  });

  it("Eru Ayase-Pessoa: control, when the Runner breaks Ice Wall's subroutine on the way, Mercury offers nothing and 1 card is accessed (ruling 2; CR 6.3.4)", () => {
    let s = game({
      runnerIdentity: "mercury-chrome-libertador",
      hq: ["ice-wall"],
      grip: ["eru-ayase-pessoa", "corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = pass(runnerTurn(s, 10, ERU, "corroder-1"), atAction);
    const top = s.corp.deck.slice(0, 1);
    s = rezOnApproach(use(s, ERU), "ice-wall-1");
    const { state, accessed, outcomes } = finish(breakWith(s, "corroder-1"));
    expect(state.pendingChoice).toBeNull();
    expect(accessed).toEqual(top);
    expect(outcomes).toEqual(["successful"]);
  });

  /** How many cards Divide and Conquer's run accesses from HQ and from R&D with Eru installed. */
  function eruDivides(threat: boolean) {
    let s = game({
      hq: ["vulnerability-audit", "enigma", "ice-wall", "wall-of-static"],
      grip: ["eru-ayase-pessoa", "divide-and-conquer"],
    });
    s = corpInstall(s, "vulnerability-audit-1", "new");
    s = runnerTurn(s, 10, ERU);
    if (threat) s = finished(steal(s, "vulnerability-audit-1"));
    expect(getPublicView(s, "runner").self.scorePoints).toBe(threat ? 3 : 0);
    s = settled(s);
    const hq = [...s.corp.hand];
    const rd = [...s.corp.deck];
    s = playRun(s, "divide-and-conquer-1");
    expect(attacked(s)).toBe("archives");
    const { state, accessed } = finish(s);
    expect(state.pendingChoice).toBeNull();
    return {
      hq: accessed.filter((id) => hq.includes(id)).length,
      rd: accessed.filter((id) => rd.includes(id)).length,
    };
  }

  it.skip("Eru Ayase-Pessoa: at threat 3, Divide and Conquer's run on Archives accesses 1 card from HQ and 2 from R&D (ruling 3; filed, cut C, CR 6.1.2, 7.3.5b: her threat 3 ability adds no access)", () => {
    expect(eruDivides(true)).toEqual({ hq: 1, rd: 2 });
  });

  it("Eru Ayase-Pessoa: control, below threat 3 Divide and Conquer accesses 1 card from HQ and 1 from R&D (ruling 3; CR 7.3.5b)", () => {
    expect(eruDivides(false)).toEqual({ hq: 1, rd: 1 });
  });

  // --- Fransofia Ward ---------------------------------------------------

  const FRANSOFIA = "fransofia-ward-1";

  /** The Corp rezzes Wall of Static with `credits`; Baz installs Fransofia Ward; the encounter is on. */
  function fransofia(credits: number): GameState {
    let s = game({
      runnerIdentity: "barry-baz-wong-tri-maf-veteran",
      hq: ["wall-of-static", "enigma"],
      grip: ["fransofia-ward"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = runnerTurn(s, 10);
    s.corp.credits = credits;
    s = rezOnApproach(run(s, "hq"), "wall-of-static-1");
    expect(s.corp.credits).toBe(credits - 3);
    const before = s.runner.credits;
    s = pick(s, /fransofia-ward-1/);
    expect(zone(s, FRANSOFIA)).toBe("runner:installed");
    expect(s.runner.credits).toBe(before - 3);
    expect(s.run?.phase).toBe("approach_ice");
    return pass(s, (x) => x.timingKey === "run.encounterPaw");
  }

  it("Fransofia Ward: installed with Baz while the ice is approached, she is there when the encounter begins and may be trashed to bypass that ice while the Corp has 17 credits (ruling 1; CR 6.9.2b, 6.9.3a, 9.6.5b, 6.5.8a)", () => {
    let s = fransofia(20);
    expect(s.corp.credits).toBe(17);
    s = use(s, FRANSOFIA);
    expect(zone(s, FRANSOFIA)).toBe("runner:heap");
    const { outcomes, accessed } = finish(s);
    // Wall of Static's subroutine ends the run; it did not resolve.
    expect(outcomes).toEqual(["successful"]);
    expect(accessed).toHaveLength(1);
  });

  it("Fransofia Ward: control, when the Corp has 14 credits after the rez she is installed but cannot bypass the ice, which ends the run (ruling 1; CR 9.6.5b)", () => {
    const s = fransofia(17);
    expect(s.corp.credits).toBe(14);
    expect(listed(s, ability(FRANSOFIA))).toBe(false);
    const { state, outcomes } = finish(s);
    expect(outcomes).toEqual(["unsuccessful"]);
    expect(zone(state, FRANSOFIA)).toBe("runner:installed");
  });
});

describe("Resource rulings, batch resource-1: abilities that can do only part, and a server that ceases to exist (CR 1.2.4, 4.6.8e, 9.9.8)", () => {
  // --- Friend of a Friend -----------------------------------------------

  for (const [what, tags] of [
    ["with 0 tags the Runner may still use the first ability for 5 credits", 0],
    ["control, with 1 tag the Runner gains 5 credits and removes it", 1],
  ] as const) {
    it(`Friend of a Friend: ${what} (ruling 1; CR 1.2.4)`, () => {
      let s = runnerTurn(
        game({ hq: ["enigma"], grip: ["friend-of-a-friend"] }),
        10,
        "friend-of-a-friend-1",
      );
      s.runner.tags = tags;
      s = pass(s, atAction);
      const { clicks, credits } = s.runner;
      s = settled(use(s, "friend-of-a-friend-1", "fof-untag"));
      expect(s.runner.clicks).toBe(clicks - 1);
      expect(s.runner.credits).toBe(credits + 5);
      expect(s.runner.tags).toBe(0);
      expect(zone(s, "friend-of-a-friend-1")).toBe("runner:heap");
    });
  }

  // --- Hannah "Wheels" Pilintra -----------------------------------------

  const HANNAH = "hannah-wheels-pilintra-1";

  for (const [what, tags] of [
    [
      "with 0 tags and 2 clicks the Runner may still use the second ability and has 3 clicks after it",
      0,
    ],
    ["control, with 1 tag the second ability removes it as well", 1],
  ] as const) {
    it(`Hannah "Wheels" Pilintra: ${what} (ruling 1; CR 1.2.4)`, () => {
      let s = runnerTurn(
        game({ hq: ["enigma"], grip: ["hannah-wheels-pilintra"] }),
        10,
        HANNAH,
      );
      s.runner.tags = tags;
      s = settled(act(s, { type: "basic_gain_credit" }));
      expect(s.runner.clicks).toBe(2);
      s = settled(use(s, HANNAH, "wheels-remove-tag"));
      expect(s.runner.clicks).toBe(3);
      expect(s.runner.tags).toBe(0);
      expect(zone(s, HANNAH)).toBe("runner:heap");
    });
  }

  /** Hannah's run on the remote with Spin Doctor in its root, behind Ice Wall or no ice. */
  function hannahRuns(iceWall: boolean): GameState {
    let s = game({
      hq: ["spin-doctor", "ice-wall"],
      grip: ["hannah-wheels-pilintra"],
    });
    s = corpInstall(s, "spin-doctor-1", "new");
    const server = serverOf(s, "spin-doctor-1");
    if (iceWall) s = corpInstall(s, "ice-wall-1", { ice: server });
    s = pass(runnerTurn(s, 10, HANNAH), atAction);
    s = use(s, HANNAH, "wheels-run");
    expect(attacked(s)).toBe(server);
    return s;
  }

  /** The Corp rezzes Spin Doctor and removes it from the game. */
  function spinDoctorLeaves(s: GameState): GameState {
    s = rezOnApproach(s, "spin-doctor-1");
    s = use(
      pass(s, (x) => listed(x, ability("spin-doctor-1"))),
      "spin-doctor-1",
    );
    if (s.pendingChoice) s = pick(s, /done|none|decline/i);
    expect(zone(s, "spin-doctor-1")).toBe("removed-from-game");
    expect(remotes(s)).toEqual([]);
    return s;
  }

  it('Hannah "Wheels" Pilintra: when the only card of the remote is removed during her run, the server ceases to exist and the run ends neither successful nor unsuccessful, so the Runner takes no tag (ruling 2; CR 4.6.8e, 6.8.4b)', () => {
    const { state, outcomes, accessed } = finish(
      spinDoctorLeaves(hannahRuns(false)),
    );
    expect(outcomes).toEqual(["neither"]);
    expect(accessed).toEqual([]);
    expect(state.runner.tags).toBe(0);
  });

  it.skip('Hannah "Wheels" Pilintra: that run ends when the paid ability window the server ceased to exist in closes (ruling 2; filed, area 11, CR 4.6.8e: the run goes on through the later paid ability windows of the movement phase)', () => {
    let s = spinDoctorLeaves(hannahRuns(false));
    const passes = (x: GameState) =>
      take(
        x,
        find(x, (a) => a.type === "pass_window"),
      );
    // Both players pass: that window closes.
    const window = s.timingKey;
    for (let i = 0; i < 2 && s.run && s.timingKey === window; i++)
      s = passes(s);
    expect(s.run).toBeNull();
  });

  it('Hannah "Wheels" Pilintra: control, when Ice Wall ends her run while the server exists, the run is unsuccessful and the Runner takes 1 tag (ruling 2; CR 6.9.6c)', () => {
    const { state, outcomes } = finish(
      rezOnApproach(hannahRuns(true), "ice-wall-1"),
    );
    expect(outcomes).toEqual(["unsuccessful"]);
    expect(state.runner.tags).toBe(1);
  });

  // --- Info Bounty ------------------------------------------------------

  /** The turn's first run is on the mark; Security Testing chose that server or another. */
  function infoBounty(sameServer: boolean) {
    let s = game({
      hq: ["enigma", "ice-wall"],
      grip: ["info-bounty", "security-testing"],
    });
    s = runnerTurn(s, 10, "info-bounty-1", "security-testing-1");
    s = corpPasses(toCorpAction(s));
    const mark = getPublicView(s, "runner").markServerId!;
    expect(["hq", "rd", "archives"]).toContain(mark);
    const other = mark === "archives" ? "hq" : "archives";
    s = pick(s, new RegExp(`^st-server:${sameServer ? mark : other}$`));
    s = pass(s, atAction);
    const before = s.runner.credits;
    const { state, accessed, outcomes } = finish(run(s, mark));
    expect(state.pendingChoice).toBeNull();
    expect(outcomes).toEqual(["successful"]);
    return { gained: state.runner.credits - before, accesses: accessed.length };
  }

  /** The mark is a random central server: make it R&D, where a breach accesses a card. */
  const markIsRd = () => setRng(() => 0.5);

  it("Info Bounty: when Security Testing replaces the breach of the mark, the Runner gains only its 2 credits, because the mark was not breached (ruling 1; CR 9.9.8, 9.9.8b, 6.9.5b)", () => {
    markIsRd();
    expect(infoBounty(true)).toEqual({ gained: 2, accesses: 0 });
  });

  it("Info Bounty: control, when Security Testing names another server the mark is breached and Info Bounty gives 2 credits as the run ends (ruling 1; CR 6.9.5b)", () => {
    markIsRd();
    expect(infoBounty(false)).toEqual({ gained: 2, accesses: 1 });
  });
});

describe("Juli Moreira Lee (CR 5.2.1, 5.2.2c, 9.3.2b, 1.12.6)", () => {
  const JULI = "juli-moreira-lee-1";
  const TELEWORK = "telework-contract-1";
  const SMARTWARE = "smartware-distributor-1";

  /** The Runner's first turn: Juli and these cards from the grip are installed. */
  function juliInstalled(...grip: string[]): GameState {
    const s = game({ hq: ["enigma"], grip: ["juli-moreira-lee", ...grip] });
    return runnerTurn(s, 10, JULI, ...grip.map((id) => `${id}-1`));
  }
  /** The same, at the Runner's next action. */
  const juliReady = (...grip: string[]) => settled(juliInstalled(...grip));

  /** Juli's counters and the Runner's clicks. */
  const juli = (s: GameState) => ({
    counters: power(s, JULI),
    clicks: s.runner.clicks,
  });

  it("Juli Moreira Lee: only the turn's first action on an installed resource removes a counter and gives a click; a second one on another resource does neither (ruling 1; CR 9.3.2b)", () => {
    let s = juliReady("telework-contract", "smartware-distributor");
    expect(juli(s)).toEqual({ counters: 4, clicks: 1 });
    s = settled(use(s, TELEWORK));
    expect(juli(s)).toEqual({ counters: 3, clicks: 1 });
    s = pass(use(s, SMARTWARE));
    expect(juli(s)).toEqual({ counters: 3, clicks: 0 });
    expect(s.cards[SMARTWARE]!.hostedCredits).toBe(3);
  });

  it("Juli Moreira Lee: control, the second action does it again when it is taken on the next turn (ruling 1; CR 9.3.2b)", () => {
    let s = juliReady("telework-contract", "smartware-distributor");
    s = settled(use(s, TELEWORK));
    s = toRunnerAction(toCorpAction(s));
    expect(juli(s)).toEqual({ counters: 3, clicks: 4 });
    s = settled(use(s, SMARTWARE));
    expect(juli(s)).toEqual({ counters: 2, clicks: 4 });
  });

  /** Light the Fire! and Smartware Distributor are installed, and a remote exists. */
  function juliAndFire(): GameState {
    let s = game({
      hq: ["pad-campaign"],
      grip: [
        "juli-moreira-lee",
        "light-the-fire",
        "smartware-distributor",
        "diesel",
        "diesel",
        "diesel",
      ],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = runnerTurn(s, 10, JULI, "light-the-fire-1", SMARTWARE);
    return toRunnerAction(toCorpAction(s));
  }

  it.skip("Juli Moreira Lee: Light the Fire!, trashed as part of its own cost, still counts as the turn's first action on an installed resource: 1 counter is removed and 1 click gained, and the run takes place (ruling 2; filed, area 11, CR 5.2.2c, 1.12.6: an action whose effect is a run never triggers her)", () => {
    let s = juliAndFire();
    const grip = s.runner.hand.length;
    expect(juli(s)).toEqual({ counters: 4, clicks: 4 });
    s = use(s, "light-the-fire-1");
    expect(zone(s, "light-the-fire-1")).toBe("runner:heap");
    expect(s.runner.hand).toHaveLength(grip - 1);
    expect(attacked(s)).toBe(serverOf(s, "pad-campaign-1"));
    const { state, outcomes } = finish(s);
    expect(outcomes).toEqual(["successful"]);
    expect(juli(state)).toEqual({ counters: 3, clicks: 4 });
  });

  it("Juli Moreira Lee: control, Light the Fire! after another action on an installed resource removes no counter and gives no click (ruling 2; CR 9.3.2b)", () => {
    let s = settled(use(juliAndFire(), SMARTWARE));
    expect(juli(s)).toEqual({ counters: 3, clicks: 4 });
    s = use(s, "light-the-fire-1");
    expect(juli(s)).toEqual({ counters: 3, clicks: 3 });
    const { state, outcomes } = finish(s);
    expect(outcomes).toEqual(["successful"]);
    expect(juli(state)).toEqual({ counters: 3, clicks: 3 });
  });

  it("Juli Moreira Lee: Telework Contract, trashed as its last 3 credits are taken, still counts: 1 counter is removed and 1 click gained (ruling 2; CR 5.2.2c, 1.12.6)", () => {
    let s = game({
      hq: ["enigma"],
      grip: ["juli-moreira-lee", "telework-contract"],
    });
    s = pass(runnerTurn(s, 10, TELEWORK), atAction);
    for (let turn = 0; turn < 2; turn++) {
      s = settled(use(s, TELEWORK));
      s = toRunnerAction(toCorpAction(s));
    }
    s = settled(runnerInstall(s, JULI));
    expect(s.cards[TELEWORK]!.hostedCredits).toBe(3);
    expect(juli(s)).toEqual({ counters: 4, clicks: 3 });
    const credits = s.runner.credits;
    s = use(s, TELEWORK);
    // Both abilities wait at once, and the Runner orders them (CR 9.2.8d).
    expect(s.pendingChoice!.options.map(({ label }) => label)).toEqual([
      "Juli Moreira Lee",
      "Telework Contract",
    ]);
    s = settled(
      act(s, {
        type: "choose_option",
        optionId: s.pendingChoice!.options[1]!.id,
      }),
    );
    expect(zone(s, TELEWORK)).toBe("runner:heap");
    expect(s.runner.credits).toBe(credits + 3);
    expect(juli(s)).toEqual({ counters: 3, clicks: 3 });
  });

  it("Juli Moreira Lee: No Free Lunch's ability costs no click, so it is not an action: she keeps her counters, and Smartware Distributor's click ability afterwards is the turn's first (ruling 3; CR 5.2.1)", () => {
    let s = juliInstalled("no-free-lunch", "smartware-distributor");
    const credits = s.runner.credits;
    s = settled(use(s, "no-free-lunch-1", "nfl-credits"));
    expect(s.runner.credits).toBe(credits + 3);
    expect(juli(s)).toEqual({ counters: 4, clicks: 1 });
    s = settled(use(s, SMARTWARE));
    expect(juli(s)).toEqual({ counters: 3, clicks: 1 });
  });

  it("Juli Moreira Lee: losing 2 clicks for Always Be Running to break a subroutine is not an action, so she keeps 4 counters and gives no click (ruling 3; CR 5.2.1)", () => {
    let s = game({
      hq: ["ice-wall"],
      grip: ["juli-moreira-lee", "always-be-running"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerTurn(s, 10, JULI, "always-be-running-1");
    s = toRunnerAction(toCorpAction(s));
    s = rezOnApproach(run(s, "hq"), "ice-wall-1");
    s = pass(s, (x) => listed(x, ability("always-be-running-1")));
    expect(juli(s)).toEqual({ counters: 4, clicks: 3 });
    s = use(s, "always-be-running-1");
    if (s.pendingChoice) s = pick(s, /^abr-break:0$/);
    expect(juli(s)).toEqual({ counters: 4, clicks: 1 });
    // Ice Wall's one subroutine is broken, so it does not end the run.
    const { state, outcomes } = finish(s);
    expect(outcomes).toEqual(["successful"]);
    expect(juli(state)).toEqual({ counters: 4, clicks: 1 });
  });

  for (const card of ["smartware-distributor", "telework-contract"] as const) {
    it(`Juli Moreira Lee: control, the click ability of ${card} is an action, so 1 counter is removed and 1 click gained (ruling 3; CR 5.2.1)`, () => {
      let s = juliReady(card);
      expect(juli(s)).toEqual({ counters: 4, clicks: 2 });
      s = settled(use(s, `${card}-1`));
      expect(juli(s)).toEqual({ counters: 3, clicks: 2 });
    });
  }

  it.skip("Juli Moreira Lee: control, Red Team's click ability is an action, so 1 counter is removed and 1 click gained (ruling 3; filed, area 11, CR 5.2.1, 5.2.2c: an action whose effect is a run never triggers her)", () => {
    let s = juliReady("red-team");
    expect(juli(s)).toEqual({ counters: 4, clicks: 2 });
    s = use(s, "red-team-1");
    if (s.pendingChoice) s = pick(s, /archives/);
    const { state, outcomes } = finish(s);
    expect(outcomes).toEqual(["successful"]);
    expect(juli(state)).toEqual({ counters: 3, clicks: 2 });
  });
});

describe("Lago Paranoá Shelter (CR 1.16.11a, 1.2.4)", () => {
  const LAGO = "lago-paranoa-shelter-1";

  /** The Corp installs a card in a root; the Runner, with `stack` as their stack, uses the ability. */
  function lago(stack: string[]): GameState {
    let s = game({
      hq: ["pad-campaign"],
      grip: ["lago-paranoa-shelter", "corroder"],
      stack,
    });
    setZone(
      s,
      "runner:stack",
      stack.map((id) => `${id}-1`),
    );
    s = runnerTurn(s, 10, LAGO);
    s = toCorpAction(s);
    s = corpInstall(s, "pad-campaign-1", "new");
    expect(s.pendingChoice?.sourceId).toBe(LAGO);
    expect(s.pendingChoice?.chooser).toBe("runner");
    return pick(s, /^mill-draw$/);
  }

  it("Lago Paranoá Shelter: with 1 card in the stack the Runner may trash it, draws nothing, and the game goes on (ruling 1; CR 1.16.11a, 1.2.4)", () => {
    const s = lago(["diesel"]);
    expect(s.runner.deck).toEqual([]);
    expect(s.runner.discardPile).toEqual(["diesel-1"]);
    expect(s.runner.hand).toEqual(["corroder-1"]);
    expect(s.done).toBe(false);
    expect(atAction(toRunnerAction(s))).toBe(true);
  });

  it("Lago Paranoá Shelter: control, with 2 cards in the stack the top one is trashed and the other drawn (ruling 1; CR 1.16.11a)", () => {
    const s = lago(["diesel", "dirty-laundry"]);
    expect(s.runner.deck).toEqual([]);
    expect(s.runner.discardPile).toEqual(["diesel-1"]);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["corroder-1", "dirty-laundry-1"]),
    );
  });
});

describe("Light the Fire! (CR 9.1.9, 9.1.9a, 9.1.9b, 9.12.1d, 1.13.13, 1.2.2)", () => {
  const FIRE = "light-the-fire-1";
  const LUANA = "luana-campos-1";
  const RECALL = "perfect-recall-1";
  const PAD = "pad-campaign-1";

  /** Luana Campos hosts the Corp's 1 bad publicity; it is the Runner's second turn. */
  function luanaHosts(): GameState {
    let s = game({
      hq: ["luana-campos"],
      grip: ["light-the-fire", "diesel", "diesel"],
    });
    s.corp.badPublicity = 1;
    s = corpInstall(s, LUANA, "new");
    s = rez(s, LUANA);
    s = runnerTurn(s, 10, FIRE);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.pendingChoice?.sourceId).toBe(LUANA);
    s = toRunnerAction(pick(s, /^host-bp$/));
    expect(badPublicity(s)).toBe(0);
    expect(s.cards[LUANA]!.badPublicityCounters).toBe(1);
    return s;
  }

  it("Light the Fire!: Luana Campos has lost her abilities when she is trashed, so the bad publicity hosted on her goes away instead of back to the Corp (ruling 7; CR 9.1.9a, 1.13.13)", () => {
    const { state, outcomes } = finish(use(luanaHosts(), FIRE));
    expect(outcomes).toEqual(["successful"]);
    expect(zone(state, LUANA)).toBe("corp:archives");
    expect(badPublicity(state)).toBe(0);
  });

  it("Light the Fire!: control, Luana Campos trashed for 3 credits in an ordinary run gives the Corp the 1 bad publicity back (ruling 7; CR 1.13.13)", () => {
    let s = luanaHosts();
    s = accessNext(run(s, serverOf(s, LUANA)));
    const credits = s.runner.credits;
    s = finished(take(s, { type: "trash_accessed", cardId: LUANA }));
    expect(s.runner.credits).toBe(credits - 3);
    expect(zone(s, LUANA)).toBe("corp:archives");
    expect(badPublicity(s)).toBe(1);
  });

  /**
   * Light the Fire!'s run on the remote with PAD Campaign is on. Perfect
   * Recall is rezzed with 1 counter, in that remote or in the root of HQ,
   * and the Corp may use Lotus Haze.
   */
  function fireAndHaze(recallIn: "remote" | "hq") {
    let s = game({
      hq: ["lotus-haze", "perfect-recall", "pad-campaign", "enigma"],
      grip: ["light-the-fire", "diesel", "diesel"],
    });
    s = installAndScore(s, "lotus-haze-1");
    s = toCorpAction(toRunnerAction(s));
    s = corpInstall(s, PAD, "new");
    const remote = serverOf(s, PAD);
    s = corpInstall(s, RECALL, { root: recallIn === "remote" ? remote : "hq" });
    s = rez(s, RECALL);
    expect(power(s, RECALL)).toBe(1);
    s = pass(runnerTurn(s, 10, FIRE), atAction);
    s = use(s, FIRE);
    expect(attacked(s)).toBe(remote);
    s = pass(s, (x) => listed(x, ability("lotus-haze-1")));
    return { s, remote };
  }

  /** The Corp moves Perfect Recall to the root of `serverId` with Lotus Haze. */
  function haze(s: GameState, serverId: ServerId): GameState {
    s = use(s, "lotus-haze-1");
    if (offered(s, /^pick-upgrade:/))
      s = pick(s, /^pick-upgrade:perfect-recall-1$/);
    s = pick(s, new RegExp(`^move-rezzed:perfect-recall-1:${serverId}$`));
    expect(zone(s, RECALL)).toBe(`server:${serverId}:root`);
    return s;
  }

  it("Light the Fire!: Perfect Recall has no ability in the attacked server; moved to HQ's root by Lotus Haze it works again in the same run and is not trashed (ruling 8; CR 9.1.9, 9.12.1d)", () => {
    const { s: before } = fireAndHaze("remote");
    expect(listed(before, ability(RECALL))).toBe(false);
    let s = haze(before, "hq");
    expect(s.run).not.toBeNull();
    s = pass(s, (x) => listed(x, ability(RECALL)));
    s = use(s, RECALL);
    expect(power(s, RECALL)).toBe(0);
    s = pick(s, /^reveal:enigma-1$/);
    const seen = getPublicView(s, "runner").reveals.length;
    expect(seen).toBeGreaterThan(0);
    const { state, outcomes } = finish(s);
    expect(outcomes).toEqual(["successful"]);
    expect(zone(state, RECALL)).toBe("server:hq:root");
    expect(zone(state, PAD)).toBe("corp:archives");
  });

  it("Light the Fire!: Perfect Recall in HQ's root works; moved into the attacked server by Lotus Haze it loses its ability and is trashed when the run succeeds (ruling 8; CR 9.1.9b, 9.12.1d)", () => {
    const { s: before, remote } = fireAndHaze("hq");
    expect(listed(before, ability(RECALL))).toBe(true);
    let s = haze(before, remote);
    // Not in this window, nor in any later one of the run.
    s = pass(s, (x) => listed(x, ability(RECALL)) || !x.run);
    expect(s.run).toBeNull();
    const { state } = finish(s);
    expect(zone(state, RECALL)).toBe("corp:archives");
    expect(zone(state, PAD)).toBe("corp:archives");
  });

  it("Light the Fire!: control, Perfect Recall left in the attacked server cannot be used and is trashed when the run succeeds (ruling 8; CR 9.1.9)", () => {
    const { s: before } = fireAndHaze("remote");
    const s = pass(before, (x) => listed(x, ability(RECALL)) || !x.run);
    expect(s.run).toBeNull();
    expect(zone(finish(s).state, RECALL)).toBe("corp:archives");
  });

  /**
   * During Light the Fire!'s run on the remote, the Corp reveals the PAD
   * Campaign in HQ with Perfect Recall, in the root of HQ.
   */
  function recallReveals(padRezzed: boolean): GameState {
    let s = game({
      hq: ["perfect-recall", "pad-campaign", "pad-campaign"],
      grip: ["light-the-fire", "diesel", "diesel"],
    });
    s = corpInstall(s, PAD, "new");
    if (padRezzed) s = rez(s, PAD);
    s = corpInstall(s, RECALL, { root: "hq" });
    s = rez(s, RECALL);
    s = pass(runnerTurn(s, 10, FIRE), atAction);
    s = pass(use(s, FIRE), (x) => listed(x, ability(RECALL)));
    s = pick(use(s, RECALL), /^reveal:pad-campaign-2$/);
    const { state, outcomes } = finish(s);
    expect(outcomes).toEqual(["successful"]);
    expect(zone(state, "pad-campaign-2")).toBe("corp:hq");
    return state;
  }

  it("Light the Fire!: an unrezzed PAD Campaign is trashed facedown although Perfect Recall revealed another copy, because the Runner cannot see that it is a copy (ruling 9; followed, CR 1.2.2)", () => {
    const s = recallReveals(false);
    expect(zone(s, PAD)).toBe("corp:archives");
    expect(s.cards[PAD]!.faceup).toBe(false);
  });

  it.skip("Light the Fire!: control, a rezzed PAD Campaign, which the Runner can see is a copy of the revealed card, is not trashed (ruling 9; filed, area 11, CR 1.2.2: it is trashed; followed, CR 1.2.2)", () => {
    const s = recallReveals(true);
    expect(zone(s, PAD)).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[PAD]!.rezzed).toBe(true);
  });
});

describe("Resource rulings, batch resource-1: Manuel Lattes de Moura and Maxwell James (CR 7.3.5, 7.5.1, 1.16.10, 5.7.1e)", () => {
  // --- Manuel Lattes de Moura -------------------------------------------

  const MANUEL = "manuel-lattes-de-moura-1";

  /** The run on HQ with Rotary: the tag is taken as HQ is breached. */
  function rotaryBreach(tags: number) {
    let s = game({
      hq: Array<string>(5).fill("enigma"),
      grip: ["manuel-lattes-de-moura", "rotary"],
    });
    s = runnerTurn(s, 10, MANUEL, "rotary-1");
    s.runner.tags = tags;
    s = pick(pass(run(s, "hq")), /^rotary-tag-bonus$/);
    const { state, accessed } = finish(s);
    expect(state.pendingChoice).toBeNull();
    expect(state.runner.tags).toBe(tags + 1);
    return accessed.length;
  }

  it.skip("Manuel Lattes de Moura: a tag taken with Rotary as HQ is breached comes too late for him, so the Runner accesses 2 cards (ruling 1; filed, area 11, CR 9.6.5b, 9.6.5c, 7.5.1: Rotary asks again after every answer, so the breach never goes on)", () => {
    expect(rotaryBreach(0)).toBe(2);
  });

  it.skip("Manuel Lattes de Moura: control, a Runner already tagged before the breach accesses 3 cards with Rotary (ruling 1; filed, area 11, CR 9.6.5b, 7.5.1: Rotary asks again after every answer, so the breach never goes on)", () => {
    expect(rotaryBreach(1)).toBe(3);
  });

  /** The Corp's second turn with the Runner tagged, 3 different cards in HQ, and the Runner at 3 agenda points or none. */
  function manuelTagged(threat: boolean): GameState {
    let s = game({
      hq: ["vulnerability-audit", "enigma", "pad-campaign"],
      grip: ["manuel-lattes-de-moura"],
    });
    s = corpInstall(s, "vulnerability-audit-1", "new");
    s = runnerTurn(s, 10, MANUEL);
    if (threat) s = finished(steal(s, "vulnerability-audit-1"));
    expect(getPublicView(s, "runner").self.scorePoints).toBe(threat ? 3 : 0);
    s = toCorpAction(s);
    s.runner.tags = 1;
    expect(s.corp.hand).toHaveLength(3);
    return s;
  }

  const trashManuel = (s: GameState) =>
    take(s, { type: "basic_trash_resource", cardId: MANUEL });

  it("Manuel Lattes de Moura: at threat 3 the Corp pays a click, 2 credits and 1 card of its own choice from HQ to trash him with the basic action (ruling 2; CR 1.16.10, 1.14.5)", () => {
    let s = manuelTagged(true);
    const { clicks, credits, hand } = s.corp;
    s = trashManuel(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      expect.arrayContaining(hand.map((id) => `cost-card:${id}`)),
    );
    s = pick(s, /^cost-card:pad-campaign-1$/);
    expect(s.corp.clicks).toBe(clicks - 1);
    expect(s.corp.credits).toBe(credits - 2);
    expect(s.corp.hand).toEqual(hand.filter((id) => id !== "pad-campaign-1"));
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expect(zone(s, MANUEL)).toBe("runner:heap");
  });

  it("Manuel Lattes de Moura: control, below threat 3 the Corp pays only a click and 2 credits (ruling 2; CR 1.16.10)", () => {
    let s = manuelTagged(false);
    const { clicks, credits, hand } = s.corp;
    s = trashManuel(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.clicks).toBe(clicks - 1);
    expect(s.corp.credits).toBe(credits - 2);
    expect(s.corp.hand).toEqual(hand);
    expect(s.corp.discardPile).toEqual([]);
    expect(zone(s, MANUEL)).toBe("runner:heap");
  });

  /** The Runner runs an HQ of Snare!s; the Corp has 4 credits and pays for the first. */
  function snared(tags: number) {
    let s = game({
      hq: ["snare", "snare", "snare"],
      grip: ["manuel-lattes-de-moura", ...Array<string>(5).fill("diesel")],
    });
    s = runnerTurn(s, 10, MANUEL);
    s.runner.tags = tags;
    s.corp.credits = 4;
    const grip = s.runner.hand.length;
    s = pick(accessNext(run(s, "hq")), /^pay$/);
    expect(s.corp.credits).toBe(0);
    // The first access came before `finish`.
    const first = finish(s);
    let { state } = first;
    let accesses = 1 + first.accessed.length;
    if (state.pendingChoice) {
      // The next Snare!, which the Corp cannot pay for.
      expect(state.pendingChoice.sourceId).toMatch(/^snare-/);
      const second = finish(pick(state, /^decline$/));
      state = second.state;
      accesses += second.accessed.length;
    }
    expect(state.pendingChoice).toBeNull();
    expect(state.runner.tags).toBe(tags + 1);
    expect(state.runner.hand).toHaveLength(grip - 3);
    return accesses;
  }

  it("Manuel Lattes de Moura: a tag from Snare! during the breach adds no access: the Runner accesses 1 card from HQ (ruling 3; CR 7.3.5, 7.3.5b)", () => {
    expect(snared(0)).toBe(1);
  });

  it("Manuel Lattes de Moura: control, a Runner tagged before the breach accesses 2 cards from HQ (ruling 3; CR 7.3.5b)", () => {
    expect(snared(1)).toBe(2);
  });

  it("Manuel Lattes de Moura: the Corp has 0 credits left at the second Snare!, so it cannot pay 4 credits again for another tag and 3 net damage (ruling 3, CR 1.16.1, 1.16.11a: paying is offered and accepted with 0 credits)", () => {
    let s = game({
      hq: ["snare", "snare", "snare"],
      grip: ["manuel-lattes-de-moura", ...Array<string>(5).fill("diesel")],
    });
    s = runnerTurn(s, 10, MANUEL);
    s.runner.tags = 1;
    s.corp.credits = 4;
    s = pick(accessNext(run(s, "hq")), /^pay$/);
    const { tags, hand } = s.runner;
    s = finish(s).state;
    // The Corp is not asked, or can only decline.
    if (s.pendingChoice) {
      expect(
        applyAction(s, { type: "choose_option", optionId: "pay" }).ok,
      ).toBe(false);
      s = finished(pick(s, /^decline$/));
    }
    expect(s.corp.credits).toBe(0);
    expect(s.runner.tags).toBe(tags);
    expect(s.runner.hand).toEqual(hand);
  });

  // --- Maxwell James ----------------------------------------------------

  const MAXWELL = "maxwell-james-1";

  /** Ice Wall, protecting a remote, is rezzed; the Runner starts a run on HQ. */
  function maxwellRuns(): GameState {
    let s = game({ hq: ["ice-wall", "enigma"], grip: ["maxwell-james"] });
    s = corpInstall(s, "ice-wall-1", "new");
    const remote = remotes(s)[0] as ServerId;
    s = runnerTurn(s, 10, MAXWELL);
    s = finished(rezOnApproach(run(s, remote), "ice-wall-1"));
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    return run(s, "hq");
  }

  /** Go on to the first paid ability window after the run, accessing the card in HQ. */
  function runEnds(s: GameState, during: (s: GameState) => void = () => {}) {
    for (let i = 0; i < 40 && s.run; i++) {
      during(s);
      s = pass(s, (x) => {
        during(x);
        return !x.run;
      });
      if (!s.run) break;
      const legal = legalActions(s);
      s = take(
        s,
        legal.find((a) => a.type === "finish_access") ??
          find(s, (a) => a.type === "access_card"),
      );
    }
    expect(s.run).toBeNull();
    expect(s.timingKey).toBe("runner.actionPaw");
    return s;
  }

  it.skip("Maxwell James: his trash ability cannot be used during the run on HQ, which has not ended (ruling 1; filed, area 11, CR 5.7.1e, 6.9.6d: it is offered from the start of the run; outdated: CR 5.7.1e)", () => {
    let offers = 0;
    runEnds(maxwellRuns(), (s) => {
      if (s.run && listed(s, ability(MAXWELL))) offers++;
    });
    expect(offers).toBe(0);
  });

  it("Maxwell James: in the first paid ability window after a successful run on HQ ends, he may be trashed to derez Ice Wall (ruling 1; outdated: CR 5.7.1e)", () => {
    let s = runEnds(maxwellRuns());
    s = use(s, MAXWELL);
    if (s.pendingChoice) s = pick(s, /^derez:ice-wall-1$/);
    expect(zone(s, MAXWELL)).toBe("runner:heap");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
  });

  it.skip("Maxwell James: once that window has passed and the Runner has taken another action, he cannot be used, although it is the same turn (ruling 1; filed, area 11, CR 5.7.1e: he can be used until the turn ends; outdated: CR 5.7.1e)", () => {
    let s = pass(runEnds(maxwellRuns()), atAction);
    s = take(s, { type: "basic_gain_credit" });
    expect(s.timingKey).toBe("runner.actionPaw");
    expect(listed(s, ability(MAXWELL))).toBe(false);
    expect(zone(s, MAXWELL)).toBe("runner:installed");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  });
});
