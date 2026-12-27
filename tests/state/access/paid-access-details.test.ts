/**
 * Smaller points of paying during an access: a steal whose cost flatlines the
 * Runner, a must-trash that leaves no room for hosting, two offers on one
 * breach, and an advancement effect's follow-up (CR 1.7.2, 1.16, 7.1.5, 7.2).
 *
 * Set directly: credits, power counters and what Cupellation hosts, since how
 * they got there is not what these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { finishPlaceAdvancementsOnTarget } from "../../../src/effects/eval.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  score,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq, hostCard, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const offered = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);

/** The Runner's turn, with `card` alone in a new remote server. */
function remoteWith(
  card: string,
  grip: string[],
  corpIdentity?: string,
): GameState {
  const s = newGame({
    hq: [card],
    grip,
    ...(corpIdentity ? { corpIdentity } : {}),
  });
  return toRunnerAction(endTurn(corpInstall(s, `${card}-1`, "new")));
}

/** Pass every window until the Runner is accessing `cardId` and may act. */
function toMidAccess(s: GameState, cardId: string): GameState {
  for (let i = 0; i < 40; i++) {
    if (s.run?.accessingCardId === cardId) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run");
    if (!next) break;
    s = act(s, next);
  }
  throw new Error(`never accessed ${cardId}; stopped at ${s.timingKey}`);
}

/** Decline offers, pass windows and take damage until `stop`. */
function pass(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 40; i++) {
    if (stop(s)) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => "optionId" in a && a.optionId === "decline") ??
      legal.find((a) => a.type === "accept_damage") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = act(s, next);
  }
  throw new Error(`pass: stopped at ${s.timingKey}`);
}

describe("Obokata Protocol's 4 net damage as a cost to steal it (CR 1.7.2, 1.16.10)", () => {
  /** The Runner accesses it with `grip` cards in the grip and steals it. */
  function steal(grip: number, corpIdentity?: string): GameState {
    let s = remoteWith(
      "obokata-protocol",
      Array.from({ length: grip }, () => "easy-mark"),
      corpIdentity,
    );
    while (s.runner.hand.length > grip) {
      s.runner.deck.push(s.runner.hand.pop()!);
    }
    for (const id of s.runner.deck) s.cards[id]!.zone = "runner:stack";
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    s = toMidAccess(s, "obokata-protocol-1");
    return act(s, { type: "steal_agenda", cardId: "obokata-protocol-1" });
  }

  it("a Runner with 3 cards in the grip is flatlined and steals nothing", () => {
    const s = steal(3);
    expect(s.done).toBe(true);
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("the same when Chronos Protocol has the Corp choose the first card trashed", () => {
    let s = steal(3, "chronos-protocol-selective-mind-mapping");
    const pick = offered(s)?.find((id) => id.startsWith("chronos:"));
    s = act(s, { type: "choose_option", optionId: pick! });
    expect(s.done).toBe(true);
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("with 5 cards, the steal goes on after the Corp's choice", () => {
    let s = steal(5, "chronos-protocol-selective-mind-mapping");
    const pick = offered(s)?.find((id) => id.startsWith("chronos:"));
    s = act(s, { type: "choose_option", optionId: pick! });
    expect(s.done ?? false).toBe(false);
    expect(s.runner.scoreArea).toEqual(["obokata-protocol-1"]);
  });
});

describe("Cupellation (CR 7.1.5c, 7.1.5d, 7.2.1)", () => {
  it("cannot host a card Neutralize All Threats says to trash, if the Runner could pay", () => {
    let s = remoteWith("daniela-jorge-inacio", [
      "easy-mark",
      "easy-mark",
      "easy-mark",
    ]);
    // Rezzed, so its additional cost applies and the trash may be declined.
    s.cards["daniela-jorge-inacio-1"]!.rezzed = true;
    putCard(s, "neutralize-all-threats", "runner:installed");
    putCard(s, "cupellation", "runner:installed");
    s.runner.credits = 10;
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    s = toMidAccess(s, "daniela-jorge-inacio-1");
    const r = applyAction(s, {
      type: "access_host_non_agenda_faceup",
      cardId: "daniela-jorge-inacio-1",
    });
    expect(r).toMatchObject({
      ok: false,
      error: "The Runner must trash this card, if able.",
      cites: [{ number: "7.1.5c" }],
    });
  });

  it("hosts the card when nothing says it must be trashed", () => {
    let s = remoteWith("daniela-jorge-inacio", ["easy-mark", "easy-mark"]);
    const host = putCard(s, "cupellation", "runner:installed").id;
    s.runner.credits = 10;
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    s = toMidAccess(s, "daniela-jorge-inacio-1");
    s = act(s, {
      type: "access_host_non_agenda_faceup",
      cardId: "daniela-jorge-inacio-1",
    });
    expect(s.cards[host]!.hostedCardIds).toEqual(["daniela-jorge-inacio-1"]);
    expect(s.runner.credits).toBe(9);
  });

  it("and The Twinning are offered one after the other when the Runner breaches HQ", () => {
    let s = toRunnerAction(endTurn(newGame({ hq: ["ice-wall", "ice-wall"] })));
    const cup = putCard(s, "cupellation", "runner:installed").id;
    hostCard(s, "pad-campaign", cup);
    const twin = putCard(s, "the-twinning", "runner:installed").id;
    s.cards[twin]!.powerCounters = 2;
    s.runner.credits = 5;
    s = startRun(s, "hq", "breach", null);
    const seen: string[][] = [];
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const ids = offered(s)!;
      seen.push(ids);
      s = act(s, {
        type: "choose_option",
        optionId: ids.find((id) => /decline|pass|skip|no/.test(id)) ?? ids[0]!,
      });
    }
    expect(seen).toEqual([
      ["bonus", "decline"],
      ["twinning-access:1", "twinning-access:2", "decline"],
    ]);
  });
});

describe("an encounter forced by an access outside a run (CR 6.1.4b)", () => {
  it("Chrysalis accessed from HQ through Gang Sign: Nisei MK II ends the encounter only, and the Runner may still pay 1 to trash it", () => {
    let s = newGame({
      hq: ["hostile-takeover", "chrysalis"],
      grip: ["gang-sign", "easy-mark", "easy-mark", "easy-mark", "easy-mark"],
    });
    s = endTurn(corpInstall(s, "hostile-takeover-1", "new"));
    s = runnerInstall(s, "gang-sign-1");
    putCard(s, "nisei-mk-ii", "corp:score", { id: "nisei" }).agendaCounters = 1;
    s = toCorpAction(endTurn(s));
    s = advance(advance(s, "hostile-takeover-1"), "hostile-takeover-1");
    s = score(s, "hostile-takeover-1");
    s = pass(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = accessFromHq(s, "chrysalis-1");
    const trash = { type: "trash_accessed", cardId: "chrysalis-1" } as const;
    const mayTrash = (x: GameState) =>
      legalActions(x).some((a) => a.type === trash.type);
    s = pass(s, (x) => !!x.run?.encounter);
    expect(mayTrash(s)).toBe(false);
    // Nisei MK II: "Hosted agenda counter: End the run." No run is in
    // progress, so only the encounter ends, before its 2 net damage.
    const grip = s.runner.hand.length;
    const nisei = (x: GameState) =>
      legalActions(x).find((a) => "cardId" in a && a.cardId === "nisei");
    s = act(
      pass(s, (x) => !!nisei(x)),
      nisei(s)!,
    );
    s = pass(s, (x) => !x.run?.encounter);
    expect(s.runner.hand.length).toBe(grip);
    expect(mayTrash(s)).toBe(true);
    const before = s.runner.credits;
    s = act(s, trash);
    expect(s.runner.credits).toBe(before - 1);
    expect(s.corp.discardPile).toContain("chrysalis-1");
  });
});

describe("placing advancement counters, then doing something more (CR 1.13)", () => {
  it.each(["ice-wall-1", "no-such-card"])(
    "the second part happens once for the target %s",
    (target) => {
      const s = corpInstall(newGame({ hq: ["ice-wall"] }), "ice-wall-1", {
        ice: "hq",
      });
      const before = s.corp.credits;
      const r = finishPlaceAdvancementsOnTarget(
        { state: s, sourceId: "ice-wall-1" },
        {
          kind: "place_advancements",
          amount: 1,
          then: {
            op: "do",
            action: { kind: "gain_credits", side: "corp", amount: 1 },
          },
        } as Parameters<typeof finishPlaceAdvancementsOnTarget>[1],
        "ice-wall-1",
        s.cards["ice-wall-1"]!,
        target,
      );
      expect(r.ok).toBe(true);
      expect(s.corp.credits - before).toBe(1);
    },
  );
});
