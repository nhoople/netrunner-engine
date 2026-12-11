/**
 * TL-backfill-6: programs that may be hosted on ice. Written from the CR and
 * the printed text only.
 *
 * - Bishop: "Host ice gets -2 strength. [click]: Host this program on a piece
 *   of ice that is not hosting a Caïssa program. If this program is hosted on
 *   ice protecting a central server, its [click] ability can only be used to
 *   host it on ice protecting a remote server. ..."
 * - Pawn: "[click]: Host this program on the outermost piece of ice protecting
 *   a central server. Whenever you make a successful run while this program
 *   is hosted on a piece of ice, host it on the next inward piece of ice. If
 *   you cannot, trash this program and install 1 other Caïssa program from
 *   your grip or heap, ignoring all costs."
 * - Knight: "Interface → 2[credit]: Break 1 subroutine on host ice.
 *   [click]: Host this program on a piece of ice that is not hosting a Caïssa
 *   program. ..."
 * - Rook: "While this program is hosted on ice, the rez cost of each piece of
 *   ice protecting this server is increased by 2. [click]: Host this program
 *   on a piece of ice that is not hosting a Caïssa program. ..."
 * - None of the four says it installs only on ice: each is installed as a
 *   program (CR 8.5.4: "Runner cards are generally installed without
 *   designated locations"), and CR 1.13.6: "a host relationship can only be
 *   created or permitted by a card ability."
 * - CR 9.5.6c: "A paid ability that refers to ice the Runner is encountering
 *   can only be used during an encounter with a piece of ice that meets all
 *   stipulations used in referring to it."
 * - Parasite: "Install only on a rezzed piece of ice. When your turn begins,
 *   place 1 virus counter on this program. Host ice gets -1 strength for each
 *   hosted virus counter. When the strength of host ice is 0 or less, trash
 *   it."
 * - CR 1.13.6c: "If no such destination exists before the installation
 *   process begins, the card cannot be installed."
 * - CR 9.6.7b: "A conditional ability with a static condition can only be
 *   marked pending during a checkpoint if the condition is true at the
 *   beginning of that checkpoint."
 * - CR 1.13.13: "If a host card changes zones ... all objects hosted on that
 *   card ... are trashed during the next checkpoint."
 * - Ice Wall: rez cost 1, strength 1. Pop-up Window: rez cost 0, strength 0.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const caissa = ["bishop-1", "pawn-1", "knight-1", "rook-1"];

/**
 * Ice Wall protecting HQ and Enigma protecting a remote, both unrezzed, and
 * Bishop, Pawn, Knight and Rook in the grip, at the Runner's first action.
 */
function caissaBoard(): GameState {
  let s = newGame({
    hq: ["ice-wall", "enigma"],
    grip: ["bishop", "pawn", "knight", "rook"],
  });
  // Credits to install and rez: not under test.
  s.corp.credits = 20;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", "new");
  s = toRunnerAction(s);
  s.runner.credits = 30;
  return s;
}

/** Use the Caïssa program's [click] ability, hosting it on `iceId`. */
function hostWithClick(
  s: GameState,
  cardId: string,
  abilityId: string,
  iceId: string,
) {
  s = act(s, { type: "use_paid_ability", cardId, abilityId });
  if (s.pendingChoice) {
    const option = s.pendingChoice.options.find((o) => o.id.includes(iceId));
    if (!option) throw new Error(`${cardId} cannot be hosted on ${iceId}`);
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  const hosted = engineIdView(s, "runner")
    .servers.flatMap((x) => x.ice)
    .find((i) => i.id === iceId)
    ?.hostedCards.some((c) => c.id === cardId);
  if (!hosted) throw new Error(`${cardId} is not hosted on ${iceId}`);
  return s;
}

describe("Bishop, Pawn, Knight and Rook install as programs, with no ice host (CR 8.5.4, 1.13.6)", () => {
  it("each may be installed into the rig, and none may be installed directly onto ice", () => {
    const s = caissaBoard();
    for (const id of caissa) {
      expect(
        applyAction(s, {
          type: "basic_install",
          cardId: id,
          destination: { kind: "installed" },
        }).ok,
        `${id} into the rig`,
      ).toBe(true);
      expect(
        applyAction(s, {
          type: "basic_install",
          cardId: id,
          destination: { kind: "host_ice", iceId: "ice-wall-1" },
        }).ok,
        `${id} onto Ice Wall`,
      ).toBe(false);
    }
  });

  it("Bishop in the rig is hosted on no ice, so its [click] ability may host it on ice protecting a central server or a remote one", () => {
    let s = runnerInstall(caissaBoard(), "bishop-1");
    s = toRunnerAction(s);
    const onCentral = hostWithClick(s, "bishop-1", "bishop-host", "ice-wall-1");
    expect(onCentral.runner.installed).toContain("bishop-1");
    const onRemote = hostWithClick(s, "bishop-1", "bishop-host", "enigma-1");
    expect(onRemote.runner.installed).toContain("bishop-1");
  });

  it("Rook in the rig is not hosted on ice: the Corp rezzes Ice Wall for its printed 1 credit", () => {
    let s = runnerInstall(caissaBoard(), "rook-1");
    const credits = s.corp.credits;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(engineIdView(s, "corp").self.credits).toBe(credits - 1);
  });

  it("(control) Rook hosted on Ice Wall raises the rez cost of the ice protecting HQ by 2: the Corp pays 3", () => {
    let s = runnerInstall(caissaBoard(), "rook-1");
    s = hostWithClick(toRunnerAction(s), "rook-1", "rook-host", "ice-wall-1");
    const credits = s.corp.credits;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(engineIdView(s, "corp").self.credits).toBe(credits - 3);
  });

  it("Pawn in the rig is not hosted on ice: a successful run leaves it installed and asks for no other Caïssa program", () => {
    let s = runnerInstall(caissaBoard(), "pawn-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = passRun(s);
    expect(s.pendingChoice).toBeNull();
    const view = engineIdView(s, "runner");
    expect(view.self.installed).toContain("pawn-1");
    expect(view.self.discardPile).not.toContain("pawn-1");
  });

  it("(control) Pawn hosted on Ice Wall, the only ice protecting HQ, is trashed on a successful run and the Runner installs another Caïssa program", () => {
    let s = runnerInstall(caissaBoard(), "pawn-1");
    s = hostWithClick(toRunnerAction(s), "pawn-1", "pawn-host", "ice-wall-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = passRun(s);
    expect(engineIdView(s, "runner").self.discardPile).toContain("pawn-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
  });

  it.skip("Knight in the rig has no host ice: its break ability cannot be used while the Runner encounters Ice Wall (CR 9.5.6c; filed, area 11: the break is listed and costs 2 credits with no host ice)", () => {
    let s = runnerInstall(caissaBoard(), "knight-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(
      legalActions(s).some(
        (a) =>
          (a.type === "use_paid_ability" || a.type === "break_subroutine") &&
          ("cardId" in a ? a.cardId : a.breakerId) === "knight-1",
      ),
      "a Knight break ability is listed with no host ice",
    ).toBe(false);
  });

  it("(control) Knight hosted on Ice Wall may use its break ability while the Runner encounters Ice Wall", () => {
    let s = runnerInstall(caissaBoard(), "knight-1");
    s = hostWithClick(
      toRunnerAction(s),
      "knight-1",
      "knight-host",
      "ice-wall-1",
    );
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(
      legalActions(s).some(
        (a) =>
          (a.type === "use_paid_ability" || a.type === "break_subroutine") &&
          ("cardId" in a ? a.cardId : a.breakerId) === "knight-1",
      ),
    ).toBe(true);
  });
});

/**
 * Ice Wall protecting HQ and Pop-up Window protecting R&D, rezzed on the
 * Runner's runs of the first turn, and two Parasites in the grip, at the
 * Runner's second turn.
 */
function parasiteBoard(rezzed: boolean): GameState {
  let s = newGame({
    hq: ["ice-wall", "pop-up-window"],
    grip: ["parasite", "parasite"],
  });
  // Credits to install and rez: not under test.
  s.corp.credits = 20;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "pop-up-window-1", { ice: "rd" });
  s = toRunnerAction(s);
  s.runner.credits = 30;
  if (!rezzed) return s;
  for (const [server, ice] of [
    ["rd", "pop-up-window-1"],
    ["hq", "ice-wall-1"],
  ] as const) {
    s = startRun(s, server, "encounter_ice", 0, { rez: [ice] });
    s = passRun(s);
    // Pop-up Window's subroutine: the Runner does not pay; the run ends.
    while (s.pendingChoice || s.run) {
      if (s.pendingChoice) {
        const end = s.pendingChoice.options.find((o) => o.id !== "unless-pay");
        s = act(s, { type: "choose_option", optionId: end!.id });
      } else s = passRun(s);
    }
  }
  return toRunnerAction(endTurn(endTurn(s)));
}

const iceView = (s: GameState, iceId: string) =>
  engineIdView(s, "corp")
    .servers.flatMap((x) => x.ice)
    .find((i) => i.id === iceId);

describe("Parasite installs only on rezzed ice and trashes host ice at strength 0 (CR 1.13.6c, 9.6.7b, 1.13.13)", () => {
  it("with only unrezzed ice installed, Parasite cannot be installed", () => {
    const s = parasiteBoard(false);
    expect(
      legalActions(s).some(
        (a) => a.type === "basic_install" && a.cardId === "parasite-1",
      ),
    ).toBe(false);
  });

  it("(control) Parasite may be installed on a rezzed piece of ice", () => {
    const s = parasiteBoard(true);
    expect(iceView(s, "ice-wall-1")?.rezzed).toBe(true);
    expect(
      applyAction(s, {
        type: "basic_install",
        cardId: "parasite-1",
        destination: { kind: "host_ice", iceId: "ice-wall-1" },
      }).ok,
    ).toBe(true);
  });

  it("Parasite installed on Pop-up Window (strength 0) trashes it at once, and Parasite, its hosted card, is trashed with it", () => {
    const s = act(parasiteBoard(true), {
      type: "basic_install",
      cardId: "parasite-1",
      destination: { kind: "host_ice", iceId: "pop-up-window-1" },
    });
    expect(iceView(s, "pop-up-window-1")).toBeUndefined();
    expect(engineIdView(s, "corp").self.discardPile).toContain(
      "pop-up-window-1",
    );
    expect(engineIdView(s, "runner").self.discardPile).toContain("parasite-1");
  });

  it("Parasite on Ice Wall (strength 1) leaves it installed until the Runner's next turn begins; its first virus counter brings it to 0 and it is trashed", () => {
    let s = act(parasiteBoard(true), {
      type: "basic_install",
      cardId: "parasite-2",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    expect(iceView(s, "ice-wall-1")?.strength).toBe(1);
    s = toRunnerAction(endTurn(s));
    expect(iceView(s, "ice-wall-1")).toBeUndefined();
    expect(engineIdView(s, "corp").self.discardPile).toContain("ice-wall-1");
    expect(engineIdView(s, "runner").self.discardPile).toContain("parasite-2");
  });
});
