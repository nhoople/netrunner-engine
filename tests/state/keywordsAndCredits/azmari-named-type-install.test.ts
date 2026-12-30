/**
 * Azmari EdTech: Shaping the Future (printed text: "When your turn ends, you
 * may name a card type. Gain 2[credit] the first time each turn the Runner
 * plays or installs a card that has the type you last named this way.")
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, replaceIdentity } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("Azmari EdTech pays the Corp when the Runner installs a card of the named type", () => {
  /** The Runner's first action, the Corp having named `type` at its turn's end. */
  function named(type: "program"): GameState {
    const s = toRunnerAction(
      endTurn(newGame({ grip: ["corroder", "gordian-blade", "desperado"] })),
    );
    s.runner.credits = 20;
    // Set directly: played, Azmari's offer comes again and again as the turn
    // ends (filed for area 11, the Azmari loop row), so the turn never ends.
    const azmari = putCard(
      s,
      "azmari-edtech-shaping-the-future",
      "corp:identity",
    );
    replaceIdentity(s, "corp", azmari.id);
    azmari.azmariNamedType = type;
    return s;
  }

  it("the first program is worth 2 credits, the second in the turn nothing", () => {
    let s = named("program");
    const before = s.corp.credits;
    s = runnerInstall(s, "corroder-1");
    expect(s.corp.credits).toBe(before + 2);
    s = runnerInstall(s, "gordian-blade-1");
    expect(s.corp.credits).toBe(before + 2);
  });

  it("control: with program named, a piece of hardware is worth nothing", () => {
    const s = named("program");
    expect(runnerInstall(s, "desperado-1").corp.credits).toBe(s.corp.credits);
  });
});
