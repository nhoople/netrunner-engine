/**
 * What each Corp and Runner swap choice passes to the shared hidden-zone
 * choice (openHiddenZoneChoice): which cards may hide its count, whether a
 * "may" adds a decline, and how each option names its cards. A swap is
 * asked whenever the zones it draws from hold a card hidden from the
 * opponent, its count hidden (CR 10.2.2a, 10.2.2b), and each option names
 * cards as the chooser sees them (CR 1.21.2a, 4.3.2).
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
} from "../../../src/index.js";
import { passIdle } from "../../../src/demo/passIdle.js";
import type { GameState } from "../../../src/state/types/game.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  installCorpOnHost,
  newRemote,
  playToRunnerAction,
  putCard,
  setZone,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function rez(s: GameState, id: string): void {
  s.cards[id]!.rezzed = true;
  s.cards[id]!.faceup = true;
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function labelOf(s: GameState, id: string): string | undefined {
  return s.pendingChoice?.options.find((o) => o.id === id)?.label;
}

/** The Runner's action, then a run on `server`, with HQ holding `hq`. */
function runOn(s: GameState, server: ServerId, hq: string[]): GameState {
  let t = playToRunnerAction(s);
  setZone(t, "corp:hq", hq);
  const r = applyAction(t, { type: "basic_run", serverId: server });
  if (!r.ok) throw new Error(r.error);
  t = passIdle(r.state);
  expect(t.run?.attackedServerId).toBe(server);
  expect(t.pendingChoice ?? null).toBeNull();
  return t;
}

function daruma(s: GameState): void {
  const r = evalEffect(
    { state: s, sourceId: s.corp.identityId },
    fx.do({ kind: "swap_this_root_with_other_root_or_hq" }),
  );
  expect(r.ok).toBe(true);
}

describe("Daruma's swap: HQ and every root decide what it may take (CR 10.2.2a, 10.2.2b)", () => {
  it("names an unrezzed root card and an HQ card by title: the Corp chooses (CR 1.21.2a, 4.3.2)", () => {
    const s0 = createInitialState();
    newRemote(s0, "remote-1");
    putCard(s0, "pad-campaign", "server:remote-1:root", { id: "pad-1" });
    putCard(s0, "hostile-takeover", "corp:hq", { id: "ht-1" });
    const s = runOn(s0, "remote-1", ["ht-1"]);
    daruma(s);
    expect(labelOf(s, "daruma:pad-1:ht-1")).toBe(
      "Swap PAD Campaign with Hostile Takeover",
    );
  });

  it("with HQ empty, an unrezzed card in another root still opens it, offering only none", () => {
    const s0 = createInitialState();
    newRemote(s0, "remote-1");
    putCard(s0, "pad-campaign", "server:remote-1:root", { id: "pad-1" });
    const s = runOn(s0, "hq", []);
    daruma(s);
    expect(optionIds(s)).toEqual(["hidden-zone:none"]);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
  });

  it("with no root card, a card in HQ still opens it, offering only none", () => {
    const s0 = createInitialState();
    putCard(s0, "hostile-takeover", "corp:hq", { id: "ht-1" });
    const s = runOn(s0, "hq", ["ht-1"]);
    daruma(s);
    expect(optionIds(s)).toEqual(["hidden-zone:none"]);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
  });

  it("with HQ and every root empty, asks nothing", () => {
    const s = runOn(createInitialState(), "hq", []);
    daruma(s);
    expect(s.pendingChoice ?? null).toBeNull();
  });
});

describe("ezaM's swap with another ice (CR 8.8.2, 10.2.2a)", () => {
  it("with one other rezzed ice, swaps at once: nothing is hidden", () => {
    const s = createInitialState();
    putCard(s, "ezam", "server:hq:ice", { id: "ez-1" });
    putCard(s, "ice-wall", "server:rd:ice", { id: "iw-1" });
    rez(s, "ez-1");
    rez(s, "iw-1");
    evalEffect(
      { state: s, sourceId: "ez-1" },
      fx.do({ kind: "swap_source_ice_with_other" }),
    );
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.servers.hq.ice).toEqual(["iw-1"]);
    expect(s.servers.rd.ice).toEqual(["ez-1"]);
  });

  it("with one other unrezzed ice, asks, its count hidden: a shortcut would show the Runner the ice may swap", () => {
    const s = createInitialState();
    putCard(s, "ezam", "server:hq:ice", { id: "ez-1" });
    putCard(s, "ice-wall", "server:rd:ice", { id: "iw-1" });
    rez(s, "ez-1");
    evalEffect(
      { state: s, sourceId: "ez-1" },
      fx.do({ kind: "swap_source_ice_with_other" }),
    );
    expect(optionIds(s)).toEqual(["swap-ice:iw-1"]);
    expect(labelOf(s, "swap-ice:iw-1")).toBe("Swap with Ice Wall");
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
    expect(s.servers.hq.ice).toEqual(["ez-1"]);
  });
});

describe("the Runner's swap of ice protecting the attacked server (CR 8.8.2, 10.2.2a)", () => {
  it("offers ice on Awakening Center only for ice the Runner can see is a bioroid", () => {
    const offered = (rezzed: boolean) => {
      const s = createInitialState();
      putCard(s, "awakening-center", "server:hq:root", { id: "ac-1" });
      rez(s, "ac-1");
      const hosted = installCorpOnHost(s, "eli-1-0", "ac-1");
      rez(s, hosted.id);
      putCard(s, "viktor-1-0", "server:rd:ice", { id: "vik-1" });
      if (rezzed) rez(s, "vik-1");
      putCard(s, "ice-wall", "server:archives:ice", { id: "iw-1" });
      putCard(s, "enigma", "server:archives:ice", { id: "en-1" });
      const r = evalEffect(
        { state: s, sourceId: s.runner.identityId },
        fx.do({
          kind: "swap_protecting_attacked_ice_pick_other",
          protectingIceId: "vik-1",
        }),
      );
      expect(r.ok).toBe(true);
      return (s.pendingChoice?.options ?? []).flatMap((o) =>
        [hosted.id, "iw-1", "en-1"].filter((id) => o.id.endsWith(id)),
      );
    };
    expect(offered(false).sort()).toEqual(["en-1", "iw-1"]);
    expect(offered(true)).toHaveLength(3);
  });

  it("Inversificator offers a passed ice no swap with ice on Awakening Center unless the Runner can see the passed ice is a bioroid", () => {
    const offered = (rezzed: boolean) => {
      const s = createInitialState();
      putCard(s, "awakening-center", "server:hq:root", { id: "ac-1" });
      rez(s, "ac-1");
      rez(s, installCorpOnHost(s, "eli-1-0", "ac-1", { id: "eli-1" }).id);
      putCard(s, "viktor-1-0", "server:rd:ice", { id: "vik-1" });
      if (rezzed) rez(s, "vik-1");
      putCard(s, "ice-wall", "server:archives:ice", { id: "iw-1" });
      const r = evalEffect(
        { state: s, sourceId: s.runner.identityId },
        fx.do({ kind: "may_swap_passed_ice", iceId: "vik-1" }),
      );
      expect(r.ok).toBe(true);
      return optionIds(s).sort();
    };
    expect(offered(false)).toEqual(["decline", "swap:iw-1"]);
    expect(offered(true)).toEqual(["decline", "swap:eli-1", "swap:iw-1"]);
  });

  /** Cordyceps's swap in a run on HQ, which only Viktor 1.0 protects. */
  function cordycepsOnHq(others: (s: GameState) => void): GameState {
    const s = runOn(createInitialState(), "hq", []);
    putCard(s, "viktor-1-0", "server:hq:ice", { id: "vik-1" });
    others(s);
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      fx.do({ kind: "may_swap_protecting_attacked_ice_with_other_installed" }),
    );
    expect(r.ok).toBe(true);
    return s;
  }

  it("Cordyceps asks nothing when the ice protecting the server is the only installed ice", () => {
    expect(cordycepsOnHq(() => {}).pendingChoice ?? null).toBeNull();
  });

  it("Cordyceps offers the protecting ice when another ice is installed", () => {
    const s = cordycepsOnHq((t) => {
      putCard(t, "ice-wall", "server:rd:ice", { id: "iw-1" });
    });
    expect(optionIds(s)).toEqual(["decline", "swap-protecting:vik-1"]);
  });

  it("Cordyceps asks nothing when the only other ice is on Awakening Center and the Runner cannot see the protecting ice is a bioroid", () => {
    const withHosted = (rezzed: boolean) =>
      cordycepsOnHq((t) => {
        putCard(t, "awakening-center", "server:rd:root", { id: "ac-1" });
        rez(t, "ac-1");
        rez(t, installCorpOnHost(t, "eli-1-0", "ac-1").id);
        if (rezzed) rez(t, "vik-1");
      });
    expect(withHosted(false).pendingChoice ?? null).toBeNull();
    expect(optionIds(withHosted(true))).toEqual([
      "decline",
      "swap-protecting:vik-1",
    ]);
  });
});

describe("Thimblerig's may-swap with another installed ice (CR 8.8.2, 10.2.2a)", () => {
  it("as the only installed ice, asks nothing: there is no swap to decline", () => {
    const s = createInitialState();
    putCard(s, "thimblerig", "server:hq:ice", { id: "th-1" });
    rez(s, "th-1");
    evalEffect(
      { state: s, sourceId: "th-1" },
      fx.do({ kind: "may_swap_ice_with_other_installed" }),
    );
    expect(s.pendingChoice ?? null).toBeNull();
  });

  it("with another unrezzed ice, offers a decline and the swap, its count hidden", () => {
    const s = createInitialState();
    putCard(s, "thimblerig", "server:hq:ice", { id: "th-1" });
    putCard(s, "ice-wall", "server:rd:ice", { id: "iw-1" });
    rez(s, "th-1");
    evalEffect(
      { state: s, sourceId: "th-1" },
      fx.do({ kind: "may_swap_ice_with_other_installed" }),
    );
    expect(optionIds(s)).toHaveLength(2);
    expect(optionIds(s)).toContain("swap-ice:iw-1");
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
  });
});

describe("Metamorph's swap of 2 installed non-ice cards names them as the Corp sees them (CR 1.21.2a)", () => {
  it("names two unrezzed root cards by title", () => {
    const s = createInitialState();
    newRemote(s, "remote-1");
    putCard(s, "pad-campaign", "server:remote-1:root", { id: "pad-1" });
    newRemote(s, "remote-2");
    putCard(s, "hostile-takeover", "server:remote-2:root", { id: "ht-1" });
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({ kind: "swap_2_non_ice" }),
    );
    expect(labelOf(s, "swap:pad-1:ht-1")).toBe(
      "Swap PAD Campaign and Hostile Takeover",
    );
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
  });
});

describe("Aghora's swap with a deva names the grip card as the Runner sees it (CR 4.3.2)", () => {
  it("labels the option with the deva's title", () => {
    const s = createInitialState();
    putCard(s, "aghora", "runner:installed", { id: "ag-1" });
    putCard(s, "vamadeva", "runner:grip", { id: "va-1" });
    evalEffect(
      { state: s, sourceId: "ag-1" },
      fx.do({ kind: "swap_with_grip_subtype", subtype: "deva" }),
    );
    expect(labelOf(s, "swap:va-1")).toBe("Swap with Vamadeva");
  });
});
