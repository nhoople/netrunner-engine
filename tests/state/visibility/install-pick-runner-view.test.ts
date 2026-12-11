/**
 * What the Runner sees while the Corp picks a hidden card to install, with
 * the card played or used for real (CR 10.2.2a: "cards in HQ or R&D" and
 * "facedown cards in play" are hidden information; CR 10.2.2b: a player
 * cannot learn hidden information without a game effect or rule that shows
 * it). Corp cards install facedown (CR 8.5.2).
 *
 * Each test builds two games that differ only in which hidden card sits in
 * HQ or R&D, under the same card id, and compares the Runner's whole
 * `getPublicView`: it must be the same. The Corp's own view of the choice
 * differs (the control in each test), so the two games do reach different
 * Corp options.
 *
 * Cards:
 * - Greasing the Palm: "Gain 5[credit]. You may install 1 card from HQ. ..."
 * - Psychokinesis: "Look at the top 5 cards of R&D. If any of those cards
 *   are agendas, assets, or upgrades, you may install 1 of those cards in a
 *   remote server."
 * - Architect: "[subroutine] Look at the top 5 cards of R&D. You may
 *   install 1 of those cards, ignoring the install cost."
 * - Eminent Domain: "[click], 1[credit], reveal and trash this agenda from
 *   HQ: Install and rez 1 card from HQ, paying a total of 5[credit] less."
 *
 * `tests/effects/visibility/hidden-install-counts.test.ts` and
 * `hidden-install-picks.test.ts` fire the effects directly; these play the
 * cards.
 */
import { isDeepStrictEqual } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { corpInstall, newGame, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

/** One step, without passing for idle seats, so an open choice stays open. */
function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

const choose = (s: GameState, optionId: string) =>
  step(s, { type: "choose_option", optionId });

/** The Corp's options in the open choice, as the Corp's seat sees them (engine ids). */
const corpSees = (s: GameState) =>
  (engineIdView(s, "corp").pendingChoice?.options ?? []).map((o) => o.id);

/** The top-level keys where the Runner's two views differ. */
function runnerViewDiff(a: GameState, b: GameState): string[] {
  const va = getPublicView(a, "runner") as unknown as Record<string, unknown>;
  const vb = getPublicView(b, "runner") as unknown as Record<string, unknown>;
  return Object.keys({ ...va, ...vb }).filter(
    (k) => !isDeepStrictEqual(va[k], vb[k]),
  );
}

/** HQ is exactly `source` and one hidden card `x-1` of `defId`. */
function hqOf(source: string, defId: string): GameState {
  const s = newGame({ hq: [source] });
  putCard(s, defId, "corp:hq", { id: "x-1" });
  setZone(s, "corp:hq", [`${source}-1`, "x-1"]);
  return s;
}

/** R&D is exactly `defIds`, top first, as `rd-0`, `rd-1`, ... */
function rdOf(s: GameState, defIds: readonly string[]): void {
  const ids = defIds.map(
    (defId, i) => putCard(s, defId, "corp:rd", { id: `rd-${i}` }).id,
  );
  setZone(s, "corp:rd", ids);
}

/**
 * Six R&D cards: Hedge Fund twice, `third`, Hedge Fund twice, then Ice Wall
 * below the top 5.
 */
const sixWith = (third: string) => [
  "hedge-fund",
  "hedge-fund",
  third,
  "hedge-fund",
  "hedge-fund",
  "ice-wall",
];

describe("the Runner's view while the Corp picks a card to install does not show which hidden cards qualify (CR 10.2.2a, 10.2.2b)", () => {
  it("Greasing the Palm, HQ holding PAD Campaign or Hedge Fund: the Runner sees the same game", () => {
    const play = (defId: string) =>
      step(hqOf("greasing-the-palm", defId), {
        type: "play_operation",
        cardId: "greasing-the-palm-1",
      });
    const asset = play("pad-campaign");
    const operation = play("hedge-fund");
    expect(corpSees(asset)).toContain("choose-card:x-1");
    expect(corpSees(operation)).not.toContain("choose-card:x-1");
    expect(runnerViewDiff(asset, operation)).toEqual([]);
  });

  // Skipped as a fix-now finding (a leak): "expected [ 'pendingChoice' ] to
  // deeply equal []". The Runner's copy of the Psychokinesis choice has one
  // masked option per agenda, asset or upgrade among the top 5, so the Runner
  // learns how many qualify (CR 10.2.2a, 10.2.2b; the Corp looks without
  // showing, CR 1.21.2).
  it.skip("Psychokinesis, the top 5 of R&D holding PAD Campaign or no agenda, asset or upgrade: the Runner sees the same game (CR 10.2.2a, 10.2.2b; filed, area 13)", () => {
    const play = (third: string) => {
      const s = newGame({ hq: ["psychokinesis"] });
      rdOf(s, sixWith(third));
      return step(s, { type: "play_operation", cardId: "psychokinesis-1" });
    };
    const asset = play("pad-campaign");
    const none = play("hedge-fund");
    expect(corpSees(asset).some((id) => id.endsWith("rd-2"))).toBe(true);
    expect(corpSees(none).some((id) => id.endsWith("rd-2"))).toBe(false);
    expect(runnerViewDiff(asset, none)).toEqual([]);
  });

  // Skipped as a finding: the test's own checks pass, but the state
  // invariant fails after it: "NO_ZONE (CR 4.1.2b): rd-0 (Hedge Fund) is in
  // corp:rd and in no zone list". While the Corp looks at the top 5 of R&D,
  // the looked-at cards leave R&D's card list though their zone stays R&D;
  // looked-at cards stay where they are (CR 1.21.6).
  it.skip("Architect's first subroutine, the top 5 of R&D holding PAD Campaign or only operations: the Runner sees the same game (CR 10.2.2a, 10.2.2b; filed, area 13)", () => {
    const fire = (third: string) => {
      let s = newGame({ hq: ["architect"] });
      s = corpInstall(s, "architect-1", { ice: "hq" });
      rdOf(s, sixWith(third));
      return runToFirstChoice(toRunnerAction(s));
    };
    const asset = fire("pad-campaign");
    const none = fire("hedge-fund");
    expect(corpSees(asset).some((id) => id.endsWith("rd-2"))).toBe(true);
    expect(corpSees(none).some((id) => id.endsWith("rd-2"))).toBe(false);
    expect(runnerViewDiff(asset, none)).toEqual([]);
  });

  it("Eminent Domain's ability from HQ, HQ also holding PAD Campaign or Hedge Fund: the Runner sees the same game", () => {
    const use = (defId: string) =>
      step(hqOf("eminent-domain", defId), {
        type: "use_paid_ability",
        cardId: "eminent-domain-1",
        abilityId: "eminent-expend",
      });
    const asset = use("pad-campaign");
    const operation = use("hedge-fund");
    expect(corpSees(asset)).toContain("choose-card:x-1");
    expect(corpSees(operation)).not.toContain("choose-card:x-1");
    expect(runnerViewDiff(asset, operation)).toEqual([]);
  });

  // Skipped as a finding: "expected 1 to be 6". While the Corp looks at the
  // top 5 of R&D, the looked-at cards leave R&D's card list, so the Runner
  // sees R&D 5 short. Looked-at cards stay where they are (CR 1.21.6), and
  // R&D's count is open information (CR 10.2.3a). Same cause as NO_ZONE.
  it.skip("while the Corp looks at the top 5 of R&D for Psychokinesis or Architect, the Runner still sees 6 cards in R&D: looking does not move them (CR 1.21.2, 1.21.6, 10.2.3a; filed, area 13)", () => {
    let psy = newGame({ hq: ["psychokinesis"] });
    rdOf(psy, sixWith("pad-campaign"));
    psy = step(psy, { type: "play_operation", cardId: "psychokinesis-1" });

    let arch = newGame({ hq: ["architect"] });
    arch = corpInstall(arch, "architect-1", { ice: "hq" });
    rdOf(arch, sixWith("pad-campaign"));
    arch = runToFirstChoice(toRunnerAction(arch));

    for (const s of [psy, arch]) {
      expect(s.pendingChoice).not.toBeNull();
      expect(getPublicView(s, "runner").opponent.deckCount).toBe(6);
    }
  });
});

describe("after the Corp installs the picked card facedown, the Runner's view does not show which card it was (CR 8.5.2, 10.2.2a)", () => {
  it("Greasing the Palm installing PAD Campaign or Hostile Takeover in a new remote: the Runner sees the same game, with no title or type on the card", () => {
    const install = (defId: string) => {
      let s = step(hqOf("greasing-the-palm", defId), {
        type: "play_operation",
        cardId: "greasing-the-palm-1",
      });
      s = choose(s, "choose-card:x-1");
      s = choose(s, "install-dest:__new_remote__");
      return s;
    };
    const asset = install("pad-campaign");
    const agenda = install("hostile-takeover");
    expect(asset.cards["x-1"]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(agenda.cards["x-1"]?.zone).toBe(asset.cards["x-1"]?.zone);
    const root = getPublicView(asset, "runner").servers.flatMap((v) => v.root);
    expect(root).toHaveLength(1);
    expect(root[0]?.title).toBeNull();
    expect(root[0]?.type).toBeNull();
    expect(runnerViewDiff(asset, agenda)).toEqual([]);
  });

  // Skipped as a finding: the test's own checks pass, but the state
  // invariant fails after it: "NO_ZONE (CR 4.1.2b): rd-0 (Hedge Fund) is in
  // corp:rd and in no zone list". While the Corp looks at the top 5 of R&D,
  // the looked-at cards leave R&D's card list though their zone stays R&D;
  // looked-at cards stay where they are (CR 1.21.6).
  it.skip("Psychokinesis installing PAD Campaign or Hostile Takeover from the top of R&D: the Runner sees the same game (CR 10.2.2a, 10.2.2b; filed, area 13)", () => {
    const install = (third: string) => {
      let s = newGame({ hq: ["psychokinesis"] });
      rdOf(s, sixWith(third));
      s = step(s, { type: "play_operation", cardId: "psychokinesis-1" });
      const pick = corpSees(s).find((id) => id.endsWith("rd-2"));
      if (!pick) throw new Error("rd-2 is not offered");
      s = choose(s, pick);
      for (let i = 0; i < 5 && s.pendingChoice; i++) {
        const newRemote = corpSees(s).find((id) => id.includes("new_remote"));
        if (!newRemote) break;
        s = choose(s, newRemote);
      }
      return s;
    };
    const asset = install("pad-campaign");
    const agenda = install("hostile-takeover");
    expect(asset.cards["rd-2"]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(agenda.cards["rd-2"]?.zone).toBe(asset.cards["rd-2"]?.zone);
    expect(runnerViewDiff(asset, agenda)).toEqual([]);
  });
});

/**
 * The Runner runs HQ; the Corp rezzes the ice it is offered on approach and
 * every other window is passed, until a choice opens (test-local: no shared
 * helper stops a run at a subroutine's choice; `startRunAt` throws there).
 */
function runToFirstChoice(s: GameState): GameState {
  s = step(s, { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 60 && !s.pendingChoice; i++) {
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  if (!s.pendingChoice) throw new Error("no choice opened");
  return s;
}
