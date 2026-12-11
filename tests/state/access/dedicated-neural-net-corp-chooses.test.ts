/**
 * Dedicated Neural Net: "The first time there is a successful run on HQ
 * each turn, you and the Runner secretly spend 0[credit], 1[credit], or
 * 2[credit]. Reveal spent credits. If you and the Runner spent a different
 * number of credits, you choose which cards the Runner accesses from HQ for
 * the remainder of this run."
 *
 * CR 7.3.4b: "Whenever the Runner chooses to access a candidate from the
 * Corp's hand, instead of a candidate being chosen at random, the Corp
 * chooses 1 of those candidates for the Runner to access." Otherwise the
 * Runner accesses a random card from HQ (CR 7.3.4a). The Corp's options
 * are the cards in HQ, which the Runner may not see (CR 10.2.2a).
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  runnerInstall,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

function choose(s: GameState, id: string): GameState {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  if (!ids.includes(id)) {
    throw new Error(
      `choose: no option ${id} at ${s.timingKey} (${ids.join(", ")})`,
    );
  }
  return step(s, { type: "choose_option", optionId: id });
}

function optionNaming(s: GameState, part: string): string {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(part));
  if (!option) {
    throw new Error(
      `no option names ${part} at ${s.timingKey} (${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")})`,
    );
  }
  return option.id;
}

function passUntil(s: GameState, until: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 50; i++) {
    if (until(s) || s.pendingChoice) return s;
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) return s;
    s = step(s, pass);
  }
  throw new Error("passUntil: no stop");
}

interface Bids {
  runner: number;
  corp: number;
}

/**
 * Walk the run on HQ to the breach's first access choice: windows passed,
 * no jack out, Drafter (if any) rezzed on approach and its "you may"
 * subroutines declined, and Dedicated Neural Net's psi game played with
 * `bids`.
 */
function walkToBreach(s: GameState, bids: Bids): GameState {
  for (let i = 0; i < 100; i++) {
    if (s.run?.breaching && accessOffers(s).length > 0 && !s.pendingChoice) {
      return s;
    }
    if (!s.run) throw new Error("walkToBreach: the run ended");
    const legal = legalActions(s);
    const runnerBid = legal.find(
      (a) => a.type === "psi_runner_bid" && a.amount === bids.runner,
    );
    const corpBid = legal.find(
      (a) => a.type === "psi_corp_bid" && a.amount === bids.corp,
    );
    if (runnerBid ?? corpBid) {
      s = step(s, (runnerBid ?? corpBid)!);
      continue;
    }
    const choice = s.pendingChoice;
    if (choice) {
      const ids = choice.options.map((o) => o.id);
      const pick =
        ids.find((id) => id === "decline") ??
        ids.find((id) => id === "choose-cards-done") ??
        (ids.length === 1 && ids[0] === "breach" ? "breach" : undefined);
      if (!pick) throw new Error(`walkToBreach: choice ${ids.join(", ")}`);
      s = step(s, { type: "choose_option", optionId: pick });
      continue;
    }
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

/**
 * The Corp scores Dedicated Neural Net (declining the default identity's
 * offer after the score), with `hq` in HQ under the ids given; the Runner
 * installs `rig` and runs HQ, and the psi game is played with `bids`.
 * `between` runs on the Corp's turn after the score.
 */
function hqRunAfterDnn(
  hq: ReadonlyArray<{ defId: string; id: string }>,
  bids: Bids,
  options: {
    rig?: readonly string[];
    corpCards?: readonly string[];
    between?: (s: GameState) => GameState;
  } = {},
): GameState {
  let s = newGame({
    hq: ["dedicated-neural-net", ...(options.corpCards ?? [])],
    grip: [...(options.rig ?? [])],
  });
  setZone(s, "corp:hq", [
    "dedicated-neural-net-1",
    ...(options.corpCards ?? []).map((d) => `${d}-1`),
  ]);
  for (const card of hq) putCard(s, card.defId, "corp:hq", { id: card.id });
  // Credits for the advances and Drafter's rez: how the Corp got them is
  // not what these tests are about.
  s.corp.credits = 10;
  s = installAndScore(s, "dedicated-neural-net-1");
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  if (options.between) s = options.between(s);
  s = endTurn(s);
  for (const card of options.rig ?? []) s = runnerInstall(s, `${card}-1`);
  s = act(s, { type: "basic_run", serverId: "hq" });
  return walkToBreach(s, bids);
}

const THREE = [
  { defId: "pad-campaign", id: "hq-a" },
  { defId: "marilyn-campaign", id: "hq-b" },
  { defId: "hedge-fund", id: "hq-c" },
];

/** Whether option id `id` names card `cardId` as one of its `:` parts. */
function names(id: string, cardId: string): boolean {
  return id.split(":").includes(cardId);
}

/** The HQ cards the open choice's options name. */
function optionsNamingHand(s: GameState): string[] {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  return s.corp.hand.filter((card) => ids.some((id) => names(id, card)));
}

/** The option of the open choice that names card `cardId`. */
function optionFor(s: GameState, cardId: string): string {
  const option = s.pendingChoice?.options.find((o) => names(o.id, cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey} (${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")})`,
    );
  }
  return option.id;
}

describe("Dedicated Neural Net: who chooses the card accessed from HQ (CR 7.3.4b, 7.3.4a)", () => {
  it("after the Corp wins the psi game, the Corp chooses which HQ card the Runner accesses (CR 7.3.4b)", () => {
    let s = hqRunAfterDnn(THREE, { runner: 0, corp: 1 });
    expect(accessOffers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    s = step(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });

    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionsNamingHand(s))).toEqual(anyOrder(s.corp.hand));
    s = choose(s, optionFor(s, "hq-b"));
    expect(s.run?.accessingCardId).toBe("hq-b");
  });

  it("control: when both spent the same, the access is random as usual, with no Corp choice (CR 7.3.4a)", () => {
    let s = hqRunAfterDnn(THREE, { runner: 1, corp: 1 });
    expect(accessOffers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    s = step(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toContain(s.run?.accessingCardId);
  });

  it("the Runner's view of the Corp's choice is the same whichever card is hidden in HQ (CR 10.2.2a)", () => {
    const atCorpChoice = (hidden: string) => {
      const s = hqRunAfterDnn(
        [...THREE.slice(0, 2), { defId: hidden, id: "hq-c" }],
        { runner: 0, corp: 2 },
      );
      return step(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    };
    const withFund = atCorpChoice("hedge-fund");
    const withCampaign = atCorpChoice("adonis-campaign");
    expect(withFund.pendingChoice?.chooser).toBe("corp");
    expect(withCampaign.pendingChoice?.chooser).toBe("corp");

    // The Corp sees its options, which differ by the hidden card.
    expect(getPublicView(withFund, "corp")).not.toEqual(
      getPublicView(withCampaign, "corp"),
    );
    // The Runner does not.
    expect(getPublicView(withFund, "runner")).toEqual(
      getPublicView(withCampaign, "runner"),
    );
    const runnerChoice = getPublicView(withFund, "runner").pendingChoice;
    const shown = JSON.stringify(runnerChoice ?? null);
    for (const card of ["hq-a", "hq-b", "hq-c"]) {
      expect(shown).not.toContain(card);
    }
    for (const title of ["PAD Campaign", "Marilyn Campaign", "Hedge Fund"]) {
      expect(shown).not.toContain(title);
    }
  });

  it("the Corp chooses again from the cards in HQ at the next access, after the card it might have chosen has left HQ (CR 7.3.4b, 7.4)", () => {
    // Drafter protects HQ and Ganked! is in its root; Docklands Pass makes
    // the random access limit 2 (CR 7.3.5b).
    let s = hqRunAfterDnn(
      THREE,
      { runner: 0, corp: 1 },
      {
        rig: ["docklands-pass"],
        corpCards: ["drafter", "ganked"],
        between: (x) => {
          x = corpInstall(x, "drafter-1", { ice: "hq" });
          return corpInstall(x, "ganked-1", { root: "hq" });
        },
      },
    );
    expect(s.run?.randomAccessLimit).toBe(2);

    // First access from HQ: the Corp chooses hq-a.
    s = step(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    expect(optionsNamingHand(s)).toContain("hq-b");
    s = choose(s, optionFor(s, "hq-a"));
    expect(s.run?.accessingCardId).toBe("hq-a");
    s = step(s, { type: "finish_access" });

    // Ganked!: the Corp trashes it and the Runner encounters Drafter, whose
    // second subroutine installs hq-b from HQ in a new remote.
    s = step(s, { type: "access_card", cardId: "ganked-1" });
    s = choose(s, "trash-encounter");
    if (s.pendingChoice?.options.some((o) => o.id.includes("drafter-1"))) {
      s = choose(s, optionNaming(s, "drafter-1"));
    }
    s = passUntil(s, () => false);
    s = choose(s, "decline");
    s = passUntil(s, () => false);
    s = choose(s, optionFor(s, "hq-b"));
    s = choose(s, optionNaming(s, "new_remote"));
    expect(s.corp.hand).not.toContain("hq-b");
    s = passUntil(s, (x) => accessOffers(x).length > 0 || !x.run);

    // Second access from HQ: the Corp chooses again, from the cards in HQ
    // now, other than hq-a, already accessed.
    expect(accessOffers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    s = step(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionsNamingHand(s))).toEqual(
      anyOrder(s.corp.hand.filter((id) => id !== "hq-a")),
    );
    const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
    expect(ids.some((id) => names(id, "hq-b"))).toBe(false);
    expect(ids.some((id) => names(id, "hq-a"))).toBe(false);
    s = choose(s, optionFor(s, "hq-c"));
    expect(s.run?.accessingCardId).toBe("hq-c");
  });
});
