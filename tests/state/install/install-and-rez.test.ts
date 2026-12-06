/**
 * Area 5, slice 5d: "install and rez" installs the card through the Corp
 * install procedure, then rezzes it through the shared rez step
 * (CR 8.5.15, 8.1.2e). A card that pays for the rez is offered only when
 * the Corp can pay both costs (CR 1.16.4b), and "a total of N less" is
 * divided by the Corp (CR 1.16.2f).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  evalEffect,
  fx,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { rezCard } from "../../../src/state/rez/rez.js";
import { newRemote, playToRunnerAction, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

function must(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`${state.timingKey}: ${result.error}`);
  return result.state;
}

const choose = (s: GameState, optionId: string): GameState =>
  must(s, { type: "choose_option", optionId });
const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

function runKind(s: GameState, sourceId: string, kind: string, extra = {}) {
  const r = evalEffect(
    { state: s, sourceId },
    fx.do({ kind, ...extra } as never),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error}`);
}

/** A card put in a zone, rezzed and faceup when `rezzed`. */
function card(
  s: GameState,
  defId: string,
  id: string,
  zone: ZoneId,
  rezzed = false,
) {
  const server = /^server:([^:]+):/.exec(zone)?.[1] as ServerId | undefined;
  if (server && !s.servers[server]) newRemote(s, server);
  const c = putCard(s, defId, zone, { id });
  c.rezzed = rezzed;
  c.faceup = rezzed;
  return c;
}

/**
 * The Corp's turn on the engine's default board (HQ starts empty), with
 * its one known defect undone: it marks Marjanah in the grip rezzed, which
 * no Runner card can be (CR 8.1.4f; area 16, RUNNER_CARD_REZZED).
 */
function corpTurn(credits: number): GameState {
  const s = createInitialState();
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = credits;
  s.priorityStack = [];
  return s;
}

describe("Reanimation Protocol: install and rez ice from Archives, a total of 10 less (CR 1.16.2f)", () => {
  it("the Corp divides the 10 once it has declared the server, and takes 1 bad publicity for non-liability ice", () => {
    const s = corpTurn(5);
    card(s, "ice-wall", "outer", "server:hq:ice", true);
    card(s, "enigma", "en-1", "corp:archives");
    card(s, "reanimation-protocol", "rp-1", "corp:play-area");
    const badPublicity = s.corp.badPublicity ?? 0;

    runKind(s, "rp-1", "install_and_rez_ice_from_archives", {
      totalDiscount: 10,
      badPublicityIfNotSubtype: "liability",
    });
    let t = s;
    if (optionIds(t).includes("choose-card:en-1")) {
      t = choose(t, "choose-card:en-1");
    }
    t = choose(t, "install-dest:hq");
    // 0 to 10 off the install cost of 1, the rest off the rez cost of 3.
    expect(optionIds(t)).toContain("split-install:0");
    expect(optionIds(t)).toContain("split-install:10");
    t = choose(t, "split-install:1");
    expect(t.servers.hq.ice).toEqual(["en-1", "outer"]);
    expect(t.cards["en-1"]?.rezzed).toBe(true);
    // 1 − 1 to install and 3 − 9 to rez: nothing paid.
    expect(t.corp.credits).toBe(5);
    expect(t.corp.badPublicity ?? 0).toBe(badPublicity + 1);
    // It counts as the first ice rezzed this turn (CR 8.1.2e).
    expect(t.turn.iceRezzedThisTurn).toBe(1);
  });

  it("liability ice gives no bad publicity", () => {
    // Grubber gives its own bad publicity only protecting a central server,
    // so it goes in a new remote here.
    const s = corpTurn(5);
    card(s, "grubber", "gr-1", "corp:archives");
    card(s, "reanimation-protocol", "rp-1", "corp:play-area");
    const badPublicity = s.corp.badPublicity ?? 0;

    runKind(s, "rp-1", "install_and_rez_ice_from_archives", {
      totalDiscount: 10,
      badPublicityIfNotSubtype: "liability",
    });
    let t = s;
    if (optionIds(t).includes("choose-card:gr-1")) {
      t = choose(t, "choose-card:gr-1");
    }
    t = choose(t, "install-dest:__new_remote__");
    if (t.pendingChoice) t = choose(t, "split-install:0");
    expect(t.cards["gr-1"]?.rezzed).toBe(true);
    expect(t.corp.badPublicity ?? 0).toBe(badPublicity);
  });
});

describe("Reanimation Protocol and an additional rez cost (CR 1.16.4c)", () => {
  it("forfeiting an agenda to rez Archer still takes the bad publicity", () => {
    const s = corpTurn(10);
    card(s, "archer", "ar-1", "corp:archives");
    card(s, "hostile-takeover", "ht-1", "corp:score");
    card(s, "reanimation-protocol", "rp-1", "corp:play-area");
    const badPublicity = s.corp.badPublicity ?? 0;

    runKind(s, "rp-1", "install_and_rez_ice_from_archives", {
      totalDiscount: 10,
      badPublicityIfNotSubtype: "liability",
    });
    let t = s;
    if (optionIds(t).includes("choose-card:ar-1")) {
      t = choose(t, "choose-card:ar-1");
    }
    t = choose(t, "install-dest:__new_remote__");
    if (optionIds(t).some((id) => id.startsWith("split-install:"))) {
      t = choose(t, "split-install:0");
    }
    expect(optionIds(t)).toContain("rez-additional:ht-1");
    expect(optionIds(t)).toContain("rez-decline");
    t = choose(t, "rez-additional:ht-1");
    expect(t.cards["ar-1"]?.rezzed).toBe(true);
    expect(t.corp.badPublicity ?? 0).toBe(badPublicity + 1);
  });

  it("declining the forfeit leaves Archer unrezzed and gives no bad publicity", () => {
    const s = corpTurn(10);
    card(s, "archer", "ar-1", "corp:archives");
    card(s, "hostile-takeover", "ht-1", "corp:score");
    card(s, "reanimation-protocol", "rp-1", "corp:play-area");
    const badPublicity = s.corp.badPublicity ?? 0;

    runKind(s, "rp-1", "install_and_rez_ice_from_archives", {
      totalDiscount: 10,
      badPublicityIfNotSubtype: "liability",
    });
    let t = s;
    if (optionIds(t).includes("choose-card:ar-1")) {
      t = choose(t, "choose-card:ar-1");
    }
    t = choose(t, "install-dest:__new_remote__");
    if (optionIds(t).some((id) => id.startsWith("split-install:"))) {
      t = choose(t, "split-install:0");
    }
    t = choose(t, "rez-decline");
    expect(t.cards["ar-1"]?.rezzed).toBeFalsy();
    expect(t.cards["ar-1"]?.faceup).toBeFalsy();
    expect(t.corp.badPublicity ?? 0).toBe(badPublicity);
    // Not rezzed, so it is revealed (CR 8.5.13d, 1.21.3).
    expect(t.reveals?.at(-1)?.cards).toEqual([
      { defId: "archer", title: "Archer" },
    ]);
  });
});

describe("Bribery's additional cost is for the rez action only", () => {
  it("an ability that rezzes ice during a Bribery run pays only the rez cost", () => {
    const fresh = createInitialState();
    for (const c of Object.values(fresh.cards)) {
      if (c.side === "runner") c.rezzed = false;
    }
    let s = playToRunnerAction(fresh);
    card(s, "ice-wall", "wall-1", "server:hq:ice");
    card(s, "bribery", "br-1", "runner:grip");
    s.runner.credits = 10;
    s = must(s, { type: "play_event", cardId: "br-1", serverId: "hq" });
    s = choose(s, "bribery-x:3");
    expect(s.run?.firstApproachedIceAdditionalRezCost).toBe(3);
    const credits = s.corp.credits;

    // "As an additional cost to rez the first unrezzed piece of ice
    // approached": not an ability's rez (CR 8.1.2d).
    const r = rezCard(s, "wall-1", { costMode: "pay" });
    expect(r.ok).toBe(true);
    expect(s.cards["wall-1"]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits - 1);
    expect(s.run?.briberyFirstIceRezConsumed).toBeFalsy();
  });
});

describe("Ad Blitz: install and rez advertisements, paying all costs (CR 8.5.15, 1.16.4b)", () => {
  it("offers only an advertisement the Corp can pay to rez, and its rez ability fires", () => {
    // 1 credit: Launch Campaign (rez 1) can be paid for, PAD Campaign
    // (rez 2) cannot.
    const s = corpTurn(1);
    card(s, "pad-campaign", "pad-1", "corp:hq");
    card(s, "launch-campaign", "lc-1", "corp:hq");
    card(s, "ad-blitz", "ab-1", "corp:play-area");
    s.turn.lastPlayCostX = 1;

    runKind(s, "ab-1", "install_and_rez_x_advertisements_from_hq_or_archives");
    expect(optionIds(s)).not.toContain("choose-card:pad-1");
    let t = s;
    if (optionIds(t).includes("choose-card:lc-1")) {
      t = choose(t, "choose-card:lc-1");
    }
    if (t.pendingChoice) t = choose(t, "install-dest:__new_remote__");
    expect(t.cards["lc-1"]?.rezzed).toBe(true);
    expect(t.cards["lc-1"]?.zone).toMatch(/^server:remote-\d+:root$/);
    // "Place 6 credits on Launch Campaign when it is rezzed."
    expect(t.cards["lc-1"]?.hostedCredits).toBe(6);
    expect(t.corp.credits).toBe(0);
    expect(t.cards["pad-1"]?.zone).toBe("corp:hq");
  });
});

describe("Eminent Domain: install and rez 1 card from HQ, a total of 5 less", () => {
  it("rezzes an asset whose costs the 5 covers", () => {
    const s = corpTurn(0);
    card(s, "pad-campaign", "pad-1", "corp:hq");
    card(s, "eminent-domain", "ed-1", "corp:play-area");

    runKind(s, "ed-1", "may_install_and_rez_from_hq", { totalDiscount: 5 });
    let t = s;
    if (optionIds(t).includes("choose-card:pad-1")) {
      t = choose(t, "choose-card:pad-1");
    }
    if (optionIds(t).includes("install-dest:__new_remote__")) {
      t = choose(t, "install-dest:__new_remote__");
    }
    if (t.pendingChoice) t = choose(t, "split-install:0");
    expect(t.cards["pad-1"]?.rezzed).toBe(true);
    expect(t.corp.credits).toBe(0);
  });

  it("installs an agenda and reveals it, since an agenda is not rezzed (CR 8.5.13d)", () => {
    const s = corpTurn(0);
    card(s, "hostile-takeover", "ht-1", "corp:hq");
    card(s, "eminent-domain", "ed-1", "corp:play-area");
    const reveals = s.revealSeq ?? 0;

    runKind(s, "ed-1", "may_install_and_rez_from_hq", { totalDiscount: 5 });
    let t = s;
    if (optionIds(t).includes("choose-card:ht-1")) {
      t = choose(t, "choose-card:ht-1");
    }
    if (optionIds(t).includes("install-dest:__new_remote__")) {
      t = choose(t, "install-dest:__new_remote__");
    }
    if (t.pendingChoice) t = choose(t, "split-install:5");
    expect(t.cards["ht-1"]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(t.cards["ht-1"]?.rezzed).toBeFalsy();
    expect(t.revealSeq ?? 0).toBe(reveals + 1);
  });
});

describe("Tucana: the ice it finds goes wherever the Corp declares (CR 8.5.16b)", () => {
  it("offers every server, not only Tucana's, and places Logjam's counters when it is rezzed", () => {
    const s = corpTurn(10);
    card(s, "tucana", "tuc-1", "server:remote-1:root", true);
    card(s, "logjam", "jam-1", "corp:rd");

    runKind(s, "tuc-1", "search_rd_install_rez_ice_on_source_server", {
      totalDiscount: 3,
    });
    let t = choose(s, "choose-card:jam-1");
    expect(optionIds(t)).toContain("install-dest:hq");
    expect(optionIds(t)).toContain("install-dest:remote-1");
    t = choose(t, "install-dest:hq");
    // No ice protects HQ: install cost 0, so all 3 come off the rez cost.
    t = choose(t, "split-install:0");
    expect(t.servers.hq.ice).toEqual(["jam-1"]);
    expect(t.cards["jam-1"]?.rezzed).toBe(true);
    expect(t.corp.credits).toBe(10 - (6 - 3));
    // Logjam: "When you rez this ice, place 1 advancement counter on it"
    // (plus 1 per card type among faceup cards in Archives: none here).
    expect(t.cards["jam-1"]?.advancementCounters).toBe(1);
  });

  it("the Corp may find nothing (CR 8.7.2e)", () => {
    const s = corpTurn(10);
    card(s, "tucana", "tuc-1", "server:remote-1:root", true);
    card(s, "logjam", "jam-1", "corp:rd");

    runKind(s, "tuc-1", "search_rd_install_rez_ice_on_source_server", {
      totalDiscount: 3,
    });
    const t = choose(s, "choose-cards-done");
    expect(t.cards["jam-1"]?.zone).toBe("corp:rd");
    expect(t.corp.credits).toBe(10);
  });
});
