/**
 * Installs from HQ (slice 5b of the CR audit's area 5) go through the one
 * Corp install procedure, `installCorpCard` (CR 8.5.16), by the
 * `install_corp_card` kind: the Corp picks the card (CR 1.15.2), declares
 * the destination among those the text allows, an existing server, a
 * central root or a new remote (CR 8.5.2a, 8.5.16b), trashes like cards
 * (CR 8.5.6, 8.5.16c) and pays the cost through the procedure (8.5.16d).
 *
 * Each test plays a card's own effect kind, as its card JSON names it, and
 * cites the 8.5 subrule it follows. Option ids: `choose-card:<id>` picks a
 * card, `choose-cards-done` picks none, `install-dest:<server>` declares a
 * destination (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { openPendingChoose } from "../../../src/state/triggers/pendingChoice.js";
import { likeCardsAtDestination } from "../../../src/state/install/installCorp.js";
import { installCorp } from "../../../src/actions/installCorp.js";
import { eventsOf } from "../../helpers/events.js";
import { putCard } from "../../helpers/setup.js";
import {
  clearCorpHand,
  corpTurn,
  fresh,
  installIce,
  installRoot,
  installRunner,
  must,
  optionIds,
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

function play(s: GameState, defId: string, id: string): GameState {
  toHand(s, "corp", defId, id);
  return must(s, { type: "play_operation", cardId: id });
}

/**
 * The Corp looks at the top `n` cards of R&D, as Epiphany Analytica and
 * Poétrï Luxury Brands do before they install one of them (CR 1.21.6).
 */
function lookAtTopOfRd(s: GameState, n: number): void {
  // Evaluated outside an action: while the look is open its cards are in
  // no zone list, a known problem of the look (area 13), and the action
  // that answers it puts them back.
  const r = evalEffect(
    { state: s, sourceId: s.corp.identityId },
    fx({ kind: "look_top_n_rd_may_install_one", n }),
  );
  expect(r.ok).toBe(true);
}

/** An agenda in the Corp's score area. */
function scored(s: GameState, defId: string, id: string): void {
  putCard(s, defId, "corp:score", { id });
}

function choose(s: GameState, optionId: string): GameState {
  return must(s, { type: "choose_option", optionId });
}

describe("installs from HQ offer every destination the CR allows (CR 8.5.2a, 8.5.16b)", () => {
  it("Advanced Assembly Lines can install into an existing server: ice protecting a remote that is already there (CR 8.5.2a, 8.5.2d)", () => {
    let s = corpPlays(5);
    installRoot(s, "pad-campaign", "pad", false);
    const remote = serverOf(s, "pad");
    toHand(s, "corp", "ice-wall", "iw");
    installRoot(s, "advanced-assembly-lines", "aal");
    s = resolve(
      s,
      "aal",
      fx({
        kind: "install_corp_card",
        required: true,
        cardTypes: ["asset", "ice", "upgrade"],
      }),
    );
    // "Install a non-agenda card", and Ice Wall is the only one. The pick
    // is still asked, since how many HQ cards qualify is hidden
    // (CR 10.2.2a); it is required, so there is no "None".
    expect(optionIds(s)).toEqual(["choose-card:iw"]);
    s = choose(s, "choose-card:iw");
    expect(optionIds(s)).toEqual(
      expect.arrayContaining([
        `install-dest:${NEW}`,
        `install-dest:${remote}`,
        "install-dest:hq",
        "install-dest:rd",
        "install-dest:archives",
      ]),
    );
    s = choose(s, `install-dest:${remote}`);
    expect(s.servers[remote]!.ice).toEqual(["iw"]);
    expect(s.cards.iw!.zone).toBe(`server:${remote}:ice`);
    expect(s.cards.iw!.faceup).toBe(false);
  });

  it("Advanced Assembly Lines offers no agenda: 'a non-agenda card' (CR 1.2.1)", () => {
    let s = corpPlays(5);
    toHand(s, "corp", "hostile-takeover", "ht");
    toHand(s, "corp", "pad-campaign", "pad");
    installRoot(s, "advanced-assembly-lines", "aal");
    s = resolve(
      s,
      "aal",
      fx({
        kind: "install_corp_card",
        required: true,
        cardTypes: ["asset", "ice", "upgrade"],
      }),
    );
    // One card can be picked, so it is installed without a pick.
    const ids = optionIds(s);
    expect(ids).not.toContain("choose-card:ht");
  });

  it("an upgrade from HQ may go in a central root: Greasing the Palm installs Mumbad City Grid in HQ (CR 8.5.2c)", () => {
    let s = corpPlays(5);
    toHand(s, "corp", "mumbad-city-grid", "mcg");
    s = play(s, "greasing-the-palm", "gtp");
    s = choose(s, "choose-card:mcg");
    expect(optionIds(s)).toContain("install-dest:hq");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.root).toContain("mcg");
    // Play cost 3¢, gain 5¢, and an upgrade costs nothing to install
    // (CR 8.5.11a).
    expect(s.corp.credits).toBe(5 - 3 + 5);
  });

  it("Key Performance Indicators can install ice protecting a new remote, ignoring all costs (CR 8.5.2a, 1.16.5c)", () => {
    let s = corpPlays(0);
    installIce(s, "ice-wall", "iw-0", "hq");
    toHand(s, "corp", "enigma", "en");
    s = resolve(
      s,
      "hq",
      fx({
        kind: "install_corp_card",
        cardTypes: ["ice"],
        ignoreAllCosts: true,
        required: true,
      }),
    );
    // One ice in HQ is still asked (CR 10.2.2a).
    s = choose(s, "choose-card:en");
    expect(optionIds(s)).toContain(`install-dest:${NEW}`);
    const before = new Set(Object.keys(s.servers));
    s = choose(s, `install-dest:${NEW}`);
    const created = Object.keys(s.servers).filter((id) => !before.has(id));
    expect(created).toHaveLength(1);
    expect(s.servers[created[0] as ServerId]!.ice).toEqual(["en"]);
    expect(s.corp.credits).toBe(0);
  });

  it("Peer Review can install in the root of an existing remote server, not only a new one (CR 8.5.2a, 8.5.2b)", () => {
    let s = corpPlays(5);
    installRoot(s, "mumbad-city-grid", "up", false);
    const remote = serverOf(s, "up");
    toHand(s, "corp", "pad-campaign", "pad");
    toHand(s, "corp", "ice-wall", "iw");
    s = play(s, "peer-review", "pr");
    // Keep one card hidden; the rest of HQ is revealed.
    if (optionIds(s).includes("choose-card:iw"))
      s = choose(s, "choose-card:iw");
    // "In the root of a remote server": the ice is not offered.
    expect(optionIds(s)).not.toContain("choose-card:iw");
    s = choose(s, "choose-card:pad");
    // PAD Campaign is revealed, but Mumbad City Grid is facedown, so the
    // Corp is asked what to trash first: an asset going there must trash an
    // asset, not an upgrade, and the steps may not show which it is
    // (CR 8.5.6a, 10.2.2a).
    expect(optionIds(s)).toEqual(
      expect.arrayContaining([
        `install-dest:${NEW}`,
        `install-dest-trash:${remote}`,
      ]),
    );
    expect(optionIds(s)).not.toContain("install-dest:hq");
    s = choose(s, `install-dest-trash:${remote}`);
    expect(optionIds(s)).toEqual(["choose-card:up", "choose-cards-done"]);
    s = choose(s, "choose-cards-done");
    expect(s.servers[remote]!.root).toEqual(["up", "pad"]);
  });

  it("Epiphany Analytica can install a card from the top of R&D into an existing server; it never passes through HQ (CR 8.5.2a, 1.21.6)", () => {
    let s = corpPlays(5);
    installRoot(s, "pad-campaign", "pad", false);
    const remote = serverOf(s, "pad");
    stackRd(s, [
      ["ice-wall", "rd-iw"],
      ["hostile-takeover", "rd-ht"],
    ]);
    lookAtTopOfRd(s, 2);
    s = choose(s, "rd-look-install:rd-iw");
    // It waits in the play area while the Corp picks a server (CR 8.5.16a).
    expect(s.cards["rd-iw"]!.zone).toBe("corp:play-area");
    expect(s.corp.hand).not.toContain("rd-iw");
    s = choose(s, `install-dest:${remote}`);
    expect(s.servers[remote]!.ice).toEqual(["rd-iw"]);
    expect(s.corp.deck[0]).toBe("rd-ht");
  });

  it("Poétrï Luxury Brands installs a card from R&D paying its cost once (CR 8.5.16d)", () => {
    let s = corpPlays(5);
    installIce(s, "ice-wall", "iw-0", "hq");
    stackRd(s, [["enigma", "rd-en"]]);
    lookAtTopOfRd(s, 1);
    s = choose(s, "rd-look-install:rd-en");
    s = choose(s, "install-dest:hq");
    // One ice already protects HQ: the cost is 1¢, paid once.
    expect(s.corp.credits).toBe(4);
    expect(s.servers.hq.ice).toEqual(["rd-en", "iw-0"]);
  });
});

describe("like cards and ice already there may be trashed first (CR 8.5.6, 8.5.16c)", () => {
  it("Mercia B4LL4RD's ice may trash ice already protecting the server, then Mercia moves to that root, paying 1¢ less (CR 8.5.6b, 8.5.11a)", () => {
    let s = corpPlays(1);
    installRoot(s, "mercia-b4ll4rd", "mercia");
    installRoot(s, "pad-campaign", "pad", false);
    const remote = serverOf(s, "pad");
    installIce(s, "ice-wall", "old-1", remote, false);
    installIce(s, "ice-wall", "old-2", remote, false);
    toHand(s, "corp", "enigma", "en");
    s = resolve(
      s,
      "mercia",
      fx({
        kind: "install_corp_card",
        cardTypes: ["ice"],
        discount: 1,
        thenMoveSourceToServerRoot: true,
      }),
    );
    s = choose(s, "choose-card:en");
    // With both old ice the cost is 2 − 1 = 1¢; trashing first is offered too.
    expect(optionIds(s)).toContain(`install-dest-trash:${remote}`);
    s = choose(s, `install-dest-trash:${remote}`);
    s = choose(s, "choose-card:old-1");
    s = choose(s, "choose-card:old-2");
    expect(s.cards["old-1"]!.zone).toBe("corp:archives");
    expect(s.cards["old-2"]!.zone).toBe("corp:archives");
    expect(s.servers[remote]!.ice).toEqual(["en"]);
    // No ice left: 0 − 1 is 0¢.
    expect(s.corp.credits).toBe(1);
    expect(s.cards.mercia!.zone).toBe(`server:${remote}:root`);
  });

  it("Vaporframe Fabricator, trashed, installs anywhere but the root of its own server: ice protecting it is allowed (CR 1.2.1)", () => {
    let s = corpPlays(0);
    installRoot(s, "vaporframe-fabricator", "vf");
    const here = serverOf(s, "vf");
    toHand(s, "corp", "pad-campaign", "pad");
    toHand(s, "corp", "ice-wall", "iw");
    s.turn.onTrashSourceServerId = here;
    s = resolve(
      s,
      "vf",
      fx({ kind: "may_install_from_hq_ignore_costs_exclude_source_server" }),
    );
    s = choose(s, "choose-card:iw");
    // Ice protects a server; it is not in its root (CR 8.5.2a).
    expect(optionIds(s)).toContain(`install-dest:${here}`);
    s = choose(s, `install-dest:${here}`);
    expect(s.servers[here]!.ice).toEqual(["iw"]);
    expect(s.cards.iw!.faceup).toBe(false);

    let t = corpPlays(0);
    installRoot(t, "vaporframe-fabricator", "vf");
    const own = serverOf(t, "vf");
    toHand(t, "corp", "mumbad-city-grid", "up");
    t.turn.onTrashSourceServerId = own;
    t = resolve(
      t,
      "vf",
      fx({ kind: "may_install_from_hq_ignore_costs_exclude_source_server" }),
    );
    t = choose(t, "choose-card:up");
    // An upgrade may go in a central root or a new remote, never the root
    // of Vaporframe Fabricator's own server.
    expect(optionIds(t)).toContain("install-dest:hq");
    expect(optionIds(t)).not.toContain(`install-dest:${own}`);
    expect(optionIds(t)).not.toContain(`install-dest-trash:${own}`);
  });

  it("an asset installed in a root with an asset trashes the old one: Vaporframe Fabricator's click never leaves two assets in one root (CR 8.5.6a)", () => {
    let s = corpPlays(0);
    installRoot(s, "vaporframe-fabricator", "vf");
    installRoot(s, "pad-campaign", "old", false);
    const remote = serverOf(s, "old");
    toHand(s, "corp", "adonis-campaign", "adonis");
    s = resolve(s, "vf", fx({ kind: "may_install_from_hq_ignore_costs" }));
    s = choose(s, "choose-card:adonis");
    // The new asset is hidden, so the root is offered only as "choose what
    // to trash there first", and the old asset is a card it must pick
    // (CR 8.5.6a, 10.2.2a).
    s = choose(s, `install-dest-trash:${remote}`);
    expect(optionIds(s)).toEqual(["choose-card:old"]);
    s = choose(s, "choose-card:old");
    expect(s.servers[remote]!.root).toEqual(["adonis"]);
    expect(s.cards.old!.zone).toBe("corp:archives");
    // Installed facedown, not faceup (CR 8.5.2, 1.21.3).
    expect(s.cards.adonis!.faceup).toBe(false);
  });

  it("a region already in the root must be trashed with the like cards, before the cost is paid (CR 8.5.6a, 8.5.16c)", () => {
    const s = corpPlays(5);
    installRoot(s, "mumbad-city-grid", "old-region", false);
    const remote = serverOf(s, "old-region");
    toHand(s, "corp", "breaker-bay-grid", "new-region");
    expect(likeCardsAtDestination(s, "new-region", remote).must).toEqual([
      "old-region",
    ]);
    eventsOf(s);
    const r = installCorp(s, "new-region", {
      kind: "remote_root",
      serverId: remote,
    });
    expect(r.ok).toBe(true);
    const kinds = eventsOf(s)
      .filter((e) => e.kind === "trash_card" || e.kind === "install_card")
      .map((e) => e.kind);
    expect(kinds).toEqual(["trash_card", "install_card"]);
    expect(s.servers[remote]!.root).toEqual(["new-region"]);
  });

  it("an install that could not be paid once the chosen cards are trashed trashes nothing (CR 1.16.1, 8.5.16c)", () => {
    const s = corpPlays(0);
    installRoot(s, "cybersand-harvester", "cyber");
    s.cards.cyber!.hostedCredits = 1;
    const remote = serverOf(s, "cyber");
    installRunner(s, "diwan", "diwan");
    s.cards.diwan!.chosenServerId = remote;
    toHand(s, "corp", "mumbad-city-grid", "up");
    // Diwan's 1¢ is payable from Cybersand Harvester's credit, which is
    // gone once Cybersand Harvester is trashed.
    const r = installCorp(
      s,
      "up",
      { kind: "remote_root", serverId: remote },
      { trashFirstIds: ["cyber"] },
    );
    expect(r.ok).toBe(false);
    expect(s.cards.cyber!.zone).toBe(`server:${remote}:root`);
    expect(s.corp.hand).toContain("up");
  });
});

describe("Mitosis installs up to 2 chosen cards, each in a new remote (CR 1.15.2, 8.5.2a)", () => {
  function mitosis(picks: string[]): GameState {
    let s = corpPlays(10);
    installRoot(s, "pad-campaign", "pad-0", false);
    toHand(s, "corp", "pad-campaign", "pad-1");
    toHand(s, "corp", "hostile-takeover", "ht");
    toHand(s, "corp", "ice-wall", "iw");
    s = play(s, "mitosis", "mi");
    for (const id of picks) {
      // Only new remotes are offered; that one place is still asked while
      // the card is hidden (CR 10.2.2a).
      s = choose(s, `choose-card:${id}`);
      s = choose(s, `install-dest:${NEW}`);
    }
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    return s;
  }

  it("Mitosis can install none, one or two chosen cards", () => {
    expect(mitosis([]).corp.hand).toEqual(["pad-1", "ht", "iw"]);
    const one = mitosis(["iw"]);
    expect(one.corp.hand).toEqual(["pad-1", "ht"]);
    expect(one.cards.iw!.advancementCounters).toBe(2);
    const two = mitosis(["ht", "iw"]);
    expect(two.corp.hand).toEqual(["pad-1"]);
    expect(serverOf(two, "ht")).not.toBe(serverOf(two, "iw"));
    expect(serverOf(two, "ht")).not.toBe(serverOf(two, "pad-0"));
    expect(two.cards.ht!.advancementCounters).toBe(2);
    expect(two.turn.cannotScoreOrRezCardIds).toEqual(["ht", "iw"]);
  });
});

describe("the text's limits on the install", () => {
  it("A Teia installs in the root of or protecting another remote server, new or existing, never the first one (CR 1.2.1, 8.5.2a)", () => {
    let s = corpPlays(0);
    setIdentity(s, "corp", "a-teia-ip-recovery");
    installRoot(s, "pad-campaign", "first", false);
    installRoot(s, "mumbad-city-grid", "other", false);
    const first = serverOf(s, "first");
    const other = serverOf(s, "other");
    toHand(s, "corp", "ice-wall", "iw");
    s.turn.triggerRemoteInstallServerId = first;
    s = resolve(
      s,
      s.corp.identityId,
      fx({
        kind: "may_install_from_hq_on_other_remote_ignore_costs",
        cannotScoreInstalledCardThisTurn: true,
      }),
    );
    // "Limit 2 remote servers" leaves no new remote, the first remote is
    // excluded and HQ is no remote: the other remote is the one place. It
    // is still asked while the ice is hidden (CR 10.2.2a).
    s = choose(s, "choose-card:iw");
    expect(optionIds(s)).toEqual([`install-dest:${other}`]);
    s = choose(s, `install-dest:${other}`);
    expect(s.pendingChoice).toBeNull();
    expect(s.servers[other]!.ice).toEqual(["iw"]);
    expect(s.servers[first]!.ice).toEqual([]);
    expect(s.turn.cannotScoreCardIds).toEqual(["iw"]);
  });

  it("Warm Reception's card cannot be scored this turn, and can be rezzed (CR 1.2.1)", () => {
    let s = corpPlays(10);
    installRoot(s, "warm-reception", "wr");
    toHand(s, "corp", "adonis-campaign", "adonis");
    s = resolve(
      s,
      "wr",
      fx({ kind: "install_corp_card", cannotScoreThisTurn: true }),
    );
    s = choose(s, "choose-card:adonis");
    s = choose(s, `install-dest:${NEW}`);
    expect(s.turn.cannotScoreCardIds).toEqual(["adonis"]);
    expect(s.turn.cannotScoreOrRezCardIds).not.toContain("adonis");
  });

  it("Greasing the Palm may remove 1 tag to place 1 advancement counter on the card it installed", () => {
    let s = corpPlays(3);
    s.runner.tags = 1;
    toHand(s, "corp", "pad-campaign", "pad");
    s = play(s, "greasing-the-palm", "gtp");
    // A new remote is the only place for the asset.
    s = choose(s, "choose-card:pad");
    s = choose(s, `install-dest:${NEW}`);
    s = choose(s, "tag-advance");
    expect(s.runner.tags).toBe(0);
    expect(s.cards.pad!.advancementCounters).toBe(1);
  });

  it("New Construction installs in the root of a new server and may install nothing (CR 8.5.2a, 1.2.1)", () => {
    let s = corpPlays(0);
    installRoot(s, "pad-campaign", "pad-0", false);
    toHand(s, "corp", "adonis-campaign", "adonis");
    toHand(s, "corp", "ice-wall", "iw");
    installRoot(s, "new-construction", "nc");
    s = resolve(s, "nc", fx({ kind: "install_from_hq_new_remote" }));
    // "In the root": no ice; "may": None is offered.
    expect(optionIds(s)).not.toContain("choose-card:iw");
    expect(optionIds(s)).toContain("choose-cards-done");
    const before = Object.keys(s.servers).length;
    s = choose(s, "choose-card:adonis");
    s = choose(s, `install-dest:${NEW}`);
    expect(Object.keys(s.servers).length).toBe(before + 1);
    expect(serverOf(s, "adonis")).not.toBe(serverOf(s, "pad-0"));
  });

  it("New Construction's rez ignores all costs: no agenda is forfeited for Ibrahim Salem (CR 1.16.5c)", () => {
    let s = corpPlays(0);
    installRoot(s, "new-construction", "nc");
    s.cards.nc!.advancementCounters = 5;
    scored(s, "hostile-takeover", "ht");
    toHand(s, "corp", "ibrahim-salem", "ib");
    s = resolve(s, "nc", fx({ kind: "install_from_hq_new_remote" }));
    s = choose(s, "choose-card:ib");
    s = choose(s, `install-dest:${NEW}`);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards.ib!.rezzed).toBe(true);
    expect(s.corp.scoreArea).toEqual(["ht"]);
  });

  it("Secure and Protect installs the ice it found protecting a central server, paying 3¢ less (CR 8.5.11a, 1.16.2)", () => {
    let s = corpPlays(1);
    installRoot(s, "pad-campaign", "pad", false);
    const remote = serverOf(s, "pad");
    installIce(s, "ice-wall", "iw-0", "rd", false);
    stackRd(s, [["enigma", "rd-en"]]);
    s = play(s, "secure-and-protect", "sap");
    while (
      optionIds(s).some((id) => id.includes("rd-en")) &&
      !optionIds(s).some((id) => id.startsWith("install-dest"))
    ) {
      s = choose(
        s,
        optionIds(s).find((id) => id.includes("rd-en"))!,
      );
    }
    expect(optionIds(s)).not.toContain(`install-dest:${remote}`);
    expect(optionIds(s)).not.toContain(`install-dest:${NEW}`);
    s = choose(s, "install-dest:rd");
    expect(s.servers.rd.ice).toEqual(["rd-en", "iw-0"]);
    expect(s.corp.credits).toBe(0);
  });

  it("Off the Books installs the card it found ignoring all costs, or adds it to HQ; it is never in HQ first (CR 8.5.16, 1.21.6)", () => {
    let s = corpPlays(0);
    installIce(s, "ice-wall", "iw-0", "hq");
    stackRd(s, [["enigma", "rd-en"]]);
    scored(s, "off-the-books", "otb");
    s = resolve(
      s,
      "otb",
      fx({ kind: "search_rd_reveal_pick_install_or_hq", cardId: "rd-en" }),
    );
    expect(s.corp.hand).not.toContain("rd-en");
    s = choose(s, "install-found");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["rd-en", "iw-0"]);
    expect(s.corp.credits).toBe(0);
    let t = corpPlays(0);
    stackRd(t, [["enigma", "rd-en"]]);
    scored(t, "off-the-books", "otb");
    t = resolve(
      t,
      "otb",
      fx({ kind: "search_rd_reveal_pick_install_or_hq", cardId: "rd-en" }),
    );
    t = choose(t, "leave-in-hq");
    expect(t.corp.hand).toEqual(["rd-en"]);
  });

  it("Mumbad City Hall installs the alliance card it found, paying its cost, the Corp choosing the server (CR 8.5.2a)", () => {
    let s = corpPlays(5);
    installRoot(s, "mumbad-city-hall", "mch");
    const remote = serverOf(s, "mch");
    stackRd(s, [["museum-of-history", "rd-moh"]]);
    s = resolve(
      s,
      "mch",
      fx({ kind: "search_alliance_play_or_install", cardIds: ["rd-moh"] }),
    );
    expect(s.corp.hand).not.toContain("rd-moh");
    // Mumbad City Hall's own server is offered too: installing there
    // trashes Mumbad City Hall, one asset per root (CR 8.5.6a).
    expect(optionIds(s)).toEqual([
      `install-dest:${NEW}`,
      `install-dest:${remote}`,
    ]);
    s = choose(s, `install-dest:${NEW}`);
    expect(serverOf(s, "rd-moh")).not.toBe(remote);
    expect(s.cards["rd-moh"]!.faceup).toBe(false);
  });

  it("Synapse Global reveals the card and installs it facedown (CR 1.21.3, 8.5.2)", () => {
    let s = corpPlays(0);
    setIdentity(s, "corp", "synapse-global-faster-than-thought");
    toHand(s, "corp", "adonis-campaign", "adonis");
    // "reveal it": the card data says so (paired cut B1).
    s = resolve(
      s,
      s.corp.identityId,
      fx({ kind: "may_install_from_hq_ignore_costs", reveal: true }),
    );
    // A new remote is the only place for the asset.
    s = choose(s, "choose-card:adonis");
    s = choose(s, `install-dest:${NEW}`);
    expect(s.cards.adonis!.faceup).toBe(false);
    expect(serverOf(s, "adonis")).toMatch(/^remote-/);
    expect(
      (s.reveals ?? []).some((r) =>
        r.cards.some((c) => c.defId === "adonis-campaign"),
      ),
    ).toBe(true);
  });

  it("Successful Field Test installs any number of cards from HQ, one at a time, ignoring all costs", () => {
    let s = corpPlays(0);
    toHand(s, "corp", "ice-wall", "iw-1");
    toHand(s, "corp", "ice-wall", "iw-2");
    toHand(s, "corp", "ice-wall", "iw-3");
    scored(s, "successful-field-test", "sft");
    s = resolve(
      s,
      "sft",
      fx({ kind: "install_any_number_from_hq_ignore_costs" }),
    );
    s = choose(s, "choose-card:iw-1");
    s = choose(s, "install-dest:hq");
    s = choose(s, "choose-card:iw-2");
    s = choose(s, "install-dest:hq");
    s = choose(s, "choose-cards-done");
    expect(s.servers.hq.ice).toEqual(["iw-2", "iw-1"]);
    expect(s.corp.hand).toEqual(["iw-3"]);
    expect(s.corp.credits).toBe(0);
  });
});

describe("costs: Diwan's additional cost and BANGUN's faceup agendas", () => {
  function withDiwanOn(s: GameState, server: ServerId): void {
    installRunner(s, "diwan", "diwan");
    s.cards.diwan!.chosenServerId = server;
  }

  it("ignoring the install cost keeps Diwan's additional cost; ignoring all costs drops it (CR 1.16.5a, 1.16.5c)", () => {
    let s = corpPlays(1);
    installIce(s, "minelayer", "ml", "hq");
    withDiwanOn(s, "hq");
    toHand(s, "corp", "ice-wall", "iw");
    s = resolve(
      s,
      "ml",
      fx({
        kind: "may_install_ice_from_hq_protecting_this_server_ignore_costs",
      }),
    );
    s = choose(s, "choose-card:iw");
    if (s.pendingChoice) s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice[0]).toBe("iw");
    expect(s.corp.credits).toBe(0);

    let t = corpPlays(0);
    withDiwanOn(t, "hq");
    toHand(t, "corp", "ice-wall", "iw");
    t = resolve(
      t,
      "hq",
      fx({
        kind: "install_corp_card",
        cardTypes: ["ice"],
        ignoreAllCosts: true,
        required: true,
      }),
    );
    t = choose(t, "choose-card:iw");
    t = choose(t, "install-dest:hq");
    expect(t.servers.hq.ice).toEqual(["iw"]);
    expect(t.corp.credits).toBe(0);
  });

  it("paying 1¢ less lowers the install cost, not Diwan's additional cost (CR 1.16.2b)", () => {
    let s = corpPlays(1);
    installRoot(s, "pad-campaign", "pad", false);
    const remote = serverOf(s, "pad");
    installRoot(s, "mercia-b4ll4rd", "mercia");
    withDiwanOn(s, remote);
    toHand(s, "corp", "ice-wall", "iw");
    s = resolve(
      s,
      "mercia",
      fx({
        kind: "install_corp_card",
        cardTypes: ["ice"],
        discount: 1,
        thenMoveSourceToServerRoot: true,
      }),
    );
    s = choose(s, "choose-card:iw");
    s = choose(s, `install-dest:${remote}`);
    // No ice there: install cost 0, less 1 is 0; Diwan's 1¢ is still paid.
    expect(s.servers[remote]!.ice).toEqual(["iw"]);
    expect(s.corp.credits).toBe(0);
  });

  it("an install an effect directs does not force Diwan's additional cost: the Corp may decline when every server it may use is taxed (CR 1.16.4c)", () => {
    // Minelayer: only the server it protects, where Diwan's 1¢ applies.
    let s = corpPlays(5);
    installIce(s, "minelayer", "ml", "hq");
    withDiwanOn(s, "hq");
    toHand(s, "corp", "ice-wall", "iw");
    s = resolve(
      s,
      "ml",
      fx({
        kind: "may_install_ice_from_hq_protecting_this_server_ignore_costs",
      }),
    );
    s = choose(s, "choose-card:iw");
    // HQ, or HQ with Minelayer trashed first (CR 8.5.6b), or no install.
    expect(optionIds(s)).toEqual([
      "install-dest:hq",
      "install-dest-trash:hq",
      "install-decline-additional-cost",
    ]);
    s = choose(s, "install-decline-additional-cost");
    expect(s.corp.hand).toEqual(["iw"]);
    expect(s.corp.credits).toBe(5);

    // Advanced Assembly Lines may use a new remote, which has no
    // additional cost: its install cannot be declined.
    let t = corpPlays(5);
    withDiwanOn(t, "hq");
    toHand(t, "corp", "ice-wall", "iw");
    installRoot(t, "advanced-assembly-lines", "aal");
    t = resolve(
      t,
      "aal",
      fx({
        kind: "install_corp_card",
        required: true,
        cardTypes: ["asset", "ice", "upgrade"],
      }),
    );
    t = choose(t, "choose-card:iw");
    expect(optionIds(t)).toContain("install-dest:hq");
    expect(optionIds(t)).not.toContain("install-decline-additional-cost");
  });

  it("BANGUN: the Corp may install an agenda faceup or facedown, and the install action is facedown unless it says faceup (CR 1.2.1, 8.5.2)", () => {
    const s = corpPlays(5);
    setIdentity(s, "corp", "bangun-when-disaster-strikes");
    toHand(s, "corp", "hostile-takeover", "ht");
    const offers = legalActions(s).filter(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === "ht" &&
        a.destination.kind === "new_remote",
    );
    expect(
      offers.map((a) => Boolean((a as { faceup?: boolean }).faceup)),
    ).toEqual([false, true]);
    const down = must(s, offers[0]!);
    expect(down.cards.ht!.faceup).toBe(false);
    const up = must(s, offers[1]!);
    expect(up.cards.ht!.faceup).toBe(true);
    expect(up.cards.ht!.faceupInstalledInactive).toBe(true);
  });

  it("without BANGUN an agenda cannot be installed faceup by choice (CR 8.5.2)", () => {
    const s = corpPlays(5);
    toHand(s, "corp", "hostile-takeover", "ht");
    const r = installCorp(s, "ht", { kind: "new_remote" }, { faceup: true });
    expect(r.ok).toBe(false);
  });
});

function fx(action: Record<string, unknown>): Effect {
  return { op: "do", action } as Effect;
}
