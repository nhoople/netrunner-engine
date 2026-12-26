/**
 * Official rulings on identities, TL-rulings-3b batch identity-1 (CR audit
 * tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves; the expected values come from the
 * printed text and the CR (v26.03), not from the engine. A test the engine
 * fails is skipped, with its rule and area in the title.
 *
 * Ampère: Cybernetics For Anyone (ruling 1) is about building a deck, so no
 * game reaches it.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
  payWith,
} from "../helpers/game.js";
import { accessFromHq, putCard, replaceIdentity } from "../helpers/setup.js";
import {
  atCorpAction,
  drive,
  must,
  optionIds,
  paidAbility,
  pick,
} from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/** A Corp identity whose one ability (bioroid ice strength) acts in none of these games. */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/** Pass priority once, whoever has it. */
const pass = (s: GameState) => must(s, { type: "pass_window" });

/** The card whose ability opened the choice, or undefined with no choice open. */
const chooserCard = (s: GameState) => s.pendingChoice?.sourceId;

/** Pick the open choice's option whose label matches (an order choice names the card, not an id). */
function pickLabel(s: GameState, label: RegExp): GameState {
  const option = s.pendingChoice?.options.find((o) => label.test(o.label));
  expect(option, `an option that names ${label}`).toBeDefined();
  return must(s, { type: "choose_option", optionId: option!.id });
}

/** Walk the run on until the Runner is encountering ice. */
const toEncounter = (s: GameState) =>
  drive(s, (x) => x.run?.phase === "encounter_ice");

/** The Runner approaches the ice at `position` and passes; the Corp rezzes it. */
function rezOnApproach(
  s: GameState,
  server: ServerId,
  position: number,
  iceId: string,
): GameState {
  s = startRun(s, server, "approach_ice", position);
  return must(pass(s), { type: "rez_ice", cardId: iceId });
}

/** The remote servers that hold a card. */
const remotes = (s: GameState) =>
  Object.values(s.servers).filter(
    (server) =>
      server.kind === "remote" && server.ice.length + server.root.length > 0,
  );

/** Whether the Corp may install `cardId` in a new remote now. */
const newRemoteFor = (s: GameState, cardId: string) =>
  legalActions(s).find(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.destination.kind === "new_remote",
  );

/** Whether a run on `serverId` is legal now. */
const mayRun = (s: GameState, serverId: ServerId) =>
  legalActions(s).some(
    (a) => a.type === "basic_run" && a.serverId === serverId,
  );

/** What a seat sees of an installed root card (title null when hidden). */
const seenRoot = (s: GameState, seat: "corp" | "runner", server: ServerId) =>
  getPublicView(s, seat).servers.find((x) => x.id === server)?.root;

describe("419: Amoral Scammer (CR 8.5.15, 8.1.2e, 1.16.3a, 9.6.5a)", () => {
  function withBuildingBlocks(): GameState {
    const s = newGame({
      runnerIdentity: "419-amoral-scammer",
      hq: ["building-blocks", "ice-wall", "pad-campaign"],
    });
    // Enough for Building Blocks and 419's 1; how the Corp has it is not the point.
    s.corp.credits = 10;
    return s;
  }

  it.skip("419: Building Blocks installs Ice Wall unrezzed first, so 419 can expose it before it is rezzed for free (ruling 2; filed, area 11, CR 1.21.4: the ice is already rezzed when 419 is offered)", () => {
    let s = play(withBuildingBlocks(), "building-blocks-1");
    s = pick(pick(s, "ice-wall-1"), "install-dest:hq");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    s = pick(s, "accept");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, "expose");
    expect(
      getPublicView(s, "runner").reveals.some(
        (r) =>
          r.revealedBy === "runner" &&
          r.cards.some((c) => c.defId === "ice-wall"),
      ),
    ).toBe(true);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(5);
  });

  it("419: control, after an earlier install this turn Building Blocks gives 419 no trigger (ruling 2)", () => {
    let s = corpInstall(withBuildingBlocks(), "pad-campaign-1", "new");
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = play(pick(s, "decline"), "building-blocks-1");
    s = pick(pick(s, "ice-wall-1"), "install-dest:hq");
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["ice-wall-1"]!.zone).toBe("server:hq:ice");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(5);
  });
});

describe("A Teia: IP Recovery, remote limit (CR 4.6.8f, 10.3.1e, 9.2.9)", () => {
  const TEIA = "a-teia-ip-recovery";
  const NONE = "choose-cards-done";

  /**
   * The Runner runs with Inside Job; the Corp rezzes Architect, which is
   * bypassed, so its subroutines (which install cards) do not resolve.
   */
  function rezArchitect(s: GameState, server: ServerId): GameState {
    s = act(s, {
      type: "play_event",
      cardId: "inside-job-1",
      serverId: server,
    });
    s = drive(s, (x) => x.run?.phase === "approach_ice");
    s = must(pass(s), { type: "rez_ice", cardId: "architect-1" });
    s = passRun(s);
    expect(s.cards["architect-1"]!.rezzed).toBe(true);
    return s;
  }

  /** Answer the open keep-a-server choice for each server in turn. */
  function keep(s: GameState, servers: ServerId[]): GameState {
    for (const server of servers) {
      expect(s.pendingChoice?.chooser).toBe("corp");
      s = pick(s, server);
    }
    return s;
  }

  it.skip("A Teia: when Employee Strike ends with 3 remotes, the Corp may keep the two without the rezzed Architect, and Architect goes to Archives (ruling 1; filed, cut C, CR 4.6.8f: the limit still applies while Employee Strike is active)", () => {
    let s = newGame({
      corpIdentity: TEIA,
      hq: [
        "architect",
        "pad-campaign",
        "nico-campaign",
        "paywall-implementation",
      ],
      grip: ["employee-strike", "inside-job"],
    });
    // Credits for Architect's rez; how the Corp has them is not the point.
    s.corp.credits = 20;
    s = act(s, {
      type: "basic_install",
      cardId: "architect-1",
      destination: { kind: "new_remote" },
    });
    s = pick(s, NONE);
    const guarded = serverOf(s, "architect-1");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = play(toRunnerAction(s), "employee-strike-1");
    s = rezArchitect(s, guarded);
    s = toCorpAction(s);
    const third = newRemoteFor(s, "nico-campaign-1");
    expect(third, "a third remote under Employee Strike").toBeDefined();
    s = play(act(s, third!), "paywall-implementation-1");
    s = keep(s, [
      serverOf(s, "pad-campaign-1"),
      serverOf(s, "nico-campaign-1"),
    ]);
    expect(s.cards["architect-1"]!.zone).toBe("corp:archives");
    expect(s.cards["pad-campaign-1"]!.zone).toMatch(/^server:/);
    expect(s.cards["nico-campaign-1"]!.zone).toMatch(/^server:/);
  });

  /** Extract, with a rezzed Architect and PAD Campaign installed. */
  function extract(): GameState {
    let s = newGame({
      corpIdentity: TEIA,
      hq: ["architect", "pad-campaign", "extract"],
      grip: ["inside-job"],
    });
    s.corp.credits = 20; // for Architect's rez, not the point of the test
    s = corpInstall(s, "architect-1", { ice: "hq" });
    s = pick(corpInstall(s, "pad-campaign-1", "new"), NONE);
    s = rezArchitect(toRunnerAction(s), "hq");
    s = play(toCorpAction(s), "extract-1");
    expect(chooserCard(s)).toBe("extract-1");
    return s;
  }

  it("A Teia: control, Extract, which trashes a card the Corp chooses, cannot trash the rezzed Architect but can trash PAD Campaign (ruling 1; CR 1.2.2)", () => {
    let s = extract();
    if (optionIds(s).includes("trash:architect-1")) {
      s = pick(s, "trash:architect-1");
      expect(s.cards["architect-1"]!.zone).toBe("server:hq:ice");
    }
    s = pick(extract(), "trash:pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    expect(s.cards["architect-1"]!.zone).toBe("server:hq:ice");
  });

  it.skip("A Teia: control, Extract does not let the Corp choose the rezzed Architect to gain 3 credits (ruling 1; filed, area 10, CR 1.16.1b: Architect may be chosen, stays installed, and the 3 credits are gained)", () => {
    const ids = optionIds(extract());
    expect(ids).toContain("trash:pad-campaign-1");
    expect(ids).not.toContain("trash:architect-1");
  });

  it.skip("A Teia: when Employee Strike ends with 4 remotes, the Corp keeps exactly 2 and the rest is trashed, ice and root (ruling 2; filed, cut C, CR 4.6.8f: the limit still applies while Employee Strike is active)", () => {
    let s = newGame({
      corpIdentity: TEIA,
      hq: [
        "pad-campaign",
        "ice-wall",
        "marilyn-campaign",
        "nico-campaign",
        "rashida-jaheem",
        "paywall-implementation",
      ],
      grip: ["employee-strike"],
    });
    s = pick(corpInstall(s, "pad-campaign-1", "new"), NONE);
    const both = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ice-wall-1", { ice: both });
    s = corpInstall(s, "marilyn-campaign-1", "new");
    s = play(toRunnerAction(s), "employee-strike-1");
    s = toCorpAction(endTurn(s));
    for (const id of ["nico-campaign-1", "rashida-jaheem-1"]) {
      const install = newRemoteFor(s, id);
      expect(install, `a new remote for ${id}`).toBeDefined();
      s = toCorpAction(act(s, install!));
    }
    s = play(s, "paywall-implementation-1");
    s = keep(s, [
      serverOf(s, "nico-campaign-1"),
      serverOf(s, "rashida-jaheem-1"),
    ]);
    // Two are kept and no more is asked, of either player.
    expect(s.pendingChoice).toBeNull();
    expect(remotes(s)).toHaveLength(2);
    for (const id of ["pad-campaign-1", "ice-wall-1", "marilyn-campaign-1"]) {
      expect(s.cards[id]!.zone).toBe("corp:archives");
    }
  });

  it("A Teia: control, with 2 remotes when Employee Strike ends nothing is chosen or trashed (ruling 2)", () => {
    let s = newGame({
      corpIdentity: TEIA,
      hq: ["pad-campaign", "nico-campaign", "paywall-implementation"],
      grip: ["employee-strike"],
    });
    s = pick(corpInstall(s, "pad-campaign-1", "new"), NONE);
    s = corpInstall(s, "nico-campaign-1", "new");
    s = play(toRunnerAction(s), "employee-strike-1");
    s = play(toCorpAction(endTurn(s)), "paywall-implementation-1");
    expect(s.cards["employee-strike-1"]!.zone).toBe("runner:heap");
    expect(s.pendingChoice).toBeNull();
    expect(remotes(s)).toHaveLength(2);
    expect(s.corp.discardPile).toEqual([]);
  });

  /** Mitosis has just installed PAD Campaign in the first remote. */
  function firstMitosisCard(): GameState {
    const s = newGame({
      corpIdentity: TEIA,
      hq: ["mitosis", "pad-campaign", "nico-campaign", "rashida-jaheem"],
    });
    let next = pick(play(s, "mitosis-1"), "pad-campaign-1");
    // The server for the first card, when it is asked.
    if (optionIds(next).some((id) => id.startsWith("install-dest:"))) {
      next = pick(next, "install-dest:__new_remote__");
    }
    return next;
  }

  it("A Teia: with Mitosis its extra install comes right after the first card, and using it leaves no room for the second (ruling 3; CR 8.5.5, 9.11.4b, 9.6.5a)", () => {
    let s = firstMitosisCard();
    expect(remotes(s)).toHaveLength(1);
    expect(chooserCard(s)).toBe("a-teia-ip-recovery-1");
    s = pick(pick(s, "nico-campaign-1"), "install-dest:");
    expect(remotes(s)).toHaveLength(2);
    // Whatever Mitosis still asks, its second card cannot make a third remote.
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const second = optionIds(s).find((id) => id.includes("rashida-jaheem-1"));
      s = pick(s, second ?? optionIds(s)[0]!);
    }
    expect(s.pendingChoice).toBeNull();
    expect(remotes(s)).toHaveLength(2);
    expect(s.cards["rashida-jaheem-1"]!.zone).toBe("corp:hq");
    expect(s.cards["pad-campaign-1"]!.advancementCounters).toBe(2);
    expect(s.cards["nico-campaign-1"]!.advancementCounters ?? 0).toBe(0);
  });

  it("A Teia: control, declining it lets Mitosis make the second remote, and it is not offered again after that card (ruling 3; CR 8.5.5, 9.11.4b, 9.6.5a)", () => {
    let s = pick(firstMitosisCard(), NONE);
    s = pick(s, "nico-campaign-1");
    if (s.pendingChoice) s = pick(s, "install-dest:__new_remote__");
    expect(s.pendingChoice).toBeNull();
    expect(remotes(s)).toHaveLength(2);
    expect(s.cards["pad-campaign-1"]!.advancementCounters).toBe(2);
    expect(s.cards["nico-campaign-1"]!.advancementCounters).toBe(2);
  });

  /** On the Runner's turn, Tatu-Bola on `where` is passed and swapped with Enigma. */
  function swapTatuBola(where: "remote" | "hq"): {
    s: GameState;
    server: ServerId;
    corpBefore: number;
  } {
    let s = newGame({
      corpIdentity: TEIA,
      hq: ["ice-wall", "tatu-bola", "pad-campaign", "enigma", "palisade"],
      grip: ["corroder"],
    });
    s.corp.credits = 20; // for the installs and the rez, not the point
    s = act(s, {
      type: "basic_install",
      cardId: "ice-wall-1",
      destination: { kind: "new_remote" },
    });
    // A Teia's own second install makes the other remote.
    s = pick(pick(s, "pad-campaign-1"), "install-dest:__new_remote__");
    const server = where === "hq" ? "hq" : serverOf(s, "ice-wall-1");
    s = corpInstall(s, "tatu-bola-1", { ice: server });
    s = runnerInstall(endTurn(s), "corroder-1");
    s = startRun(s, server, "encounter_ice", 0, { rez: ["tatu-bola-1"] });
    const corpBefore = s.corp.credits;
    s = must(
      s,
      legalActions(s).find((a) => a.type === "break_subroutine")!,
    );
    s = drive(s, (x) => x.run?.phase === "success");
    expect(chooserCard(s)).toBe("tatu-bola-1");
    s = pick(s, "swap");
    if (chooserCard(s) === "tatu-bola-1") s = pick(s, "enigma-1");
    expect(s.cards["tatu-bola-1"]!.zone).toBe("corp:hq");
    expect(s.cards["enigma-1"]!.zone).toBe(`server:${server}:ice`);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.servers[server]!.ice[0]).toBe("enigma-1");
    return { s, server, corpBefore };
  }

  it("A Teia: ice that Tatu-Bola swaps in on a remote is installed there, so the Corp may install a card in the other remote for free (ruling 4; CR 8.8.4b)", () => {
    const { s: swapped, server, corpBefore } = swapTatuBola("remote");
    let s = swapped;
    expect(chooserCard(s)).toBe("a-teia-ip-recovery-1");
    s = pick(s, "palisade-1");
    const other = serverOf(s, "pad-campaign-1");
    expect(other).not.toBe(server);
    if (s.pendingChoice) {
      expect(optionIds(s)).not.toContain(`install-dest:${server}`);
      s = pick(s, `install-dest:${other}`);
    }
    expect(s.cards["palisade-1"]!.zone).toBe(`server:${other}:ice`);
    expect(s.corp.credits).toBe(corpBefore + 4);
  });

  it("A Teia: control, the same swap on HQ does not trigger it (ruling 4; CR 8.8.4b)", () => {
    const { s, corpBefore } = swapTatuBola("hq");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(corpBefore + 4);
    expect(s.cards["palisade-1"]!.zone).toBe("corp:hq");
  });
});

describe("AgInfusion: New Miracles for a New World (CR 6.3.2a, 6.1.2b, 6.1.2c)", () => {
  /**
   * Front Company is rezzed in a remote behind a rezzed Ice Wall and an
   * unrezzed Palisade protects HQ. It is the Runner's second turn, before
   * the first run.
   */
  function secondTurn(): { s: GameState; remote: ServerId } {
    let s = newGame({
      corpIdentity: "aginfusion-new-miracles-for-a-new-world",
      hq: ["front-company", "ice-wall", "palisade"],
    });
    s = rez(corpInstall(s, "front-company-1", "new"), "front-company-1");
    const remote = serverOf(s, "front-company-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = corpInstall(s, "palisade-1", { ice: "hq" });
    // Turn 1: the first run is on R&D, the second meets Ice Wall.
    s = act(endTurn(s), { type: "basic_run", serverId: "rd" });
    s = startRun(s, remote, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = toCorpAction(endTurn(toRunnerAction(passRun(s))));
    return { s: endTurn(s), remote };
  }

  /** The turn's first run approaches Palisade; the Corp trashes it and moves the run to the remote. */
  function redirected(): { s: GameState; remote: ServerId } {
    const { s: start, remote } = secondTurn();
    // Control: Front Company stops a first run on the remote.
    expect(mayRun(start, remote)).toBe(false);
    expect(mayRun(start, "hq")).toBe(true);
    let s = pass(startRun(start, "hq", "approach_ice", 0));
    s = must(s, paidAbility(s, "aginfusion-new-miracles-for-a-new-world-1")!);
    expect(optionIds(s)).toContain(`server:${remote}`);
    return { s: pick(s, `server:${remote}`), remote };
  }

  it("AgInfusion: the first run of the turn may be moved to a remote under Front Company, though it could not start there (ruling 4)", () => {
    const { s, remote } = redirected();
    expect(s.cards["palisade-1"]!.zone).toBe("corp:archives");
    expect(s.run?.attackedServerId).toBe(remote);
  });

  it.skip("AgInfusion: the Runner moved to the remote encounters its rezzed outermost ice (ruling 4; filed, area 11, CR 1.14.5: the Runner passes the new server's ice without an encounter)", () => {
    const { s: moved, remote } = redirected();
    const s = drive(moved, (x) => !x.run || x.run.phase === "encounter_ice");
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.run?.attackedServerId).toBe(remote);
    expect(s.run?.position).toBe(0);
  });
});

describe("Arissana Rocha Nahu: Street Artist (CR 1.13.1a, 1.13.6c, 9.2.7a, 6.9.2b)", () => {
  const ARISSANA = "arissana-rocha-nahu-street-artist";

  /** The Runner accessed Chrysalis in HQ, encounters it, and uses Arissana's ability. */
  function duringChrysalis(ice: string[]): GameState {
    let s = newGame({
      runnerIdentity: ARISSANA,
      hq: ["chrysalis", ...ice],
      grip: ["botulus"],
    });
    for (const defId of ice) {
      s = corpInstall(s, `${defId}-1`, { ice: "archives" });
    }
    s = startRun(endTurn(s), "hq", "breach", null);
    s = toEncounter(accessFromHq(s, "chrysalis-1"));
    expect(s.run?.phase).toBe("encounter_ice");
    return must(s, paidAbility(s, `${ARISSANA}-1`)!);
  }

  it("Arissana Rocha Nahu: encountering Chrysalis from HQ with no ice installed, Botulus has no host and cannot be installed (ruling 1)", () => {
    const s = duringChrysalis([]);
    const ids = optionIds(s);
    // Marjanah, a program that needs no host, shows the ability is usable.
    expect(ids.some((id) => id.includes("runner-program-1"))).toBe(true);
    expect(ids.some((id) => id.includes("botulus-1"))).toBe(false);
    expect(s.cards["botulus-1"]!.zone).toBe("runner:grip");
  });

  it("Arissana Rocha Nahu: control, with ice installed Botulus may go on that ice, but still not on Chrysalis (ruling 1)", () => {
    let s = pick(duringChrysalis(["ice-wall", "enigma"]), "botulus-1");
    const ids = optionIds(s);
    expect(ids.some((id) => id.includes("ice-wall-1"))).toBe(true);
    expect(ids.some((id) => id.includes("enigma-1"))).toBe(true);
    expect(ids.some((id) => id.includes("chrysalis"))).toBe(false);
    s = pick(s, "ice-wall-1");
    expect(s.cards["botulus-1"]!.hostId).toBe("ice-wall-1");
  });

  /** The Runner approaches an unrezzed Ice Wall protecting HQ. */
  function approaching(): GameState {
    let s = newGame({
      runnerIdentity: ARISSANA,
      hq: ["pad-campaign", "ice-wall"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "pad-campaign-1", "new");
    return startRun(s, "hq", "approach_ice", 0);
  }

  it("Arissana Rocha Nahu: when the Runner and then the Corp pass on approach, the unrezzed ice is passed, and her ability is next usable after it (ruling 2; CR 9.2.7a, 6.9.2c, 6.9.4a, 6.9.4b)", () => {
    let s = approaching();
    // Before passing priority she may use it.
    expect(paidAbility(s, `${ARISSANA}-1`)).toBeDefined();
    s = pass(s);
    expect(paidAbility(s, `${ARISSANA}-1`)).toBeUndefined();
    s = pass(s);
    expect(s.run?.phase).toBe("movement");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    s = pick(must(s, paidAbility(s, `${ARISSANA}-1`)!), "corroder-1");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
  });

  it("Arissana Rocha Nahu: control, after the Corp acts in that window the Runner has priority again while still approaching the ice (ruling 2; CR 9.2.7a, 6.9.2b)", () => {
    let s = pass(approaching());
    s = must(s, { type: "rez_asset", cardId: "pad-campaign-1" });
    // The Corp may keep acting until it passes (CR 9.2.7f).
    if (!paidAbility(s, `${ARISSANA}-1`)) s = pass(s);
    expect(s.run?.phase).toBe("approach_ice");
    s = pick(must(s, paidAbility(s, `${ARISSANA}-1`)!), "corroder-1");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    expect(s.run?.phase).toBe("approach_ice");
  });
});

describe("AU Co.: The Gold Standard in Clones (CR 10.4.1, 9.2.8d, 9.6.5d, 1.15.2a)", () => {
  const AU = "au-co-the-gold-standard-in-clones";

  /**
   * The Corp's first action with AU Co. The engine offers AU Co.'s look on
   * turn 1 with 0 counters (filed, area 11), which `newGame` does not expect,
   * so this deals the same way and declines it.
   */
  function auGame(hq: string[], rd: string[], grip: string[]): GameState {
    let s = createInitialState();
    s.config.stopAfterFirstCycle = false;
    for (const defId of hq) putCard(s, defId, "corp:hq");
    rd.forEach((defId, index) => putCard(s, defId, "corp:rd", { index }));
    for (const defId of grip) putCard(s, defId, "runner:grip");
    replaceIdentity(s, "corp", putCard(s, AU, "corp:identity").id);
    s = must(s, { type: "keep_starting_hand" });
    s = must(s, { type: "keep_starting_hand" });
    s = drive(s, atCorpAction);
    if (s.pendingChoice) s = drive(pick(s, "decline"), atCorpAction);
    return s;
  }

  const counters = (s: GameState) => s.cards[`${AU}-1`]!.powerCounters ?? 0;

  /** The Runner takes basic actions; stop at the choices as the Corp's turn begins. */
  function toTurnBegin(s: GameState): GameState {
    s = endTurn(s);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    return drive(s, atCorpAction);
  }

  function semakSamun(): GameState {
    let s = auGame(["semak-samun"], [], ["sure-gamble", "sure-gamble"]);
    s = corpInstall(s, "semak-samun-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["semak-samun-1"] });
    s = drive(s, (x) => !x.run);
    expect(s.runner.hand).toHaveLength(3);
    return pickLabel(s, /3 net damage/);
  }

  it("AU Co.: the Runner who suffers Semak-samun's 3 net damage loses 3 cards and the run goes on (ruling 1)", () => {
    const s = semakSamun();
    expect(s.runner.hand).toHaveLength(0);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.run?.attackedServerId).toBe("hq");
  });

  it.skip("AU Co.: damage the Runner chooses to suffer from Semak-samun is not done by the Corp, so it gives no power counter (ruling 1; filed, area 10, CR 10.4.1: a power counter is placed)", () => {
    const s = semakSamun();
    expect(s.runner.discardPile).toHaveLength(3);
    expect(counters(s)).toBe(0);
  });

  it("AU Co.: control, the net damage Tithe does is done by the Corp and gives 1 power counter (ruling 1)", () => {
    let s = auGame(["tithe"], [], ["sure-gamble", "sure-gamble"]);
    s = corpInstall(s, "tithe-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tithe-1"] });
    s = drive(s, (x) => x.run?.phase !== "encounter_ice");
    expect(s.runner.discardPile).toHaveLength(1);
    expect(counters(s)).toBe(1);
  });

  /** Turn 2 begins with Reaper Function, Cohort Guidance Program and AU Co. (0 counters) to resolve. */
  function threeAtTurnBegin(): GameState {
    let s = auGame(
      ["reaper-function", "cohort-guidance-program", "hedge-fund"],
      ["hedge-fund", "ice-wall", "enigma", "palisade", "tithe"],
      ["sure-gamble", "sure-gamble"],
    );
    s = rez(corpInstall(s, "reaper-function-1", "new"), "reaper-function-1");
    s = rez(
      corpInstall(s, "cohort-guidance-program-1", "new"),
      "cohort-guidance-program-1",
    );
    s = toTurnBegin(s);
    expect(counters(s)).toBe(0);
    return s;
  }

  function reaperThenCohort(s: GameState): GameState {
    const handBefore = s.runner.hand.length;
    s = pick(pickLabel(s, /Reaper Function/), "trash-net");
    expect(s.runner.hand).toHaveLength(handBefore - 2);
    expect(counters(s)).toBe(1);
    const corpBefore = s.corp.credits;
    // The last ability left is not ordered, so it may already be asking.
    if (chooserCard(s) !== "cohort-guidance-program-1") {
      s = pickLabel(s, /Cohort Guidance Program/);
    }
    s = pick(pick(s, "trash-hq"), "trash-hq:hedge-fund-1");
    expect(s.cards["hedge-fund-1"]!.zone).toBe("corp:archives");
    expect(s.corp.credits).toBe(corpBefore + 2);
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:hq");
    expect(counters(s)).toBe(2);
    return s;
  }

  it("AU Co.: counters from Reaper Function and Cohort Guidance Program, resolved first as the turn begins, pay for its look the same turn (ruling 2; CR 9.2.8d, 1.16.11a, 9.1.2a)", () => {
    let s = reaperThenCohort(threeAtTurnBegin());
    s = pick(s, "look");
    expect(counters(s)).toBe(0);
    expect(optionIds(s)).toHaveLength(3);
    s = pick(s, "enigma-1");
    expect(s.cards["enigma-1"]!.zone).toBe("corp:archives");
    expect(s.cards["palisade-1"]!.zone).toBe("corp:hq");
    expect(s.cards["tithe-1"]!.zone).toBe("corp:hq");
  });

  it("AU Co.: control, resolved first with 0 counters it is not offered again once the 2 counters arrive (ruling 2; CR 9.2.8d)", () => {
    let s = pickLabel(threeAtTurnBegin(), /AU Co/);
    if (chooserCard(s) === `${AU}-1` && optionIds(s).includes("decline")) {
      s = pick(s, "decline");
    }
    s = drive(reaperThenCohort(s), atCorpAction);
    expect(s.pendingChoice).toBeNull();
    expect(atCorpAction(s)).toBe(true);
    expect(counters(s)).toBe(2);
  });

  it.skip("AU Co.: resolved first with 0 counters, its look is not offered, since the 2 counters cannot be removed (ruling 2; filed, area 11, CR 1.16.11a: the look is offered with 0 counters)", () => {
    const s = pickLabel(threeAtTurnBegin(), /AU Co/);
    expect(optionIds(s)).not.toContain("look");
  });

  const TOP3 = ["ice-wall", "enigma", "palisade"];

  /** AU Co. with 2 counters looks at Ice Wall, Enigma and Palisade and trashes `defId`. */
  function lookAndTrash(defId: string): GameState {
    let s = auGame(
      ["hansei-review", "hansei-review", "hedge-fund", "hedge-fund"],
      ["pad-campaign", ...TOP3, "tithe"],
      [],
    );
    s = pick(play(s, "hansei-review-1"), "hedge-fund-1");
    s = pick(play(s, "hansei-review-2"), "hedge-fund-2");
    expect(counters(s)).toBe(2);
    s = toTurnBegin(s);
    if (!optionIds(s).includes("look")) s = pickLabel(s, /AU Co/);
    s = pick(s, "look");
    expect(counters(s)).toBe(0);
    expect(optionIds(s)).toEqual(TOP3.map((id) => `${id}-1`));
    return pick(s, `${defId}-1`);
  }

  it("AU Co.: the looked-at card goes to Archives facedown, the other two to HQ, and the Runner does not see which cards they are (ruling 3; CR 1.15.2a)", () => {
    for (const trashed of TOP3) {
      const s = lookAndTrash(trashed);
      expect(s.cards[`${trashed}-1`]!.zone).toBe("corp:archives");
      for (const kept of TOP3.filter((id) => id !== trashed)) {
        expect(s.cards[`${kept}-1`]!.zone).toBe("corp:hq");
      }
      const seen = JSON.stringify(getPublicView(s, "runner"));
      for (const title of ["Ice Wall", "Enigma", "Palisade"]) {
        expect(seen).not.toContain(title);
      }
    }
  });

  it.skip("AU Co.: the Runner is told whether the trashed card was first, second or third from the top (ruling 3; filed, area 13, CR 1.15.2a: the Runner's view is the same for all three)", () => {
    const views = TOP3.map((id) =>
      JSON.stringify(getPublicView(lookAndTrash(id), "runner")),
    );
    // The games differ only in the position chosen, so a Runner who is told
    // the position sees three different things.
    expect(new Set(views).size).toBe(3);
  });
});

describe("BANGUN: When Disaster Strikes (CR 7.2.1, 9.2.2d, 9.2.8b, 7.1.7, 9.2.8f)", () => {
  const BANGUN = "bangun-when-disaster-strikes";

  /** Install Offworld Office from HQ in a new remote; its server is the only remote so far. */
  function installOffworld(s: GameState, faceup: boolean): GameState {
    return act(s, {
      type: "basic_install",
      cardId: "offworld-office-1",
      destination: { kind: "new_remote" },
      ...(faceup ? { faceup: true as const } : {}),
    });
  }

  /** The Runner's Whistleblower is answered with `answer`, then the faceup agenda is accessed. */
  function whistleblower(answer: string): GameState {
    let s = newGame({
      corpIdentity: BANGUN,
      hq: ["offworld-office"],
      grip: ["whistleblower", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(installOffworld(s, true));
    s = runnerInstall(s, "whistleblower-1");
    s = act(toRunnerAction(s), {
      type: "basic_run",
      serverId: serverOf(s, "offworld-office-1"),
    });
    s = drive(s, (x) => !x.run);
    expect(chooserCard(s)).toBe("whistleblower-1");
    s = pick(s, answer);
    const access = {
      type: "access_card",
      cardId: "offworld-office-1",
    } as const;
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    return must(s, access);
  }

  it.skip("BANGUN: a faceup agenda named with Whistleblower is stolen before BANGUN can act: no damage and no tag (ruling 1; filed, area 11, CR 9.2.8f: the named agenda is not stolen, and BANGUN resolves)", () => {
    const s = whistleblower("wb-name:Offworld Office");
    expect(s.runner.scoreArea).toContain("offworld-office-1");
    expect(s.runner.tags).toBe(0);
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.discardPile).toEqual(["whistleblower-1"]);
  });

  it("BANGUN: control, with another name or no use of Whistleblower the Runner takes 2 meat damage and 1 tag, then steals (ruling 1)", () => {
    for (const answer of ["wb-name:Hostile Takeover", "decline-wb"]) {
      let s = whistleblower(answer);
      expect(s.runner.hand).toHaveLength(2);
      expect(s.runner.tags).toBe(1);
      s = act(s, { type: "steal_agenda", cardId: "offworld-office-1" });
      expect(s.runner.scoreArea).toContain("offworld-office-1");
    }
  });

  /** Sebastião accesses the faceup agenda; Marjanah is in the grip only with `marjanah`. */
  function sebastiao(connections: number, marjanah: boolean): GameState {
    let s = newGame({
      corpIdentity: BANGUN,
      runnerIdentity: "sebastiao-souza-pessoa-activist-organizer",
      hq: ["offworld-office"],
      grip: Array.from({ length: connections }, () => "fransofia-ward"),
    });
    s = endTurn(installOffworld(s, true));
    if (!marjanah) s = runnerInstall(s, "runner-program-1");
    s = startRun(s, serverOf(s, "offworld-office-1"), "breach", null);
    expect(s.runner.hand).toHaveLength(connections + (marjanah ? 1 : 0));
    return act(s, { type: "access_card", cardId: "offworld-office-1" });
  }

  it("BANGUN: the 2 meat damage and the tag come together, so Sebastião has no connection left to install (ruling 2; CR 9.11.3, 9.6.5a, 10.3.5)", () => {
    const s = sebastiao(1, true);
    expect(s.runner.tags).toBe(1);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toHaveLength(2);
    // At most a way to say no, never a card to install.
    expect(optionIds(s).filter((id) => id !== "decline")).toEqual([]);
  });

  it("BANGUN: control, with 3 connections Sebastião may install the one the damage left, for 2 less (ruling 2; CR 9.11.3, 9.6.5a, 10.3.5)", () => {
    let s = sebastiao(3, false);
    expect(s.runner.tags).toBe(1);
    expect(s.runner.discardPile).toHaveLength(2);
    const left = s.runner.hand[0]!;
    expect(s.runner.hand).toEqual([left]);
    const before = s.runner.credits;
    s = pick(s, left);
    expect(s.cards[left]!.zone).toBe("runner:installed");
    // Fransofia Ward costs 3.
    expect(s.runner.credits).toBe(before - 1);
  });

  /** With Hermes installed, the Runner has just stolen Hostile Takeover from R&D. */
  function hermesAfterSteal(faceup: boolean): GameState {
    let s = newGame({
      corpIdentity: BANGUN,
      hq: ["offworld-office", "pad-campaign"],
      rd: ["hedge-fund", "hostile-takeover"],
      grip: ["hermes"],
    });
    s = installOffworld(s, faceup);
    s = endTurn(corpInstall(s, "pad-campaign-1", "new"));
    s = runnerInstall(s, "hermes-1");
    s = startRun(s, "rd", "breach", null);
    s = act(s, { type: "access_card", cardId: "hostile-takeover-1" });
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    expect(chooserCard(s)).toBe("hermes-1");
    return s;
  }

  it("BANGUN: a faceup agenda is not an unrezzed card, so Hermes cannot return it to HQ, only the unrezzed PAD Campaign (ruling 3; CR 8.1.1, 3.2.3a)", () => {
    let s = hermesAfterSteal(true);
    expect(optionIds(s).some((id) => id.includes("offworld"))).toBe(false);
    s = pick(s, "pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:hq");
    expect(s.cards["offworld-office-1"]!.zone).toMatch(/^server:/);
  });

  it("BANGUN: control, the same agenda facedown is unrezzed and Hermes may return it to HQ (ruling 3; CR 8.1.1, 3.2.3a)", () => {
    const s = pick(hermesAfterSteal(false), "offworld-office-1");
    expect(s.cards["offworld-office-1"]!.zone).toBe("corp:hq");
  });

  /** Mitosis is asking where, and which way up, Offworld Office goes. */
  function mitosisOffworld(corpIdentity: string): GameState {
    const s = newGame({
      corpIdentity,
      hq: ["mitosis", "offworld-office"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    return pick(play(s, "mitosis-1"), "offworld-office-1");
  }

  it("BANGUN: Mitosis may install an agenda faceup with its 2 advancement counters, and accessing it does 2 meat damage and gives 1 tag (ruling 4; CR 1.2.1, 8.5.2)", () => {
    let s = pick(mitosisOffworld(BANGUN), ":faceup");
    s = pick(s, "choose-cards-done");
    expect(s.cards["offworld-office-1"]!.advancementCounters).toBe(2);
    const server = serverOf(s, "offworld-office-1");
    expect(seenRoot(s, "runner", server)?.[0]?.title).toBe("Offworld Office");
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "offworld-office-1" });
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.tags).toBe(1);
  });

  it("BANGUN: control, with another identity Mitosis installs the agenda facedown and the Runner cannot see it (ruling 4; CR 1.2.1, 8.5.2)", () => {
    let s = mitosisOffworld(PLAIN_CORP);
    expect(optionIds(s).some((id) => id.includes("faceup"))).toBe(false);
    if (optionIds(s).some((id) => id.startsWith("install-dest:"))) {
      s = pick(s, "install-dest:__new_remote__");
    }
    s = pick(s, "choose-cards-done");
    const server = serverOf(s, "offworld-office-1");
    expect(s.cards["offworld-office-1"]!.advancementCounters).toBe(2);
    expect(seenRoot(s, "runner", server)?.[0]?.title).toBeNull();
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "offworld-office-1" });
    expect(s.runner.hand).toHaveLength(3);
    expect(s.runner.tags).toBe(0);
  });
});

describe("Barry “Baz” Wong: Tri-Maf Veteran (CR 1.16.10b, 1.16.10c, 9.6.5b, 1.17.6)", () => {
  const BAZ = "barry-baz-wong-tri-maf-veteran";
  const OB = "ob-superheavy-logistics-extract-export-excel";
  const WORD = "word-on-the-street-1";

  /**
   * The Corp's second turn: it scores Azef Protocol, trashes the rezzed
   * Palisade for its cost, and Ob installs and rezzes Whitespace. The agenda
   * was installed this turn (Biotic Labor gives the clicks to advance it 3
   * times) or on turn 1. The grip holds Marjanah and `gambles` Sure Gambles
   * besides Word on the Street.
   */
  function scoreAzef(options: {
    installed: "this turn" | "last turn";
    wordFirst?: boolean;
    gambles: number;
  }): GameState {
    let s = newGame({
      corpIdentity: OB,
      runnerIdentity: BAZ,
      hq: ["azef-protocol", "palisade", "biotic-labor"],
      rd: ["hedge-fund", "hedge-fund", "whitespace"],
      grip: [
        "word-on-the-street",
        ...Array.from({ length: options.gambles }, () => "sure-gamble"),
      ],
      stack: ["easy-mark"],
    });
    s = corpInstall(s, "palisade-1", { ice: "hq" });
    if (options.installed === "last turn") {
      s = corpInstall(s, "azef-protocol-1", "new");
      s = advance(s, "azef-protocol-1");
    }
    s = endTurn(s);
    if (options.wordFirst) s = runnerInstall(s, WORD);
    s = rezOnApproach(s, "hq", 0, "palisade-1");
    if (s.pendingChoice) s = pick(s, "decline");
    s = toCorpAction(endTurn(toRunnerAction(s)));
    // Credits for Biotic Labor and the advances; how the Corp has them is not the point.
    s.corp.credits = 20;
    if (options.installed === "this turn") {
      s = play(s, "biotic-labor-1");
      s = corpInstall(s, "azef-protocol-1", "new");
    }
    while ((s.cards["azef-protocol-1"]!.advancementCounters ?? 0) < 3) {
      s = advance(s, "azef-protocol-1");
    }
    s = pick(score(s, "azef-protocol-1"), "palisade-1");
    expect(s.cards["palisade-1"]!.zone).toBe("corp:archives");
    expect(s.cards["azef-protocol-1"]!.zone).not.toBe("corp:scoreArea");
    s = pick(pick(s, "search"), "whitespace-1");
    s = pick(s, "install-dest:hq");
    expect(s.cards["whitespace-1"]!.rezzed).toBe(true);
    expect(s.pendingChoice?.chooser).toBe("runner");
    return s;
  }

  const corpPoints = (s: GameState) =>
    getPublicView(s, "corp").self.scorePoints;

  it.skip("Barry “Baz” Wong: Word on the Street installed after the cost to score was paid adds no cost to an agenda installed this turn (ruling 1; filed, area 11, CR 1.16.10b: its additional cost is still taken after the others)", () => {
    let s = scoreAzef({ installed: "this turn", gambles: 3 });
    const before = s.runner.credits;
    s = pick(s, WORD);
    expect(s.corp.scoreArea).toEqual(["azef-protocol-1"]);
    expect(corpPoints(s)).toBe(2);
    expect(s.cards[WORD]!.zone).toBe("runner:installed");
    // 2 paid for the install, 4 other cards less 2 meat damage, no draw.
    expect(s.runner.credits).toBe(before - 2);
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.cards["easy-mark-1"]!.zone).toBe("runner:stack");
  });

  it("Barry “Baz” Wong: Word on the Street installed that late still acts on an agenda installed on an earlier turn, after the 2 meat damage (ruling 1)", () => {
    let s = scoreAzef({ installed: "last turn", gambles: 1 });
    const before = s.runner.credits;
    s = pick(s, WORD);
    expect(corpPoints(s)).toBe(2);
    expect(s.cards[WORD]!.zone).toBe("runner:heap");
    expect(s.runner.credits).toBe(before - 2 + 4);
    // The damage took the only 2 cards, then Word on the Street drew one.
    expect(s.cards["runner-program-1"]!.zone).toBe("runner:heap");
    expect(s.cards["sure-gamble-1"]!.zone).toBe("runner:heap");
    expect(s.runner.hand).toEqual(["easy-mark-1"]);
  });

  it.skip("Barry “Baz” Wong: control, with Word on the Street installed before the score, its cost applies and it is worth -1 to the Corp (ruling 1; filed, area 10, CR 8.1.4f: Word on the Street counts as rezzed in the Corp's score area)", () => {
    const s = scoreAzef({
      installed: "this turn",
      wordFirst: true,
      gambles: 3,
    });
    const done = pick(s, "decline");
    expect(done.corp.scoreArea).toContain(WORD);
    expect(corpPoints(done)).toBe(1);
  });

  /**
   * The Runner approaches Stavka protecting HQ and the Corp rezzes it. A
   * rezzed Palisade protects R&D and Hafrún is in R&D.
   */
  function stavkaRezzed(): GameState {
    let s = newGame({
      corpIdentity: OB,
      runnerIdentity: BAZ,
      hq: ["stavka", "palisade", "hedge-fund"],
      rd: ["hedge-fund", "hedge-fund", "hafrun"],
      grip: ["boomerang"],
    });
    s = corpInstall(s, "palisade-1", { ice: "rd" });
    s = corpInstall(s, "stavka-1", { ice: "hq" });
    s.corp.credits = 20; // for the rezzes, not the point of the test
    s = rezOnApproach(endTurn(s), "rd", 0, "palisade-1");
    s = toRunnerAction(pick(s, "decline"));
    return rezOnApproach(s, "hq", 0, "stavka-1");
  }

  /** Whether the open choice is Baz's install with Boomerang to choose. */
  const bazOffers = (s: GameState) =>
    chooserCard(s) === `${BAZ}-1` &&
    optionIds(s).some((id) => id.includes("boomerang-1"));

  /** Stavka trashes Palisade; Ob finds Hafrún and installs it outermost on HQ. */
  function obInstallsHafrun(s: GameState): GameState {
    expect(chooserCard(s)).toBe("stavka-1");
    s = pick(pick(s, "trash:palisade-1"), "search");
    s = pick(pick(s, "hafrun-1"), "install-dest:hq");
    expect(s.cards["hafrun-1"]!.rezzed).toBe(true);
    return s;
  }

  /** Baz installs Boomerang and it is set on Stavka, the ice the Runner meets next. */
  const installBoomerang = (s: GameState) =>
    pick(pick(s, "boomerang-1"), "stavka-1");

  /** Hafrún's own ability: trash Hedge Fund, choose Boomerang. */
  function hafrunChoosesBoomerang(s: GameState): GameState {
    expect(chooserCard(s)).toBe("hafrun-1");
    s = pick(s, "trash-hq:");
    if (s.pendingChoice) s = pick(s, "boomerang-1");
    return s;
  }

  const boomerangBreaks = (s: GameState) => {
    s = toEncounter(s);
    // The engine asks about a bypass Boomerang does not print (filed, area 11).
    if (optionIds(s).includes("decline")) s = toEncounter(pick(s, "decline"));
    expect(s.run?.phase).toBe("encounter_ice");
    return legalActions(s).some(
      (a) => "cardId" in a && a.cardId === "boomerang-1",
    );
  };

  it.skip("Barry “Baz” Wong: on the Runner's turn he is offered his install before Stavka's own ability, and Hafrún can then choose the Boomerang (ruling 2; filed, area 11, CR 9.2.8b: the ice's own abilities resolve before his)", () => {
    let s = stavkaRezzed();
    expect(bazOffers(s)).toBe(true);
    s = obInstallsHafrun(installBoomerang(s));
    // Baz may be asked again, with nothing left to install.
    if (chooserCard(s) === `${BAZ}-1`) s = pick(s, "decline");
    s = hafrunChoosesBoomerang(s);
    expect(s.pendingChoice).toBeNull();
    expect(boomerangBreaks(s)).toBe(false);
  });

  it.skip("Barry “Baz” Wong: he is offered it again when Ob rezzes Hafrún, before Hafrún's own ability, and not after that (ruling 2; filed, area 11, CR 9.2.8b: the ice's own abilities resolve before his)", () => {
    let s = stavkaRezzed();
    expect(bazOffers(s)).toBe(true);
    s = obInstallsHafrun(pick(s, "decline"));
    expect(bazOffers(s)).toBe(true);
    s = hafrunChoosesBoomerang(installBoomerang(s));
    expect(s.pendingChoice).toBeNull();
    expect(boomerangBreaks(s)).toBe(false);
  });

  it("Barry “Baz” Wong: control, the Boomerang he installs in that window breaks Stavka's subroutines when Hafrún does not choose it (ruling 2; CR 9.1.2a)", () => {
    let s = stavkaRezzed();
    for (let i = 0; i < 12 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      if (bazOffers(s)) s = installBoomerang(s);
      else if (chooserCard(s) === "stavka-1") s = pick(s, "trash:palisade-1");
      else if (ids.includes("search")) s = pick(s, "search");
      else if (ids.some((id) => id.includes("hafrun-1")))
        s = pick(s, "hafrun-1");
      else if (ids.includes("install-dest:hq")) s = pick(s, "install-dest:hq");
      else s = pick(s, "decline");
    }
    expect(s.cards["hafrun-1"]!.zone).toBe("server:hq:ice");
    expect(s.cards["boomerang-1"]!.zone).toBe("runner:installed");
    expect(boomerangBreaks(s)).toBe(true);
  });

  it("Barry “Baz” Wong: control, when he declines each time Hafrún cannot choose the Boomerang in the grip, and it cannot be installed later (ruling 2; CR 9.2.8a, 9.6.11)", () => {
    let s = stavkaRezzed();
    let offers = 0;
    for (let i = 0; i < 12 && s.pendingChoice; i++) {
      if (chooserCard(s) === `${BAZ}-1`) {
        offers += 1;
        s = pick(s, "decline");
        continue;
      }
      const ids = optionIds(s);
      if (chooserCard(s) === "hafrun-1") {
        expect(ids.some((id) => id.includes("boomerang"))).toBe(false);
      }
      const next = [
        "trash:palisade-1",
        "search",
        "hafrun-1",
        "install-dest:hq",
        "trash-hq:",
      ].find((part) => ids.some((id) => id.includes(part)));
      s = pick(s, next ?? ids[0]!);
    }
    expect(offers).toBe(2);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["hafrun-1"]!.zone).toBe("server:hq:ice");
    expect(s.cards["boomerang-1"]!.zone).toBe("runner:grip");
    s = toEncounter(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["boomerang-1"]!.zone).toBe("runner:grip");
  });

  /** The Corp rezzes Ice Wall for 1 with `corpCredits`; Baz installs Fransofia Ward for 3. */
  function fransofia(corpCredits: number): GameState {
    let s = newGame({
      corpIdentity: PLAIN_CORP,
      runnerIdentity: BAZ,
      hq: ["ice-wall"],
      grip: ["fransofia-ward"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    // The Corp's credits are what the ruling counts; how it has them is not.
    s.corp.credits = corpCredits;
    s = rezOnApproach(s, "hq", 0, "ice-wall-1");
    expect(s.corp.credits).toBe(corpCredits - 1);
    const before = s.runner.credits;
    s = pick(s, "fransofia-ward-1");
    expect(s.cards["fransofia-ward-1"]!.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(before - 3);
    s = toEncounter(s);
    expect(s.run?.phase).toBe("encounter_ice");
    return s;
  }

  it("Barry “Baz” Wong: Fransofia Ward installed as Ice Wall is rezzed can bypass it in the same run, the Corp having 15 credits left (ruling 3; CR 6.9.2b, 6.9.2c, 6.9.3a, 9.6.5a)", () => {
    let s = fransofia(16);
    s = must(s, paidAbility(s, "fransofia-ward-1")!);
    expect(s.cards["fransofia-ward-1"]!.zone).toBe("runner:heap");
    s = drive(s, (x) => !x.run || x.run.phase === "success");
    // Ice Wall's "End the run" did not resolve: the run is successful.
    expect(s.run?.phase).toBe("success");
  });

  it("Barry “Baz” Wong: control, with 14 credits left after the rez there is no bypass and Ice Wall ends the run (ruling 3; CR 6.9.2b, 6.9.2c, 6.9.3a, 9.6.5a)", () => {
    let s = fransofia(15);
    expect(paidAbility(s, "fransofia-ward-1")).toBeUndefined();
    s = drive(s, (x) => !x.run || x.run.phase === "success");
    expect(s.run).toBeNull();
  });
});

describe("Dewi Subrotoputri: Pedagogical Dhalang (CR 9.6.5d, 9.2.8d, 6.7.4)", () => {
  const DEWI = "dewi-subrotoputri-pedagogical-dhalang-1";

  /** Illumination's run on R&D is successful; Magnum Opus uses 2 of the 4 memory. */
  function illumination(): GameState {
    let s = newGame({
      runnerIdentity: "dewi-subrotoputri-pedagogical-dhalang",
      grip: ["magnum-opus", "corroder", "gordian-blade", "illumination"],
    });
    s = endTurn(s);
    s.runner.credits = 20; // for the installs, not the point of the test
    s = toRunnerAction(runnerInstall(s, "magnum-opus-1"));
    s = act(s, {
      type: "play_event",
      cardId: "illumination-1",
      serverId: "rd",
    });
    return drive(s, (x) => !x.run);
  }

  /** Illumination installs Corroder (2) and Gordian Blade (4), 1 credit less each. */
  function installTwo(s: GameState): GameState {
    const before = s.runner.credits;
    for (const id of ["corroder-1", "gordian-blade-1"]) {
      s = pick(s, id);
      // Installed programs could be trashed first (CR 8.5.6); keep them.
      if (optionIds(s).includes("choose-cards-done")) {
        s = pick(s, "choose-cards-done");
      }
    }
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    expect(s.cards["gordian-blade-1"]!.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(before - 1 - 3);
    return s;
  }

  it.skip("Dewi Subrotoputri: the Runner may resolve Illumination first and fill the memory, and then flip Dewi for 1 credit (ruling 1; filed, area 11, CR 9.2.8d: Dewi resolves first, with no order offered)", () => {
    let s = installTwo(pickLabel(illumination(), /Illumination/));
    const done = optionIds(s).find((id) => /done|none|decline/.test(id));
    if (chooserCard(s) !== DEWI && done) s = pick(s, done);
    expect(chooserCard(s)).toBe(DEWI);
    const before = s.runner.credits;
    s = pickLabel(s, /MU full/);
    expect(s.cards[DEWI]!.identityFlipped).toBe(true);
    expect(s.runner.credits).toBe(before + 1);
  });

  it("Dewi Subrotoputri: control, resolved first with 2 memory unused she neither flips nor gains, and filling the memory after does not bring her back (ruling 1)", () => {
    let s = illumination();
    if (optionIds(s).some((id) => id.startsWith("trigger:"))) {
      s = pickLabel(s, /Dewi/);
    }
    const before = s.runner.credits;
    if (chooserCard(s) === DEWI) s = pickLabel(s, /MU full/);
    expect(s.cards[DEWI]!.identityFlipped ?? false).toBe(false);
    expect(s.runner.credits).toBe(before);
    s = installTwo(s);
    const after = s.runner.credits;
    const done = optionIds(s).find((id) => /done|none|decline/.test(id));
    if (done && chooserCard(s) !== DEWI) s = pick(s, done);
    expect(chooserCard(s)).not.toBe(DEWI);
    s = drive(s, (x) => !x.run);
    expect(chooserCard(s)).not.toBe(DEWI);
    expect(s.cards[DEWI]!.identityFlipped ?? false).toBe(false);
    expect(s.runner.credits).toBe(after);
  });
});

describe("Earth Station: SEA Headquarters (CR 6.3.2b, 6.9.1a, 6.9.1b, 6.3.3)", () => {
  /** The Runner's first action with `credits`, the Corp having 1 bad publicity. */
  function runnerWith(credits: number): GameState {
    let s = newGame({ corpIdentity: "earth-station-sea-headquarters" });
    // The Corp's bad publicity and the Runner's credits are the situation; how they came is not.
    s.corp.badPublicity = 1;
    s = endTurn(s);
    s.runner.credits = credits;
    return s;
  }

  it("Earth Station: with 0 credits the Runner cannot run HQ, since the bad publicity credit comes after the cost (ruling 2)", () => {
    const s = runnerWith(0);
    expect(mayRun(s, "hq")).toBe(false);
    // Control: a run with no such cost is legal, and brings the credit.
    expect(mayRun(s, "rd")).toBe(true);
    const run = act(s, { type: "basic_run", serverId: "rd" });
    expect(getPublicView(run, "runner").badPublicityFund).toBe(1);
  });

  it("Earth Station: control, with 1 credit the run on HQ is legal, spends it, and then gives the bad publicity credit (ruling 2)", () => {
    const s = act(runnerWith(1), { type: "basic_run", serverId: "hq" });
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.runner.credits).toBe(0);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(1);
  });
});

describe("Editorial Division: Ad Nihilum (CR 1.13.3)", () => {
  /**
   * The Runner's second turn: Luana Campos is rezzed in a remote with the
   * Corp's 1 bad publicity hosted on it, or still with the Corp when `hosted`
   * is false. Public Trail is in R&D.
   */
  function luana(hosted: boolean): GameState {
    let s = newGame({
      corpIdentity: "editorial-division-ad-nihilum",
      hq: ["luana-campos"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "public-trail"],
      grip: ["mining-accident"],
    });
    s.corp.badPublicity = 1; // from before the game's focus, not taken this turn
    s = rez(corpInstall(s, "luana-campos-1", "new"), "luana-campos-1");
    s = endTurn(s);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, atCorpAction);
    expect(chooserCard(s)).toBe("luana-campos-1");
    s = pick(s, hosted ? "host-bp" : "decline");
    s = endTurn(drive(s, atCorpAction));
    expect(s.corp.badPublicity).toBe(hosted ? 0 : 1);
    return s;
  }

  /** The Runner accesses Luana Campos and pays 3 to trash it. */
  function trashLuana(s: GameState): GameState {
    s = startRun(s, serverOf(s, "luana-campos-1"), "breach", null);
    s = act(s, { type: "access_card", cardId: "luana-campos-1" });
    const before = s.runner.credits;
    s = must(s, { type: "trash_accessed", cardId: "luana-campos-1" });
    // The pool pays all of it, not the bad publicity fund.
    if (s.pendingCost?.credits) s = payWith(s, 0);
    expect(s.runner.credits).toBe(before - 3);
    expect(s.cards["luana-campos-1"]!.zone).toBe("corp:archives");
    return s;
  }

  /** The Corp takes Editorial Division's search and finds Public Trail. */
  function findPublicTrail(s: GameState): GameState {
    expect(chooserCard(s)).toBe("editorial-division-ad-nihilum-1");
    if (!optionIds(s).some((id) => id.includes("public-trail-1"))) {
      s = pick(s, "search");
    }
    s = pick(s, "public-trail-1");
    expect(s.cards["public-trail-1"]!.zone).toBe("corp:hq");
    expect(
      getPublicView(s, "runner").reveals.some((r) =>
        r.cards.some((c) => c.defId === "public-trail"),
      ),
    ).toBe(true);
    return s;
  }

  /** After a successful run on R&D, Mining Accident gives the Corp 1 bad publicity. */
  function miningAccident(s: GameState): GameState {
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = play(toRunnerAction(s), "mining-accident-1");
    const before = s.corp.badPublicity ?? 0;
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, "unless-instruction");
    expect(s.corp.badPublicity).toBe(before + 1);
    return s;
  }

  it.skip("Editorial Division: the bad publicity Luana Campos gives back as it is trashed is taken, so the Corp may search for Public Trail (ruling 1; filed, area 15, CR 1.13.3: no search is offered)", () => {
    const s = trashLuana(luana(true));
    expect(s.corp.badPublicity).toBe(1);
    findPublicTrail(s);
  });

  it("Editorial Division: control, trashing Luana Campos with nothing hosted takes no bad publicity and offers no search (ruling 1)", () => {
    const s = trashLuana(luana(false));
    expect(s.corp.badPublicity).toBe(1);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["public-trail-1"]!.zone).toBe("corp:rd");
  });

  it("Editorial Division: control, after bad publicity from Mining Accident that turn the search was used, and Luana Campos's gives no second one (ruling 1)", () => {
    let s = findPublicTrail(miningAccident(luana(true)));
    s = trashLuana(toRunnerAction(s));
    expect(s.corp.badPublicity).toBe(2);
    expect(s.pendingChoice).toBeNull();
  });
});
