/**
 * Asa Group: Security Through Vigilance: "The first time each turn you
 * install a card, you may install 1 non-agenda card from HQ in the root of
 * or protecting the same server."
 *
 * The extra install is a normal install (CR 8.5.16): the text limits the
 * card (not an agenda) and the destination (the server the first card went
 * to, CR 8.5.2a), and says nothing of costs, so the install cost is paid
 * (CR 1.16.6b, 8.5.16d). The ability meets its condition only on the first
 * install of a turn.
 *
 * Steps are taken with `applyAction` so no open choice is answered by the
 * helpers. Option ids: `accept` / `decline` answer the "may",
 * `choose-card:<id>` picks a card, `install-dest:<server>` or
 * `install-dest-trash:<server>` declares the destination.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { act, endTurn, newGame, toCorpAction } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  atCorpAction,
  drive,
  optionIds,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** One step, with no idle pass after it, so an open choice stays open. */
function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

const choose = (s: GameState, optionId: string) =>
  step(s, { type: "choose_option", optionId });

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

/** The server a card was installed in or protects. */
function serverOf(s: GameState, cardId: string): string {
  const m = /^server:(.+):(root|ice)$/.exec(s.cards[cardId]!.zone);
  if (!m) throw new Error(`${cardId} is not installed`);
  return m[1]!;
}

/** The basic install action from HQ to a new remote. */
const toNewRemote = (cardId: string): Action => ({
  type: "basic_install",
  cardId,
  destination: { kind: "new_remote" },
});

/**
 * Test-local: from the Corp's turn to the Corp's next action. The Runner
 * takes a credit with each click; at the Corp's turn start a one-option
 * "continue" choice can open while a card is in Archives, which this
 * answers (no shared helper does yet).
 */
function nextCorpTurn(s: GameState): GameState {
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  if (s.pendingChoice) {
    expect(optionIds(s)).toEqual(["continue"]);
    s = act(s, { type: "choose_option", optionId: "continue" });
  }
  return toCorpAction(s);
}

function game(): GameState {
  return newGame({
    corpIdentity: "asa-group-security-through-vigilance",
    hq: [
      "pad-campaign",
      "hostile-takeover",
      "ice-wall",
      "enigma",
      "manegarm-skunkworks",
    ],
  });
}

describe("Asa Group installs a non-agenda card in the same server after the first install of a turn (CR 8.5.2a, 8.5.16)", () => {
  it("the agenda is not offered, and the only destination is the server PAD Campaign went to, for ice and for an upgrade", () => {
    let s = step(game(), toNewRemote("pad-campaign-1"));
    const server = serverOf(s, "pad-campaign-1");
    expect(optionIds(s)).toEqual(anyOrder(["accept", "decline"]));
    s = choose(s, "accept");
    expect(optionIds(s)).not.toContain("choose-card:hostile-takeover-1");
    expect(optionIds(s)).toContain("choose-card:ice-wall-1");
    expect(destinations(choose(s, "choose-card:ice-wall-1"))).toEqual([server]);
    expect(
      destinations(choose(s, "choose-card:manegarm-skunkworks-1")),
    ).toEqual([server]);
  });

  it("the extra install pays its install cost: Enigma protecting a server Ice Wall protects costs 1 credit (CR 1.16.6b, 8.5.16d)", () => {
    let s = step(game(), toNewRemote("ice-wall-1"));
    const server = serverOf(s, "ice-wall-1");
    s = choose(s, "accept");
    const before = snapshot(s);
    s = choose(s, "choose-card:enigma-1");
    s = choose(
      s,
      optionIds(s).includes(`install-dest:${server}`)
        ? `install-dest:${server}`
        : `install-dest-trash:${server}`,
    );
    expect(s.servers[server as never]!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  it("the second install of a turn does not offer it again; the first install of the next turn does (control)", () => {
    let s = step(game(), toNewRemote("pad-campaign-1"));
    s = choose(s, "decline");
    s = act(s, { type: "pass_window" });
    s = step(s, toNewRemote("ice-wall-1"));
    expect(s.cards["ice-wall-1"]!.zone).toMatch(/^server:remote-\d+:ice$/);
    expect(optionIds(s)).not.toContain("accept");
    s = nextCorpTurn(act(s, { type: "pass_window" }));
    s = step(s, toNewRemote("enigma-1"));
    expect(optionIds(s)).toEqual(anyOrder(["accept", "decline"]));
  });
});
