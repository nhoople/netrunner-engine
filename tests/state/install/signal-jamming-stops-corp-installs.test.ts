/**
 * Signal Jamming stops the Corp's own installs too (row R27):
 * "[trash]: Cards cannot be installed until the end of the run. Use this
 * ability only during a run on this server."
 *
 * - CR 1.2.2: "If a rule or ability directs something to happen, but
 *   another effect states that it cannot happen, the "cannot" ability takes
 *   precedence."
 *
 * "Cards cannot be installed" names no side, so once the Corp uses Signal
 * Jamming, the installs of Brân 1.0 ("You may install 1 piece of ice from
 * HQ or Archives directly inward from this ice, ignoring all costs."),
 * Howler ("You may install and rez 1 piece of bioroid ice from HQ or
 * Archives directly inward from this ice, ignoring all costs. When this
 * run ends, if you installed a piece of ice this way, trash this ice and
 * derez the ice you installed.") and Mti Mwekundu: Life Improved ("When the
 * Runner approaches a server, you may install 1 piece of ice from HQ in
 * the innermost position protecting that server, ignoring all costs.")
 * do not happen during that run. The Runner's installs during the run are
 * covered by signal-jamming-no-installs.test.ts.
 *
 * The rules do not say whether the Corp is still offered the "may", so
 * each test takes every install the engine offers and checks the visible
 * outcome: the ice stays in HQ and the server's ice is unchanged. Each has
 * a control: the same run without Signal Jamming used installs the ice.
 * Every game is set up by legal moves (tests/helpers/game.ts).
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
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import {
  corpInstall,
  newGame,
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
const ENIGMA = "enigma-1";
const ELI = "eli-1-0-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(`${action.type} at ${s.timingKey}: ${result.error}`);
  }
  return result.state;
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/**
 * Test-local run walker, to the end of the run. The Corp uses Signal
 * Jamming at its first chance when `jam`, and rezzes the ice in `rezIce`
 * on approach; the Runner breaks every bioroid subroutine it may (so no
 * "End the run" ends the run early) except `installer`'s first one, the
 * install, and does not jack out. At each choice the walk takes an install when one is offered (accept, the ice in HQ or
 * Archives, the attacked server), else continues the run.
 */
function runToEnd(
  s: GameState,
  opts: {
    jam: boolean;
    rezIce: readonly string[];
    ice: string;
    installer?: string;
  },
): GameState {
  let jammed = false;
  for (let i = 0; i < 200 && s.run; i++) {
    if (s.pendingChoice) {
      const ids = optionIds(s);
      const pick =
        ids.find((id) => id === "accept") ??
        ids.find((id) => id === `choose-card:${opts.ice}`) ??
        ids.find((id) => id.startsWith("install-dest:")) ??
        ids.find((id) => id === "continue") ??
        ids.find((id) => id === "breach") ??
        ids.find((id) => id === "choose-cards-done") ??
        ids[0]!;
      s = step(s, { type: "choose_option", optionId: pick });
      continue;
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const jamming = legal.find(
      (a) => a.type === "use_paid_ability" && a.cardId === JAMMING,
    );
    const next =
      (opts.jam && !jammed ? jamming : undefined) ??
      legal.find(
        (a) => a.type === "rez_ice" && opts.rezIce.includes(a.cardId),
      ) ??
      legal.find(
        (a) =>
          a.type === "break_bioroid_subroutine" &&
          !(s.run?.encounter?.iceId === opts.installer && a.subIndex === 0),
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    if (next === jamming) jammed = true;
    s = step(s, next);
  }
  if (s.run) throw new Error(`the run did not end (at ${s.timingKey})`);
  if (opts.jam) {
    // The Corp did use Signal Jamming during the run.
    expect(s.corp.discardPile).toContain(JAMMING);
  }
  return s;
}

/**
 * The Corp installs `ice` (outermost first) protecting HQ and Signal
 * Jamming in HQ's root, rezzes Signal Jamming (rez cost 0), and the Runner
 * starts a run on HQ.
 */
function runOnJammedHq(
  deal: { hq: string[]; corpIdentity?: string },
  ice: readonly string[],
): GameState {
  let s = newGame({ ...deal, hq: ["signal-jamming", ...deal.hq] });
  // Set directly: credits to install and rez the ice; not under test.
  s.corp.credits = 20;
  for (const id of [...ice].reverse()) s = corpInstall(s, id, { ice: "hq" });
  s = corpInstall(s, JAMMING, { root: "hq" });
  s = rez(s, JAMMING);
  s = toRunnerAction(s);
  return step(s, { type: "basic_run", serverId: "hq" });
}

describe("Signal Jamming: no card is installed until the end of the run, the Corp's included (CR 1.2.2)", () => {
  const BRAN = "bran-1-0-1";
  const bran = (jam: boolean) =>
    runToEnd(runOnJammedHq({ hq: ["bran-1-0", "enigma"] }, [BRAN]), {
      jam,
      rezIce: [BRAN],
      ice: ENIGMA,
      installer: BRAN,
    });

  it("Brân 1.0's subroutine installs no ice after Signal Jamming is used (CR 1.2.2)", () => {
    const s = bran(true);
    expect(s.servers.hq.ice).toEqual([BRAN]);
    expect(s.corp.hand).toContain(ENIGMA);
  });

  it("control: without Signal Jamming used, Brân 1.0's subroutine installs the ice", () => {
    const s = bran(false);
    expect(s.servers.hq.ice).toEqual([BRAN, ENIGMA]);
  });

  const HOWLER = "howler-1";
  const howler = (jam: boolean) =>
    runToEnd(runOnJammedHq({ hq: ["howler", "eli-1-0"] }, [HOWLER]), {
      jam,
      rezIce: [HOWLER],
      ice: ELI,
    });

  it("Howler's subroutine installs no ice after Signal Jamming is used, so Howler stays installed when the run ends (CR 1.2.2)", () => {
    const s = howler(true);
    expect(s.corp.hand).toContain(ELI);
    expect(s.servers.hq.ice).toEqual([HOWLER]);
  });

  it("control: without Signal Jamming used, Howler installs the ice, and is trashed when the run ends", () => {
    const s = howler(false);
    expect(s.servers.hq.ice).toEqual([ELI]);
    expect(s.corp.discardPile).toContain(HOWLER);
  });

  const mti = (jam: boolean) =>
    runToEnd(
      runOnJammedHq(
        { hq: ["enigma"], corpIdentity: "mti-mwekundu-life-improved" },
        [],
      ),
      { jam, rezIce: [], ice: ENIGMA },
    );

  it("Mti Mwekundu installs no ice when the Runner approaches the server after Signal Jamming is used (CR 1.2.2)", () => {
    const s = mti(true);
    expect(s.servers.hq.ice).toEqual([]);
    expect(s.corp.hand).toContain(ENIGMA);
  });

  it("control: without Signal Jamming used, Mti Mwekundu installs the ice", () => {
    const s = mti(false);
    expect(s.servers.hq.ice).toEqual([ENIGMA]);
  });
});
