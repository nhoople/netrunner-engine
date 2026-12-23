/**
 * Blanked Ghost Runner lends no credits during a run, a blanked Jesminder
 * Sareen prevents no tag, a blanked Zona Sul Shipping is not trashed when
 * the Runner is tagged, and a blanked Starlight Crusade Funding neither
 * takes a click nor waives a double event's additional cost (CR 9.12.1d).
 * Each test sets the game up by legal actions (tests/helpers/game.ts),
 * fires the card's situation with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: hosted credits,
 * tags, cards and zones, clicks.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take `action` if the engine accepts it; otherwise the state is unchanged. */
function attempt(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

/**
 * Play Account Siphon on HQ ("Run HQ. If successful, instead of breaching
 * HQ, you may force the Corp to lose up to 5[credit], then you gain
 * 2[credit] for each credit lost and take 2 tags.") and use its ability,
 * up to the Runner's next action. Abilities pending at once resolve in the
 * order the engine lists them first. `game.ts` has no helper that answers
 * these choices.
 */
function accountSiphon(s: GameState): GameState {
  const played = applyAction(s, {
    type: "play_event",
    cardId: "account-siphon-1",
    serverId: "hq",
  });
  if (!played.ok) throw new Error(played.error);
  s = played.state;
  for (let step = 0; step < 50; step++) {
    if (!s.run && !s.pendingChoice && s.timingKey === "runner.takeAction") {
      return s;
    }
    const legal = legalActions(s);
    const options = legal.flatMap((a) =>
      a.type === "choose_option" ? [a.optionId] : [],
    );
    const siphon = options.filter((id) => id.startsWith("siphon:")).pop();
    const order = options.find((id) => id.startsWith("trigger:"));
    const optionId = siphon ?? order ?? options.find((id) => id === "breach");
    const next: Action | undefined = optionId
      ? { type: "choose_option", optionId }
      : (legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window"));
    if (!next) throw new Error(`accountSiphon: no step at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    s = result.state;
  }
  throw new Error("accountSiphon: the Runner's next action was not reached");
}

describe("blanked Ghost Runner (CR 9.12.1d, 1.10.4c)", () => {
  it("Ghost Runner: its credits can be spent during a run, and not once Ghost Runner is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          rd: ["ice-wall"],
          grip: ["ghost-runner", "corroder"],
        });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "ghost-runner-1");
        s = runnerInstall(s, "corroder-1");
        // Set directly: the Runner's empty pool is not what the test is about.
        s.runner.credits = 0;
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      },
      "ghost-runner-1",
      // Corroder breaks Ice Wall's subroutine for 1 credit.
      (s) =>
        attempt(s, {
          type: "break_subroutine",
          breakerId: "corroder-1",
          subIndex: 0,
        }),
    );
    const onGhostRunner = (s: GameState) =>
      s.cards["ghost-runner-1"]!.hostedCredits;
    expect(onGhostRunner(unblanked.before)).toBe(3);
    expect(onGhostRunner(unblanked.after)).toBe(2);
    expect(onGhostRunner(blanked.after)).toBe(3);
  });
});

describe("blanked tag abilities (CR 9.12.1d)", () => {
  it("Jesminder Sareen: Girl Behind the Curtain: the first time each run the Runner would take tags, 1 is prevented, and none once Jesminder is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      // The Runner's identity is Jesminder Sareen from the start of the game
      // (CR 1.6.1).
      () =>
        endTurn(
          newGame({
            runnerIdentity: "jesminder-sareen-girl-behind-the-curtain",
            grip: ["account-siphon"],
          }),
        ),
      "jesminder-sareen-girl-behind-the-curtain-1",
      accountSiphon,
    );
    expect(unblanked.after.runner.tags).toBe(1);
    expect(blanked.after.runner.tags).toBe(2);
  });

  it("Zona Sul Shipping: it is trashed when the Runner is tagged, and stays once Zona Sul Shipping is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          endTurn(newGame({ grip: ["zona-sul-shipping", "account-siphon"] })),
          "zona-sul-shipping-1",
        ),
      "zona-sul-shipping-1",
      (s) => accountSiphon(toRunnerAction(s)),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.tags).toBe(2);
    }
    expect(unblanked.after.runner.discardPile).toContain("zona-sul-shipping-1");
    expect(blanked.after.runner.installed).toContain("zona-sul-shipping-1");
  });
});

describe("blanked Starlight Crusade Funding (CR 9.12.1d)", () => {
  it("Starlight Crusade Funding: additional costs on each double event are ignored, and not once Starlight Crusade Funding is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          endTurn(
            newGame({ grip: ["starlight-crusade-funding", "lucky-find"] }),
          ),
          "starlight-crusade-funding-1",
        ),
      "starlight-crusade-funding-1",
      // Lucky Find, a double event: "As an additional cost to play this
      // event, spend [click]. Gain 9[credit]." It costs 3.
      (s) => play(s, "lucky-find-1"),
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.runner.credits).toBe(before.runner.credits + 6);
    }
    expect(unblanked.after.runner.clicks).toBe(
      unblanked.before.runner.clicks - 1,
    );
    expect(blanked.after.runner.clicks).toBe(blanked.before.runner.clicks - 2);
  });

  it("Starlight Crusade Funding: the Runner loses a click when their turn begins, and not once Starlight Crusade Funding is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          endTurn(newGame({ grip: ["starlight-crusade-funding"] })),
          "starlight-crusade-funding-1",
        ),
      "starlight-crusade-funding-1",
      // Play on to the Runner's next turn.
      (s) => toRunnerAction(endTurn(s)),
    );
    expect(unblanked.after.runner.clicks).toBe(3);
    expect(blanked.after.runner.clicks).toBe(4);
  });
});
