/**
 * CR audit area 9: cards trashed together as one set, and the Corp's
 * interrupts and trash abilities around damage. Each test names the behavior
 * in plain words and the CR rule it follows, and checks state or events,
 * never the log.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  dealDamage,
  evalEffect,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/state/types/game.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { eventsOf } from "../../helpers/events.js";
import { installCorpOnHost, newRemote, putCard } from "../../helpers/setup.js";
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
});

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** A grip of I've Had Worse and two Sure Gambles over a stack of three. */
function worseGrip(s: GameState): void {
  putCard(s, "ive-had-worse", "runner:grip", { id: "ihw" });
  putCard(s, "sure-gamble", "runner:grip", { id: "sg-1" });
  putCard(s, "sure-gamble", "runner:grip", { id: "sg-2" });
  for (const id of ["st-1", "st-2", "st-3"]) {
    putCard(s, "sure-gamble", "runner:stack", { id });
  }
}

describe("Skorpios Defense Systems sees the cards trashed together as one set (CR 9.1.8b, 10.4.3)", () => {
  it("offers 1 choice naming every card the damage trashes, and a card it removes never reaches the heap", () => {
    let s = corpTurn(fresh());
    setIdentity(s, "corp", "skorpios-defense-systems-persuasive-power");
    worseGrip(s);
    expect(dealDamage(s, "net", 3, s.corp.identityId)).toBe("applied");
    expect(optionIds(s).sort()).toEqual(
      [
        "skorpios-heap",
        "skorpios-rfg:ihw",
        "skorpios-rfg:sg-1",
        "skorpios-rfg:sg-2",
      ].sort(),
    );
    expect([...(s.runner.setAside ?? [])].sort()).toEqual([
      "ihw",
      "sg-1",
      "sg-2",
    ]);
    s = must(s, { type: "choose_option", optionId: "skorpios-rfg:ihw" });
    expect(s.cards.ihw?.zone).toBe("removed-from-game");
    expect(s.runner.discardPile.sort()).toEqual(["sg-1", "sg-2"]);
    // I've Had Worse never reached the heap, so it draws nothing.
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.setAside).toEqual([]);
    expect(s.turn.skorpiosRfgUsedThisTurn).toBe(true);
    expect(s.winner).toBeFalsy();
  });

  it("when the Corp removes none, all of them reach the heap as cards trashed by net damage, and I've Had Worse draws 3", () => {
    let s = corpTurn(fresh());
    setIdentity(s, "corp", "skorpios-defense-systems-persuasive-power");
    worseGrip(s);
    const stackBefore = s.runner.deck.length;
    dealDamage(s, "net", 3, s.corp.identityId);
    s = must(s, { type: "choose_option", optionId: "skorpios-heap" });
    expect(s.runner.discardPile.sort()).toEqual(["ihw", "sg-1", "sg-2"]);
    // I've Had Worse was trashed by net damage, so it draws 3.
    expect(s.runner.hand).toHaveLength(3);
    expect(s.runner.deck).toHaveLength(stackBefore - 3);
    expect(s.turn.skorpiosRfgUsedThisTurn).toBeFalsy();
  });

  it("the cards that reach the heap are one batch for Buffer Drive (CR 10.4.3)", () => {
    let s = corpTurn(fresh());
    setIdentity(s, "corp", "skorpios-defense-systems-persuasive-power");
    putCard(s, "buffer-drive", "runner:installed", { id: "bd-1" });
    worseGrip(s);
    dealDamage(s, "net", 3, s.corp.identityId);
    s = must(s, { type: "choose_option", optionId: "skorpios-rfg:sg-1" });
    // Buffer Drive's "1 or more cards" is met once, by the whole set.
    expect(s.pendingChoice).toMatchObject({
      sourceId: "bd-1",
      chooser: "runner",
    });
    expect(s.pendingChoice!.options.map((o) => o.id).sort()).toEqual([
      "batch-bottom:ihw",
      "batch-bottom:sg-2",
      "decline",
    ]);
    s = must(s, { type: "choose_option", optionId: "batch-bottom:ihw" });
    expect(s.runner.deck.at(-1)).toBe("ihw");
    // The other card of the set gets no second offer.
    expect(s.pendingChoice).toBeFalsy();
  });
});

describe("every seat sees the cards Skorpios sets aside (CR 4.8.6, 4.1.4)", () => {
  it("they are faceup and named for the Corp, the Runner and a spectator, and so are the Corp's options", () => {
    const s = corpTurn(fresh());
    setIdentity(s, "corp", "skorpios-defense-systems-persuasive-power");
    worseGrip(s);
    dealDamage(s, "net", 3, s.corp.identityId);
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      const view = getPublicView(s, viewer);
      const aside = view.setAside.filter((c) => c.side === "runner");
      expect(aside.map((c) => c.title).sort()).toEqual([
        "I've Had Worse",
        "Sure Gamble",
        "Sure Gamble",
      ]);
      expect(aside.every((c) => c.faceup)).toBe(true);
      const labels = (view.pendingChoice?.options ?? []).map((o) => o.label);
      expect(labels.some((l) => l.includes("I've Had Worse"))).toBe(true);
    }
  });
});

describe("The Cleaners resolves when the Corp has priority in the damage window (CR 9.2.9c, 9.9.7f.ex1)", () => {
  it("raises the damage after the Runner's prevention, even from 0, and the Runner then has priority again", () => {
    let s = runnerTurn(fresh());
    putCard(s, "the-cleaners", "corp:score", { id: "cl-1" });
    const plascrete = putCard(s, "plascrete-carapace", "runner:installed", {
      id: "pc-1",
    });
    plascrete.powerCounters = 4;
    for (let i = 1; i <= 3; i++) {
      putCard(s, "sure-gamble", "runner:grip", { id: `g-${i}` });
    }
    expect(dealDamage(s, "meat", 2, s.corp.identityId)).toBe("pending");
    expect(s.pendingDamage).toMatchObject({ remaining: 2, corpIncrease: 1 });
    const prevent = {
      type: "use_paid_ability",
      cardId: "pc-1",
      abilityId: "plascrete-prevent-meat",
    } as const;
    s = must(s, prevent);
    s = must(s, prevent);
    expect(s.pendingDamage?.remaining).toBe(0);
    // The Runner passes: The Cleaners raises the 0 to 1, and the Runner may
    // prevent again.
    s = must(s, { type: "accept_damage" });
    expect(s.pendingDamage).toMatchObject({ remaining: 1 });
    expect(s.pendingDamage?.corpIncrease).toBeUndefined();
    expect(s.pendingDamage?.expectedEffects?.damage).toEqual({
      type: "meat",
      amount: 1,
    });
    const last = applyAction(s, { type: "accept_damage" });
    expect(last.ok).toBe(true);
    if (!last.ok) return;
    expect(last.state.runner.hand).toHaveLength(2);
    expect(last.events).toContainEqual(
      expect.objectContaining({
        kind: "suffer_damage",
        damage: "meat",
        amount: 1,
      }),
    );
  });

  it("with no damage window, The Cleaners raises the damage at once", () => {
    const s = corpTurn(fresh());
    putCard(s, "the-cleaners", "corp:score", { id: "cl-1" });
    for (let i = 1; i <= 3; i++) {
      putCard(s, "sure-gamble", "runner:grip", { id: `g-${i}` });
    }
    expect(dealDamage(s, "meat", 1, s.corp.identityId)).toBe("applied");
    expect(s.runner.hand).toHaveLength(1);
  });
});

describe("Apocalypse trashes every installed Corp card as one set (CR 9.12.2a, 10.3.1g)", () => {
  it("includes the Corp cards installed onto other Corp cards, trashed by the Runner with the rest", () => {
    const s = runnerTurn(createInitialState());
    const center = putCard(
      s,
      "awakening-center",
      `server:${newRemote(s)}:root`,
      {
        id: "ac-1",
      },
    );
    center.rezzed = true;
    center.faceup = true;
    installCorpOnHost(s, "eli-1-0", "ac-1", { id: "eli-1" });
    putCard(s, "apocalypse", "runner:play-area", { id: "apoc-1" });
    const done = evalEffect(
      { state: s, sourceId: "apoc-1" },
      { op: "do", action: { kind: "trash_all_installed_corp_cards" } },
    );
    expect(done.ok).toBe(true);
    expect(s.corp.discardPile.sort()).toEqual(["ac-1", "eli-1"]);
    const trashes = eventsOf(s).filter((e) => e.kind === "trash_card");
    expect(trashes).toContainEqual(
      expect.objectContaining({ card: "eli-1", by: "runner" }),
    );
  });
});

describe("Hostile Infrastructure outside a set is pending at the checkpoint after the trash (CR 10.3.1a, 9.6.2, 9.2.8d)", () => {
  it("two copies make two instances in one reaction window, and the damage comes from them, one at a time", () => {
    const s = runnerTurn(createInitialState());
    for (const id of ["hi-1", "hi-2", "pad-1"]) {
      const card = putCard(
        s,
        id === "pad-1" ? "pad-campaign" : "hostile-infrastructure",
        `server:${newRemote(s)}:root`,
        { id },
      );
      card.rezzed = true;
      card.faceup = true;
    }
    // Net Shield holds the first damage open, so the window can be read.
    putCard(s, "net-shield", "runner:installed", { id: "ns-1" });
    trashCard(s, "pad-1", { by: "runner" });
    expect(s.cards["pad-1"]?.zone).toBe("corp:archives");
    // The first instance resolves: its damage is pending in Net Shield's
    // window, and the second instance still waits in the reaction window.
    expect(s.pendingDamage).toMatchObject({ sourceId: "hi-1" });
    expect(s.pendingAbilities).toEqual([
      expect.objectContaining({
        abilityKey: "hostile-infrastructure:net-on-trash",
        sourceId: "hi-2",
        controller: "corp",
        mandatory: true,
        status: "pending",
      }),
    ]);
    expect(s.pendingAbilities[0]?.windowId).toBeTruthy();
    expect(s.pendingDamage).toMatchObject({ type: "net", remaining: 1 });
  });

  it("a trashed copy's own instance joins the other copy's in the same reaction window (CR 9.2.8a, 9.2.8d)", () => {
    const s = runnerTurn(createInitialState());
    for (const id of ["hi-1", "hi-2"]) {
      const card = putCard(
        s,
        "hostile-infrastructure",
        `server:${newRemote(s)}:root`,
        { id },
      );
      card.rezzed = true;
      card.faceup = true;
    }
    trashCard(s, "hi-1", { by: "runner" });
    // Both instances, the trashed copy's own and the other copy's, are in
    // one window, and the Corp chooses which resolves first.
    const pending = s.pendingAbilities.filter((p) => p.status === "pending");
    expect(pending.map((p) => p.sourceId).sort()).toEqual(["hi-1", "hi-2"]);
    expect(new Set(pending.map((p) => p.windowId)).size).toBe(1);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(2);
  });
});

describe("Marilyn Campaign when the Corp cannot be asked (CR 9.6.9c)", () => {
  it("goes to Archives, the default the optional replacement would change", () => {
    const s = corpTurn(createInitialState());
    const mc = putCard(s, "marilyn-campaign", `server:${newRemote(s)}:root`, {
      id: "mc-1",
    });
    mc.rezzed = true;
    mc.faceup = true;
    s.pendingChoice = {
      sourceId: s.corp.identityId,
      chooser: "runner",
      options: [],
    } as never;
    trashCard(s, "mc-1", { by: "runner" });
    expect(s.cards["mc-1"]?.zone).toBe("corp:archives");
    expect(s.turn.pendingMarilynTrash).toBeUndefined();
  });

  it("a second Marilyn Campaign trashed while the first one's choice is open goes to Archives, and the first still resolves", () => {
    let s = corpTurn(fresh());
    for (const id of ["mc-1", "mc-2"]) {
      const mc = putCard(s, "marilyn-campaign", `server:${newRemote(s)}:root`, {
        id,
      });
      mc.rezzed = true;
      mc.faceup = true;
    }
    trashCard(s, "mc-1", { by: "runner" });
    trashCard(s, "mc-2", { by: "runner" });
    expect(s.cards["mc-2"]?.zone).toBe("corp:archives");
    s = must(s, { type: "choose_option", optionId: "marilyn-rd:mc-1" });
    expect(s.cards["mc-1"]?.zone).toBe("corp:rd");
    expect(s.turn.pendingMarilynTrash).toBeUndefined();
  });
});

describe("letting a trash go ahead when none is waiting", () => {
  it("is refused, naming the trashing rule, and changes nothing (CR 1.19.1)", () => {
    const s = runnerTurn(fresh());
    const before = JSON.stringify(s);
    const result = applyAction(s, { type: "accept_installed_trash" });
    expect(result).toMatchObject({
      ok: false,
      error: "No pending installed trash.",
      cites: [{ number: "1.19.1" }],
    });
    expect(JSON.stringify(s)).toBe(before);
  });
});
