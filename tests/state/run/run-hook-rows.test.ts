/**
 * Each row of the run hook table (`RUN_HOOKS`, `src/state/run/runHooks.ts`)
 * notes its timing point with a card that uses it (CR 6.9, 10.3.1a). Each
 * test reaches the point of a run, puts the card in play, notes the one row,
 * and checks what it queued for the next checkpoint; where the row has a
 * condition (a server, an ice, the first time each turn), a second test
 * shows the row notes nothing when it is not met.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import {
  RUN_HOOKS,
  type RunHookContext,
} from "../../../src/state/run/runHooks.js";
import { initiateRun } from "../../../src/state/run/run.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";
import { setIdentity } from "../../rulings/rulings-helpers.js";
import { placeMark } from "../../../src/state/keywordsAndCredits/keywords.js";
import { markSubroutineBrokenByRunner } from "../../../src/state/turnAndActions/break.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

/**
 * The Runner's action phase: HQ and R&D each protected by one Ice Wall, and
 * `iceOnHq` more on HQ. Rezzed walls end a run that meets them; unrezzed
 * ones let it through to the server.
 */
function board(iceOnHq = 0, rezzed = true): GameState {
  const s = createInitialState();
  for (const [id, zone] of [
    ["wall", "server:hq:ice"],
    ["wall-rd", "server:rd:ice"],
    ...Array.from({ length: iceOnHq }, (_, i) => [
      `wall-${i + 2}`,
      "server:hq:ice",
    ]),
  ] as Array<[string, ZoneId]>) {
    const wall = putCard(s, "ice-wall", zone, { id });
    wall.rezzed = rezzed;
    wall.faceup = rezzed;
  }
  return playToRunnerAction(s);
}

/** A board whose ice the Runner passes: unrezzed Ice Walls. */
const open = () => board(0, false);

/** Rez the Ice Wall the Runner has just passed. */
function rezWall(s: GameState, id = "wall"): void {
  s.cards[id]!.rezzed = true;
  s.cards[id]!.faceup = true;
}

/** A run on `server` at its initiation, before the run-begins hooks. */
function begun(s: GameState, server: ServerId): GameState {
  const r = initiateRun(s, server, { runSourceId: s.runner.identityId });
  if (!r.ok) throw new Error(r.error);
  return s;
}

/** A card in play, rezzed or faceup like an active card. */
function active(s: GameState, defId: string, zone: ZoneId, id: string) {
  const card = putCard(s, defId, zone, { id });
  if (card.side === "corp") card.rezzed = true;
  card.faceup = true;
  return card;
}

/** Note one row of the table by its name. */
function note(s: GameState, name: string, ctx: RunHookContext = {}): void {
  const hook = RUN_HOOKS.find((h) => h.name === name);
  if (!hook) throw new Error(`no run hook row named ${name}`);
  hook.note(s, ctx);
}

/** Note a row and check that it changed nothing. */
function notesNothing(s: GameState, name: string, ctx: RunHookContext = {}) {
  const before = snapshot(s);
  note(s, name, ctx);
  expect(snapshot(s)).toEqual(before);
}

describe("the run begins (CR 6.9.1c)", () => {
  const rig = "when a run begins (rig, lockdowns)";
  it("a Runner card's 'when a run begins' is noted (Masterwork (v37), CR 6.9.1c)", () => {
    const s = begun(board(), "hq");
    active(s, "masterwork-v37", "runner:installed", "mw");
    const before = snapshot(s);
    note(s, rig);
    expectStateDelta(before, s, { "turn.runBeginPendingIds": { to: ["mw"] } });
  });

  const padma = "first R&D run each turn (Padma)";
  it("Captain Padma Isbister's first R&D run each turn is noted on R&D (CR 6.9.1c)", () => {
    const s0 = board();
    setIdentity(s0, "runner", "captain-padma-isbister-intrepid-explorer");
    const s = begun(s0, "rd");
    const before = snapshot(s);
    note(s, padma);
    expectStateDelta(before, s, {
      "turn.rdRunBegunThisTurn": { to: true },
      "turn.firstRdRunBeginMetPending": { to: true },
    });
  });

  it("Captain Padma Isbister: a run on HQ is not an R&D run (CR 6.9.1c)", () => {
    const s0 = board();
    setIdentity(s0, "runner", "captain-padma-isbister-intrepid-explorer");
    notesNothing(begun(s0, "hq"), padma);
  });

  it("the first run each turn is noted for Prognostic Q-Loop (CR 6.9.1c)", () => {
    const s = begun(board(), "hq");
    active(s, "prognostic-q-loop", "runner:installed", "pq");
    const before = snapshot(s);
    note(s, "first run each turn (Stegodon, Tributary)");
    expectStateDelta(before, s, {
      "turn.firstRunBeginMetPending": { to: true },
    });
  });

  const archives = "first Archives run each turn (Front Company)";
  it("Front Company's first Archives run each turn is noted on Archives (CR 6.9.1c)", () => {
    const s = begun(board(), "archives");
    active(s, "front-company", `server:${newRemote(s)}:root`, "fc");
    const before = snapshot(s);
    note(s, archives);
    expectStateDelta(before, s, {
      "turn.archivesRunBegunThisTurn": { to: true },
      "turn.firstArchivesRunBeginMetPending": { to: true },
    });
  });

  it("Front Company: a run on HQ is not an Archives run (CR 6.9.1c)", () => {
    const s = begun(board(), "hq");
    active(s, "front-company", `server:${newRemote(s)}:root`, "fc");
    notesNothing(s, archives);
  });

  const daredevil = "first run on a server with enough ice (Daredevil)";
  it("Daredevil: the first run on a server with two or more ice is noted (CR 6.9.1c)", () => {
    const s = begun(board(1), "hq");
    active(s, "daredevil", "runner:installed", "dd");
    const before = snapshot(s);
    note(s, daredevil);
    expectStateDelta(before, s, {
      "turn.daredevilDrawMetPending": { to: true },
    });
  });

  it("Daredevil: a server with one ice is not enough (CR 6.9.1c)", () => {
    const s = begun(board(), "hq");
    active(s, "daredevil", "runner:installed", "dd");
    notesNothing(s, daredevil);
  });
});

describe("approach ice (CR 6.9.2a)", () => {
  const approach = "when the Runner approaches ice (Midori, Mitra Aman)";
  it("Midori in the root of the attacked server is noted when the Runner approaches its ice (CR 6.9.2a)", () => {
    const s = startRunAt(board(), "hq", "approach_ice", 0);
    active(s, "midori", "server:hq:root", "mid");
    const before = snapshot(s);
    note(s, approach);
    expectStateDelta(before, s, {
      "turn.approachIcePendingIds": { to: ["mid"] },
    });
  });

  it("Midori in the root of another server is not noted (CR 6.9.2a)", () => {
    const s = startRunAt(board(), "hq", "approach_ice", 0);
    active(s, "midori", "server:rd:root", "mid");
    notesNothing(s, approach);
  });
});

describe("encounter ice (CR 6.9.3a)", () => {
  it("Panchatantra's once-per-turn encounter ability is noted (CR 6.9.3a)", () => {
    const s = startRunAt(board(), "hq", "encounter_ice", 0);
    active(s, "panchatantra", "runner:installed", "pan");
    note(s, "first encounter each turn", { iceId: "wall" });
    expect(s.turn.encounterAbilityPending?.map((m) => m.cardId)).toContain(
      "pan",
    );
  });

  it("Baklan Bochkin's first encounter each run is noted (CR 6.9.3a)", () => {
    const s = startRunAt(board(), "hq", "encounter_ice", 0);
    active(s, "baklan-bochkin", "runner:installed", "bak");
    const before = snapshot(s);
    note(s, "first encounter each run (Baklan)", { iceId: "wall" });
    expectStateDelta(before, s, {
      "run.onFirstEncounterEachRunFired": { to: true },
      "run.firstEncounterEachRunMetPending": { to: true },
    });
  });

  it("Chisel hosted on the encountered ice is noted (CR 6.9.3a)", () => {
    const s = startRunAt(board(), "hq", "encounter_ice", 0);
    const chisel = active(s, "chisel", "runner:installed", "ch");
    chisel.hostId = "wall";
    const before = snapshot(s);
    note(s, "encountering the host ice (Chisel, Eavesdrop)", {
      iceId: "wall",
    });
    expectStateDelta(before, s, {
      "turn.hostEncounterPendingIceIds": { to: ["wall"] },
    });
  });
});

describe("bypass (CR 6.5.8a)", () => {
  it("Capybara's 'whenever you bypass' is noted (CR 6.5.8a)", () => {
    const s = startRunAt(board(), "hq", "encounter_ice", 0);
    active(s, "capybara", "runner:installed", "cap");
    note(s, "when the Runner bypasses ice", { iceId: "wall" });
    expect(s.turn.bypassPendingSourceIds).toEqual(["cap"]);
  });
});

describe("the encounter ends (CR 6.9.3e)", () => {
  /** An encounter with `defId` as the only ice of R&D. */
  function encountering(defId: string): GameState {
    const s0 = board();
    const ice = putCard(s0, defId, "server:archives:ice", { id: "ice" });
    ice.rezzed = true;
    ice.faceup = true;
    return startRunAt(s0, "archives", "encounter_ice", 0);
  }

  it("Knowledge Seeker: the encounter with it ends (CR 6.9.3e)", () => {
    const s = encountering("knowledge-seeker");
    const before = snapshot(s);
    note(s, "encounter with this ice ends (Knowledge Seeker)", {
      iceId: "ice",
    });
    expectStateDelta(before, s, {
      "turn.encounterEndPendingIds": { to: ["ice"] },
    });
  });

  it("Anansi: the encounter ends without a full break (CR 6.9.3e)", () => {
    const s = encountering("anansi");
    const before = snapshot(s);
    note(s, "encounter ends without a full break (Anansi)", { iceId: "ice" });
    expectStateDelta(before, s, {
      "turn.encounterEndNotFullyBrokenPendingIds": { to: ["ice"] },
    });
  });

  it("Mirāju: the encounter ends with its printed subroutine broken (CR 6.9.3e)", () => {
    const s = encountering("miraju");
    markSubroutineBrokenByRunner(s.run!.encounter!, 0, "runner-id");
    const before = snapshot(s);
    note(s, "encounter ends with its printed subroutine broken (Mirāju)", {
      iceId: "ice",
    });
    expectStateDelta(before, s, {
      "turn.encounterEndPrintedSubBrokenPendingIds": { to: ["ice"] },
    });
  });

  it("Mirāju: an encounter that ends with its subroutine unbroken is not noted (CR 6.5.7a, 6.9.3e)", () => {
    const s = encountering("miraju");
    notesNothing(
      s,
      "encounter ends with its printed subroutine broken (Mirāju)",
      { iceId: "ice" },
    );
  });
});

describe("pass ice (CR 6.9.4a)", () => {
  it("Khan's first ice passed each turn is noted (CR 6.9.4a)", () => {
    const s = startRunAt(open(), "hq", "movement", 0);
    setIdentity(s, "runner", "khan-savvy-skiptracer");
    const before = snapshot(s);
    note(s, "first ice passed each turn (Khan)", { iceId: "wall" });
    expectStateDelta(before, s, {
      "turn.firstPassIceMetPending": { to: true },
    });
  });

  it("Persephone: passing rezzed ice is noted, and unrezzed ice is not (CR 6.9.4a)", () => {
    const s = startRunAt(open(), "hq", "movement", 0);
    active(s, "persephone", "runner:installed", "per");
    rezWall(s);
    notesNothing(s, "passing unrezzed ice", { iceId: "wall" });
    const before = snapshot(s);
    note(s, "passing rezzed ice", { iceId: "wall" });
    expectStateDelta(before, s, {
      "turn.passRezzedIceMetPending": { to: true },
    });
  });

  it("Code Replicator: passing rezzed ice protecting its server is noted (CR 6.9.4a)", () => {
    const s = startRunAt(open(), "hq", "movement", 0);
    active(s, "code-replicator", "server:hq:root", "cr");
    rezWall(s);
    const before = snapshot(s);
    note(s, "passing rezzed ice protecting this server (Code Replicator)", {
      iceId: "wall",
    });
    expectStateDelta(before, s, {
      "turn.passProtectingServerPendingIds": { to: ["hq"] },
    });
  });

  it("Caprice Nisei: passing all ice protecting its server is noted (CR 6.9.4a)", () => {
    const s = startRunAt(open(), "hq", "movement", null);
    active(s, "caprice-nisei", "server:hq:root", "cap");
    const before = snapshot(s);
    note(s, "passing all ice protecting the server");
    expectStateDelta(before, s, {
      "turn.passAllIceProtectingServerPendingIds": { to: ["hq"] },
    });
  });
});

describe("approach the server (CR 6.9.4g)", () => {
  const approach =
    "when the Runner approaches the server (Nanisivik Grid, Mti Mwekundu)";
  it("Nanisivik Grid in the root of the attacked server is noted (CR 6.9.4g)", () => {
    const s = startRunAt(open(), "hq", "movement", null);
    active(s, "nanisivik-grid", "server:hq:root", "nan");
    const before = snapshot(s);
    note(s, approach);
    expectStateDelta(before, s, {
      "turn.approachServerPendingIds": { to: ["nan"] },
    });
  });

  it("Nanisivik Grid in another server's root is not noted (CR 6.9.4g)", () => {
    const s = startRunAt(open(), "hq", "movement", null);
    active(s, "nanisivik-grid", "server:rd:root", "nan");
    notesNothing(s, approach);
  });
});

describe("the run is successful (CR 6.9.5a)", () => {
  it("Datasucker's 'whenever you make a successful run' is noted (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "datasucker", "runner:installed", "ds");
    note(s, "whenever the Runner makes a successful run");
    expect(s.turn.successfulRunPendingIds).toContain("ds");
  });

  const whenever = "whenever the Runner makes a successful run";
  it("World Tree: the first successful run each turn is noted, and once its once is used, a later one is not (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "world-tree", "runner:installed", "wt");
    note(s, whenever);
    expect(s.turn.successfulRunPendingIds).toContain("wt");
    const later = startRunAt(open(), "hq", "breach", null);
    active(later, "world-tree", "runner:installed", "wt");
    later.turn.onSuccessfulRunFiredIds.push("wt");
    note(later, whenever);
    expect(later.turn.successfulRunPendingIds ?? []).not.toContain("wt");
  });

  it("Adrian Seis in the root of the attacked server is noted when rezzed, and not while unrezzed (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "adrian-seis", "server:hq:root", "seis");
    note(s, whenever);
    expect(s.turn.successfulRunPendingIds).toContain("seis");
    const off = startRunAt(open(), "hq", "breach", null);
    putCard(off, "adrian-seis", "server:hq:root", { id: "seis" });
    note(off, whenever);
    expect(off.turn.successfulRunPendingIds ?? []).not.toContain("seis");
  });

  const chakana = "successful run on R&D (Chakana)";
  it("Chakana: a successful run on R&D is noted, and one on HQ is not (CR 6.9.5a)", () => {
    const hq = startRunAt(open(), "hq", "breach", null);
    active(hq, "chakana", "runner:installed", "ck");
    notesNothing(hq, chakana);
    const s = startRunAt(open(), "rd", "breach", null);
    active(s, "chakana", "runner:installed", "ck");
    const before = snapshot(s);
    note(s, chakana);
    expectStateDelta(before, s, {
      "turn.successfulRunOnRdPendingIds": { to: ["ck"] },
    });
  });

  const rng = "first successful HQ or R&D run each turn (RNG Key)";
  it("RNG Key: the first successful HQ or R&D run is noted, once a turn (CR 6.9.5a)", () => {
    // Before the Success Phase, so the turn's first HQ or R&D success has
    // not been noted yet.
    const s = startRunAt(open(), "rd", "movement", null);
    active(s, "rng-key", "runner:installed", "rng");
    const before = snapshot(s);
    note(s, rng);
    expectStateDelta(before, s, {
      "turn.dtwnFirstSuccessfulHqOrRdFired": { to: true },
      "turn.firstSuccessfulHqOrRdRunMetPending": { to: true },
    });
    // Once a turn: a second note changes nothing.
    notesNothing(s, rng);
  });

  it("RNG Key: a successful run on Archives is not an HQ or R&D run (CR 6.9.5a)", () => {
    const s0 = board(0, false);
    const s = startRunAt(s0, "archives", "movement", null);
    active(s, "rng-key", "runner:installed", "rng");
    notesNothing(s, rng);
  });

  it("PAN-Weave: the first successful HQ run each turn is noted when the step says so (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "pan-weave", "runner:installed", "pw");
    notesNothing(s, "first successful HQ run each turn (PAN-Weave)");
    const before = snapshot(s);
    note(s, "first successful HQ run each turn (PAN-Weave)", {
      firstSuccessfulHq: true,
    });
    expectStateDelta(before, s, {
      "turn.firstSuccessfulHqRunMetPending": { to: true },
    });
  });

  it("Zenit Chip JZ-2MJ: the first successful central run each turn is noted when the step says so (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "zenit-chip-jz-2mj", "runner:installed", "zen");
    notesNothing(s, "first successful central run each turn (Zenit)");
    const before = snapshot(s);
    note(s, "first successful central run each turn (Zenit)", {
      firstSuccessfulCentral: true,
    });
    expectStateDelta(before, s, {
      "turn.firstSuccessfulCentralRunMetPending": { to: true },
    });
  });
});

describe("the run ends (CR 6.9.6d)", () => {
  it("Dedicated Response Team: a successful run ends (CR 6.9.6d)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "dedicated-response-team", `server:${newRemote(s)}:root`, "drt");
    const before = snapshot(s);
    note(s, "a successful run ends (Dedicated Response Team, Conduit)");
    expectStateDelta(before, s, {
      "turn.successfulRunEndPendingIds": { to: ["drt"] },
    });
  });

  it("Conduit: a successful run ends, for an installed Runner card (CR 6.9.6d, 1.8.3a)", () => {
    const s = startRunAt(open(), "rd", "breach", null);
    active(s, "conduit", "runner:installed", "cnd");
    const before = snapshot(s);
    note(s, "a successful run ends (Dedicated Response Team, Conduit)");
    expectStateDelta(before, s, {
      "turn.successfulRunEndPendingIds": { to: ["cnd"] },
    });
  });

  it("Doppelgänger: a successful run ends, once per turn (CR 6.9.6d)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "doppelganger", "runner:installed", "dop");
    const before = snapshot(s);
    note(s, "once per turn, a successful run ends (Doppelgänger)");
    expectStateDelta(before, s, {
      "turn.successfulRunEndOncePendingIds": { to: ["dop"] },
    });
  });
});

/** Archives protected by one unrezzed `defId` the Runner has just passed. */
function passedOnArchives(defId: string): GameState {
  const s0 = open();
  putCard(s0, defId, "server:archives:ice", { id: "ice" });
  const s = startRunAt(s0, "archives", "movement", 0);
  rezWall(s, "ice");
  return s;
}

describe("pass ice, by the ice passed (CR 6.9.4a)", () => {
  const phoneutria = "when this ice is passed (Phoneutria)";
  it("Phoneutria: passing it is noted when it is rezzed, not when it is unrezzed (CR 6.9.4a)", () => {
    const s = passedOnArchives("phoneutria");
    const before = snapshot(s);
    note(s, phoneutria, { iceId: "ice" });
    expectStateDelta(before, s, {
      "turn.passIceOnPassPendingIds": { to: ["ice"] },
    });
    const unrezzed = passedOnArchives("phoneutria");
    unrezzed.cards["ice"]!.rezzed = false;
    notesNothing(unrezzed, phoneutria, { iceId: "ice" });
  });

  it("Pichação hosted on the passed ice is noted (CR 6.9.4a)", () => {
    const s = startRunAt(open(), "hq", "movement", 0);
    rezWall(s);
    const pich = active(s, "pichacao", "runner:installed", "pich");
    pich.hostId = "wall";
    const before = snapshot(s);
    note(s, "passing the host ice (Pichação)", { iceId: "wall" });
    expectStateDelta(before, s, {
      "turn.passHostPendingIceIds": { to: ["wall"] },
    });
  });

  const sisyphus = "first rezzed code gate or sentry passed (Sisyphus)";
  it("Sisyphus Protocol: passing a rezzed code gate is noted, and the ice is kept for its re-encounter (CR 6.9.4a)", () => {
    const s = passedOnArchives("enigma");
    active(s, "sisyphus-protocol", "corp:score", "sis");
    const before = snapshot(s);
    note(s, sisyphus, { iceId: "ice" });
    expectStateDelta(before, s, {
      "turn.sisyphusPassMetPending": { to: true },
      "run.pendingReencounterIceId": { to: "ice" },
    });
  });

  it("Sisyphus Protocol: a barrier is neither a code gate nor a sentry (CR 6.9.4a)", () => {
    const s = passedOnArchives("ice-wall");
    active(s, "sisyphus-protocol", "corp:score", "sis");
    notesNothing(s, sisyphus, { iceId: "ice" });
  });
});

describe("the encounter ends, by the ice (CR 6.9.3e)", () => {
  it("Cloud Eater: an encounter with it ends after it was rezzed this turn (CR 6.9.3e)", () => {
    const s0 = board();
    const ice = putCard(s0, "cloud-eater", "server:archives:ice", {
      id: "ice",
    });
    ice.rezzed = true;
    ice.faceup = true;
    const s = startRunAt(s0, "archives", "encounter_ice", 0);
    const row = "encounter with ice rezzed this turn ends (Cloud Eater)";
    notesNothing(s, row, { iceId: "ice" });
    s.turn.rezzedThisTurnIds = ["ice"];
    const before = snapshot(s);
    note(s, row, { iceId: "ice" });
    expectStateDelta(before, s, {
      "turn.encounterEndRezzedThisTurnPendingIds": { to: ["ice"] },
    });
  });
});

describe("the run is successful, by the server (CR 6.9.5a)", () => {
  const upgrades = "successful run on this server (Corp upgrades)";
  it("Will-o'-the-Wisp in the root of the attacked server is noted (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "will-o-the-wisp", "server:hq:root", "wisp");
    note(s, upgrades);
    expect(s.turn.successfulRunServerPending?.map((m) => m.cardId)).toEqual([
      "wisp",
    ]);
  });

  it("Will-o'-the-Wisp in another server's root is not noted (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "will-o-the-wisp", "server:rd:root", "wisp");
    notesNothing(s, upgrades);
  });

  const other = "successful run on another server (Sacrifice Zone)";
  it("Sacrifice Zone Expansion in another server is noted once a turn, and not on its own server (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "sacrifice-zone-expansion", `server:${newRemote(s)}:root`, "sz");
    const before = snapshot(s);
    note(s, other);
    expectStateDelta(before, s, {
      "turn.otherServerSuccessPendingIds": { to: ["sz"] },
      "turn.otherServerSuccessAbilityUsedIds": { to: ["sz"] },
    });
    const start = open();
    const server = newRemote(start);
    active(start, "sacrifice-zone-expansion", `server:${server}:root`, "sz");
    const own = startRunAt(start, server, "breach", null);
    notesNothing(own, other);
  });

  const virtuoso = "first successful run on the mark each turn (Virtuoso)";
  it("Virtuoso: the first successful run on the mark is noted, and a run on another server is not (CR 6.9.5a)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "virtuoso", "runner:installed", "vir");
    placeMark(s, "rd", "vir");
    notesNothing(s, virtuoso);
    placeMark(s, "hq", "vir");
    const before = snapshot(s);
    note(s, virtuoso);
    expectStateDelta(before, s, {
      "turn.successfulMarkRunThisTurn": { to: true },
      "turn.firstSuccessfulMarkRunMetPending": { to: true },
    });
  });
});

describe("the run is unsuccessful (CR 6.9.6c)", () => {
  it("Georgia Emelyov in the root of the attacked server is noted (CR 6.9.6c)", () => {
    const s = startRunAt(open(), "hq", "movement", null);
    active(s, "georgia-emelyov", "server:hq:root", "geo");
    const before = snapshot(s);
    note(s, "unsuccessful run on this server (Corp upgrades)");
    expectStateDelta(before, s, {
      "turn.unsuccessfulRunServerPendingIds": { to: ["geo"] },
    });
  });

  it("John Masanori: the first unsuccessful run each turn is noted when the step says so (CR 6.9.6c)", () => {
    const s = startRunAt(open(), "hq", "movement", null);
    active(s, "john-masanori", "runner:installed", "jm");
    const row = "first unsuccessful run each turn (John Masanori)";
    notesNothing(s, row);
    const before = snapshot(s);
    note(s, row, { firstUnsuccessful: true });
    expectStateDelta(before, s, {
      "turn.firstUnsuccessfulRunMetPending": { to: true },
    });
  });
});

describe("the run ends, on R&D (CR 6.9.6d)", () => {
  const psych = "first successful R&D run ends each turn (Psych Mike)";
  it("Psych Mike: a successful R&D run ends, with its accesses kept for the ability (CR 6.9.6d)", () => {
    const s = startRunAt(open(), "rd", "breach", null);
    active(s, "psych-mike", "runner:installed", "pm");
    const before = snapshot(s);
    note(s, psych);
    expectStateDelta(before, s, {
      "turn.rdAccessesInEndedRun": { to: 0 },
      "turn.firstSuccessfulRdRunEndMetPending": { to: true },
    });
  });

  it("Psych Mike: a successful HQ run is not an R&D run (CR 6.9.6d)", () => {
    const s = startRunAt(open(), "hq", "breach", null);
    active(s, "psych-mike", "runner:installed", "pm");
    notesNothing(s, psych);
  });
});

describe("rows noted by playing the run (CR 6.9.3a)", () => {
  it("Nasir Meidan: encountering ice the Corp rezzed during its approach is noted (CR 6.9.3a)", () => {
    const s0 = open();
    setIdentity(s0, "runner", "nasir-meidan-cyber-explorer");
    s0.corp.credits = 10;
    s0.runner.credits = 5;
    let s = startRunAt(s0, "hq", "approach_ice", 0);
    for (let i = 0; i < 20 && !s.run?.encounter; i++) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "rez_ice" && a.cardId === "wall") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      const r = applyAction(s, next);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    expect(s.run?.iceRezzedDuringApproachId).toBe("wall");
    expect(s.run?.encounter?.iceId).toBe("wall");
    // Its ability resolved: the Runner's credits are Ice Wall's rez cost.
    expect(s.runner.credits).toBe(1);
  });

  it("Compile: its first encounter this run is noted when the run meets its first ice (CR 6.9.3a)", () => {
    let s = board();
    putCard(s, "compile", "runner:grip", { id: "cmp" });
    s.runner.credits = 10;
    const r = applyAction(s, {
      type: "play_event",
      cardId: "cmp",
      serverId: "hq",
    });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    for (let i = 0; i < 20 && !s.run?.encounter && !s.pendingChoice; i++) {
      const next = legalActions(s).find((a) => a.type === "pass_window");
      if (!next) break;
      const p = applyAction(s, next);
      if (!p.ok) throw new Error(p.error);
      s = p.state;
    }
    expect(s.run?.compileFirstEncounterFired).toBe(true);
  });
});
