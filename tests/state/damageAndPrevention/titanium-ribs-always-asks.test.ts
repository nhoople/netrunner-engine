/**
 * Titanium Ribs asks the Runner which grip cards damage trashes whatever the
 * grip holds, and shows the grip's cards to the other seats only while the
 * grip is revealed. Expected values come from the rules and the printed
 * text only:
 *
 * - Titanium Ribs: "When you install Titanium Ribs, suffer 2 meat damage.
 *   You choose the card(s) from your grip to trash whenever you take damage
 *   (including the damage taken by installing Titanium Ribs)."
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip".
 *   CR 10.2.2b: "A player cannot learn hidden information without the aid of
 *   a game effect". A question skipped because every grip card is a copy of
 *   one card would tell the Corp so. CR 10.2.3a: the number of cards in the
 *   grip is open.
 * - Harishchandra Ent.: "While the Runner is tagged, they play with the grip
 *   revealed." CR 10.2.3b: "Open information cannot be hidden from an
 *   opponent."
 */
import { describe, expect, it } from "vitest";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  endTurn,
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

const RIBS = "titanium-ribs-1";
const OTHERS = ["corp", "spectator"] as const;
const SAME = Array<string>(5).fill("corroder");
const MIXED = ["corroder", "daily-casts", "dirty-laundry", "imp", "diesel"];
const TITLES = /Corroder|Daily Casts|Dirty Laundry|Imp\b|Diesel/;

/**
 * Make the grip exactly `defs` (as `grip-0`, `grip-1`, ...) after
 * `keep`; `name` replaces "grip" in the ids.
 */
function dealGrip(
  s: GameState,
  keep: string[],
  defs: readonly string[],
  name = "grip",
) {
  const ids = defs.map(
    (d, i) => putCard(s, d, "runner:grip", { id: `${name}-${i}` }).id,
  );
  setZone(s, "runner:grip", [...keep, ...ids]);
}

/** Titanium Ribs installed from a grip of itself and `defs`: 2 meat damage. */
function installDamage(defs: readonly string[], corpIdentity?: string) {
  let s = newGame({ grip: ["titanium-ribs"], corpIdentity });
  s = toRunnerAction(s);
  dealGrip(s, [RIBS], defs);
  // Harishchandra Ent. reveals a tagged Runner's grip; where the tag came
  // from is not the point.
  if (corpIdentity) s.runner.tags = 1;
  return runnerInstall(s, RIBS);
}

/** Titanium Ribs in play since the last turn, a grip of `defs`, and Scorched Earth: 4 meat damage. */
function scorchedDamage(defs: readonly string[]) {
  let s = newGame({ grip: ["titanium-ribs"], hq: ["scorched-earth"] });
  s = toRunnerAction(s);
  dealGrip(s, [RIBS], ["sure-gamble", "sure-gamble", "sure-gamble"], "early");
  s = runnerInstall(s, RIBS);
  while (s.pendingChoice) s = pickCard(s, optionIds(s)[0]!);
  s = endTurn(s);
  dealGrip(s, [], defs);
  // Scorched Earth needs a tagged Runner; where the tag came from is not the point.
  s.runner.tags = 1;
  return play(s, "scorched-earth-1");
}

function pickCard(s: GameState, id: string): GameState {
  const optionId = optionIds(s).find((o) => o.includes(id));
  expect(optionId, `an option for ${id}`).toBeDefined();
  return must(s, { type: "choose_option", optionId: optionId! });
}
const readChoice = (s: GameState, v: Viewer) => {
  const c = engineIdView(s, v).pendingChoice;
  return JSON.stringify([c?.prompt, c?.options.map((o) => [o.id, o.label])]);
};
const labels = (s: GameState, v: Viewer) =>
  engineIdView(s, v).pendingChoice?.options.map((o) => o.label);

const DAMAGE = [
  { name: "its own install's 2 damage", take: installDamage, amount: 2 },
  { name: "Scorched Earth's 4 damage", take: scorchedDamage, amount: 4 },
];

describe("Titanium Ribs asks the Runner whatever the grip holds (printed; CR 10.2.2a, 10.2.2b)", () => {
  for (const { name, take, amount } of DAMAGE) {
    for (const [grip, defs] of [
      ["five different cards [control]", MIXED],
      ["five copies of one card", SAME],
    ] as const) {
      it(`${name}: the Runner chooses each card trashed from a grip of ${grip} (CR 10.2.2b)`, () => {
        let s = take(defs);
        for (let i = 0; i < amount; i++) {
          expect(s.pendingChoice?.chooser, `asked for card ${i + 1}`).toBe(
            "runner",
          );
          expect(s.pendingChoice!.prompt).toMatch(
            new RegExp(`card to trash for the damage.*${i + 1} of ${amount}`),
          );
          expect(s.pendingChoice!.options).toHaveLength(5 - i);
          for (const l of labels(s, "runner")!) expect(l).toMatch(TITLES);
          s = pickCard(s, `grip-${4 - i}`);
        }
        expect(s.pendingChoice).toBeNull();
        expect(s.runner.hand).toEqual(
          Array.from({ length: 5 - amount }, (_, i) => `grip-${i}`),
        );
      });
    }

    it(`${name}: the Corp and a spectator see the same game for five copies of one card as for five different cards, and no grip card is named (CR 10.2.2a, 10.2.2b)`, () => {
      let same = take(SAME);
      let mixed = take(MIXED);
      for (let i = 0; i < amount; i++) {
        for (const v of OTHERS) {
          for (const s of [mixed, same]) {
            const text = readChoice(s, v);
            expect(text, `${v}, card ${i + 1}`).not.toMatch(TITLES);
            expect(text, `${v}, card ${i + 1}`).not.toMatch(/grip-\d/);
          }
          expect(getPublicView(same, v), `${v}, card ${i + 1}`).toEqual(
            getPublicView(mixed, v),
          );
        }
        same = pickCard(same, `grip-${i}`);
        mixed = pickCard(mixed, `grip-${i}`);
      }
    });
  }
});

describe("damage finished by a Titanium Ribs pick is still that turn's damage", () => {
  it("Esâ Afontov's first core damage of the turn triggers once the card is picked, and the second does not (printed)", () => {
    let s = newGame({
      runnerIdentity: "esa-afontov-eco-insurrectionist",
      grip: ["titanium-ribs"],
    });
    s = toRunnerAction(s);
    dealGrip(s, [RIBS], ["sure-gamble", "sure-gamble"], "early");
    s = runnerInstall(s, RIBS);
    while (s.pendingChoice) s = pickCard(s, optionIds(s)[0]!);
    dealGrip(s, [], SAME);
    const core = () =>
      evalEffect({ state: s, sourceId: s.corp.identityId }, fx.coreDamage(1));
    core();
    s = pickCard(s, "grip-0");
    expect(optionIds(s)).toContain("draw-sabotage");
    s = must(s, {
      type: "choose_option",
      optionId: optionIds(s).find((o) => o !== "draw-sabotage")!,
    });
    core();
    s = pickCard(s, "grip-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(["grip-2", "grip-3", "grip-4"]);
  });
});

describe("while the whole grip is revealed, Titanium Ribs' pick is open (CR 10.2.3b)", () => {
  it("with Harishchandra Ent. and a tagged Runner, the Corp and a spectator see the grip cards of each pick by name (CR 10.2.3b)", () => {
    let s = installDamage(MIXED, "harishchandra-ent-where-youre-the-star");
    expect(
      getPublicView(s, "corp").opponent.revealedHand,
      "control: the Corp sees the grip",
    ).toHaveLength(5);
    for (let i = 0; i < 2; i++) {
      const own = labels(s, "runner")!;
      expect(own).toHaveLength(5 - i);
      for (const l of own) expect(l).toMatch(TITLES);
      for (const v of OTHERS)
        expect(anyOrder(labels(s, v)), `${v}, card ${i + 1}`).toEqual(
          anyOrder(own),
        );
      s = pickCard(s, `grip-${i}`);
    }
  });
});
