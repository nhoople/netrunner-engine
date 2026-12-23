/**
 * Signal Jamming (upgrade): "[trash]: Cards cannot be installed until the
 * end of the run. Use this ability only during a run on this server."
 *
 * - CR 1.2.2: "If a rule or ability directs something to happen, but
 *   another effect states that it cannot happen, the "cannot" ability takes
 *   precedence."
 *
 * So once the Corp uses Signal Jamming during a run, no Runner install
 * happens until that run ends, however it is asked for. The installs tried
 * here are made by card effects during the run:
 *
 * - Arissana Rocha Nahu: Street Artist: "Once per turn → 0[credit]: Install
 *   1 program from your grip (paying its install cost). Use this ability
 *   only during a run. ..."
 * - Illumination: "Run R&D. If successful, install up to 3 cards from your
 *   grip (one at a time), paying 1[credit] less for each."
 *
 * The rules do not say whether a paid ability whose effect cannot happen
 * may still be used, so each test lets the Runner try every install the
 * engine offers and checks the visible outcome: the card is not installed.
 * Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const JAMMING = "signal-jamming-1";
const PROGRAM = "sneakdoor-beta-1";
const ARISSANA = "arissana-rocha-nahu-street-artist";

const jam: Action = {
  type: "use_paid_ability",
  cardId: JAMMING,
  abilityId: "signal-jamming-forbid",
};

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

function ids(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/**
 * The Corp installs Signal Jamming in the root of `server` and rezzes it
 * (rez cost 0); the Runner starts a run on `server` with `start`. Returns
 * at the first window of the run in which the Corp may use Signal Jamming,
 * after the Runner has passed it.
 */
function runOnJammingServer(
  server: ServerId,
  deal: { runnerIdentity?: string; grip: string[] },
  start: (s: GameState) => GameState,
): GameState {
  let s = newGame({ ...deal, hq: ["signal-jamming"] });
  s = corpInstall(s, JAMMING, { root: server });
  s = rez(s, JAMMING);
  s = toRunnerAction(s);
  s.runner.credits = 10; // set directly: not what the test is about
  s = start(s);
  for (let i = 0; i < 20; i++) {
    if (
      legalActions(s).some(
        (a) => a.type === jam.type && "cardId" in a && a.cardId === JAMMING,
      )
    ) {
      return s;
    }
    s = step(s, { type: "pass_window" });
  }
  throw new Error(`Signal Jamming was never usable (at ${s.timingKey})`);
}

/**
 * The Runner tries to install `PROGRAM` with Arissana's ability at each of
 * their windows of the run, until it is installed or the run ends. Returns
 * the state after the run and whether the program was ever installed
 * during it (Arissana trashes it when the run ends).
 */
function tryArissanaThroughRun(s: GameState): {
  s: GameState;
  installedDuringRun: boolean;
} {
  let installedDuringRun = false;
  for (let i = 0; i < 60 && s.run; i++) {
    if (s.cards[PROGRAM]!.zone === "runner:installed") {
      installedDuringRun = true;
    }
    const legal = legalActions(s);
    const arissana = legal.find(
      (a) => a.type === "use_paid_ability" && a.cardId.startsWith(ARISSANA),
    );
    if (arissana && s.cards[PROGRAM]!.zone === "runner:grip") {
      const tried = applyAction(s, arissana);
      if (tried.ok) {
        s = tried.state;
        const offer = ids(s).find((id) => id.includes(PROGRAM));
        if (offer) s = step(s, { type: "choose_option", optionId: offer });
        if (ids(s).includes("choose-cards-done")) {
          s = step(s, { type: "choose_option", optionId: "choose-cards-done" });
        }
        continue;
      }
    }
    if (s.pendingChoice) {
      // Any other choice on the way (the breach): take its first option.
      s = step(s, { type: "choose_option", optionId: ids(s)[0]! });
      continue;
    }
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  return { s, installedDuringRun };
}

describe("Signal Jamming: cards cannot be installed until the end of the run (CR 1.2.2)", () => {
  const arissanaDeal = {
    runnerIdentity: ARISSANA,
    grip: ["sneakdoor-beta"],
  };
  const runHq = (s: GameState) => act(s, { type: "basic_run", serverId: "hq" });

  it("after Signal Jamming is used, Arissana's ability installs no program during that run", () => {
    let s = runOnJammingServer("hq", arissanaDeal, runHq);
    s = step(s, jam);
    expect(s.cards[JAMMING]!.zone).toBe("corp:archives");
    const tried = tryArissanaThroughRun(s);
    expect(tried.s.run, "the run has ended").toBeFalsy();
    expect(tried.installedDuringRun, "installed during the run").toBe(false);
    expect(tried.s.cards[PROGRAM]!.zone, "the program stays in the grip").toBe(
      "runner:grip",
    );
  });

  it("control: without Signal Jamming used, Arissana's ability installs the program during the run", () => {
    const s = runOnJammingServer("hq", arissanaDeal, runHq);
    const tried = tryArissanaThroughRun(s);
    expect(tried.installedDuringRun, "installed during the run").toBe(true);
  });

  it("after the jammed run ends, the Runner can install again", () => {
    let s = runOnJammingServer("hq", arissanaDeal, runHq);
    s = step(s, jam);
    s = toRunnerAction(tryArissanaThroughRun(s).s);
    const install: Action = {
      type: "basic_install",
      cardId: PROGRAM,
      destination: { kind: "installed" },
    };
    s = act(s, install);
    expect(s.cards[PROGRAM]!.zone).toBe("runner:installed");
  });

  const illuminationDeal = { grip: ["illumination", "sneakdoor-beta"] };
  const illuminate = (s: GameState) =>
    act(s, { type: "play_event", cardId: "illumination-1", serverId: "rd" });

  /** Walk on to Illumination's offer and try to install the program. */
  function tryIllumination(s: GameState): GameState {
    s = passRun(s);
    const offer = ids(s).find((id) => id.includes(PROGRAM));
    if (offer) {
      const tried = applyAction(s, { type: "choose_option", optionId: offer });
      if (tried.ok) s = tried.state;
      if (ids(s).includes("choose-cards-done")) {
        s = step(s, { type: "choose_option", optionId: "choose-cards-done" });
      }
    }
    return s;
  }

  it("after Signal Jamming is used on R&D, Illumination's successful run installs no card from the grip", () => {
    let s = runOnJammingServer("rd", illuminationDeal, illuminate);
    s = step(s, jam);
    s = tryIllumination(s);
    expect(s.cards[PROGRAM]!.zone, "the program stays in the grip").toBe(
      "runner:grip",
    );
  });

  it("control: without Signal Jamming used, Illumination installs the program", () => {
    let s = runOnJammingServer("rd", illuminationDeal, illuminate);
    s = tryIllumination(s);
    expect(s.cards[PROGRAM]!.zone).toBe("runner:installed");
  });
});
