/**
 * Mercia B4LL4RD: "When your action phase ends, you may install 1 piece of
 * ice from HQ, paying 1[credit] less. If you do, move this upgrade to the
 * root of the server that piece of ice is protecting."
 *
 * The install is a normal install of ice (CR 8.5.16): the text names no
 * server, so the Corp may declare any server or a new remote (CR 8.5.2a);
 * it may first trash ice already protecting that server, which then does
 * not count toward the install cost (CR 8.5.6b); the cost is 1 credit per
 * ice protecting the server (CR 1.16.6b), 1 less here; "when you install"
 * abilities meet their trigger conditions (CR 8.5.16f). Mercia then moves
 * to that server's root, as its text directs (CR 4.6.6b).
 *
 * Setup by legal moves on turn 1: Mercia installed in HQ's root and
 * rezzed, then the Corp spends its other clicks; when its action phase
 * ends (CR 5.6.2d), Mercia's ability resolves.
 *
 * Option ids: `choose-card:<id>` picks a card, `choose-cards-done` declines,
 * `install-dest:<server>` or `install-dest-trash:<server>` declares the
 * destination (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  serverOf,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { drive, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

/** Answer the open choice with one step, so the next choice stays open. */
function choose(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

/**
 * Turn 1: Mercia in HQ's root, rezzed, and two Ice Walls on R&D (the
 * Corp's three clicks), played on to the end of the action phase, where
 * Mercia's ability asks for a piece of ice.
 */
function actionPhaseEnds(): GameState {
  let s = newGame({
    hq: ["mercia-b4ll4rd", "ice-wall", "ice-wall", "enigma"],
  });
  // Credits for the rez and installs; how the Corp got them is not what
  // these tests are about.
  s.corp.credits = 10;
  s = corpInstall(s, "mercia-b4ll4rd-1", { root: "hq" });
  s = rez(s, "mercia-b4ll4rd-1");
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s = corpInstall(s, "ice-wall-2", { ice: "rd" });
  s = drive(s, () => false);
  expect(optionIds(s)).toContain("choose-card:enigma-1");
  return s;
}

describe("Mercia B4LL4RD installs ice from HQ as a normal install and moves to its server (CR 8.5.2a, 8.5.16)", () => {
  it("offers every server and a new remote, and to trash the ice already on R&D (CR 8.5.2a, 8.5.6b)", () => {
    const s = actionPhaseEnds();
    const t = choose(s, "choose-card:enigma-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, "hq", "rd", "archives"]));
    expect(optionIds(t)).toContain("install-dest-trash:rd");
  });

  it("Enigma on R&D over 2 Ice Walls pays 1 credit, 1 less, and Mercia moves to R&D's root (CR 1.16.6b, 4.6.6b)", () => {
    const s = actionPhaseEnds();
    const before = snapshot(s);
    let t = choose(s, "choose-card:enigma-1");
    t = choose(t, "install-dest:rd");
    expectStateDelta(before, t, {
      "corp.credits": -1,
      "cards.enigma-1.zone": { from: "corp:hq", to: "server:rd:ice" },
      "cards.mercia-b4ll4rd-1.zone": {
        from: "server:hq:root",
        to: "server:rd:root",
      },
    });
  });

  it("Enigma on R&D after trashing both Ice Walls pays nothing (CR 8.5.6b)", () => {
    const s = actionPhaseEnds();
    const before = snapshot(s);
    let t = choose(s, "choose-card:enigma-1");
    t = choose(t, "install-dest-trash:rd");
    for (const id of ["ice-wall-1", "ice-wall-2"]) {
      if (optionIds(t).includes(`choose-card:${id}`)) {
        t = choose(t, `choose-card:${id}`);
      }
    }
    if (optionIds(t).includes("choose-cards-done")) {
      t = choose(t, "choose-cards-done");
    }
    expect(t.corp.discardPile).toEqual(
      expect.arrayContaining(["ice-wall-1", "ice-wall-2"]),
    );
    expect(t.cards["enigma-1"]!.zone).toBe("server:rd:ice");
    expect(t.corp.credits).toBe(before.corp.credits);
    expect(t.cards["mercia-b4ll4rd-1"]!.zone).toBe("server:rd:root");
  });

  it("Enigma protecting a new remote: Mercia moves to that new remote's root (CR 8.5.16e, 4.6.6b)", () => {
    const s = actionPhaseEnds();
    let t = choose(s, "choose-card:enigma-1");
    t = choose(t, `install-dest:${NEW}`);
    const remote = serverOf(t, "enigma-1");
    expect(t.cards["enigma-1"]!.zone).toBe(`server:${remote}:ice`);
    expect(t.cards["mercia-b4ll4rd-1"]!.zone).toBe(`server:${remote}:root`);
  });

  it("control: when the Corp declines, Mercia stays in HQ's root", () => {
    const s = actionPhaseEnds();
    const t = choose(s, "choose-cards-done");
    expect(t.cards["mercia-b4ll4rd-1"]!.zone).toBe("server:hq:root");
    expect(t.cards["enigma-1"]!.zone).toBe("corp:hq");
  });

  it('the install meets Server Diagnostics\' "when you install a piece of ice": it is trashed (CR 8.5.16f)', () => {
    let s = newGame({
      hq: ["mercia-b4ll4rd", "server-diagnostics", "enigma"],
    });
    // Credits for the two rezzes; how the Corp got them is not what this
    // test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "mercia-b4ll4rd-1", { root: "hq" });
    s = rez(s, "mercia-b4ll4rd-1");
    s = corpInstall(s, "server-diagnostics-1", "new");
    s = rez(s, "server-diagnostics-1");
    s = act(s, { type: "basic_gain_credit" });
    s = drive(s, () => false);
    s = choose(s, "choose-card:enigma-1");
    s = choose(s, "install-dest:hq");
    expect(s.cards["enigma-1"]!.zone).toBe("server:hq:ice");
    expect(s.corp.discardPile).toContain("server-diagnostics-1");
  });
});
