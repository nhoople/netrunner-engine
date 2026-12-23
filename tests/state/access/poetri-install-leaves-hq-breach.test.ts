/**
 * A card that leaves the breached server during the breach is not accessed
 * afterwards in that breach (CR 7.4.5).
 *
 * - Poétrï Luxury Brands: All the Rage: "Whenever an agenda is stolen, you
 *   may install 1 non-agenda card from HQ."
 * - Legwork: "Run HQ. If successful, access 2 additional cards when you
 *   breach HQ."
 * - CR 7.4.5: "If a candidate leaves the breached server, it ceases to be a
 *   candidate."
 * - CR 7.3.1a, example: "When the Runner steals Offworld Office, the Corp
 *   uses Poétrï Luxury Brands to install a card from HQ."
 * - CR 7.3.4: "This process repeats until there are no longer any
 *   candidates."
 *
 * HQ holds Breaking News, PAD Campaign and Hedge Fund; Legwork's breach of
 * HQ may access all 3. The Runner's first access draws Breaking News (the
 * draw is steered with `accessFromHq`, CR 7.3.4a). Every game is set up by
 * legal actions (tests/helpers/game.ts).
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
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import { act, endTurn, newGame } from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEWS = "breaking-news-1";
const PAD = "pad-campaign-1";
const HEDGE = "hedge-fund-1";

/**
 * Take the passive step (access the first card offered, steal, finish,
 * continue, pass; the lone "breach" step) until another choice opens, the
 * run ends, or `stop` holds; each card accessed goes into `accessed`.
 * Test-local: no shared helper keeps the cards a breach accessed.
 */
function walk(
  s: GameState,
  accessed: string[],
  stop: (s: GameState) => boolean = () => false,
): GameState {
  const take = (action: Action) => {
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    for (const e of result.events as GameEvent[]) {
      if (e.kind === "access_card") accessed.push(e.card);
    }
    s = result.state;
  };
  for (let i = 0; i < 80 && s.run && !stop(s); i++) {
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      if (ids.join() !== "breach") return s;
      take({ type: "choose_option", optionId: "breach" });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    take(next);
  }
  return s;
}

function choose(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

/**
 * The Corp (Poétrï Luxury Brands) ends its first turn with Breaking News,
 * PAD Campaign and Hedge Fund in HQ. The Runner plays Legwork, the run
 * succeeds, the breach of HQ begins and its first access draws Breaking
 * News, which the Runner steals. Returns at Poétrï's choice.
 */
function stealFirst(): { s: GameState; accessed: string[] } {
  let s = newGame({
    corpIdentity: "poetri-luxury-brands-all-the-rage",
    hq: ["breaking-news", "pad-campaign"],
    rd: ["hedge-fund"],
    grip: ["legwork"],
  });
  s = endTurn(s);
  expect([...s.corp.hand].sort()).toEqual([NEWS, PAD, HEDGE].sort());
  s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
  const accessed: string[] = [];
  s = walk(s, accessed, (x) =>
    legalActions(x).some((a) => a.type === "access_card"),
  );
  s = accessFromHq(s, NEWS);
  accessed.push(NEWS);
  s = walk(s, accessed);
  expect(s.runner.scoreArea).toEqual([NEWS]);
  expect(s.pendingChoice?.chooser).toBe("corp");
  return { s, accessed };
}

describe("a card that leaves HQ during the breach of HQ is not accessed in it (CR 7.4.5)", () => {
  it("PAD Campaign, installed with Poétrï Luxury Brands after the Runner steals Breaking News, is not accessed in the rest of the breach (CR 7.4.5)", () => {
    const first = stealFirst();
    let s = first.s;
    const accessed = first.accessed;
    s = choose(s, `choose-card:${PAD}`);
    // Where it is installed is the Corp's choice: a new remote server.
    for (let i = 0; i < 3 && s.pendingChoice?.chooser === "corp"; i++) {
      s = choose(s, s.pendingChoice.options[0]!.id);
    }
    expect(s.corp.hand).not.toContain(PAD);
    s = walk(s, accessed);
    expect(s.run).toBeNull();
    expect(accessed).toEqual([NEWS, HEDGE]);
    expect(s.cards[PAD]!.zone).toMatch(/^server:remote-\d+:root$/);
  });

  it("control: when the Corp declines Poétrï's install, the breach goes on to access PAD Campaign and Hedge Fund (CR 7.3.4)", () => {
    const first = stealFirst();
    let s = first.s;
    const accessed = first.accessed;
    const decline = s.pendingChoice!.options.find((o) => !o.id.includes(PAD))!;
    s = choose(s, decline.id);
    s = walk(s, accessed);
    expect(s.run).toBeNull();
    expect([...accessed].sort()).toEqual([NEWS, PAD, HEDGE].sort());
    expect(s.corp.hand).toContain(PAD);
  });
});
