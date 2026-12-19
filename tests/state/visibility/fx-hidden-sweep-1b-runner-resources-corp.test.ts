/**
 * A facedown installed Runner card is not a resource, so a Corp card that
 * trashes "resources", "1 installed location resource" or "1 installed
 * connection resource" never offers it, never trashes it, and the Corp and
 * a spectator see the same game whatever card is facedown.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 * - Freelancer: "Play only if the Runner is tagged. Trash up to 2
 *   resources."
 * - Elizabeth Mills: "When you rez this asset, remove 1 bad publicity.
 *   [click], [trash]: Trash 1 installed location resource. Take 1 bad
 *   publicity."
 * - Under the Bus: "Play only if the Runner accessed a card during their
 *   last turn. Trash 1 installed connection resource and take 1 bad
 *   publicity."
 * - Kati Jones is a connection resource; Hunting Grounds is a location,
 *   virtual resource: "[trash]: Install the top 3 cards of your stack
 *   facedown." (the legal route to a facedown card).
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds installs
 * the top 3 cards of the stack facedown: the card under test (`rig-x`) and
 * two Sure Gamble, or (control) three Sure Gamble with `rig-x` installed
 * faceup from the grip. The Corp's card fires on the Corp's second turn.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { PublicView } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

const HG = "hunting-grounds-1";
const RIG = "rig-x";

/** Deal the game: `rig-x` (`rigDef`) on top of the stack, or with `faceup` in the grip, three Sure Gamble under it. */
function deal(rigDef: string, faceup: boolean, hq: string[]): GameState {
  const s = newGame({
    hq,
    grip: ["hunting-grounds"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  putCard(s, rigDef, faceup ? "runner:grip" : "runner:stack", {
    id: RIG,
    index: 0,
  });
  setZone(s, "runner:grip", [HG, ...(faceup ? [RIG] : [])]);
  return s;
}

/**
 * At the Runner's action: install Hunting Grounds and trash it to install
 * the top 3 cards of the stack facedown, then with `faceup` install `rig-x`
 * from the grip.
 */
function rig(s: GameState, faceup: boolean): GameState {
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  if (faceup) s = runnerInstall(s, RIG);
  if (s.cards[RIG]?.zone !== "runner:installed") {
    throw new Error(`${RIG} was not installed`);
  }
  if (s.cards[RIG]?.faceup !== faceup) {
    throw new Error(`${RIG} is not ${faceup ? "faceup" : "facedown"}`);
  }
  return s;
}

/** What a walk saw: each option offered to the chooser, and the other seats' views at each choice. */
interface Walk {
  s: GameState;
  offered: string[];
  views: PublicView[];
}

/**
 * Play on until no choice is open and no run is in progress. At each open
 * choice record the chooser's options (by engine id) and the Corp's and a
 * spectator's views, then take the option naming `rig-x`, else the first.
 */
function walk(s: GameState): Walk {
  const offered: string[] = [];
  const views: PublicView[] = [];
  for (let i = 0; i < 40; i++) {
    const choice = s.pendingChoice;
    if (choice) {
      views.push(getPublicView(s, "corp"), getPublicView(s, "spectator"));
      const options =
        engineIdView(s, choice.chooser).pendingChoice?.options ?? [];
      offered.push(...options.map((o) => o.id));
      const option = options.find((o) => o.id.includes(RIG)) ?? options[0];
      if (!option) throw new Error(`a choice with no option at ${s.timingKey}`);
      s = act(s, { type: "choose_option", optionId: option.id });
      continue;
    }
    if (!s.run) {
      views.push(getPublicView(s, "corp"), getPublicView(s, "spectator"));
      return { s, offered, views };
    }
    s = passRun(s);
  }
  throw new Error(`the walk did not end (at ${s.timingKey})`);
}

const naming = (w: Walk) => w.offered.filter((id) => id.includes(RIG));

/** `rig-x` is still installed facedown. */
function stillFacedown(s: GameState): void {
  expect(s.cards[RIG]?.zone, `${RIG} zone`).toBe("runner:installed");
  expect(s.cards[RIG]?.faceup, `${RIG} faceup`).toBe(false);
}

describe("Freelancer: a facedown card is not a resource, so it is never offered or trashed (CR 8.1.4a)", () => {
  /** Runner turn 1 rigs; on Corp turn 2, with the Runner tagged, the Corp plays Freelancer. */
  function played(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["freelancer"]);
    s = rig(toRunnerAction(endTurn(s)), faceup);
    s = toCorpAction(endTurn(s));
    // Set directly: how the Runner came to be tagged is not what this file
    // is about ("Play only if the Runner is tagged").
    s.runner.tags = 1;
    return walk(play(s, "freelancer-1"));
  }

  it("control: with Kati Jones installed faceup, Freelancer offers it and trashes it (Freelancer)", () => {
    const w = played("kati-jones", true);
    expect(naming(w).length).toBeGreaterThan(0);
    expect(w.s.cards[RIG]?.zone).toBe("runner:heap");
  });

  it("with only facedown cards installed (Kati Jones underneath one), Freelancer offers none of them and trashes none (CR 8.1.4a)", () => {
    const w = played("kati-jones", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
  });

  it("the Corp and a spectator see the same Freelancer whether the facedown card is Kati Jones or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(played("sure-gamble", false).views).toEqual(
      played("kati-jones", false).views,
    );
  });
});

describe("Elizabeth Mills: a facedown card is not an installed location resource, so it is never offered or trashed (CR 8.1.4a)", () => {
  const MILLS = "elizabeth-mills-1";

  /**
   * Corp turn 1 installs Elizabeth Mills in a remote and rezzes it. Runner
   * turn 1 rigs. On Corp turn 2 the Corp uses its [click], [trash] ability
   * when the engine allows it.
   */
  function used(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["elizabeth-mills"]);
    s = rez(corpInstall(s, MILLS, "new"), MILLS);
    s = rig(toRunnerAction(endTurn(s)), faceup);
    s = toCorpAction(endTurn(s));
    const action = {
      type: "use_paid_ability",
      cardId: MILLS,
      abilityId: "elizabeth-mills-trash-location",
    } as const;
    return walk(applyAction(s, action).ok ? act(s, action) : s);
  }

  it("control: with Hunting Grounds (a location) installed faceup, Elizabeth Mills trashes it (Elizabeth Mills)", () => {
    const w = used("hunting-grounds", true);
    expect(w.s.cards[RIG]?.zone).toBe("runner:heap");
  });

  it("with only facedown cards installed (Hunting Grounds underneath one), Elizabeth Mills offers none of them and trashes none (CR 8.1.4a)", () => {
    const w = used("hunting-grounds", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
  });

  it("the Corp and a spectator see the same game whether the facedown card is Hunting Grounds or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(used("sure-gamble", false).views).toEqual(
      used("hunting-grounds", false).views,
    );
  });
});

describe("Under the Bus: a facedown card is not an installed connection resource, so it is never offered or trashed (CR 8.1.4a)", () => {
  /**
   * Runner turn 1 rigs and runs HQ, accessing a card. On Corp turn 2 the
   * Corp plays Under the Bus.
   */
  function played(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["under-the-bus"]);
    s = rig(toRunnerAction(endTurn(s)), faceup);
    s = walk(startRun(s, "hq", "breach", null)).s;
    s = toCorpAction(endTurn(s));
    return walk(play(s, "under-the-bus-1"));
  }

  it("control: with Kati Jones (a connection) installed faceup, Under the Bus trashes it and the Corp takes 1 bad publicity (Under the Bus)", () => {
    const w = played("kati-jones", true);
    expect(w.s.cards[RIG]?.zone).toBe("runner:heap");
    expect(w.s.corp.badPublicity ?? 0).toBe(1);
  });

  it("with only facedown cards installed (Kati Jones underneath one), Under the Bus offers none of them and trashes none (CR 8.1.4a)", () => {
    const w = played("kati-jones", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
  });

  it("the Corp and a spectator see the same Under the Bus whether the facedown card is Kati Jones or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(played("sure-gamble", false).views).toEqual(
      played("kati-jones", false).views,
    );
  });
});
