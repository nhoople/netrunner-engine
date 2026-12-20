/**
 * The shared hidden-zone choice (src/state/visibility/hiddenZoneChoice.ts).
 *
 * CR 10.2.2a: HQ, the grip, R&D, the stack and facedown cards are hidden
 * information. CR 10.2.2b: the other player may not learn which of those
 * cards have some property from how a choice over them runs. CR 10.2.3a:
 * faceup cards are open information, so a choice over them only need offer
 * what qualifies.
 *
 * `facesHiddenFromOthers` says whether a pool holds a card the chooser may
 * pick from that the other player or a spectator cannot see.
 * `openHiddenZoneChoice` opens the choice: with "None" when nothing
 * qualifies but the pool is hidden, with the option count hidden, and with a
 * decline when the ability says "may".
 */
import { describe, expect, it } from "vitest";
import type { ChoiceOption } from "../../../src/effects/ir/effect.js";
import type { GameState } from "../../../src/state/types/game.js";
import {
  facesHiddenFromOthers,
  openHiddenZoneChoice,
} from "../../../src/state/visibility/hiddenZoneChoice.js";
import { act, newGame } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

function faceupInArchives(s: GameState, id: string): void {
  putCard(s, "hedge-fund", "corp:archives", { id }).faceup = true;
}

function option(id: string): ChoiceOption {
  return {
    id,
    label: id,
    effect: {
      op: "do",
      action: { kind: "gain_credits", side: "corp", amount: 1 },
    },
  };
}

describe("facesHiddenFromOthers (CR 10.2.2a)", () => {
  it("an empty pool hides nothing", () => {
    const s = newGame({});
    expect(facesHiddenFromOthers(s, "corp", [])).toBe(false);
  });

  it("an HQ card: the Corp sees it, the Runner and a spectator do not", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    expect(facesHiddenFromOthers(s, "corp", ["hq-card"])).toBe(true);
  });

  it("a grip card: the Runner sees it, the Corp and a spectator do not", () => {
    const s = newGame({});
    putCard(s, "sure-gamble", "runner:grip", { id: "grip-card" });
    expect(facesHiddenFromOthers(s, "runner", ["grip-card"])).toBe(true);
  });

  it("an R&D card counts for the Corp, who looks at it to pick (CR 8.7.1a)", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:rd", { id: "rd-card" });
    expect(facesHiddenFromOthers(s, "corp", ["rd-card"])).toBe(true);
  });

  it("a stack card counts for the Runner, who looks at it to pick (CR 8.7.1a)", () => {
    const s = newGame({});
    putCard(s, "sure-gamble", "runner:stack", { id: "stack-card" });
    expect(facesHiddenFromOthers(s, "runner", ["stack-card"])).toBe(true);
  });

  it("a card the chooser cannot see either does not count: its face cannot shape the choice", () => {
    const s = newGame({});
    putCard(s, "sure-gamble", "runner:grip", { id: "grip-card" });
    expect(facesHiddenFromOthers(s, "corp", ["grip-card"])).toBe(false);
  });

  it("a faceup Archives card is open to everyone (CR 10.2.3a)", () => {
    const s = newGame({});
    faceupInArchives(s, "open-card");
    expect(facesHiddenFromOthers(s, "corp", ["open-card"])).toBe(false);
    expect(facesHiddenFromOthers(s, "runner", ["open-card"])).toBe(false);
  });

  it("one hidden card among open ones is enough", () => {
    const s = newGame({});
    faceupInArchives(s, "open-card");
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    expect(facesHiddenFromOthers(s, "corp", ["open-card", "hq-card"])).toBe(
      true,
    );
  });

  it("unrezzed ice counts for the Corp; rezzed ice does not", () => {
    const s = newGame({});
    const ice = putCard(s, "ice-wall", "server:hq:ice", { id: "ice" });
    expect(facesHiddenFromOthers(s, "corp", ["ice"])).toBe(true);
    ice.rezzed = true;
    ice.faceup = true;
    expect(facesHiddenFromOthers(s, "corp", ["ice"])).toBe(false);
  });
});

describe("openHiddenZoneChoice (CR 10.2.2b)", () => {
  it("nothing qualifies and the pool is open: no choice opens", () => {
    const s = newGame({});
    faceupInArchives(s, "open-card");
    const opened = openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["open-card"],
      options: [],
    });
    expect(opened).toBe(false);
    expect(s.pendingChoice).toBeNull();
  });

  it("nothing qualifies but the pool is hidden: the choice opens with only None, count hidden", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    const opened = openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["hq-card"],
      options: [],
    });
    expect(opened).toBe(true);
    expect(s.pendingChoice).toMatchObject({
      sourceId: "src",
      chooser: "corp",
      optionCountHidden: true,
    });
    expect(s.pendingChoice!.options.map((o) => [o.id, o.label])).toEqual([
      ["hidden-zone:none", "None"],
    ]);
  });

  it("choosing None changes nothing", () => {
    let s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["hq-card"],
      options: [],
    });
    const credits = s.corp.credits;
    const runnerCredits = s.runner.credits;
    s = act(s, { type: "choose_option", optionId: "hidden-zone:none" });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits);
    expect(s.runner.credits).toBe(runnerCredits);
  });

  it("the card's own words name the empty option", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["hq-card"],
      options: [],
      noneLabel: "Find nothing",
    });
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Find nothing",
    ]);
  });

  it("an ability that says may offers a Decline beside what qualifies", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["hq-card"],
      options: [option("pick")],
      optional: true,
    });
    expect(s.pendingChoice!.options.map((o) => [o.id, o.label])).toEqual([
      ["pick", "pick"],
      ["hidden-zone:none", "Decline"],
    ]);
  });

  it("without may, a qualifying card is the only option, still with its count hidden: it is not resolved for the chooser", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    const opened = openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["hq-card"],
      options: [option("pick")],
    });
    expect(opened).toBe(true);
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual(["pick"]);
    expect(s.pendingChoice!.optionCountHidden).toBe(true);
  });

  it("over open cards the count is not hidden (CR 10.2.3a)", () => {
    const s = newGame({});
    faceupInArchives(s, "open-card");
    openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["open-card"],
      options: [option("pick")],
    });
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual(["pick"]);
    expect(s.pendingChoice).not.toHaveProperty("optionCountHidden");
  });

  it("the prompt reaches the choice and the log line the log", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["hq-card"],
      options: [option("pick")],
      prompt: "Choose a card in HQ",
      logLine: "The Corp chooses a card in HQ.",
    });
    expect(s.pendingChoice!.prompt).toBe("Choose a card in HQ");
    expect(s.log.at(-1)).toBe("The Corp chooses a card in HQ.");
  });

  it("without a prompt or log line, the choice has no prompt and logs nothing", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    const logLength = s.log.length;
    openHiddenZoneChoice(s, {
      sourceId: "src",
      chooser: "corp",
      pool: ["hq-card"],
      options: [option("pick")],
    });
    expect(s.pendingChoice).not.toHaveProperty("prompt");
    expect(s.log).toHaveLength(logLength);
  });

  it("another open choice comes first: nothing opens", () => {
    const s = newGame({});
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-card" });
    openHiddenZoneChoice(s, {
      sourceId: "first",
      chooser: "corp",
      pool: ["hq-card"],
      options: [option("pick")],
    });
    const opened = openHiddenZoneChoice(s, {
      sourceId: "second",
      chooser: "corp",
      pool: ["hq-card"],
      options: [option("other")],
    });
    expect(opened).toBe(false);
    expect(s.pendingChoice!.sourceId).toBe("first");
  });
});
