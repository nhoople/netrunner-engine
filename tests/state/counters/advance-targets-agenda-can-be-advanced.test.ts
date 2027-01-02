/**
 * An installed agenda is a card the Corp can advance, so an ability that
 * places a counter on "an installed card you can advance" or "a card that
 * can be advanced" may place it on an installed agenda.
 *
 * CR 1.18.3: "The Corp can only advance certain installed cards. Agendas
 * can always be advanced. If a card other than an agenda says that it 'can
 * be advanced' or that 'you can advance' that card, the card can be
 * advanced even while it is unrezzed." CR 1.18.2: placing an advancement
 * counter is not advancing, so the placement is not an advance action; the
 * target is still "a card you can advance". CR 1.15.2: the player
 * resolving the instruction (the Corp) chooses its target.
 *
 * Space Camp: "When the Runner accesses this asset, you may place 1
 * advancement counter on an installed card you can advance."
 * Puppet Master: "Whenever the Runner makes a successful run, you may place
 * 1 advancement token on a card that can be advanced."
 *
 * The control uses Ice Wall ("You can advance this ice") in place of the
 * agenda: the same setup with a non-agenda card the printed text makes
 * advanceable.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts) and stepped
 * with `applyAction` on actions `legalActions` lists; the Corp takes the
 * placement and names the target card when offered it.
 */
import { beforeAll, describe, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The card that should take the counter: Hostile Takeover, or Ice Wall in the control. */
const TARGET = "target-card";

/**
 * The Corp's target card, installed facedown: an agenda in a new remote,
 * ice protecting HQ.
 */
function installTarget(s: GameState, defId: string): GameState {
  putCard(s, defId, "corp:hq", { id: TARGET });
  return corpInstall(s, TARGET, defId === "ice-wall" ? { ice: "hq" } : "new");
}

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

/**
 * From the Runner's action, take `first` (a run) and play on to the
 * Runner's next action: at each choice the option naming the target card,
 * otherwise the first option that is not a decline (the Corp takes the
 * placement, the Runner breaches); the Runner accesses what the breach
 * offers and finishes; every window is passed.
 */
function runAndPlace(s: GameState, first: Action): GameState {
  s = step(s, first);
  for (let i = 0; i < 200; i++) {
    if (s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice) {
      return s;
    }
    const legal = legalActions(s);
    const of = (type: Action["type"]) => legal.find((a) => a.type === type);
    let next: Action | undefined;
    if (s.pendingChoice) {
      const options = s.pendingChoice.options;
      const id =
        options.find((o) => o.id.includes(TARGET))?.id ??
        options.find((o) => !/decline/i.test(o.label))?.id ??
        options[0]!.id;
      next = legal.find((a) => a.type === "choose_option" && a.optionId === id);
    } else {
      next =
        of("access_card") ??
        of("finish_access") ??
        of("finish_breach") ??
        of("continue_run") ??
        of("pass_window");
    }
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error(`the Runner's next action was not reached (${s.timingKey})`);
}

/**
 * Space Camp and the target installed facedown on the Corp's first turn;
 * the Runner runs Space Camp's server on its first turn and accesses it.
 */
function spaceCampAccess(targetDef: string): {
  before: GameState;
  after: GameState;
} {
  let s = newGame({ hq: ["space-camp"] });
  s = corpInstall(s, "space-camp-1", "new");
  s = installTarget(s, targetDef);
  s = toRunnerAction(endTurn(s));
  const before = snapshot(s);
  const after = runAndPlace(s, {
    type: "basic_run",
    serverId: serverOf(s, "space-camp-1"),
  });
  return { before, after };
}

/**
 * Puppet Master scored by the Corp (installed, advanced to 5, scored over
 * its turns), then the target installed facedown; the Runner makes a
 * successful run on Archives.
 */
function puppetMasterRun(targetDef: string): {
  before: GameState;
  after: GameState;
} {
  let s = newGame({ hq: ["puppet-master"] });
  s = installAndScore(s, "puppet-master-1");
  // The default test identity offers to add a card from Archives to HQ
  // when an agenda is scored; the Corp declines.
  if (s.pendingChoice) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  s = installTarget(toCorpAction(s), targetDef);
  s = toRunnerAction(endTurn(s));
  const before = snapshot(s);
  const after = runAndPlace(s, { type: "basic_run", serverId: "archives" });
  return { before, after };
}

describe("Space Camp may place its counter on an installed agenda, since agendas can always be advanced (CR 1.18.3)", () => {
  it("control: Space Camp places 1 advancement counter on a facedown Ice Wall, which says you can advance it (CR 1.18.3)", () => {
    const { before, after } = spaceCampAccess("ice-wall");
    expectStateDelta(before, after, {
      [`cards.${TARGET}.advancementCounters`]: { from: undefined, to: 1 },
    });
  });

  it("Space Camp places 1 advancement counter on a facedown installed Hostile Takeover, since agendas can always be advanced (CR 1.18.3)", () => {
    const { before, after } = spaceCampAccess("hostile-takeover");
    expectStateDelta(before, after, {
      [`cards.${TARGET}.advancementCounters`]: 1,
    });
  });
});

describe("Puppet Master may place its counter on an installed agenda, since agendas can always be advanced (CR 1.18.3)", () => {
  it("control: after a successful run, Puppet Master places 1 advancement counter on a facedown Ice Wall, which says you can advance it (CR 1.18.3)", () => {
    const { before, after } = puppetMasterRun("ice-wall");
    expectStateDelta(before, after, {
      [`cards.${TARGET}.advancementCounters`]: { from: undefined, to: 1 },
    });
  });

  it("after a successful run, Puppet Master places 1 advancement counter on a facedown installed Hostile Takeover, since agendas can always be advanced (CR 1.18.3)", () => {
    const { before, after } = puppetMasterRun("hostile-takeover");
    expectStateDelta(before, after, {
      [`cards.${TARGET}.advancementCounters`]: 1,
    });
  });
});
