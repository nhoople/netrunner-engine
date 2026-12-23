/**
 * Scatter Field: "[subroutine] You may install 1 card from HQ."
 *
 * The install is a normal install (CR 8.5.16), during the run as outside
 * it: the text names no destination, so the Corp may declare an existing
 * server or a new remote (CR 8.5.2a); an asset goes in a remote's root
 * (CR 8.5.2b) and trashes the asset there (CR 8.5.6a); an upgrade goes in
 * any root (CR 8.5.2c) unless it says "Remote server only." (CR 8.5.12);
 * ice pays 1 credit per ice already protecting the server (CR 1.16.6b).
 *
 * Setup by legal moves: on turn 1 the Corp installs Scatter Field on R&D
 * and PAD Campaign in a new remote; on the Runner's turn the Runner runs
 * R&D, the Corp rezzes Scatter Field on approach, and the Runner breaks
 * nothing, so its first subroutine resolves.
 *
 * Option ids: `choose-card:<id>` picks a card, `choose-cards-done` stops,
 * `install-dest:<server>` or `install-dest-trash:<server>` declares the
 * destination (`__new_remote__` for a new remote).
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
  newGame,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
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
 * Walk the run in progress until a choice opens: the Corp rezzes `iceId`
 * when it may, and otherwise every window is passed and the Runner goes on
 * (breaking nothing).
 */
function walkToChoice(s: GameState, iceId: string): GameState {
  for (let i = 0; i < 60 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === iceId) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`walkToChoice: stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  if (!s.pendingChoice) throw new Error("walkToChoice: no choice opened");
  return s;
}

/** Take one legal action, without passing for idle seats. */
function step(s: GameState, action: Action) {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** Scatter Field's install subroutine resolving: the Corp is choosing a card. */
function subroutine(): { s: GameState; remote: string } {
  let s = newGame({
    hq: [
      "scatter-field",
      "pad-campaign",
      "adonis-campaign",
      "ice-wall",
      "manegarm-skunkworks",
      "calibration-testing",
    ],
  });
  s = corpInstall(s, "scatter-field-1", { ice: "rd" });
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: "rd" });
  s = walkToChoice(s, "scatter-field-1");
  expect(s.cards["scatter-field-1"]!.rezzed).toBe(true);
  expect(optionIds(s)).toContain("choose-card:adonis-campaign-1");
  return { s, remote };
}

describe("Scatter Field's subroutine installs from HQ as a normal install (CR 8.5.2a, 8.5.16)", () => {
  it("an asset may go in the existing remote's root, and trashes PAD Campaign there (CR 8.5.2b, 8.5.6a)", () => {
    const { s, remote } = subroutine();
    let t = choose(s, "choose-card:adonis-campaign-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
    t = choose(
      t,
      optionIds(t).find((id) => id.endsWith(`:${remote}`))!,
    );
    if (optionIds(t).includes("choose-card:pad-campaign-1")) {
      t = choose(t, "choose-card:pad-campaign-1");
    }
    expect(t.corp.discardPile).toContain("pad-campaign-1");
    expect(t.cards["adonis-campaign-1"]!.zone).toBe(`server:${remote}:root`);
  });

  it("an upgrade may go in the root of any server, the attacked R&D too (CR 8.5.2c)", () => {
    const { s, remote } = subroutine();
    const t = choose(s, "choose-card:manegarm-skunkworks-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
  });

  it('Calibration Testing, "Remote server only.", is offered no central root (CR 8.5.12)', () => {
    const { s, remote } = subroutine();
    const t = choose(s, "choose-card:calibration-testing-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it("ice may protect any server, and pays 1 credit on R&D, which Scatter Field protects (CR 1.16.6b)", () => {
    const { s, remote } = subroutine();
    const before = snapshot(s);
    let t = choose(s, "choose-card:ice-wall-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
    t = choose(t, "install-dest:rd");
    expectStateDelta(before, t, {
      "corp.credits": -1,
      "cards.ice-wall-1.zone": { from: "corp:hq", to: "server:rd:ice" },
    });
  });
});
