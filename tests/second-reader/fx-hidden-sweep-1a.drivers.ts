/**
 * Second reader, FX-hidden-sweep-1a: one driver per case in
 * `fx-hidden-sweep-1a.json`. Hunter Seeker's Corp choice over facedown
 * Runner cards installed by Hunting Grounds (or Gordian Blade faceup), and
 * Chain Reaction's Runner choice over an unrezzed PAD Campaign (or a
 * rezzed one) and a rezzed Ghost Branch. A driver builds the position by
 * legal moves (tests/helpers/game.ts), plays the listed steps and reports.
 * It does not say what should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `chooser(<step>)`: who is asked at the choice the step opens.
 * - `optionCount(<step>)`: how many options the chooser's own seat view
 *   (`getPublicView`) offers at that choice.
 * - `optionNames(<step>,<Card>)`: whether any option text the chooser's
 *   own seat view shows there (`label`, `openLabel`) contains the card's
 *   title.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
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
} from "../helpers/game.js";
import type { Report } from "./harness.js";
import type { Driver } from "./driving.js";

/** Report the choice open in `s` as the chooser's own seat sees it. */
function reportChoice(r: Report, s: GameState, titles: string[]): void {
  const chooser = s.pendingChoice?.chooser;
  r.fact("chooser(choose)", chooser ?? "none", "choose");
  if (!chooser) return;
  const options = getPublicView(s, chooser).pendingChoice?.options ?? [];
  r.fact("optionCount(choose)", options.length, "choose");
  const text = options.flatMap((o) => [o.label, o.openLabel ?? ""]).join("\n");
  for (const title of titles) {
    r.fact(`optionNames(choose,${title})`, text.includes(title), "choose");
  }
}

/**
 * Turn 1: the Corp installs Hostile Takeover in a new remote. The Runner
 * (20 credits) installs Hunting Grounds and Kati Jones, then either trashes
 * Hunting Grounds to install Gordian Blade, Corroder and Femme Fatale
 * facedown from the top of the stack, or installs Gordian Blade faceup
 * from the grip; runs the remote and steals Hostile Takeover. Turn 2: the
 * Corp plays Hunter Seeker.
 */
function hunterSeeker(faceup: boolean): Driver {
  return (r) => {
    let s = newGame({
      hq: ["hostile-takeover", "hunter-seeker"],
      grip: faceup
        ? ["hunting-grounds", "kati-jones", "gordian-blade"]
        : ["hunting-grounds", "kati-jones"],
      stack: faceup ? [] : ["gordian-blade", "corroder", "femme-fatale"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    r.snap("corp-turn-1", s);
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 20;
    s = runnerInstall(s, "hunting-grounds-1");
    s = runnerInstall(s, "kati-jones-1");
    if (faceup) s = runnerInstall(s, "gordian-blade-1");
    r.snap("rig", s);
    if (!faceup) {
      s = act(s, {
        type: "use_paid_ability",
        cardId: "hunting-grounds-1",
        abilityId: "hunting-grounds-install",
      });
      r.snap("facedown", s);
    }
    s = act(s, { type: "basic_run", serverId: remote });
    s = passRun(s);
    r.snap("steal", s);
    s = toCorpAction(endTurn(s));
    s = play(s, "hunter-seeker-1");
    r.snap("choose", s);
    reportChoice(
      r,
      s,
      faceup
        ? ["Gordian Blade", "Kati Jones", "Hunting Grounds"]
        : ["Kati Jones", "Gordian Blade", "Corroder", "Femme Fatale"],
    );
  };
}

/**
 * Turn 1: the Corp (20 credits) installs PAD Campaign and Ghost Branch each
 * in a new remote and rezzes Ghost Branch (with `rezBoth`, PAD Campaign
 * too). The Runner runs HQ, R&D and Archives, then plays Chain Reaction.
 */
function chainReaction(rezBoth: boolean): Driver {
  return (r) => {
    let s = newGame({
      hq: ["pad-campaign", "ghost-branch"],
      grip: ["chain-reaction"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, "pad-campaign-1", "new");
    if (rezBoth) s = rez(s, "pad-campaign-1");
    s = corpInstall(s, "ghost-branch-1", "new");
    s = rez(s, "ghost-branch-1");
    r.snap("corp-turn-1", s);
    s = toRunnerAction(endTurn(s));
    for (const server of ["hq", "rd", "archives"] as const) {
      s = act(s, { type: "basic_run", serverId: server });
      s = passRun(s);
    }
    r.snap("runs", s);
    s = play(s, "chain-reaction-1");
    r.snap("choose", s);
    reportChoice(r, s, ["PAD Campaign", "Ghost Branch"]);
  };
}

export const drivers: Record<string, Driver> = {
  "8.1.4a-hunter-seeker-facedown-runner-cards": hunterSeeker(false),
  "4.6.3-hunter-seeker-faceup-control": hunterSeeker(true),
  "10.2.2a-chain-reaction-unrezzed-card": chainReaction(false),
  "4.6.3-chain-reaction-rezzed-control": chainReaction(true),
};
