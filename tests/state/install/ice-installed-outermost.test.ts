/**
 * Ice an ability installs or moves goes to the outermost position unless
 * its text names another (CR 6.2.2a). Index 0 is outermost.
 */
import type { ZoneId } from "../../../src/state/types/shared.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  evalEffect,
  fx,
  instantiateCard,
} from "../../../src/index.js";
import type { GameState } from "../../../src/state/types/game.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import { runState } from "../run/run-state.js";
import { newRemote } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Remote 1 protected by two Ice Walls: "outer" then "inner". */
function table(): GameState {
  const s = createInitialState();
  s.corp.credits = 30;
  s.corp.hand = [];
  s.corp.discardPile = [];
  newRemote(s, "remote-1");
  for (const id of ["outer", "inner"]) {
    const ice = instantiateCard("ice-wall", id, "server:remote-1:ice");
    ice.rezzed = true;
    ice.faceup = true;
    s.cards[id] = ice;
    s.servers["remote-1"]!.ice.push(id);
  }
  return s;
}

function put(s: GameState, defId: string, id: string, zone: ZoneId): void {
  s.cards[id] = instantiateCard(defId, id, zone);
}

function run<K extends Primitive["kind"]>(
  s: GameState,
  sourceId: string,
  kind: K,
  extra: Partial<Omit<Extract<Primitive, { kind: K }>, "kind">>,
): void {
  const r = evalEffect(
    { state: s, sourceId },
    // The signature checks the kind and its fields; the spread of a generic
    // kind is too complex for tsc to match against the Primitive union.
    fx.do({ kind, ...extra } as unknown as Primitive),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error ?? "failed"}`);
}

/** Answer the open choice in place, as the choice's own effect. */
function answer(s: GameState, optionId: string): void {
  const choice = s.pendingChoice;
  const option = choice?.options.find((o) => o.id === optionId);
  if (!choice || !option) throw new Error(`No option ${optionId}`);
  s.pendingChoice = null;
  const r = evalEffect({ state: s, sourceId: choice.sourceId }, option.effect);
  if (!r.ok) throw new Error(`${optionId}: ${r.error ?? "failed"}`);
}

describe("ability installs put ice outermost (CR 6.2.2a)", () => {
  it("Asa Group", () => {
    const s = table();
    put(s, "enigma", "new", "corp:hq");
    s.corp.hand = ["new"];
    s.turn.installedThisTurn = ["outer"];
    run(s, s.corp.identityId, "install_asa_non_agenda_same_server", {});
    // One card in HQ is still asked for (CR 10.2.2a).
    answer(s, "choose-card:new");
    // The Corp may trash ice there first (CR 8.5.6b); it does not.
    answer(s, "install-dest:remote-1");
    expect(s.servers["remote-1"]!.ice).toEqual(["new", "outer", "inner"]);
  });

  it("Restore", () => {
    const s = table();
    put(s, "restore", "restore-1", "corp:play-area");
    put(s, "enigma", "new", "corp:archives");
    s.corp.discardPile = ["new"];
    run(s, "restore-1", "install_corp_card", {
      cardId: "new",
      from: ["archives"],
      serverId: "remote-1",
      rez: true,
      rezPaying: true,
    });
    expect(s.servers["remote-1"]!.ice).toEqual(["new", "outer", "inner"]);
    expect(s.cards["new"]?.rezzed).toBe(true);
  });

  it("Remote Enforcement", () => {
    const s = table();
    put(s, "remote-enforcement", "re-1", "corp:score");
    put(s, "enigma", "new", "corp:rd");
    s.corp.deck = ["new"];
    run(s, "re-1", "win_remote_enforcement", { cardId: "new" });
    answer(s, "install-dest:remote-1");
    expect(s.servers["remote-1"]!.ice).toEqual(["new", "outer", "inner"]);
  });

  it("Jinja City Grid", () => {
    const s = table();
    put(s, "jinja-city-grid", "jinja-1", "server:remote-1:root");
    s.servers["remote-1"]!.root = ["jinja-1"];
    put(s, "enigma", "new", "corp:hq");
    s.corp.hand = ["new"];
    run(s, "jinja-1", "install_jinja_drawn_ice", {
      cardId: "new",
      serverId: "remote-1",
    });
    answer(s, "install-dest:remote-1");
    expect(s.servers["remote-1"]!.ice).toEqual(["new", "outer", "inner"]);
  });

  it("Builder moves to the outermost position, as printed", () => {
    const s = table();
    put(s, "builder", "builder-1", "server:hq:ice");
    s.servers["hq"]!.ice = ["builder-1"];
    run(s, "builder-1", "move_to_server", { serverId: "remote-1" });
    expect(s.servers["hq"]!.ice).toEqual([]);
    expect(s.servers["remote-1"]!.ice).toEqual(["builder-1", "outer", "inner"]);
  });

  it("the Runner keeps their position when ice is added outward of them (CR 6.2.6a)", () => {
    const s = table();
    put(s, "jinja-city-grid", "jinja-1", "server:remote-1:root");
    s.servers["remote-1"]!.root = ["jinja-1"];
    put(s, "enigma", "new", "corp:hq");
    s.corp.hand = ["new"];
    s.run = runState("remote-1", "encounter_ice", {
      position: 1,
      encounter: { iceId: "inner", broken: [false] },
    });
    run(s, "jinja-1", "install_jinja_drawn_ice", {
      cardId: "new",
      serverId: "remote-1",
    });
    answer(s, "install-dest:remote-1");
    expect(s.servers["remote-1"]!.ice).toEqual(["new", "outer", "inner"]);
    expect(s.servers["remote-1"]!.ice[s.run!.position!]).toBe("inner");
  });
});
