/**
 * Toshiyuki Sakai (printed): "If Toshiyuki Sakai is accessed while
 * installed, you may swap him with an agenda or asset from HQ. The new
 * agenda or asset is installed unrezzed, and keeps all advancement tokens
 * on Toshiyuki Sakai."
 *
 * Written from the rules (CR 8.8.4a, 8.8.4b, 10.2.2a) and the printed text
 * only. Every game is set up by legal actions (tests/helpers/game.ts). The
 * Runner's choice to access the new card is
 * tests/state/access/toshiyuki-sakai-swap-new-card-access.test.ts.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  advance,
  corpInstall,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Whether an option of the open choice names `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return (s.pendingChoice?.options ?? []).some((o) => o.id.includes(cardId));
}

/**
 * Sakai installed in a remote, rezzed and advanced twice by the Corp's
 * actions. HQ holds an agenda, an asset, a piece of ice, an upgrade and an
 * operation. The Runner runs the remote and accesses Sakai. Returns the
 * state with Sakai's choice open.
 */
function board(): { s: GameState; remote: ServerId } {
  let s = newGame({
    hq: [
      "toshiyuki-sakai",
      "hostile-takeover",
      "pad-campaign",
      "ice-wall",
      "akitaro-watanabe",
      "hedge-fund",
    ],
  });
  s = corpInstall(s, "toshiyuki-sakai-1", "new");
  const remote = serverOf(s, "toshiyuki-sakai-1");
  s = rez(s, "toshiyuki-sakai-1");
  s = advance(s, "toshiyuki-sakai-1");
  s = advance(s, "toshiyuki-sakai-1");
  s = startRun(s, remote, "breach", null);
  s = act(s, { type: "access_card", cardId: "toshiyuki-sakai-1" });
  if (s.pendingChoice?.sourceId !== "toshiyuki-sakai-1") {
    throw new Error(`Sakai's choice did not open at ${s.timingKey}`);
  }
  return { s, remote };
}

describe("Toshiyuki Sakai swapped with a card from HQ (CR 8.8.4a, 8.8.4b)", () => {
  it("offers only an agenda or asset from HQ: never ice, an upgrade or an operation (printed text, CR 8.8.2)", () => {
    const { s } = board();
    expect(offers(s, "hostile-takeover-1")).toBe(true);
    expect(offers(s, "pad-campaign-1")).toBe(true);
    expect(offers(s, "ice-wall-1")).toBe(false);
    expect(offers(s, "akitaro-watanabe-1")).toBe(false);
    expect(offers(s, "hedge-fund-1")).toBe(false);
  });

  it("Sakai goes to HQ unrezzed with no counters; the agenda takes his place unrezzed with his 2 advancement tokens", () => {
    const { s: start, remote } = board();
    const before = snapshot(start);
    const option = start.pendingChoice!.options.find((o) =>
      o.id.includes("hostile-takeover-1"),
    )!;
    const s = act(start, { type: "choose_option", optionId: option.id });
    expectStateDelta(before, s, {
      [`servers.${remote}.root`]: {
        from: ["toshiyuki-sakai-1"],
        to: ["hostile-takeover-1"],
      },
      "cards.toshiyuki-sakai-1.zone": {
        from: `server:${remote}:root`,
        to: "corp:hq",
      },
      "cards.toshiyuki-sakai-1.rezzed": { from: true, to: false },
      "cards.hostile-takeover-1.zone": {
        from: "corp:hq",
        to: `server:${remote}:root`,
      },
      "cards.hostile-takeover-1.advancementCounters": { to: 2 },
    });
    expect(s.cards["toshiyuki-sakai-1"]?.advancementCounters ?? 0).toBe(0);
    expect(s.cards["hostile-takeover-1"]?.rezzed).toBe(false);
    expect(s.cards["hostile-takeover-1"]?.faceup).toBe(false);
    // The Runner sees a facedown card with 2 advancement tokens (CR 10.2.2a).
    const root = engineIdView(s, "runner").servers.find((x) => x.id === remote)
      ?.root[0];
    expect(root).toMatchObject({
      title: null,
      rezzed: false,
      advancementCounters: 2,
    });
  });

  it("the Corp may decline: Sakai stays installed, rezzed, with his tokens", () => {
    const { s: start, remote } = board();
    const s = act(start, { type: "choose_option", optionId: "decline" });
    expect(s.servers[remote]?.root).toEqual(["toshiyuki-sakai-1"]);
    expect(s.cards["toshiyuki-sakai-1"]?.rezzed).toBe(true);
    expect(s.cards["toshiyuki-sakai-1"]?.advancementCounters).toBe(2);
    expect(s.cards["hostile-takeover-1"]?.zone).toBe("corp:hq");
  });

  it("the Runner does not see which HQ cards the Corp may choose; the Corp does (CR 10.2.2a)", () => {
    const { s } = board();
    const runnerView = JSON.stringify(engineIdView(s, "runner").pendingChoice);
    expect(runnerView).not.toMatch(/hostile|pad-campaign|PAD Campaign/i);
    expect(JSON.stringify(engineIdView(s, "corp").pendingChoice)).toMatch(
      /hostile-takeover-1/,
    );
  });
});
