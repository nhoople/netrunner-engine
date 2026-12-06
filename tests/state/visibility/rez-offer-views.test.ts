/**
 * An offer to rez a facedown card does not tell the Runner what the card
 * is (CR 10.2.2a). Before slice 7b's seat-view fix, Executive Boot Camp,
 * Mycoweb, Quarantine System, Surat City Grid, Muertos Gang Member,
 * Amazon Industrial Zone and Eliza's Toybox listed only the cards the Corp could rez and afford, and opened
 * no offer when there were none: whether the offer opened, and how many
 * options it had, told the Runner which facedown cards were cheap enough
 * or could be rezzed at all. Now each offer opens whenever a facedown
 * target is there, and the Runner and a spectator see that it is open,
 * not its options. Each test below compares their views with two
 * different facedown cards in the same place.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  evalEffect,
  fx,
  getPublicView,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/** The Corp's turn on the default board, with `credits`. */
function corpTurn(credits: number): GameState {
  const s = createInitialState();
  // The default board marks Marjanah in the grip rezzed, which no Runner
  // card can be (CR 8.1.4f; area 16): undone here.
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  newRemote(s, "remote-1");
  newRemote(s, "remote-2");
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = credits;
  s.priorityStack = [];
  return s;
}

/** A card put in a zone; rezzed and faceup when `rezzed`. */
function card(
  s: GameState,
  defId: string,
  id: string,
  zone: ZoneId,
  rezzed = false,
) {
  const c = putCard(s, defId, zone, { id });
  c.rezzed = rezzed;
  c.faceup = rezzed;
  return c;
}

function runKind(s: GameState, sourceId: string, kind: string, extra = {}) {
  const r = evalEffect(
    { state: s, sourceId },
    fx.do({ kind, ...extra } as never),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error}`);
}

function step(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`${state.timingKey}: ${result.error}`);
  return result.state;
}

/** The two states look the same to the Runner and to a spectator. */
function expectSameViews(a: GameState, b: GameState) {
  expect(a.pendingChoice).toBeTruthy();
  expect(b.pendingChoice).toBeTruthy();
  for (const viewer of ["runner", "spectator"] as const) {
    expect(getPublicView(b, viewer)).toEqual(getPublicView(a, viewer));
  }
}

describe("an offer to rez a card looks the same whatever the facedown card is (CR 10.2.2a)", () => {
  it("Executive Boot Camp: a PAD Campaign it can rez and an agenda it cannot", () => {
    const offer = (defId: string) => {
      const s = corpTurn(1);
      card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
      card(s, defId, "facedown", "server:remote-1:root");
      runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
      return s;
    };
    const pad = offer("pad-campaign");
    const agenda = offer("hostile-takeover");
    expect(pad.pendingChoice!.options.map((o) => o.id)).toContain(
      "rez-discount:facedown",
    );
    expectSameViews(pad, agenda);
  });

  it("Mycoweb: an Ice Wall the Corp can afford and an Enigma it cannot", () => {
    const offer = (defId: string) => {
      const s = corpTurn(0);
      card(s, "mycoweb", "myco-1", "server:hq:ice", true);
      card(s, defId, "facedown", "server:remote-1:ice");
      runKind(s, "myco-1", "may_rez_installed_ice_discount", { discount: 2 });
      return s;
    };
    expectSameViews(offer("ice-wall"), offer("enigma"));
  });

  it("Quarantine System: an Ice Wall the Corp can afford and an Enigma it cannot", () => {
    const offer = (defId: string) => {
      const s = corpTurn(1);
      card(s, "quarantine-system", "qs-1", "server:remote-2:root", true);
      card(s, defId, "facedown", "server:remote-1:ice");
      runKind(s, "qs-1", "rez_continue", {
        remaining: 3,
        discount: 0,
        cardIds: ["facedown"],
      });
      return s;
    };
    expectSameViews(offer("ice-wall"), offer("enigma"));
  });

  it("Surat City Grid: a PAD Campaign the Corp can rez for 0 and an agenda it cannot rez", () => {
    const offer = (defId: string) => {
      const s = corpTurn(0);
      card(s, "surat-city-grid", "scg-1", "server:remote-2:root", true);
      card(s, defId, "facedown", "server:remote-1:root");
      runKind(s, "scg-1", "may_rez_surat_discount", { discount: 2 });
      return s;
    };
    const pad = offer("pad-campaign");
    expect(pad.pendingChoice!.options.map((o) => o.id)).toContain(
      "surat:facedown",
    );
    expectSameViews(pad, offer("hostile-takeover"));
  });

  it("Eliza's Toybox: a PAD Campaign it must rez and an agenda it cannot rez", () => {
    const offer = (defId: string) => {
      const s = corpTurn(0);
      card(s, "elizas-toybox", "ez-1", "server:remote-2:root", true);
      card(s, defId, "facedown", "server:remote-1:root");
      runKind(s, "ez-1", "rez_card_ignoring_costs");
      return s;
    };
    const agenda = offer("hostile-takeover");
    expect(agenda.pendingChoice!.options.map((o) => o.id)).toEqual([
      "rez-free:none",
    ]);
    expectSameViews(offer("pad-campaign"), agenda);
  });

  it("Muertos Gang Member: a PAD Campaign the Corp can rez and an agenda it cannot", () => {
    const offer = (defId: string) => {
      const s = corpTurn(0);
      const m = card(s, "muertos-gang-member", "mgm-1", "runner:installed");
      m.faceup = true;
      card(s, defId, "facedown", "server:remote-1:root");
      runKind(s, "mgm-1", "may_corp_rez_ignoring_cost");
      return s;
    };
    expectSameViews(offer("pad-campaign"), offer("hostile-takeover"));
  });

  it("Amazon Industrial Zone: an Ice Wall the Corp can rez and an Archer it cannot (no agenda to forfeit)", () => {
    const install = (defId: string) => {
      const s = corpTurn(5);
      card(s, "amazon-industrial-zone", "aiz-1", "server:remote-1:root", true);
      card(s, defId, "facedown", "corp:hq");
      return step(s, {
        type: "basic_install",
        cardId: "facedown",
        destination: { kind: "protect", serverId: "remote-1" },
      });
    };
    const wall = install("ice-wall");
    const archer = install("archer");
    expect(wall.pendingChoice!.options.map((o) => o.id)).toEqual([
      "aiz-rez:facedown",
      "decline",
    ]);
    expect(archer.pendingChoice!.options.map((o) => o.id)).toEqual(["decline"]);
    expectSameViews(wall, archer);
  });
});
