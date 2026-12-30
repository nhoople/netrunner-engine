/**
 * Every path that hosts or trashes a card goes through the one procedure
 * (`hostCard`, `trashCard`), so what the procedure records holds whatever
 * card asked for it.
 *
 * CR 1.13.2a: a card hosted without being installed is not installed.
 * CR 1.13.13, 10.3.3: a host that leaves play takes its hosted cards with
 *   it at the next checkpoint, which comes before a player may act.
 * CR 1.14.5, 1.14.5a: the player who trashes a card is the one the text
 *   names ("the Runner trashes").
 * CR 10.4.3, 9.12.2a: cards trashed together are one set.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { fx } from "../../../src/effects/ir/fx.js";
import {
  trashCard,
  whoTrashes,
} from "../../../src/state/hostingAndTrash/trash.js";
import { dealDamage } from "../../../src/state/damageAndPrevention/damage.js";
import { eventsOf, pendingFrom } from "../../helpers/events.js";
import { hostCard, putCard, setZone } from "../../helpers/setup.js";
import {
  corpTurn,
  fresh,
  installRunner,
  must,
  runnerTurn,
  setIdentity,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("hosting a card without installing it (CR 1.13.2a)", () => {
  it("Bling hosts the top card of the stack faceup, and the card is not installed", () => {
    const s = runnerTurn(fresh());
    installRunner(s, "bling", "bling");
    putCard(s, "sure-gamble", "runner:stack", { id: "top" });
    setZone(s, "runner:stack", ["top"]);
    eventsOf(s);
    const r = evalEffect(
      { state: s, sourceId: "bling" },
      fx.do({ kind: "host_top_of_stack_on_source" }),
    );
    expect(r.ok).toBe(true);
    expect(s.cards.top!.zone).toBe("hosted:bling");
    expect(s.cards.top!.hostId).toBe("bling");
    expect(s.cards.top!.faceup).toBe(true);
    expect(s.runner.deck).not.toContain("top");
    expect(eventsOf(s).filter((e) => e.kind === "host_card")).toMatchObject([
      { card: "top", host: "bling", installed: false },
    ]);
  });
});

describe("an operation that installs itself as a hosted condition counter (CR 1.13.6d)", () => {
  it("Oversight AI is installed on the ice it rezzes, not only hosted", () => {
    const s = corpTurn(fresh());
    putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
    putCard(s, "oversight-ai", "corp:play-area", { id: "oai" });
    const r = evalEffect(
      { state: s, sourceId: "oai" },
      fx.do({ kind: "oversight_ai_host_on_ice", iceId: "wall" }),
    );
    expect(r.ok).toBe(true);
    expect(s.cards.wall!.rezzed).toBe(true);
    expect(s.cards.oai!.zone).toBe("hosted:wall");
    expect(s.cards.oai!.hostId).toBe("wall");
    expect(s.cards.oai!.installedOnHost).toBe(true);
  });
});

describe("a host that leaves play (CR 1.13.13, 10.3.3)", () => {
  it("when Archangel adds Dhegdheer to the grip, the program hosted on it is trashed before anyone acts", () => {
    let s = corpTurn(fresh());
    putCard(s, "archangel", "server:hq:ice", { id: "arch" });
    s.cards.arch!.rezzed = true;
    putCard(s, "dhegdheer", "runner:installed", { id: "dh" });
    hostCard(s, "gordian-blade", "dh", { id: "gb", installed: true });
    evalEffect(
      { state: s, sourceId: "arch" },
      fx.do({ kind: "add_installed_runner_to_grip" }),
    );
    s = must(s, { type: "choose_option", optionId: "grip:dh" });
    expect(s.cards.dh!.zone).toBe("runner:grip");
    expect(s.cards.gb!.zone).toBe("runner:heap");
    expect(s.cards.gb!.hostId).toBeUndefined();
  });
});

/** Reaver's "first time you trash an installed card" was met (CR 9.6.4b). */
function reaverMet(s: GameState): boolean {
  return (
    Boolean(s.turn.firstInstalledTrashMetPending) ||
    pendingFrom(s, "reaver", "on-first-installed-trash") > 0
  );
}

describe("who trashes a card (CR 1.14.5, 1.14.5a)", () => {
  it("It's a Trap!'s subroutine is the Runner trashing their own card, so Reaver draws", () => {
    let s = corpTurn(fresh());
    putCard(s, "its-a-trap", "server:hq:ice", { id: "trap" });
    s.cards.trap!.rezzed = true;
    installRunner(s, "reaver", "reaver");
    installRunner(s, "corroder", "co-1");
    evalEffect(
      { state: s, sourceId: "trap" },
      fx.do({ kind: "runner_trashes_one_installed" }),
    );
    const grip = s.runner.hand.length;
    s = must(s, { type: "choose_option", optionId: "trash-installed:co-1" });
    expect(s.cards["co-1"]!.zone).toBe("runner:heap");
    expect(s.runner.hand).toHaveLength(grip + 1);
  });

  it("a Corp trash does not count for Reaver", () => {
    const s = corpTurn(fresh());
    installRunner(s, "reaver", "reaver");
    installRunner(s, "corroder", "co-1");
    trashCard(s, "co-1", { by: "corp" });
    expect(reaverMet(s)).toBe(false);
  });
});

describe("who trashes a card the text does not name a trasher for (CR 10.4.2a, 1.14.5a)", () => {
  it("Bloodletter's \"the Runner must trash\" is the Runner's trash", () => {
    const s = corpTurn(fresh());
    putCard(s, "bloodletter", "server:hq:ice", { id: "bl" });
    installRunner(s, "corroder", "co-1");
    expect(whoTrashes(s, "bl", "co-1")).toBe("runner");
  });

  it("a card trashed by net damage is trashed by the player responsible for the damage", () => {
    const s = corpTurn(fresh());
    putCard(s, "neural-katana", "server:hq:ice", { id: "nk" });
    putCard(s, "sure-gamble", "runner:grip", { id: "g-1" });
    setZone(s, "runner:grip", ["g-1"]);
    eventsOf(s);
    dealDamage(s, "net", 1, "nk");
    expect(s.cards["g-1"]!.zone).toBe("runner:heap");
    expect(eventsOf(s).filter((e) => e.kind === "trash_card")).toMatchObject([
      { card: "g-1", by: "corp", cause: "damage" },
    ]);
  });
});

describe("cards trashed together (CR 10.4.3, 9.12.2a)", () => {
  it("Skorpios sees all of The Noble Path's grip as one set and may remove any 1 of them", () => {
    const s = runnerTurn(fresh());
    setIdentity(s, "corp", "skorpios-defense-systems-persuasive-power");
    putCard(s, "the-noble-path", "runner:play-area", { id: "tnp" });
    putCard(s, "sure-gamble", "runner:grip", { id: "g-1" });
    putCard(s, "corroder", "runner:grip", { id: "g-2" });
    putCard(s, "datasucker", "runner:grip", { id: "g-3" });
    setZone(s, "runner:grip", ["g-1", "g-2", "g-3"]);
    const r = evalEffect(
      { state: s, sourceId: "tnp" },
      fx.do({ kind: "trash_all_cards_from_grip" }),
    );
    expect(r.ok).toBe(true);
    expect(
      s.turn.pendingSkorpiosTrash?.cards.map((c) => c.cardId).sort(),
    ).toEqual(["g-1", "g-2", "g-3"]);
  });
});

describe("a trash that waits for an interrupt or prevention window (CR 1.14.5, 9.2.9)", () => {
  function withConstruct(): GameState {
    const s = runnerTurn(fresh());
    installRunner(s, "sacrificial-construct", "sc-1");
    installRunner(s, "corroder", "co-1");
    return s;
  }

  it("the trash keeps its cause when the Runner lets it through", () => {
    const s = withConstruct();
    trashCard(s, "co-1", { by: "corp", cause: "ability" });
    expect(s.pendingTrashPrevent?.cardId).toBe("co-1");
    const r = applyAction(s, { type: "accept_installed_trash" });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.cards["co-1"]!.zone).toBe("runner:heap");
    expect(r.events.filter((e) => e.kind === "trash_card")).toMatchObject([
      { card: "co-1", by: "corp", cause: "ability" },
    ]);
  });

  it("Harbinger turned facedown is still trashed: the Runner's own trash meets Reaver, the Corp's does not meet Wasteland", () => {
    for (const by of ["runner", "corp"] as const) {
      let s = runnerTurn(fresh());
      installRunner(s, "harbinger", "hb-1");
      installRunner(s, "reaver", "reaver");
      installRunner(s, "wasteland", "wl-1");
      const credits = s.runner.credits;
      trashCard(s, "hb-1", { by, cause: "ability" });
      expect(s.pendingTrashPrevent?.pendingInterruptIds).toEqual(["hb-1"]);
      s = must(s, { type: "trigger_pending_trash_interrupt", cardId: "hb-1" });
      expect(s.cards["hb-1"]!.zone).toBe("runner:installed");
      expect(s.cards["hb-1"]!.faceup).toBe(false);
      expect(reaverMet(s)).toBe(by === "runner");
      expect(s.runner.credits).toBe(by === "runner" ? credits + 1 : credits);
    }
  });
});
