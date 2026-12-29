/**
 * The prices the engine quotes for a move are the prices it then takes
 * (CR 1.16.1, 1.16.2, 1.16.10b), so a table can label a move without
 * working out a price of its own.
 */
import { describe, expect, it } from "vitest";
import {
  basicRemoveTagCreditCost,
  basicTrashResourceCost,
  corpInstallCostToPay,
  legalActions,
  quoteRezCost,
  runnerInstallCostToPay,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const WALL = "ice-wall-1";
const onHq = { kind: "protect", serverId: "hq" } as const;
const wallOnHq: Action = {
  type: "basic_install",
  cardId: WALL,
  destination: onHq,
};

/** Eden Fragment scored, ice already on HQ, and Diwan on HQ if asked for. */
function edenTurn(diwan: boolean): GameState {
  let s = newGame({
    corpIdentity: "nbn-making-news",
    hq: ["eden-fragment", "enigma", "ice-wall"],
    grip: ["diwan"],
  });
  s = toCorpAction(corpInstall(s, "enigma-1", { ice: "hq" }));
  s = toCorpAction(installAndScore(s, "eden-fragment-1"));
  s = toRunnerAction(endTurn(s));
  if (diwan) {
    s = toRunnerAction(takeOffer(runnerInstall(s, "diwan-1"), "diwan:hq"));
  }
  return toCorpAction(endTurn(s));
}

describe("a quoted price is the price paid (CR 1.16.1, 1.16.2)", () => {
  it("Eden Fragment alone: the first ice each turn is quoted at 0 credits, and costs 0", () => {
    const s = edenTurn(false);
    expect(corpInstallCostToPay(s, WALL, "hq")).toBe(0);
    s.corp.credits = 0;
    const after = act(s, wallOnHq);
    expect(after.corp.credits).toBe(0);
    expect(after.servers.hq!.ice).toContain(WALL);
  });

  it("Eden Fragment with Diwan on HQ: Diwan's additional 1 credit is still quoted and paid, on HQ only (CR 1.16.5a)", () => {
    const s = edenTurn(true);
    expect(corpInstallCostToPay(s, WALL, "hq")).toBe(1);
    expect(corpInstallCostToPay(s, WALL, "rd")).toBe(0);
    expect(corpInstallCostToPay(s, WALL, null)).toBe(0);
    // An id that names no card has no price.
    expect(corpInstallCostToPay(s, "no-such-card", "hq")).toBe(0);
    s.corp.credits = 1;
    expect(act(s, wallOnHq).corp.credits).toBe(0);
    s.corp.credits = 0;
    expect(legalActions(s)).not.toContainEqual(wallOnHq);
  });

  it("with Xanadu installed, Ice Wall's rez is quoted at 2 credits and costs 2", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["xanadu"] });
    s = toCorpAction(corpInstall(s, WALL, { ice: "hq" }));
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "xanadu-1"));
    s = startRun(s, "hq", "approach_ice", 0);
    s = act(s, { type: "pass_window" }); // the Corp may rez it next
    expect(quoteRezCost(s, WALL).cost).toBe(2);
    const before = s.corp.credits;
    expect(rez(s, WALL).corp.credits).toBe(before - 2);
  });

  it("Kate's first program each turn is quoted and installed for 1 credit less, the second at its printed cost", () => {
    let s = newGame({
      runnerIdentity: "kate-mac-mccaffrey-digital-tinker",
      grip: ["corroder", "gordian-blade"],
    });
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 10;
    const place = { kind: "installed" } as const;
    expect(runnerInstallCostToPay(s, "corroder-1", place)).toBe(1);
    s = toRunnerAction(runnerInstall(s, "corroder-1"));
    expect(s.runner.credits).toBe(9);
    expect(runnerInstallCostToPay(s, "gordian-blade-1", place)).toBe(4);
    s = toRunnerAction(runnerInstall(s, "gordian-blade-1"));
    expect(s.runner.credits).toBe(5);
  });

  it("SYNC: removing a tag is quoted and paid at 3 credits, and once SYNC is flipped trashing a resource at 0", () => {
    let s = newGame({
      corpIdentity: "sync-everything-everywhere",
      grip: ["daily-casts"],
    });
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "daily-casts-1"));
    s.runner.tags = 2;
    s.runner.credits = 3;
    expect(basicRemoveTagCreditCost(s)).toBe(3);
    s = toRunnerAction(act(s, { type: "basic_remove_tag" }));
    expect(s.runner).toMatchObject({ tags: 1, credits: 0 });

    s = toCorpAction(endTurn(s));
    expect(basicTrashResourceCost(s, "daily-casts-1")).toMatchObject({
      clicks: 1,
      credits: 2,
    });
    s = toCorpAction(
      act(s, {
        type: "use_identity_ability",
        abilityId: "sync-flip",
      }),
    );
    expect(basicTrashResourceCost(s, "daily-casts-1").credits).toBe(0);
    s.corp.credits = 0;
    s = act(s, { type: "basic_trash_resource", cardId: "daily-casts-1" });
    expect(s.runner.discardPile).toContain("daily-casts-1");
  });
});
