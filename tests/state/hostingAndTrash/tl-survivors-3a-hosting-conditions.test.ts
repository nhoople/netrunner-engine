/**
 * Operations and events that become condition counters: which hosts are
 * offered, where the counter goes, what its text does, and when it leaves.
 * Written from the CR and the printed text alone.
 *
 * - Oversight AI (play 1): "Rez a piece of ice, ignoring all costs, and
 *   install Oversight AI on that ice as a hosted condition counter with the
 *   text "Trash host ice if all its subroutines are broken during a single
 *   encounter.""
 * - Rover Algorithm (play 2): "Install Rover Algorithm on a rezzed piece of
 *   ice as a hosted condition counter with the text "Host ice has +1 strength
 *   for each power counter on Rover Algorithm. Whenever the Runner passes host
 *   ice, place 1 power counter on Rover Algorithm.""
 * - Wetwork Refit (play 1): "Host this operation on a rezzed piece of bioroid
 *   ice as a condition counter with "Host ice gains '[subroutine] Do 1 core
 *   damage.' before all its other subroutines.""
 * - Transparency Initiative (play 0): "Turn an agenda faceup and install
 *   Transparency Initiative on that agenda as a hosted condition counter with
 *   the text "Host agenda gains public. Whenever you advance host agenda, gain
 *   1[credit].""
 * - MCA Informant (play 4): "After you resolve this operation, your action
 *   phase ends. Host this operation on an installed connection resource as a
 *   condition counter with "The Runner is considered to have 1 additional tag.
 *   Host resource gains '[click], 2[credit]: Trash this resource.'""
 * - Political Graffiti (play 0): "Run Archives. If successful, instead of
 *   breaching Archives, host this event on an agenda in the Corp's score area
 *   as a condition counter with "Host agenda is worth 1 less agenda point.
 *   When the Corp purges virus counters, trash this counter.""
 * - On the Lam (play 3): "Host this event on an installed resource as a
 *   condition counter with "[interrupt] -> [trash]: Prevent up to 3 tags or up
 *   to 3 damage.""
 * - CR 1.13.6d, 8.6.6b: the played card becomes a hosted counter and is not
 *   trashed as a played card; CR 8.6.7g: otherwise it is.
 * - CR 1.2.4, 1.15.2b: only valid targets may be chosen, and with none the
 *   rest of the instruction is carried out as far as possible.
 */
import { describe, expect, it } from "vitest";
import {
  getPublicView,
  legalActions,
  type GameState,
} from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive, must, pick } from "../../rulings/rulings-helpers.js";

/** Scoring opens no choice with this identity. */
const BABW = "weyland-consortium-building-a-better-world";

const optionIds = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);

/** The Corp's next action after the Runner's turn is passed. */
const nextCorpTurn = (s: GameState) => toCorpAction(endTurn(s));

/** The subroutines `breakerId` is offered to break now. */
const breakable = (s: GameState, breakerId: string) =>
  legalActions(s).flatMap((a) =>
    a.type === "break_subroutine" && a.breakerId === breakerId
      ? [a.subIndex]
      : [],
  );

const breakSub = (s: GameState, breakerId: string, subIndex: number) =>
  must(s, { type: "break_subroutine", breakerId, subIndex });

/** One piece of ice as the Runner sees it. */
const iceSeen = (s: GameState, server: string, iceId: string) =>
  engineIdView(s, "runner")
    .servers.find((x) => x.id === server)!
    .ice.find((x) => x.id === iceId)!;

const hostedTitles = (s: GameState, server: string, iceId: string) =>
  iceSeen(s, server, iceId).hostedCards.map((c) => c.title);

const usable = (s: GameState, cardId: string, abilityId: string) =>
  legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      a.abilityId === abilityId,
  );

describe("Oversight AI as a hosted condition counter", () => {
  it("offers the Corp every unrezzed piece of ice protecting any server and no rezzed ice (CR 1.15.2b)", () => {
    let s = newGame({ hq: ["oversight-ai", "enigma", "archer", "ice-wall"] });
    s.corp.credits = 50; // installs and one rez, not under test
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "archer-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = nextCorpTurn(toRunnerAction(passRun(s)));
    s = play(s, "oversight-ai-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["oa:enigma-1", "oa:archer-1"]),
    );
  });

  it("rezzes Archer without its credits or its agenda forfeit (CR 1.16.5c)", () => {
    let s = newGame({
      hq: ["oversight-ai", "archer", "hostile-takeover"],
      corpIdentity: BABW,
    });
    s = installAndScore(s, "hostile-takeover-1");
    s = nextCorpTurn(s);
    s = corpInstall(s, "archer-1", { ice: "hq" });
    s = toCorpAction(s);
    s.corp.credits = 1; // exactly the play cost
    s = play(s, "oversight-ai-1");
    s = pick(s, "archer-1");
    expect(s.corp.credits).toBe(0);
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(iceSeen(s, "hq", "archer-1")).toMatchObject({
      title: "Archer",
      rezzed: true,
    });
    expect(iceSeen(s, "hq", "archer-1").hostedCards).toMatchObject([
      { title: "Oversight AI", faceup: true, side: "corp" },
    ]);
    expect(s.corp.discardPile).not.toContain("oversight-ai-1");
  });

  it("with no unrezzed ice does nothing, goes to Archives faceup and play goes on (CR 1.2.4, 8.6.7g)", () => {
    let s = newGame({ hq: ["oversight-ai"] });
    const before = snapshot(s);
    s = play(s, "oversight-ai-1");
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "corp.clicks": -1,
      "corp.discardPile": { to: ["oversight-ai-1"] },
    });
    expect(s.cards["oversight-ai-1"]!.faceup).toBe(true);
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(2);
  });

  /** Enigma rezzed by Oversight AI on HQ, encountered with Gordian Blade installed. */
  function encounterEnigma(): GameState {
    let s = newGame({
      hq: ["oversight-ai", "enigma"],
      grip: ["gordian-blade"],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = play(s, "oversight-ai-1");
    s = pick(s, "enigma-1");
    s = endTurn(s);
    s.runner.credits = 50; // install and breaks, not under test
    s = runnerInstall(s, "gordian-blade-1");
    return startRun(s, "hq", "encounter_ice", 0);
  }

  it("trashes the host ice, and goes to Archives with it, when all its subroutines are broken in one encounter (CR 6.5.7a, 1.13.13)", () => {
    let s = encounterEnigma();
    expect(breakable(s, "gordian-blade-1")).toEqual([0, 1]);
    s = breakSub(s, "gordian-blade-1", 0);
    s = breakSub(s, "gordian-blade-1", 1);
    s = passRun(s);
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["enigma-1", "oversight-ai-1"]),
    );
    expect(
      engineIdView(s, "runner").servers.find((x) => x.id === "hq")!.ice,
    ).toEqual([]);
  });

  it("leaves the host ice rezzed when one subroutine is left unbroken (CR 6.5.7a)", () => {
    let s = encounterEnigma();
    s = breakSub(s, "gordian-blade-1", 0);
    s = passRun(s);
    expect(iceSeen(s, "hq", "enigma-1").rezzed).toBe(true);
    expect(hostedTitles(s, "hq", "enigma-1")).toEqual(["Oversight AI"]);
    expect(s.corp.discardPile).toEqual([]);
  });

  it("does not add up subroutines broken in two encounters (CR 6.5.7a)", () => {
    let s = encounterEnigma();
    s = breakSub(s, "gordian-blade-1", 0);
    s = toRunnerAction(passRun(s));
    s.runner.clicks = 2; // Enigma's first subroutine takes a click; not under test
    s = startRun(s, "hq", "encounter_ice", 0);
    s = breakSub(s, "gordian-blade-1", 1);
    s = passRun(s);
    expect(iceSeen(s, "hq", "enigma-1").rezzed).toBe(true);
    expect(s.corp.discardPile).toEqual([]);
  });
});

describe("Bioroid Efficiency Research's hosts", () => {
  it("offers unrezzed bioroid ice only, on any server (CR 1.15.2b)", () => {
    let s = newGame({
      hq: ["bioroid-efficiency-research", "eli-1-0", "ichi-1-0", "enigma"],
    });
    s.corp.credits = 50; // installs, not under test
    s.corp.clicks = 6;
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = corpInstall(s, "ichi-1-0-1", { ice: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = play(s, "bioroid-efficiency-research-1");
    expect(optionIds(s)).toHaveLength(2);
    expect(optionIds(s)!.join(" ")).toContain("eli-1-0-1");
    expect(optionIds(s)!.join(" ")).toContain("ichi-1-0-1");
  });
});

/** Every ice in `rezzed` rezzed by a Runner's run on its server; then the Corp's next action. */
function rezByRuns(
  s: GameState,
  rezzed: readonly (readonly ["hq" | "rd" | "archives", string])[],
): GameState {
  s = toRunnerAction(s);
  for (const [server, id] of rezzed) {
    s = startRun(s, server, "encounter_ice", 0, { rez: [id] });
    s = passRun(s);
    s = toRunnerAction(s);
    s.runner.clicks = 4; // several runs in one turn, not under test
  }
  return nextCorpTurn(s);
}

describe("Rover Algorithm as a hosted condition counter", () => {
  function board(): GameState {
    let s = newGame({
      hq: ["rover-algorithm", "enigma", "ice-wall", "vanilla"],
      grip: ["gordian-blade"],
    });
    s.corp.credits = 50; // installs and rezzes, not under test
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "vanilla-1", { ice: "archives" });
    s = toRunnerAction(s);
    s.runner.credits = 50; // install, breaks and pumps
    s = runnerInstall(s, "gordian-blade-1");
    return rezByRuns(s, [
      ["hq", "enigma-1"],
      ["rd", "ice-wall-1"],
    ]);
  }

  it("offers the Corp rezzed ice only, on any server (CR 1.15.2b)", () => {
    const s = play(board(), "rover-algorithm-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["rover:enigma-1", "rover:ice-wall-1"]),
    );
  });

  it("with only unrezzed ice does nothing and goes to Archives (CR 1.2.4, 8.6.7g)", () => {
    let s = newGame({ hq: ["rover-algorithm", "ice-wall"] });
    s = toCorpAction(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    const before = snapshot(s);
    s = play(s, "rover-algorithm-1");
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.credits": -2,
      "corp.discardPile": { to: ["rover-algorithm-1"] },
    });
    expect(iceSeen(s, "hq", "ice-wall-1").rezzed).toBe(false);
    expect(toCorpAction(s).corp.clicks).toBe(1);
  });

  it.skip("gives its host +1 strength for each time the Runner passes that ice, and none to other ice (filed, area 12, CR 1.13.6d)", () => {
    let s = play(board(), "rover-algorithm-1");
    s = pick(s, "enigma-1");
    expect(hostedTitles(s, "hq", "enigma-1")).toEqual(["Rover Algorithm"]);
    expect(iceSeen(s, "hq", "enigma-1").strength).toBe(2);
    s = endTurn(s);
    for (const strength of [3, 4]) {
      s = startRun(s, "hq", "encounter_ice", 0);
      while (!breakable(s, "gordian-blade-1").length) {
        s = must(s, {
          type: "use_paid_ability",
          cardId: "gordian-blade-1",
          abilityId: "gordian-pump",
        });
      }
      s = breakSub(s, "gordian-blade-1", 0);
      s = breakSub(s, "gordian-blade-1", 1);
      s = passRun(s);
      expect(iceSeen(s, "hq", "enigma-1").strength).toBe(strength);
      expect(iceSeen(s, "rd", "ice-wall-1").strength).toBe(1);
      s = toRunnerAction(s);
    }
  });

  it("gains no counter when the Runner does not pass its host (CR 6.1.3)", () => {
    let s = play(board(), "rover-algorithm-1");
    s = pick(s, "enigma-1");
    s = endTurn(s);
    // Unbroken, Enigma ends the run.
    s = passRun(startRun(s, "hq", "encounter_ice", 0));
    expect(iceSeen(s, "hq", "enigma-1").strength).toBe(2);
    // Another server's run passes no host ice either.
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "archives" });
    s = passRun(s);
    expect(iceSeen(s, "hq", "enigma-1").strength).toBe(2);
  });
});

describe("Wetwork Refit as a hosted condition counter", () => {
  function board(): GameState {
    let s = newGame({
      hq: ["wetwork-refit", "eli-1-0", "ichi-1-0", "enigma"],
      grip: ["sure-gamble", "diesel"],
    });
    s.corp.credits = 50; // installs and rezzes, not under test
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = corpInstall(s, "ichi-1-0-1", { ice: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    return s;
  }

  it("offers rezzed bioroid ice only: no unrezzed bioroid, no other rezzed ice (CR 1.15.2b)", () => {
    let s = rezByRuns(board(), [
      ["hq", "eli-1-0-1"],
      ["archives", "enigma-1"],
    ]);
    s = play(s, "wetwork-refit-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toEqual(["wetwork-host:eli-1-0-1"]);
  });

  it("with no rezzed bioroid ice does nothing and goes to Archives (CR 1.2.4, 8.6.7g)", () => {
    let s = rezByRuns(board(), [["archives", "enigma-1"]]);
    const before = snapshot(s);
    s = play(s, "wetwork-refit-1");
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "corp.discardPile": { to: ["wetwork-refit-1"] },
    });
    expect(hostedTitles(s, "archives", "enigma-1")).toEqual([]);
  });

  it("gives its host 1 core damage as the first subroutine: breaking the others leaves it (CR 9.8.3, 1.13.6d)", () => {
    let s = rezByRuns(board(), [["hq", "eli-1-0-1"]]);
    s = play(s, "wetwork-refit-1");
    s = pick(s, "eli-1-0-1");
    expect(hostedTitles(s, "hq", "eli-1-0-1")).toEqual(["Wetwork Refit"]);
    expect(s.corp.discardPile).not.toContain("wetwork-refit-1");
    s = startRun(endTurn(s), "hq", "encounter_ice", 0);
    s.runner.clicks = 4; // clicks to break with Eli's own ability
    const subs = legalActions(s).flatMap((a) =>
      a.type === "break_bioroid_subroutine" ? [a.subIndex] : [],
    );
    expect(subs).toEqual([0, 1, 2]);
    // Eli's two printed subroutines come after the gained one.
    s = must(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    s = must(s, { type: "break_bioroid_subroutine", subIndex: 2 });
    const grip = s.runner.hand.length;
    s = passRun(s);
    expect(s.runner.coreDamage).toBe(1);
    expect(s.runner.hand).toHaveLength(grip - 1);
  });

  it("breaking the first subroutine stops the core damage (CR 9.8.5)", () => {
    let s = rezByRuns(board(), [["hq", "eli-1-0-1"]]);
    s = play(s, "wetwork-refit-1");
    s = pick(s, "eli-1-0-1");
    s = startRun(endTurn(s), "hq", "encounter_ice", 0);
    s = must(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = passRun(s);
    expect(s.runner.coreDamage).toBe(0);
    // Eli's printed "End the run" resolved.
    expect(s.runner.hand).toHaveLength(3);
  });
});

describe("Transparency Initiative as a hosted condition counter", () => {
  /** Two agendas and an asset installed facedown; Transparency Initiative hosted on Priority Requisition. */
  function hosted(): GameState {
    let s = newGame({
      hq: [
        "transparency-initiative",
        "hostile-takeover",
        "priority-requisition",
        "pad-campaign",
      ],
    });
    s.corp.credits = 20; // advances, not under test
    s.corp.clicks = 10;
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = corpInstall(s, "priority-requisition-1", "new");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = play(s, "transparency-initiative-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    // Both agendas, not the asset.
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["ti:hostile-takeover-1", "ti:priority-requisition-1"]),
    );
    return pick(s, "priority-requisition-1");
  }

  it("turns only the chosen agenda faceup, where the Runner sees its name, and is hosted faceup on it (CR 1.13.6d, 1.21.1)", () => {
    const s = hosted();
    expect(s.cards["priority-requisition-1"]!.faceup).toBe(true);
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(false);
    const seen = JSON.stringify(engineIdView(s, "runner"));
    expect(seen).toContain("Priority Requisition");
    expect(seen).toContain("Transparency Initiative");
    expect(seen).not.toContain("Hostile Takeover");
    expect(s.corp.discardPile).toEqual([]);
    const roots = getPublicView(s, "runner").servers.flatMap((v) => v.root);
    expect(roots.map((c) => c.title)).toEqual([
      null,
      "Priority Requisition",
      null,
    ]);
  });

  it("pays 1 credit for each advance of its host and nothing for another agenda's (CR 9.6.6)", () => {
    let s = toCorpAction(hosted());
    // Each advance costs 1 credit; the host's is paid back.
    for (let i = 0; i < 2; i++) {
      const before = snapshot(s);
      s = toCorpAction(advance(s, "priority-requisition-1"));
      expect(s.corp.credits).toBe(before.corp.credits);
      expectStateDelta(before, s, {
        "corp.clicks": -1,
        "cards.priority-requisition-1.advancementCounters": 1,
      });
    }
    const before = snapshot(s);
    s = advance(s, "hostile-takeover-1");
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  it("with no agenda installed does nothing and goes to Archives (CR 1.2.4, 8.6.7g)", () => {
    let s = newGame({ hq: ["transparency-initiative", "pad-campaign"] });
    s = toCorpAction(corpInstall(s, "pad-campaign-1", "new"));
    s = play(s, "transparency-initiative-1");
    // Whatever is asked, no card is offered.
    expect((optionIds(s) ?? []).join()).not.toContain("pad-campaign");
    if (s.pendingChoice) s = pick(s, "none");
    expect(s.corp.discardPile).toEqual(["transparency-initiative-1"]);
    expect(s.cards["pad-campaign-1"]!.faceup).toBe(false);
  });

  it("is trashed to Archives when its host agenda is stolen (CR 1.13.13)", () => {
    let s = endTurn(hosted());
    const server = engineIdView(s, "runner").servers.find((x) =>
      JSON.stringify(x).includes("Priority Requisition"),
    )!;
    s = act(s, { type: "basic_run", serverId: server.id });
    s = passRun(s);
    if (s.pendingChoice) s = pick(s, "steal");
    expect(s.runner.scoreArea).toEqual(["priority-requisition-1"]);
    expect(s.corp.discardPile).toEqual(["transparency-initiative-1"]);
    expect(s.cards["transparency-initiative-1"]!.faceup).toBe(true);
  });
});

describe("MCA Informant as a hosted condition counter", () => {
  /** Kati Jones (connection) and Daily Casts (not) installed; the Corp's action with MCA Informant in HQ. */
  function board(): GameState {
    let s = newGame({
      hq: ["mca-informant"],
      grip: ["kati-jones", "daily-casts", "corroder"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 20; // installs, not under test
    s = runnerInstall(s, "kati-jones-1");
    s = runnerInstall(s, "daily-casts-1");
    s = runnerInstall(s, "corroder-1");
    s = nextCorpTurn(s);
    s.corp.credits = 10; // the play cost and one basic trash
    return s;
  }
  const canTrash = (s: GameState, cardId: string) =>
    legalActions(s).some(
      (a) => a.type === "basic_trash_resource" && a.cardId === cardId,
    );
  const GRANTED = "mca-informant-host-trash";

  it("offers installed connection resources only (CR 1.15.2b)", () => {
    const s = play(board(), "mca-informant-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toEqual(["host:kati-jones-1"]);
  });

  it("with no connection installed goes to Archives and still ends the Corp's action phase (CR 1.2.4, 5.4.3)", () => {
    let s = newGame({ hq: ["mca-informant"] });
    s = play(s, "mca-informant-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual(["mca-informant-1"]);
    // Two clicks are left, and the Corp gets no other action with them.
    const corpActs = (x: GameState) =>
      legalActions(x).some((a) => a.type === "basic_gain_credit");
    s = drive(s, (x) => corpActs(x) || x.activeSide === "runner");
    expect(s.activeSide).toBe("runner");
    expect(toRunnerAction(s).runner.clicks).toBe(4);
  });

  it.skip("makes the Runner count as tagged with no tag token: the Corp may trash a resource (filed, area 10, CR 1.9.4, 10.5.3)", () => {
    let s = board();
    expect(canTrash(s, "daily-casts-1")).toBe(false);
    s = pick(play(s, "mca-informant-1"), "kati-jones-1");
    expect(s.runner.tags).toBe(0);
    expect(s.cards["mca-informant-1"]!.zone).toBe("hosted:kati-jones-1");
    s = nextCorpTurn(toRunnerAction(s));
    expect(canTrash(s, "daily-casts-1")).toBe(true);
    expect(canTrash(s, "kati-jones-1")).toBe(true);
  });

  it("lets the Corp play Closed Accounts, which needs a tagged Runner, until its host is trashed (CR 1.9.4, 10.5.2)", () => {
    let s = newGame({
      hq: ["mca-informant", "closed-accounts"],
      grip: ["kati-jones"],
    });
    s = nextCorpTurn(runnerInstall(toRunnerAction(s), "kati-jones-1"));
    s.corp.credits = 10; // both play costs
    const playable = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "play_operation" && a.cardId === "closed-accounts-1",
      );
    expect(playable(s)).toBe(false);
    // Control: a tag token (set directly) makes the Runner tagged.
    const token = snapshot(s);
    token.runner.tags = 1;
    expect(playable(token)).toBe(true);
    s = pick(play(s, "mca-informant-1"), "kati-jones-1");
    s = toRunnerAction(s);
    expect(playable(nextCorpTurn(s))).toBe(true);
    // The Runner trashes Kati Jones, and MCA Informant with it: no tag.
    s.runner.credits = 2; // the granted ability's cost
    s = act(s, {
      type: "use_paid_ability",
      cardId: "kati-jones-1",
      abilityId: GRANTED,
    });
    expect(playable(nextCorpTurn(s))).toBe(false);
  });

  it("lets the Runner trash the host for a click and 2 credits, and the additional tag goes with it (CR 1.13.13)", () => {
    let s = pick(play(board(), "mca-informant-1"), "kati-jones-1");
    s = toRunnerAction(s);
    expect(usable(s, "kati-jones-1", GRANTED)).toBe(true);
    expect(usable(s, "daily-casts-1", GRANTED)).toBe(false);
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "kati-jones-1",
      abilityId: GRANTED,
    });
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "runner.clicks": -1,
      "runner.discardPile": { to: ["kati-jones-1"] },
      "corp.discardPile": { to: ["mca-informant-1"] },
    });
    s = nextCorpTurn(s);
    expect(canTrash(s, "daily-casts-1")).toBe(false);
  });

  it("the host's trash ability needs 2 credits (CR 1.16.1)", () => {
    let s = pick(play(board(), "mca-informant-1"), "kati-jones-1");
    s = toRunnerAction(s);
    s.runner.credits = 1; // one short
    expect(usable(s, "kati-jones-1", GRANTED)).toBe(false);
  });
});

describe("Political Graffiti as a hosted condition counter", () => {
  function board(agenda = true): GameState {
    let s = newGame({
      hq: agenda ? ["hostile-takeover"] : [],
      grip: ["political-graffiti", "clot"],
      corpIdentity: BABW,
    });
    if (agenda) s = installAndScore(s, "hostile-takeover-1");
    return toRunnerAction(s);
  }
  const graffiti = (s: GameState) =>
    act(s, {
      type: "play_event",
      cardId: "political-graffiti-1",
      serverId: "archives",
    });
  const corpPoints = (s: GameState) => engineIdView(s, "corp").self.scorePoints;

  /** Hosted on Hostile Takeover, with Clot installed first. */
  function hosted(): GameState {
    let s = board();
    s = toRunnerAction(runnerInstall(s, "clot-1"));
    expect(corpPoints(s)).toBe(1);
    s = passRun(graffiti(s));
    if (s.pendingChoice) {
      expect(s.pendingChoice.chooser).toBe("runner");
      s = pick(s, "hostile-takeover-1");
    }
    return s;
  }

  it("makes its host agenda worth 1 less while hosted, on neither discard pile (CR 1.13.2a, 8.6.6b)", () => {
    const s = hosted();
    expect(corpPoints(s)).toBe(0);
    expect(s.cards["political-graffiti-1"]!.zone).toBe(
      "hosted:hostile-takeover-1",
    );
    expect(s.runner.discardPile).not.toContain("political-graffiti-1");
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  it("with no scored agenda goes to the heap after the run (CR 1.2.4, 8.6.7g)", () => {
    let s = board(false);
    s = graffiti(s);
    s = passRun(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["political-graffiti-1"]);
    expect(toRunnerAction(s).runner.clicks).toBe(3);
  });

  it("control: the Corp's purge trashes Clot (CR 10.1.2)", () => {
    let s = nextCorpTurn(hosted());
    s = act(s, { type: "basic_purge_virus" });
    expect(s.runner.discardPile).toContain("clot-1");
  });

  it.skip("is trashed to the heap when the Corp purges virus counters, and the agenda is worth its printed points again (filed, area 10, CR 10.1.2, 10.1.4)", () => {
    let s = nextCorpTurn(hosted());
    s = act(s, { type: "basic_purge_virus" });
    expect(corpPoints(s)).toBe(1);
    expect(s.runner.discardPile).toContain("political-graffiti-1");
  });
});

describe("On the Lam as a hosted condition counter", () => {
  function board(resources: readonly string[]): GameState {
    let s = newGame({
      grip: ["on-the-lam", "corroder", ...resources],
    });
    s = toRunnerAction(s);
    s.runner.credits = 20; // installs and the event, not under test
    s.runner.clicks = 6;
    s = runnerInstall(s, "corroder-1");
    for (const r of resources) s = runnerInstall(s, `${r}-1`);
    return toRunnerAction(s);
  }

  it("offers installed resources only, not programs (CR 1.15.2b), and is hosted faceup (CR 1.13.2a)", () => {
    let s = play(board(["daily-casts", "kati-jones"]), "on-the-lam-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["host:daily-casts-1", "host:kati-jones-1"]),
    );
    s = pick(s, "daily-casts-1");
    expect(s.cards["on-the-lam-1"]).toMatchObject({
      zone: "hosted:daily-casts-1",
      faceup: true,
    });
    expect(s.runner.discardPile).toEqual([]);
  });

  it("with no resource installed does nothing and goes to the heap (CR 1.2.4, 8.6.7g)", () => {
    let s = board([]);
    const credits = s.runner.credits;
    s = play(s, "on-the-lam-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.credits).toBe(credits - 3);
    expect(s.runner.discardPile).toEqual(["on-the-lam-1"]);
  });
});
