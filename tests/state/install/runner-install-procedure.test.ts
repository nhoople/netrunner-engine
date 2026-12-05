/**
 * The Runner install procedure (slice 6a of the CR audit's area 6):
 * `installRunnerCard` follows CR 8.5.16 a–f for every Runner install, and
 * the basic install action (CR 5.2.7d) and its legal-action offers use it.
 * Also the play area for both sides: from step 8.5.16a until it lands, the
 * card being installed is in its side's play area, and each seat sees it
 * there as its face allows (CR 8.5.16a, 10.2.2a, 10.2.3b).
 *
 * Option ids: `cost-card:<id>` picks a program to trash first,
 * `cost-card-done` stops picking.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { InstallDestination } from "../../../src/state/types/actions.js";
import { installRunnerCard } from "../../../src/state/install/installRunner.js";
import {
  placeInPlayArea,
  returnFromPlayArea,
} from "../../../src/state/install/playArea.js";
import { enterSetAside } from "../../../src/state/zones.js";
import { applyRestrictionPlan } from "../../../src/legality/checkpointRules.js";
import { eventsOf } from "../../helpers/events.js";
import { playToRunnerAction, startRunAt } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  corpTurn,
  fresh,
  installIce,
  installRoot,
  installRunner,
  must,
  optionIds,
  put,
  runnerTurn,
  serverOf,
  setIdentity,
  toHand,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/** The basic install offers for `cardId`. */
function offers(s: GameState, cardId: string): Action[] {
  return legalActions(s).filter(
    (a) => a.type === "basic_install" && a.cardId === cardId,
  );
}

function install(
  cardId: string,
  destination: InstallDestination = { kind: "installed" },
  extra: { trashFirst?: true } = {},
): Action {
  return { type: "basic_install", cardId, destination, ...extra };
}

/** The refusal of `action`, or "" when it is applied. */
function refusal(s: GameState, action: Action): string {
  const result = applyAction(s, action);
  return result.ok ? "" : result.error;
}

/** The Runner's turn with `credits`, on a board with no ice. */
function runnerPlays(credits = 10): GameState {
  return runnerTurn(fresh(), credits);
}

describe("where a Runner card can be installed (CR 8.5.16b, 1.13.6)", () => {
  it("Egret cannot be installed when no ice is rezzed, and is not offered (CR 1.13.6c)", () => {
    const s = runnerPlays();
    installIce(s, "ice-wall", "iw-1", "hq", false);
    toHand(s, "runner", "egret", "eg-1");
    const onIce = install("eg-1", { kind: "host_ice", iceId: "iw-1" });
    expect(offers(s, "eg-1")).toEqual([]);
    expect(refusal(s, onIce)).toContain("rezzed piece of ice");
    // Rezzed, the same ice is offered and takes it.
    s.cards["iw-1"]!.rezzed = true;
    s.cards["iw-1"]!.faceup = true;
    expect(offers(s, "eg-1")).toEqual([onIce]);
    const t = must(s, onIce);
    expect(t.cards["eg-1"]!.hostId).toBe("iw-1");
  });

  it('a card that says "Install only on a rezzed piece of ice" is refused on an unrezzed one (Parasite, CR 1.13.6c)', () => {
    const s = runnerPlays();
    installIce(s, "ice-wall", "iw-1", "hq", false);
    installIce(s, "enigma", "en-1", "rd", true);
    toHand(s, "runner", "parasite", "pa-1");
    // The pinned cards do not carry this limit yet (paired cut B).
    s.cards["pa-1"]!.installOnIce = "rezzed";
    expect(offers(s, "pa-1")).toEqual([
      install("pa-1", { kind: "host_ice", iceId: "en-1" }),
    ]);
    expect(
      refusal(s, install("pa-1", { kind: "host_ice", iceId: "iw-1" })),
    ).toContain("rezzed piece of ice");
  });

  it("Ika installs in the rig: a trojan with no install limit is not held to ice (Ika ruling 1, CR 1.13.6c)", () => {
    const s = runnerPlays();
    installIce(s, "enigma", "en-1", "hq");
    toHand(s, "runner", "ika", "ika-1");
    expect(offers(s, "ika-1")).toContainEqual(install("ika-1"));
    expect(
      refusal(s, install("ika-1", { kind: "host_ice", iceId: "en-1" })),
    ).toContain("not installed onto ice");
    const t = must(s, install("ika-1"));
    expect(t.cards["ika-1"]!.zone).toBe("runner:installed");
    expect(t.cards["ika-1"]!.hostId).toBeUndefined();
  });

  it("Djinn can be installed on Leprechaun, which can host any 2 programs (CR 1.13.5, 1.2.1)", () => {
    const s = runnerPlays();
    installRunner(s, "leprechaun", "lep-1");
    toHand(s, "runner", "djinn", "dj-1");
    const onLep = install("dj-1", { kind: "host_card", hostId: "lep-1" });
    expect(offers(s, "dj-1")).toContainEqual(onLep);
    const t = must(s, onLep);
    expect(t.cards["dj-1"]!.hostId).toBe("lep-1");
  });

  it("a program can be installed on Scheherazade, and is offered (CR 1.13.6a)", () => {
    const s = runnerPlays();
    installRunner(s, "scheherazade", "sch-1");
    toHand(s, "runner", "corroder", "cor-1");
    const onSch = install("cor-1", { kind: "host_card", hostId: "sch-1" });
    expect(offers(s, "cor-1")).toContainEqual(onSch);
    const t = must(s, onSch);
    expect(t.cards["cor-1"]!.hostId).toBe("sch-1");
    // "Whenever you install a program on Scheherazade, gain 1."
    expect(t.runner.credits).toBe(10 - 2 + 1);
  });

  it("a program hosted on Scheherazade or Flame-out still uses memory, so it is refused when memory is full (CR 3.9.3b)", () => {
    const s = runnerPlays();
    s.runner.memoryLimit = 1;
    installRunner(s, "scheherazade", "sch-1");
    installRunner(s, "flame-out", "fo-1");
    installRunner(s, "gordian-blade", "gb-1");
    toHand(s, "runner", "corroder", "cor-1");
    // Offered only because Gordian Blade could be trashed to make room. A
    // host and the cards it is on are not offered for trashing.
    const trashable: Record<string, string[]> = {
      "sch-1": ["cost-card:gb-1"],
      "fo-1": ["cost-card:sch-1", "cost-card:gb-1"],
    };
    for (const [hostId, options] of Object.entries(trashable)) {
      const onHost = install("cor-1", { kind: "host_card", hostId });
      expect(offers(s, "cor-1")).toContainEqual(onHost);
      const asked = must(s, onHost);
      expect(optionIds(asked)).toEqual(options);
    }
    // With nothing to trash, neither host is offered or accepted.
    const bare = runnerPlays();
    bare.runner.memoryLimit = 0;
    installRunner(bare, "scheherazade", "sch-1");
    toHand(bare, "runner", "corroder", "cor-1");
    expect(offers(bare, "cor-1")).toEqual([]);
    expect(
      refusal(bare, install("cor-1", { kind: "host_card", hostId: "sch-1" })),
    ).toContain("Not enough memory");
  });

  it("Apex's Runner cannot install a non-virtual resource, and it is not offered (CR 1.2.2)", () => {
    const s = runnerPlays();
    setIdentity(s, "runner", "apex-invasive-predator");
    toHand(s, "runner", "daily-casts", "dc-1");
    expect(offers(s, "dc-1")).toEqual([]);
    expect(refusal(s, install("dc-1"))).toContain("non-virtual resources");
  });

  it("a card the Runner cannot pay for is not offered, and is refused (CR 8.5.11, 8.5.16d)", () => {
    const s = runnerPlays(1);
    toHand(s, "runner", "corroder", "cor-1");
    expect(offers(s, "cor-1")).toEqual([]);
    expect(refusal(s, install("cor-1"))).toContain("Insufficient credits");
    expect(s.runner.hand).toContain("cor-1");
  });

  it("after Signal Jamming's ability no Runner card can be installed until the run ends (CR 1.2.2)", () => {
    let s = playToRunnerAction(fresh());
    toHand(s, "runner", "corroder", "cor-1");
    s = startRunAt(s, "hq", "movement", null);
    put(s, "signal-jamming", "sj-1", "corp:play-area");
    const used = evalEffect(
      { state: s, sourceId: "sj-1" },
      { op: "do", action: { kind: "forbid_installs_until_run_end" } },
    );
    expect(used.ok).toBe(true);
    const result = installRunnerCard(s, "cor-1", { kind: "installed" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Signal Jamming");
    expect(s.cards["cor-1"]!.zone).toBe("runner:grip");
  });
});

describe("trashing programs first (CR 3.9.3b, 8.5.6c, 8.5.16c)", () => {
  it("the Runner may trash a program to make room for one that exceeds memory, before paying (CR 3.9.3b, 8.5.6c)", () => {
    const s = runnerPlays(2);
    s.runner.memoryLimit = 1;
    installRunner(s, "gordian-blade", "gb-1");
    toHand(s, "runner", "corroder", "cor-1");
    expect(offers(s, "cor-1")).toEqual([install("cor-1")]);
    const asked = must(s, install("cor-1"));
    // Step 8.5.16c comes before 8.5.16d: nothing is paid yet.
    expect(asked.runner.credits).toBe(2);
    expect(asked.cards["cor-1"]!.zone).toBe("runner:play-area");
    expect(optionIds(asked)).toEqual(["cost-card:gb-1"]);
    const t = must(asked, {
      type: "choose_option",
      optionId: "cost-card:gb-1",
    });
    expect(t.cards["gb-1"]!.zone).toBe("runner:heap");
    expect(t.cards["cor-1"]!.zone).toBe("runner:installed");
    expect(t.runner.credits).toBe(0);
  });

  it("a program whose cost counts the icebreakers left is not offered when the one it must trash leaves it unaffordable (Principia, CR 8.5.6c, 8.5.16c–d)", () => {
    const s = runnerPlays(3);
    s.runner.memoryLimit = 1;
    installRunner(s, "rising-tide", "rt-1");
    toHand(s, "runner", "principia", "pr-1");
    // With Rising Tide installed Principia costs 3, but Rising Tide must be
    // trashed to make room, and then it costs 4.
    expect(offers(s, "pr-1")).toEqual([]);
    expect(refusal(s, install("pr-1"))).toContain("Insufficient credits");
    s.runner.credits = 4;
    expect(offers(s, "pr-1")).toEqual([install("pr-1")]);
    const asked = must(s, install("pr-1"));
    const t = must(asked, {
      type: "choose_option",
      optionId: "cost-card:rt-1",
    });
    expect(t.cards["pr-1"]!.zone).toBe("runner:installed");
    expect(t.runner.credits).toBe(0);
  });

  it("the Runner may trash any installed program when installing one that fits, or none (CR 8.5.6c)", () => {
    const s = runnerPlays();
    installRunner(s, "gordian-blade", "gb-1");
    toHand(s, "runner", "corroder", "cor-1");
    const choosing = install(
      "cor-1",
      { kind: "installed" },
      { trashFirst: true },
    );
    expect(offers(s, "cor-1")).toEqual([install("cor-1"), choosing]);
    const asked = must(s, choosing);
    expect(optionIds(asked)).toEqual(["cost-card:gb-1", "cost-card-done"]);
    // Trash none: Corroder installs beside Gordian Blade.
    const none = must(asked, {
      type: "choose_option",
      optionId: "cost-card-done",
    });
    expect(none.cards["gb-1"]!.zone).toBe("runner:installed");
    expect(none.cards["cor-1"]!.zone).toBe("runner:installed");
    // Trash Gordian Blade: the Runner trashes it (CR 1.14.5).
    const result = applyAction(asked, {
      type: "choose_option",
      optionId: "cost-card:gb-1",
    });
    if (!result.ok) throw new Error(result.error);
    let t = result.state;
    if (optionIds(t).includes("cost-card-done")) {
      t = must(t, { type: "choose_option", optionId: "cost-card-done" });
    }
    expect(t.cards["gb-1"]!.zone).toBe("runner:heap");
    expect(t.cards["cor-1"]!.zone).toBe("runner:installed");
  });

  it("programs over the memory limit at a checkpoint are trashed by the Runner (CR 3.9.3c, 10.3.1e, 1.14.5a)", () => {
    const s = runnerPlays();
    installRunner(s, "gordian-blade", "gb-1");
    eventsOf(s);
    applyRestrictionPlan(s, { programs: ["gb-1"], keep: null });
    const trash = eventsOf(s).find((e) => e.kind === "trash_card");
    expect(trash).toMatchObject({ card: "gb-1", by: "runner" });
  });
});

describe("the card as it lands (CR 8.5.16e)", () => {
  it("a Runner card is installed faceup and is never rezzed, and the install is recorded (CR 8.5.4, 8.5.16e)", () => {
    const s = runnerPlays();
    toHand(s, "runner", "corroder", "cor-1");
    s.cards["cor-1"]!.rezzed = true;
    const result = applyAction(s, install("cor-1"));
    if (!result.ok) throw new Error(result.error);
    const card = result.state.cards["cor-1"]!;
    expect(card.faceup).toBe(true);
    expect(card.rezzed).toBe(false);
    expect(result.state.cardBeingInstalled ?? null).toBeNull();
    expect(result.events).toContainEqual({
      kind: "install_card",
      card: "cor-1",
      server: null,
      host: null,
      newServer: false,
      cost: 2,
      // The zone it came from, for "from your grip" and "from your heap"
      // conditions (Bazaar, Exile, Autoscripter).
      from: "runner:grip",
    });
  });

  it("a second console trashes the first at the checkpoint, which no player carries out (CR 3.8.5b, 10.3.1d)", () => {
    const s = runnerPlays();
    installRunner(s, "desperado", "de-1");
    toHand(s, "runner", "desperado", "de-2");
    const result = applyAction(s, install("de-2"));
    if (!result.ok) throw new Error(result.error);
    expect(result.state.cards["de-2"]!.zone).toBe("runner:installed");
    expect(result.state.cards["de-1"]!.zone).toBe("runner:heap");
    expect(result.events).toContainEqual({
      kind: "trash_card",
      card: "de-1",
      by: null,
      cause: "checkpoint",
    });
  });
});

describe("the play area while a card is installed (CR 8.5.16a)", () => {
  it("a program being installed is in the Runner's play area, and both seats see it there (CR 8.5.16a, 10.2.3b)", () => {
    const s = runnerPlays();
    s.runner.memoryLimit = 1;
    installRunner(s, "gordian-blade", "gb-1");
    toHand(s, "runner", "corroder", "cor-1");
    toHand(s, "runner", "sure-gamble", "sg-1");
    const asked = must(s, install("cor-1"));
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      const view = engineIdView(asked, viewer);
      const runner = viewer === "runner" ? view.self : view.opponent;
      expect(runner.playArea).toEqual([
        expect.objectContaining({
          id: "cor-1",
          title: "Corroder",
          faceup: true,
        }),
      ]);
      expect(runner.handCount).toBe(1);
    }
  });

  it("a facedown card being installed is in the play area and the Runner sees only that a card is there (CR 8.5.16a, 10.2.2a)", () => {
    const s = corpTurn(fresh(), 1);
    toHand(s, "corp", "ice-wall", "iw-new");
    const hqBefore = s.corp.hand.length;
    for (const id of ["hq-ice-a", "hq-ice-b"]) {
      installIce(s, "ice-wall", id, "hq", id === "hq-ice-a");
    }
    const asked = must(s, {
      type: "basic_install",
      cardId: "iw-new",
      destination: { kind: "protect", serverId: "hq" },
      trashFirst: true,
    });
    expect(asked.cards["iw-new"]!.zone).toBe("corp:play-area");
    expect(asked.corp.hand).not.toContain("iw-new");
    for (const viewer of ["runner", "spectator"] as const) {
      const corp = engineIdView(asked, viewer)[
        viewer === "runner" ? "opponent" : "self"
      ];
      expect(corp.playArea).toHaveLength(1);
      expect(corp.playArea[0]).toMatchObject({ title: null, faceup: false });
      expect(corp.handCount).toBe(hqBefore - 1);
    }
    const own = engineIdView(asked, "corp").self;
    expect(own.playArea).toEqual([
      expect.objectContaining({ id: "iw-new", title: "Ice Wall" }),
    ]);
  });

  it("a facedown Corp card that is not installed goes back to HQ and is no longer shown in the play area (CR 8.5.14, 10.2.2a)", () => {
    const s = corpTurn(fresh(), 1);
    toHand(s, "corp", "ice-wall", "iw-back");
    const hqBefore = s.corp.hand.length;
    expect(placeInPlayArea(s, "iw-back", false)).toBe(true);
    expect(engineIdView(s, "runner").opponent.handCount).toBe(hqBefore - 1);
    returnFromPlayArea(s, "iw-back");
    expect(s.cards["iw-back"]!.zone).toBe("corp:hq");
    expect(s.cardBeingInstalled ?? null).toBeNull();
    for (const viewer of ["runner", "spectator"] as const) {
      const corp = engineIdView(s, viewer)[
        viewer === "runner" ? "opponent" : "self"
      ];
      expect(corp.playArea).toEqual([]);
      expect(corp.handCount).toBe(hqBefore);
    }
  });

  it("a card installed faceup shows in the play area while the Corp chooses (Oaktown Renovation, CR 8.5.16a, 10.2.3b)", () => {
    const s = corpTurn(fresh(), 5);
    installRoot(s, "pad-campaign", "pad", false);
    const remote = serverOf(s, "pad");
    toHand(s, "corp", "oaktown-renovation", "oak");
    const asked = must(s, {
      type: "basic_install",
      cardId: "oak",
      destination: { kind: "remote_root", serverId: remote },
      trashFirst: true,
    });
    expect(asked.cards["oak"]!.zone).toBe("corp:play-area");
    const corp = engineIdView(asked, "runner").opponent;
    expect(corp.playArea).toEqual([
      expect.objectContaining({
        id: "oak",
        title: "Oaktown Renovation",
        faceup: true,
      }),
    ]);
  });

  it("an install that does not happen puts the card back where it was, with its face (CR 1.16.1, 8.5.14)", () => {
    const s = runnerPlays(0);
    toHand(s, "runner", "sure-gamble", "sg-1");
    toHand(s, "runner", "corroder", "cor-1");
    toHand(s, "runner", "daily-casts", "dc-1");
    expect(placeInPlayArea(s, "cor-1", true)).toBe(true);
    expect(s.runner.hand).toEqual(["sg-1", "dc-1"]);
    const result = installRunnerCard(s, "cor-1", { kind: "installed" });
    expect(result.ok).toBe(false);
    expect(s.runner.hand).toEqual(["sg-1", "cor-1", "dc-1"]);
    expect(s.cards["cor-1"]!.zone).toBe("runner:grip");
    expect(s.cardBeingInstalled ?? null).toBeNull();
  });

  it("a facedown set-aside card that is not installed goes back into its set-aside group, which both seats still see (Street Peddler, CR 4.8.7, 8.5.14)", () => {
    const s = runnerPlays(0);
    toHand(s, "runner", "corroder", "cor-1");
    toHand(s, "runner", "daily-casts", "dc-1");
    const group = enterSetAside(s, ["cor-1", "dc-1"], {
      side: "runner",
      faceup: false,
    });
    expect(placeInPlayArea(s, "cor-1", true)).toBe(true);
    returnFromPlayArea(s, "cor-1");
    expect(s.cards["cor-1"]!.zone).toBe("runner:set-aside");
    expect(s.cards["cor-1"]!.faceup).toBe(false);
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      const aside = engineIdView(s, viewer).setAside ?? [];
      expect(
        aside.filter((c) => c.side === "runner").map((c) => c.groupId),
      ).toEqual([group, group]);
    }
  });
});
