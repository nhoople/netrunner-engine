/**
 * Area 4, Visibility: the one seat-view filter (CR audit program, area 4,
 * 2026-11-30).
 *
 * `getPublicView` builds every seat's and the spectator's view through
 * `src/state/visibility/seatVisibility.ts`, which decides which faces a
 * viewer may see and which card ids it may hold (CR 1.21, 10.2). Each test
 * name says what a seat may or may not see and cites the rule; each failed
 * on the engine before area 4.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { completeExpose } from "../../../src/state/visibility/expose.js";
import {
  endLooksAndReveals,
  revealCards,
} from "../../../src/state/visibility/reveal.js";
import {
  canSeeCard,
  hiddenCards,
  redactSecretIds,
  runnerSeesAccessedCard,
  secretIdsFrom,
} from "../../../src/state/visibility/seatVisibility.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { accessFromHq, putCard, startRunAt } from "../../helpers/setup.js";
import { chooseCards } from "../../../src/effects/triggers/chooseCards.js";
import {
  atCorpAction,
  corpTurn,
  drive,
  fresh,
  installIce,
  must,
  paidAbility,
  put,
  runnerTurn,
  setIdentity,
  stackRd,
  toCorpTurn,
  toHand,
} from "../../rulings/rulings-helpers.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Pass and continue until the Runner may access a card, or a choice opens. */
function toAccess(s: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    if (!s.run || s.pendingChoice) return s;
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "access_card")) return s;
    const next = (["continue_run", "finish_breach", "pass_window"] as const)
      .map((t) => legal.find((a) => a.type === t))
      .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  throw new Error("no access");
}

function firstAccess(s: GameState): Action {
  const action = legalActions(s).find((a) => a.type === "access_card");
  if (!action) throw new Error(`no access at ${s.timingKey}`);
  return action;
}

function seen(s: GameState, viewer: Viewer): string {
  return JSON.stringify(engineIdView(s, viewer));
}

/** The Runner runs R&D with two cards on top; stops at the first access. */
function rdAccess(): GameState {
  let s = runnerTurn(fresh());
  // PAD Campaign has a trash cost, so its access waits for the Runner.
  stackRd(s, [
    ["pad-campaign", "rd-top"],
    ["ice-wall", "rd-2"],
  ]);
  s = toAccess(must(s, { type: "basic_run", serverId: "rd" }));
  return must(s, firstAccess(s));
}

/** The Runner breaches HQ with two cards and access to both. */
function hqWith(...cards: Array<[string, string]>): GameState {
  const s = runnerTurn(fresh());
  for (const [defId, id] of cards) putCard(s, defId, "corp:hq", { id });
  return s;
}

/**
 * The Runner plays Legwork (access 2 more cards from HQ) and breaches HQ,
 * which holds PAD Campaigns: each has a trash cost, so its access waits.
 */
function hqBreach(): GameState {
  let s = hqWith(["pad-campaign", "hq-a"], ["pad-campaign", "hq-b"]);
  putCard(s, "legwork", "runner:grip", { id: "lw-1" });
  s = must(s, { type: "play_event", cardId: "lw-1", serverId: "hq" });
  return toAccess(s);
}

describe("the run in each seat's view (CR 7.1.2, 4.1.5)", () => {
  it("the Corp does not see which R&D card the Runner is accessing, or the next ones (CR 7.1.2, 4.1.5)", () => {
    const s = rdAccess();
    const accessing = s.run!.accessingCardId!;
    expect(s.corp.deck).toContain(accessing);
    const corp = engineIdView(s, "corp");
    expect(corp.run?.accessingCardId).toBeNull();
    expect(corp.run?.accessedCardIds).toEqual([null]);
    for (const id of s.corp.deck) {
      expect(seen(s, "corp")).not.toContain(`"${id}"`);
    }
    // The Runner accesses it and sees it (CR 7.1.2).
    expect(engineIdView(s, "runner").run?.accessingCardId).toBe(accessing);
    expect(canSeeCard(s, accessing, "runner")).toBe(true);
    expect(canSeeCard(s, accessing, "corp")).toBe(false);
  });

  it("the Runner keeps seeing an HQ card they accessed for the rest of the breach (CR 7.3.1a)", () => {
    let s = accessFromHq(hqBreach(), "hq-a");
    const first = s.run!.accessingCardId!;
    s = must(s, { type: "finish_access" });
    expect(s.run?.accessingCardId ?? null).toBeNull();
    expect(s.corp.hand).toContain(first);
    expect(runnerSeesAccessedCard(s, first)).toBe(true);
    expect(engineIdView(s, "runner").run?.accessedCardIds).toContain(first);
    // Neither seen by the spectator nor turned faceup (CR 4.6.3, 10.2.2a).
    expect(s.cards[first]!.faceup).toBe(false);
    expect(canSeeCard(s, first, "spectator")).toBe(false);
  });

  it("the spectator does not see the HQ card the Runner is accessing, not even its id (CR 7.1.2, 10.2.2a)", () => {
    const s = accessFromHq(hqBreach(), "hq-a");
    const accessing = s.run!.accessingCardId!;
    expect(engineIdView(s, "spectator").run?.accessingCardId).toBeNull();
    expect(seen(s, "spectator")).not.toContain(accessing);
    // The Corp may look at it too, outside R&D (CR 7.1.2).
    expect(engineIdView(s, "corp").run?.accessingCardId).toBe(accessing);
  });

  it("a card the Runner accesses in HQ is not turned faceup, so the spectator does not see it while its choice is open (Snare!; CR 7.1.2, 4.6.3)", () => {
    let s = hqWith(["snare", "sn-1"]);
    s.corp.credits = 10;
    s = accessFromHq(startRunAt(s, "hq", "breach", null), "sn-1");
    expect(s.pendingChoice?.sourceId).toBe("sn-1");
    expect(s.cards["sn-1"]!.faceup).toBe(false);
    expect(canSeeCard(s, "sn-1", "runner")).toBe(true);
    expect(canSeeCard(s, "sn-1", "spectator")).toBe(false);
    expect(seen(s, "spectator")).not.toContain("Snare");
  });

  it("once the run ends, the Runner no longer sees the card they were accessing (CR 6.1.4a)", () => {
    const s = rdAccess();
    const accessing = s.run!.accessingCardId!;
    expect(runnerSeesAccessedCard(s, accessing)).toBe(true);
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      { op: "do", action: { kind: "end_the_run" } },
    );
    expect(runnerSeesAccessedCard(s, accessing)).toBe(false);
    expect(canSeeCard(s, accessing, "runner")).toBe(false);
  });

  it("a Corp choice may name to the Runner the HQ card they are accessing (CR 7.1.2)", () => {
    const s = accessFromHq(hqBreach(), "hq-a");
    const accessing = s.run!.accessingCardId!;
    expect(secretIdsFrom(s, "runner")).not.toContain(accessing);
    expect(secretIdsFrom(s, "spectator")).toContain(accessing);
  });

  it("a card that must be revealed while accessed in R&D is shown to both players for the whole access (CR 1.21.7)", () => {
    const s = rdAccess();
    const id = s.run!.accessingCardId!;
    s.cards[id]!.mustRevealWhenAccessedFromRd = true;
    expect(canSeeCard(s, id, "corp")).toBe(true);
    expect(canSeeCard(s, id, "spectator")).toBe(true);
    s.cards[id]!.mustRevealWhenAccessedFromRd = false;
    expect(canSeeCard(s, id, "corp")).toBe(false);
  });
});

describe("an HQ card the Runner accessed, waiting to be installed (CR 7.3.1a, 8.5.16a)", () => {
  it("Poétrï installs an HQ card the Runner accessed this breach: while it waits in the play area it is open to the Runner, not to the spectator (CR 7.3.1a, 8.5.16a, 10.2.2a, 10.2.3a)", () => {
    let s = accessFromHq(hqBreach(), "hq-a");
    const accessed = s.run!.accessingCardId!;
    s = must(s, { type: "finish_access" });
    expect(s.corp.hand).toContain(accessed);
    setIdentity(s, "corp", "poetri-luxury-brands-all-the-rage");
    // Poétrï's "Whenever an agenda is stolen, you may install 1 non-agenda
    // card from HQ", resolved during the breach.
    const r = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardTypes: ["asset", "ice", "upgrade"],
        },
      },
    );
    expect(r.ok).toBe(true);
    s = must(s, { type: "choose_option", optionId: `choose-card:${accessed}` });
    // The card waits in the play area while the Corp declares where it goes.
    expect(s.cards[accessed]!.zone).toBe("corp:play-area");
    expect(s.cardBeingInstalled?.cardId).toBe(accessed);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(canSeeCard(s, accessed, "runner")).toBe(true);
    expect(canSeeCard(s, accessed, "spectator")).toBe(false);
    const title = s.cards[accessed]!.title;
    const runnerSees = engineIdView(s, "runner").opponent.playArea;
    const spectatorSees = engineIdView(s, "spectator").self.playArea;
    expect(runnerSees.find((c) => c.id === accessed)?.title).toBe(title);
    expect(spectatorSees.map((c) => c.title)).not.toContain(title);
    expect(seen(s, "spectator")).not.toContain(title);
  });
});

describe("ids a viewer may not hold (CR 4.1.5, 10.2.2a)", () => {
  it("a hidden card's id is taken out of values, longer strings and object keys", () => {
    const secret = new Set(["c_secret", "corp-hedge"]);
    const out = redactSecretIds(
      {
        one: "c_secret",
        list: ["c_secret", "c_open"],
        text: "choose-card:c_secret",
        joined: "install-c_secret",
        keyed: { c_secret: 1, c_open: 2 },
        // An id that merely starts with a hidden one is another card.
        other: "corp-hedge2",
      },
      secret,
    );
    expect(out).toEqual({
      one: null,
      list: [null, "c_open"],
      text: "choose-card:[hidden]",
      joined: "install-[hidden]",
      keyed: { c_open: 2 },
      other: "corp-hedge2",
    });
  });

  it("the Corp sees the Runner's grip ids while a card says the grip is revealed (Harishchandra Ent.; CR 1.21.3, 10.2.3b)", () => {
    const s = runnerTurn(fresh());
    setIdentity(s, "corp", "harishchandra-ent-where-youre-the-star");
    toHand(s, "runner", "sure-gamble", "sg-1");
    s.runner.tags = 1;
    const corp = engineIdView(s, "corp");
    expect(corp.opponent.revealedHand).toContain("sg-1");
    expect(canSeeCard(s, "sg-1", "corp")).toBe(true);
    s.runner.tags = 0;
    expect(seen(s, "corp")).not.toContain("sg-1");
  });

  it("the engine's own log is not part of any view (CR 10.2.2a)", () => {
    const s = rdAccess();
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      expect("log" in engineIdView(s, viewer)).toBe(false);
    }
  });
});

describe("the spectator sees open information only (CR 10.2.3a)", () => {
  it("the spectator sees no hand, no deck, no look and no facedown face", () => {
    const s = runnerTurn(fresh());
    toHand(s, "corp", "hedge-fund", "hq-1");
    toHand(s, "runner", "sure-gamble", "grip-1");
    installIce(s, "ice-wall", "iw-1", "hq", false);
    s.cards["hq-1"]!.lookedBy = "runner";
    const hidden = hiddenCards(s, "spectator");
    for (const id of ["hq-1", "grip-1"]) expect(hidden.ids.has(id)).toBe(true);
    expect(hidden.face.has("iw-1")).toBe(true);
    expect(hidden.ids.has("iw-1")).toBe(false);
    const view = seen(s, "spectator");
    for (const text of ["hq-1", "grip-1", "Hedge Fund", "Sure Gamble"]) {
      expect(view).not.toContain(text);
    }
    expect(view).toContain("iw-1");
  });
});

describe("reveals, looks and exposes are recorded as such (CR 1.21.2–1.21.4)", () => {
  it("AU Co.'s look at the top 3 of R&D is the Corp's look: the Corp sees them and the Runner does not (CR 1.21.2)", () => {
    const s = runnerTurn(fresh());
    setIdentity(s, "corp", "au-co-the-gold-standard-in-clones");
    stackRd(s, [
      ["hedge-fund", "rd-1"],
      ["ice-wall", "rd-2"],
      ["beanstalk-royalties", "rd-3"],
    ]);
    const au = s.corp.identityId;
    s.cards[au]!.powerCounters = 2;
    evalEffect(
      { state: s, sourceId: au },
      { op: "do", action: { kind: "remove_co_2_look_rd" } },
    );
    expect(s.looks?.at(-1)?.by).toBe("corp");
    expect(s.pendingChoice?.look).toBe(true);
    const corp = engineIdView(s, "corp").pendingChoice!;
    expect(anyOrder(corp.options.map((option) => option.id))).toEqual(
      anyOrder(["rd-1", "rd-2", "rd-3"]),
    );
    expect(seen(s, "runner")).not.toContain("Ice Wall");
  });

  it("the Corp sees nothing of R&D while Nihongai Grid only offers it a look, before it accepts (CR 1.21.2, 4.1.5)", () => {
    const s = runnerTurn(fresh());
    stackRd(s, [
      ["hedge-fund", "rd-1"],
      ["ice-wall", "rd-2"],
    ]);
    toHand(s, "corp", "beanstalk-royalties", "hq-1");
    // Nihongai Grid acts when the Runner has fewer than 6 credits.
    s.runner.credits = 0;
    put(s, "nihongai-grid", "ng-1", "corp:play-area");
    evalEffect(
      { state: s, sourceId: "ng-1" },
      { op: "do", action: { kind: "may_look_nihongai_top5_swap_hq" } },
    );
    expect(s.pendingChoice?.chooser).toBe("corp");
    const hidden = hiddenCards(s, "corp");
    for (const id of ["rd-1", "rd-2"]) expect(hidden.ids.has(id)).toBe(true);
    expect(s.pendingChoice?.look).toBeUndefined();
  });

  it("an exposed card is shown to both players until the ability finishes, then is facedown again (CR 1.21.4, 1.21.3, 1.21.6)", () => {
    const s = runnerTurn(fresh());
    installIce(s, "ice-wall", "iw-1", "hq", false);
    completeExpose(s, "iw-1");
    expect(s.cards["iw-1"]!.faceup).toBe(false);
    expect(s.reveals?.at(-1)?.revealedBy).toBe("runner");
    for (const viewer of ["runner", "spectator"] as const) {
      expect(canSeeCard(s, "iw-1", viewer)).toBe(true);
    }
    endLooksAndReveals(s);
    expect(canSeeCard(s, "iw-1", "runner")).toBe(false);
  });

  it('Tocsin\'s "reveal and trash this ice from HQ" cost shows it to both players, and Hyoubu Institute counts it (CR 1.21.3, 1.14.5a)', () => {
    let s = corpTurn(fresh());
    setIdentity(s, "corp", "hyoubu-institute-absolute-clarity");
    toHand(s, "corp", "tocsin", "toc-1");
    const use = paidAbility(s, "toc-1");
    expect(use).toBeDefined();
    s = must(s, use!);
    const reveal = s.reveals?.find((event) =>
      event.cards.some((c) => c.title === "Tocsin"),
    );
    expect(reveal?.revealedBy).toBe("corp");
    expect(
      s.turn.firstRevealMetPending || s.turn.firstRevealCreditUsedThisTurn,
    ).toBe(true);
    // Seen by the Runner, so it is trashed faceup (CR 4.4.6b).
    expect(s.cards["toc-1"]!.zone).toBe("corp:archives");
    expect(s.cards["toc-1"]!.faceup).toBe(true);
  });

  it("Hyoubu Institute counts a reveal the Corp carries out for a Runner card, and not one the Runner carries out for a Corp card (CR 1.14.5, 1.14.5a)", () => {
    const s = runnerTurn(fresh());
    setIdentity(s, "corp", "hyoubu-institute-absolute-clarity");
    toHand(s, "corp", "hedge-fund", "hq-1");
    toHand(s, "runner", "sure-gamble", "grip-1");
    put(s, "waiver", "waiver-1", "corp:play-area");
    revealCards(s, ["grip-1"], "waiver-1", undefined, "runner");
    expect(s.turn.firstRevealMetPending ?? false).toBe(false);
    put(s, "enhanced-vision", "ev-1", "runner:installed");
    evalEffect(
      { state: s, sourceId: "ev-1" },
      { op: "do", action: { kind: "reveal_random_hq_card" } },
    );
    expect(s.reveals?.at(-1)?.revealedBy).toBe("corp");
    expect(s.turn.firstRevealMetPending).toBe(true);
  });
});

describe("choices over hidden cards (CR 1.21.2, 8.7.1a, 10.2.2b)", () => {
  it("the Corp is asked which R&D card to take even when every card left has one title, so the Runner cannot tell (The Future is Now; CR 10.2.2b)", () => {
    const s = runnerTurn(fresh());
    stackRd(s, [
      ["hedge-fund", "rd-1"],
      ["hedge-fund", "rd-2"],
    ]);
    put(s, "the-future-is-now", "tfin-1", "corp:score");
    evalEffect(
      { state: s, sourceId: "tfin-1" },
      chooseCards({
        chooser: "corp",
        candidates: ["rd-1", "rd-2"],
        count: 1,
        purpose: "resume",
        label: "add to HQ",
        resume: { kind: "search_rd_any_card_to_hq" },
      }),
    );
    expect(s.pendingChoice?.chooser).toBe("corp");
    // The chooser looks at the deck cards on offer; the Runner does not
    // see that a choice is open over cards they could name (CR 8.7.1a).
    expect(s.pendingChoice?.look).toBe(true);
    expect(s.pendingChoice?.options.map((o) => o.label)).toContain(
      "Hedge Fund",
    );
    expect(seen(s, "runner")).not.toContain("Hedge Fund");
  });

  it("a held-over search shows the other seat neither its candidates nor how many there are (CR 8.7.2e, 10.2.2b)", () => {
    const s = runnerTurn(fresh());
    stackRd(s, [
      ["hedge-fund", "rd-1"],
      ["ice-wall", "rd-2"],
    ]);
    s.pendingEffectContinuation = {
      sourceId: s.corp.identityId,
      effects: [
        chooseCards({
          chooser: "corp",
          candidates: ["rd-1", "rd-2"],
          count: 1,
          purpose: "resume",
          search: true,
          resume: { kind: "search_rd_any_card_to_hq" },
        }),
      ],
    };
    const runner = engineIdView(s, "runner").pendingEffectContinuation;
    expect(runner?.effects).toEqual([]);
    expect(seen(s, "runner")).not.toContain("rd-1");
  });
});

describe("Subliminal Messaging's private offer (decided 2026-11-21)", () => {
  /** The Runner ends a turn with no run; Archives holds one facedown card. */
  function corpTurnWith(defId: string): GameState {
    const s = runnerTurn(fresh());
    putCard(s, defId, "corp:archives", { id: "arch-1" }).faceup = false;
    return toCorpTurn(s);
  }

  function runnerSees(s: GameState) {
    const view = engineIdView(s, "runner");
    return {
      timingKey: view.timingKey,
      handCount: view.opponent.handCount,
      pendingChoice: view.pendingChoice,
      pendingAbilities: view.pendingAbilities,
      reactionStack: view.reactionStack.length,
      archives: view.opponent.discardPileFaceup,
    };
  }

  it("the Corp's turn waits at the same step whether or not the facedown card in Archives is Subliminal Messaging, so the Runner cannot tell (CR 10.2.2b, 10.2.3a)", () => {
    const offer = corpTurnWith("subliminal-messaging");
    const other = corpTurnWith("hedge-fund");
    expect(offer.pendingChoice?.chooser).toBe("corp");
    expect(other.pendingChoice?.chooser).toBe("corp");
    expect(runnerSees(other)).toEqual(runnerSees(offer));
    expect(engineIdView(other, "runner").pendingChoice).toBeNull();
  });

  it("the Corp weighs Subliminal Messaging's offer when its turn begins, before its mandatory draw, and then draws once (CR 9.6.9, 5.3.2)", () => {
    for (const defId of ["subliminal-messaging", "hedge-fund"]) {
      let s = corpTurnWith(defId);
      expect(s.timingKey).toBe("corp.turnBegins");
      const before = s.corp.hand.length;
      for (let i = 0; i < 4 && s.pendingChoice; i++) {
        const option =
          s.pendingChoice.options.find((o) =>
            ["decline", "continue"].includes(o.id),
          ) ?? s.pendingChoice.options[0]!;
        s = must(s, { type: "choose_option", optionId: option.id });
      }
      s = drive(s, atCorpAction);
      expect(s.corp.hand.length - before).toBe(1);
    }
  });
});
