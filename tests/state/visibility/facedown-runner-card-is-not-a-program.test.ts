/**
 * A Runner card installed facedown is not a program: an effect that chooses
 * an installed program never offers it, never takes it, and the Corp never
 * learns its name from the choice.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." So a facedown card is not a
 *   program (it has no card type) and not a non-virus program.
 * - CR 10.2.2a: hidden information includes "facedown cards in play". CR
 *   10.2.2b: "A player cannot learn hidden information without the aid of
 *   a game effect, rule, or another player verbally communicating the
 *   information."
 * - Apex: Invasive Predator (identity): "When your turn begins, you may
 *   install 1 card from your grip facedown."
 * - Brahman (program): "Interface → 1[credit]: Break up to 2 subroutines.
 *   ... Whenever an encounter ends, if you used this program to break a
 *   subroutine during that encounter, add 1 installed non-virus program to
 *   the top of your stack."
 * - Enigma (code gate): "[subroutine] The Runner loses [click]. [subroutine]
 *   End the run."
 * - Sherlock 2.0 (ice): "[subroutine] Trace[4]. If successful, add 1
 *   installed program to the bottom of the Runner's stack." (twice), then
 *   "[subroutine] Give the Runner 1 tag."
 * - Lycan: "[subroutine] Trash 1 program."
 * - Lancelot: "When the Runner encounters this ice, you may reveal up to 2
 *   pieces of grail ice in HQ. ... [subroutine] Trash 1 installed program."
 * - Wendigo: "[subroutine] Choose a program. The Runner cannot use the
 *   chosen program for the remainder of this run."
 * - NEXT Gold: "X is the number of rezzed NEXT ice. [subroutine] Do X net
 *   damage. [subroutine] Trash X programs." It is the only rezzed NEXT ice,
 *   so X is 1.
 * - Intake (upgrade): "When the Runner accesses this upgrade anywhere
 *   except in Archives, Trace[4]. If successful, add 1 installed program or
 *   virtual resource to the grip."
 * - The Runner (Apex) has link 0, so a Trace[4] with neither player
 *   spending credits succeeds (4 > 0).
 *
 * Form: games set up by legal moves (tests/helpers/game.ts), with Apex as
 * the Runner's identity. The facedown card is installed by Apex's own
 * turn-begin ability. Where the Corp needs credits to rez the ice, its pool
 * is set directly: how it got them is not what this file is about.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
} from "../../rulings/rulings-helpers.js";

const APEX = "apex-invasive-predator";

/** Take a credit with each click the active player has left. */
function spendClicks(s: GameState): GameState {
  const side = s.activeSide;
  while (s[side].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

/** From the Corp's action, play on to the Runner's turn-begin question from Apex. */
function toApex(s: GameState): GameState {
  s = drive(spendClicks(s), atRunnerAction);
  if (s.pendingChoice?.sourceId !== s.runner.identityId) {
    throw new Error(`Apex asked nothing at ${s.timingKey}`);
  }
  return s;
}

/** Answer Apex: install `cardId` from the grip facedown. */
function apexInstalls(s: GameState, cardId: string): GameState {
  s = act(s, { type: "choose_option", optionId: "accept" });
  const option = engineIdView(s, "runner").pendingChoice?.options.find((o) =>
    o.id.includes(cardId),
  );
  if (!option) throw new Error(`Apex does not offer ${cardId}`);
  s = act(s, { type: "choose_option", optionId: option.id });
  if (s.cards[cardId]?.zone !== "runner:installed" || s.cards[cardId]?.faceup) {
    throw new Error(`${cardId} was not installed facedown`);
  }
  return s;
}

/** What a walk saw: every option offered to anyone, and the other seats' views at each choice. */
interface Walk {
  s: GameState;
  offered: string[];
  views: Array<{ viewer: Viewer; view: PublicView }>;
}

/**
 * Play the run on to its end. At each open choice, record the options (in
 * the chooser's own view) and the Corp's and a spectator's views, then take
 * the option naming `prefer`, else the first one.
 */
function walk(s: GameState, prefer: string | null): Walk {
  const offered: string[] = [];
  const views: Walk["views"] = [];
  for (let i = 0; i < 40; i++) {
    const choice = s.pendingChoice;
    if (choice) {
      for (const viewer of ["corp", "spectator"] as const) {
        views.push({ viewer, view: getPublicView(s, viewer) });
      }
      const options =
        engineIdView(s, choice.chooser).pendingChoice?.options ?? [];
      offered.push(...options.map((o) => o.id));
      const option =
        (prefer ? options.find((o) => o.id.includes(prefer)) : undefined) ??
        options[0];
      if (!option) throw new Error(`a choice with no option at ${s.timingKey}`);
      s = act(s, { type: "choose_option", optionId: option.id });
      continue;
    }
    if (!s.run) return { s, offered, views };
    s = passRun(s);
  }
  throw new Error(`the run did not end (at ${s.timingKey})`);
}

/** Whether any recorded view of the Corp or a spectator holds `text`. */
function viewsHold(w: Walk, text: string): string[] {
  return w.views
    .filter(({ view }) => JSON.stringify(view).includes(text))
    .map(({ viewer }) => viewer);
}

describe("Brahman: a facedown card is not an installed non-virus program, so it is never added to the stack (CR 8.1.4a, 10.2.2a)", () => {
  const BRAHMAN = "brahman-1";
  const OTHER = "rig-2";

  /**
   * Turn 2: Brahman installed faceup on turn 1; `rig-2` (`otherDef`) installed
   * facedown by Apex (or faceup with the install action when `faceup`).
   * The Runner runs HQ, the Corp rezzes Enigma, and Brahman breaks both
   * subroutines; the run is walked to the first choice after the encounter.
   */
  function build(otherDef: string, faceup = false): GameState {
    let s = newGame({
      hq: ["enigma"],
      grip: ["brahman"],
      runnerIdentity: APEX,
    });
    putCard(s, otherDef, "runner:grip", { id: OTHER });
    setZone(s, "runner:grip", [BRAHMAN, OTHER]);
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = toApex(s);
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = runnerInstall(s, BRAHMAN);
    s = drive(spendClicks(s), atCorpAction);
    s = toApex(s);
    if (faceup) {
      s = act(s, { type: "choose_option", optionId: "decline" });
      s = runnerInstall(s, OTHER);
    } else {
      s = toRunnerAction(apexInstalls(s, OTHER));
    }
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    const credits = s.runner.credits;
    // "Break up to 2 subroutines": break each one the engine still lists.
    for (const subIndex of [0, 1]) {
      const action = {
        type: "break_subroutine",
        breakerId: BRAHMAN,
        subIndex,
      } as const;
      const listed = legalActions(s).some(
        (a) =>
          a.type === "break_subroutine" &&
          a.breakerId === BRAHMAN &&
          a.subIndex === subIndex,
      );
      if (listed) s = act(s, action);
    }
    if (s.runner.credits !== credits - 1) {
      throw new Error(
        `Brahman's break cost ${credits - s.runner.credits}, not 1`,
      );
    }
    return passRun(s);
  }

  it("control: with Corroder installed faceup, Brahman offers it to the Runner as an installed non-virus program (Brahman)", () => {
    const w = walk(build("corroder", true), BRAHMAN);
    expect(w.offered.some((id) => id.includes(OTHER))).toBe(true);
  });

  it("Brahman never offers the Runner the facedown card, and the Corp's view never names it (CR 8.1.4a, 10.2.2a)", () => {
    const w = walk(build("corroder"), BRAHMAN);
    expect(viewsHold(w, "Corroder"), "views naming Corroder").toEqual([]);
    expect(w.offered.filter((id) => id.includes(OTHER))).toEqual([]);
  });

  it("the Corp and a spectator see the same thing after the encounter whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a, 10.2.2b)", () => {
    const program = build("corroder");
    const event = build("sure-gamble");
    for (const viewer of ["corp", "spectator"] as const) {
      expect(
        getPublicView(event, viewer),
        `${viewer}: facedown Sure Gamble vs facedown Corroder`,
      ).toEqual(getPublicView(program, viewer));
    }
  });

  it("Brahman adds itself, the only installed non-virus program, to the top of the stack, and the facedown card stays installed (Brahman; CR 8.1.4a)", () => {
    const { s } = walk(build("corroder"), BRAHMAN);
    expect(s.runner.deck[0]).toBe(BRAHMAN);
    expect(s.cards[OTHER]?.zone).toBe("runner:installed");
    expect(s.cards[OTHER]?.faceup).toBe(false);
  });
});

/** Each Corp card that chooses an installed program, and where it sends the chosen one. */
const CHOOSERS: ReadonlyArray<{
  defId: string;
  /** Where Corroder ends up when chosen; null when it stays installed (Wendigo). */
  corroderTo: "runner:stack" | "runner:heap" | "runner:grip" | null;
  what: string;
}> = [
  {
    defId: "sherlock-2-0",
    corroderTo: "runner:stack",
    what: "Sherlock 2.0's trace adds Corroder to the bottom of the stack",
  },
  { defId: "lycan", corroderTo: "runner:heap", what: "Lycan trashes Corroder" },
  {
    defId: "lancelot",
    corroderTo: "runner:heap",
    what: "Lancelot trashes Corroder",
  },
  {
    defId: "wendigo",
    corroderTo: null,
    what: "Wendigo chooses Corroder",
  },
  {
    defId: "next-gold",
    corroderTo: "runner:heap",
    what: "NEXT Gold (X = 1) trashes Corroder",
  },
  {
    defId: "intake",
    corroderTo: "runner:grip",
    what: "Intake's trace adds Corroder to the grip",
  },
];

const CORRODER = "corroder-1";
const FACEDOWN = "gordian-blade-1";
const CHIP = "akamatsu-mem-chip-1";

/**
 * Turn 1: the Corp installs `defId` protecting HQ (Intake: in a new remote,
 * rezzed). Apex installs Gordian Blade facedown; with `faceupCorroder` the
 * Runner installs Corroder faceup. The Runner runs HQ and the Corp rezzes
 * the ice on approach (Intake: the Runner runs Intake's server), to the
 * encounter (Intake: the breach).
 */
function buildChooser(
  defId: string,
  faceupCorroder: boolean,
  faceupChip = false,
): GameState {
  const intake = defId === "intake";
  let s = newGame({
    hq: [defId],
    // Two Sure Gamble so NEXT Gold's net damage does not flatline the Runner.
    grip: ["corroder", "gordian-blade", "sure-gamble", "sure-gamble"],
    runnerIdentity: APEX,
  });
  if (faceupChip) putCard(s, "akamatsu-mem-chip", "runner:grip", { id: CHIP });
  setZone(s, "runner:grip", [
    CORRODER,
    FACEDOWN,
    "sure-gamble-1",
    "sure-gamble-2",
    ...(faceupChip ? [CHIP] : []),
  ]);
  const card = `${defId}-1`;
  s = corpInstall(s, card, intake ? "new" : { ice: "hq" });
  if (intake) s = rez(s, card);
  s = apexInstalls(toApex(s), FACEDOWN);
  if (faceupCorroder) s = runnerInstall(s, CORRODER);
  if (faceupChip) s = runnerInstall(s, CHIP);
  s = toRunnerAction(s);
  // Set directly: the Corp's credits to rez the ice are not what this file
  // is about.
  s.corp.credits = 10;
  return intake
    ? startRun(s, serverOf(s, card), "breach", null)
    : startRun(s, "hq", "encounter_ice", 0, { rez: [card] });
}

describe("Apex installs a card facedown (CR 8.1.4a, 10.2.2a)", () => {
  it("control: when the encounter or the breach begins, no view of the Corp or a spectator names the facedown Gordian Blade", () => {
    for (const { defId } of CHOOSERS) {
      const s = buildChooser(defId, true);
      expect(s.cards[FACEDOWN]?.faceup, defId).toBe(false);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(
          JSON.stringify(getPublicView(s, viewer)).includes("Gordian Blade"),
          `${defId}: ${viewer}`,
        ).toBe(false);
      }
    }
  });
});

describe.each(CHOOSERS)(
  "$defId: a facedown card is not an installed program, so it is never offered or chosen (CR 8.1.4a, 10.2.2a)",
  ({ defId, corroderTo, what }) => {
    it(`with Corroder faceup and Gordian Blade facedown, ${defId} never offers the Corp the facedown card, and no view of the Corp or a spectator names it (CR 8.1.4a, 10.2.2a, 10.2.2b)`, () => {
      const w = walk(buildChooser(defId, true), CORRODER);
      expect(
        viewsHold(w, "Gordian Blade"),
        "views naming Gordian Blade",
      ).toEqual([]);
      expect(w.offered.filter((id) => id.includes(FACEDOWN))).toEqual([]);
    });

    it(`with Corroder faceup and Gordian Blade facedown, ${what} and the facedown card stays installed facedown (CR 8.1.4a)`, () => {
      const w = walk(buildChooser(defId, true), CORRODER);
      if (corroderTo === "runner:stack") {
        expect(w.s.runner.deck.at(-1)).toBe(CORRODER);
      } else if (corroderTo) {
        expect(w.s.cards[CORRODER]?.zone).toBe(corroderTo);
      } else {
        expect(w.offered.some((id) => id.includes(CORRODER))).toBe(true);
      }
      expect(w.s.cards[FACEDOWN]?.zone).toBe("runner:installed");
      expect(w.s.cards[FACEDOWN]?.faceup).toBe(false);
      expect(
        JSON.stringify(getPublicView(w.s, "corp")).includes("Gordian Blade"),
      ).toBe(false);
    });

    it(`with Corroder and Akamatsu Mem Chip faceup, ${defId} never offers the hardware: only programs are chosen (CR 8.1.4a)`, () => {
      const w = walk(buildChooser(defId, true, true), CORRODER);
      expect(w.offered.filter((id) => id.includes(CHIP))).toEqual([]);
      expect(w.s.cards[CHIP]?.zone).toBe("runner:installed");
    });

    it(`with only Gordian Blade installed, facedown, ${defId} offers it to no one and no card leaves play (CR 8.1.4a)`, () => {
      const w = walk(buildChooser(defId, false), null);
      expect(w.offered.filter((id) => id.includes(FACEDOWN))).toEqual([]);
      expect(w.s.cards[FACEDOWN]?.zone).toBe("runner:installed");
      expect(w.s.runner.installed).toEqual([FACEDOWN]);
    });
  },
);
