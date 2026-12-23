/**
 * The seat filter's branches, one rule each (FX-card-id, 2026-12-01).
 *
 * Area 4 left surviving mutants in `seatVisibility.ts` (82.7%). Each test
 * here pins one branch of the filter to the rule it follows, so a change to
 * that branch fails a test whose name says what a seat may or may not see.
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
import type { Viewer } from "../../../src/state/types/publicView.js";
import { hostCard } from "../../../src/state/hostingAndTrash/host.js";
import {
  choiceHiddenFrom,
  hiddenCards,
  hostedCardViews,
  openCardName,
  redactSecretIds,
  runnerSeesAccessedCard,
  seatPendingView,
  stringsIn,
} from "../../../src/state/visibility/seatVisibility.js";
import { openPendingChoose } from "../../../src/state/triggers/pendingChoice.js";
import { fx } from "../../../src/effects/ir/fx.js";
import { leaveZoneLists, moveCard } from "../../../src/state/zones.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import {
  corpTurn,
  fresh,
  must,
  runnerTurn,
  setIdentity,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const sees = (s: GameState, id: string, viewer: Viewer) =>
  !hiddenCards(s, viewer).face.has(id);
const holds = (s: GameState, id: string, viewer: Viewer) =>
  !hiddenCards(s, viewer).ids.has(id);

/** Pass and continue until the Runner may access a card. */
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

function access(s: GameState, cardId: string): GameState {
  return must(s, { type: "access_card", cardId });
}

/**
 * The Runner plays Legwork on HQ, which holds two PAD Campaigns and an
 * unrezzed Ash 2X3ZB9CY in its root, and accesses Ash, then `hq-a`, and
 * is accessing `hq-b`. Each has a trash cost, so each access waits.
 */
function hqBreachOfThree(): GameState {
  let s = runnerTurn(fresh());
  putCard(s, "pad-campaign", "corp:hq", { id: "hq-a" });
  putCard(s, "pad-campaign", "corp:hq", { id: "hq-b" });
  putCard(s, "ash-2x3zb9cy", "server:hq:root", { id: "ash" });
  putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
  putCard(s, "legwork", "runner:grip", { id: "lw" });
  s = toAccess(must(s, { type: "play_event", cardId: "lw", serverId: "hq" }));
  s = must(access(s, "ash"), { type: "finish_access" });
  s = must(accessFromHq(toAccess(s), "hq-a"), { type: "finish_access" });
  s = accessFromHq(toAccess(s), "hq-b");
  expect(s.run?.accessingCardId).toBe("hq-b");
  return s;
}

describe("the Runner keeps seeing what it accessed only while it is the same object (CR 7.3.1a, 1.12.1)", () => {
  it("an HQ card accessed earlier in the breach stays visible, read from its own access record (CR 7.3.1a)", () => {
    const s = hqBreachOfThree();
    expect(s.run?.accessedCardZones?.[0]?.cardId).toBe("ash");
    expect(runnerSeesAccessedCard(s, "hq-a")).toBe(true);
    expect(sees(s, "hq-a", "runner")).toBe(true);
    expect(sees(s, "hq-a", "spectator")).toBe(false);
  });

  it("an installed card accessed this breach stays visible when it is hosted, the play area being one zone (CR 4.6.1, 1.13.12)", () => {
    const s = hqBreachOfThree();
    hostCard(s, "ash", "wall");
    expect(s.cards["ash"]!.zone).toBe("hosted:wall");
    expect(runnerSeesAccessedCard(s, "ash")).toBe(true);
    // Back to HQ it is a new object (CR 1.12.1).
    moveCard(s, "ash", "corp:hq");
    expect(runnerSeesAccessedCard(s, "ash")).toBe(false);
    expect(sees(s, "ash", "runner")).toBe(false);
  });

  it("a card that is gone is not seen, and asking does not fail", () => {
    const s = hqBreachOfThree();
    delete s.cards["hq-a"];
    expect(runnerSeesAccessedCard(s, "hq-a")).toBe(false);
  });
});

describe("a card that must be revealed while accessed in R&D (CR 1.21.7)", () => {
  it("is shown to both players only while it is the card being accessed (CR 1.21.7, 1.21.6)", () => {
    let s = runnerTurn(fresh());
    s.runner.credits = 20;
    for (const id of ["rd-3", "rd-2", "rd-1"]) {
      putCard(s, "pad-campaign", "corp:rd", { id, index: 0 });
    }
    s.cards["rd-1"]!.mustRevealWhenAccessedFromRd = true;
    putCard(s, "the-makers-eye", "runner:grip", { id: "eye" });
    s = toAccess(
      must(s, { type: "play_event", cardId: "eye", serverId: "rd" }),
    );
    const first = legalActions(s).find((a) => a.type === "access_card")!;
    s = must(s, first);
    expect(s.run?.accessingCardId).toBe("rd-1");
    expect(sees(s, "rd-1", "corp")).toBe(true);
    s = must(s, { type: "finish_access" });
    s = toAccess(s);
    s = must(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    expect(s.run?.accessingCardId).toBe("rd-2");
    expect(sees(s, "rd-1", "corp")).toBe(false);
    expect(sees(s, "rd-1", "spectator")).toBe(false);
  });
});

describe("faces and ids by zone (CR 1.21, 4.1.5, 10.2.2a)", () => {
  it("an identity is open to every viewer whatever its face flag says (CR 4.6.1, 10.2.3a)", () => {
    const s = corpTurn(fresh());
    s.cards[s.corp.identityId]!.faceup = false;
    s.cards[s.corp.identityId]!.rezzed = false;
    for (const viewer of ["runner", "spectator"] as const) {
      expect(sees(s, s.corp.identityId, viewer)).toBe(true);
    }
  });

  it("a card taken from a deck is hidden from everyone until it is revealed, and a look keeps it the looker's (CR 1.21.6, 1.21.2)", () => {
    const s = corpTurn(fresh());
    putCard(s, "hedge-fund", "corp:rd", { id: "taken" });
    putCard(s, "sure-gamble", "runner:stack", { id: "stack-taken" });
    leaveZoneLists(s, "taken");
    leaveZoneLists(s, "stack-taken");
    for (const id of ["taken", "stack-taken"]) {
      const card = s.cards[id]!;
      card.faceup = false;
      for (const viewer of ["corp", "runner", "spectator"] as const) {
        expect(holds(s, id, viewer)).toBe(false);
      }
      card.faceup = true;
      for (const viewer of ["corp", "runner", "spectator"] as const) {
        expect(sees(s, id, viewer)).toBe(true);
      }
      card.lookedBy = "runner";
      expect(sees(s, id, "runner")).toBe(true);
      expect(holds(s, id, "corp")).toBe(false);
      expect(holds(s, id, "spectator")).toBe(false);
    }
  });

  it("a card in the stack is hidden from everyone, the Runner included, though Runner cards carry a faceup flag (CR 4.1.5, 1.21.1a)", () => {
    const s = corpTurn(fresh());
    putCard(s, "sure-gamble", "runner:stack", { id: "deep-runner" });
    expect(s.cards["deep-runner"]!.faceup).toBe(true);
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      expect(holds(s, "deep-runner", viewer)).toBe(false);
    }
  });

  it("a revealed grip shows the Runner's cards, never the Corp's HQ (CR 1.21.3, 10.2.3b, 10.2.2a)", () => {
    const s = runnerTurn(fresh());
    setIdentity(s, "corp", "harishchandra-ent-where-youre-the-star");
    s.runner.tags = 1;
    putCard(s, "sure-gamble", "runner:grip", { id: "grip-card" });
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    expect(sees(s, "grip-card", "corp")).toBe(true);
    expect(sees(s, "grip-card", "spectator")).toBe(true);
    expect(holds(s, "hq-card", "runner")).toBe(false);
    expect(holds(s, "hq-card", "spectator")).toBe(false);
    s.runner.tags = 0;
    expect(holds(s, "grip-card", "corp")).toBe(false);
  });
});

describe("naming hidden cards by where they are (CR 4.6.3, 10.2.3a)", () => {
  it("a facedown card in Archives' root is named by its server", () => {
    const s = corpTurn(fresh());
    putCard(s, "ash-2x3zb9cy", "server:archives:root", { id: "up" });
    expect(openCardName(s, "up", "runner")).toBe(
      "the facedown card in the root of Archives",
    );
  });

  it("a facedown card in a remote's root is named by the remote's number", () => {
    let s = corpTurn(fresh());
    putCard(s, "pad-campaign", "corp:hq", { id: "remote-asset" });
    s = must(s, {
      type: "basic_install",
      cardId: "remote-asset",
      destination: { kind: "new_remote" },
    });
    const server = s.cards["remote-asset"]!.zone.split(":")[1]!;
    expect(openCardName(s, "remote-asset", "runner")).toBe(
      `the facedown card in the root of Remote ${server.replace("remote-", "")}`,
    );
  });

  it("only facedown cards in a root are counted when one is named", () => {
    const s = corpTurn(fresh());
    putCard(s, "ash-2x3zb9cy", "server:hq:root", { id: "open-up" });
    s.cards["open-up"]!.rezzed = true;
    putCard(s, "ash-2x3zb9cy", "server:hq:root", { id: "down-up" });
    expect(openCardName(s, "down-up", "runner")).toBe(
      "the facedown card in the root of HQ",
    );
  });

  it("only facedown hosted cards are counted when one is named", () => {
    const s = corpTurn(fresh());
    putCard(s, "ice-wall", "server:hq:ice", { id: "host" });
    s.cards["host"]!.rezzed = true;
    putCard(s, "hedge-fund", "corp:hq", { id: "open-guest" });
    putCard(s, "hedge-fund", "corp:hq", { id: "down-guest" });
    hostCard(s, "open-guest", "host");
    hostCard(s, "down-guest", "host");
    s.cards["open-guest"]!.faceup = true;
    s.cards["down-guest"]!.faceup = false;
    expect(openCardName(s, "down-guest", "runner")).toBe(
      "a facedown card hosted on Ice Wall",
    );
  });

  it("the top card of R&D is named as the first from the top (CR 4.2.3)", () => {
    const s = corpTurn(fresh());
    putCard(s, "hedge-fund", "corp:rd", { id: "top", index: 0 });
    expect(openCardName(s, "top", "runner")).toBe(
      "the card 1 from the top of R&D",
    );
  });
});

describe("hosted cards and the strings a payload names", () => {
  it("a missing host, a host with nothing hosted, and a hosted id with no card give no rows (CR 4.6.5)", () => {
    const s = corpTurn(fresh());
    const hidden = hiddenCards(s, "runner");
    expect(hostedCardViews(s, "nobody", hidden)).toEqual([]);
    putCard(s, "ice-wall", "server:hq:ice", { id: "bare" });
    expect(s.cards["bare"]!.hostedCardIds).toBeUndefined();
    expect(hostedCardViews(s, "bare", hidden)).toEqual([]);
    putCard(s, "hedge-fund", "corp:hq", { id: "guest" });
    hostCard(s, "guest", "bare");
    delete s.cards["guest"];
    expect(hostedCardViews(s, "bare", hidden)).toEqual([]);
  });

  it("every string inside arrays and objects is found, and nulls and numbers are skipped", () => {
    const out = new Set<string>();
    stringsIn({ a: ["x", { b: "y" }], n: 3, z: null }, out);
    expect([...out].sort()).toEqual(["x", "y"]);
  });

  it("an id is taken out whole, each time it appears, even when another id starts with it or it holds pattern characters (CR 10.2.2a)", () => {
    const secret = new Set(["ice-wall", "ice-wall-2", "a.b"]);
    expect(redactSecretIds("see ice-wall-2 and ice-wall", secret)).toBe(
      "see [hidden] and [hidden]",
    );
    expect(redactSecretIds("a.b or aXb", secret)).toBe("[hidden] or aXb");
  });
});

describe("pending abilities and choices in a seat's view (CR 9.2.8d, 10.2.2a)", () => {
  /** A facedown Runner card the Corp may not see, and a Corp HQ card the Runner may not. */
  function withHidden(): GameState {
    const s = corpTurn(fresh());
    putCard(s, "corroder", "runner:installed", { id: "rfd" });
    s.cards["rfd"]!.faceup = false;
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-only" });
    // An upgrade: a central server's root holds no asset (CR 4.6.6e).
    putCard(s, "mumbad-city-grid", "server:hq:root", { id: "root-down" });
    return s;
  }

  function instance(
    id: string,
    sourceId: string,
    controller: "corp" | "runner",
    payload?: { kind: "reveal_drawn_card"; cardId: string },
  ) {
    return {
      id,
      abilityKey: "k",
      sourceId,
      controller,
      mandatory: true,
      status: "pending" as const,
      independentOfSource: false,
      windowId: null,
      ...(payload ? { payload } : {}),
    };
  }

  it("a seat always sees its own pending abilities, even from a card it may not see", () => {
    const s = withHidden();
    s.pendingAbilities.push(instance("mine", "rfd", "corp"));
    s.pendingAbilities.push(instance("theirs", "rfd", "runner"));
    const corp = seatPendingView(s, "corp");
    expect(corp.pendingAbilities.map((p) => p.id)).toEqual(["mine"]);
  });

  it("a payload naming a card in a hand is left out, one naming a facedown installed card is kept (CR 10.2.3a)", () => {
    const s = withHidden();
    s.pendingAbilities.push(
      instance("hand", s.corp.identityId, "corp", {
        kind: "reveal_drawn_card",
        cardId: "hq-only",
      }),
    );
    s.pendingAbilities.push(
      instance("root", s.corp.identityId, "corp", {
        kind: "reveal_drawn_card",
        cardId: "root-down",
      }),
    );
    const runner = seatPendingView(s, "runner").pendingAbilities;
    expect(runner.map((p) => p.id)).toEqual(["hand", "root"]);
    expect(runner.find((p) => p.id === "hand")?.payload).toBeUndefined();
    expect(runner.find((p) => p.id === "root")?.payload).toBeDefined();
  });

  it("a held-over effect whose source is gone stays in view", () => {
    const s = withHidden();
    s.pendingEffectContinuation = { sourceId: "gone", effects: [] };
    expect(
      seatPendingView(s, "runner").pendingEffectContinuation?.sourceId,
    ).toBe("gone");
  });

  it("a choice is hidden only from the other seat, only when it names a hidden instance, and never when shown to the opponent (CR 10.2.2b, 10.2.3b)", () => {
    const s = withHidden();
    expect(choiceHiddenFrom(s, "runner")).toBe(false);
    s.pendingAbilities.push(instance("secret", "root-down", "corp"));
    openPendingChoose(s, {
      sourceId: "root-down",
      chooser: "corp",
      options: [
        { id: "plain", label: "Plain", effect: fx.do({ kind: "jack_out" }) },
      ],
    });
    // The open instance is not named by any option: the choice is open.
    expect(choiceHiddenFrom(s, "runner")).toBe(false);
    s.pendingChoice!.options.push({
      id: "order",
      label: "Order",
      effect: fx.do({ kind: "resolve_pending_ability", pendingId: "secret" }),
    });
    expect(choiceHiddenFrom(s, "runner")).toBe(true);
    expect(choiceHiddenFrom(s, "corp")).toBe(false);
    s.pendingChoice!.shownToOpponent = true;
    expect(choiceHiddenFrom(s, "runner")).toBe(false);
  });

  it("the chooser always sees its own choice, even one naming the other seat's instance it may not know of (CR 9.2.8d)", () => {
    const s = withHidden();
    s.pendingAbilities.push(instance("runner-secret", "rfd", "runner"));
    openPendingChoose(s, {
      sourceId: s.corp.identityId,
      chooser: "corp",
      options: [
        {
          id: "order",
          label: "Order",
          effect: fx.do({
            kind: "resolve_pending_ability",
            pendingId: "runner-secret",
          }),
        },
      ],
    });
    expect(choiceHiddenFrom(s, "corp")).toBe(false);
  });
});
