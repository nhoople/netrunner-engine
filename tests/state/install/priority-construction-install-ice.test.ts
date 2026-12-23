/**
 * Priority Construction: "As an additional cost to play this operation,
 * spend [click]. Install a piece of ice from HQ protecting a remote server
 * (ignoring all costs). Place 3 advancement tokens on that ice."
 *
 * The install is a normal install (CR 8.5.16) limited by the text to a
 * remote server, existing or new (CR 8.5.2a). Ignoring all costs removes
 * the ice's install cost (CR 1.16.5c, 1.16.6b); the play cost and the
 * additional click of the operation are paid (CR 1.16.7, 1.16.10). The ice
 * is facedown and unrezzed (CR 8.5.2) in the outermost position
 * (CR 8.5.2d).
 *
 * Setup by legal moves on turn 1: Ice Wall installed protecting a new
 * remote, then Priority Construction played.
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
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, serverOf } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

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

/**
 * Turn 1: Ice Wall protecting `remote`, Priority Construction played and
 * Enigma chosen: the Corp is choosing the server. `before` is the state
 * just before the play.
 */
function played(): { s: GameState; remote: string; before: GameState } {
  let s = newGame({ hq: ["priority-construction", "ice-wall", "enigma"] });
  s = corpInstall(s, "ice-wall-1", "new");
  const remote = serverOf(s, "ice-wall-1");
  s = act(s, { type: "pass_window" });
  const before = snapshot(s);
  s = act(s, { type: "play_operation", cardId: "priority-construction-1" });
  if (optionIds(s).includes("choose-card:enigma-1")) {
    s = choose(s, "choose-card:enigma-1");
  }
  return { s, remote, before };
}

describe("Priority Construction installs ice from HQ protecting a remote server (CR 8.5.2a, 8.5.16)", () => {
  it("offers only remote servers, the existing one or a new one, never a central server (printed text)", () => {
    const { s, remote } = played();
    expect(destinations(s)).toEqual(anyOrder([NEW, remote]));
  });

  it("ignoring all costs: Enigma on a server Ice Wall protects costs no credits; only the play cost and the two clicks are paid (CR 1.16.5c, 1.16.6b, 1.16.10)", () => {
    const { s, remote, before } = played();
    const t = choose(s, `install-dest:${remote}`);
    expect(t.servers[remote as never]!.ice).toContain("enigma-1");
    // 1 credit is Priority Construction's play cost; Enigma's install
    // cost (1, for Ice Wall) is ignored.
    expectStateDelta(before, t, { "corp.credits": -1, "corp.clicks": -2 });
  });

  it("Enigma goes outermost, facedown and unrezzed, with 3 advancement counters (CR 8.5.2, 8.5.2d)", () => {
    const { s, remote } = played();
    const t = choose(s, `install-dest:${remote}`);
    expect(t.servers[remote as never]!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(t.cards["enigma-1"]!.faceup).toBe(false);
    expect(t.cards["enigma-1"]!.rezzed).toBe(false);
    expect(t.cards["enigma-1"]!.advancementCounters).toBe(3);
  });
});
