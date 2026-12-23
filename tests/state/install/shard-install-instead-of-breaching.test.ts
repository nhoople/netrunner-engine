/**
 * Hades Shard, Utopia Shard and Eden Shard: install from the grip instead
 * of breaching (CR 9.6.9, 6.9.5b, 8.5.11, 1.2.1).
 *
 * - Eden Shard: "Whenever you make a successful run on R&D, instead of
 *   breaching R&D, you may install this resource from your grip, ignoring
 *   all costs." Hades Shard reads the same for Archives, Utopia Shard for
 *   HQ. Each has an install cost of 7.
 * - CR 9.6.9: an ability with "may" is optional; declined, it has no
 *   effect, and CR 6.9.5b ("The Runner breaches the attacked server")
 *   goes on as normal.
 * - CR 8.5.11: an install cost must be paid "unless an ability indicates
 *   that this cost should be ignored". The Runner has 5 credits, less than
 *   7, so the install shows the cost was ignored.
 * - The ability asks for the Shard "from your grip": a Shard in the stack,
 *   or one already installed, offers nothing (CR 1.2.1).
 *
 * Eden Shard's accept and decline from the grip are checked in
 * tests/state/install/runner-effect-install.test.ts; this file covers the
 * other two Shards and the Shard out of the grip. Every game is set up by
 * legal actions (tests/helpers/game.ts). The Corp holds only Breaking News:
 * a breach of HQ steals one, and its discard to hand size at the end of its
 * first turn puts one facedown in Archives (CR 5.5.4c), where a breach
 * steals it too.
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
import { act, endTurn, newGame, passRun } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const AGENDAS = Array.from({ length: 5 }, () => "breaking-news");

/**
 * The Runner's first action, with `grip` and `stack` dealt. HQ holds five
 * Breaking News, the Corp draws a sixth and discards one to Archives; R&D
 * has a Breaking News left on top.
 */
function game(grip: readonly string[], stack: readonly string[] = []) {
  const s = endTurn(
    newGame({
      hq: AGENDAS,
      rd: ["breaking-news", "breaking-news"],
      grip,
      stack,
    }),
  );
  expect(s.corp.discardPile).toHaveLength(1);
  expect(s.runner.credits).toBeLessThan(7);
  return s;
}

/** Run `server` and walk it to the first choice or its end. */
function run(s: GameState, server: ServerId): GameState {
  return passRun(act(s, { type: "basic_run", serverId: server }));
}

function finish(s: GameState): GameState {
  if (s.run) s = passRun(s);
  expect(s.pendingChoice ?? null).toBeNull();
  expect(s.run).toBeNull();
  return s;
}

const SHARDS: Array<[string, ServerId, string]> = [
  ["hades-shard", "archives", "Archives"],
  ["utopia-shard", "hq", "HQ"],
];

describe.each(SHARDS)(
  "%s: install it from the grip instead of breaching %s (CR 9.6.9, 8.5.11)",
  (shard, server, name) => {
    const id = `${shard}-1`;

    it(`the Runner is asked whether to install it or breach ${name}`, () => {
      const s = run(game([shard]), server);
      expect(s.pendingChoice?.chooser).toBe("runner");
      expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
        anyOrder(["breach", "install"]),
      );
    });

    it(`accepting installs it, ignoring its install cost of 7, and ${name} is not breached (CR 8.5.11)`, () => {
      let s = game([shard]);
      const before = snapshot(s);
      s = finish(
        act(run(s, server), { type: "choose_option", optionId: "install" }),
      );
      expectStateDelta(before, s, {
        [`cards.${id}.zone`]: { from: "runner:grip", to: "runner:installed" },
      });
      expect(s.cards[id]!.faceup).toBe(true);
      expect(s.runner.credits).toBe(before.runner.credits);
      expect(s.runner.scoreArea).toEqual([]);
    });

    it(`declining leaves it in the grip and ${name} is breached as normal: the Runner steals a Breaking News (CR 9.6.9, 6.9.5b)`, () => {
      let s = game([shard]);
      const before = snapshot(s);
      s = finish(
        act(run(s, server), { type: "choose_option", optionId: "breach" }),
      );
      expect(s.cards[id]!.zone).toBe("runner:grip");
      expect(s.runner.scoreArea).toHaveLength(1);
      expect(s.runner.credits).toBe(before.runner.credits);
    });
  },
);

describe("Eden Shard out of the grip offers nothing (CR 1.2.1)", () => {
  it("Eden Shard in the stack: a successful run on R&D asks nothing and R&D is breached", () => {
    let s = game([], ["eden-shard"]);
    const before = snapshot(s);
    s = run(s, "rd");
    expect(s.pendingChoice ?? null).toBeNull();
    s = finish(s);
    expectStateDelta(before, s, {
      "cards.breaking-news-7.zone": { from: "corp:rd", to: "runner:score" },
    });
    expect(s.cards["eden-shard-1"]!.zone).toBe("runner:stack");
  });

  it("Eden Shard already installed: a second successful run on R&D the same turn asks nothing and R&D is breached", () => {
    let s = game(["eden-shard"]);
    s = finish(
      act(run(s, "rd"), { type: "choose_option", optionId: "install" }),
    );
    expect(s.runner.installed).toContain("eden-shard-1");
    expect(s.runner.scoreArea).toEqual([]);
    s = run(s, "rd");
    expect(s.pendingChoice ?? null).toBeNull();
    s = finish(s);
    expect(s.runner.scoreArea).toEqual(["breaking-news-7"]);
    expect(s.runner.installed).toContain("eden-shard-1");
  });
});
