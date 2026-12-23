/**
 * Official rulings on events, TL-rulings-3b batch event-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools (how the credits were earned is not
 * what a test is about) and which cards each player starts with in HQ and
 * the grip. The expected values come from the printed text and the CR
 * (v26.03), not from the engine.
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
  rez,
  runnerInstall,
  serverOf,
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

/** Resolve the event's own "if successful" ability first, when the order is asked. */
function eventFirst(s: GameState, title: string): GameState {
  s = pass(s);
  return s.pendingChoice?.options.some((o) => o.id.startsWith("trigger:"))
    ? pass(pick(s, new RegExp(`^${title}$`)))
    : s;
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

describe("Event rulings, batch event-1: a run that changes server or ends early (CR 6.7.2, 6.2.8b, 4.6.8e)", () => {
  // --- Aircheck ---------------------------------------------------------

  /**
   * The Corp has scored Proprionegation and has PAD Campaign in a remote and
   * Vanilla on Archives if `ice`. The Runner has played Aircheck on R&D, and
   * the Corp has used Proprionegation in the first window: the run is on
   * Archives.
   */
  function aircheckMoved(ice: boolean): GameState {
    let s = game({
      hq: ["proprionegation", "pad-campaign", "vanilla"],
      grip: ["aircheck"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    if (ice) s = corpInstall(s, "vanilla-1", { ice: "archives" });
    s = installAndScore(s, "proprionegation-1");
    s = playRun(runnerTurn(s, 10), "aircheck-1", "rd");
    expect(attacked(s)).toBe("rd");
    s = pass(s, (x) => listed(x, ability("proprionegation-1")));
    s = take(s, find(s, ability("proprionegation-1")));
    expect(attacked(s)).toBe("archives");
    return s;
  }

  it("Aircheck: moved to Archives by Proprionegation, a run on R&D that succeeds there breaches Archives and still lets the Runner run a remote server (ruling 1; CR 6.7.2, 6.2.8b)", () => {
    const before = aircheckMoved(false);
    const remote = serverOf(before, "pad-campaign-1");
    const run = finish(before);
    // Archives is empty, and nothing in R&D was accessed.
    expect(run.accessed).toEqual([]);
    let s = run.state;
    expect(attacked(s)).toBeNull();
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe("aircheck-1");
    s = pick(s, new RegExp(`run:${remote}`));
    expect(attacked(s)).toBe(remote);
  });

  it("Aircheck: control, when Vanilla on Archives ends the moved run no remote server run is offered (ruling 1; CR 6.7.2)", () => {
    const s = finished(rezOnApproach(aircheckMoved(true), "vanilla-1"));
    expect(s.runner.discardPile).toEqual(["aircheck-1"]);
    expect(attacked(s)).toBeNull();
  });

  // --- Kompromat --------------------------------------------------------

  /** The Corp has to choose about Kompromat: the cards it may derez, and the choice to take the bad publicity. */
  const derezOptions = (s: GameState) => {
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe("kompromat-1");
    return ["vanilla-1", "ice-wall-1", "pad-campaign-1"].filter((id) =>
      offered(s, new RegExp(id)),
    );
  };

  /**
   * Vanilla is the only ice on `server`, and the Runner's Kompromat run there
   * is at the encounter with it. With `chisel`, Chisel is hosted on Vanilla
   * and trashes it as it is encountered (its strength is 0); without it,
   * Corroder breaks it.
   */
  function kompromat(where: "hq" | "remote" | "bare", chisel: boolean) {
    let s = game({
      hq: ["vanilla", "pad-campaign"],
      grip: ["kompromat", "chisel", "corroder"],
    });
    if (where === "remote") s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(
      s,
      "vanilla-1",
      where === "hq"
        ? { ice: "hq" }
        : where === "bare"
          ? "new"
          : { ice: serverOf(s, "pad-campaign-1") },
    );
    const server = serverOf(s, "vanilla-1");
    s = runnerTurn(s, 20);
    s = chisel
      ? act(s, {
          type: "basic_install",
          cardId: "chisel-1",
          destination: { kind: "host_ice", iceId: "vanilla-1" },
        })
      : runnerInstall(s, "corroder-1");
    s = playRun(s, "kompromat-1", server);
    s = rezOnApproach(s, "vanilla-1");
    if (!chisel) s = breakWith(s, "corroder-1");
    return { s, server };
  }

  /** Access PAD Campaign and pay its trash cost (4). */
  function trashPad(s: GameState): GameState {
    s = accessNext(s);
    const credits = s.runner.credits;
    s = take(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    expect(s.runner.credits).toBe(credits - 4);
    return s;
  }

  it("Kompromat: when the last card of the remote server is trashed after the run was successful, the Corp has no ice to derez and takes 1 bad publicity (ruling 1; CR 6.7.2, 4.6.8e, 1.16.11b)", () => {
    const { s: start, server } = kompromat("remote", true);
    let s = pass(start);
    // Chisel trashed Vanilla on the way; PAD Campaign keeps the server going.
    expect(zone(s, "vanilla-1")).toBe("corp:archives");
    expect(remotes(s)).toEqual([server]);
    s = finished(trashPad(s));
    expect(zone(s, "pad-campaign-1")).toBe("corp:archives");
    expect(remotes(s)).toEqual([]);
    expect(badPublicity(s)).toBe(1);
    expect(zone(s, "kompromat-1")).toBe("removed-from-game");
  });

  it("Kompromat: control, with Vanilla only broken the Corp may derez it instead of taking the bad publicity (ruling 1; CR 1.16.11b)", () => {
    const { s: start, server } = kompromat("remote", false);
    let s = finish(trashPad(start)).state;
    expect(remotes(s)).toEqual([server]);
    expect(derezOptions(s)).toEqual(["vanilla-1"]);
    s = finished(pick(s, /vanilla-1/));
    expect(s.cards["vanilla-1"]!.rezzed).toBe(false);
    expect(badPublicity(s)).toBe(0);
    expect(zone(s, "kompromat-1")).toBe("removed-from-game");
  });

  it("Kompromat: when the remote server's only card, its ice, is trashed during the encounter, the run ends neither successful nor unsuccessful and the Corp takes no bad publicity (ruling 2; CR 4.6.8e, 6.8.4b)", () => {
    const { s: start, server } = kompromat("bare", true);
    expect(remotes(start)).toEqual([server]);
    const { state: s, accessed, outcomes } = finish(start);
    // No choice opened for the Corp.
    expect(s.pendingChoice).toBeNull();
    expect(outcomes).toEqual(["neither"]);
    expect(accessed).toEqual([]);
    expect(zone(s, "vanilla-1")).toBe("corp:archives");
    expect(remotes(s)).toEqual([]);
    expect(badPublicity(s)).toBe(0);
    expect(zone(s, "kompromat-1")).toBe("removed-from-game");
  });

  it("Kompromat: control, with that ice broken and not trashed the run is successful and the Corp derezzes it or takes 1 bad publicity (ruling 2; CR 1.16.11b)", () => {
    const { state: s, outcomes } = finish(kompromat("bare", false).s);
    expect(outcomes).toEqual(["successful"]);
    expect(derezOptions(s)).toEqual(["vanilla-1"]);
    const derezzed = finished(pick(s, /vanilla-1/));
    expect(derezzed.cards["vanilla-1"]!.rezzed).toBe(false);
    expect(badPublicity(derezzed)).toBe(0);
    const declined = finished(declineDerez(s));
    expect(declined.cards["vanilla-1"]!.rezzed).toBe(true);
    expect(badPublicity(declined)).toBe(1);
  });

  /** The Corp takes the option that derezzes nothing. */
  function declineDerez(s: GameState): GameState {
    const option = s.pendingChoice!.options.find(
      (o) => !/vanilla-1|ice-wall-1/.test(o.id),
    );
    if (!option) throw new Error(optionText(s).join(", "));
    return take(s, { type: "choose_option", optionId: option.id });
  }

  /**
   * Ice Wall on HQ and Vanilla on Archives are rezzed from earlier runs this
   * turn, the Corp has scored Proprionegation, and Corroder is installed. The
   * Runner has just played Kompromat on HQ.
   */
  function kompromatTwoServers(): GameState {
    let s = game({
      hq: ["proprionegation", "ice-wall", "vanilla"],
      grip: ["kompromat", "corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "vanilla-1", { ice: "archives" });
    s = installAndScore(s, "proprionegation-1");
    s = runnerTurn(s, 20, "corroder-1");
    for (const [serverId, ice] of [
      ["hq", "ice-wall-1"],
      ["archives", "vanilla-1"],
    ] as const) {
      s = act(s, { type: "basic_run", serverId });
      s = finished(rezOnApproach(s, ice));
    }
    return playRun(s, "kompromat-1", "hq");
  }

  function kompromatMoved(): GameState {
    let s = kompromatTwoServers();
    s = pass(s, (x) => listed(x, ability("proprionegation-1")));
    s = take(s, find(s, ability("proprionegation-1")));
    expect(attacked(s)).toBe("archives");
    const run = finish(breakWith(s, "corroder-1"));
    expect(run.outcomes).toEqual(["successful"]);
    return run.state;
  }

  it("Kompromat: after Proprionegation moves the run to Archives and it succeeds, the Corp may derez only ice protecting Archives, and takes 1 bad publicity if it does not (ruling 3; CR 6.7.2, 6.2.8b, 1.16.11b)", () => {
    const s = kompromatMoved();
    expect(derezOptions(s)).toEqual(["vanilla-1"]);

    const derezzed = finished(pick(s, /vanilla-1/));
    expect(derezzed.cards["vanilla-1"]!.rezzed).toBe(false);
    expect(derezzed.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(badPublicity(derezzed)).toBe(0);
    expect(zone(derezzed, "kompromat-1")).toBe("removed-from-game");

    const declined = finished(declineDerez(s));
    expect(declined.cards["vanilla-1"]!.rezzed).toBe(true);
    expect(declined.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(badPublicity(declined)).toBe(1);
    expect(zone(declined, "kompromat-1")).toBe("removed-from-game");
  });

  it("Kompromat: control, when the run stays on HQ and succeeds the Corp may derez only Ice Wall (ruling 3; CR 1.16.11b)", () => {
    const { state: s, outcomes } = finish(
      breakWith(kompromatTwoServers(), "corroder-1"),
    );
    expect(outcomes).toEqual(["successful"]);
    expect(derezOptions(s)).toEqual(["ice-wall-1"]);
  });

  it("Kompromat: when the only ice on HQ is trashed during the encounter, the run goes on, succeeds, and gives the Corp 1 bad publicity with nothing to derez (ruling 4; CR 6.7.2, 1.16.11b)", () => {
    const { state: s, accessed, outcomes } = finish(kompromat("hq", true).s);
    expect(zone(s, "vanilla-1")).toBe("corp:archives");
    expect(outcomes).toEqual(["successful"]);
    expect(accessed).toHaveLength(1);
    expect(s.pendingChoice).toBeNull();
    expect(badPublicity(s)).toBe(1);
    expect(zone(s, "kompromat-1")).toBe("removed-from-game");
  });

  it("Kompromat: control, with that ice broken and not trashed the Corp may derez it to avoid the bad publicity (ruling 4; CR 1.16.11b)", () => {
    let s = finish(kompromat("hq", false).s).state;
    expect(derezOptions(s)).toEqual(["vanilla-1"]);
    s = finished(pick(s, /vanilla-1/));
    expect(s.cards["vanilla-1"]!.rezzed).toBe(false);
    expect(badPublicity(s)).toBe(0);
  });

  // --- Maintenance Access -----------------------------------------------

  const MELIES = "melies-u-only-the-brightest";

  /** The Corp sets Méliès U to the copy for `face`; it is the Runner's turn. */
  function melies(face: "hq" | "rd" | "archives"): GameState {
    let s = game({
      corpIdentity: MELIES,
      hq: ["pad-campaign"],
      grip: ["maintenance-access"],
    });
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, () => false);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pass(pick(s, new RegExp(`^melies-face:${face}$`)), atAction);
    expect(atAction(s)).toBe(true);
    expect(s.cards[s.corp.identityId]!.identityFlipped).toBeFalsy();
    return s;
  }

  /** The run is over or a choice is open: did the identity flip, and is it offering the Corp its look at R&D? */
  function meliesAnswer(s: GameState) {
    s = finish(s).state;
    return {
      flipped: s.cards[s.corp.identityId]!.identityFlipped === true,
      answers:
        s.pendingChoice?.chooser === "corp" &&
        s.pendingChoice.sourceId === s.corp.identityId &&
        offered(s, /trash/i),
    };
  }

  it("Maintenance Access: Méliès U flips for the successful run on HQ, and only the copy whose back side names HQ answers it (ruling 1; CR 2.18.1, 6.1.2d, 6.7.2)", () => {
    const answer = (face: "hq" | "rd" | "archives") => {
      let s = melies(face);
      const clicks = s.runner.clicks;
      s = playRun(s, "maintenance-access-1");
      expect(s.runner.clicks).toBe(clicks - 2);
      expect(attacked(s)).toBe("archives");
      return meliesAnswer(s);
    };
    expect(answer("hq")).toEqual({ flipped: true, answers: true });
    expect(answer("archives")).toEqual({ flipped: true, answers: false });
    expect(answer("rd")).toEqual({ flipped: true, answers: false });
  });

  it("Maintenance Access: control, an ordinary run on Archives is answered by the Archives copy and not by the HQ copy (ruling 1; CR 2.18.1)", () => {
    const answer = (face: "hq" | "archives") =>
      meliesAnswer(
        act(melies(face), { type: "basic_run", serverId: "archives" }),
      );
    expect(answer("archives")).toEqual({ flipped: true, answers: true });
    expect(answer("hq")).toEqual({ flipped: true, answers: false });
  });

  /** Manegarm Skunkworks is rezzed in the root of `root`. The Runner has 2 clicks and 6 credits. */
  function manegarm(root: "hq" | "archives"): GameState {
    let s = game({
      hq: ["manegarm-skunkworks", "pad-campaign"],
      grip: ["maintenance-access"],
    });
    s = corpInstall(s, "manegarm-skunkworks-1", { root });
    s = rez(s, "manegarm-skunkworks-1");
    s = runnerTurn(s, 4);
    for (let i = 0; i < 2; i++) s = act(s, { type: "basic_gain_credit" });
    s = pass(s, atAction);
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.credits).toBe(6);
    return s;
  }

  it("Maintenance Access: Manegarm Skunkworks in the root of HQ ends the run unless the Runner pays 5 credits, and in the root of Archives it does nothing (ruling 2; CR 6.1.2d, 6.9.4g)", () => {
    const s = pass(playRun(manegarm("hq"), "maintenance-access-1"));
    expect(s.runner.clicks).toBe(0);
    expect(attacked(s)).toBe("hq");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe("manegarm-skunkworks-1");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["pay-credits", "etr"]),
    );
    const paid = finish(pick(s, /^pay-credits$/));
    expect(paid.outcomes).toEqual(["successful"]);
    expect(paid.state.runner.credits).toBe(1);
    // Refusing ends the run at once.
    const answer = applyAction(s, { type: "choose_option", optionId: "etr" });
    if (!answer.ok) throw new Error(answer.error);
    expect(
      answer.events.flatMap((e) => (e.kind === "end_run" ? [e.outcome] : [])),
    ).toEqual(["unsuccessful"]);
    const refused = finish(answer.state);
    expect(refused.accessed).toEqual([]);
    expect(refused.state.runner.credits).toBe(6);

    const other = finish(playRun(manegarm("archives"), "maintenance-access-1"));
    expect(other.state.pendingChoice).toBeNull();
    expect(other.outcomes).toEqual(["successful"]);
    // HQ was breached (its one card in hand), and nothing was paid.
    expect(other.accessed).toEqual(["pad-campaign-1"]);
    expect(other.state.runner.credits).toBe(6);
  });

  it("Maintenance Access: control, an ordinary run on Archives does meet Manegarm Skunkworks in its root (ruling 2; CR 6.9.4g)", () => {
    const s = pass(
      act(manegarm("archives"), { type: "basic_run", serverId: "archives" }),
    );
    expect(attacked(s)).toBe("archives");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe("manegarm-skunkworks-1");
  });
});

describe("Event rulings, batch event-1: a card leaves play before its ability resolves (CR 1.12.2, 9.1.4)", () => {
  // --- Beta Build -------------------------------------------------------

  /** Vanilla protects HQ. Beta Build installs the program and its run on HQ has begun. */
  function betaBuild(program: string): GameState {
    let s = game({
      hq: ["vanilla", "hedge-fund"],
      grip: ["beta-build"],
      stack: ["sure-gamble", program],
    });
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    s = runnerTurn(s, 10);
    s = pick(playRun(s, "beta-build-1", "hq"), new RegExp(program));
    expect(zone(s, `${program}-1`)).toBe("runner:installed");
    // Play cost 3; the install is free.
    expect(s.runner.credits).toBe(7);
    return s;
  }

  it("Beta Build: moving Nanuq to the top of the stack uninstalls it, so Nanuq is then removed from the game (ruling 1; CR 8.5.1b, 9.1.8g)", () => {
    // Vanilla stays unrezzed.
    const s = finished(betaBuild("nanuq"));
    expect(zone(s, "nanuq-1")).toBe("removed-from-game");
    expect(s.removedFromGame).toContain("nanuq-1");
    expect(s.runner.deck).not.toContain("nanuq-1");
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toEqual(["beta-build-1"]);
  });

  it("Beta Build: control, Corroder stays on top of the stack (ruling 1)", () => {
    const s = finished(betaBuild("corroder"));
    expect(s.runner.deck[0]).toBe("corroder-1");
  });

  /** Mayfly has broken Vanilla, the run has ended, and the Runner orders the two abilities. */
  function mayflyBroke(): GameState {
    let s = rezOnApproach(betaBuild("mayfly"), "vanilla-1");
    s = finish(breakWith(s, "mayfly-1")).state;
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(zone(s, "mayfly-1")).toBe("runner:installed");
    expect(offered(s, /Beta Build/)).toBe(true);
    expect(offered(s, /Mayfly/)).toBe(true);
    return s;
  }

  it.skip("Beta Build: resolved before Mayfly's trash, it puts Mayfly on top of the stack and it stays there; resolved after, Mayfly stays in the heap (ruling 2; filed, area 11, CR 9.2.8d: Mayfly is trashed first, with no order offered)", () => {
    const first = finished(pick(mayflyBroke(), /Beta Build/));
    expect(first.runner.deck[0]).toBe("mayfly-1");
    expect(zone(first, "mayfly-1")).toBe("runner:stack");
    const second = finished(pick(mayflyBroke(), /Mayfly/));
    expect(zone(second, "mayfly-1")).toBe("runner:heap");
    expect(second.runner.deck).not.toContain("mayfly-1");
  });

  it("Beta Build: control, with Mayfly not used to break there is no order to choose and it goes to the top of the stack (ruling 2; CR 9.1.4)", () => {
    const s = finished(rezOnApproach(betaBuild("mayfly"), "vanilla-1"));
    expect(s.runner.deck[0]).toBe("mayfly-1");
  });
});

describe("Event rulings, batch event-1: who chooses, and from where (CR 1.14.5, 1.15.2c, 8.6.5)", () => {
  // --- Burner -----------------------------------------------------------

  /** Burner's run on HQ (Hedge Fund, PAD Campaign, Ice Wall) succeeded and the cards are revealed. */
  function burner(): GameState {
    const s = finish(
      playRun(
        runnerTurn(
          game({
            hq: ["hedge-fund", "pad-campaign", "ice-wall"],
            grip: ["burner"],
          }),
          10,
        ),
        "burner-1",
      ),
    ).state;
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe("burner-1");
    return s;
  }

  /** The Runner sends two cards to R&D, answering each choice; the Corp is asked nothing. */
  function send(s: GameState, ...picks: string[]): GameState {
    for (const id of picks) {
      expect(s.pendingChoice?.chooser).toBe("runner");
      s = pick(s, new RegExp(`^${id}$`));
    }
    return s;
  }

  it("Burner: with both cards added to the top of R&D, the Runner decides which of them is on top (ruling 1; CR 1.14.5, 4.2.3)", () => {
    const tops = [
      ["top:hedge-fund-1", "top:pad-campaign-1"],
      ["top:pad-campaign-1", "top:hedge-fund-1"],
    ].map((picks) => {
      const s = finished(send(burner(), ...picks));
      expect(s.corp.hand).toEqual(["ice-wall-1"]);
      return s.corp.deck.slice(0, 2);
    });
    // The two answers give the two orders, whichever end of the pair the
    // first card picked goes to.
    expect(tops.map((t) => anyOrder(t))).toEqual([
      ["hedge-fund-1", "pad-campaign-1"],
      ["hedge-fund-1", "pad-campaign-1"],
    ]);
    expect(tops[0]).toEqual([...tops[1]!].reverse());
  });

  it("Burner: the Runner may add both cards to the top, both to the bottom, or one to each; the third stays in HQ and HQ is not breached (ruling 2; CR 1.14.5)", () => {
    const split = (...picks: string[]) => {
      const before = burner();
      const deck = before.corp.deck;
      const run = finish(send(before, ...picks));
      const s = run.state;
      expect(s.pendingChoice).toBeNull();
      expect(run.accessed).toEqual([]);
      expect(s.corp.hand).toEqual(["ice-wall-1"]);
      expect(s.corp.deck).toHaveLength(deck.length + 2);
      return { deck, after: s.corp.deck };
    };
    const pair = ["hedge-fund-1", "pad-campaign-1"];

    const top = split("top:hedge-fund-1", "top:pad-campaign-1");
    expect(anyOrder(top.after.slice(0, 2))).toEqual(pair);
    expect(top.after.slice(2)).toEqual(top.deck);

    const bottom = split("bottom:hedge-fund-1", "bottom:pad-campaign-1");
    expect(anyOrder(bottom.after.slice(-2))).toEqual(pair);
    expect(bottom.after.slice(0, -2)).toEqual(bottom.deck);

    const both = split("top:hedge-fund-1", "bottom:pad-campaign-1");
    expect(both.after).toEqual([
      "hedge-fund-1",
      ...both.deck,
      "pad-campaign-1",
    ]);
  });

  it("Burner: control, when the run on HQ is unsuccessful no card leaves HQ (ruling 2; CR 6.7.2)", () => {
    let s = game({
      hq: ["vanilla", "hedge-fund", "pad-campaign", "ice-wall"],
      grip: ["burner"],
    });
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    s = playRun(runnerTurn(s, 10), "burner-1");
    const { hand, deck } = s.corp;
    s = finished(rezOnApproach(s, "vanilla-1"));
    expect(s.corp.hand).toEqual(hand);
    expect(s.corp.deck).toEqual(deck);
  });

  // --- Charm Offensive --------------------------------------------------

  /**
   * One copy of `card` is installed (Ice Wall protecting HQ, PAD Campaign in
   * a remote) and rezzed if `rezzed`; the other is the last card of a hand of
   * 6 and is discarded to Archives at the end of the Corp's turn.
   */
  function charmBoard(
    card: "ice-wall" | "pad-campaign",
    rezzed: boolean,
    credits: number,
  ): GameState {
    let s = game({
      hq: [card, ...Array(5).fill("hedge-fund"), card],
      grip: ["charm-offensive"],
    });
    const isIce = card === "ice-wall";
    s = corpInstall(s, `${card}-1`, isIce ? { ice: "hq" } : "new");
    if (rezzed && !isIce) s = rez(s, `${card}-1`);
    s = runnerTurn(s, credits);
    expect(s.corp.discardPile).toEqual([`${card}-2`]);
    if (isIce) {
      s = act(s, { type: "basic_run", serverId: "hq" });
      s = rezzed
        ? finished(rezOnApproach(s, `${card}-1`))
        : pass(s, (x) => listed(x, (a) => a.type === "jack_out"));
      if (!rezzed) {
        s = finished(
          take(
            s,
            find(s, (a) => a.type === "jack_out"),
          ),
        );
      }
    }
    expect(s.cards[`${card}-1`]!.rezzed).toBe(rezzed);
    return s;
  }

  it("Charm Offensive: a rezzed Ice Wall protecting HQ may be trashed after the copy in Archives was accessed (ruling 1; CR 1.15.2c)", () => {
    const run = finish(
      playRun(charmBoard("ice-wall", true, 0), "charm-offensive-1"),
    );
    expect(run.accessed).toEqual(["ice-wall-2"]);
    expect(run.state.pendingChoice?.chooser).toBe("runner");
    const s = finished(pick(run.state, /ice-wall-1/));
    expect(zone(s, "ice-wall-1")).toBe("corp:archives");
    expect(s.servers.hq!.ice).toEqual([]);
  });

  it("Charm Offensive: control, an unrezzed Ice Wall cannot be chosen (ruling 1; CR 1.15.2c)", () => {
    const run = finish(
      playRun(charmBoard("ice-wall", false, 0), "charm-offensive-1"),
    );
    expect(run.accessed).toEqual(["ice-wall-2"]);
    expect(offered(run.state, /ice-wall-1/)).toBe(false);
    expect(zone(run.state, "ice-wall-1")).toBe("server:hq:ice");
  });

  it("Charm Offensive: it trashes a rezzed PAD Campaign with 0 credits, without paying the trash cost (ruling 2; CR 1.19.1, 1.19.2, 7.1.5)", () => {
    const run = finish(
      playRun(charmBoard("pad-campaign", true, 0), "charm-offensive-1"),
    );
    expect(run.accessed).toEqual(["pad-campaign-2"]);
    const s = finished(pick(run.state, /pad-campaign-1/));
    expect(zone(s, "pad-campaign-1")).toBe("corp:archives");
    expect(s.runner.credits).toBe(0);
  });

  it("Charm Offensive: control, trashing PAD Campaign by accessing it in its server costs 4 credits (ruling 2; CR 7.1.5)", () => {
    const trash = (a: Action) => a.type === "trash_accessed";
    const access = (credits: number) => {
      const s = charmBoard("pad-campaign", true, credits);
      return accessNext(
        act(s, {
          type: "basic_run",
          serverId: serverOf(s, "pad-campaign-1"),
        }),
      );
    };
    expect(listed(access(3), trash)).toBe(false);
    let s = access(4);
    s = take(s, find(s, trash));
    expect(s.runner.credits).toBe(0);
    expect(zone(s, "pad-campaign-1")).toBe("corp:archives");
  });

  // --- Katorga Breakout -------------------------------------------------

  /** The Runner has played `first`, then Katorga Breakout on HQ, and its ability is resolving. */
  function katorga(...first: string[]): GameState {
    let s = game({
      hq: ["hedge-fund"],
      grip: [...first, "katorga-breakout"],
    });
    s = runnerTurn(s, 5);
    for (const id of first) {
      s = pass(s, atAction);
      s = act(s, { type: "play_event", cardId: `${id}-1` });
    }
    s = playRun(s, "katorga-breakout-1", "hq");
    return eventFirst(s, "Katorga Breakout");
  }

  it("Katorga Breakout: it is not in the heap yet when it resolves, so Sure Gamble is the only card it can add, and it goes to the heap afterwards (ruling 1; CR 8.6.5, 8.6.7g)", () => {
    let s = katorga("sure-gamble");
    // With one card to add, the engine need not ask.
    if (s.pendingChoice) {
      expect(offered(s, /katorga-breakout/)).toBe(false);
      s = pick(s, /sure-gamble-1/);
    }
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    expect(s.runner.discardPile).toEqual([]);
    s = finished(s);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    expect(s.runner.discardPile).toEqual(["katorga-breakout-1"]);

    // With two cards in the heap the Runner is asked, and it is not listed.
    s = katorga("sure-gamble", "easy-mark");
    expect(offered(s, /sure-gamble-1/)).toBe(true);
    expect(offered(s, /easy-mark-1/)).toBe(true);
    expect(offered(s, /katorga-breakout/)).toBe(false);
  });

  it("Katorga Breakout: it may be played with an empty heap: the run succeeds, HQ is breached and no card is added to the grip (ruling 2; CR 1.2.4)", () => {
    const s = playRun(
      runnerTurn(game({ hq: ["hedge-fund"], grip: ["katorga-breakout"] }), 5),
      "katorga-breakout-1",
      "hq",
    );
    const run = finish(s);
    expect(run.state.pendingChoice).toBeNull();
    expect(run.outcomes).toEqual(["successful"]);
    expect(run.accessed).toEqual(["hedge-fund-1"]);
    expect(run.state.runner.hand).toEqual([]);
    expect(run.state.runner.discardPile).toEqual(["katorga-breakout-1"]);
  });

  it("Katorga Breakout: control, a first copy already in the heap can be chosen by the second copy (rulings 1, 2; CR 8.6.7g)", () => {
    let s = game({
      hq: ["hedge-fund"],
      grip: ["katorga-breakout", "katorga-breakout"],
    });
    s = playRun(runnerTurn(s, 10), "katorga-breakout-1", "hq");
    s = finished(eventFirst(s, "Katorga Breakout"));
    expect(s.runner.discardPile).toEqual(["katorga-breakout-1"]);
    s = eventFirst(playRun(s, "katorga-breakout-2", "hq"), "Katorga Breakout");
    if (s.pendingChoice) s = pick(s, /katorga-breakout-1/);
    s = finished(s);
    expect(s.runner.hand).toEqual(["katorga-breakout-1"]);
    expect(s.runner.discardPile).toEqual(["katorga-breakout-2"]);
  });

  // --- Meeting of Minds -------------------------------------------------

  /** The Class Act is in the grip, Kati Jones in the stack, and Meeting of Minds names `subtype`. */
  function meeting(subtype: "connection" | "virtual"): GameState {
    let s = game({
      hq: ["hedge-fund"],
      grip: ["meeting-of-minds", "the-class-act"],
      stack: ["kati-jones"],
    });
    s = pass(playRun(runnerTurn(s, 4), "meeting-of-minds-1"));
    expect(s.runner.credits).toBe(0);
    return pass(pick(pick(s, new RegExp(`^${subtype}$`)), /^search$/));
  }

  it("Meeting of Minds: the resource it finds is in the grip in time to be revealed too, so with one more connection the Runner gains 2 credits (ruling 1; CR 8.6.7f, 9.1.2)", () => {
    let s = pass(pick(meeting("connection"), /kati-jones-1/));
    expect(zone(s, "kati-jones-1")).toBe("runner:grip");
    s = pass(pick(s, /kati-jones-1/));
    s = pass(pick(s, /the-class-act-1/));
    if (s.pendingChoice) s = pick(s, /done/);
    s = pass(s, atAction);
    expect(atAction(s)).toBe(true);
    expect(s.runner.credits).toBe(2);
    expect(anyOrder(s.runner.hand)).toEqual([
      "kati-jones-1",
      "the-class-act-1",
    ]);
  });

  it("Meeting of Minds: control, naming virtual finds neither card and gains no credits (ruling 1; CR 8.6.7f)", () => {
    let s = meeting("virtual");
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      expect(offered(s, /kati-jones|the-class-act/)).toBe(false);
      s = pass(pick(s, /done|decline|none|nothing/i), atAction);
    }
    s = pass(s, atAction);
    expect(atAction(s)).toBe(true);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.hand).toEqual(["the-class-act-1"]);
    expect(zone(s, "kati-jones-1")).toBe("runner:stack");
  });
});

describe("Event rulings, batch event-1: accesses and access abilities (CR 7.1.4, 7.3.5b)", () => {
  // --- Divide and Conquer -----------------------------------------------

  /** The cards accessed so far from HQ and from R&D. */
  const from = (s: GameState, accessed: readonly string[]) => ({
    hq: accessed.filter((id) => zone(s, id) === "corp:hq").length,
    rd: accessed.filter((id) => zone(s, id) === "corp:rd").length,
  });

  /** Mercury has played Divide and Conquer; Vanilla protects Archives if `ice`. */
  function mercury(ice: boolean): GameState {
    let s = game({
      runnerIdentity: "mercury-chrome-libertador",
      hq: ["vanilla", "hedge-fund", "pad-campaign", "ice-wall"],
      grip: ["divide-and-conquer", "corroder"],
    });
    if (ice) s = corpInstall(s, "vanilla-1", { ice: "archives" });
    s = runnerTurn(s, 10, "corroder-1");
    return playRun(s, "divide-and-conquer-1");
  }

  const MERCURY = "mercury-chrome-libertador-1";

  it("Divide and Conquer: Mercury may access an additional card from HQ or from R&D, but not from both (ruling 3; CR 9.3.6g, 9.1.6b, 7.3.5b)", () => {
    const atHq = finish(mercury(false));
    expect(atHq.accessed).toEqual([]);
    expect(atHq.state.pendingChoice?.sourceId).toBe(MERCURY);

    // Used for HQ: not offered again for R&D.
    const used = finish(pick(atHq.state, /^mercury-bonus$/));
    expect(used.state.pendingChoice).toBeNull();
    expect(from(used.state, used.accessed)).toEqual({ hq: 2, rd: 1 });

    // Declined for HQ: offered for R&D.
    const declined = finish(pick(atHq.state, /^decline$/));
    expect(from(declined.state, declined.accessed)).toEqual({ hq: 1, rd: 0 });
    expect(declined.state.pendingChoice?.sourceId).toBe(MERCURY);
    const later = finish(pick(declined.state, /^mercury-bonus$/));
    expect(later.state.pendingChoice).toBeNull();
    expect(from(later.state, later.accessed)).toEqual({ hq: 0, rd: 2 });
  });

  it("Divide and Conquer: control, after breaking a subroutine during the run Mercury offers no additional access for either breach (ruling 3; CR 7.3.5b)", () => {
    const run = finish(
      breakWith(rezOnApproach(mercury(true), "vanilla-1"), "corroder-1"),
    );
    expect(run.state.pendingChoice).toBeNull();
    expect(from(run.state, run.accessed)).toEqual({ hq: 1, rd: 1 });
  });

  /** Eru Ayase-Pessoa is installed, and Vulnerability Audit (3 points) stolen if `threat`. */
  function eru(threat: boolean): { hq: number; rd: number } {
    let s = game({
      hq: ["vulnerability-audit", "hedge-fund", "pad-campaign", "ice-wall"],
      grip: ["divide-and-conquer", "eru-ayase-pessoa"],
    });
    s = corpInstall(s, "vulnerability-audit-1", "new");
    s = runnerTurn(s, 10, "eru-ayase-pessoa-1");
    s = accessNext(
      act(s, {
        type: "basic_run",
        serverId: threat ? serverOf(s, "vulnerability-audit-1") : "hq",
      }),
    );
    if (threat) {
      s = take(s, { type: "steal_agenda", cardId: "vulnerability-audit-1" });
    }
    s = finished(s);
    expect(s.runner.scoreArea).toEqual(threat ? ["vulnerability-audit-1"] : []);
    const run = finish(playRun(s, "divide-and-conquer-1"));
    expect(run.state.pendingChoice).toBeNull();
    return from(run.state, run.accessed);
  }

  it("Divide and Conquer: at threat 3 Eru Ayase-Pessoa adds no access to the HQ breach (ruling 4; outdated: CR 1.2.1, Eru's printed ability names only a breach of R&D)", () => {
    expect(eru(true).hq).toBe(1);
  });

  it.skip("Divide and Conquer: at threat 3 Eru Ayase-Pessoa adds an access to the R&D breach, which is still during the run on Archives (ruling 4; filed, cut C, CR 1.2.1: Eru's Threat 3 ability adds no access, not even on her own run)", () => {
    expect(eru(true)).toEqual({ hq: 1, rd: 2 });
  });

  it("Divide and Conquer: control, below threat 3 Eru Ayase-Pessoa adds no access to either breach (ruling 4; CR 7.3.5b)", () => {
    expect(eru(false)).toEqual({ hq: 1, rd: 1 });
  });

  // --- Eye for an Eye ---------------------------------------------------

  /** Eye for an Eye's run on HQ succeeded and gave its tag; the Runner accesses the first card. */
  function eyeAccess(hq: string[], grip: string[]): GameState {
    let s = runnerTurn(game({ hq, grip: ["eye-for-an-eye", ...grip] }), 10);
    s = playRun(s, "eye-for-an-eye-1");
    expect(s.runner.tags).toBe(0);
    s = eventFirst(s, "Eye for an Eye");
    expect(s.runner.tags).toBe(1);
    // Play cost 1.
    expect(s.runner.credits).toBe(9);
    return accessNext(s);
  }

  /** Eye for an Eye's access ability, however the Runner is offered it. */
  const eyeTrash = (a: Action) =>
    ability("eye-for-an-eye-1")(a) || a.type === "access_trash_from_grip";

  /** Use it, trashing `gripCard`. */
  function useEye(s: GameState, gripCard: string): GameState {
    s = take(s, find(s, eyeTrash));
    if (s.pendingChoice) s = pick(s, new RegExp(gripCard));
    expect(s.runner.discardPile).toContain(gripCard);
    return s;
  }

  it("Eye for an Eye: its access ability trashes Hedge Fund, which has no trash cost, for 1 card from the grip (ruling 1; CR 9.3.6b, 7.1.4)", () => {
    let s = eyeAccess(["hedge-fund"], ["sure-gamble", "corroder"]);
    s = finished(useEye(s, "corroder-1"));
    expect(zone(s, "hedge-fund-1")).toBe("corp:archives");
    expect(s.corp.hand).toEqual([]);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    expect(anyOrder(s.runner.discardPile)).toEqual([
      "corroder-1",
      "eye-for-an-eye-1",
    ]);
    expect(s.runner.credits).toBe(9);
  });

  it("Eye for an Eye: control, with no card in the grip the ability cannot be used and Hedge Fund stays in HQ (ruling 1; CR 7.1.4)", () => {
    let s = eyeAccess(["hedge-fund"], []);
    expect(listed(s, eyeTrash)).toBe(false);
    s = finished(s);
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
  });

  it("Eye for an Eye: its access ability can be used on each of the 2 cards accessed in HQ, trashing 1 card from the grip each time (ruling 2; CR 7.1.4, 7.3.4)", () => {
    let s = eyeAccess(
      ["hedge-fund", "ice-wall"],
      ["sure-gamble", "corroder", "mayfly"],
    );
    s = useEye(s, "corroder-1");
    s = useEye(accessNext(s), "mayfly-1");
    s = finished(s);
    expect(s.corp.hand).toEqual([]);
    expect(anyOrder(s.corp.discardPile)).toEqual([
      "hedge-fund-1",
      "ice-wall-1",
    ]);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
  });

  it("Eye for an Eye: control, with 1 card in the grip only 1 of the 2 accessed cards can be trashed (ruling 2; CR 7.1.4)", () => {
    let s = eyeAccess(["hedge-fund", "ice-wall"], ["corroder"]);
    s = accessNext(useEye(s, "corroder-1"));
    expect(listed(s, eyeTrash)).toBe(false);
    s = finished(s);
    expect(s.corp.hand).toHaveLength(1);
    expect(s.corp.discardPile).toHaveLength(1);
  });
});

describe("Event rulings, batch event-1: other abilities resolve between two instructions (CR 9.1.2a, 9.11.3, 9.11.4b)", () => {
  // --- Illumination -----------------------------------------------------

  /** Illumination's run on R&D succeeded and the first install is offered. */
  function illumination(
    grip: string[],
    credits: number,
    stack: string[] = [],
  ): GameState {
    let s = game({
      hq: ["hedge-fund"],
      grip: ["illumination", ...grip],
      stack,
    });
    s = playRun(runnerTurn(s, credits), "illumination-1");
    s = eventFirst(s, "Illumination");
    expect(s.pendingChoice?.sourceId).toBe("illumination-1");
    expect(s.runner.credits).toBe(credits);
    return s;
  }

  /** LilyPAD (4) and Corroder (2) are installed for 1 less each; LilyPAD offers its draw. */
  function lilypadDraw(): GameState {
    let s = illumination(["lilypad", "corroder"], 10, ["telework-contract"]);
    s = pass(pick(s, /lilypad-1/));
    expect(zone(s, "lilypad-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(7);
    s = pass(pick(s, /corroder-1/));
    expect(zone(s, "corroder-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(6);
    expect(s.pendingChoice?.sourceId).toBe("lilypad-1");
    return s;
  }

  it("Illumination: LilyPAD costs 3 and Corroder 1, and LilyPAD's draw resolves before R&D is breached (ruling 1; CR 8.5.5, 9.11.4b, 9.1.2a)", () => {
    const s = pass(pick(lilypadDraw(), /draw/i));
    expect(zone(s, "telework-contract-1")).toBe("runner:grip");
    expect(s.runner.credits).toBe(6);
  });

  it.skip("Illumination: a card drawn with LilyPAD after the second install can be the third card installed, for 0 credits, and then R&D is breached (ruling 1; filed, area 11, CR 9.1.2a: once LilyPAD's choice interrupts it, the third install is not offered)", () => {
    let s = pass(pick(lilypadDraw(), /draw/i));
    expect(s.pendingChoice?.sourceId).toBe("illumination-1");
    s = pick(s, /telework-contract-1/);
    const run = finish(s);
    s = run.state;
    expect(zone(s, "telework-contract-1")).toBe("runner:installed");
    // Its install cost of 1 is 0 after the discount.
    expect(s.runner.credits).toBe(6);
    // No fourth install, and R&D is breached.
    expect(s.pendingChoice).toBeNull();
    expect(run.accessed).toHaveLength(1);
    expect(zone(s, run.accessed[0]!)).toBe("corp:rd");
  });

  it("Illumination: control, with the draw declined Telework Contract stays in the stack and cannot be installed (ruling 1; CR 9.1.2a)", () => {
    let s = pass(pick(lilypadDraw(), /decline/i));
    expect(offered(s, /telework/)).toBe(false);
    if (s.pendingChoice) s = pick(s, /decline|done|none|stop/i);
    s = finished(s);
    expect(s.runner.deck[0]).toBe("telework-contract-1");
  });

  /** With 1 credit, Open Market (2) is installed first for 1. */
  function openMarket(): GameState {
    const s = pass(
      pick(
        illumination(
          ["open-market", "kati-jones", "the-class-act", "corroder"],
          1,
        ),
        /open-market-1/,
      ),
    );
    expect(zone(s, "open-market-1")).toBe("runner:installed");
    expect(s.runner.credits).toBe(0);
    expect(s.cards["open-market-1"]!.hostedCredits).toBe(6);
    return s;
  }

  it("Illumination: Open Market is loaded before the next install, so its credits pay for Kati Jones and then The Class Act (ruling 2; CR 8.5.5, 9.1.2a, 1.10.4b)", () => {
    let s = pass(pick(openMarket(), /kati-jones-1/));
    expect(zone(s, "kati-jones-1")).toBe("runner:installed");
    expect(s.cards["open-market-1"]!.hostedCredits).toBe(5);
    s = finished(pick(s, /the-class-act-1/));
    expect(zone(s, "the-class-act-1")).toBe("runner:installed");
    expect(s.cards["open-market-1"]!.hostedCredits).toBe(2);
    expect(s.runner.credits).toBe(0);
  });

  it("Illumination: control, Open Market's credits cannot pay for Corroder, neither a connection nor a job (ruling 2; CR 1.10.4b)", () => {
    const s = openMarket();
    expect(offered(s, /kati-jones-1/)).toBe(true);
    expect(offered(s, /corroder-1/)).toBe(false);
  });

  // --- Joy Ride ---------------------------------------------------------

  /** Joy Ride has been played on R&D, with Vanilla protecting it if `ice`. */
  function joyRide(ice: boolean): GameState {
    let s = game({ hq: ["vanilla", "hedge-fund"], grip: ["joy-ride"] });
    if (ice) s = corpInstall(s, "vanilla-1", { ice: "rd" });
    s = playRun(runnerTurn(s, 5), "joy-ride-1");
    expect(s.runner.hand).toEqual([]);
    return s;
  }

  it("Joy Ride: the Runner draws 5 cards and then still breaches R&D, accessing its top card (ruling 1; CR 6.9.5b, 6.7.5)", () => {
    let s = joyRide(false);
    const { deck } = s.runner;
    s = eventFirst(s, "Joy Ride");
    // Drawn before the first access.
    expect(anyOrder(s.runner.hand)).toEqual(anyOrder(deck.slice(0, 5)));
    const run = finish(s);
    expect(run.accessed).toEqual([s.corp.deck[0]]);
    expect(run.state.runner.hand).toHaveLength(5);
  });

  it("Joy Ride: control, when Vanilla ends the run the Runner draws nothing and accesses nothing (ruling 1; CR 6.7.2)", () => {
    const run = finish(rezOnApproach(joyRide(true), "vanilla-1"));
    expect(run.outcomes).toEqual(["unsuccessful"]);
    expect(run.accessed).toEqual([]);
    expect(run.state.runner.hand).toEqual([]);
  });

  // --- Labor Rights -----------------------------------------------------

  /** Easy Mark is in the heap and the Runner has played Labor Rights onto `stack`. */
  function laborRights(stack: string[]): GameState {
    let s = game({
      hq: ["hedge-fund"],
      grip: ["easy-mark", "labor-rights"],
      stack,
    });
    s = act(runnerTurn(s, 0), { type: "play_event", cardId: "easy-mark-1" });
    s = pass(playRun(s, "labor-rights-1"));
    expect(s.runner.credits).toBe(3);
    return s;
  }

  const TOP3 = ["strike-fund", "sure-gamble", "corroder", "mayfly"];

  /** The Runner shuffles in the named cards, one choice each. */
  function shuffleIn(s: GameState, ids: string[]): GameState {
    for (const id of ids) s = pick(s, new RegExp(id));
    return pass(s, atAction);
  }

  it.skip("Labor Rights: its 3 cards are trashed together, before Strike Fund offers its credits (ruling 1; filed, area 11, CR 9.11.3: Strike Fund's ability opens after the first card is trashed)", () => {
    const s = laborRights(TOP3);
    expect(s.pendingChoice?.sourceId).toBe("strike-fund-1");
    expect(anyOrder(s.runner.discardPile)).toEqual([
      "corroder-1",
      "easy-mark-1",
      "strike-fund-1",
      "sure-gamble-1",
    ]);
  });

  it("Labor Rights: the Runner may gain 2 credits from the trashed Strike Fund before shuffling, then may shuffle that Strike Fund into the stack and draws 1 card (ruling 1; CR 9.11.3, 9.1.2a)", () => {
    let s = laborRights(TOP3);
    expect(s.pendingChoice?.sourceId).toBe("strike-fund-1");
    s = pass(pick(s, /gain/i));
    expect(s.runner.credits).toBe(5);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.runner.hand).toEqual([]);
    for (const id of ["strike-fund-1", "sure-gamble-1", "corroder-1"]) {
      expect(offered(s, new RegExp(id))).toBe(true);
    }
    const stack = s.runner.deck.length;
    s = shuffleIn(s, ["strike-fund-1", "sure-gamble-1", "corroder-1"]);
    expect(atAction(s)).toBe(true);
    // 3 cards in, 1 drawn.
    expect(s.runner.deck).toHaveLength(stack + 2);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.discardPile).toContain("easy-mark-1");
    for (const id of ["strike-fund-1", "sure-gamble-1", "corroder-1"]) {
      expect([...s.runner.deck, ...s.runner.hand]).toContain(id);
    }
  });

  it.skip("Labor Rights: it is removed from the game once it has resolved (ruling 1; filed, area 11, CR 1.2.1: it is trashed instead)", () => {
    let s = pass(pick(laborRights(TOP3), /gain/i));
    s = shuffleIn(s, ["strike-fund-1", "sure-gamble-1", "corroder-1"]);
    expect(zone(s, "labor-rights-1")).toBe("removed-from-game");
    expect(s.runner.discardPile).toEqual(["easy-mark-1"]);
  });

  it("Labor Rights: control, Strike Fund fourth from the top is not trashed and gives no credits (ruling 1; CR 9.11.3)", () => {
    let s = laborRights(["sure-gamble", "corroder", "mayfly", "strike-fund"]);
    expect(s.pendingChoice?.sourceId).toBe("labor-rights-1");
    expect(offered(s, /strike-fund/)).toBe(false);
    s = shuffleIn(s, ["sure-gamble-1", "corroder-1", "mayfly-1"]);
    expect(s.runner.credits).toBe(3);
    expect(s.runner.discardPile).not.toContain("strike-fund-1");
  });
});
