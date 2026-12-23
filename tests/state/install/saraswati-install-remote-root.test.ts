/**
 * Saraswati Mnemonics: Endless Exploration: "[click], 1[credit]: Install 1
 * card from HQ in the root of a remote server, then place 1 advancement
 * counter on it. You cannot score or rez that card until your next turn
 * begins."
 *
 * The install is a normal install (CR 8.5.16) limited by the text to a
 * remote server's root, existing or new (CR 8.5.2a), so ice, which never
 * goes in a root (CR 8.5.2d), is not a card it may pick, and an upgrade is
 * not offered a central root (CR 8.5.2c, 1.2.1). The card is facedown
 * (CR 8.5.2). An asset where an asset is trashes it (CR 8.5.6a). The cost
 * is the click and the credit (CR 1.16.9).
 *
 * Option ids: `choose-card:<id>` picks a card, `install-dest:<server>` or
 * `install-dest-trash:<server>` declares the destination (`__new_remote__`
 * for a new remote).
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
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  score,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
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

const SARASWATI = "saraswati-mnemonics-endless-exploration";
const NEW = "__new_remote__";

/** Answer the open choice with one step, so the next choice stays open. */
function choose(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

/** Declare `server` without asking to trash cards there first. */
function declare(s: GameState, server: string): GameState {
  const plain = `install-dest:${server}`;
  if (optionIds(s).includes(plain)) return choose(s, plain);
  return choose(s, `install-dest-trash:${server}`);
}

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

/**
 * Turn 1: PAD Campaign installed in a new remote by the basic action, then
 * Saraswati's ability used: the Corp is choosing the card to install.
 */
function used(): { s: GameState; remote: string; before: GameState } {
  let s = newGame({
    corpIdentity: SARASWATI,
    hq: [
      "pad-campaign",
      "adonis-campaign",
      "ice-wall",
      "manegarm-skunkworks",
      "hostile-takeover",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = act(s, { type: "pass_window" });
  const before = snapshot(s);
  s = act(s, {
    type: "use_identity_ability",
    abilityId: "saraswati-install-advance",
  });
  return { s, remote, before };
}

describe("Saraswati Mnemonics installs from HQ in the root of a remote server (CR 8.5.2a, 8.5.16)", () => {
  it("ice is not offered, and an upgrade is offered only remote roots: the existing remote or a new one (CR 8.5.2c, 8.5.2d)", () => {
    const { s, remote } = used();
    expect(optionIds(s)).not.toContain("choose-card:ice-wall-1");
    const t = choose(s, "choose-card:manegarm-skunkworks-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it("costs a click and 1 credit; the card is facedown in a new remote's root with 1 advancement counter (CR 1.16.9, 8.5.2)", () => {
    const { s, before } = used();
    let t = choose(s, "choose-card:adonis-campaign-1");
    t = declare(t, NEW);
    const server = serverOf(t, "adonis-campaign-1");
    expect(t.servers[server as never]!.root).toEqual(["adonis-campaign-1"]);
    expect(t.cards["adonis-campaign-1"]!.faceup).toBe(false);
    expectStateDelta(before, t, {
      "corp.credits": -1,
      "corp.clicks": -1,
      "cards.adonis-campaign-1.advancementCounters": { to: 1 },
    });
  });

  it("an asset installed where PAD Campaign is trashes PAD Campaign (CR 8.5.6a)", () => {
    const { s, remote } = used();
    let t = choose(s, "choose-card:adonis-campaign-1");
    t = declare(t, remote);
    // The trash is required: answer a one-card pick if the engine asks.
    if (optionIds(t).includes("choose-card:pad-campaign-1")) {
      t = choose(t, "choose-card:pad-campaign-1");
    }
    expect(t.corp.discardPile).toContain("pad-campaign-1");
    expect(t.servers[remote as never]!.root).toEqual(["adonis-campaign-1"]);
  });

  it("the card cannot be rezzed this turn, while PAD Campaign installed by the basic action can (control); it can be on the Corp's next turn (printed text)", () => {
    const { s } = used();
    let t = choose(s, "choose-card:adonis-campaign-1");
    t = declare(t, NEW);
    const rezzable = legalActions(t)
      .filter((a) => a.type === "rez_asset")
      .map((a) => (a as { cardId: string }).cardId);
    expect(rezzable).toContain("pad-campaign-1");
    expect(rezzable).not.toContain("adonis-campaign-1");
    // Nor at any later window up to the Corp's next action this turn.
    expect(() => rez(t, "adonis-campaign-1")).toThrow(/not a legal action/);
    // Next turn: an action, then the window after it where a rez may come.
    t = act(nextCorpTurn(t), { type: "basic_gain_credit" });
    t = rez(t, "adonis-campaign-1");
    expect(t.cards["adonis-campaign-1"]!.rezzed).toBe(true);
  });

  it("an agenda advanced to its requirement cannot be scored this turn; it can be on the Corp's next turn (printed text)", () => {
    const { s } = used();
    let t = choose(s, "choose-card:hostile-takeover-1");
    t = declare(t, NEW);
    // 1 counter from Saraswati, 1 from the advance: Hostile Takeover needs 2.
    t = advance(t, "hostile-takeover-1");
    expect(t.cards["hostile-takeover-1"]!.advancementCounters).toBe(2);
    // Not listed at any window up to the Corp's next action this turn.
    expect(() => score(t, "hostile-takeover-1")).toThrow(/not a legal action/);
    // Next turn: an action, then the window after it where a score may come.
    t = act(nextCorpTurn(t), { type: "basic_gain_credit" });
    t = score(t, "hostile-takeover-1");
    expect(t.corp.scoreArea).toContain("hostile-takeover-1");
  });
});
