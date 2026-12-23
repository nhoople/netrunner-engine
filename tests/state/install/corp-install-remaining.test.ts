/**
 * The remaining Corp installs (slice 5c of the CR audit's area 5) go
 * through the one Corp install procedure, `installCorpCard` (CR 8.5.16), by
 * the `install_corp_card` kind: installs from HQ that were still written
 * inline, and installs from Archives, R&D and the Runner's score area. The
 * Corp declares the destination among those the text allows (CR 8.5.2a,
 * 8.5.16b), like cards are trashed first (CR 8.5.6, 8.5.16c), and the cost
 * is paid through the procedure (CR 8.5.16d).
 *
 * Each test plays a card's own effect kind, as its card JSON names it, and
 * cites the subrule it follows. Option ids: `choose-card:<id>` picks a
 * card, `choose-cards-done` picks no more, `install-dest:<server>` declares
 * a destination (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  applyAction,
  crDataPresent,
  evalEffect,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { openPendingChoose } from "../../../src/state/triggers/pendingChoice.js";
import { putCard } from "../../helpers/setup.js";
import { isInstalled } from "../../../src/state/uninstallAndPosition/uninstall.js";
import { withCorpCardsInstalledOnThem } from "../../../src/state/hostingAndTrash/host.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  clearCorpHand,
  corpTurn,
  fresh,
  installIce,
  installRoot,
  must,
  optionIds,
  paidAbility,
  serverOf,
  setIdentity,
  stackRd,
  toHand,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

function fx(action: Record<string, unknown>): Effect {
  return { op: "do", action } as Effect;
}

/** The Corp's turn with NBN: Making News, whose identity does nothing here. */
function corpPlays(credits = 10): GameState {
  const s = corpTurn(fresh(), credits);
  setIdentity(s, "corp", "nbn-making-news");
  clearCorpHand(s);
  return s;
}

/**
 * Resolve `effect` as `sourceId`'s instruction: a one-option choice the
 * Corp takes, so it goes through `applyAction` and its checkpoints.
 */
function resolve(s: GameState, sourceId: string, effect: Effect): GameState {
  openPendingChoose(s, {
    sourceId,
    chooser: "corp",
    options: [{ id: "resolve", label: "resolve", effect }],
  });
  return must(s, { type: "choose_option", optionId: "resolve" });
}

function choose(s: GameState, optionId: string): GameState {
  return must(s, { type: "choose_option", optionId });
}

/**
 * Resolve an R&D look as `sourceId`'s instruction, outside an action:
 * while the look is open its cards are in no zone list, a known problem of
 * the look (area 13), and the action that answers it puts them back.
 */
function lookAtRd(s: GameState, sourceId: string, effect: Effect): void {
  const r = evalEffect({ state: s, sourceId }, effect);
  expect(r.ok).toBe(true);
}

/** A card in Archives, faceup as a played or accessed card is. */
function toArchives(s: GameState, defId: string, id: string): void {
  putCard(s, defId, "corp:archives", { id }).faceup = true;
}

/** The remotes that exist now and did not in `before`. */
function newServers(before: GameState, after: GameState): ServerId[] {
  return (Object.keys(after.servers) as ServerId[]).filter(
    (id) => !before.servers[id],
  );
}

describe("installs from Archives go through the procedure (CR 8.5.16)", () => {
  it("Architect can install a card from Archives into an existing server and does not rez it (CR 8.5.2a, 8.5.16)", () => {
    let s = corpPlays(5);
    // Architect is ice: it protects R&D.
    installIce(s, "architect", "arch", "rd");
    installRoot(s, "mumbad-city-grid", "up", false);
    const remote = serverOf(s, "up");
    toArchives(s, "pad-campaign", "pad");
    s = resolve(s, "arch", fx({ kind: "install_from_hq_or_archives" }));
    // "You may": the Corp picks the card or none.
    expect(optionIds(s)).toEqual(["choose-card:pad", "choose-cards-done"]);
    s = choose(s, "choose-card:pad");
    // PAD Campaign is faceup in Archives, but Mumbad City Grid is facedown,
    // so the Corp is asked what to trash first (CR 8.5.6a, 10.2.2a).
    expect(optionIds(s)).toEqual(
      expect.arrayContaining([
        `install-dest:${NEW}`,
        `install-dest-trash:${remote}`,
      ]),
    );
    s = choose(s, `install-dest-trash:${remote}`);
    expect(optionIds(s)).toEqual(["choose-card:up", "choose-cards-done"]);
    s = choose(s, "choose-cards-done");
    expect(s.servers[remote]!.root).toEqual(["up", "pad"]);
    expect(s.cards.pad!.rezzed).toBe(false);
    expect(s.cards.pad!.faceup).toBe(false);
    expect(s.corp.discardPile).not.toContain("pad");
  });

  it("Retirement Plan's install trashes an asset already in the root (CR 8.5.6a, 8.5.16c)", () => {
    let s = corpPlays(5);
    installRoot(s, "pad-campaign", "old", false);
    const remote = serverOf(s, "old");
    toArchives(s, "adonis-campaign", "adonis");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        from: ["archives"],
        cardTypes: ["agenda", "asset", "ice"],
        required: true,
      }),
    );
    // The old asset is facedown, so the Corp is asked, and picks it itself
    // before it may stop (CR 8.5.6a, 10.2.2a).
    s = choose(s, `install-dest-trash:${remote}`);
    expect(optionIds(s)).toEqual(["choose-card:old"]);
    s = choose(s, "choose-card:old");
    expect(s.servers[remote]!.root).toEqual(["adonis"]);
    expect(s.cards.old!.zone).toBe("corp:archives");
    expect(s.cards.adonis!.faceup).toBe(false);
  });

  it("Crick installs ice from Archives paying its install cost once (CR 8.5.11, 8.5.16d)", () => {
    let s = corpPlays(5);
    installIce(s, "ice-wall", "iw", "hq");
    toArchives(s, "enigma", "en");
    const before = snapshot(s);
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        from: ["archives"],
        cardTypes: ["agenda", "asset", "ice", "upgrade"],
        required: true,
      }),
    );
    s = choose(s, "install-dest:hq");
    // One ice already protects HQ: 1¢.
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "cards.en.zone": { from: "corp:archives", to: "server:hq:ice" },
    });
    expect(s.servers.hq.ice).toEqual(["en", "iw"]);
  });

  it("Mycoweb's install from Archives ignores all costs, and its card-type field keeps it to ice (CR 1.16.5c)", () => {
    let s = corpPlays(0);
    installIce(s, "ice-wall", "iw", "hq");
    toArchives(s, "enigma", "en");
    toArchives(s, "pad-campaign", "pad");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        from: ["archives"],
        ignoreAllCosts: true,
        cardTypes: ["ice"],
      }),
    );
    expect(optionIds(s)).toContain("choose-card:en");
    expect(optionIds(s)).not.toContain("choose-card:pad");
    s = choose(s, "choose-card:en");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["en", "iw"]);
    expect(s.corp.credits).toBe(0);
  });

  it("Project Ingatan installs any card from Archives ignoring all costs (CR 1.16.5c, 8.5.2a)", () => {
    let s = corpPlays(0);
    toArchives(s, "pad-campaign", "pad");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        from: ["archives"],
        ignoreAllCosts: true,
      }),
    );
    s = choose(s, "choose-card:pad");
    const remote = serverOf(s, "pad");
    expect(s.servers[remote]!.root).toEqual(["pad"]);
    expect(s.corp.credits).toBe(0);
  });

  it("Friends in High Places installs up to 2 cards from Archives, paying each install cost (CR 8.5.11, 8.5.16d)", () => {
    let s = corpPlays(5);
    installIce(s, "ice-wall", "iw", "hq");
    toArchives(s, "enigma", "en");
    toArchives(s, "ice-wall", "iw-2");
    s = resolve(
      s,
      "hq",
      fx({ kind: "install_corp_card", from: ["archives"], count: 2 }),
    );
    s = choose(s, "choose-card:en");
    s = choose(s, "install-dest:hq");
    s = choose(s, "choose-card:iw-2");
    s = choose(s, "install-dest:hq");
    // 1¢ with one ice there, then 2¢ with two.
    expect(s.servers.hq.ice).toEqual(["iw-2", "en", "iw"]);
    expect(s.corp.credits).toBe(2);
  });

  it("Restore installs and rezzes a card from Archives paying both costs, and removes the other copies (CR 8.5.15)", () => {
    let s = corpPlays(5);
    putCard(s, "restore", "corp:play-area", { id: "res" });
    toArchives(s, "pad-campaign", "pad-1");
    toArchives(s, "pad-campaign", "pad-2");
    toArchives(s, "enigma", "en");
    s = resolve(
      s,
      "res",
      fx({
        kind: "install_corp_card",
        from: ["archives"],
        required: true,
        rez: true,
        rezPaying: true,
        thenRemoveOtherCopiesInArchives: true,
      }),
    );
    s = choose(s, "choose-card:pad-1");
    const remote = serverOf(s, "pad-1");
    expect(s.servers[remote]!.root).toEqual(["pad-1"]);
    expect(s.cards["pad-1"]!.rezzed).toBe(true);
    expect(s.cards["pad-2"]!.zone).toBe("removed-from-game");
    expect(s.cards.en!.zone).toBe("corp:archives");
    // PAD Campaign: install 0¢, rez 2¢.
    expect(s.corp.credits).toBe(3);
  });

  it("Restore may install a card it then cannot afford to rez: it stays unrezzed and is revealed (CR 8.5.13d)", () => {
    let s = corpPlays(3);
    putCard(s, "restore", "corp:play-area", { id: "res" });
    installIce(s, "ice-wall", "iw", "hq");
    toArchives(s, "enigma", "en");
    toArchives(s, "enigma", "en-2");
    const reveals = s.revealSeq ?? 0;
    s = resolve(
      s,
      "res",
      fx({
        kind: "install_corp_card",
        from: ["archives"],
        required: true,
        rez: true,
        rezPaying: true,
        thenRemoveOtherCopiesInArchives: true,
      }),
    );
    // "(Paying all costs)" has no "if able": protecting HQ is offered even
    // though its 1¢ leaves 2¢, short of Enigma's 3¢ rez cost.
    expect(optionIds(s)).toContain("install-dest:hq");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice[0]).toMatch(/^en/);
    const installed = s.servers.hq.ice[0]!;
    expect(s.cards[installed]!.rezzed).toBe(false);
    expect(s.cards[installed]!.faceup).toBe(false);
    expect(s.revealSeq ?? 0).toBe(reveals + 1);
    expect(s.corp.credits).toBe(2);
    // Then the other copy is removed from the game.
    const other = installed === "en" ? "en-2" : "en";
    expect(s.cards[other]!.zone).toBe("removed-from-game");
  });
});

describe("ice already protecting the server may be trashed first (CR 8.5.6b)", () => {
  it("a rezzed Architect is not offered for the trash, so it still counts toward the install cost (CR 8.5.6b, 1.2.1)", () => {
    let s = corpPlays(1);
    installIce(s, "architect", "arch", "hq");
    installIce(s, "ice-wall", "iw", "hq");
    toArchives(s, "enigma", "en");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        from: ["archives"],
        cardTypes: ["agenda", "asset", "ice", "upgrade"],
        required: true,
      }),
    );
    // Two ice protect HQ: 2¢, with 1¢ to pay. Trashing Ice Wall leaves
    // Architect, so 1¢.
    expect(optionIds(s)).not.toContain("install-dest:hq");
    s = choose(s, "install-dest-trash:hq");
    expect(optionIds(s)).toEqual(["choose-card:iw"]);
    s = choose(s, "choose-card:iw");
    if (optionIds(s).includes("choose-cards-done")) {
      s = choose(s, "choose-cards-done");
    }
    expect(s.servers.hq.ice).toEqual(["en", "arch"]);
    expect(s.corp.credits).toBe(0);
  });
});

describe("installs from R&D and the Runner's score area (CR 8.5.16a)", () => {
  it("Architect installs a card from the top of R&D ignoring the install cost, in an existing server, unrezzed (CR 1.16.5a, 8.5.2a)", () => {
    let s = corpPlays(0);
    // Architect is ice: it protects R&D.
    installIce(s, "architect", "arch", "rd");
    installIce(s, "ice-wall", "iw", "hq");
    stackRd(s, [
      ["hedge-fund", "rd-hf"],
      ["enigma", "rd-en"],
    ]);
    lookAtRd(
      s,
      "arch",
      fx({ kind: "look_top_n_rd_may_install_ignore_install_cost", n: 5 }),
    );
    const pickEnigma = optionIds(s).find((id) => id.endsWith(":rd-en"));
    expect(pickEnigma).toBeDefined();
    s = choose(s, pickEnigma!);
    expect(optionIds(s)).toEqual(
      expect.arrayContaining([
        "install-dest:hq",
        "install-dest:rd",
        `install-dest:${NEW}`,
      ]),
    );
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["rd-en", "iw"]);
    expect(s.cards["rd-en"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(0);
    expect(s.corp.deck).toContain("rd-hf");
  });

  it("Psychokinesis can install a looked-at card in the root of an existing remote server (CR 8.5.2a)", () => {
    let s = corpPlays(5);
    installRoot(s, "mumbad-city-grid", "up", false);
    const remote = serverOf(s, "up");
    stackRd(s, [["pad-campaign", "rd-pad"]]);
    putCard(s, "psychokinesis", "corp:play-area", { id: "pk" });
    lookAtRd(s, "pk", fx({ kind: "look_top5_may_install_remote" }));
    const pickPad = optionIds(s).find((id) => id.endsWith(":rd-pad"));
    expect(pickPad).toBeDefined();
    s = choose(s, pickPad!);
    // The card is hidden, so a root that holds a card is offered only as
    // "choose what to trash there first" (CR 10.2.2a).
    expect(optionIds(s)).toEqual(
      expect.arrayContaining([
        `install-dest:${NEW}`,
        `install-dest-trash:${remote}`,
      ]),
    );
    expect(optionIds(s)).not.toContain("install-dest:hq");
    s = choose(s, `install-dest-trash:${remote}`);
    // The upgrade may stay (CR 8.5.6a): the Corp trashes nothing.
    expect(optionIds(s)).toEqual(["choose-card:up", "choose-cards-done"]);
    s = choose(s, "choose-cards-done");
    expect(s.servers[remote]!.root).toEqual(["up", "rd-pad"]);
    expect(s.cards["rd-pad"]!.faceup).toBe(false);
  });

  it("IP Enforcement offers a new remote, and places 1 advancement counter when the Runner is still tagged (CR 8.5.2a, 8.5.16a)", () => {
    let s = corpPlays(5);
    installRoot(s, "pad-campaign", "pad", false);
    const remote = serverOf(s, "pad");
    putCard(s, "hostile-takeover", "runner:score", { id: "ht" }).faceup = true;
    s.runner.tags = 2;
    s.turn.ipEnforcementTagsRemoved = 1;
    s = resolve(s, "hq", fx({ kind: "install_from_runner_score" }));
    // The agenda is faceup in the Runner's score area, open to both
    // players (CR 10.2.3a), but PAD Campaign is facedown: the Corp is asked
    // what to trash there first, so the steps do not show that it is an
    // asset (CR 8.5.6a, 10.2.2a).
    expect(optionIds(s)).toEqual(
      expect.arrayContaining([
        `install-dest:${NEW}`,
        `install-dest-trash:${remote}`,
      ]),
    );
    expect(optionIds(s)).not.toContain(`install-dest:${remote}`);
    const before = snapshot(s);
    s = choose(s, `install-dest:${NEW}`);
    const [created] = newServers(before, s);
    expect(s.servers[created!]!.root).toEqual(["ht"]);
    expect(s.runner.scoreArea).not.toContain("ht");
    expect(s.cards.ht!.advancementCounters).toBe(1);
  });

  it("IP Enforcement leaves the agenda in the score area when no server can take it (CR 1.16.1, 8.5.2c)", () => {
    const s = corpPlays(5);
    putCard(s, "hostile-takeover", "runner:score", { id: "ht" }).faceup = true;
    const before = snapshot(s);
    // An agenda never goes in a central server's root (CR 8.5.2c): the
    // install is refused before the agenda leaves the score area.
    evalEffect(
      { state: s, sourceId: "hq" },
      fx({ kind: "install_corp_card", cardId: "ht", serverId: "hq" }),
    );
    expect(s.servers.hq.root).toEqual([]);
    expect(s.runner.scoreArea).toEqual(before.runner.scoreArea);
    expect(s.cards.ht!.zone).toBe("runner:score");
  });

  it("Calibration Testing places its advancement counter on a card in the root of the server it was in (CR 4.6.6i)", () => {
    let s = corpPlays(5);
    installRoot(s, "calibration-testing", "ct");
    const remote = serverOf(s, "ct");
    putCard(s, "project-atlas", `server:${remote}:root`, { id: "atlas" });
    s.timingKey = "corp.actionPaw";
    const ability = paidAbility(s, "ct");
    expect(ability).toBeDefined();
    s = must(s, ability!);
    if (optionIds(s).length > 0) s = choose(s, optionIds(s)[0]!);
    expect(s.cards.ct!.zone).toBe("corp:archives");
    expect(s.cards.atlas!.advancementCounters).toBe(1);
  });
});

describe("installs from HQ still written inline now use the procedure (CR 8.5.16)", () => {
  it("Mushin No Shin installs through the procedure with its counters (CR 8.5.16e, 8.5.16f)", () => {
    let s = corpPlays(5);
    toHand(s, "corp", "project-atlas", "atlas");
    toHand(s, "corp", "mushin-no-shin", "mu");
    s = must(s, { type: "play_operation", cardId: "mu" });
    // One card in HQ qualifies, and that is still asked (CR 10.2.2a).
    s = choose(s, "choose-card:atlas");
    // Its one destination is asked too while it is hidden (CR 10.2.2a).
    const played = applyAction(s, {
      type: "choose_option",
      optionId: `install-dest:${NEW}`,
    });
    if (!played.ok) throw new Error(played.error);
    s = played.state;
    const remote = serverOf(s, "atlas");
    expect(s.servers[remote]!.root).toEqual(["atlas"]);
    expect(s.cards.atlas!.advancementCounters).toBe(3);
    expect(s.cannotScoreOrRezUntilNextCorpTurnCardIds).toContain("atlas");
    expect(
      played.events.filter((e) => e.kind === "install_card").map((e) => e.card),
    ).toEqual(["atlas"]);
  });

  it("Director Haas' Pet Project installs up to 3 cards in one new server, ignoring install costs (CR 8.5.2a, 1.16.5a)", () => {
    let s = corpPlays(0);
    toHand(s, "corp", "ice-wall", "iw");
    toHand(s, "corp", "enigma", "en");
    toHand(s, "corp", "pad-campaign", "pad");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        from: ["hq", "archives"],
        count: 3,
        newRemote: true,
        oneServer: true,
        ignoreInstallCost: true,
      }),
    );
    s = choose(s, "choose-card:iw");
    // "Create a new remote server": the first card makes it, with no other
    // place to choose. That one place is still asked while the card is
    // hidden (CR 10.2.2a).
    expect(optionIds(s)).toEqual([`install-dest:${NEW}`]);
    s = choose(s, `install-dest:${NEW}`);
    const remote = serverOf(s, "iw");
    expect(s.servers[remote]!.root).toEqual([]);
    s = choose(s, "choose-card:en");
    // Every later card goes in that server (CR 8.5.2a).
    expect(optionIds(s)).not.toContain(`install-dest:${NEW}`);
    s = choose(s, `install-dest:${remote}`);
    s = choose(s, "choose-card:pad");
    s = choose(s, `install-dest:${remote}`);
    expect(s.servers[remote]!.ice).toEqual(["en", "iw"]);
    expect(s.servers[remote]!.root).toEqual(["pad"]);
    expect(s.corp.credits).toBe(0);
  });

  it("Saraswati Mnemonics installs in a remote root with 1 advancement counter, and the card cannot be scored or rezzed until the next turn (CR 8.5.2b)", () => {
    let s = corpPlays(5);
    installRoot(s, "mumbad-city-grid", "up", false);
    const remote = serverOf(s, "up");
    toHand(s, "corp", "pad-campaign", "pad");
    toHand(s, "corp", "ice-wall", "iw");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        cardTypes: ["agenda", "asset", "upgrade"],
        serverKind: "remote",
        inRoot: true,
        advancements: 1,
        cannotScoreOrRezUntilNextTurn: true,
        required: true,
      }),
    );
    // "In the root of a remote server": the ice is not offered.
    expect(optionIds(s)).not.toContain("choose-card:iw");
    if (optionIds(s).includes("choose-card:pad")) {
      s = choose(s, "choose-card:pad");
    }
    expect(optionIds(s)).not.toContain("install-dest:hq");
    // The card is hidden: the root is offered as "choose what to trash
    // there first", and the upgrade may stay (CR 8.5.6a, 10.2.2a).
    s = choose(s, `install-dest-trash:${remote}`);
    s = choose(s, "choose-cards-done");
    expect(s.servers[remote]!.root).toEqual(["up", "pad"]);
    expect(s.cards.pad!.advancementCounters).toBe(1);
    expect(s.cannotScoreOrRezUntilNextCorpTurnCardIds).toContain("pad");
  });

  it("Priority Construction installs ice protecting a remote, ignoring all costs, with 3 advancement counters (CR 1.16.5c)", () => {
    let s = corpPlays(0);
    toHand(s, "corp", "ice-wall", "iw");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        cardTypes: ["ice"],
        serverKind: "remote",
        ignoreAllCosts: true,
        advancements: 3,
        required: true,
      }),
    );
    // One card in HQ qualifies, and that is still asked (CR 10.2.2a), and
    // so is its one destination.
    s = choose(s, "choose-card:iw");
    s = choose(s, `install-dest:${NEW}`);
    const remote = serverOf(s, "iw");
    expect(s.servers[remote]!.ice).toEqual(["iw"]);
    expect(s.cards.iw!.advancementCounters).toBe(3);
    expect(s.corp.credits).toBe(0);
  });

  it("Casting Call installs an agenda faceup and hosts itself on it as a condition counter (CR 3.5.1a, 1.13.6d)", () => {
    let s = corpPlays(5);
    toHand(s, "corp", "project-atlas", "atlas");
    toHand(s, "corp", "casting-call", "cc");
    s = must(s, { type: "play_operation", cardId: "cc" });
    // One card in HQ qualifies, and that is still asked (CR 10.2.2a).
    s = choose(s, "choose-card:atlas");
    // The agenda is installed faceup, so it is open from step 8.5.16a and
    // its one destination is taken at once (CR 10.2.3a, 10.2.3b).
    expect(s.pendingChoice ?? null).toBeNull();
    const remote = serverOf(s, "atlas");
    expect(s.servers[remote]!.root).toEqual(["atlas"]);
    expect(s.cards.atlas!.faceup).toBe(true);
    expect(s.cards.cc!.zone).toBe("hosted:atlas");
    expect(s.cards.atlas!.hostedCardIds).toContain("cc");
    // A counter, not a card in that root: never accessed, rezzed or
    // exposed there.
    expect(isInstalled(s, "cc")).toBe(false);
    expect(withCorpCardsInstalledOnThem(s, s.servers[remote]!.root)).toEqual([
      "atlas",
    ]);
  });

  it("Building Blocks reveals a barrier, then installs and rezzes it ignoring all costs (CR 1.16.5c, 8.5.15)", () => {
    let s = corpPlays(0);
    installIce(s, "enigma", "old", "hq");
    toHand(s, "corp", "ice-wall", "iw");
    toHand(s, "corp", "enigma", "en");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        cardTypes: ["ice"],
        subtype: "barrier",
        reveal: true,
        ignoreAllCosts: true,
        rez: true,
        rezIgnoringAllCosts: true,
        required: true,
      }),
    );
    expect(optionIds(s)).not.toContain("choose-card:en");
    if (optionIds(s).includes("choose-card:iw")) {
      s = choose(s, "choose-card:iw");
    }
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["iw", "old"]);
    expect(s.cards.iw!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
  });

  it("Arella Salvatore installs a card from HQ ignoring all costs and places 1 advancement counter on it (CR 1.16.5c)", () => {
    let s = corpPlays(0);
    installIce(s, "ice-wall", "iw", "hq");
    toHand(s, "corp", "enigma", "en");
    s = resolve(
      s,
      "hq",
      fx({ kind: "install_corp_card", ignoreAllCosts: true, advancements: 1 }),
    );
    s = choose(s, "choose-card:en");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["en", "iw"]);
    expect(s.cards.en!.advancementCounters).toBe(1);
    expect(s.corp.credits).toBe(0);
  });

  it("Team Sponsorship installs from Archives ignoring the install cost (CR 1.16.5a)", () => {
    let s = corpPlays(0);
    installIce(s, "ice-wall", "iw", "hq");
    toArchives(s, "enigma", "en");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        from: ["hq", "archives"],
        ignoreInstallCost: true,
      }),
    );
    s = choose(s, "choose-card:en");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["en", "iw"]);
    expect(s.corp.credits).toBe(0);
  });

  it("NEXT Design installs up to 3 ice with no more than one per server, paying install costs (CR 1.2.1, 8.5.16d)", () => {
    let s = corpPlays(5);
    installIce(s, "ice-wall", "iw-0", "hq");
    toHand(s, "corp", "ice-wall", "iw-1");
    toHand(s, "corp", "enigma", "en");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        cardTypes: ["ice"],
        count: 3,
        differentServers: true,
      }),
    );
    s = choose(s, "choose-card:iw-1");
    s = choose(s, "install-dest:hq");
    // 1¢: one ice already protects HQ.
    expect(s.corp.credits).toBe(4);
    s = choose(s, "choose-card:en");
    expect(optionIds(s)).not.toContain("install-dest:hq");
    s = choose(s, "install-dest:rd");
    expect(s.servers.rd.ice).toEqual(["en"]);
  });

  it("Political Dealings reveals and installs the drawn agenda through the procedure (CR 1.21.3, 8.5.13d)", () => {
    let s = corpPlays(5);
    toHand(s, "corp", "project-atlas", "atlas");
    const reveals = s.revealSeq ?? 0;
    s = resolve(s, "hq", fx({ kind: "install_agenda", cardId: "atlas" }));
    // Revealed as it is installed (CR 1.21.3): its one destination is
    // asked first, while it is still hidden (CR 10.2.2a).
    s = choose(s, `install-dest:${NEW}`);
    const remote = serverOf(s, "atlas");
    expect(s.servers[remote]!.root).toEqual(["atlas"]);
    expect(s.cards.atlas!.faceup).toBe(false);
    expect(s.revealSeq ?? 0).toBe(reveals + 1);
  });
});
