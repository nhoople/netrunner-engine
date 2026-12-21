/**
 * The engine does not pick a card for a player.
 * CR 1.15.2: the player resolving an instruction makes its choices.
 * CR 5.5.4c: the discarding player chooses the cards discarded to hand
 * size, and they are discarded simultaneously.
 * CR 4.4.6c: the Corp may look at every card in Archives; facedown cards
 * there are hidden from the Runner.
 * CR 7.3.4a: a card accessed from the Corp's hand is a random candidate.
 */
import { setZone } from "../../helpers/setup.js";
import { HQ_RANDOM_CANDIDATE } from "../../../src/state/access/candidateZones.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  evalEffect,
  fx,
  instantiateCard,
  seedRng,
  validateEffectTree,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { passIdle } from "../../../src/demo/passIdle.js";
import {
  resolveMarilynTrash,
  trashCard,
} from "../../../src/state/hostingAndTrash/trash.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

function must(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`${state.timingKey}: ${result.error}`);
  return passIdle(result.state);
}

function put(s: GameState, defId: string, id: string, zone: ZoneId) {
  const card = instantiateCard(defId, id, zone);
  s.cards[id] = card;
  return card;
}

function hq(s: GameState, cards: Array<[string, string]>): void {
  for (const [defId, id] of cards) put(s, defId, id, "corp:hq");
  setZone(
    s,
    "corp:hq",
    cards.map(([, id]) => id),
  );
}

function archives(s: GameState, cards: Array<[string, string, boolean]>): void {
  setZone(s, "corp:archives", []);
  for (const [defId, id, faceup] of cards) {
    put(s, defId, id, "corp:archives").faceup = faceup;
    s.corp.discardPile.push(id);
  }
}

function grip(s: GameState, cards: Array<[string, string]>): void {
  for (const [defId, id] of cards) put(s, defId, id, "runner:grip");
  setZone(
    s,
    "runner:grip",
    cards.map(([, id]) => id),
  );
}

function run(s: GameState, kind: string, extra: object = {}): void {
  const r = evalEffect(
    { state: s, sourceId: s.corp.identityId },
    fx.do({ kind, ...extra } as never),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error}`);
}

const pick = (s: GameState, cardId: string): GameState =>
  must(s, { type: "choose_option", optionId: `choose-card:${cardId}` });

const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

describe("discard step (CR 5.5.4c)", () => {
  function runnerAtDiscard(): GameState {
    const s = createInitialState();
    s.activeSide = "runner";
    s.timingKey = "runner.discard";
    s.priorityStack = [];
    s.runner.maxHandSize = 5;
    grip(s, [
      ["sure-gamble", "g-1"],
      ["corroder", "g-2"],
      ["diesel", "g-3"],
      ["sure-gamble", "g-4"],
      ["corroder", "g-5"],
      ["diesel", "g-6"],
      ["sure-gamble", "g-7"],
    ]);
    return s;
  }

  it("asks the Runner which cards to discard instead of taking the last drawn", () => {
    let s = runnerAtDiscard();
    s = must(s, { type: "discard_to_hand_size" });
    expect(s.timingKey).toBe("runner.discard");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toHaveLength(7);
    expect(s.runner.hand).toHaveLength(7);

    s = pick(s, "g-1");
    // Nothing is discarded until every card is chosen.
    expect(s.runner.hand).toHaveLength(7);
    expect(optionIds(s)).not.toContain("choose-card:g-1");
    s = pick(s, "g-3");

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(["g-2", "g-4", "g-5", "g-6", "g-7"]);
    expect(s.runner.discardPile).toEqual(["g-1", "g-3"]);
    expect(s.cards["g-1"].zone).toBe("runner:heap");
    expect(s.timingKey).not.toBe("runner.discard");
  });

  it("accepts the cards on the action itself", () => {
    let s = runnerAtDiscard();
    s = must(s, { type: "discard_to_hand_size", cardIds: ["g-2", "g-6"] });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(["g-1", "g-3", "g-4", "g-5", "g-7"]);
    expect(s.runner.discardPile).toEqual(["g-2", "g-6"]);
  });

  it("rejects the wrong number of cards or a card not in hand", () => {
    const s = runnerAtDiscard();
    expect(
      applyAction(s, { type: "discard_to_hand_size", cardIds: ["g-2"] }).ok,
    ).toBe(false);
    expect(
      applyAction(s, { type: "discard_to_hand_size", cardIds: ["g-2", "g-2"] })
        .ok,
    ).toBe(false);
    expect(
      applyAction(s, { type: "discard_to_hand_size", cardIds: ["g-2", "nope"] })
        .ok,
    ).toBe(false);
  });

  it("does not ask when the hand is within its maximum", () => {
    let s = runnerAtDiscard();
    setZone(s, "runner:grip", s.runner.hand.slice(0, 5));
    s = must(s, { type: "discard_to_hand_size" });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toHaveLength(5);
    expect(s.timingKey).not.toBe("runner.discard");
  });

  it("discards the Corp's chosen cards facedown and hides the choice from the Runner", () => {
    let s = createInitialState();
    s.activeSide = "corp";
    s.timingKey = "corp.discard";
    s.priorityStack = [];
    s.corp.maxHandSize = 5;
    hq(s, [
      ["hedge-fund", "h-1"],
      ["hostile-takeover", "h-2"],
      ["ice-wall", "h-3"],
      ["pad-campaign", "h-4"],
      ["hedge-fund", "h-5"],
      ["ice-wall", "h-6"],
    ]);
    setZone(s, "corp:archives", []);
    s = must(s, { type: "discard_to_hand_size" });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.hiddenFromOpponent).toBe(true);

    const runnerSees = engineIdView(s, "runner").pendingChoice;
    // One hidden entry; the size of HQ is open elsewhere (CR 10.2.3a).
    expect(runnerSees?.options).toHaveLength(1);
    expect(JSON.stringify(runnerSees)).not.toContain("h-2");
    expect(JSON.stringify(runnerSees)).not.toContain("Hostile Takeover");
    const corpSees = engineIdView(s, "corp").pendingChoice;
    expect(corpSees?.options.map((o) => o.label)).toContain("Hostile Takeover");

    s = pick(s, "h-2");
    expect(s.corp.hand).toEqual(["h-1", "h-3", "h-4", "h-5", "h-6"]);
    expect(s.corp.discardPile).toEqual(["h-2"]);
    expect(s.cards["h-2"].faceup).toBe(false);
  });
});

describe("trash from HQ is the Corp's choice (CR 1.15.2)", () => {
  function threeInHq(): GameState {
    const s = createInitialState();
    hq(s, [
      ["hedge-fund", "h-1"],
      ["hostile-takeover", "h-2"],
      ["ice-wall", "h-3"],
    ]);
    setZone(s, "corp:archives", []);
    return s;
  }

  it("asks which card, then resolves what follows", () => {
    let s = threeInHq();
    s.corp.credits = 0;
    run(s, "trash_hq", { pick: "first", then: fx.gainCredits("corp", 2) });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.hiddenFromOpponent).toBe(true);
    expect(s.corp.credits).toBe(0);
    s = pick(s, "h-1");
    expect(s.corp.hand).toEqual(["h-2", "h-3"]);
    expect(s.corp.discardPile).toEqual(["h-1"]);
    expect(s.corp.credits).toBe(2);
  });

  it("does not ask when every card in HQ must go", () => {
    const s = threeInHq();
    run(s, "trash_hq", { pick: "choose", amount: 3 });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.discardPile).toHaveLength(3);
  });

  it("asks even when every card is a copy of one card: not asking would tell the Runner what HQ holds (CR 10.2.2b)", () => {
    const s = createInitialState();
    hq(s, [
      ["hedge-fund", "h-1"],
      ["hedge-fund", "h-2"],
    ]);
    setZone(s, "corp:archives", []);
    run(s, "trash_hq", { pick: "first" });
    expect(optionIds(s)).toEqual(["choose-card:h-1", "choose-card:h-2"]);
    const after = pick(s, "h-2");
    expect(after.corp.hand).toEqual(["h-1"]);
  });

  it("lets the Corp stop early when the card says any number", () => {
    expect(
      validateEffectTree(
        fx.do({ kind: "trash_hq", pick: "choose", amount: 9, upTo: true }),
      ),
    ).toBeNull();
    let s = threeInHq();
    run(s, "trash_hq", { pick: "choose", amount: 9, upTo: true });
    expect(optionIds(s)).toContain("choose-cards-done");
    s = pick(s, "h-3");
    s = must(s, { type: "choose_option", optionId: "choose-cards-done" });
    expect(s.corp.hand).toEqual(["h-1", "h-2"]);
    expect(s.corp.discardPile).toEqual(["h-3"]);

    let none = threeInHq();
    run(none, "trash_hq", { pick: "choose", amount: 9, upTo: true });
    none = must(none, { type: "choose_option", optionId: "choose-cards-done" });
    expect(none.corp.hand).toHaveLength(3);
  });

  it("trashes at random from the seeded stream when the card says random", () => {
    const trashed = new Set<string>();
    for (let seed = 1; seed <= 24; seed += 1) {
      const s = threeInHq();
      seedRng(s, seed);
      run(s, "trash_hq", { pick: "random" });
      expect(s.pendingChoice).toBeNull();
      expect(s.corp.discardPile).toHaveLength(1);
      trashed.add(s.corp.discardPile[0]!);
    }
    expect(trashed.size).toBe(3);

    const a = threeInHq();
    const b = threeInHq();
    seedRng(a, 5);
    seedRng(b, 5);
    run(a, "trash_hq", { pick: "random" });
    run(b, "trash_hq", { pick: "random" });
    expect(a.corp.discardPile).toEqual(b.corp.discardPile);
  });
});

describe("cards taken from Archives are the Corp's choice (CR 4.4.6c)", () => {
  function mixedArchives(): GameState {
    const s = createInitialState();
    setZone(s, "corp:hq", []);
    archives(s, [
      ["hedge-fund", "a-1", true],
      ["hostile-takeover", "a-2", false],
      ["ice-wall", "a-3", true],
      ["pad-campaign", "a-4", false],
    ]);
    return s;
  }

  it("adds the chosen card to HQ, not the top card of Archives", () => {
    let s = mixedArchives();
    run(s, "archives_to_hq", { amount: 1 });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toHaveLength(4);
    s = pick(s, "a-2");
    expect(s.corp.hand).toEqual(["a-2"]);
    expect(s.corp.discardPile).toEqual(["a-1", "a-3", "a-4"]);
    expect(s.cards["a-2"].zone).toBe("corp:hq");
  });

  it("hides the options from the Runner while a facedown card is on offer", () => {
    const s = mixedArchives();
    run(s, "archives_to_hq", { amount: 1 });
    expect(s.pendingChoice?.hiddenFromOpponent).toBe(true);
    const seen = JSON.stringify(engineIdView(s, "runner").pendingChoice);
    expect(seen).not.toContain("a-2");
    expect(seen).not.toContain("Hostile Takeover");
  });

  it("does not ask when Archives holds one card", () => {
    const s = createInitialState();
    setZone(s, "corp:hq", []);
    archives(s, [["hedge-fund", "a-1", true]]);
    run(s, "archives_to_hq", { amount: 1 });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual(["a-1"]);
  });

  it("shuffles the chosen cards into R&D and lets the Corp take fewer", () => {
    let s = mixedArchives();
    for (let i = 0; i < 12; i += 1) {
      put(s, "hedge-fund", `rd-${i}`, "corp:rd");
    }
    setZone(
      s,
      "corp:rd",
      Array.from({ length: 12 }, (_, i) => `rd-${i}`),
    );
    const before = [...s.corp.deck];
    run(s, "shuffle_archives_to_rd", { amount: 3 });
    expect(optionIds(s)).toContain("choose-cards-done");
    s = pick(s, "a-2");
    s = pick(s, "a-4");
    s = must(s, { type: "choose_option", optionId: "choose-cards-done" });
    expect(s.corp.discardPile).toEqual(["a-1", "a-3"]);
    expect(s.corp.deck).toHaveLength(14);
    expect(s.corp.deck).toEqual(expect.arrayContaining(["a-2", "a-4"]));
    expect(s.cards["a-2"].faceup).toBe(false);
    // A real shuffle: the old order is not kept under the new cards.
    expect(s.corp.deck.filter((id) => id.startsWith("rd-"))).not.toEqual(
      before,
    );
  });
});

describe("shuffles and random picks use the seeded stream", () => {
  it("does not leave a card shuffled into R&D on top every time", () => {
    const positions = new Set<number>();
    for (let seed = 1; seed <= 16; seed += 1) {
      const s = createInitialState();
      seedRng(s, seed);
      for (let i = 0; i < 9; i += 1) put(s, "hedge-fund", `rd-${i}`, "corp:rd");
      setZone(
        s,
        "corp:rd",
        Array.from({ length: 9 }, (_, i) => `rd-${i}`),
      );
      const marilyn = put(
        s,
        "marilyn-campaign",
        "mc-1",
        "server:remote-1:root",
      );
      marilyn.rezzed = true;
      marilyn.faceup = true;
      s.servers["remote-1"] = {
        id: "remote-1",
        kind: "remote",
        ice: [],
        root: ["mc-1"],
      };
      trashCard(s, "mc-1", { by: "corp" });
      resolveMarilynTrash(s, "marilyn-rd:mc-1");
      expect(s.corp.deck).toContain("mc-1");
      positions.add(s.corp.deck.indexOf("mc-1"));
    }
    expect(positions.size).toBeGreaterThan(3);
  });

  it("accesses a random card from HQ, the same one for the same seed (CR 7.3.4a)", () => {
    function breached(seed: number): string {
      let s = createInitialState();
      seedRng(s, seed);
      hq(s, [
        ["hedge-fund", "h-1"],
        ["hostile-takeover", "h-2"],
        ["ice-wall", "h-3"],
        ["pad-campaign", "h-4"],
        ["hedge-fund", "h-5"],
      ]);
      s.activeSide = "runner";
      s.timingKey = "runner.takeAction";
      s.runner.clicks = 4;
      s.priorityStack = [];
      s = must(s, { type: "basic_run", serverId: "hq" });
      s = must(s, { type: "continue_run" });
      expect(s.timingKey).toBe("breach.awaitAccess");
      // No card in HQ is a candidate by id until the Runner takes the
      // random choice; the card is drawn then.
      expect(
        (s.run?.accessCandidates ?? []).filter((id) =>
          s.corp.hand.includes(id),
        ),
      ).toEqual([]);
      const took = applyAction(s, {
        type: "access_card",
        cardId: HQ_RANDOM_CANDIDATE,
      });
      if (!took.ok) throw new Error(took.error);
      // The access can finish, and the run end, within the action: the
      // result names the card drawn, for the host.
      const drawn = took.accessedCardId;
      expect(s.corp.hand).toContain(drawn);
      return drawn!;
    }
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed += 1) seen.add(breached(seed));
    expect(seen.size).toBeGreaterThan(2);
    expect(breached(11)).toBe(breached(11));
  });
});

describe("a choice shown to the other player", () => {
  it("does not carry what the options would do", () => {
    const s = createInitialState();
    hq(s, [
      ["hedge-fund", "h-1"],
      ["hostile-takeover", "h-2"],
    ]);
    run(s, "choose_card", {
      chooser: "corp",
      zone: "hq",
      then: fx.do({ kind: "trash_hq_card", cardId: "$chosen" }),
    });
    const runnerSees = engineIdView(s, "runner").pendingChoice;
    expect(
      JSON.stringify(runnerSees?.options.map((o) => o.effect)),
    ).not.toContain("trash_hq_card");
    const corpSees = engineIdView(s, "corp").pendingChoice;
    expect(JSON.stringify(corpSees?.options.map((o) => o.effect))).toContain(
      "trash_hq_card",
    );
  });
});

describe("the other player does not read hidden cards off an open choice (CR 1.21.2)", () => {
  function hemorrhage(): GameState {
    const s = structuredClone(createInitialState());
    setZone(s, "corp:hq", []);
    for (const [i, defId] of [
      "hedge-fund",
      "ice-wall",
      "pad-campaign",
    ].entries()) {
      s.cards[`hq-${i}`] = instantiateCard(defId, `hq-${i}`, "corp:hq");
      s.corp.hand.push(`hq-${i}`);
    }
    s.cards["hem-1"] = instantiateCard(
      "hemorrhage",
      "hem-1",
      "runner:installed",
    );
    s.runner.installed.push("hem-1");
    const r = evalEffect(
      { state: s, sourceId: "hem-1" },
      fx.do({ kind: "corp_trash_from_hq" }),
    );
    expect(r.ok).toBe(true);
    return s;
  }

  it("shows the Corp every option", () => {
    const s = hemorrhage();
    const choice = engineIdView(s, "corp").pendingChoice;
    expect(choice?.options.map((o) => o.label)).toEqual([
      "Trash Hedge Fund from HQ",
      "Trash Ice Wall from HQ",
      "Trash PAD Campaign from HQ",
    ]);
  });

  it("shows the Runner only that the Corp is choosing an HQ card", () => {
    const s = hemorrhage();
    const choice = engineIdView(s, "runner").pendingChoice;
    expect(choice?.chooser).toBe("corp");
    // One hidden entry, however many HQ cards are offered: the size of HQ
    // is open elsewhere (CR 10.2.2b, 10.2.3a).
    expect(choice?.options).toHaveLength(1);
    const wire = JSON.stringify(choice?.options);
    for (const leak of [
      "hq-0",
      "hq-1",
      "hq-2",
      "Hedge Fund",
      "Ice Wall",
      "PAD Campaign",
    ]) {
      expect(wire).not.toContain(leak);
    }
  });

  it("puts the chosen card in Archives facedown (CR 4.4.6b)", () => {
    let s = hemorrhage();
    s = must(s, { type: "choose_option", optionId: "hemorrhage:hq-1" });
    expect(s.cards["hq-1"].zone).toBe("corp:archives");
    expect(s.cards["hq-1"].faceup).toBe(false);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).not.toContain(
      "hq-1",
    );
  });

  it("keeps an option about cards both players can see", () => {
    const s = structuredClone(createInitialState());
    s.cards["src"] = instantiateCard("hedge-fund", "src", "corp:play-area");
    s.cards["src"].faceup = true;
    const r = evalEffect(
      { state: s, sourceId: "src" },
      fx.choose("corp", [
        {
          id: "gain",
          label: "Gain 1 credit",
          effect: fx.gainCredits("corp", 1),
        },
        { id: "none", label: "Decline", effect: fx.gainCredits("corp", 0) },
      ]),
    );
    expect(r.ok).toBe(true);
    const choice = engineIdView(s, "runner").pendingChoice;
    expect(choice?.options.map((o) => [o.id, o.label])).toEqual([
      ["gain", "Gain 1 credit"],
      ["none", "Decline"],
    ]);
    // What an option does is still only the chooser's to read.
    expect(JSON.stringify(choice?.options)).not.toContain('"amount":1');
  });
});
