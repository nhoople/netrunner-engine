/**
 * Costs that a card asks for, at the edges of what can be paid: Plutus's two
 * additional rez costs, a rez whose cost needs an answer before the rest of
 * the instruction goes on, Jemison Astronautics with nothing installed, an
 * agenda worth 0 points, and the basic action to remove a tag.
 *
 * Set directly: the cards on the table, the credits, the tags and the clicks,
 * since how they got there is not what these tests are about.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  createInitialState,
  evalEffect,
  fx,
} from "../../../src/index.js";
import type { Effect, GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { firstClickMustTakeAction } from "../../../src/state/turnAndActions/firstClickMust.js";
import { afterWaitingRez, rezCard } from "../../../src/state/rez/rez.js";
import { canPayAll } from "../../../src/state/keywordsAndCredits/payability.js";
import { agendaWorth } from "../../../src/state/turnAndActions/scoring.js";
import { newGame, toRunnerAction } from "../../helpers/game.js";
import {
  hostCard,
  newRemote,
  putCard,
  replaceIdentity,
} from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

const optionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

/** The Corp's action, with `credits` and one remote server. */
function corpTurn(credits: number): GameState {
  const s = createInitialState();
  newRemote(s, "remote-1");
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = credits;
  s.priorityStack = [];
  return s;
}

function card(s: GameState, defId: string, id: string, zone: ZoneId) {
  return putCard(s, defId, zone, { id });
}

function runKind(s: GameState, sourceId: string, kind: string, extra = {}) {
  return evalEffect({ state: s, sourceId }, fx.do({ kind, ...extra } as never));
}

const choose = (s: GameState, optionId: string) =>
  step(s, { type: "choose_option", optionId });

describe("Plutus: forfeit 1 agenda or reveal and trash 3 cards from HQ as an additional cost to rez (CR 1.16.10b)", () => {
  /** Plutus unrezzed, `inHq` cards in HQ and `scored` agendas. */
  function plutus(inHq: number, scored: number): GameState {
    const s = corpTurn(10);
    card(s, "plutus", "plutus-1", "server:remote-1:root");
    for (let i = 0; i < inHq; i += 1) {
      card(s, "hedge-fund", `hq-${i}`, "corp:hq");
    }
    for (let i = 0; i < scored; i += 1) {
      card(s, "hostile-takeover", `scored-${i}`, "corp:score");
    }
    return s;
  }
  const PAY = "pay_rez_additional_cost";
  const TRASH = "trash-hq-3";

  it("with 2 cards in HQ and a scored agenda, only the forfeit can be paid (CR 1.16.1)", () => {
    const s = plutus(2, 1);
    expect(runKind(s, "plutus-1", PAY).ok).toBe(true);
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Forfeit Hostile Takeover",
    ]);
  });

  it("with 2 cards in HQ and no scored agenda, neither can be paid (CR 1.16.1)", () => {
    const s = plutus(2, 0);
    const r = runKind(s, "plutus-1", PAY);
    expect(r.ok).toBe(false);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.hand).toHaveLength(2);
  });

  it("what follows an ability's rez waits until all 3 cards are trashed and Plutus is rezzed, and happens once (CR 8.1.2e)", () => {
    let s = plutus(4, 1);
    expect(rezCard(s, "plutus-1", { sourceId: "plutus-1" }).ok).toBe(true);
    const then = fx.gainCredits("corp", 7);
    expect(afterWaitingRez(s, "hq-0", "hq-0", then)).toBe(false);
    expect(afterWaitingRez(s, "plutus-1", "plutus-1", then)).toBe(true);
    // Plutus's rez cost is 0.
    const before = s.corp.credits;
    s = choose(s, TRASH);
    for (const id of ["hq-0", "hq-1", "hq-2"]) {
      expect(s.cards["plutus-1"]!.rezzed).toBe(false);
      expect(s.corp.credits).toBe(before);
      s = choose(s, `choose-card:${id}`);
    }
    expect(s.corp.hand).toEqual(["hq-3"]);
    expect(s.corp.scoreArea).toEqual(["scored-0"]);
    expect(s.cards["plutus-1"]!.rezzed).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(before + 7);
  });

  it("the Corp picks the 3 cards before any part of the cost is paid: Hacktivist Meeting's random card is still in HQ (CR 1.16.10b)", () => {
    let s = plutus(6, 1);
    // A current stays in the play area while it is active (CR 3.6.3e).
    card(s, "hacktivist-meeting", "hacktivist", "runner:play-area");
    expect(rezCard(s, "plutus-1", { sourceId: "plutus-1" }).ok).toBe(true);
    s = choose(
      s,
      s.pendingChoice!.options.find((o) => o.id.startsWith("trash-hq"))!.id,
    );
    for (const id of ["hq-0", "hq-1", "hq-2"]) {
      expect(s.corp.hand).toHaveLength(6);
      s = choose(s, `choose-card:${id}`);
    }
    // 3 picked and 1 at random.
    expect(s.corp.hand).toHaveLength(2);
    expect(s.cards["plutus-1"]!.rezzed).toBe(true);
  });

  it("with no choice open, nothing is left to follow the rez", () => {
    const s = plutus(4, 1);
    const then = fx.gainCredits("corp", 7);
    expect(afterWaitingRez(s, "plutus-1", "plutus-1", then)).toBe(false);
  });
});

describe("what follows an ability's rez, when the Corp must first choose how to pay for it (CR 1.16.10b, 8.1.2e)", () => {
  /** The choice that `defId`'s rez opened, with 7 credits to follow the rez. */
  function rezChoice(defId: string, onDecline?: Effect): GameState {
    const s = corpTurn(20);
    s.runner.tags = 1;
    card(s, "hostile-takeover", "scored", "corp:score");
    card(s, defId, "ice", "server:remote-1:ice");
    const options = { sourceId: "ice", ...(onDecline && { onDecline }) };
    expect(rezCard(s, "ice", options).ok).toBe(true);
    expect(s.cards["ice"]!.rezzed).toBe(false);
    const then = fx.gainCredits("corp", 7);
    expect(afterWaitingRez(s, "ice", "ice", then)).toBe(true);
    return s;
  }

  it("Valentão: the tag is removed, the ice is rezzed, then the rest happens once", () => {
    const at = rezChoice("valentao");
    const tag = at.pendingChoice!.options.find((o) => o.label.includes("tag"));
    const s = choose(at, tag!.id);
    expect(s.cards["ice"]!.rezzed).toBe(true);
    expect(s.runner.tags).toBe(0);
    expect(s.corp.credits).toBe(20 - 5 + 7);
  });

  it("Archer: when the Corp declines to forfeit an agenda, the ice stays unrezzed and only the decline's own step happens (CR 1.16.4c)", () => {
    const at = rezChoice("archer", fx.gainCredits("corp", 1));
    const s = choose(at, "rez-decline");
    expect(s.cards["ice"]!.rezzed).toBe(false);
    expect(s.corp.scoreArea).toEqual(["scored"]);
    expect(s.corp.credits).toBe(20 + 1);
  });
});

describe('Reanimation Protocol onto a server with Amazon Industrial Zone: "If you rezzed a piece of non-liability ice this way" is about its own rez (CR 1.2.1)', () => {
  it("rezzing Archer with Amazon Industrial Zone's ability gives the Corp no bad publicity", () => {
    let s = corpTurn(20);
    card(s, "amazon-industrial-zone", "aiz", "server:remote-1:root").rezzed =
      true;
    card(s, "hostile-takeover", "scored", "corp:score");
    card(s, "archer", "ice", "corp:archives");
    card(s, "reanimation-protocol", "protocol", "corp:hq");
    s = step(s, { type: "play_operation", cardId: "protocol" });
    s = choose(s, "choose-card:ice");
    s = choose(s, "install-dest:remote-1");
    s = choose(s, "split-install:0");
    expect(optionIds(s)).toEqual(["aiz-rez:ice", "decline"]);
    s = choose(s, "aiz-rez:ice");
    if (optionIds(s).includes("rez-additional:scored")) {
      s = choose(s, "rez-additional:scored");
    }
    expect(s.cards["ice"]!.rezzed).toBe(true);
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.corp.badPublicity ?? 0).toBe(0);
  });
});

describe("Reanimation Protocol, when the Corp declines the ice's additional cost (CR 1.16.4c)", () => {
  it("Archer is installed but not rezzed, and the Corp takes no bad publicity", () => {
    let s = corpTurn(20);
    card(s, "hostile-takeover", "scored", "corp:score");
    card(s, "archer", "ice", "corp:archives");
    card(s, "reanimation-protocol", "protocol", "corp:hq");
    s = step(s, { type: "play_operation", cardId: "protocol" });
    s = choose(s, "choose-card:ice");
    s = choose(s, "install-dest:hq");
    s = choose(s, "split-install:0");
    expect(optionIds(s)).toEqual(["rez-additional:scored", "rez-decline"]);
    s = choose(s, "rez-decline");
    expect(s.cards["ice"]!.rezzed).toBe(false);
    expect(s.corp.scoreArea).toEqual(["scored"]);
    expect(s.corp.badPublicity ?? 0).toBe(0);
  });
});

describe("Jemison Astronautics with no installed card to choose (CR 1.15.2c, 1.15.2e)", () => {
  it("nothing can take the advancement counters, so the Corp is asked nothing", () => {
    const s = corpTurn(5);
    const JEMISON = "jemison-astronautics-sacrifice-audacity-success";
    replaceIdentity(s, "corp", card(s, JEMISON, "jem", "corp:identity").id);
    const r = runKind(s, s.corp.identityId, "place_advancements_on_forfeit", {
      agendaPoints: 1,
    });
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
  });
});

describe("Project Vacheron is worth 0 agenda points only in the Runner's score area with an agenda counter on it (CR 1.2.1)", () => {
  function vacheron(zone: ZoneId, counters: number): GameState {
    const s = corpTurn(5);
    card(s, "project-vacheron", "vac", zone).agendaCounters = counters;
    return s;
  }

  it("the last agenda counter still makes it worth 0 to the Runner", () => {
    expect(agendaWorth(vacheron("runner:score", 1), "vac", "runner")).toBe(0);
    expect(agendaWorth(vacheron("runner:score", 0), "vac", "runner")).toBe(3);
  });

  it("agenda counters do not lower what it is worth to the Corp", () => {
    expect(agendaWorth(vacheron("corp:score", 1), "vac", "corp")).toBe(3);
  });
});

describe("Always Be Running: a click spent outside an action never takes the basic action to run (CR 1.16.1c)", () => {
  it("so the first click is refused as the turn begins and left to the action itself in the action step", () => {
    const s = toRunnerAction(newGame({}));
    card(s, "always-be-running", "abr", "runner:installed");
    expect(s.run).toBeNull();
    expect(firstClickMustTakeAction(s, "runner")).toBe(false);
    s.timingKey = "runner.turnBegins";
    expect(firstClickMustTakeAction(s, "runner")).toBe(true);
    expect(firstClickMustTakeAction(s, "corp")).toBe(false);
  });
});

describe("the basic action to remove a tag (CR 5.2.7g)", () => {
  it("is refused with no click to spend, and takes neither tag nor credits (CR 1.16.1)", () => {
    const s = toRunnerAction(newGame({}));
    s.runner.tags = 1;
    s.runner.credits = 5;
    s.runner.clicks = 0;
    expect(applyAction(s, { type: "basic_remove_tag" }).ok).toBe(false);
    s.runner.clicks = 1;
    const after = step(s, { type: "basic_remove_tag" });
    expect(after.runner.tags).toBe(0);
    expect(after.runner.credits).toBe(3);
  });
});

describe("Wanton Destruction: the clicks are spent, or nothing happens (CR 1.16.1)", () => {
  it("with fewer clicks than it asks for, no click is spent and HQ keeps its cards", () => {
    const s = toRunnerAction(newGame({ hq: ["hedge-fund", "hedge-fund"] }));
    s.runner.clicks = 1;
    card(s, "wanton-destruction", "wanton", "runner:heap");
    const hq = [...s.corp.hand];
    const kind = "spend_wanton_clicks_trash_hq";
    const r = runKind(s, "wanton", kind, { amount: 2 });
    expect(r).toMatchObject({ ok: false, error: "Not enough clicks." });
    expect(!r.ok && r.cites?.length).toBeGreaterThan(0);
    expect(s.runner.clicks).toBe(1);
    expect(s.corp.hand).toEqual(hq);
  });
});

describe("Awakening Center rezzing a hosted Enforcer 1.0, whose cost asks which agenda to forfeit (CR 1.16.10b, 8.1.2e)", () => {
  /** The Corp has agreed to rez Enforcer 1.0 during a run on its server. */
  function rezEnforcer(agendas: number): GameState {
    let s = toRunnerAction(newGame({}));
    newRemote(s, "remote-1");
    // Never rezzed: the Runner passes it, and so all of the server's ice.
    card(s, "ice-wall", "wall", "server:remote-1:ice");
    card(s, "awakening-center", "ac", "server:remote-1:root").rezzed = true;
    hostCard(s, "enforcer-1-0", "ac", { id: "enforcer" });
    for (let i = 0; i < agendas; i += 1) {
      card(s, "hostile-takeover", `scored-${i}`, "corp:score");
    }
    s.corp.credits = 5;
    s = step(s, { type: "basic_run", serverId: "remote-1" });
    s = walk(s, (x) => optionIds(x).includes("awakening-rez:enforcer"));
    return choose(s, "awakening-rez:enforcer");
  }
  const meets = (s: GameState) =>
    walk(s, (x) => x.run?.encounter?.iceId === "enforcer" || !x.run);

  it("the Runner encounters it once the Corp has chosen the agenda and it is rezzed", () => {
    let s = rezEnforcer(2);
    expect(s.cards["enforcer"]!.rezzed).toBe(false);
    s = choose(
      s,
      optionIds(s).find((id) => id.includes("scored-1"))!,
    );
    expect(s.corp.scoreArea).toEqual(["scored-0"]);
    expect(s.cards["enforcer"]!.rezzed).toBe(true);
    expect(s.run?.awakeningCenterHostedIceIds).toEqual(["enforcer"]);
    expect(meets(s).run?.encounter?.iceId).toBe("enforcer");
  });
});

describe("What a cost still needs before it can be paid (CR 1.16.1)", () => {
  const payable = (s: GameState, payer: "corp" | "runner", effect: Effect) =>
    canPayAll(s, payer, [{ effect, sourceId: "source-1" }]);

  it("with Always Be Running, the first click can be lost for a cost and cannot be spent on one (CR 1.11.3b, 1.16.1c)", () => {
    const s = toRunnerAction(newGame({ hq: ["hedge-fund"] }));
    card(s, "always-be-running", "source-1", "runner:installed");
    s.timingKey = "runner.turnBegins";
    const click = { kind: "lose_clicks", side: "runner", amount: 1 } as const;
    expect(payable(s, "runner", fx.do(click))).toBe(true);
    expect(payable(s, "runner", fx.do({ ...click, spent: true }))).toBe(false);
  });

  it("an agenda that is not in the Corp's score area cannot be forfeited (CR 8.2.5)", () => {
    const s = corpTurn(5);
    card(s, "archer", "source-1", "server:remote-1:ice");
    card(s, "hostile-takeover", "scored-1", "corp:score");
    card(s, "hostile-takeover", "in-hq", "corp:hq");
    const forfeit = (cardId: string) =>
      fx.do({ kind: "forfeit_scored_agenda", cardId });
    expect(payable(s, "corp", forfeit("scored-1"))).toBe(true);
    expect(payable(s, "corp", forfeit("in-hq"))).toBe(false);
  });

  it("each card chosen for the cost must still be in HQ (CR 1.16.1)", () => {
    const s = corpTurn(5);
    card(s, "plutus", "source-1", "server:remote-1:root");
    card(s, "hedge-fund", "hq-1", "corp:hq");
    card(s, "hedge-fund", "gone-1", "corp:archives");
    const chosen = (...candidates: string[]): Effect =>
      fx.do({
        kind: "choose_cards",
        chooser: "corp",
        candidates,
        count: candidates.length,
        purpose: "reveal_trash_hq",
      } as never);
    expect(payable(s, "corp", chosen("hq-1"))).toBe(true);
    expect(payable(s, "corp", chosen("hq-1", "gone-1"))).toBe(false);
  });
});

describe("Qianju PT: “you may lose [click]. If you do, …” (CR 1.11.3b)", () => {
  it("with no click to lose, no tag is prevented", () => {
    const preventedWith = (clicks: number) => {
      const s = toRunnerAction(newGame({ hq: ["hedge-fund"] }));
      card(s, "qianju-pt", "qianju-1", "runner:installed");
      s.runner.clicks = clicks;
      expect(
        runKind(s, "qianju-1", "lose_qianju_click_prevent_tag_until_next_turn")
          .ok,
      ).toBe(true);
      return s.runner.tagsPreventedNextTime ?? 0;
    };
    expect(preventedWith(1)).toBe(1);
    expect(preventedWith(0)).toBe(0);
  });
});
