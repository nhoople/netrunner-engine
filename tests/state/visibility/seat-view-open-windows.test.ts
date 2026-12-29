/**
 * What `getPublicView` (`src/api/library.ts`) sends each seat while a
 * sabotage, an interrupt window, a draw, a run or a revealed grip is open.
 * Mutation testing found these fields unchecked once it read the whole file
 * (slice 15a of the CR audit).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  fx,
  getPublicView,
} from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SEATS = ["corp", "runner", "spectator"] as const;

describe("a sabotage while the Corp is picking cards from HQ (CR 10.12.2)", () => {
  /** Chastushka's run on HQ succeeds: sabotage 4, the Corp to pick. */
  function sabotage(): GameState {
    let s = endTurn(
      newGame({
        corpIdentity: "nbn-making-news",
        hq: ["hostile-takeover", "pad-campaign", "hedge-fund"],
        rd: Array<string>(8).fill("hedge-fund"),
        grip: ["chastushka"],
      }),
    );
    s = act(toRunnerAction(s), {
      type: "play_event",
      cardId: "chastushka-1",
      serverId: "hq",
    });
    s = walk(s, (x) => !!x.pendingSabotage);
    expect(s.pendingSabotage?.amount).toBe(4);
    return s;
  }

  it("the Corp sees the cards it has picked so far; the Runner and a spectator are told only the amount, not even that a card was picked (CR 10.2.2a, 10.12.2)", () => {
    const before = sabotage();
    const after = act(before, {
      type: "choose_option",
      optionId: "sabotage-hq:hostile-takeover-1",
    });
    expect(after.pendingSabotage?.picked).toEqual(["hostile-takeover-1"]);

    expect(engineIdView(after, "corp").pendingSabotage).toEqual({
      sourceId: "chastushka-1",
      amount: 4,
      picked: ["hostile-takeover-1"],
    });
    for (const seat of ["runner", "spectator"] as const) {
      const shown = engineIdView(after, seat).pendingSabotage;
      expect(shown).toEqual({ sourceId: "chastushka-1", amount: 4 });
      expect(shown).not.toHaveProperty("picked");
      expect(shown).toEqual(engineIdView(before, seat).pendingSabotage);
    }
  });

  it("the options the Runner and a spectator are shown carry no effect of the Corp's: each is a gain of 0 credits (CR 10.2.2a)", () => {
    const s = sabotage();
    for (const [seat, side] of [
      ["runner", "runner"],
      ["spectator", "corp"],
    ] as const) {
      const options = engineIdView(s, seat).pendingChoice!.options;
      expect(options.length).toBeGreaterThan(0);
      for (const option of options) {
        expect(option.effect).toEqual({
          op: "do",
          action: { kind: "gain_credits", side, amount: 0 },
        });
      }
    }
  });
});

describe("an interrupt window on a card about to be trashed (CR 9.2.9)", () => {
  it("every seat sees that the trash is expected, and that it no longer is once it was prevented (CR 9.9.4c, 10.2.3a)", () => {
    let s = toRunnerAction(
      endTurn(newGame({ grip: ["harbinger", "sacrificial-construct"] })),
    );
    s = runnerInstall(s, "harbinger-1");
    s = runnerInstall(s, "sacrificial-construct-1");
    trashCard(s, "harbinger-1", { by: null });
    for (const seat of SEATS) {
      expect(engineIdView(s, seat).pendingTrashPrevent).toEqual({
        cardId: "harbinger-1",
        pendingInterruptIds: ["harbinger-1"],
        trashExpected: true,
        withCardIds: [],
      });
    }

    // A game saved before the list existed shows an empty one.
    const old = structuredClone(s);
    delete old.pendingTrashPrevent!.pendingInterruptIds;
    expect(
      engineIdView(old, "corp").pendingTrashPrevent?.pendingInterruptIds,
    ).toEqual([]);

    s = act(s, {
      type: "use_paid_ability",
      cardId: "sacrificial-construct-1",
      abilityId: "sacrificial-prevent-trash",
    });
    for (const seat of SEATS) {
      expect(engineIdView(s, seat).pendingTrashPrevent).toEqual({
        cardId: "harbinger-1",
        pendingInterruptIds: ["harbinger-1"],
        trashExpected: false,
        withCardIds: [],
      });
    }
  });
});

describe("a game in which nothing has been revealed or looked at (CR 1.21.2, 1.21.3)", () => {
  it.each(SEATS)("the %s's view lists no reveals and no looks", (seat) => {
    const s = newGame({ corpIdentity: "nbn-making-news" });
    expect(engineIdView(s, seat).reveals).toEqual([]);
    expect(engineIdView(s, seat).looks).toEqual([]);
  });
});

describe("the grip while a card says it is revealed (CR 1.21.3, 10.2.3b)", () => {
  /** Harishchandra Ent.: a tagged Runner plays with the grip revealed. */
  function game(tags: number): GameState {
    const s = toRunnerAction(
      endTurn(
        newGame({
          corpIdentity: "harishchandra-ent-where-youre-the-star",
          hq: ["hedge-fund"],
          grip: ["sure-gamble", "legwork"],
        }),
      ),
    );
    s.runner.tags = tags;
    return s;
  }

  it("the Corp and a spectator see the tagged Runner's grip, and no view shows HQ that way", () => {
    const s = game(1);
    const grip = anyOrder(s.runner.hand);
    expect(grip).toEqual(
      expect.arrayContaining(["legwork-1", "sure-gamble-1"]),
    );
    const corp = engineIdView(s, "corp");
    expect(anyOrder(corp.opponent.revealedHand)).toEqual(grip);
    // A spectator is shown the table from the Corp's side.
    const spectator = engineIdView(s, "spectator");
    expect(anyOrder(spectator.opponent.revealedHand)).toEqual(grip);
    const runner = engineIdView(s, "runner");
    expect(anyOrder(runner.self.hand)).toEqual(grip);
    expect(runner.opponent.revealedHand).toBeUndefined();
  });

  it("control: with no tag, no view shows a revealed hand", () => {
    const s = game(0);
    for (const seat of SEATS) {
      const view = engineIdView(s, seat);
      expect(view.opponent.revealedHand).toBeUndefined();
    }
  });
});

describe("cards the Corp drew, set aside while it chooses one for the bottom of R&D (CR 4.8.7, 10.3.1a)", () => {
  it("every seat's view lists each set-aside card once", () => {
    let s = newGame({
      hq: ["daily-business-show"],
      rd: Array<string>(6).fill("hedge-fund"),
    });
    s = corpInstall(s, "daily-business-show-1", "new");
    s = rez(s, "daily-business-show-1");
    s = toRunnerAction(endTurn(s));
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = walk(s, (x) => x.pendingChoice?.sourceId === "daily-business-show-1");
    const drawn = [...s.pendingDrawSetAside!.cardIds];
    expect(drawn).toHaveLength(2);
    expect(s.corp.hand).not.toContain(drawn[0]);
    for (const seat of SEATS) {
      const shown = getPublicView(s, seat).setAside;
      expect(shown).toHaveLength(2);
      expect(new Set(shown.map((c) => c.id)).size).toBe(2);
    }
    expect(engineIdView(s, "corp").setAside.map((c) => c.id)).toEqual(drawn);
  });
});

describe("the cards accessed in a run (CR 7.1.2, 7.3.1a)", () => {
  it("a card the Runner accessed in HQ and followed into its install is noted to the two players; a spectator is shown the accesses only", () => {
    let s = newGame({
      corpIdentity: "poetri-luxury-brands-all-the-rage",
      hq: ["hostile-takeover", "ice-wall", "tollbooth"],
      grip: ["legwork"],
    });
    s = act(toRunnerAction(endTurn(s)), {
      type: "play_event",
      cardId: "legwork-1",
      serverId: "hq",
    });
    const choosing = (x: GameState) => x.timingKey === "breach.awaitAccess";
    s = accessFromHq(walk(s, choosing), "ice-wall-1");
    s = act(s, { type: "finish_access" });
    s = accessFromHq(walk(s, choosing), "hostile-takeover-1");
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = walk(s, (x) => x.cards["ice-wall-1"]!.zone.endsWith(":ice"), {
      answer: (x) =>
        x.pendingChoice!.options.find(
          (o) => o.id.includes("ice-wall-1") || /new/i.test(o.label),
        )?.id ?? x.pendingChoice!.options[0]!.id,
    });
    expect(s.run!.breaching).toBe(true);
    expect(s.cards["ice-wall-1"]!.faceup).toBe(false);

    const accesses = (seat: (typeof SEATS)[number]) =>
      engineIdView(s, seat).run!.accessedCardZones;
    const inHq = { cardId: "ice-wall-1", zone: "corp:hq" };
    const zones = ["corp:hq", "corp:hq", s.cards["ice-wall-1"]!.zone];
    for (const seat of ["corp", "runner"] as const) {
      const shown = accesses(seat)!;
      expect(shown.map((n) => n.zone)).toEqual(zones);
      expect(shown[0]).toEqual(inHq);
      expect(shown[2]!.cardId).toBe("ice-wall-1");
    }
    // The ice is facedown on the table: a spectator may not hold its id, nor
    // be told that the Runner followed the card there.
    const shown = accesses("spectator")!;
    expect(shown.map((n) => n.zone)).toEqual(zones.slice(0, 2));
    expect(shown[0]!.cardId).toBeNull();
  });
});

describe("how many accesses a breach has left (CR 7.1.10, 7.3.5, 10.2.2a)", () => {
  it("every seat sees the number the Runner chose for Counter Surveillance", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["counter-surveillance"],
    });
    s = runnerInstall(toRunnerAction(endTurn(s)), "counter-surveillance-1");
    s.runner.tags = 2;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "counter-surveillance-1",
      abilityId: "counter-surveillance-run",
    });
    s = act(s, { type: "choose_option", optionId: "run:hq" });
    s = walk(s, (x) => x.run?.accessTotalLeft !== undefined, {
      answer: (x) =>
        x.pendingChoice!.options.find(
          (o) => o.id === "access:2" || o.label === "Counter Surveillance",
        )?.id,
    });
    for (const seat of SEATS) {
      expect(engineIdView(s, seat).run!.accessTotalLeft).toBe(2);
    }
  });

  it("no seat is sent the total SYNC BRE lowers, which counts cards in a hidden hand", () => {
    let s = toRunnerAction(endTurn(newGame({ hq: ["hedge-fund"] })));
    putCard(s, "manta-grid", "server:hq:root");
    s = act(s, { type: "basic_run", serverId: "hq" });
    // SYNC BRE's second subroutine resolves (sync-bre-root-cards.test.ts
    // plays the ice itself).
    const { id } = putCard(s, "sync-bre", "removed-from-game");
    evalEffect(
      { state: s, sourceId: id },
      fx.do({ kind: "breach_reduce_access_remainder_of_run", amount: 1 }),
    );
    s = walk(s, (x) => x.run?.reducedZoneAccessesLeft !== undefined);
    expect(s.run!.accessTotalLeft).toBeDefined();
    for (const seat of SEATS) {
      expect(engineIdView(s, seat).run).not.toHaveProperty("accessTotalLeft");
    }
  });
});
