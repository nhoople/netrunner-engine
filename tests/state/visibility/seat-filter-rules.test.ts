/**
 * The seat filter's rules one by one (CR audit area 4): for each kind of
 * card and viewer, whether its face and its id are open (CR 1.21, 4.1.5,
 * 4.9.6, 10.2), how labels name a card a viewer may not see (CR 4.6.9a,
 * 10.2.3a), and what the redaction takes out of a payload.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { lookAtCards } from "../../../src/state/visibility/reveal.js";
import {
  canSeeCard,
  choiceHiddenFrom,
  hiddenCards,
  openAdvancement,
  openCardName,
  openHostedCredits,
  redactSecretIds,
  seatPendingView,
} from "../../../src/state/visibility/seatVisibility.js";
import { moveCard } from "../../../src/state/zones.js";
import {
  fresh,
  installIce,
  installRoot,
  must,
  runnerTurn,
  setIdentity,
  stackRd,
  toHand,
} from "../../rulings/rulings-helpers.js";
import { hostCard, putCard } from "../../helpers/setup.js";
import { legalActions } from "../../../src/index.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const viewers = ["corp", "runner", "spectator"] as const;

function open(s: GameState, id: string) {
  return Object.fromEntries(viewers.map((v) => [v, canSeeCard(s, id, v)]));
}

function idHidden(s: GameState, id: string) {
  return Object.fromEntries(
    viewers.map((v) => [v, hiddenCards(s, v).ids.has(id)]),
  );
}

describe("which faces and ids each viewer may see (CR 1.21, 10.2)", () => {
  it("a facedown installed Corp card: its controller sees it, the others see where it is but not what it is (CR 1.21.2a, 4.6.3)", () => {
    const s = runnerTurn(fresh());
    installRoot(s, "pad-campaign", "pad-1", false);
    expect(open(s, "pad-1")).toEqual({
      corp: true,
      runner: false,
      spectator: false,
    });
    expect(idHidden(s, "pad-1")).toEqual({
      corp: false,
      runner: false,
      spectator: false,
    });
  });

  it("a rezzed card is open to everyone (CR 1.21.1)", () => {
    const s = runnerTurn(fresh());
    installRoot(s, "pad-campaign", "pad-1", true);
    expect(open(s, "pad-1")).toEqual({
      corp: true,
      runner: true,
      spectator: true,
    });
  });

  it("a card in HQ is its owner's alone, id included (CR 10.2.2a)", () => {
    const s = runnerTurn(fresh());
    toHand(s, "corp", "hedge-fund", "hq-1");
    expect(open(s, "hq-1")).toEqual({
      corp: true,
      runner: false,
      spectator: false,
    });
    expect(idHidden(s, "hq-1")).toEqual({
      corp: false,
      runner: true,
      spectator: true,
    });
  });

  it("a card in R&D is hidden from everyone, its owner too (CR 1.21.1a, 4.1.5)", () => {
    const s = runnerTurn(fresh());
    stackRd(s, [["hedge-fund", "rd-1"]]);
    expect(open(s, "rd-1")).toEqual({
      corp: false,
      runner: false,
      spectator: false,
    });
    expect(idHidden(s, "rd-1")).toEqual({
      corp: true,
      runner: true,
      spectator: true,
    });
  });

  it("a card the Runner looks at is open to the Runner only, not to the spectator (CR 1.21.2)", () => {
    const s = runnerTurn(fresh());
    stackRd(s, [["hedge-fund", "rd-1"]]);
    lookAtCards(s, ["rd-1"], s.runner.identityId, "runner");
    expect(open(s, "rd-1")).toEqual({
      corp: false,
      runner: true,
      spectator: false,
    });
  });

  it("a revealed card is open to everyone while the reveal lasts (CR 1.21.3, 1.21.6)", () => {
    const s = runnerTurn(fresh());
    toHand(s, "corp", "hedge-fund", "hq-1");
    s.cards["hq-1"]!.revealing = true;
    expect(open(s, "hq-1")).toEqual({
      corp: true,
      runner: true,
      spectator: true,
    });
    expect(idHidden(s, "hq-1").spectator).toBe(false);
  });

  it("a removed-from-game card is open information (CR 4.9.6)", () => {
    const s = runnerTurn(fresh());
    const card = putCard(s, "hedge-fund", "removed-from-game", { id: "rfg-1" });
    card.faceup = false;
    expect(open(s, "rfg-1")).toEqual({
      corp: true,
      runner: true,
      spectator: true,
    });
  });

  it("identities are open to everyone (CR 10.2.3a)", () => {
    const s = runnerTurn(fresh());
    expect(open(s, s.corp.identityId)).toEqual({
      corp: true,
      runner: true,
      spectator: true,
    });
  });

  it("the grip is open to the Corp and the spectator only while a card says it is revealed (CR 1.21.3, 10.2.3b)", () => {
    const s = runnerTurn(fresh());
    setIdentity(s, "corp", "harishchandra-ent-where-youre-the-star");
    toHand(s, "runner", "sure-gamble", "g-1");
    expect(open(s, "g-1")).toEqual({
      corp: false,
      runner: true,
      spectator: false,
    });
    s.runner.tags = 1;
    expect(open(s, "g-1")).toEqual({
      corp: true,
      runner: true,
      spectator: true,
    });
    expect(idHidden(s, "g-1")).toEqual({
      corp: false,
      runner: false,
      spectator: false,
    });
  });
});

describe("an accessed card stays the same object while it stays installed (CR 1.12.1, 4.6.1, 7.3.1a)", () => {
  function accessedPad(): GameState {
    let s = runnerTurn(fresh());
    installRoot(s, "pad-campaign", "pad-1", false);
    // A second card keeps the breach going after PAD Campaign's access.
    putCard(s, "ash-2x3zb9cy", "server:remote-1:root", { id: "ash-1" });
    s = must(s, { type: "basic_run", serverId: "remote-1" });
    for (let i = 0; i < 40 && s.run; i++) {
      const legal = legalActions(s);
      const access = legal.find(
        (a) => a.type === "access_card" && a.cardId === "pad-1",
      );
      if (access) return must(must(s, access), { type: "finish_access" });
      const next = (["continue_run", "pass_window"] as const)
        .map((t) => legal.find((a) => a.type === t))
        .find(Boolean);
      if (!next) break;
      s = must(s, next);
    }
    throw new Error(`no access at ${s.timingKey}`);
  }

  it("moved to another server, the Runner still sees it; moved to Archives, it is a new object (CR 1.12.1)", () => {
    const s = accessedPad();
    expect(canSeeCard(s, "pad-1", "runner")).toBe(true);
    moveCard(s, "pad-1", "server:hq:root");
    expect(canSeeCard(s, "pad-1", "runner")).toBe(true);
    expect(canSeeCard(s, "pad-1", "spectator")).toBe(false);
    moveCard(s, "pad-1", "corp:archives");
    s.cards["pad-1"]!.faceup = false;
    expect(canSeeCard(s, "pad-1", "runner")).toBe(false);
  });
});

describe("labels name a card a viewer may not see by where it is (CR 4.6.9a, 10.2.3a)", () => {
  it("names the second facedown card in a root, a facedown hosted card, a card in R&D, and a card in HQ", () => {
    const s = runnerTurn(fresh());
    installRoot(s, "pad-campaign", "pad-1", false);
    putCard(s, "ash-2x3zb9cy", "server:remote-1:root", { id: "ash-1" });
    stackRd(s, [
      ["hedge-fund", "rd-1"],
      ["ice-wall", "rd-2"],
    ]);
    toHand(s, "corp", "hedge-fund", "hq-1");
    expect(openCardName(s, "ash-1", "runner")).toBe(
      "facedown card 2 in the root of Remote 1",
    );
    expect(openCardName(s, "ash-1", "corp")).toBe("Ash 2X3ZB9CY");
    expect(openCardName(s, "rd-2", "runner")).toBe(
      "the card 2 from the top of R&D",
    );
    expect(openCardName(s, "hq-1", "runner")).toBe("a hidden card");
    expect(openCardName(s, "missing", "runner")).toBe("a card");
    installIce(s, "ice-wall", "iw-1", "rd", false);
    expect(openCardName(s, "iw-1", "spectator")).toBe(
      "the unrezzed ice protecting R&D, position 1 from the outermost",
    );
    installRoot(s, "pad-campaign", "host-1", true);
    const hosted = hostCard(s, "hedge-fund", "host-1");
    hosted.faceup = false;
    expect(openCardName(s, hosted.id, "runner")).toBe(
      "a facedown card hosted on PAD Campaign",
    );
  });
});

describe("counters on a facedown card are open (CR 4.6.3, 10.2.3a)", () => {
  it("shows advancement and credit counters, and leaves zero unset", () => {
    const s = runnerTurn(fresh());
    const pad = installRoot(s, "pad-campaign", "pad-1", false);
    expect(openAdvancement(s, pad)).toBeNull();
    expect(openHostedCredits(pad)).toBeNull();
    pad.advancementCounters = 2;
    pad.hostedCredits = 3;
    expect(openAdvancement(s, pad)).toBe(2);
    expect(openHostedCredits(pad)).toBe(3);
    const ice = engineIdView(s, "runner").servers.find(
      (x) => x.id === "remote-1",
    )!.root[0]!;
    expect(ice).toMatchObject({
      title: null,
      advancementCounters: 2,
      hostedCredits: 3,
    });
  });
});

describe("what the redaction takes out (CR 4.1.5, 10.2.2a)", () => {
  it("leaves a payload unchanged when nothing is hidden, and walks nested arrays and objects", () => {
    const value = { a: ["x", { b: "c_1" }], n: 3, t: true, z: null };
    expect(redactSecretIds(value, new Set())).toBe(value);
    expect(redactSecretIds(value, new Set(["c_1"]))).toEqual({
      a: ["x", { b: null }],
      n: 3,
      t: true,
      z: null,
    });
  });

  it("drops a key that names a hidden id inside it, and prefers the longer of two ids", () => {
    expect(
      redactSecretIds(
        { "use:c_1": 1, "c_12-x": 2, ok: "c_12" },
        new Set(["c_1", "c_12"]),
      ),
    ).toEqual({ ok: null });
    expect(redactSecretIds("a.c_12.b", new Set(["c_1", "c_12"]))).toBe(
      "a.[hidden].b",
    );
  });
});

describe("whose choices and windows a viewer sees (CR 9.2.8d, 10.2.2a)", () => {
  it("the chooser always sees their own choice, and an open choice is never hidden", () => {
    const s = runnerTurn(fresh());
    putCard(s, "subliminal-messaging", "corp:archives", {
      id: "sm-1",
    }).faceup = false;
    s.pendingChoice = {
      sourceId: "sm-1",
      chooser: "corp",
      options: [
        {
          id: "x",
          label: "X",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "corp", amount: 0 },
          },
        },
      ],
    };
    expect(choiceHiddenFrom(s, "corp")).toBe(false);
    expect(choiceHiddenFrom(s, "runner")).toBe(true);
    expect(choiceHiddenFrom(s, "spectator")).toBe(true);
    s.pendingChoice.shownToOpponent = true;
    expect(choiceHiddenFrom(s, "runner")).toBe(false);
  });

  it("a reaction window that holds only hidden instances is left out; one with none is kept", () => {
    const s = runnerTurn(fresh());
    installRoot(s, "pad-campaign", "pad-1", false);
    s.pendingAbilities.push({
      id: "pa-h",
      abilityKey: "on-turn-begin",
      sourceId: "pad-1",
      controller: "corp",
      mandatory: true,
      status: "pending",
      independentOfSource: false,
      windowId: null,
    });
    s.reactionStack.push(
      structuredClone({
        ...(s.reactionStack[0] ?? {}),
        id: "w-hidden",
        pendingInstanceIds: ["pa-h"],
      }) as (typeof s.reactionStack)[number],
      structuredClone({
        ...(s.reactionStack[0] ?? {}),
        id: "w-empty",
        pendingInstanceIds: [],
      }) as (typeof s.reactionStack)[number],
    );
    const runner = seatPendingView(s, "runner");
    expect(runner.reactionStack.map((frame) => frame.id)).toEqual(["w-empty"]);
    expect(seatPendingView(s, "corp").reactionStack).toHaveLength(2);
  });
});

describe("a choice while the Corp looks at R&D: the count is hidden only when it follows the looked-at cards (CR 1.21.2, 10.2.2a, 10.2.3a)", () => {
  /**
   * The Corp looks at the top card of R&D (`rd-1`); `options` is the Corp's
   * choice. PAD Campaign `pad-1` is rezzed and `pad-2` facedown in roots.
   * `lookedAt: false` leaves R&D unlooked; `look: false` is a choice made
   * after the look is over.
   */
  function looking(
    options: Array<{ id: string; label: string }>,
    { lookedAt = true, look = true } = {},
  ): GameState {
    const s = fresh();
    stackRd(s, [["hedge-fund", "rd-1"]]);
    installRoot(s, "pad-campaign", "pad-1");
    installRoot(s, "pad-campaign", "pad-2", false);
    if (lookedAt) lookAtCards(s, ["rd-1"], s.corp.identityId, "corp");
    s.pendingChoice = {
      sourceId: s.corp.identityId,
      chooser: "corp",
      ...(look ? { look: true } : {}),
      options: options.map(({ id, label }) => ({
        id,
        label,
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "corp", amount: 0 },
        },
      })),
    };
    return s;
  }
  const runnerOptions = (s: GameState) =>
    engineIdView(s, "runner").pendingChoice?.options.map((o) => o.label);

  it("a lone decline is one hidden option, as a pick beside it would be (CR 10.2.2a)", () => {
    expect(
      runnerOptions(looking([{ id: "decline", label: "Decline" }])),
    ).toEqual(["Hidden"]);
    expect(
      runnerOptions(
        looking([
          { id: "pick:rd-1", label: "Pick it" },
          { id: "decline", label: "Decline" },
        ]),
      ),
    ).toEqual(["Hidden"]);
  });

  it("a lone option over a card on the table stays in view (CR 10.2.3a)", () => {
    expect(
      runnerOptions(looking([{ id: "rez:pad-1", label: "Rez PAD Campaign" }])),
    ).toEqual(["Rez PAD Campaign"]);
  });

  it("two fixed options that name no looked-at card stay in view (CR 10.2.3a, 10.2.3b)", () => {
    expect(
      runnerOptions(
        looking([
          { id: "leave-top", label: "Leave it" },
          { id: "trash-top", label: "Trash it" },
        ]),
      ),
    ).toEqual(["Leave it", "Trash it"]);
  });

  it("with nothing looked at, a lone decline stays in view (CR 10.2.3a)", () => {
    expect(
      runnerOptions(
        looking([{ id: "decline", label: "Decline" }], { lookedAt: false }),
      ),
    ).toEqual(["Decline"]);
  });

  it("a pick over a facedown card on the table beside a decline stays in view: only looked-at cards count (CR 4.6.3, 10.2.3a)", () => {
    expect(
      runnerOptions(
        looking([
          { id: "place:pad-2", label: "Place a counter on it" },
          { id: "decline", label: "Decline" },
        ]),
      ),
      // Both options stay; the one over a card the Runner may not see is
      // labelled "Hidden", as any such option is (CR 10.2.2a).
    ).toEqual(["Hidden", "Decline"]);
  });

  it("once the look is over, a choice naming a card the Corp looked at stays in view (CR 1.21.6, 10.2.3a)", () => {
    expect(
      runnerOptions(
        looking(
          [
            { id: "trash-top:rd-1", label: "Trash the top card" },
            { id: "decline", label: "Decline" },
          ],
          { look: false },
        ),
      ),
      // Both options stay; the one over a card the Runner may not see is
      // labelled "Hidden", as any such option is (CR 10.2.2a).
    ).toEqual(["Hidden", "Decline"]);
  });
});
