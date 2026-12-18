/**
 * Ibrahim Salem's trash from the grip does not tell a spectator how many
 * cards of the named type the grip holds.
 *
 * - Ibrahim Salem (asset): "As an additional cost to rez Ibrahim Salem,
 *   forfeit an agenda. When your turn begins, name a card type. Look at
 *   the Runner's grip and trash 1 card in it of the named type."
 * - Hostile Takeover (agenda, 2 advancements, 1 point), scored to be
 *   forfeited. Corroder and Gordian Blade are programs; Sure Gamble is an
 *   event.
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip".
 *   The Runner owns the grip and the Corp looks at it, so both know what it
 *   holds; a spectator sees neither hand.
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." Whether the Corp is asked which card to trash, and what a
 *   spectator is shown of it, must not depend on how many cards of the
 *   named type the grip holds.
 * - CR 10.2.3a: "the number of cards in ... the grip" is open information.
 *
 * Form: games that differ only in the definition of `grip-2`: (a) Corroder,
 * Sure Gamble (one program); (b) Corroder, Gordian Blade (two). On turn 1
 * the Corp installs and scores Hostile Takeover; on turn 2 it installs
 * Ibrahim Salem in a new remote and rezzes it, forfeiting Hostile Takeover.
 * Both players take credits with their other clicks; when the Corp's turn
 * 3 begins, Ibrahim's ability asks the Corp to name a type, and it names
 * program.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { PublicView } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const IBRAHIM = "ibrahim-salem-1";
const TAKEOVER = "hostile-takeover-1";

type Position = "a" | "b";

const GRIP_2: Record<Position, string> = {
  a: "sure-gamble",
  b: "gordian-blade",
};

/** Ibrahim rezzed; the Corp's turn 3 has begun and its ability is asking for a type. */
function build(position: Position): GameState {
  let s = newGame({ hq: ["hostile-takeover", "ibrahim-salem"] });
  putCard(s, "corroder", "runner:grip", { id: "grip-1" });
  putCard(s, GRIP_2[position], "runner:grip", { id: "grip-2" });
  setZone(s, "runner:grip", ["grip-1", "grip-2"]);
  s = installAndScore(s, TAKEOVER);
  // The Corp's identity may add a card from Archives on a score: declined.
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, IBRAHIM, "new");
  s = rez(s, IBRAHIM);
  if (!s.cards[IBRAHIM]!.rezzed) throw new Error("Ibrahim was not rezzed");
  if (s.cards[TAKEOVER]!.zone === "corp:score") {
    throw new Error("Hostile Takeover was not forfeited");
  }
  s = endTurn(s);
  // The Runner's four clicks each take a credit; then play on to the
  // Corp's turn begin, where Ibrahim's choice opens.
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  if (s.pendingChoice?.sourceId !== IBRAHIM) {
    throw new Error(`Ibrahim's choice is not open at ${s.timingKey}`);
  }
  return s;
}

/** The Corp names program, a listed option. */
function nameProgram(s: GameState): GameState {
  const option = s.pendingChoice?.options.find((o) => /program/i.test(o.label));
  if (!option) throw new Error("program is not offered as a type");
  const listed = legalActions(s).some(
    (a) => a.type === "choose_option" && a.optionId === option.id,
  );
  if (!listed) throw new Error("naming program is not a listed action");
  return act(s, { type: "choose_option", optionId: option.id });
}

/** What a seat is shown of the open choice, its options in no particular order. */
function choiceSeen(view: PublicView) {
  const choice = view.pendingChoice;
  return {
    timingKey: view.timingKey,
    pendingChoice: choice
      ? {
          ...choice,
          options: [...choice.options]
            .map((o) => JSON.stringify(o))
            .sort()
            .map((o) => JSON.parse(o) as unknown),
        }
      : null,
    pendingExclusiveChoices: view.pendingExclusiveChoices,
  };
}

describe("Ibrahim Salem: a spectator cannot tell how many cards of the named type the grip holds (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: the positions look alike to a spectator before the type is named: same grip size, and the same choice (CR 10.2.3a)", () => {
    const a = build("a");
    const b = build("b");
    expect(getPublicView(b, "spectator").opponent.handCount).toBe(
      getPublicView(a, "spectator").opponent.handCount,
    );
    expect(choiceSeen(getPublicView(b, "spectator"))).toEqual(
      choiceSeen(getPublicView(a, "spectator")),
    );
  });

  it("control: in (b), after the Corp names program, the Corp is asked which program to trash, offered Corroder and Gordian Blade; trashing Corroder puts it in the heap (Ibrahim Salem)", () => {
    let s = nameProgram(build("b"));
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(labels.filter((l) => l.includes("Corroder"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("Gordian Blade"))).toHaveLength(1);
    const option = s.pendingChoice!.options.find((o) =>
      o.label.includes("Corroder"),
    )!;
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: option.id });
    expectStateDelta(before, s, {
      "cards.grip-1.zone": { from: "runner:grip", to: "runner:heap" },
    });
    expect(s.cards["grip-2"]!.zone).toBe("runner:grip");
  });

  it("after the Corp names program, a spectator is shown the same thing (a Corp choice open, the same options) whether the grip holds one program (a) or two (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = nameProgram(build("a"));
    const b = nameProgram(build("b"));
    expect(getPublicView(b, "spectator").pendingChoice?.chooser).toBe("corp");
    expect(
      choiceSeen(getPublicView(a, "spectator")),
      "spectator: (a) one program vs (b) two",
    ).toEqual(choiceSeen(getPublicView(b, "spectator")));
  });

  it("control: in (a), once the trash resolves, Corroder is in the heap and Sure Gamble stays in the grip (Ibrahim Salem)", () => {
    let s = nameProgram(build("a"));
    if (s.pendingChoice) {
      const option = s.pendingChoice.options.find((o) =>
        o.label.includes("Corroder"),
      );
      if (!option) throw new Error("Corroder is not offered");
      s = act(s, { type: "choose_option", optionId: option.id });
    }
    expect(s.cards["grip-1"]!.zone).toBe("runner:heap");
    expect(s.cards["grip-2"]!.zone).toBe("runner:grip");
  });
});
