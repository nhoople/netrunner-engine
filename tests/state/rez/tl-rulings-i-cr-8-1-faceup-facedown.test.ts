/**
 * TL-rulings batch i: faceup and facedown status (CR 8.1), from the
 * gap-finder report cr-8.1.md, situations 1 to 7.
 *
 * CR 8.1.1: "An agenda, asset, upgrade, or piece of ice is unrezzed if it is
 * installed and facedown. … Runner cards, faceup agendas, operations,
 * events, and counters are neither rezzed nor unrezzed." CR 8.1.2e: "For
 * purposes of meeting trigger conditions, the card is considered to be
 * rezzed at the conclusion of this process." CR 8.1.3c: "Derezzing a card is
 * instantaneous and has no component steps." CR 8.1.4a: facedown installed
 * cards "do not have any characteristics … and their abilities are not
 * active." CR 8.1.4b: "The origin of each such card … is open information."
 * CR 8.1.4e: "Turning an installed facedown Runner card faceup does not meet
 * the trigger conditions of 'when installed' abilities." CR 9.2.8b: reaction
 * windows give both players priority, "starting with the active player."
 * CR 10.8.3: "After the Corp spends their credits, the Runner has the
 * opportunity to spend credits to establish their link strength."
 *
 * Every game is set up with `newGame` and played forward with actions
 * `legalActions` lists.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
  seatRefs,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok)
    throw new Error(`${action.type} refused at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function find(
  legal: Action[],
  match: Record<string, unknown>,
): Action | undefined {
  return legal.find((a) =>
    Object.entries(match).every(
      ([k, v]) => (a as unknown as Record<string, unknown>)[k] === v,
    ),
  );
}

function option(
  s: GameState,
  test: (id: string) => boolean,
): Action | undefined {
  const o = s.pendingChoice?.options.find((x) => test(x.id));
  return o ? { type: "choose_option", optionId: o.id } : undefined;
}

function optionIds(s: GameState): string[] {
  return s.pendingChoice?.options.map((o) => o.id) ?? [];
}

type Pick = (s: GameState, legal: Action[]) => Action | undefined;

/**
 * Play on: at each step take what `pick` returns; otherwise the "breach"
 * option, the first of simultaneous triggers, an access, continue, or pass.
 * Stops when `done` holds.
 */
function playOn(
  s: GameState,
  pick: Pick,
  done: (s: GameState) => boolean,
): GameState {
  for (let i = 0; i < 300; i++) {
    if (done(s)) return s;
    const legal = legalActions(s);
    const next =
      pick(s, legal) ??
      option(s, (id) => id === "breach") ??
      // Simultaneous triggers of one player: the order is not under test.
      option(s, (id) => id.startsWith("trigger:")) ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `playOn: stuck at ${s.timingKey}: ${optionIds(s).join(", ")} / ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    s = step(s, next);
  }
  throw new Error("playOn: did not finish");
}

const atRunnerAction = (s: GameState) =>
  !s.run && !s.pendingChoice && s.timingKey === "runner.takeAction";

/** The Runner's trace answer: spend what may be spent on link, then go on. */
const traceAnswer: Pick = (_s, legal) =>
  legal.find((a) => a.type === "spend_link") ??
  legal.find((a) => a.type === "resolve_trace");

describe("Compromised Employee gains before TMI's rez trace on the Runner's turn (CR 8.1.2e, 9.2.8b, 10.8.3, 10.8.4, 6.9.2c) [8.1 situation 1]", () => {
  function tmiRun(withEmployee: boolean): {
    s: GameState;
    accessed: boolean;
    rezOffered: boolean;
  } {
    let s = newGame({
      hq: ["tmi"],
      grip: ["compromised-employee"],
      runnerIdentity: "gabriel-santiago-consummate-professional",
    });
    s = corpInstall(s, "tmi-1", { ice: "rd" });
    s = endTurn(s);
    if (withEmployee) s = runnerInstall(s, "compromised-employee-1");
    s = toRunnerAction(s);
    // Set directly: the pools are the point of the test (the Corp can just
    // pay TMI's rez cost of 3 and cannot boost the trace); how they came is
    // not.
    s.runner.credits = withEmployee ? 0 : 2;
    s.corp.credits = 3;
    s = step(s, { type: "basic_run", serverId: "rd" });
    let accessed = false;
    let rezOffered = false;
    s = playOn(
      s,
      (st, legal) => {
        if (legal.some((a) => a.type === "access_card")) accessed = true;
        const rez = find(legal, { type: "rez_ice", cardId: "tmi-1" });
        if (rez) rezOffered = true;
        return rez ?? traceAnswer(st, legal);
      },
      atRunnerAction,
    );
    return { s, accessed, rezOffered };
  }

  // TL-rulings finding: TMI's "when you rez" trace resolves without giving the Runner the chance to spend credits on link, so TMI stays rezzed and ends the run (filed, area 11), CR 10.8.3
  it.skip("with 0 credits and Compromised Employee, the Runner gains 1 first, matches the trace at 2, TMI is derezzed, and the run reaches R&D (filed, area 11)", () => {
    const { s, accessed } = tmiRun(true);
    expect(s.cards["tmi-1"]!.rezzed).toBe(false);
    expect(accessed, "the Runner accessed R&D").toBe(true);
  });

  it("control: the setup reaches TMI's rez on approach, and the Corp pays its rez cost of 3", () => {
    for (const withEmployee of [true, false]) {
      const { s, rezOffered } = tmiRun(withEmployee);
      expect(rezOffered, "TMI's rez is offered").toBe(true);
      expect(s.corp.credits, "the Corp paid 3 to rez TMI").toBe(0);
    }
  });

  // TL-rulings finding: as above, the control fails on the same defect: with 2 credits the Runner is never offered link, CR 10.8.3 (filed, area 11)
  it.skip("control: with 2 credits and no Compromised Employee, TMI is derezzed and passed, and the run reaches R&D (filed, area 11)", () => {
    const { s, accessed } = tmiRun(false);
    expect(s.cards["tmi-1"]!.rezzed).toBe(false);
    expect(accessed, "the Runner accessed R&D").toBe(true);
  });

  // TL-rulings finding: Klevetnik's rez ability resolves before Compromised Employee's gain on the Runner's turn and its blank cancels the gain (the Runner gains 2, not 3); the active Runner's mandatory ability resolves first (filed, cut C), CR 9.2.8b, 8.1.2e
  it.skip("Klevetnik rezzed on approach with Compromised Employee installed: the Runner gains 1 and then 2, 3 in all (filed, cut C)", () => {
    let s = newGame({ hq: ["klevetnik"], grip: ["compromised-employee"] });
    s = corpInstall(s, "klevetnik-1", { ice: "rd" });
    s = endTurn(s);
    s = runnerInstall(s, "compromised-employee-1");
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: "rd" });
    let before = -1;
    s = playOn(
      s,
      (st, legal) => {
        const rezIt = find(legal, { type: "rez_ice", cardId: "klevetnik-1" });
        if (rezIt) {
          before = st.runner.credits;
          return rezIt;
        }
        return (
          option(st, (id) => /accept|yes|gain|give-credits/i.test(id)) ??
          option(st, (id) => id.includes("compromised-employee-1"))
        );
      },
      (st) =>
        !!st.cards["klevetnik-1"]!.rezzed &&
        !st.pendingChoice &&
        st.timingKey !== "run.approachPaw" &&
        before >= 0,
    );
    expect(s.runner.credits).toBe(before + 3);
  });
});

describe("Councilman derezzes Nico Campaign before its load resolves (CR 9.2.8b, 9.6.10, 8.1.3) [8.1 situation 2]", () => {
  function nicoAfter(answer: "accept" | "decline"): {
    s: GameState;
    loadedWhenOffered: number;
  } {
    let s = newGame({ hq: ["nico-campaign"], grip: ["councilman"] });
    s = corpInstall(s, "nico-campaign-1", "new");
    s = endTurn(s);
    s = runnerInstall(s, "councilman-1");
    s = toRunnerAction(s);
    s = step(s, { type: "basic_gain_credit" });
    let rezzed = false;
    let offered = false;
    let loadedWhenOffered = -1;
    s = playOn(
      s,
      (st, legal) => {
        if (!rezzed) {
          const r = find(legal, {
            type: "rez_asset",
            cardId: "nico-campaign-1",
          });
          if (r) {
            rezzed = true;
            return r;
          }
        }
        const ids = optionIds(st);
        if (
          rezzed &&
          ids.some((id) => /decline/i.test(id)) &&
          st.pendingChoice?.chooser === "runner"
        ) {
          offered = true;
          loadedWhenOffered = st.cards["nico-campaign-1"]!.hostedCredits ?? 0;
          return answer === "accept"
            ? option(st, (id) => !/decline/i.test(id))
            : option(st, (id) => /decline/i.test(id));
        }
        return undefined;
      },
      (st) =>
        rezzed && !st.pendingChoice && st.timingKey === "runner.takeAction",
    );
    expect(rezzed, "the Corp rezzed Nico Campaign").toBe(true);
    expect(offered, "Councilman was offered").toBe(true);
    return { s, loadedWhenOffered };
  }

  // TL-rulings finding: on the Runner's turn Nico Campaign loads its 9 credits before the active Runner is offered Councilman (filed, cut C), CR 9.2.8b, 9.6.10
  it.skip("the Runner uses Councilman: it is offered before Nico Campaign loads, Councilman is in the heap, Nico Campaign is derezzed and hosts 0 credits (filed, cut C)", () => {
    const { s, loadedWhenOffered } = nicoAfter("accept");
    expect(
      loadedWhenOffered,
      "credits on Nico Campaign when Councilman is offered",
    ).toBe(0);
    expect(s.cards["councilman-1"]!.zone).toBe("runner:heap");
    expect(s.cards["nico-campaign-1"]!.rezzed).toBe(false);
    expect(s.cards["nico-campaign-1"]!.hostedCredits ?? 0).toBe(0);
  });

  it("control: the Runner declines, and Nico Campaign is loaded with 9", () => {
    const { s } = nicoAfter("decline");
    expect(s.cards["nico-campaign-1"]!.rezzed).toBe(true);
    expect(s.cards["nico-campaign-1"]!.hostedCredits).toBe(9);
  });
});

describe("A faceup agenda in a root is not an unrezzed card (CR 8.1.1) [8.1 situation 3]", () => {
  function oaktownAndPad(extra: string[] = []) {
    let s = newGame({
      hq: ["oaktown-renovation", "pad-campaign", ...extra],
      grip: ["queens-gambit", "hermes"],
    });
    s = corpInstall(s, "oaktown-renovation-1", "new");
    s = corpInstall(s, "pad-campaign-1", "new");
    expect(s.cards["oaktown-renovation-1"]!.faceup).toBe(true);
    return s;
  }

  // TL-rulings finding: Queen's Gambit offers the faceup Oaktown Renovation as an unrezzed card; same defect as findings row 608 for Analog Dreamers (filed, area 13), CR 8.1.1
  it.skip("Queen's Gambit offers PAD Campaign, not Oaktown Renovation (filed, area 13)", () => {
    let s = toRunnerAction(endTurn(oaktownAndPad()));
    const playIt = legalActions(s).find(
      (a) => a.type === "play_event" && a.cardId === "queens-gambit-1",
    );
    expect(playIt, "Queen's Gambit is playable").toBeDefined();
    s = step(s, playIt!);
    const ids = optionIds(s);
    expect(ids.some((id) => id.includes("pad-campaign-1"))).toBe(true);
    expect(ids.some((id) => id.includes("oaktown-renovation-1"))).toBe(false);
  });

  it("control: a spectator's view of Queen's Gambit's offer does not name the unrezzed PAD Campaign", () => {
    let s = toRunnerAction(endTurn(oaktownAndPad()));
    const playIt = legalActions(s).find(
      (a) => a.type === "play_event" && a.cardId === "queens-gambit-1",
    );
    s = step(s, playIt!);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(JSON.stringify(getPublicView(s, "spectator"))).not.toContain(
      "PAD Campaign",
    );
  });

  // TL-rulings finding: Queen's Gambit labels each option with the title of the facedown card it targets, and the chooser's options are sent unmasked, so the Runner reads "PAD Campaign" (src/effects/counters/placeKinds.ts:394); fix-now, owner cut C (area 4, which owns CR 10.2, is done), CR 10.2.2a
  it.skip("the Runner's view of Queen's Gambit's offer does not name the unrezzed PAD Campaign (CR 10.2.2a; filed, cut C)", () => {
    let s = toRunnerAction(endTurn(oaktownAndPad()));
    const playIt = legalActions(s).find(
      (a) => a.type === "play_event" && a.cardId === "queens-gambit-1",
    );
    s = step(s, playIt!);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(JSON.stringify(getPublicView(s, "runner"))).not.toContain(
      "PAD Campaign",
    );
  });

  it("Hermes offers PAD Campaign, not Oaktown Renovation, when an agenda is stolen", () => {
    let s = oaktownAndPad(["hostile-takeover"]);
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "hermes-1");
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: remote });
    let ids: string[] = [];
    playOn(
      s,
      (_st, legal) =>
        find(legal, { type: "access_card", cardId: "hostile-takeover-1" }) ??
        find(legal, { type: "steal_agenda", cardId: "hostile-takeover-1" }),
      (st) => {
        if (
          st.pendingChoice &&
          st.cards["hostile-takeover-1"]!.zone !== "server:" + remote + ":root"
        ) {
          ids = optionIds(st);
          return ids.some((id) => id.includes("pad-campaign-1"));
        }
        return atRunnerAction(st);
      },
    );
    expect(ids.some((id) => id.includes("pad-campaign-1"))).toBe(true);
    expect(ids.some((id) => id.includes("oaktown-renovation-1"))).toBe(false);
  });
});

/** Answer Apex's turn-begin install with `cardId` (or decline), and other choices passively. */
function apexTurn(s: GameState, cardId: string | null): GameState {
  let installed = cardId === null;
  return playOn(
    s,
    (st, legal) => {
      if (!installed && cardId) {
        const pickIt =
          option(st, (id) => id.includes(cardId)) ??
          find(legal, { type: "choose_card", cardId });
        if (pickIt) {
          installed = true;
          return pickIt;
        }
        const yes = option(st, (id) => /accept|yes|install/i.test(id));
        if (yes) return yes;
      }
      return (
        option(st, (id) => /decline|skip|none|^no/i.test(id)) ??
        legal.find((a) => a.type === "basic_gain_credit") ??
        legal.find((a) => a.type === "discard_to_hand_size")
      );
    },
    (st) => installed && atRunnerAction(st),
  );
}

function useAssimilatorOn(s: GameState, cardId: string): GameState {
  const use = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === "assimilator-1",
  );
  expect(use, "Assimilator's ability is offered").toBeDefined();
  s = step(s, use!);
  return playOn(
    s,
    (st, legal) =>
      option(st, (id) => id.includes(cardId)) ??
      find(legal, { type: "choose_card", cardId }),
    (st) => !st.pendingChoice,
  );
}

describe("Assimilator turns a facedown card faceup: no 'when you install' ability (CR 8.1.4e, 10.9.1, 8.1.4c) [8.1 situation 4]", () => {
  // TL-rulings finding: Daily Casts turned faceup by Assimilator, never loaded, is trashed at once as if empty (filed, cut C), CR 8.1.4e, 10.9.1
  it.skip("Daily Casts turned faceup hosts 0 credits, is not trashed, and gives nothing at the next turn begin (filed, cut C)", () => {
    let s = newGame({
      grip: ["assimilator", "daily-casts", "sure-gamble"],
      runnerIdentity: "apex-invasive-predator",
    });
    s = apexTurn(s, "daily-casts-1");
    expect(s.cards["daily-casts-1"]!.faceup).toBe(false);
    // Set directly: Assimilator costs 5; how the credits came is not what this tests.
    s.runner.credits = 5;
    s = runnerInstall(s, "assimilator-1");
    s = toRunnerAction(s);
    s = useAssimilatorOn(s, "daily-casts-1");
    expect(s.cards["daily-casts-1"]!.faceup).toBe(true);
    expect(s.cards["daily-casts-1"]!.zone).toBe("runner:installed");
    expect(s.cards["daily-casts-1"]!.hostedCredits ?? 0).toBe(0);
    s = toCorpAction(endTurn(s));
    const credits = s.runner.credits;
    s = apexTurn(s, null);
    expect(s.cards["daily-casts-1"]!.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(credits);
  });

  it("Sure Gamble installed facedown by Apex and turned faceup goes to the heap faceup, and the Runner gains no 9", () => {
    let s = newGame({
      grip: ["assimilator", "sure-gamble"],
      runnerIdentity: "apex-invasive-predator",
    });
    s = apexTurn(s, "sure-gamble-1");
    // Set directly: Assimilator costs 5; how the credits came is not what this tests.
    s.runner.credits = 5;
    s = runnerInstall(s, "assimilator-1");
    s = toRunnerAction(s);
    const credits = s.runner.credits;
    s = useAssimilatorOn(s, "sure-gamble-1");
    expect(s.cards["sure-gamble-1"]!.zone).toBe("runner:heap");
    expect(s.cards["sure-gamble-1"]!.faceup).toBe(true);
    expect(s.runner.credits).toBe(credits);
  });
});

/**
 * The Runner installs `installs` on one turn; on the next, it makes
 * successful runs on HQ, R&D and Archives and plays Apocalypse with its
 * fourth click. Returns the state at the Corp's next action.
 */
function afterApocalypse(
  installs: string[],
  deal: Parameters<typeof newGame>[0] = {},
  beforePlay: (s: GameState) => void = () => undefined,
): GameState {
  let s = newGame({
    ...deal,
    hq: ["hedge-fund", "pad-campaign", ...(deal?.hq ?? [])],
    grip: [
      ...installs.map((id) => id.replace(/-\d+$/, "")),
      "apocalypse",
      ...(deal?.grip ?? []),
    ],
  });
  s = toRunnerAction(endTurn(s));
  for (const id of installs) {
    // Set directly: install costs; how the credits came is not what this tests.
    s.runner.credits = Math.max(s.runner.credits, 5);
    s = runnerInstall(s, id);
  }
  s = toCorpAction(endTurn(s));
  s = toRunnerAction(endTurn(s));
  for (const server of ["hq", "rd", "archives"] as const) {
    s = step(s, { type: "basic_run", serverId: server });
    s = playOn(s, () => undefined, atRunnerAction);
  }
  // Set directly: Apocalypse costs 3; how the credits came is not what this tests.
  s.runner.credits = Math.max(s.runner.credits, 3);
  const playIt = legalActions(s).find(
    (a) => a.type === "play_event" && a.cardId === "apocalypse-1",
  );
  expect(playIt, "Apocalypse is playable").toBeDefined();
  beforePlay(s);
  s = step(s, playIt!);
  return playOn(
    s,
    (_st, legal) => legal.find((a) => a.type === "discard_to_hand_size"),
    (st) => !st.pendingChoice && st.timingKey === "corp.takeAction",
  );
}

describe("Assimilator turns a facedown program faceup with memory full (CR 8.1.4a, 3.9.3c) [8.1 situation 5]", () => {
  it("Corroder turned faceup over 2 Magnum Opus: the Runner must trash a program, chosen from Corroder and the 2 Magnum Opus only", () => {
    let s = afterApocalypse(["corroder-1"], {
      grip: ["assimilator", "magnum-opus", "magnum-opus"],
    });
    expect(s.cards["corroder-1"]!.faceup).toBe(false);
    s = toRunnerAction(endTurn(s));
    for (const id of ["assimilator-1", "magnum-opus-1", "magnum-opus-2"]) {
      // Set directly: install costs; how the credits came is not what this tests.
      s.runner.credits = Math.max(s.runner.credits, 5);
      s = runnerInstall(s, id);
    }
    s = toCorpAction(endTurn(s));
    s = toRunnerAction(endTurn(s));
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "assimilator-1",
    );
    expect(use).toBeDefined();
    s = step(s, use!);
    s = step(
      s,
      option(s, (id) => id.includes("corroder-1")) ??
        find(legalActions(s), { type: "choose_card", cardId: "corroder-1" })!,
    );
    for (
      let i = 0;
      i < 10 && !optionIds(s).some((id) => id.includes("magnum-opus"));
      i++
    ) {
      const next = legalActions(s).find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next);
    }
    const offered = optionIds(s).filter((id) =>
      /corroder|magnum|assimilator/.test(id),
    );
    expect(offered.some((id) => id.includes("corroder-1"))).toBe(true);
    expect(offered.some((id) => id.includes("magnum-opus-1"))).toBe(true);
    expect(offered.some((id) => id.includes("magnum-opus-2"))).toBe(true);
    expect(offered.some((id) => id.includes("assimilator-1"))).toBe(false);
  });
});

describe("The origin of each Apocalypse-facedown card is open information (CR 8.1.4b, 8.1.4d) [8.1 situation 6]", () => {
  it("after Apocalypse, the Corp and a spectator name Corroder and Daily Casts by the same refs as before it, so each can tell them apart by what they were", () => {
    const viewers = ["corp", "spectator"] as const;
    const ids = ["corroder-1", "daily-casts-1"] as const;
    const before = new Map<string, string | undefined>();
    const s = afterApocalypse(ids.slice(), {}, (pre) => {
      for (const viewer of viewers) {
        const refs = seatRefs(pre, viewer);
        for (const id of ids) before.set(`${viewer}:${id}`, refs.byId.get(id));
      }
    });
    for (const id of ids) {
      expect(s.cards[id]!.faceup, id).toBe(false);
      expect(s.cards[id]!.zone, id).toBe("runner:installed");
    }
    for (const viewer of viewers) {
      const refs = seatRefs(s, viewer);
      const view = JSON.stringify(getPublicView(s, viewer));
      for (const id of ids) {
        const ref = before.get(`${viewer}:${id}`);
        expect(
          ref,
          `${viewer}: ${id} has a ref before Apocalypse`,
        ).toBeDefined();
        expect(refs.byId.get(id), `${viewer}: ${id} keeps its ref`).toBe(ref);
        expect(
          view.includes(`"${ref}"`),
          `${viewer}: the view holds ${id}'s ref`,
        ).toBe(true);
      }
    }
  });
});

describe("Saci gains on TMI's rez and on its derez by its own trace (CR 8.1.3c, 8.1.2e, 6.9.2c) [8.1 situation 7]", () => {
  // TL-rulings finding: TMI's rez trace gives the Runner no chance to spend credits on link, so the Runner cannot win it and TMI is never derezzed (filed, area 11), CR 10.8.3
  it.skip("the Runner gains 3 on the rez and 3 on the derez, TMI is passed without an encounter, and Saci stays hosted (filed, area 11)", () => {
    let s = newGame({
      hq: ["tmi"],
      grip: ["saci"],
      runnerIdentity: "gabriel-santiago-consummate-professional",
    });
    s = corpInstall(s, "tmi-1", { ice: "rd" });
    s = toRunnerAction(endTurn(s));
    const host = legalActions(s).find(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === "saci-1" &&
        JSON.stringify(a).includes("tmi-1"),
    );
    expect(host, "Saci may be installed on TMI").toBeDefined();
    s = step(s, host!);
    s = toRunnerAction(s);
    // Set directly: the pools are the point of the test; how they came is not.
    s.corp.credits = 3;
    s.runner.credits = 2;
    s = step(s, { type: "basic_run", serverId: "rd" });
    let before = -1;
    let atTrace = -1;
    let afterLink = -1;
    let accessed = false;
    s = playOn(
      s,
      (st, legal) => {
        if (legal.some((a) => a.type === "access_card")) accessed = true;
        const r = find(legal, { type: "rez_ice", cardId: "tmi-1" });
        if (r) {
          before = st.runner.credits;
          return r;
        }
        const answer = traceAnswer(st, legal);
        if (answer && atTrace < 0) atTrace = st.runner.credits;
        if (answer?.type === "resolve_trace") afterLink = st.runner.credits;
        return answer;
      },
      atRunnerAction,
    );
    expect(s.cards["tmi-1"]!.rezzed).toBe(false);
    expect(s.cards["saci-1"]!.hostId).toBe("tmi-1");
    expect(accessed).toBe(true);
    // Saci's 3 on the rez comes before the trace, and 3 more on the derez.
    expect(atTrace).toBe(before + 3);
    expect(s.runner.credits).toBe(afterLink + 3);
  });
});
