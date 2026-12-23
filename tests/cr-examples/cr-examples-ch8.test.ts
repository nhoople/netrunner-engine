/**
 * Comprehensive Rules examples from chapter 8.
 * Each test plays that example's board.
 */
import { moveCard } from "../../src/state/zones.js";
import { replaceIdentity } from "../helpers/setup.js";
import { setZone } from "../helpers/setup.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  autoWalk,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  enterStep,
  evalEffect,
  instantiateCard,
  occurCheckpoint,
  CR,
} from "../../src/index.js";
import { fx } from "../../src/effects/ir/fx.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  maybeOpenTrashPrevent,
  triggerPendingTrashInterrupt,
} from "../../src/state/hostingAndTrash/trashPrevent.js";
import { passIdle } from "../../src/demo/passIdle.js";
import { trashCard } from "../../src/state/hostingAndTrash/trash.js";
import { identityZone } from "../rulings/rulings-helpers.js";
import { eventsOf } from "../helpers/events.js";
import { engineIdView } from "../helpers/seatView.js";
import { newRemote, putCard } from "../helpers/setup.js";
import { anyOrder } from "../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function must(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok)
    throw new Error(`${result.error} ${JSON.stringify(result.cites)}`);
  return passIdle(result.state);
}

function at(lines: string[], fragment: string): number {
  const i = lines.findIndex((line) => line.includes(fragment));
  expect(i, fragment).toBeGreaterThanOrEqual(0);
  return i;
}

function runnerTurn(state: GameState, clicks = 4, credits = 5): GameState {
  state.activeSide = "runner";
  state.timingKey = "runner.takeAction";
  state.runner.clicks = clicks;
  state.runner.credits = credits;
  return state;
}

function corpTurn(state: GameState, clicks = 3, credits = 10): GameState {
  state.activeSide = "corp";
  state.timingKey = "corp.takeAction";
  state.corp.clicks = clicks;
  state.corp.credits = credits;
  return state;
}

/** Pass open windows until pred, a choice, or a psi game. */
function passUntil(
  state: GameState,
  pred: (s: GameState) => boolean,
  max = 24,
): GameState {
  let s = state;
  for (let i = 0; i < max && !pred(s); i++) {
    if (s.pendingChoice || s.psi) break;
    const before = s.timingKey;
    const result = applyAction(s, { type: "pass_window" });
    if (!result.ok) break;
    s = passIdle(result.state);
    if (s.timingKey === before && !s.pendingChoice && !s.psi) break;
  }
  return s;
}

function remote(
  state: GameState,
  id: string,
  ice: string[] = [],
  root: string[] = [],
) {
  const serverId = id as ServerId;
  state.servers[serverId] = { id: serverId, kind: "remote", ice, root };
  return serverId;
}

describe("CR examples, chapter 8", () => {
  it("still trashes Harbinger when it turns facedown, so Wasteland gains a credit (CR 8.2.2.ex1)", () => {
    const s = createInitialState();
    const harbinger = instantiateCard("harbinger", "hb-1", "runner:installed");
    harbinger.faceup = true;
    const waste = instantiateCard("wasteland", "waste-1", "runner:installed");
    s.cards["hb-1"] = harbinger;
    s.cards["waste-1"] = waste;
    setZone(s, "runner:installed", ["hb-1", "waste-1"]);
    eventsOf(s);
    s.runner.credits = 0;
    // The example's Runner trashes their own installed card (CR 1.14.5a).
    s.pendingTrashPrevent = {
      cardId: "hb-1",
      pendingInterruptIds: ["hb-1"],
      trashExpected: true,
      by: "runner",
    };
    const turned = triggerPendingTrashInterrupt(s, "hb-1");
    expect(turned.ok).toBe(true);
    expect(s.cards["hb-1"]?.faceup).toBe(false);
    expect(s.runner.installed).toContain("hb-1");
    expect(s.runner.discardPile).not.toContain("hb-1");
    expect(s.runner.credits).toBe(1);
    // It is still a trash, recorded as one, with no move to the heap.
    expect(eventsOf(s)).toEqual([
      { kind: "trash_card", card: "hb-1", by: "runner", cause: null },
    ]);
  });

  it("does not place a District 99 counter when Sacrificial Construct prevents the trash (CR 8.2.2a.ex1)", () => {
    const s = runnerTurn(createInitialState(), 0, 0);
    const program = instantiateCard("corroder", "prog-1", "runner:installed");
    const sac = instantiateCard(
      "sacrificial-construct",
      "sac-1",
      "runner:installed",
    );
    const district = instantiateCard(
      "district-99",
      "d99-1",
      "runner:installed",
    );
    s.cards["prog-1"] = program;
    s.cards["sac-1"] = sac;
    s.cards["d99-1"] = district;
    setZone(s, "runner:installed", ["prog-1", "sac-1", "d99-1"]);
    expect(maybeOpenTrashPrevent(s, "prog-1", null, null)).toBe(true);
    const prevented = must(s, {
      type: "use_paid_ability",
      cardId: "sac-1",
      abilityId: "sacrificial-prevent-trash",
    });
    expect(prevented.runner.installed).toContain("prog-1");
    expect(prevented.runner.discardPile).toContain("sac-1");
    expect(prevented.cards["d99-1"]?.powerCounters ?? 0).toBe(0);
    expect(prevented.turn.firstProgramOrHardwareTrashUsedThisTurn).toBeFalsy();
    expect(prevented.pendingChoice).toBeNull();
    trashCard(prevented, "prog-1", { by: null });
    expect(prevented.turn.firstProgramOrHardwareTrashMetPending).toBe(true);
    expect(prevented.pendingChoice).toBeNull();
    occurCheckpoint(
      prevented,
      "instruction",
      "first program/hardware trash",
      [CR.checkpointConditionalAbilities],
      "test",
    );
    expect(
      prevented.pendingChoice?.options.some(
        (option) => option.id === "place-power",
      ),
    ).toBe(true);
    const placed = must(prevented, {
      type: "choose_option",
      optionId: "place-power",
    });
    expect(placed.cards["d99-1"]?.powerCounters).toBe(1);
  });

  it("does not tell the Runner which R&D positions Cultivate used (CR 8.3.3b.ex1)", () => {
    const s = createInitialState();
    const source = instantiateCard("cultivate", "cult-1", "corp:play-area");
    s.cards["cult-1"] = source;
    moveCard(s, "cult-1", "corp:play-area");
    const titles = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon"];
    const ids = titles.map((title, index) => {
      const id = `look-${index}`;
      const card = instantiateCard("hedge-fund", id, "corp:rd");
      card.title = title;
      card.faceup = false;
      s.cards[id] = card;
      return id;
    });
    setZone(s, "corp:rd", [...ids]);
    const looked = evalEffect(
      { state: s, sourceId: "cult-1" },
      fx.do({ kind: "look_top_n_rd_trash_one_hq_one_arrange_rest", n: 5 }),
    );
    if (!looked.ok) throw new Error(looked.error);
    const runner = engineIdView(s, "runner");
    expect(JSON.stringify(runner)).not.toContain("Alpha");
    const corp = engineIdView(s, "corp");
    const runnerLabels =
      runner.pendingChoice?.options.map((option) => option.label).join("\n") ??
      "";
    const corpLabels =
      corp.pendingChoice?.options.map((option) => option.label).join("\n") ??
      "";
    expect(runnerLabels).not.toContain("Alpha");
    expect(corpLabels).toContain("Alpha");
    const trashed = must(s, {
      type: "choose_option",
      optionId: "cultivate-trash:look-0",
    });
    const added = must(trashed, {
      type: "choose_option",
      optionId: "cultivate-hq:look-1",
    });
    expect(added.corp.discardPile).toContain("look-0");
    expect(added.corp.hand).toContain("look-1");
    expect(added.cards["look-1"]?.faceup).toBe(false);
    // Nothing the Runner can see names the cards or reveals them.
    const runnerSees = JSON.stringify(engineIdView(added, "runner"));
    for (const title of titles) expect(runnerSees).not.toContain(title);
    expect(added.reveals ?? []).toEqual([]);
  });

  it("lets Raman Rai swap a set-aside draw before Daily Business Show bottoms one (CR 8.4.3b.ex1)", () => {
    const s = createInitialState();
    const show = instantiateCard(
      "daily-business-show",
      "dbs-1",
      "server:hq:root",
    );
    show.rezzed = true;
    const raman = instantiateCard("raman-rai", "raman-1", "server:hq:root");
    raman.rezzed = true;
    const wrap = instantiateCard("wraparound", "wrap-1", "corp:rd");
    wrap.faceup = false;
    const enigma = instantiateCard("enigma", "enigma-1", "corp:rd");
    enigma.faceup = false;
    const toll = instantiateCard("tollbooth", "toll-1", "corp:archives");
    toll.faceup = true;
    s.cards["dbs-1"] = show;
    s.cards["raman-1"] = raman;
    s.cards["wrap-1"] = wrap;
    s.cards["enigma-1"] = enigma;
    s.cards["toll-1"] = toll;
    moveCard(s, "toll-1", "corp:archives");
    s.servers.hq.root = ["dbs-1", "raman-1"];
    setZone(s, "corp:rd", ["wrap-1", "enigma-1"]);
    setZone(s, "corp:archives", ["toll-1"]);
    s.corp.clicks = 1;
    s.activeSide = "corp";
    s.timingKey = "corp.mandatoryDraw";
    const drawing = must(s, { type: "pass_window" });
    const swap = drawing.pendingChoice?.options.find((option) =>
      option.id.startsWith("raman:enigma-1:toll-1"),
    );
    expect(swap).toBeTruthy();
    const swapped = must(drawing, {
      type: "choose_option",
      optionId: swap!.id,
    });
    expect(swapped.corp.discardPile).toContain("enigma-1");
    const bottomed = must(swapped, {
      type: "choose_option",
      optionId: "dbs-bottom:toll-1",
    });
    expect(bottomed.corp.deck.at(-1)).toBe("toll-1");
    expect(bottomed.corp.hand).toContain("wrap-1");
    expect(bottomed.corp.hand).not.toContain("enigma-1");
  });

  it("installs Dhegdheer first so Mass Install can host the next program (CR 8.5.5.ex1)", () => {
    const s = runnerTurn(createInitialState(), 0, 2);
    const mass = instantiateCard("mass-install", "mi-1", "runner:play-area");
    const dheg = instantiateCard("dhegdheer", "dh-1", "runner:grip");
    // Datasucker prints an install cost of 1.
    const prog = instantiateCard("datasucker", "co-1", "runner:grip");
    expect(prog.installCost).toBe(1);
    s.cards["mi-1"] = mass;
    moveCard(s, "mi-1", "runner:play-area");
    s.cards["dh-1"] = dheg;
    s.cards["co-1"] = prog;
    setZone(s, "runner:grip", ["dh-1", "co-1"]);
    const started = evalEffect(
      { state: s, sourceId: "mi-1" },
      fx.do({
        kind: "install_up_to_n_programs_from_grip_discount",
        remaining: 3,
        discount: 0,
      }),
    );
    if (!started.ok) throw new Error(started.error);
    const first = must(s, { type: "choose_option", optionId: "monolith:dh-1" });
    // With no credits, the rig cannot take Datasucker (it costs 1) and
    // Dhegdheer can, at 1 less: the one destination is used without a
    // choice (CR 8.5.16b, 8.5.14).
    const hosted = must(first, {
      type: "choose_option",
      optionId: "monolith:co-1",
    });
    expect(hosted.pendingChoice?.options.map((o) => o.id) ?? []).not.toContain(
      "install-onto:rig",
    );
    expect(hosted.cards["co-1"]?.hostId).toBe("dh-1");
    expect(hosted.runner.credits).toBe(0);
    expect(hosted.runner.installed).toEqual(
      expect.arrayContaining(["dh-1", "co-1"]),
    );
  });

  it("installs an unrevealed upgrade into an occupied remote root and rejects an operation (CR 8.5.13a.ex1)", () => {
    let s = createInitialState();
    const serverId = remote(s, "remote-1", [], ["pad-1"]);
    const pad = instantiateCard(
      "pad-campaign",
      "pad-1",
      "server:remote-1:root",
    );
    pad.faceup = false;
    pad.rezzed = false;
    s.cards["pad-1"] = pad;
    const hedge = instantiateCard("hedge-fund", "hf-1", "corp:hq");
    const grid = instantiateCard("nanisivik-grid", "nan-1", "corp:hq");
    s.cards["hf-1"] = hedge;
    s.cards["nan-1"] = grid;
    setZone(s, "corp:hq", ["hf-1", "nan-1"]);
    corpTurn(s, 2, 10);

    const operation = applyAction(s, {
      type: "basic_install",
      cardId: "hf-1",
      destination: { kind: "remote_root", serverId },
    });
    expect(operation.ok).toBe(false);
    const secondAsset = instantiateCard("pad-campaign", "pad-2", "corp:hq");
    s.cards["pad-2"] = secondAsset;
    setZone(s, "corp:hq", ["hf-1", "nan-1", "pad-2"]);
    // A second asset replaces the first: the root holds 1 asset or agenda
    // (CR 4.6.6e), so the one there must be trashed (CR 8.5.6a). It was
    // facedown and stays so in Archives, unrevealed (CR 8.5.7). The new
    // asset is hidden, so the Corp picks the one there itself, as an
    // upgrade's Corp would (CR 10.2.2a).
    const asking = applyAction(s, {
      type: "basic_install",
      cardId: "pad-2",
      destination: { kind: "remote_root", serverId },
    });
    if (!asking.ok) throw new Error(asking.error);
    expect(asking.state.pendingChoice?.options.map((o) => o.id)).toEqual([
      "cost-card:pad-1",
    ]);
    const asset = applyAction(asking.state, {
      type: "choose_option",
      optionId: "cost-card:pad-1",
    });
    if (!asset.ok) throw new Error(asset.error);
    expect(asset.state.servers[serverId]!.root).toEqual(["pad-2"]);
    expect(asset.state.cards["pad-1"]?.zone).toBe("corp:archives");
    expect(asset.state.cards["pad-1"]?.faceup).toBe(false);
    expect(asset.state.reveals ?? []).toEqual([]);

    s = must(s, {
      type: "basic_install",
      cardId: "nan-1",
      destination: { kind: "remote_root", serverId },
    });
    // The upgrade is hidden, so the Corp says what to trash first; it keeps
    // the asset (CR 8.5.6a, 10.2.2a).
    s = must(s, { type: "choose_option", optionId: "cost-card-done" });
    expect(s.servers[serverId]!.root).toEqual(["pad-1", "nan-1"]);
    expect(s.cards["pad-1"]?.faceup).toBe(false);
    expect(s.cards["nan-1"]?.faceup).toBe(false);
    expect(s.reveals ?? []).toEqual([]);
  });

  it("does not reveal ice Brân installs from HQ (CR 8.5.13a.ex2)", () => {
    let s = createInitialState();
    const serverId = remote(s, "remote-1", ["bran-1"]);
    const bran = instantiateCard("bran-1-0", "bran-1", "server:remote-1:ice");
    bran.rezzed = true;
    bran.faceup = true;
    s.cards["bran-1"] = bran;
    const inward = instantiateCard("ice-wall", "in-1", "corp:hq");
    s.cards["in-1"] = inward;
    setZone(s, "corp:hq", ["in-1"]);
    runnerTurn(s, 4, 5);

    s = must(s, { type: "basic_run", serverId });
    s = passUntil(s, (st) => st.timingKey === "run.encounterPaw");
    s = must(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    s = passUntil(
      s,
      (st) => st.pendingChoice != null || st.timingKey === "run.encounterPaw",
    );
    if (s.pendingChoice) {
      s = must(s, { type: "choose_option", optionId: "choose-card:in-1" });
      s = must(s, {
        type: "choose_option",
        optionId: `install-dest:${serverId}`,
      });
    }
    s = must(s, { type: "break_bioroid_subroutine", subIndex: 2 });
    s = passUntil(
      s,
      (st) =>
        st.pendingChoice != null || st.servers[serverId]!.ice.includes("in-1"),
    );
    if (s.pendingChoice) {
      s = must(s, { type: "choose_option", optionId: "choose-card:in-1" });
      s = must(s, {
        type: "choose_option",
        optionId: `install-dest:${serverId}`,
      });
    }
    s = passUntil(s, (st) => st.servers[serverId]!.ice.includes("in-1"));
    expect(s.cards["in-1"]?.faceup).toBe(false);
    expect(s.cards["in-1"]?.zone).toBe(`server:${serverId}:ice`);
    expect(s.reveals ?? []).toEqual([]);
    // Directly inward from Brân (CR 8.5.2d).
    const ice = s.servers[serverId]!.ice;
    expect(ice.indexOf("in-1")).toBe(ice.indexOf("bran-1") + 1);
  });

  it("does not reveal a second region installed into a root that already has one (CR 8.5.13b.ex1)", () => {
    let s = createInitialState();
    const serverId = remote(s, "remote-1", [], ["nan-old"]);
    const oldGrid = instantiateCard(
      "nanisivik-grid",
      "nan-old",
      "server:remote-1:root",
    );
    oldGrid.rezzed = true;
    oldGrid.faceup = true;
    s.cards["nan-old"] = oldGrid;
    const nextGrid = instantiateCard("nanisivik-grid", "nan-new", "corp:hq");
    s.cards["nan-new"] = nextGrid;
    setZone(s, "corp:hq", ["nan-new"]);
    corpTurn(s, 1, 10);

    s = must(s, {
      type: "basic_install",
      cardId: "nan-new",
      destination: { kind: "remote_root", serverId },
    });
    // The new region is hidden, so the Corp picks the old one itself, as
    // for any upgrade (CR 8.5.6a, 10.2.2a).
    s = must(s, { type: "choose_option", optionId: "cost-card:nan-old" });
    expect(s.servers[serverId]!.root).toEqual(["nan-new"]);
    expect(s.cards["nan-new"]?.faceup).toBe(false);
    expect(s.corp.discardPile).toContain("nan-old");
    expect(s.reveals ?? []).toEqual([]);
  });

  it("reveals Archer when Ob declines the rez cost (CR 8.5.13c.ex1)", () => {
    const s = createInitialState();
    const identity = instantiateCard(
      "ob-superheavy-logistics-extract-export-excel",
      "ob-1",
      identityZone(s, "corp"),
    );
    const archer = instantiateCard("archer", "archer-1", "corp:rd");
    archer.faceup = false;
    s.cards["ob-1"] = identity;
    s.cards["archer-1"] = archer;
    replaceIdentity(s, "corp", "ob-1");
    setZone(s, "corp:rd", ["archer-1"]);
    s.corp.credits = 0;
    s.turn.lastTrashedRezzedPrintedRezCost = 5;
    const searched = evalEffect(
      { state: s, sourceId: "ob-1" },
      fx.do({ kind: "search_rd_install_rez_by_printed_rez_cost", delta: -1 }),
    );
    if (!searched.ok) throw new Error(searched.error);
    // The Corp searches, finds Archer and says where it goes.
    let revealed = must(s, { type: "choose_option", optionId: "search" });
    revealed = must(revealed, {
      type: "choose_option",
      optionId: "choose-card:archer-1",
    });
    revealed = must(revealed, {
      type: "choose_option",
      optionId: "install-dest:__new_remote__",
    });
    // No agenda to forfeit: the additional cost is not paid, Archer is not
    // rezzed, and it is revealed. It stays facedown (CR 1.21.3a).
    expect(revealed.cards["archer-1"]?.zone).toMatch(/^server:remote-\d+:ice$/);
    expect(revealed.cards["archer-1"]?.rezzed).toBe(false);
    expect(revealed.cards["archer-1"]?.faceup).toBe(false);
    expect(revealed.reveals?.at(-1)?.cards).toEqual([
      { defId: "archer", title: "Archer" },
    ]);
    expect(revealed.corp.credits).toBe(0);
  });

  it("reveals the agenda Trust Operation installs, because an agenda cannot be rezzed (CR 8.5.13d.ex1)", () => {
    const s = createInitialState();
    const op = instantiateCard("trust-operation", "trust-1", "corp:play-area");
    const agenda = instantiateCard(
      "hostile-takeover",
      "agenda-1",
      "corp:archives",
    );
    agenda.faceup = true;
    s.cards["trust-1"] = op;
    moveCard(s, "trust-1", "corp:play-area");
    s.cards["agenda-1"] = agenda;
    moveCard(s, "agenda-1", "corp:archives");
    setZone(s, "corp:archives", ["agenda-1"]);
    s.nextRemoteNumber = 1;
    const installed = evalEffect(
      { state: s, sourceId: "trust-1" },
      fx.do({ kind: "install_and_rez_from_archives_free" }),
    );
    if (!installed.ok) throw new Error(installed.error);
    expect(s.cards["agenda-1"]?.rezzed).toBeFalsy();
    // Revealed to both players, and still facedown (CR 1.21.3a).
    expect(s.cards["agenda-1"]?.faceup).toBe(false);
    expect(s.cards["agenda-1"]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.reveals?.at(-1)?.cards).toEqual([
      { defId: "hostile-takeover", title: "Hostile Takeover" },
    ]);
  });

  it("offers Ad Blitz only the advertisements the Corp can rez (CR 8.5.13d.ex2)", () => {
    const s = createInitialState();
    const blitz = instantiateCard("ad-blitz", "blitz-1", "corp:play-area");
    // Two advertisements as printed: CPC Generator rezzes for 0, PAD
    // Campaign for 2, which the Corp's 0 credits cannot pay.
    const cheap = instantiateCard("cpc-generator", "cheap-1", "corp:hq");
    const steep = instantiateCard("pad-campaign", "steep-1", "corp:hq");
    expect([cheap.rezCost, steep.rezCost]).toEqual([0, 2]);
    s.cards["blitz-1"] = blitz;
    moveCard(s, "blitz-1", "corp:play-area");
    s.cards["cheap-1"] = cheap;
    s.cards["steep-1"] = steep;
    setZone(s, "corp:hq", ["cheap-1", "steep-1"]);
    s.corp.credits = 0;
    s.turn.lastPlayCostX = 1;
    const offered = evalEffect(
      { state: s, sourceId: "blitz-1" },
      fx.do({ kind: "install_and_rez_x_advertisements_from_hq_or_archives" }),
    );
    if (!offered.ok) throw new Error(offered.error);
    // Only the advertisement it can rez is offered, and the install is
    // required: no Decline or "None". The pick is still asked, since how
    // many HQ cards qualify is hidden (CR 10.2.2a).
    const ids = s.pendingChoice?.options.map((option) => option.id) ?? [];
    expect(ids).toEqual(["choose-card:cheap-1"]);
    // Its one place, a new remote, is asked too while it is hidden.
    for (const id of ["choose-card:cheap-1", "install-dest:__new_remote__"]) {
      const choice = s.pendingChoice!;
      const option = choice.options.find((o) => o.id === id)!;
      s.pendingChoice = null;
      const picked = evalEffect(
        { state: s, sourceId: choice.sourceId },
        option.effect,
      );
      if (!picked.ok) throw new Error(picked.error);
    }
    const rezzed = s;
    expect(rezzed.cards["cheap-1"]?.rezzed).toBe(true);
    expect(rezzed.corp.hand).toContain("steep-1");
  });

  it("resolves Brân's install subroutine from Archives with no install (CR 8.5.14.ex1)", () => {
    let s = createInitialState();
    const grid = instantiateCard("nanisivik-grid", "nan-1", "server:hq:root");
    grid.rezzed = true;
    grid.faceup = true;
    s.cards["nan-1"] = grid;
    s.servers.hq.root = ["nan-1"];
    const bran = instantiateCard("bran-1-0", "bran-arch", "corp:archives");
    bran.faceup = false;
    bran.rezzed = false;
    s.cards["bran-arch"] = bran;
    moveCard(s, "bran-arch", "corp:archives");
    setZone(s, "corp:archives", ["bran-arch"]);
    const wall = instantiateCard("ice-wall", "hq-ice", "corp:hq");
    s.cards["hq-ice"] = wall;
    setZone(s, "corp:hq", ["hq-ice"]);
    runnerTurn(s, 1, 5);

    s = must(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (st) => Boolean(st.pendingChoice));
    expect(s.pendingChoice?.chooser).toBe("corp");
    const flip = s.pendingChoice!.options.find(
      (option) => option.id === "flip:bran-arch:0",
    );
    expect(flip).toBeTruthy();
    s = must(s, { type: "choose_option", optionId: flip!.id });
    expect(s.cards["bran-arch"]?.faceup).toBe(true);
    expect(s.cards["bran-arch"]?.zone).toBe("corp:archives");
    expect(s.corp.hand).toEqual(["hq-ice"]);
    expect(s.servers.hq.ice).not.toContain("hq-ice");
    expect(s.pendingChoice ?? null).toBeNull();
  });

  it("plays Hedge Fund through Subcontract before IPO, and IPO is paid with those credits (CR 8.6.3.ex1)", () => {
    let s = createInitialState();
    const sub = instantiateCard("subcontract", "sc-1", "corp:hq");
    const hedge = instantiateCard("hedge-fund", "hf-1", "corp:hq");
    const ipo = instantiateCard("ipo", "ipo-1", "corp:hq");
    s.cards["sc-1"] = sub;
    s.cards["hf-1"] = hedge;
    s.cards["ipo-1"] = ipo;
    setZone(s, "corp:hq", ["sc-1", "hf-1", "ipo-1"]);
    s.corp.credits = 5;
    s.corp.clicks = 1;
    s.runner.tags = 1;
    s.activeSide = "corp";
    s.timingKey = "corp.takeAction";

    s = must(s, { type: "play_operation", cardId: "sc-1" });
    expect(
      s.pendingChoice?.options.some((o) => o.id === "subcontract-play:hf-1"),
    ).toBe(true);

    s = must(s, { type: "choose_option", optionId: "subcontract-play:hf-1" });
    const separate = at(s.log, "Hedge Fund is played separately");
    const paid = at(s.log, "Play cost of 5¢ paid");
    const gain = at(s.log, "corp gains 9¢");
    const trashed = at(s.log, "Hedge Fund trashed");
    const complete = at(s.log, "Play effect complete");
    expect(separate).toBeLessThan(paid);
    expect(paid).toBeLessThan(gain);
    expect(gain).toBeLessThan(trashed);
    expect(trashed).toBeLessThan(complete);
    expect(s.log[separate]).toContain(CR.playingOneAtATime.number);
    expect(s.corp.credits).toBe(9);
    expect(s.cards["hf-1"]?.zone).toBe("corp:archives");
    expect(s.corp.hand).toContain("ipo-1");
    expect(
      s.pendingChoice?.options.some((o) => o.id === "subcontract-play:ipo-1"),
    ).toBe(true);
    expect(s.log.some((line) => line.includes("Play cost of 8¢ paid"))).toBe(
      false,
    );

    s = must(s, { type: "choose_option", optionId: "subcontract-play:ipo-1" });
    const ipoSeparate = at(s.log, "IPO is played separately");
    const ipoPaid = at(s.log, "Play cost of 8¢ paid");
    const ipoGain = at(s.log, "corp gains 13¢");
    expect(complete).toBeLessThan(ipoSeparate);
    expect(ipoSeparate).toBeLessThan(ipoPaid);
    expect(ipoPaid).toBeLessThan(ipoGain);
    expect(s.log[ipoSeparate]).toContain(CR.playingOneAtATime.number);
    expect(s.corp.credits).toBe(14);
    expect(s.cards["ipo-1"]?.zone).toBe("corp:archives");
    expect(s.checkpoints).toHaveLength(0);
  });

  it("trashes Test Run once its lingering effect exists, and that effect returns the program at the end of the turn (CR 8.6.4.ex1)", () => {
    let s = createInitialState();
    const ev = instantiateCard("test-run", "tr-1", "runner:grip");
    const program = instantiateCard("corroder", "co-1", "runner:stack");
    s.cards["tr-1"] = ev;
    s.cards["co-1"] = program;
    setZone(s, "runner:grip", ["tr-1"]);
    setZone(s, "runner:stack", ["co-1"]);
    s.runner.credits = 5;
    s.runner.clicks = 1;
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";

    s = must(s, { type: "play_event", cardId: "tr-1" });
    // The Runner searches the stack and finds Corroder (CR 8.7.1).
    s = must(s, { type: "choose_option", optionId: "search-stack" });
    s = must(s, { type: "choose_option", optionId: "choose-card:co-1" });

    const linger = at(s.log, "creates a lingering effect");
    const trashed = at(s.log, "Test Run trashed");
    const complete = at(s.log, "Play effect complete");
    expect(linger).toBeLessThan(trashed);
    expect(trashed).toBeLessThan(complete);
    expect(s.log[linger]).toContain("independent of Test Run");
    expect(s.log[linger]).toContain(CR.playingLingeringEffects.number);
    expect(s.cards["tr-1"]?.zone).toBe("runner:heap");
    expect(s.cards["co-1"]?.zone).toBe("runner:installed");
    expect(s.checkpoints).toHaveLength(0);

    s = must(s, { type: "pass_window" });
    s = must(s, { type: "pass_window" });
    s = must(s, { type: "discard_to_hand_size" });
    expect(s.cards["co-1"]?.zone).toBe("runner:installed");
    s = must(s, { type: "pass_window" });
    s = must(s, { type: "pass_window" });

    const returned = s.log.findIndex(
      (line) =>
        line === "Corroder returns to the stack at the end of the turn.",
    );
    expect(returned, "end of turn").toBeGreaterThanOrEqual(0);
    expect(complete).toBeLessThan(returned);
    expect(s.log[returned]).not.toContain("Test Run");
    expect(s.cards["co-1"]?.zone).toBe("runner:stack");
    expect(s.runner.installed).not.toContain("co-1");
    expect(s.cards["tr-1"]?.zone).toBe("runner:heap");
    expect(s.checkpoints).toHaveLength(0);
  });

  it("does not trash Ashen Epilogue after its last ability removes it from the game (CR 8.6.6a.ex1)", () => {
    let s = createInitialState();
    const ev = instantiateCard("ashen-epilogue", "ae-1", "runner:grip");
    s.cards["ae-1"] = ev;
    setZone(s, "runner:grip", [...s.runner.hand, "ae-1"]);
    s.runner.credits = 5;
    s.runner.clicks = 1;
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";

    s = must(s, { type: "play_event", cardId: "ae-1" });

    const removed = at(s.log, "Ashen Epilogue is removed from the game");
    const skipped = at(s.log, "Ashen Epilogue is not trashed");
    const complete = at(s.log, "Play effect complete");
    expect(removed).toBeLessThan(skipped);
    expect(skipped).toBeLessThan(complete);
    expect(s.log[skipped]).toContain(CR.playNoTrashLeftPlayArea.number);
    expect(s.cards["ae-1"]?.zone).toBe("removed-from-game");
    expect(s.runner.discardPile).not.toContain("ae-1");
    expect(s.checkpoints).toHaveLength(0);
  });

  it("cannot find an event with Artist Colony (CR 8.7.2b.ex1)", () => {
    let s = createInitialState();
    const colony = instantiateCard("artist-colony", "ac-1", "runner:installed");
    s.cards["ac-1"] = colony;
    setZone(s, "runner:installed", ["ac-1"]);
    const agenda = instantiateCard(
      "accelerated-beta-test",
      "ag-1",
      "runner:score",
    );
    agenda.faceup = true;
    expect(agenda.agendaPoints).toBe(2);
    s.cards["ag-1"] = agenda;
    moveCard(s, "ag-1", "runner:score");
    setZone(s, "runner:score", ["ag-1"]);
    const event = instantiateCard("sure-gamble", "sg-1", "runner:stack");
    s.cards["sg-1"] = event;
    setZone(s, "runner:stack", ["sg-1"]);
    s.activeSide = "runner";
    s.timingKey = "runner.actionPaw";
    s.runner.credits = 0;

    s = must(s, {
      type: "use_paid_ability",
      cardId: "ac-1",
      abilityId: "artist-colony-search",
    });
    // Sure Gamble is not offered; the Runner may only find nothing.
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual(["find-nothing"]);
    s = must(s, { type: "choose_option", optionId: "find-nothing" });
    expect(s.runner.deck).toContain("sg-1");
    expect(s.runner.installed).not.toContain("sg-1");
    expect(s.runner.scoreArea).not.toContain("ag-1");
  });

  it("lets Self-modifying Code install Imp by trashing a grip card for Patchwork (CR 8.7.2b.ex2)", () => {
    const s = runnerTurn(createInitialState(), 0, 0);
    // Only the cards this example names are in the Runner's zones: setZone
    // sets the others aside.
    putCard(s, "self-modifying-code", "runner:heap", { id: "smc-1" });
    const patch = instantiateCard("patchwork", "pw-1", "runner:installed");
    const imp = instantiateCard("imp", "imp-1", "runner:stack");
    const grip = instantiateCard("sure-gamble", "grip-1", "runner:grip");
    s.cards["pw-1"] = patch;
    s.cards["imp-1"] = imp;
    s.cards["grip-1"] = grip;
    setZone(s, "runner:installed", ["pw-1"]);
    setZone(s, "runner:stack", ["imp-1"]);
    setZone(s, "runner:grip", ["grip-1"]);
    const found = evalEffect(
      { state: s, sourceId: "smc-1" },
      fx.do({ kind: "search_stack_program_install" }),
    );
    if (!found.ok) throw new Error(found.error);
    // Imp can be found: Patchwork pays for it (CR 8.7.2b).
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["stack-install:imp-1", "find-nothing"]),
    );
    let after = must(s, {
      type: "choose_option",
      optionId: "stack-install:imp-1",
    });
    after = must(after, {
      type: "choose_option",
      optionId: "patchwork-grip:grip-1",
    });
    expect(after.runner.installed).toContain("imp-1");
    expect(after.runner.discardPile).toContain("grip-1");
    expect(after.runner.credits).toBe(0);
    expect(after.turn.patchworkDiscountUsedThisTurn).toBe(true);

    const empty = runnerTurn(createInitialState(), 0, 0);
    const patch2 = instantiateCard("patchwork", "pw-2", "runner:installed");
    const imp2 = instantiateCard("imp", "imp-2", "runner:stack");
    empty.cards["pw-2"] = patch2;
    empty.cards["imp-2"] = imp2;
    setZone(empty, "runner:installed", ["pw-2"]);
    setZone(empty, "runner:stack", ["imp-2"]);
    setZone(empty, "runner:grip", []);
    const missed = evalEffect(
      { state: empty, sourceId: "pw-2" },
      fx.do({ kind: "search_stack_program_install" }),
    );
    if (!missed.ok) throw new Error(missed.error);
    // With no grip card to trash, Imp cannot be found (CR 8.7.2b).
    expect(empty.pendingChoice?.options.map((o) => o.id)).toEqual([
      "find-nothing",
    ]);
    expect(empty.runner.installed).not.toContain("imp-2");
    expect(empty.runner.deck).toContain("imp-2");
  });

  it("installs Pharos from Tucana with 0 credits and reveals it (CR 8.7.2b.ex3)", () => {
    const s = createInitialState();
    const tucana = instantiateCard(
      "tucana",
      "tucana-1",
      "server:remote-1:root",
    );
    tucana.rezzed = true;
    const pharos = instantiateCard("pharos", "pharos-1", "corp:rd");
    pharos.faceup = false;
    s.cards["tucana-1"] = tucana;
    s.cards["pharos-1"] = pharos;
    s.servers["remote-1"] = {
      id: "remote-1" as ServerId,
      kind: "remote",
      ice: [],
      root: ["tucana-1"],
    };
    setZone(s, "corp:rd", ["pharos-1"]);
    s.corp.credits = 0;
    const found = evalEffect(
      { state: s, sourceId: "tucana-1" },
      fx.do({
        kind: "search_rd_install_and_rez_ice",
        totalDiscount: 3,
      }),
    );
    if (!found.ok) throw new Error(found.error);
    // The Corp may find Pharos though it cannot pay to rez it (CR 8.7.2b),
    // and installs it where it declares (CR 8.5.16b).
    let t = must(s, {
      type: "choose_option",
      optionId: "choose-card:pharos-1",
    });
    t = must(t, { type: "choose_option", optionId: "install-dest:remote-1" });
    if (t.pendingChoice) {
      t = must(t, { type: "choose_option", optionId: "split-install:0" });
    }
    expect(t.servers["remote-1"]?.ice).toContain("pharos-1");
    expect(t.cards["pharos-1"]?.rezzed).toBe(false);
    // Revealed, it stays facedown (CR 1.21.3a).
    expect(t.cards["pharos-1"]?.faceup).toBe(false);
    expect(t.corp.credits).toBe(0);
    // It cannot be rezzed, so it is revealed (CR 8.5.13d, 1.21.3).
    expect(t.reveals?.at(-1)?.cards).toEqual([
      { defId: "pharos", title: "Pharos" },
    ]);
  });

  it("shuffles R&D before Tech Startup installs and before Near-Earth Hub draws (CR 8.7.3.ex1)", () => {
    const s = createInitialState();
    const identity = instantiateCard(
      "near-earth-hub-broadcast-center",
      s.corp.identityId,
      identityZone(s, "corp"),
    );
    const startup = instantiateCard(
      "tech-startup",
      "ts-1",
      "server:remote-1:root",
    );
    startup.rezzed = true;
    const asset = instantiateCard("pad-campaign", "pad-1", "corp:rd");
    asset.faceup = false;
    const next = instantiateCard("hedge-fund", "next-1", "corp:rd");
    next.faceup = false;
    s.cards[s.corp.identityId] = identity;
    s.cards["ts-1"] = startup;
    s.cards["pad-1"] = asset;
    s.cards["next-1"] = next;
    s.servers["remote-1"] = {
      id: "remote-1" as ServerId,
      kind: "remote",
      ice: [],
      root: ["ts-1"],
    };
    setZone(s, "corp:rd", ["pad-1", "next-1"]);
    s.nextRemoteNumber = 2;
    s.turn.remotesCreatedThisTurn = 0;
    const searching = evalEffect(
      { state: s, sourceId: "ts-1" },
      fx.do({ kind: "search_rd_asset_install" }),
    );
    if (!searching.ok) throw new Error(searching.error);
    const found = must(s, {
      type: "choose_option",
      optionId: "choose-card:pad-1",
    });
    const installed = must(found, {
      type: "choose_option",
      optionId: "install-dest:__new_remote__",
    });
    const text = installed.log.join("\n");
    const shuffleAt = text.indexOf("shuffle R&D");
    const installAt = text.indexOf("reveal PAD Campaign");
    const drawAt = text.indexOf("Near-Earth Hub");
    expect(shuffleAt).toBeGreaterThanOrEqual(0);
    expect(shuffleAt).toBeLessThan(installAt);
    expect(installAt).toBeLessThan(drawAt);
    expect(installed.corp.hand).toContain("next-1");
    expect(installed.corp.deck).not.toContain("pad-1");
    expect(installed.servers["remote-2"]?.root).toContain("pad-1");
  });

  it("does not swap Hostile Takeover into PAD Campaign's server when Metamorph swaps non-ice (CR 8.8.2.ex1)", () => {
    let s = createInitialState();
    const ice = instantiateCard("metamorph", "meta-1", "server:hq:ice");
    const agenda = instantiateCard(
      "hostile-takeover",
      "ht-1",
      "server:remote-1:root",
    );
    const upgrade = instantiateCard(
      "corporate-troubleshooter",
      "ct-1",
      "server:remote-2:root",
    );
    const asset = instantiateCard(
      "pad-campaign",
      "pad-1",
      "server:remote-2:root",
    );
    s.cards["meta-1"] = ice;
    s.cards["ht-1"] = agenda;
    s.cards["ct-1"] = upgrade;
    s.cards["pad-1"] = asset;
    s.servers.hq.ice = ["meta-1"];
    s.servers["remote-1"] = {
      id: "remote-1",
      kind: "remote",
      ice: [],
      root: ["ht-1"],
    };
    s.servers["remote-2"] = {
      id: "remote-2",
      kind: "remote",
      ice: [],
      root: ["ct-1", "pad-1"],
    };

    const opened = evalEffect(
      { state: s, sourceId: "meta-1" },
      fx.do({ kind: "swap_2_other_ice_or_2_non_ice" }),
    );
    expect(opened.ok).toBe(true);
    s = must(s, { type: "choose_option", optionId: "meta-nonice" });
    // The Corp picks the two cards to swap (CR 1.15.2), and "cannot choose"
    // Hostile Takeover and Corporate Troubleshooter: the agenda would share
    // a remote with PAD Campaign (CR 8.8.2).
    expect(s.pendingChoice?.chooser).toBe("corp");
    const pairs = (s.pendingChoice?.options ?? []).map((o) => o.id);
    expect(pairs).not.toContain("swap:ht-1:ct-1");
    expect(pairs).toContain("swap:ht-1:pad-1");
    expect(
      applyAction(s, { type: "choose_option", optionId: "swap:ht-1:ct-1" }).ok,
    ).toBe(false);
    expect(s.servers["remote-1"]?.root).toEqual(["ht-1"]);
    expect(s.servers["remote-2"]?.root).toEqual(["ct-1", "pad-1"]);
    expect(s.cards["ht-1"]?.zone).toBe("server:remote-1:root");
    expect(s.cards["ct-1"]?.zone).toBe("server:remote-2:root");
    expect(s.cards["pad-1"]?.zone).toBe("server:remote-2:root");
    expect(s.checkpoints).toHaveLength(0);
  });

  it("leaves Botulus hosted on Palisade when Thimblerig swaps with it (CR 8.8.3a.ex1)", () => {
    let s = createInitialState();
    remote(s, "remote-1", ["th-1"]);
    remote(s, "remote-2", ["pal-1"]);
    const thimble = instantiateCard(
      "thimblerig",
      "th-1",
      "server:remote-1:ice",
    );
    thimble.rezzed = true;
    thimble.faceup = true;
    const palisade = instantiateCard(
      "palisade",
      "pal-1",
      "server:remote-2:ice",
    );
    palisade.rezzed = true;
    palisade.faceup = true;
    s.cards["th-1"] = thimble;
    s.cards["pal-1"] = palisade;
    const bot = instantiateCard("botulus", "bot-1", "runner:grip");
    s.cards["bot-1"] = bot;
    setZone(s, "runner:grip", ["bot-1"]);
    runnerTurn(s, 1, 5);
    s = must(s, {
      type: "basic_install",
      cardId: "bot-1",
      destination: { kind: "host_ice", iceId: "pal-1" },
    });
    expect(s.cards["bot-1"]?.hostId).toBe("pal-1");

    s.activeSide = "corp";
    enterStep(s, "corp.turnBegins");
    autoWalk(s);
    expect(s.pendingChoice?.sourceId).toBe("th-1");
    const swapped = must(s, {
      type: "choose_option",
      optionId: "swap-ice:pal-1",
    });
    expect(swapped.servers["remote-1"]!.ice).toEqual(["pal-1"]);
    expect(swapped.servers["remote-2"]!.ice).toEqual(["th-1"]);
    expect(swapped.cards["bot-1"]?.hostId).toBe("pal-1");
    expect(swapped.cards["bot-1"]?.zone).toBe("runner:installed");
    expect(swapped.runner.installed).toContain("bot-1");
  });

  it("meets A Teia's install at the checkpoint after Tatu-Bola swaps, then gains 4 (CR 8.8.4b.ex1)", () => {
    let s = createInitialState();
    const teia = instantiateCard(
      "a-teia-ip-recovery",
      "teia-1",
      identityZone(s, "corp"),
    );
    s.cards["teia-1"] = teia;
    replaceIdentity(s, "corp", "teia-1");
    const tatu = instantiateCard("tatu-bola", "tb-1", "server:remote-1:ice");
    tatu.rezzed = true;
    tatu.faceup = true;
    const palisade = instantiateCard("palisade", "pal-1", "corp:hq");
    const pad = instantiateCard("pad-campaign", "pad-1", "corp:hq");
    s.cards["tb-1"] = tatu;
    s.cards["pal-1"] = palisade;
    s.cards["pad-1"] = pad;
    s.servers["remote-1"] = {
      id: "remote-1",
      kind: "remote",
      ice: ["tb-1"],
      root: [],
    };
    newRemote(s, "remote-2");
    s.nextRemoteNumber = 3;
    setZone(s, "corp:hq", ["pal-1", "pad-1"]);
    s.corp.credits = 5;

    const opened = evalEffect(
      { state: s, sourceId: "tb-1" },
      s.cards["tb-1"]!.onPass!,
    );
    expect(opened.ok).toBe(true);
    s = must(s, { type: "choose_option", optionId: "swap" });
    s = must(s, { type: "choose_option", optionId: "swap-hq:pal-1" });
    // At the checkpoint after the swap, A Teia's install is offered: Tatu-
    // Bola, now in HQ, or PAD Campaign (CR 8.8.4b). The gain waits for it.
    expect(s.corp.credits).toBe(5);
    s = must(s, { type: "choose_option", optionId: "choose-card:pad-1" });
    // A new remote is its one place, still asked while it is hidden
    // (CR 10.2.2a).
    s = must(s, {
      type: "choose_option",
      optionId: "install-dest:__new_remote__",
    });

    expect(s.servers["remote-1"]?.ice).toEqual(["pal-1"]);
    expect(s.cards["pal-1"]?.zone).toBe("server:remote-1:ice");
    expect(s.cards["pal-1"]?.rezzed).toBe(false);
    expect(s.corp.credits).toBe(9);
    expect(s.servers["remote-2"]).toBeUndefined();
    expect(s.log.join("\n")).toContain(
      `remote-2 ceased to exist (CR ${CR.checkpointRemoteServer.number}).`,
    );
    // Remote-1 is the server the swap installed in, so PAD Campaign goes
    // in a new remote: "another remote server" (A Teia).
    const padServer = s.cards["pad-1"]!.zone.split(":")[1];
    expect(padServer).not.toBe("remote-1");
    expect(s.servers[padServer as "remote-1"]?.root).toEqual(["pad-1"]);
    // The gain is the next instruction, after A Teia's install (CR 8.8.4b).
    const teiaLine = s.log.findIndex((l) =>
      l.startsWith("Corp installs a card from HQ"),
    );
    const gainLine = s.log.findIndex((l) => l.startsWith("corp gains 4¢"));
    expect(teiaLine).toBeGreaterThanOrEqual(0);
    expect(gainLine).toBeGreaterThan(teiaLine);
    expect(s.pendingChoice).toBeNull();
    expect(s.checkpoints).toHaveLength(0);
  });
});
