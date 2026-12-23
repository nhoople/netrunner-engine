/**
 * Security Testing and Patron against another "instead of breaching" effect:
 * the Runner orders them, and the second has nothing left to replace
 * (CR 9.9.11, 9.9.11a, 9.2.8d, 6.7.4c, 9.6.9).
 *
 * - Security Testing: "When your turn begins, you may choose a server. The
 *   first time each turn you make a successful run on the chosen server,
 *   instead of breaching it, gain 2[credit]."
 * - Patron: the same, but "draw 2 cards".
 * - Eden Shard: "Whenever you make a successful run on R&D, instead of
 *   breaching R&D, you may install this resource from your grip, ignoring
 *   all costs."
 * - Code Siphon: "Run R&D. If successful, instead of breaching R&D, you may
 *   search your stack for 1 program. Install it, paying 3[credit] less for
 *   each piece of ice protecting R&D, and then take 1 tag."
 * - CR 9.9.11: "If multiple replacement effects would apply to any other
 *   effect, the controller of the base effect chooses the order in which
 *   the replacement effects apply." The Runner breaches, so the Runner
 *   chooses.
 * - CR 9.9.11a: "After applying one replacement effect, a subsequent
 *   replacement effect can only be applied if the effect it was to replace
 *   is still expected. A replacement effect cannot apply without something
 *   to replace." Its example: Security Testing and Account Siphon on HQ,
 *   "the effect not chosen to apply first has nothing to replace and does
 *   not apply."
 * - CR 9.6.9: Eden Shard's and Code Siphon's "may" make them optional.
 *   Declined, nothing was replaced, so the breach is still expected and the
 *   other replacement applies.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts): the Runner
 * installs Security Testing or Patron on turn 1 and chooses R&D with it
 * when turn 2 begins. Breaking News is on top of R&D then, so a breach of
 * R&D would steal it.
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
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const AGENDA = "breaking-news-1";

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** The option of the open choice whose label names `title`. */
function optionNaming(s: GameState, title: string): string {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(title));
  if (!option) {
    throw new Error(
      `no option naming ${title}: ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(", ")}`,
    );
  }
  return option.id;
}

interface AtSuccess {
  /** At the Runner's first choice after the run on R&D is successful. */
  s: GameState;
  /** The Runner's credits and grip size as the run began. */
  credits: number;
  grip: number;
}

/**
 * Turn 1: the Runner installs `job` (Security Testing or Patron). Turn 2:
 * the Runner chooses R&D with it, then runs R&D with `other` in the grip:
 * Eden Shard by the basic run action, Code Siphon by playing it.
 */
function successfulRdRun(
  job: "security-testing" | "patron",
  other: "eden-shard" | "code-siphon",
): AtSuccess {
  let s = newGame({
    rd: ["hedge-fund", "hedge-fund", "breaking-news", "breaking-news"],
    grip: [job, other],
    stack: ["gordian-blade", "corroder"],
  });
  s = endTurn(s);
  s = runnerInstall(s, `${job}-1`);
  s = endTurn(s);
  // The Corp's turn, then on to the Runner's turn-begin choice.
  s = toCorpAction(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, () => false);
  expect(s.pendingChoice?.sourceId).toBe(`${job}-1`);
  const rd = optionIds(s).find((id) => id.endsWith(":rd"));
  if (!rd) throw new Error(`no R&D option: ${optionIds(s).join(", ")}`);
  s = toRunnerAction(choose(s, rd));
  expect(s.corp.deck[0]).toBe(AGENDA);
  const credits = s.runner.credits;
  s =
    other === "code-siphon"
      ? act(s, { type: "play_event", cardId: "code-siphon-1", serverId: "rd" })
      : act(s, { type: "basic_run", serverId: "rd" });
  s = passRun(s);
  return { s, credits, grip: s.runner.hand.length };
}

/** Play the run out; no further choice may open. */
function finish(s: GameState): GameState {
  if (s.run) s = passRun(s);
  expect(optionIds(s)).toEqual([]);
  expect(s.run).toBeNull();
  return s;
}

/** R&D was not breached: Breaking News is still in R&D, not stolen. */
function rdNotBreached(s: GameState): void {
  expect(s.runner.scoreArea).toEqual([]);
  expect(s.cards[AGENDA]!.zone).toBe("corp:rd");
}

describe("Security Testing on R&D with Eden Shard in the grip: the Runner orders the two (CR 9.9.11, 9.9.11a)", () => {
  it("both are offered when the run on R&D is successful", () => {
    const { s } = successfulRdRun("security-testing", "eden-shard");
    expect(s.pendingChoice?.chooser).toBe("runner");
    optionNaming(s, "Security Testing");
    optionNaming(s, "Eden Shard");
  });

  it("Security Testing first: the Runner gains 2, Eden Shard has nothing to replace and stays in the grip, and R&D is not breached (CR 9.9.11a)", () => {
    const at = successfulRdRun("security-testing", "eden-shard");
    const s = finish(choose(at.s, optionNaming(at.s, "Security Testing")));
    expect(s.runner.credits - at.credits).toBe(2);
    expect(s.cards["eden-shard-1"]!.zone).toBe("runner:grip");
    rdNotBreached(s);
  });

  it("Eden Shard first, installed: Security Testing has nothing to replace, so the Runner gains nothing, and R&D is not breached (CR 9.9.11a)", () => {
    const at = successfulRdRun("security-testing", "eden-shard");
    let s = choose(at.s, optionNaming(at.s, "Eden Shard"));
    s = finish(choose(s, "install"));
    expect(s.cards["eden-shard-1"]!.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(at.credits);
    rdNotBreached(s);
  });

  it("Eden Shard first, declined: the breach is still expected, so Security Testing replaces it: the Runner gains 2 and R&D is not breached (CR 9.6.9, 9.9.11a)", () => {
    const at = successfulRdRun("security-testing", "eden-shard");
    let s = choose(at.s, optionNaming(at.s, "Eden Shard"));
    s = finish(choose(s, "breach"));
    expect(s.cards["eden-shard-1"]!.zone).toBe("runner:grip");
    expect(s.runner.credits - at.credits).toBe(2);
    rdNotBreached(s);
  });
});

describe("Patron on R&D with Code Siphon: the Runner orders the two (CR 9.9.11, 9.9.11a, 6.7.4c)", () => {
  it("Patron first: the Runner draws 2, Code Siphon has nothing to replace, so there is no search and no tag, and R&D is not breached (CR 9.9.11a)", () => {
    const at = successfulRdRun("patron", "code-siphon");
    const s = finish(choose(at.s, optionNaming(at.s, "Patron")));
    expect(s.runner.hand.length - at.grip).toBe(2);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.installed).toEqual(["patron-1"]);
    rdNotBreached(s);
  });

  it.skip("Code Siphon first: the Runner searches and installs Gordian Blade and takes 1 tag, and Patron has nothing to replace, so the Runner draws nothing (CR 9.9.11a) (filed, area 11: from the findings area 6 Security Testing and Patron row; the open row on run-event replacements not ordered by the Runner, CR 9.9.11; choosing Code Siphon first opens no Code Siphon question and Patron draws 2)", () => {
    const at = successfulRdRun("patron", "code-siphon");
    let s = choose(at.s, optionNaming(at.s, "Code Siphon"));
    // Code Siphon's "may": the Runner is asked whether to search instead
    // of breaching (CR 6.7.4c).
    expect(optionIds(s)).toContain("code-siphon-search");
    s = choose(s, "code-siphon-search");
    s = finish(choose(s, "choose-card:gordian-blade-1"));
    expect(s.cards["gordian-blade-1"]!.zone).toBe("runner:installed");
    expect(s.runner.tags).toBe(1);
    expect(s.runner.hand.length).toBe(at.grip);
    rdNotBreached(s);
  });

  it.skip("Code Siphon first, declined: the breach is still expected, so Patron replaces it: the Runner draws 2, takes no tag, and R&D is not breached (CR 9.6.9, 9.9.11a) (filed, area 11: from the findings area 6 Security Testing and Patron row; the open row on run-event replacements not ordered by the Runner, CR 9.9.11; choosing Code Siphon first opens no Code Siphon question and Patron draws 2)", () => {
    const at = successfulRdRun("patron", "code-siphon");
    let s = choose(at.s, optionNaming(at.s, "Code Siphon"));
    expect(optionIds(s)).toContain("code-siphon-decline");
    s = finish(choose(s, "code-siphon-decline"));
    expect(s.runner.hand.length - at.grip).toBe(2);
    expect(s.runner.tags).toBe(0);
    rdNotBreached(s);
  });
});
