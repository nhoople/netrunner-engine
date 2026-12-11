/**
 * The cards a breach can still access are read as the breach goes, not
 * fixed when it starts (CR 7.3.4a, 7.3.5, 7.4.6a, 7.4.6b, 1.12.1).
 *
 * Every card enters the breach by a printed card played as printed: the
 * Runner accesses Ganked! in the root of the breached server, the Corp
 * trashes it and the Runner encounters Drafter, whose first subroutine adds
 * a card from Archives to HQ and whose second installs a card from HQ or
 * Archives (CR 10.3.1j's example plays the same two cards).
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  legalActions,
  seedRng,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

/** Apply a listed action, throwing when the engine refuses it. */
function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

/** The ids of the cards the Runner may access now, as listed actions. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/**
 * Walk the run in progress to the breach's first access choice: every
 * window passed, the Runner does not jack out, Drafter is rezzed when it is
 * approached, and the Corp declines both of its "you may" subroutines.
 */
function walkToBreach(s: GameState): GameState {
  for (let i = 0; i < 100; i++) {
    if (s.run?.breaching && accessOffers(s).length > 0 && !s.pendingChoice) {
      return s;
    }
    if (!s.run) throw new Error("walkToBreach: the run ended");
    const choice = s.pendingChoice;
    if (choice) {
      const ids = choice.options.map((o) => o.id);
      const pick =
        ids.find((id) => id === "decline") ??
        ids.find((id) => id === "choose-cards-done") ??
        (ids.length === 1 && ids[0] === "breach" ? "breach" : undefined);
      if (!pick) {
        throw new Error(`walkToBreach: choice ${ids.join(", ")}`);
      }
      s = step(s, { type: "choose_option", optionId: pick });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === "drafter-1") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `walkToBreach: stuck at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
  }
  throw new Error("walkToBreach: no breach");
}

/** Answer the open choice with the option whose id is `id`. */
function choose(s: GameState, id: string): GameState {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  if (!ids.includes(id)) {
    throw new Error(
      `choose: no option ${id} at ${s.timingKey} (${ids.join(", ")})`,
    );
  }
  return step(s, { type: "choose_option", optionId: id });
}

/**
 * Pass priority windows (the encounter's paid ability window) until a
 * choice opens or `until` holds.
 */
function passUntil(s: GameState, until: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 50; i++) {
    if (until(s) || s.pendingChoice) return s;
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) return s;
    s = step(s, pass);
  }
  throw new Error("passUntil: no stop");
}

/**
 * The Runner accesses Ganked!; the Corp trashes it to make the Runner
 * encounter Drafter, and the Runner passes the encounter's paid ability
 * window, so Drafter's first subroutine asks the Corp.
 */
function gankedIntoDrafter(s: GameState): GameState {
  s = step(s, { type: "access_card", cardId: "ganked-1" });
  s = choose(s, "trash-encounter");
  // Drafter is the only rezzed ice protecting this server: the engine may
  // ask which ice, with it as the only option.
  if (s.pendingChoice?.options.some((o) => o.id.includes("drafter-1"))) {
    s = choose(
      s,
      s.pendingChoice.options.find((o) => o.id.includes("drafter-1"))!.id,
    );
  }
  return passUntil(s, () => false);
}

/** The option of the open choice that names `cardId`. */
function optionNaming(s: GameState, cardId: string): string {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey} (${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")})`,
    );
  }
  return option.id;
}

/**
 * The cards a random access from HQ draws across `seeds` seeded streams
 * (a host seeds a match with `seedRng`): the cards it can draw.
 */
function randomDraws(s: GameState, seeds = 24): Set<string> {
  const drawn = new Set<string>();
  for (let seed = 1; seed <= seeds; seed++) {
    const copy = structuredClone(s);
    seedRng(copy, seed * 7919);
    const result = applyAction(copy, {
      type: "access_card",
      cardId: HQ_RANDOM_CANDIDATE,
    });
    if (!result.ok) throw new Error(`random access refused: ${result.error}`);
    if (result.accessedCardId) drawn.add(result.accessedCardId);
  }
  return drawn;
}

/**
 * Corp turn 1: Drafter protecting HQ, Ganked! in the root of HQ, Hedge
 * Fund played (so it is in Archives); HQ then holds only `hqAtBreach`.
 * Runner turn 1: the Runner installs `rig` and runs HQ.
 */
function hqRunWithDrafter(
  hqAtBreach: readonly string[],
  rig: readonly string[] = [],
  events: readonly string[] = [],
): GameState {
  let s = newGame({
    hq: ["drafter", "ganked", "hedge-fund", ...hqAtBreach],
    grip: [...events, ...rig],
  });
  const own = (defId: string) => `${defId}-1`;
  setZone(s, "corp:hq", [
    "drafter-1",
    "ganked-1",
    "hedge-fund-1",
    ...hqAtBreach.map(own),
  ]);
  s = corpInstall(s, "drafter-1", { ice: "hq" });
  s = corpInstall(s, "ganked-1", { root: "hq" });
  s = play(s, "hedge-fund-1");
  s = endTurn(s);
  for (const card of events) s = play(s, own(card));
  for (const card of rig) s = runnerInstall(s, own(card));
  s = act(s, { type: "basic_run", serverId: "hq" });
  return walkToBreach(s);
}

describe("a card entering HQ during a breach of HQ (CR 7.4.6b, 7.3.4a)", () => {
  it("can be the random card of a later access while the random access limit is not reached (CR 7.4.6b)", () => {
    let s = hqRunWithDrafter(["pad-campaign"]);
    expect(s.corp.hand).toEqual(["pad-campaign-1"]);
    expect(s.corp.discardPile).toContain("hedge-fund-1");

    // Ganked! first: the random access from HQ is still to come.
    s = gankedIntoDrafter(s);
    s = choose(s, "take");
    s = choose(s, optionNaming(s, "hedge-fund-1"));
    expect(s.corp.hand).toContain("hedge-fund-1");
    // Drafter's second subroutine: the Corp installs nothing.
    s = passUntil(s, () => false);
    if (s.pendingChoice?.sourceId === "drafter-1") {
      s = choose(
        s,
        s.pendingChoice.options.some((o) => o.id === "decline")
          ? "decline"
          : "choose-cards-done",
      );
    }
    s = passUntil(s, (x) => accessOffers(x).length > 0);

    expect(accessOffers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    expect([...randomDraws(s)].sort()).toEqual(
      ["hedge-fund-1", "pad-campaign-1"].sort(),
    );
  });

  it("control: a card entering HQ once the random access limit is reached is not a candidate (CR 7.4.6b, 7.3.5a)", () => {
    let s = hqRunWithDrafter(["pad-campaign"]);
    // The random access first: the limit of 1 is reached (CR 7.3.5a).
    s = step(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    expect(s.run?.accessedCardIds).toContain("pad-campaign-1");
    s = step(s, { type: "finish_access" });

    s = gankedIntoDrafter(s);
    s = choose(s, "take");
    s = choose(s, optionNaming(s, "hedge-fund-1"));
    expect(s.corp.hand).toContain("hedge-fund-1");
    s = passUntil(s, () => false);
    if (s.pendingChoice?.sourceId === "drafter-1") {
      s = choose(
        s,
        s.pendingChoice.options.some((o) => o.id === "decline")
          ? "decline"
          : "choose-cards-done",
      );
    }
    s = passUntil(s, (x) => accessOffers(x).length > 0 || !x.run);

    expect(accessOffers(s)).not.toContain(HQ_RANDOM_CANDIDATE);
  });
});

describe("an HQ card accessed earlier in the breach that leaves HQ and comes back (CR 1.12.1, 7.4.6b)", () => {
  /**
   * Docklands Pass makes the random access limit 2 (CR 7.3.5b). HQ holds
   * only PAD Campaign; the Runner accesses it first, at random. Sure Gamble
   * gives the Runner the credits to trash it.
   */
  function accessPadFirst(): GameState {
    let s = hqRunWithDrafter(
      ["pad-campaign"],
      ["docklands-pass"],
      ["sure-gamble"],
    );
    expect(s.run?.randomAccessLimit).toBe(2);
    s = step(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    expect(s.run?.accessingCardId).toBe("pad-campaign-1");
    return s;
  }

  /** Ganked!, then Drafter: the Corp adds `fromArchives` to HQ, or declines. */
  function drafterAdds(s: GameState, fromArchives: string | null): GameState {
    s = gankedIntoDrafter(s);
    if (fromArchives) {
      s = choose(s, "take");
      s = choose(s, optionNaming(s, fromArchives));
    } else {
      s = choose(s, "decline");
    }
    s = passUntil(s, () => false);
    if (s.pendingChoice?.sourceId === "drafter-1") {
      s = choose(
        s,
        s.pendingChoice.options.some((o) => o.id === "decline")
          ? "decline"
          : "choose-cards-done",
      );
    }
    return passUntil(s, (x) => accessOffers(x).length > 0 || !x.run);
  }

  it("is a new object, so it can be the random card again (CR 1.12.1)", () => {
    let s = accessPadFirst();
    // The Runner pays 4 to trash PAD Campaign: it goes to Archives.
    s = step(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    expect(s.corp.discardPile).toContain("pad-campaign-1");

    s = drafterAdds(s, "pad-campaign-1");
    expect(s.corp.hand).toEqual(["pad-campaign-1"]);

    expect(accessOffers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    const result = applyAction(s, {
      type: "access_card",
      cardId: HQ_RANDOM_CANDIDATE,
    });
    expect(result.ok).toBe(true);
    expect(result.ok && result.accessedCardId).toBe("pad-campaign-1");
  });

  it("control: the same card still in HQ, the same object, is not accessed again", () => {
    let s = accessPadFirst();
    s = step(s, { type: "finish_access" });
    s = drafterAdds(s, null);
    expect(s.corp.hand).toEqual(["pad-campaign-1"]);

    expect(accessOffers(s)).not.toContain(HQ_RANDOM_CANDIDATE);
  });
});

describe("a card installed in the root of the breached remote server during its breach (CR 7.4.6a, 10.3.1j)", () => {
  /**
   * A remote with Ganked! in its root and Drafter protecting it; PAD
   * Campaign stays in HQ. The Runner runs the remote and accesses Ganked!.
   */
  function remoteRunToDrafterInstall(): { s: GameState; remote: string } {
    let s = newGame({ hq: ["drafter", "ganked", "pad-campaign"] });
    setZone(s, "corp:hq", ["drafter-1", "ganked-1", "pad-campaign-1"]);
    s = corpInstall(s, "ganked-1", "new");
    const remote = serverOf(s, "ganked-1");
    s = corpInstall(s, "drafter-1", { ice: remote });
    s = endTurn(s);
    s = act(s, { type: "basic_run", serverId: remote });
    s = walkToBreach(s);
    s = gankedIntoDrafter(s);
    // Drafter's first subroutine: nothing to add.
    s = choose(s, "decline");
    s = passUntil(s, () => false);
    // Its second: the Corp installs PAD Campaign from HQ in this server's root.
    s = choose(s, optionNaming(s, "pad-campaign-1"));
    const into = s.pendingChoice?.options.find((o) => o.id.includes(remote));
    if (!into) {
      throw new Error(
        `no install into ${remote}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
      );
    }
    s = choose(s, into.id);
    expect(s.cards["pad-campaign-1"]?.zone).toBe(`server:${remote}:root`);
    return { s, remote };
  }

  /** The Runner's declaration for PAD Campaign (CR 10.3.1j): `yes` or `no`. */
  function declare(s: GameState, answer: "yes" | "no"): GameState {
    s = passUntil(s, (x) => accessOffers(x).length > 0 || !x.run);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const option = s.pendingChoice?.options.find(
      (o) => o.id.includes("pad-campaign-1") && o.id.includes(`:${answer}:`),
    );
    if (!option) {
      throw new Error(
        `no "${answer}" declaration for PAD Campaign: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
      );
    }
    s = choose(s, option.id);
    return passUntil(s, (x) => accessOffers(x).length > 0 || !x.run);
  }

  it("the Runner declares it a candidate, and it is then offered for access (CR 7.4.6a, 10.3.1j)", () => {
    const { s } = remoteRunToDrafterInstall();
    expect(accessOffers(declare(s, "yes"))).toContain("pad-campaign-1");
  });

  it("control: declared not a candidate, it is not offered for access (CR 7.4.6a)", () => {
    const { s } = remoteRunToDrafterInstall();
    expect(accessOffers(declare(s, "no"))).not.toContain("pad-campaign-1");
  });
});
