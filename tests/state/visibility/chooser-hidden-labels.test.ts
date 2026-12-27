/**
 * A choice among the other player's installed cards does not name, in the
 * chooser's own seat view, a card whose face is hidden from the chooser.
 *
 * CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 * characteristics (name, card type, faction, cost, subtypes, influence,
 * etc), and their abilities are not active." Facedown cards in play are
 * hidden information (CR 10.2.2a), which a player cannot learn without a
 * game effect or rule (CR 10.2.2b); an unrezzed installed Corp card's face
 * is hidden from the Runner. Where an installed card is stays open
 * (CR 4.6.3, 10.2.3a), and a facedown or unrezzed card is still an
 * installed card, so it stays a legal target: the option count does not
 * drop.
 *
 * Hunter Seeker: "As an additional cost to play this operation, spend
 * [click]. Play only if the Runner stole an agenda during their last turn.
 * Trash 1 installed card." The Corp chooses.
 *
 * Chain Reaction: "Play only if you made a successful run on HQ, R&D, and
 * Archives this turn. Trash 2 installed Corp cards. The Corp trashes 1
 * installed Runner card." The Runner chooses the Corp cards.
 *
 * Daniela Jorge Inácio: "As an additional cost to trash this upgrade, the
 * Runner must add 2 cards from the grip at random to the bottom of the
 * stack."
 *
 * The facedown Runner cards are installed by Hunting Grounds: "[trash]:
 * Install the top 3 cards of your stack facedown." Every game is set up by
 * legal moves (tests/helpers/game.ts).
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

/** The option texts of the open choice in `viewer`'s own seat view. */
function viewLabels(s: GameState, viewer: Viewer): string[] {
  const choice = getPublicView(s, viewer).pendingChoice;
  if (!choice) throw new Error(`no choice in the ${viewer}'s view`);
  return choice.options.flatMap((o) =>
    [o.label, o.openLabel].filter((x): x is string => x !== undefined),
  );
}

function viewOptionCount(s: GameState, viewer: Viewer): number {
  return getPublicView(s, viewer).pendingChoice?.options.length ?? 0;
}

/** Titles of the three cards Hunting Grounds installs facedown. */
const FACEDOWN_TITLES = ["Gordian Blade", "Corroder", "Femme Fatale"];

/**
 * The Corp's Hunter Seeker choice on turn 2. On turn 1 the Corp installs
 * Hostile Takeover in a remote; the Runner installs Hunting Grounds and
 * Kati Jones, then either uses Hunting Grounds to install Gordian Blade,
 * Corroder and Femme Fatale facedown from the top of the stack, or (with
 * `faceup`) installs Gordian Blade faceup from the grip; then runs the
 * remote and steals Hostile Takeover. On turn 2 the Corp plays Hunter
 * Seeker.
 */
function hunterSeekerChoice(faceup: boolean): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "hunter-seeker"],
    grip: faceup
      ? ["hunting-grounds", "kati-jones", "gordian-blade"]
      : ["hunting-grounds", "kati-jones"],
    stack: faceup ? [] : ["gordian-blade", "corroder", "femme-fatale"],
  });
  s = corpInstall(s, "hostile-takeover-1", "new");
  const remote = serverOf(s, "hostile-takeover-1");
  s = toRunnerAction(endTurn(s));
  // Credits to install three cards faceup; how the Runner got them is not
  // what this test is about.
  s.runner.credits = 20;
  s = runnerInstall(s, "hunting-grounds-1");
  s = runnerInstall(s, "kati-jones-1");
  s = faceup
    ? runnerInstall(s, "gordian-blade-1")
    : act(s, {
        type: "use_paid_ability",
        cardId: "hunting-grounds-1",
        abilityId: "hunting-grounds-install",
      });
  s = act(s, { type: "basic_run", serverId: remote });
  s = passRun(s);
  if (!s.runner.scoreArea.includes("hostile-takeover-1")) {
    throw new Error("setup: the Runner did not steal Hostile Takeover");
  }
  s = toCorpAction(endTurn(s));
  s = play(s, "hunter-seeker-1");
  if (s.pendingChoice?.chooser !== "corp") {
    throw new Error("setup: Hunter Seeker opened no Corp choice");
  }
  return s;
}

describe("Hunter Seeker: the Corp's options do not name a facedown Runner card (CR 8.1.4a, 10.2.2a)", () => {
  it("the Corp's view names Kati Jones and not the facedown cards' titles, with every option kept (CR 8.1.4a, 10.2.2b, 4.6.3)", () => {
    const s = hunterSeekerChoice(false);
    const labels = viewLabels(s, "corp").join("\n");
    expect(labels).toContain("Kati Jones");
    for (const title of FACEDOWN_TITLES) {
      expect(labels, `the Corp's options name ${title}`).not.toContain(title);
    }
    expect(viewOptionCount(s, "corp")).toBe(s.pendingChoice!.options.length);
  });

  it("control: Gordian Blade installed faceup is named in the Corp's options (CR 4.6.3)", () => {
    const s = hunterSeekerChoice(true);
    const labels = viewLabels(s, "corp").join("\n");
    expect(labels).toContain("Gordian Blade");
    expect(labels).toContain("Kati Jones");
    expect(viewOptionCount(s, "corp")).toBe(s.pendingChoice!.options.length);
  });
});

/**
 * The Runner's Chain Reaction choice on turn 1. The Corp installs PAD
 * Campaign and Ghost Branch each in a new remote and rezzes Ghost Branch,
 * or (with `rezBoth`) rezzes PAD Campaign too. The Runner runs HQ, R&D and
 * Archives, each run successful (no ice), then plays Chain Reaction.
 */
function chainReactionChoice(rezBoth: boolean): GameState {
  let s = newGame({
    hq: ["pad-campaign", "ghost-branch"],
    grip: ["chain-reaction"],
  });
  // Credits for the rezzes; how the Corp got them is not what this test is
  // about.
  s.corp.credits = 20;
  s = corpInstall(s, "pad-campaign-1", "new");
  if (rezBoth) s = rez(s, "pad-campaign-1");
  s = corpInstall(s, "ghost-branch-1", "new");
  s = rez(s, "ghost-branch-1");
  s = toRunnerAction(endTurn(s));
  for (const server of ["hq", "rd", "archives"] as const) {
    s = act(s, { type: "basic_run", serverId: server });
    s = passRun(s);
    if (s.pendingChoice) {
      throw new Error(`setup: a choice opened on the ${server} run`);
    }
  }
  s = play(s, "chain-reaction-1");
  if (s.pendingChoice?.chooser !== "runner") {
    throw new Error("setup: Chain Reaction opened no Runner choice");
  }
  return s;
}

describe("Chain Reaction: the Runner's options do not name an unrezzed Corp card (CR 10.2.2a, 10.2.2b)", () => {
  it("the Runner's view names Ghost Branch and not the unrezzed PAD Campaign, with every option kept (CR 10.2.2a, 4.6.3)", () => {
    const s = chainReactionChoice(false);
    const labels = viewLabels(s, "runner").join("\n");
    expect(labels).toContain("Ghost Branch");
    expect(labels, "the Runner's options name PAD Campaign").not.toContain(
      "PAD Campaign",
    );
    expect(viewOptionCount(s, "runner")).toBe(s.pendingChoice!.options.length);
  });

  it("control: PAD Campaign rezzed is named in the Runner's options (CR 4.6.3)", () => {
    const s = chainReactionChoice(true);
    const labels = viewLabels(s, "runner").join("\n");
    expect(labels).toContain("PAD Campaign");
    expect(labels).toContain("Ghost Branch");
    expect(viewOptionCount(s, "runner")).toBe(s.pendingChoice!.options.length);
  });

  /**
   * The Runner's second Chain Reaction choice, with the unrezzed PAD Campaign
   * chosen first. Ghost Branch is unrezzed too, and Daniela Jorge Inácio is
   * rezzed, each in its own remote.
   */
  function secondChoice(): GameState {
    let s = newGame({
      hq: ["pad-campaign", "ghost-branch", "daniela-jorge-inacio"],
      grip: ["chain-reaction", "easy-mark", "easy-mark"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "ghost-branch-1", "new");
    s = corpInstall(s, "daniela-jorge-inacio-1", "new");
    s = rez(s, "daniela-jorge-inacio-1");
    s = toRunnerAction(endTurn(s));
    for (const server of ["hq", "rd", "archives"] as const) {
      s = passRun(act(s, { type: "basic_run", serverId: server }));
    }
    s = play(s, "chain-reaction-1");
    return act(s, {
      type: "choose_option",
      optionId: "trash-n:pad-campaign-1",
    });
  }

  it("after an unrezzed card is chosen first, each option of the second pick names the card it offers, in every view (CR 1.15.2a, 10.2.3b)", () => {
    const s = secondChoice();
    const place = (view: Viewer) =>
      viewLabels(s, view).filter((label) => !label.includes("Daniela"));
    expect(viewLabels(s, "runner")).toEqual([
      "Choose the facedown card in the root of Remote 2",
      "Trash Daniela Jorge Inácio",
    ]);
    expect(place("spectator")).toEqual(place("runner"));
    expect(viewLabels(s, "spectator")).toContain("Trash Daniela Jorge Inácio");
    expect(viewLabels(s, "corp")).toEqual([
      "Trash Ghost Branch",
      "Trash Daniela Jorge Inácio",
    ]);
  });

  it("with an unrezzed card and Daniela Jorge Inácio chosen, paying her cost and declining it read differently, in every view (CR 1.16.10a)", () => {
    const s = act(secondChoice(), {
      type: "choose_option",
      optionId: "trash-n:daniela-jorge-inacio-1",
    });
    for (const viewer of ["runner", "corp", "spectator"] as const) {
      expect(viewLabels(s, viewer)).toEqual([
        "Pay the additional cost and trash Daniela Jorge Inácio",
        "Do not trash Daniela Jorge Inácio",
      ]);
    }
  });
});
