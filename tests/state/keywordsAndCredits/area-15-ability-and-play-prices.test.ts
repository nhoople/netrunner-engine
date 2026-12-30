/**
 * Abilities and events whose price or use depends on the board: Sang Kancil's
 * cheaper pump, Office Supplies' play cost, Project Wotan's approached ice and
 * 24/7 News Cycle's forfeit (CR 1.16.2a, 1.16.10, 9.5.6b).
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  declineOffer,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

/** `cardId` installed and scored, with what the Corp may do for scoring declined. */
function scored(s: GameState, cardId: string): GameState {
  s = installAndScore(s, cardId);
  return s.pendingChoice ? declineOffer(s) : s;
}

describe("Sang Kancil's +2 strength costs 3 credits, 2 less while a run event is active (CR 1.16.2a)", () => {
  const PUMP = {
    type: "use_paid_ability",
    cardId: "sang-kancil-1",
    abilityId: "sang-kancil-pump",
  } as const;

  /** The Runner encounters Enigma on `server` in a run started by `start`. */
  function encounter(
    start: (s: GameState) => GameState,
    grip: string[],
    server: "hq" | "rd" = "hq",
  ) {
    let s = newGame({ hq: ["enigma"], grip: ["sang-kancil", ...grip] });
    s.runner.credits = 9;
    s = toRunnerAction(corpInstall(s, "enigma-1", { ice: server }));
    for (const id of [
      "sang-kancil",
      ...grip.filter((g) => g !== "dirty-laundry"),
    ])
      s = toRunnerAction(runnerInstall(s, `${id}-1`));
    s.runner.credits = 9;
    s = walk(
      start(s),
      (x) =>
        !x.run ||
        legalActions(x).some(
          (a) => a.type === "rez_ice" && a.cardId === "enigma-1",
        ),
    );
    s = act(s, { type: "rez_ice", cardId: "enigma-1" });
    return walk(
      s,
      (x) =>
        !x.run ||
        legalActions(x).some(
          (a) => a.type === "use_paid_ability" && a.cardId === "sang-kancil-1",
        ),
    );
  }

  const pumpCost = (s: GameState) =>
    s.runner.credits - takeListed(s, PUMP).state.runner.credits;

  it("costs 1 credit in the run Dirty Laundry makes", () => {
    const s = encounter(
      (x) =>
        act(x, {
          type: "play_event",
          cardId: "dirty-laundry-1",
          serverId: "hq",
        }),
      ["dirty-laundry"],
    );
    expect(pumpCost(s)).toBe(1);
  });

  it("costs 3 credits in a run made with the basic action", () => {
    const s = encounter(
      (x) => act(x, { type: "basic_run", serverId: "hq" }),
      [],
    );
    expect(pumpCost(s)).toBe(3);
  });

  it("costs 3 credits in a run Keyhole's ability makes: Keyhole is no event", () => {
    const s = encounter(
      (x) =>
        takeListed(x, {
          type: "use_paid_ability",
          cardId: "keyhole-1",
          abilityId: "keyhole-run",
          serverId: "rd",
        }).state,
      ["keyhole"],
      "rd",
    );
    expect(pumpCost(s)).toBe(3);
  });

  it("control: Corroder's +1 strength costs 1 credit in Dirty Laundry's run", () => {
    const s = encounter(
      (x) =>
        act(x, {
          type: "play_event",
          cardId: "dirty-laundry-1",
          serverId: "hq",
        }),
      ["dirty-laundry", "corroder"],
    );
    const { state } = takeListed(s, {
      type: "use_paid_ability",
      cardId: "corroder-1",
      abilityId: "corroder-pump",
    });
    expect(s.runner.credits - state.runner.credits).toBe(1);
  });
});

describe("Office Supplies costs 4 credits, 1 less for each link (CR 1.16.2a)", () => {
  it.each([
    [0, undefined, 4],
    [2, "sunny-lebeau-security-specialist", 2],
  ])("with %i link", (link, runnerIdentity, price) => {
    const s = toRunnerAction(
      newGame({
        grip: ["office-supplies"],
        ...(runnerIdentity ? { runnerIdentity } : {}),
      }),
    );
    expect(runnerLink(s)).toBe(link);
    const before = snapshot(s);
    const after = play(s, "office-supplies-1");
    expect(before.runner.credits - after.runner.credits).toBe(price);
  });
});

describe("Project Wotan is used only while the Runner approaches a rezzed piece of bioroid ice (CR 9.5.6b)", () => {
  const WOTAN = {
    type: "use_paid_ability",
    cardId: "project-wotan-1",
    abilityId: "wotan-etr",
  } as const;

  /** Project Wotan scored, `ice` on HQ, and PAD Campaign for the Corp to rez. */
  function table(ice: string): GameState {
    let s = newGame({ hq: ["project-wotan", ice, "pad-campaign"] });
    s = scored(s, "project-wotan-1");
    s = corpInstall(toCorpAction(s), `${ice}-1`, { ice: "hq" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s.corp.credits = 20;
    return s;
  }

  const approached = (s: GameState, ice: string, rezzed = true) => {
    const at = startRun(s, "hq" as ServerId, "approach_ice", 0);
    at.cards[`${ice}-1`]!.rezzed = rezzed;
    at.cards[`${ice}-1`]!.faceup = rezzed;
    // The Runner has priority first (CR 9.2.7a); then the Corp may use abilities.
    return act(at, { type: "pass_window" });
  };

  it("spends 1 agenda counter at a rezzed Eli 1.0, which gains a subroutine", () => {
    const s = approached(table("eli-1-0"), "eli-1-0");
    const used = takeListed(s, WOTAN).state;
    expect(used.cards["project-wotan-1"]!.agendaCounters).toBe(2);
    expect(used.cards["eli-1-0-1"]!.subroutines).toHaveLength(3);
  });

  it("is refused at an unrezzed Eli 1.0", () => {
    const s = approached(table("eli-1-0"), "eli-1-0", false);
    expect(s.run?.phase).toBe("approach_ice");
    expect(legalActions(s)).not.toContainEqual(WOTAN);
    expect(applyAction(s, WOTAN).ok).toBe(false);
  });

  it("is refused once Self-destruct has trashed the Eli 1.0 being approached (CR 8.5.10)", () => {
    let s = newGame({
      hq: ["project-wotan", "eli-1-0", "self-destruct", "pad-campaign"],
      // More cards than the trace's 3 net damage.
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toCorpAction(scored(s, "project-wotan-1"));
    s = corpInstall(s, "self-destruct-1", "new");
    const remote = s.cards["self-destruct-1"]!.zone.split(":")[1] as ServerId;
    s = corpInstall(s, "eli-1-0-1", { ice: remote });
    s = corpInstall(s, "pad-campaign-1", "new");
    s.corp.credits = 20;
    s = rez(s, "self-destruct-1");
    s = startRun(s, remote, "approach_ice", 0);
    s.cards["eli-1-0-1"]!.rezzed = true;
    s.cards["eli-1-0-1"]!.faceup = true;
    s = act(s, { type: "pass_window" });
    expect(legalActions(s), "setup: usable first").toContainEqual(WOTAN);
    s = takeListed(s, {
      type: "use_paid_ability",
      cardId: "self-destruct-1",
      abilityId: "self-destruct-fire",
    }).state;
    expect(s.cards["eli-1-0-1"]!.zone).toBe("corp:archives");
    expect(s.run, "setup: still in the run").toBeTruthy();
    // The trace, then every window up to the end of the run.
    s = walk(s, (x) => {
      expect(legalActions(x)).not.toContainEqual(WOTAN);
      expect(applyAction(x, WOTAN).ok).toBe(false);
      return !x.run;
    });
    expect(s.cards["project-wotan-1"]!.agendaCounters).toBe(3);
  });

  it("is refused at a rezzed Ice Wall and outside a run, with no counter spent", () => {
    const s = table("ice-wall");
    const atWall = approached(s, "ice-wall");
    expect(atWall.run?.phase).toBe("approach_ice");
    expect(legalActions(atWall)).toContainEqual({
      type: "rez_asset",
      cardId: "pad-campaign-1",
    });
    for (const at of [s, atWall]) {
      expect(legalActions(at)).not.toContainEqual(WOTAN);
      expect(applyAction(at, WOTAN).ok).toBe(false);
      expect(at.cards["project-wotan-1"]!.agendaCounters).toBe(3);
    }
  });
});

describe("24/7 News Cycle: the Corp forfeits an agenda in its score area (CR 1.16.10, 8.2.5)", () => {
  it("an answer naming a card that is no such agenda is refused, and nothing is paid", () => {
    let s = newGame({ hq: ["24-7-news-cycle", "hostile-takeover"] });
    s = toCorpAction(scored(s, "hostile-takeover-1"));
    const second = putCard(s, "project-wotan", "corp:score").id;
    const stolen = putCard(s, "project-wotan", "runner:score").id;
    const asked = takeListed(s, {
      type: "play_operation",
      cardId: "24-7-news-cycle-1",
    }).state;
    expect(asked.pendingChoice!.options.map((o) => o.id)).toEqual([
      "forfeit-agenda:hostile-takeover-1",
      `forfeit-agenda:${second}`,
    ]);
    const before = snapshot(asked);
    const refused = applyAction(asked, {
      type: "choose_option",
      optionId: `forfeit-agenda:${stolen}`,
    });
    expect(refused.ok).toBe(false);
    expect(asked).toEqual(before);
  });
});

describe("Installing in the root of a protected server costs nothing (CR 8.5.11a)", () => {
  it("an upgrade in the root of HQ is free with 1 piece of ice there, and the second piece of ice costs 1 credit", () => {
    let s = newGame({ hq: ["ice-wall", "enigma", "ruhr-valley"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    const { credits } = s.corp;
    s = corpInstall(s, "ruhr-valley-1", { root: "hq" });
    expect(s.corp.credits).toBe(credits);
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    expect(s.corp.credits).toBe(credits - 1);
  });
});

describe("An ability of a paid ability window is not used when the Runner approaches the server (CR 6.9.4g)", () => {
  const RYON = {
    type: "use_paid_ability",
    cardId: "ryon-knight-1",
    abilityId: "ryon-knight-core",
  } as const;

  it("Ryon Knight is refused at that step, where the Corp may only pass", () => {
    let s = newGame({ hq: ["ryon-knight", "ice-wall"] });
    s = corpInstall(s, "ryon-knight-1", { root: "hq" });
    // An unrezzed piece of ice elsewhere, so the run stops at the step.
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = toRunnerAction(rez(s, "ryon-knight-1"));
    while (s.runner.clicks > 1)
      s = toRunnerAction(act(s, { type: "basic_gain_credit" }));
    s = act(s, { type: "basic_run", serverId: "hq" });
    let offeredBefore = false;
    s = walk(s, (x) => {
      const listed = legalActions(x).some(
        (a) => a.type === RYON.type && a.cardId === RYON.cardId,
      );
      if (x.timingKey !== "run.approachServerPaw") offeredBefore ||= listed;
      return !x.run || x.timingKey === "run.approachServerPaw";
    });
    expect(offeredBefore, "offered in an earlier window").toBe(true);
    expect(s.timingKey).toBe("run.approachServerPaw");
    expect(legalActions(s)).toEqual([{ type: "pass_window" }]);
    expect(applyAction(s, RYON).ok).toBe(false);
  });
});
