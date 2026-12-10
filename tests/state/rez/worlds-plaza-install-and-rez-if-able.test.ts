/**
 * Worlds Plaza installs an asset only if it can also rez it (area 7, rez
 * and derez; written from the rules and printed text alone).
 *
 * Worlds Plaza: "Worlds Plaza can host up to 3 assets." "[click]: Install
 * an asset from HQ on Worlds Plaza and rez it, lowering its rez cost by 2,
 * if able."
 *
 * The instruction ends in "if able". CR 1.2.3: "If an instruction includes
 * the words "if able," it can only be carried out fully or not at all. If
 * any part of the instruction is not possible to carry out, the entire
 * instruction is ignored." CR 8.5.13d, example: "The Corp plays Ad Blitz.
 * Since the "install and rez" effect on this card stipulates "if able", the
 * Corp cannot choose to install cards they are unable to rez". Ad Blitz
 * reads "Install and rez (paying all costs) X advertisements from Archives
 * and/or HQ, if able.", the same form as Worlds Plaza's ability. So when
 * the Corp cannot pay the lowered rez cost, the asset is not installed: it
 * stays in HQ. (The caller's description expected the install to happen
 * and the asset to stay unrezzed; the printed "if able" says otherwise,
 * CR 1.2.1.)
 *
 * CR 8.5.15: "To resolve this instruction, the Corp first installs the card
 * normally. After the installation is complete, the Corp rezzes the card."
 * CR 1.16.2a: a lowered cost is the printed value minus the modifier.
 * Server Diagnostics prints a rez cost of 3, so on Worlds Plaza it costs 1.
 * Sundew prints a rez cost of 2, so on Worlds Plaza it costs 0: with no
 * credits the Corp can install and rez Sundew, and only Sundew.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, rez } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const PLAZA = "worlds-plaza-1";
const DIAGNOSTICS = "server-diagnostics-1";
const SUNDEW = "sundew-1";
const USE_PLAZA: Action = {
  type: "use_paid_ability",
  cardId: PLAZA,
  abilityId: "worlds-plaza-install",
};

/**
 * Worlds Plaza installed and rezzed in a remote, Server Diagnostics (and
 * Sundew, when `withSundew`) the only other cards in HQ, the Corp with
 * `credits` in its pool and clicks left.
 */
function plazaWithDiagnosticsInHq(
  credits: number,
  withSundew = false,
): GameState {
  let s = newGame({ hq: ["worlds-plaza", "server-diagnostics", "sundew"] });
  // HQ holds only these real cards, so the ability picks among them.
  setZone(
    s,
    "corp:hq",
    withSundew ? [PLAZA, DIAGNOSTICS, SUNDEW] : [PLAZA, DIAGNOSTICS],
  );
  s = corpInstall(s, PLAZA, "new");
  s = rez(s, PLAZA);
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = credits;
  return s;
}

/** The Corp uses Worlds Plaza's ability and picks Server Diagnostics if offered. */
function usePlaza(s: GameState): GameState {
  s = act(s, USE_PLAZA);
  const pick = s.pendingChoice?.options.find((o) => o.id.includes(DIAGNOSTICS));
  return pick ? act(s, { type: "choose_option", optionId: pick.id }) : s;
}

describe("Worlds Plaza: install an asset on it and rez it 2 cheaper, if able (CR 1.2.3, 8.5.13d, 8.5.15)", () => {
  it("with 0 credits, the Corp cannot rez Server Diagnostics (3 lowered to 1), so Worlds Plaza does not install it: it stays in HQ", () => {
    let s = plazaWithDiagnosticsInHq(0);
    const offered = legalActions(s).some(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === PLAZA &&
        a.abilityId === "worlds-plaza-install",
    );
    // Either the ability is not offered at all, or using it installs nothing.
    if (offered) s = usePlaza(s);
    expect(s.corp.hand).toContain(DIAGNOSTICS);
    expect(s.cards[DIAGNOSTICS]?.zone).toBe("corp:hq");
    expect(s.cards[PLAZA]?.hostedCardIds ?? []).not.toContain(DIAGNOSTICS);
  });

  // Fails on the engine: with an asset it can rez also in HQ, the Corp is
  // offered Server Diagnostics and installs it unrezzed. Filed by
  // TL-backfill-sample against area 7 row "Worlds Plaza checks the rez
  // cost" (engine #1168), CR 1.2.3, 8.5.13d example 2. Area 7 is done, so
  // it waits for the next paired cut's cleanup (tests/known-failures/areas.ts).
  it.skip("with 0 credits and Sundew (2 lowered to 0) also in HQ, the Corp still cannot install Server Diagnostics with Worlds Plaza: it stays in HQ (CR 1.2.3, 8.5.13d) (filed, cut C)", () => {
    let s = plazaWithDiagnosticsInHq(0, true);
    s = usePlaza(s);
    expect(s.corp.hand).toContain(DIAGNOSTICS);
    expect(s.cards[DIAGNOSTICS]?.zone).toBe("corp:hq");
    expect(s.cards[PLAZA]?.hostedCardIds ?? []).not.toContain(DIAGNOSTICS);
  });

  it("control: with 0 credits, the Corp can install Sundew on Worlds Plaza and rez it for 0 (2 lowered by 2)", () => {
    let s = plazaWithDiagnosticsInHq(0, true);
    s = act(s, USE_PLAZA);
    const pick = s.pendingChoice?.options.find((o) => o.id.includes(SUNDEW));
    expect(pick, "Sundew offered").toBeDefined();
    s = act(s, { type: "choose_option", optionId: pick!.id });
    expect(s.cards[SUNDEW]?.hostId).toBe(PLAZA);
    expect(s.cards[SUNDEW]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
  });

  it("control: with 3 credits, Server Diagnostics is installed on Worlds Plaza and rezzed for 1 credit (3 lowered by 2)", () => {
    const s = plazaWithDiagnosticsInHq(3);
    const before = snapshot(s);
    const after = usePlaza(s);
    expect(after.cards[DIAGNOSTICS]?.hostId).toBe(PLAZA);
    expect(after.cards[DIAGNOSTICS]?.rezzed).toBe(true);
    expect(after.corp.hand).not.toContain(DIAGNOSTICS);
    expectStateDelta(before, after, { "corp.credits": -1, "corp.clicks": -1 });
  });
});
