/**
 * Each test here fails if one field that Research Grant, New Angeles Sol
 * or Slipstream passes to its choice is dropped or inverted
 * (FX-hidden-sweep-2's field sweep).
 *
 * - Research Grant: "When you score Research Grant, you may score another
 *   copy of Research Grant that is installed."
 * - New Angeles Sol: Your News: "Whenever an agenda is scored or stolen,
 *   you may play 1 current from HQ or Archives (paying its play cost)."
 * - Lakshmi Smartfabrics: "Reveal an agenda worth X or fewer points from
 *   HQ, where X is the number of power counters on Lakshmi Smartfabrics."
 * - Slipstream: "When you pass a piece of ice, you may trash Slipstream.
 *   If you do, approach another piece of ice in the same position in
 *   another server."
 *
 * "May" lets the Corp decline. A choice over HQ or Archives opens whenever
 * either holds a card hidden from the Runner, its count hidden
 * (CR 10.2.2a, 10.2.2b). The Corp sees its own cards (CR 1.21.2a).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  evalEffect,
  fx,
  getPublicView,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import type { Primitive } from "../../src/effects/ir/primitive.js";
import { openCardName } from "../../src/state/visibility/seatVisibility.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../helpers/game.js";
import { newRemote, putCard, setZone } from "../helpers/setup.js";
import { drive, identityZone } from "../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function runKind(s: GameState, sourceId: string, kind: Primitive["kind"]) {
  const r = evalEffect(
    { state: s, sourceId },
    fx.do({ kind } as unknown as Primitive),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error ?? "failed"}`);
}

const options = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => ({ id: o.id, label: o.label }));

describe("Research Grant's choice (CR 10.2.2a, 10.2.2b)", () => {
  function grant(): GameState {
    const s = createInitialState();
    putCard(s, "research-grant", "corp:score", { id: "rg-1" });
    setZone(s, "corp:score", ["rg-1"]);
    newRemote(s, "remote-1");
    putCard(s, "research-grant", "server:remote-1:root", { id: "rg-2" });
    return s;
  }

  it("offers to score the other copy, named for the Corp, and to decline", () => {
    const s = grant();
    runKind(s, "rg-1", "score_another_installed_copy_of_self");
    expect(options(s)).toEqual([
      {
        id: "rg-score:rg-2",
        label: `Score ${openCardName(s, "rg-2", "corp")}`,
      },
      { id: "hidden-zone:none", label: "Decline" },
    ]);
    expect(options(s)[0]!.label).toContain("Research Grant");
  });

  it("does not offer itself, or a copy in HQ", () => {
    const s = grant();
    putCard(s, "research-grant", "corp:hq", { id: "rg-hq" });
    // Scored or installed, the source is never its own other copy.
    runKind(s, "rg-2", "score_another_installed_copy_of_self");
    expect(options(s).map((o) => o.id)).toEqual(["hidden-zone:none"]);
  });
});

describe("Lakshmi Smartfabrics' choice (CR 10.2.2a, 10.2.2b)", () => {
  it("offers only an agenda in HQ worth 1 to X points, X its power counters, named with its points", () => {
    const s = createInitialState();
    newRemote(s, "remote-1");
    const lakshmi = putCard(s, "lakshmi-smartfabrics", "server:remote-1:root", {
      id: "lak-1",
    });
    lakshmi.rezzed = true;
    lakshmi.powerCounters = 2;
    setZone(s, "corp:hq", []);
    putCard(s, "project-atlas", "corp:hq", { id: "atlas-1" });
    putCard(s, "priority-requisition", "corp:hq", { id: "prio-1" });
    putCard(s, "hedge-fund", "corp:hq", { id: "hf-1" });
    // Domestic Sleepers is printed at 0 points, so it is not offered.
    putCard(s, "domestic-sleepers", "corp:hq", { id: "ds-1" });
    runKind(s, "lak-1", "cannot_steal_copies_of_revealed_agenda");
    expect(options(s)).toEqual([
      { id: "lakshmi:atlas-1", label: "Reveal Project Atlas (2 pts)" },
    ]);
  });
});

describe("New Angeles Sol's choice (CR 10.2.2a, 10.2.2b)", () => {
  function sol(): GameState {
    const s = createInitialState();
    putCard(s, "new-angeles-sol-your-news", identityZone(s, "corp"), {
      id: "sol-1",
    });
    setZone(s, "corp:hq", []);
    setZone(s, "corp:archives", []);
    s.corp.credits = 10;
    return s;
  }

  it("offers a current in HQ by its title, and to decline", () => {
    const s = sol();
    putCard(s, "enforced-curfew", "corp:hq", { id: "cur-1" });
    runKind(s, "sol-1", "play_current_from_hq_or_archives");
    expect(options(s)).toEqual([
      { id: "play-current:cur-1", label: "Play Enforced Curfew" },
      { id: "hidden-zone:none", label: "Decline" },
    ]);
  });

  it("opens when HQ holds only a card that is not a current", () => {
    const s = sol();
    putCard(s, "hedge-fund", "corp:hq", { id: "hf-1" });
    runKind(s, "sol-1", "play_current_from_hq_or_archives");
    expect(options(s).map((o) => o.id)).toEqual(["hidden-zone:none"]);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
  });

  it("opens when HQ is empty and Archives holds only a facedown card that is not a current", () => {
    const s = sol();
    putCard(s, "hedge-fund", "corp:archives", { id: "hf-1" }).faceup = false;
    runKind(s, "sol-1", "play_current_from_hq_or_archives");
    expect(options(s).map((o) => o.id)).toEqual(["hidden-zone:none"]);
  });

  it("control: with HQ and Archives empty, no choice opens", () => {
    const s = sol();
    runKind(s, "sol-1", "play_current_from_hq_or_archives");
    expect(s.pendingChoice).toBeFalsy();
  });
});

describe("Slipstream names a rezzed ice by its title and the server's name (CR 4.6.9a, 10.2.3a)", () => {
  it("the option to move to R&D's rezzed innermost ice reads 'Enigma protecting R&D'", () => {
    let s = newGame({
      hq: ["ice-wall", "enigma", "quandary"],
      grip: ["slipstream", "corroder", "sure-gamble"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "quandary-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s.cards["enigma-1"]!.rezzed = true;
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "slipstream-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.run.phase !== "encounter_ice",
    );
    s = act(s, { type: "choose_option", optionId: "accept" });
    expect(
      getPublicView(s, "runner").pendingChoice!.options.map((o) => o.label),
    ).toEqual(["Move to Enigma protecting R&D"]);
  });
});

describe("trash_installed over Corp cards filtered by subtype (CR 10.2.2a, 10.2.2b)", () => {
  // LEO Construction Labor Solutions filters rezzed bioroids only. A filter
  // by subtype that may offer an unrezzed card reads its hidden face, so the
  // Runner sees one "Hidden" option, not which cards qualify.
  function board(rezzed: boolean): GameState {
    const s = createInitialState();
    putCard(s, "leo-construction-labor-solutions", identityZone(s, "corp"), {
      id: "leo",
    });
    putCard(s, "eli-1-0", "server:hq:ice", { id: "eli" }).rezzed = rezzed;
    putCard(s, "ice-wall", "server:hq:ice", { id: "wall" }).rezzed = rezzed;
    return s;
  }
  function trashBioroid(s: GameState, rezzedOnly: boolean) {
    const r = evalEffect(
      { state: s, sourceId: "leo" },
      fx.do({
        kind: "trash_installed",
        includeSubtypes: ["bioroid"],
        ...(rezzedOnly ? { rezzedOnly: true } : {}),
      } as unknown as Primitive),
    );
    if (!r.ok) throw new Error(r.error ?? "failed");
  }

  it("hides the count when an unrezzed card may be offered", () => {
    const s = board(false);
    trashBioroid(s, false);
    expect(options(s).map((o) => o.id)).toEqual(["trash:eli"]);
    expect(
      getPublicView(s, "runner").pendingChoice!.options.map((o) => o.label),
    ).toEqual(["Hidden"]);
  });

  it("shows the Runner one 'Hidden' option however many unrezzed cards qualify", () => {
    const one = board(false);
    trashBioroid(one, false);
    const two = board(false);
    putCard(two, "viktor-1-0", "server:hq:ice", { id: "viktor" }).rezzed =
      false;
    trashBioroid(two, false);
    expect(options(two).map((o) => o.id)).toEqual([
      "trash:eli",
      "trash:viktor",
    ]);
    for (const s of [one, two]) {
      expect(
        getPublicView(s, "runner").pendingChoice!.options.map((o) => o.label),
      ).toEqual(["Hidden"]);
    }
  });

  it("names each place when no subtype filter reads a face", () => {
    const s = board(false);
    const r = evalEffect(
      { state: s, sourceId: "leo" },
      fx.do({ kind: "trash_installed" } as unknown as Primitive),
    );
    if (!r.ok) throw new Error(r.error ?? "failed");
    expect(s.pendingChoice!.optionCountHidden).toBeFalsy();
    expect(options(s).map((o) => o.id)).toEqual(["trash:eli", "trash:wall"]);
  });

  it("names the options when only rezzed cards may be offered", () => {
    const s = board(true);
    trashBioroid(s, true);
    expect(s.pendingChoice!.optionCountHidden).toBeFalsy();
    expect(
      getPublicView(s, "runner").pendingChoice!.options.map((o) => o.label),
    ).toEqual(["Trash Eli 1.0"]);
  });
});
