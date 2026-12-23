/**
 * Toshiyuki Sakai swapped with an agenda from HQ while the Runner accesses
 * him (CR 7.1.7, 10.3.1j, 7.4.6).
 *
 * - Toshiyuki Sakai: "If Toshiyuki Sakai is accessed while installed, you
 *   may swap him with an agenda or asset from HQ. The new agenda or asset is
 *   installed unrezzed, and keeps all advancement tokens on Toshiyuki
 *   Sakai. The Runner can choose not to access the new card."
 * - CR 7.1.7: "If a card moves to another location while it is being
 *   accessed, the access ends immediately."
 * - CR 10.3.1j: "If a server is being breached and 1 or more cards entered
 *   the root of that server since the previous checkpoint, for each such
 *   card, the Runner declares whether or not it becomes a candidate for
 *   access in this breach."
 * - CR 7.3.4: "This process repeats until there are no longer any
 *   candidates." The breach goes on to the other card in the root.
 *
 * The remote holds Toshiyuki Sakai and an unrezzed Manta Grid in its root;
 * HQ holds Breaking News. Every game is set up by legal actions
 * (tests/helpers/game.ts).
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
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  serverOf,
  startRun,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SAKAI = "toshiyuki-sakai-1";
const MANTA = "manta-grid-1";
const NEWS = "breaking-news-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Pass the windows of the access in progress, stealing an accessed agenda
 * (CR 7.1.6), until a choice opens or a card is offered.
 */
function toNextChoiceOrOffer(s: GameState): GameState {
  for (let i = 0; i < 20 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "access_card")) return s;
    const next =
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = step(s, next);
  }
  return s;
}

function offered(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/** The option of the open choice whose id names `cardId` and `part`. */
function optionWith(s: GameState, ...parts: string[]): string {
  const option = s.pendingChoice?.options.find((o) =>
    parts.every((p) => o.id.includes(p)),
  );
  if (!option) {
    throw new Error(
      `no option with ${parts.join(" ")}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return option.id;
}

/**
 * The Corp installs Toshiyuki Sakai in a new remote and Manta Grid in its
 * root. The Runner runs the remote, accesses Sakai first, and the Corp
 * swaps him with Breaking News from HQ. Returns at the Runner's declaration
 * for the new card.
 */
function sakaiSwapped(): { s: GameState; remote: string } {
  let s = newGame({
    hq: ["toshiyuki-sakai", "manta-grid", "breaking-news"],
    rd: ["hedge-fund"],
  });
  s = corpInstall(s, SAKAI, "new");
  const remote = serverOf(s, SAKAI);
  s = corpInstall(s, MANTA, { root: remote });
  s = endTurn(s);
  s = startRun(s, remote, "breach", null);
  expect(offered(s).sort()).toEqual([MANTA, SAKAI].sort());
  s = act(s, { type: "access_card", cardId: SAKAI });
  s = toNextChoiceOrOffer(s);
  expect(s.pendingChoice?.chooser).toBe("corp");
  s = step(s, {
    type: "choose_option",
    optionId: optionWith(s, "swap", NEWS),
  });
  s = toNextChoiceOrOffer(s);
  expect(s.cards[NEWS]!.zone).toBe(`server:${remote}:root`);
  expect(s.corp.hand).toContain(SAKAI);
  expect(s.pendingChoice?.chooser).toBe("runner");
  return { s, remote };
}

describe("Toshiyuki Sakai swapped during the Runner's access (CR 7.1.7, 10.3.1j)", () => {
  it("the Runner may choose not to access the new card: it stays installed, unstolen, and the breach goes on to Manta Grid (CR 10.3.1j, 7.3.4)", () => {
    const swapped = sakaiSwapped();
    let s = swapped.s;
    const remote = swapped.remote;
    s = step(s, {
      type: "choose_option",
      optionId: optionWith(s, "no", NEWS),
    });
    s = toNextChoiceOrOffer(s);
    expect(offered(s)).toEqual([MANTA]);
    s = act(s, { type: "access_card", cardId: MANTA });
    s = toNextChoiceOrOffer(s);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.cards[NEWS]!.zone).toBe(`server:${remote}:root`);
  });

  it("the Runner may choose to access the new card: they steal Breaking News in this breach, and the breach goes on to Manta Grid (CR 10.3.1j, 7.3.4)", () => {
    let { s } = sakaiSwapped();
    s = step(s, {
      type: "choose_option",
      optionId: optionWith(s, "yes", NEWS),
    });
    // Access each card offered until the breach has none left.
    const accessed: string[] = [];
    for (let i = 0; i < 6; i++) {
      s = toNextChoiceOrOffer(s);
      const next = offered(s)[0];
      if (!next) break;
      accessed.push(next);
      s = step(s, { type: "access_card", cardId: next });
    }
    expect(accessed.sort()).toEqual([MANTA, NEWS].sort());
    expect(s.runner.scoreArea).toEqual([NEWS]);
  });
});
