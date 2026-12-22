/**
 * Calibration Testing trashed for its own ability, with Ob Superheavy
 * Logistics as the Corp's identity.
 *
 * Calibration Testing, printed: "Remote server only. [trash]: Place 1
 * advancement counter on a card installed in the root of this server."
 * (rez cost 3). "Remote server only" keeps it out of central roots
 * (CR 8.5.12).
 *
 * Ob Superheavy Logistics, printed: "Once per turn → When you trash a
 * rezzed card, except during installation, you may search R&D for 1 card
 * with a printed rez cost exactly 1[credit] less than the trashed card's
 * printed rez cost. Install and rez the card you found, ignoring credit
 * costs." Trashing rezzed Calibration Testing to pay its own cost is a
 * trash by the Corp outside any installation, so Ob may search for a card
 * with printed rez cost 2. The official ruling on Ob (2022-11-20) names
 * this case: "Can the Corp trash Calibration Testing to use its ability,
 * install a card with Ob Superheavy Logistics ... ? Yes". "This server"
 * still names the server Calibration Testing was trashed from (CR 4.6.6i).
 *
 * Setup by legal moves on turn 1: Hostile Takeover in a new remote,
 * Calibration Testing in its root and rezzed (5 - 3 = 2 credits left), PAD
 * Campaign (printed rez cost 2) second from the top of R&D, so it is still
 * in R&D after the Corp's turn-1 draw.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  rez,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

const OB = "ob-superheavy-logistics-extract-export-excel";
const CT = "calibration-testing-1";
const HT = "hostile-takeover-1";
const PAD = "pad-campaign-1";

function rezzedCalibration(identity?: string): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "calibration-testing"],
    rd: ["hedge-fund", "pad-campaign"],
    ...(identity ? { corpIdentity: identity } : {}),
  });
  s = corpInstall(s, HT, "new");
  s = corpInstall(s, CT, { root: serverOf(s, HT) });
  return rez(s, CT);
}

function trashCalibration(s: GameState): GameState {
  return must(s, {
    type: "use_paid_ability",
    cardId: CT,
    abilityId: "calibration-adv",
  });
}

/** Choose the option whose id ends with `:<suffix>`. */
function choose(s: GameState, suffix: string): GameState {
  const id = optionIds(s).find((o) => o.endsWith(`:${suffix}`));
  if (!id)
    throw new Error(`no option for ${suffix}: ${optionIds(s).join(", ")}`);
  return must(s, { type: "choose_option", optionId: id });
}

/** PAD Campaign in the Corp's view: in some server's root, and rezzed. */
function padInstalled(s: GameState) {
  const card = engineIdView(s, "corp")
    .servers.flatMap((x) => x.root)
    .find((c) => c.id === PAD);
  return card ? { rezzed: card.rezzed } : null;
}

describe("trashing rezzed Calibration Testing for its ability triggers Ob Superheavy Logistics (printed; CR 4.6.6i)", () => {
  it("with Ob, the Corp may search R&D for a rez-cost-2 card and install and rez it, paying no credits", () => {
    let s = rezzedCalibration(OB);
    expect(s.corp.deck).toContain(PAD);
    const before = snapshot(s);
    s = trashCalibration(s);
    s = must(s, { type: "choose_option", optionId: "search" });
    expect(optionIds(s)).toContain(`choose-card:${PAD}`);
    s = choose(s, PAD);
    s = choose(s, "__new_remote__");
    expect(s.corp.deck).not.toContain(PAD);
    expect(padInstalled(s)).toEqual({ rezzed: true });
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("control: without Ob, nothing searches R&D", () => {
    let s = rezzedCalibration();
    s = trashCalibration(s);
    expect(optionIds(s).some((id) => id.includes(PAD))).toBe(false);
    expect(s.corp.deck).toContain(PAD);
    expect(padInstalled(s)).toBeNull();
  });

  it("the ability places 1 advancement counter on the card left in that server's root", () => {
    let s = rezzedCalibration();
    const before = snapshot(s);
    s = trashCalibration(s);
    s = choose(s, HT);
    expectStateDelta(before, s, {
      [`cards.${HT}.advancementCounters`]: { to: 1 },
    });
    expect(s.corp.discardPile).toContain(CT);
  });
});

describe("Calibration Testing is remote server only (CR 8.5.12)", () => {
  it("its install offers no central root, and does offer a remote root", () => {
    let s = newGame({ hq: ["hostile-takeover", "calibration-testing"] });
    s = toCorpAction(corpInstall(s, HT, "new"));
    const roots = legalActions(s)
      .filter((a) => a.type === "basic_install" && a.cardId === CT)
      .map((a) =>
        a.type === "basic_install" && a.destination.kind === "remote_root"
          ? a.destination.serverId
          : a.type === "basic_install"
            ? a.destination.kind
            : "",
      );
    expect(roots).toContain(serverOf(s, HT));
    for (const central of ["hq", "rd", "archives"]) {
      expect(roots).not.toContain(central);
    }
  });
});
