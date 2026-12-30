/**
 * TL-survivors-3a, pending choices: which prevention abilities can be used on
 * a tag, an expose, a trash or damage, what they cost, and what passing does.
 *
 * - CR 9.2.9d: the player with priority in an interrupt window can use a
 *   relevant paid ability interrupt; CR 9.2.9c: or they pass. CR 9.5.3:
 *   "Paid abilities are always optional." CR 9.2.9f and 9.6.9b: a relevant
 *   mandatory conditional interrupt must be triggered before its controller
 *   can pass.
 * - CR 9.9.3, 9.9.4d: an ability that prevents something else is not relevant
 *   to the imminent instruction and cannot be used.
 * - CR 1.16.1: a player who cannot pay a cost in full cannot use the ability.
 *
 * The printed text each test rests on is quoted above it.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq, setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { must } from "../../rulings/rulings-helpers.js";

type Use = Extract<Action, { type: "use_paid_ability" }>;
const use = (cardId: string, abilityId: string): Use => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

const DECOY = use("decoy-1", "decoy-prevent-tag");
const CITY_HALL = use("new-angeles-city-hall-1", "nach-prevent-tag");
const CONSTRUCT = use("sacrificial-construct-1", "sacrificial-prevent-trash");
const FALL_GUY = use("fall-guy-1", "fall-guy-prevent");
const LLDS_PAY = use("llds-energy-regulator-1", "llds-prevent-credits");
const LLDS_TRASH = use("llds-energy-regulator-1", "llds-prevent-trash");
const DUMMY_BOX = use("dummy-box-1", "dummy-box-prevent");
const ZAIBATSU_PAY = use(
  "zaibatsu-loyalty-1",
  "zaibatsu-prevent-expose-credit",
);
const ZAIBATSU_TRASH = use(
  "zaibatsu-loyalty-1",
  "zaibatsu-prevent-expose-trash",
);
const MURESH = use("muresh-bodysuit-1", "muresh-bodysuit-prevent");
const DRONE = use("recon-drone-1", "recon-drone-prevent");

/** The abilities that can be used now, as "card/ability". */
const usable = (s: GameState) =>
  anyOrder([
    ...new Set(
      legalActions(s).flatMap((a) =>
        a.type === "use_paid_ability" ? [`${a.cardId}/${a.abilityId}`] : [],
      ),
    ),
  ]);
const names = (...uses: Use[]) =>
  anyOrder(uses.map((u) => `${u.cardId}/${u.abilityId}`));

const offers = (s: GameState, type: Action["type"]) =>
  legalActions(s).some((a) => a.type === type);

/** Trying `action` is refused, and nothing is paid or moved. */
function expectRefused(s: GameState, action: Action): void {
  const before = snapshot(s);
  expect(applyAction(s, action).ok, JSON.stringify(action)).toBe(false);
  expect(s).toEqual(before);
}

/** Play goes on: the Corp's next action comes, with clicks left. */
function expectCorpGoesOn(s: GameState): void {
  const next = toCorpAction(s);
  expect(next.timingKey).toBe("corp.takeAction");
  expect(next.corp.clicks).toBe(2);
}

/** A game whose grip is exactly `grip`, without the builder's program. */
function newGameNoProgram(hq: string[], grip: string[]): GameState {
  const s = newGame({ hq, grip });
  setZone(
    s,
    "runner:grip",
    s.runner.hand.filter((id) => id !== "runner-program-1"),
  );
  return s;
}

/** The Runner's turn 1: `rig` installed. Clicks topped up for the installs. */
function withRig(s: GameState, rig: readonly string[]): GameState {
  s = endTurn(s);
  // Clicks are only raised to fit the setup installs in one turn.
  s.runner.clicks = 8;
  s.runner.credits = 10;
  for (const c of rig) s = runnerInstall(s, `${c}-1`);
  return s;
}

// ---------------------------------------------------------------------------

/**
 * SEA Source: "Play only if the Runner made a successful run during their
 * last turn. Trace[3]. If successful, give the Runner 1 tag."
 * Decoy: "[interrupt] → [trash]: Prevent 1 tag." New Angeles City Hall:
 * "[interrupt] → 2[credit]: Prevent 1 tag. When you steal an agenda, trash
 * this resource." Sacrificial Construct: "[interrupt] → [trash]: Prevent a
 * player from trashing 1 installed program or piece of hardware."
 */
describe("a tag with Decoy, New Angeles City Hall and Sacrificial Construct installed", () => {
  function atTag(credits: number): GameState {
    const rig = ["decoy", "new-angeles-city-hall", "sacrificial-construct"];
    let s = withRig(newGame({ hq: ["sea-source"], grip: rig }), rig);
    s = passRun(
      act(toRunnerAction(s), { type: "basic_run", serverId: "archives" }),
    );
    s = endTurn(s);
    // The credits the situation names; how they got there is not the point.
    s.runner.credits = credits;
    s = play(s, "sea-source-1");
    // Neither player spends on the trace, if asked: strength 3 beats 0 link.
    for (let i = 0; i < 6 && !offers(s, "accept_tags"); i++) {
      const next = legalActions(s).find(
        (a) =>
          (a.type === "boost_trace" && a.credits === 0) ||
          (a.type === "spend_link" && a.amount === 0) ||
          a.type === "resolve_trace" ||
          a.type === "pass_window",
      );
      if (!next) break;
      s = must(s, next);
    }
    expect(s.runner.tags).toBe(0);
    return s;
  }

  it("1 credit: Decoy can be used, or the tag taken; not New Angeles City Hall, not Sacrificial Construct (CR 9.2.9d, 9.9.4d, 1.16.1)", () => {
    const s = atTag(1);
    expect(usable(s)).toEqual(names(DECOY));
    expect(offers(s, "accept_tags")).toBe(true);
    expectRefused(s, CITY_HALL);
    expectRefused(s, CONSTRUCT);

    const prevented = must(s, DECOY);
    expect(prevented.runner.tags).toBe(0);
    expect(prevented.runner.credits).toBe(1);
    expect(prevented.runner.discardPile).toEqual(["decoy-1"]);
    expectCorpGoesOn(prevented);

    const taken = must(s, { type: "accept_tags" });
    expectStateDelta(s, taken, { "runner.tags": 1 });
    expect(taken.runner.discardPile).toEqual([]);
    expect(taken.runner.installed).toHaveLength(3);
    expectCorpGoesOn(taken);
  });

  it("2 credits: New Angeles City Hall can also be used: 0 credits, no tag, and it and Decoy stay installed (CR 9.2.9d, 9.9.4d, 9.9.7a)", () => {
    const s = atTag(2);
    expect(usable(s)).toEqual(names(DECOY, CITY_HALL));
    expectRefused(s, CONSTRUCT);
    const after = must(s, CITY_HALL);
    expect(after.runner.credits).toBe(0);
    expect(after.runner.tags).toBe(0);
    expect(anyOrder(after.runner.installed)).toEqual(
      anyOrder([
        "decoy-1",
        "new-angeles-city-hall-1",
        "sacrificial-construct-1",
      ]),
    );
    expect(after.runner.discardPile).toEqual([]);
    // The value may still be modified at 0 (CR 9.9.7a), so Decoy may be used
    // until the Runner declines; no tag is left to take (CR 9.9.7d).
    expect(usable(after)).toEqual(names(DECOY));
    const declined = must(after, { type: "accept_tags" });
    expect(declined.runner.tags).toBe(0);
    expect(declined.runner.discardPile).toEqual([]);
    expectCorpGoesOn(declined);
  });
});

// ---------------------------------------------------------------------------

/**
 * Zaibatsu Loyalty: "[interrupt] → When a card would be exposed, you may rez
 * this asset. [interrupt] → 1[credit] or [trash]: Prevent 1 card from being
 * exposed." Infiltration: "Gain 2[credit] or expose 1 card."
 */
describe("Infiltration exposes Hostile Takeover while Zaibatsu Loyalty is facedown elsewhere", () => {
  const ZAIBATSU = "zaibatsu-loyalty-1";
  const TARGET = "hostile-takeover-1";

  /** The Corp is offered the rez of Zaibatsu Loyalty. */
  function atRezOffer(corpCredits: number): GameState {
    let s = newGame({
      hq: ["zaibatsu-loyalty", "hostile-takeover"],
      grip: ["infiltration"],
    });
    s = corpInstall(s, ZAIBATSU, "new");
    s = corpInstall(s, TARGET, "new");
    s = endTurn(s);
    // The credits the situation names; how they got there is not the point.
    s.corp.credits = corpCredits;
    s = play(s, "infiltration-1");
    s = must(s, { type: "choose_option", optionId: "expose" });
    s = must(s, { type: "choose_option", optionId: `expose:${TARGET}` });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.id))).toEqual(
      anyOrder([`zaibatsu-rez:${ZAIBATSU}`, "decline-rez"]),
    );
    expect(exposed(s)).toEqual([]);
    return s;
  }
  const rezzed = (corpCredits: number): GameState => {
    const s = must(atRezOffer(corpCredits), {
      type: "choose_option",
      optionId: `zaibatsu-rez:${ZAIBATSU}`,
    });
    expect(s.cards[ZAIBATSU]!.faceup).toBe(true);
    // Rez cost 0.
    expect(s.corp.credits).toBe(corpCredits);
    return s;
  };
  /** The cards the Runner has been shown (CR 1.21.3, 1.21.4). */
  const exposed = (s: GameState) =>
    getPublicView(s, "runner").reveals.flatMap((r) =>
      r.cards.map((c) => c.title),
    );
  /** The Runner's next action, with 3 of their 4 clicks left. */
  function expectRunnerGoesOn(s: GameState): void {
    const next = toRunnerAction(s);
    expect(next.timingKey).toBe("runner.takeAction");
    expect(next.runner.clicks).toBe(3);
    expect(next.runner.discardPile).toEqual(["infiltration-1"]);
  }

  it("rezzed with 0 credits: the Corp cannot pay 1, but can trash it, and the card stays hidden from the Runner (CR 9.2.9d, 9.9.4d, 1.16.1)", () => {
    const s = rezzed(0);
    expect(usable(s)).toEqual(names(ZAIBATSU_TRASH));
    expectRefused(s, ZAIBATSU_PAY);
    const after = must(s, ZAIBATSU_TRASH);
    expect(after.corp.discardPile).toEqual([ZAIBATSU]);
    expect(after.corp.credits).toBe(0);
    expect(exposed(after)).toEqual([]);
    expect(after.cards[TARGET]!.faceup).toBe(false);
    expect(JSON.stringify(engineIdView(after, "runner"))).not.toContain(
      "Hostile Takeover",
    );
    expectRunnerGoesOn(after);
  });

  it("control: rezzed with 1 credit, the Corp can pay 1 instead: Zaibatsu Loyalty stays and nothing is exposed (CR 9.2.9d)", () => {
    const s = rezzed(1);
    expect(usable(s)).toEqual(names(ZAIBATSU_PAY, ZAIBATSU_TRASH));
    const after = must(s, ZAIBATSU_PAY);
    expect(after.corp.credits).toBe(0);
    expect(after.corp.discardPile).toEqual([]);
    expect(serverOf(after, ZAIBATSU)).toBe(serverOf(s, ZAIBATSU));
    expect(exposed(after)).toEqual([]);
    expectRunnerGoesOn(after);
  });

  it.skip("rezzed with 0 credits, the Corp may pass instead: the card is exposed and Zaibatsu Loyalty stays rezzed (filed, area 11, CR 9.2.9c, 9.5.3)", () => {
    let s = rezzed(0);
    const pass = legalActions(s).find(
      (a) => a.type === "accept_expose" || a.type === "pass_window",
    );
    expect(pass, "the Corp can let the card be exposed").toBeDefined();
    const server = serverOf(s, ZAIBATSU);
    s = must(s, pass!);
    expect(exposed(s)).toEqual(["Hostile Takeover"]);
    expect(serverOf(s, ZAIBATSU)).toBe(server);
    expect(s.cards[ZAIBATSU]!.faceup).toBe(true);
    expect(s.corp.discardPile).toEqual([]);
    expectRunnerGoesOn(s);
  });

  it("never rezzed: it has no prevention to use and the card is exposed, still installed facedown (CR 9.9.3a, 1.21.4)", () => {
    const s = atRezOffer(1);
    expectRefused(s, ZAIBATSU_PAY);
    expectRefused(s, ZAIBATSU_TRASH);
    const after = must(s, { type: "choose_option", optionId: "decline-rez" });
    expect(usable(after)).toEqual(names());
    expectRefused(after, ZAIBATSU_PAY);
    expectRefused(after, ZAIBATSU_TRASH);
    expect(exposed(after)).toEqual(["Hostile Takeover"]);
    expect(after.cards[TARGET]!.faceup).toBe(false);
    expect(after.cards[ZAIBATSU]!.faceup).toBe(false);
    for (const id of [ZAIBATSU, TARGET])
      expect(serverOf(after, id)).toBe(serverOf(s, id));
    expect(after.corp.credits).toBe(1);
    expectRunnerGoesOn(after);
  });
});

// ---------------------------------------------------------------------------

/**
 * Retribution: "Play only if the Runner is tagged. Trash 1 installed program
 * or piece of hardware." Sacrificial Construct: "[interrupt] → [trash]:
 * Prevent a player from trashing 1 installed program or piece of hardware."
 * Fall Guy: "[interrupt] → [trash]: Prevent a player from trashing another
 * installed resource. [trash]: Gain 2[credit]." LLDS Energy Regulator:
 * "[interrupt] → 3[credit] or [trash]: Prevent a player from trashing 1
 * installed piece of hardware." Dummy Box: "[interrupt] → Trash 1 card from
 * your grip: Prevent the Corp from trashing 1 installed card of the same
 * type."
 */
describe("Retribution against Sacrificial Construct, Fall Guy, LLDS Energy Regulator and Dummy Box", () => {
  const SAVERS = [
    "sacrificial-construct",
    "fall-guy",
    "llds-energy-regulator",
    "dummy-box",
  ];
  const PROGRAM = "runner-program-1"; // Marjanah, in the grip by default
  const EVENT = "sure-gamble-1";

  /** Retribution is about to trash `target`. */
  function atTrash(
    target: string,
    credits: number,
    grip: "event and program" | "event only",
  ): GameState {
    const rig = [target, ...SAVERS];
    const deal = [...rig, "sure-gamble"];
    let s =
      grip === "event only"
        ? newGameNoProgram(["retribution"], deal)
        : newGame({ hq: ["retribution"], grip: deal });
    s = endTurn(withRig(s, rig));
    // The tag and credits the situation names; how they got there is not the
    // point.
    s.runner.tags = 1;
    s.runner.credits = credits;
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(grip === "event only" ? [EVENT] : [EVENT, PROGRAM]),
    );
    s = play(s, "retribution-1");
    s = must(s, { type: "choose_trash_program", cardId: `${target}-1` });
    expect(s.runner.installed).toContain(`${target}-1`);
    return s;
  }

  /** `cardIds` left the rig or grip for the heap, and nothing else moved. */
  function expectTrashed(
    before: GameState,
    after: GameState,
    cardIds: string[],
    credits = 0,
  ): void {
    const stays = (ids: readonly string[]) =>
      ids.filter((id) => !cardIds.includes(id));
    expect(anyOrder(after.runner.discardPile)).toEqual(anyOrder(cardIds));
    expect(anyOrder(after.runner.installed)).toEqual(
      anyOrder(stays(before.runner.installed)),
    );
    expect(anyOrder(after.runner.hand)).toEqual(
      anyOrder(stays(before.runner.hand)),
    );
    expect(after.runner.credits).toBe(before.runner.credits - credits);
    expect(after.runner.tags).toBe(1);
    expectCorpGoesOn(after);
  }

  it("a program, 3 credits, an event and a program in the grip: only Sacrificial Construct and Dummy Box can be used, Dummy Box only by trashing the program (CR 9.9.3a, 9.9.4d, 1.16.1)", () => {
    const s = atTrash("corroder", 3, "event and program");
    expect(usable(s)).toEqual(names(CONSTRUCT, DUMMY_BOX));
    for (const a of [FALL_GUY, LLDS_PAY, LLDS_TRASH]) expectRefused(s, a);
    expectRefused(s, { ...DUMMY_BOX, costCardIds: [EVENT] });
    expectTrashed(s, must(s, { ...DUMMY_BOX, costCardIds: [PROGRAM] }), [
      PROGRAM,
    ]);
    expectTrashed(s, must(s, CONSTRUCT), ["sacrificial-construct-1"]);
  });

  it("a program, no program in the grip: Dummy Box cannot be used, and not preventing trashes Corroder (CR 9.9.4d, 1.16.1)", () => {
    const s = atTrash("corroder", 3, "event only");
    expect(usable(s)).toEqual(names(CONSTRUCT));
    for (const a of [FALL_GUY, LLDS_PAY, LLDS_TRASH, DUMMY_BOX])
      expectRefused(s, a);
    expectRefused(s, { ...DUMMY_BOX, costCardIds: [EVENT] });
    expectTrashed(s, must(s, { type: "accept_installed_trash" }), [
      "corroder-1",
    ]);
  });

  it("a piece of hardware, 3 credits, only an event in the grip: LLDS by 3 credits or by its trash, and Sacrificial Construct; not Dummy Box or Fall Guy (CR 9.9.3a, 9.9.4d)", () => {
    const s = atTrash("lucky-charm", 3, "event only");
    expect(usable(s)).toEqual(names(CONSTRUCT, LLDS_PAY, LLDS_TRASH));
    for (const a of [FALL_GUY, DUMMY_BOX]) expectRefused(s, a);
    expectRefused(s, { ...DUMMY_BOX, costCardIds: [EVENT] });
    expectTrashed(s, must(s, LLDS_PAY), [], 3);
    expectTrashed(s, must(s, LLDS_TRASH), ["llds-energy-regulator-1"]);
    expectTrashed(s, must(s, CONSTRUCT), ["sacrificial-construct-1"]);
    expectTrashed(s, must(s, { type: "accept_installed_trash" }), [
      "lucky-charm-1",
    ]);
  });

  it("a piece of hardware, 2 credits: LLDS only by its trash (CR 9.9.4d, 1.16.1)", () => {
    const s = atTrash("lucky-charm", 2, "event only");
    expect(usable(s)).toEqual(names(CONSTRUCT, LLDS_TRASH));
    expectRefused(s, LLDS_PAY);
    expectTrashed(s, must(s, LLDS_TRASH), ["llds-energy-regulator-1"]);
  });

  it("Elizabeth Mills trashes Crash Space: the Corp takes 1 bad publicity whether Fall Guy prevents the trash or not (CR 9.2.9, 9.11.3)", () => {
    // Elizabeth Mills: "[click], [trash]: Trash 1 installed location
    // resource. Take 1 bad publicity." Two sentences, two instructions.
    const rig = ["crash-space", "fall-guy"];
    let s = newGame({ hq: ["elizabeth-mills"], grip: rig });
    s = rez(corpInstall(s, "elizabeth-mills-1", "new"), "elizabeth-mills-1");
    s = endTurn(withRig(s, rig));
    s = must(s, use("elizabeth-mills-1", "elizabeth-mills-trash-location"));
    expect(usable(s)).toEqual(names(FALL_GUY));
    expect(s.corp.badPublicity).toBe(0);

    const saved = must(s, FALL_GUY);
    expect(saved.runner.installed).toEqual(["crash-space-1"]);
    expect(saved.corp.badPublicity).toBe(1);
    expectCorpGoesOn(saved);

    const trashed = must(s, { type: "accept_installed_trash" });
    expect(trashed.runner.installed).toEqual(["fall-guy-1"]);
    expect(trashed.corp.badPublicity).toBe(1);
    expectCorpGoesOn(trashed);
  });
});

// ---------------------------------------------------------------------------

/**
 * Muresh Bodysuit: "[interrupt] → The first time each turn you would suffer
 * meat damage, prevent 1 meat damage." Traffic Accident: "Play only if the
 * Runner has at least 2 tags. Do 2 meat damage."
 */
describe("Muresh Bodysuit is not optional: two Traffic Accidents in one turn", () => {
  function twoTags(): GameState {
    let s = newGame({
      hq: ["traffic-accident", "traffic-accident"],
      grip: ["muresh-bodysuit", ...Array<string>(4).fill("sure-gamble")],
    });
    s = endTurn(withRig(s, ["muresh-bodysuit"]));
    // The tags the situation names; how they got there is not the point.
    s.runner.tags = 2;
    expect(s.runner.hand).toHaveLength(5);
    return s;
  }

  /** The Runner lets the damage that is left happen. */
  const takeRest = (s: GameState) =>
    offers(s, "accept_damage") ? must(s, { type: "accept_damage" }) : s;

  it("the first: the Runner cannot pass until it has prevented 1, and exactly 1 card is trashed (CR 9.2.9f, 9.6.9b)", () => {
    let s = play(twoTags(), "traffic-accident-1");
    expect(s.runner.hand).toHaveLength(5);
    expect(usable(s)).toEqual(names(MURESH));
    for (const type of ["pass_window", "accept_damage"] as const) {
      expect(offers(s, type), type).toBe(false);
      expectRefused(s, { type });
    }
    s = toCorpAction(takeRest(must(s, MURESH)));
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.runner.installed).toEqual(["muresh-bodysuit-1"]);
    expect(s.corp.clicks).toBe(2);
  });

  it("the second that turn: it does nothing, and 2 more cards are trashed (CR 9.6.9b; Muresh Bodysuit: the first time each turn)", () => {
    let s = play(twoTags(), "traffic-accident-1");
    s = toCorpAction(takeRest(must(s, MURESH)));
    s = play(s, "traffic-accident-2");
    expect(usable(s)).toEqual(names());
    expectRefused(s, MURESH);
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.runner.installed).toEqual(["muresh-bodysuit-1"]);
    expect(s.corp.clicks).toBe(1);
  });
});

// ---------------------------------------------------------------------------

/**
 * Recon Drone: "[interrupt] → X[credit], [trash]: Prevent X damage from a
 * card you are accessing." Snare!: "When the Runner accesses this asset
 * anywhere except in Archives, you may pay 4[credit]. If you do, give the
 * Runner 1 tag and do 3 net damage." Neural EMP: "Play only if the Runner
 * made a run during their last turn. Do 1 net damage."
 */
describe("Recon Drone's X and its source", () => {
  it("Snare! with 2 credits: of the amounts above 0, X can be 1 or 2, not 3; X = 2 leaves 0 credits, 1 card trashed, 1 tag (CR 1.16.2c, 1.16.1, 9.9.4d)", () => {
    let s = newGame({
      hq: ["snare"],
      grip: ["recon-drone", ...Array<string>(4).fill("sure-gamble")],
    });
    s = withRig(s, ["recon-drone"]);
    s = startRun(s, "hq", "breach", null);
    // The credits the situation names; how they got there is not the point.
    s.runner.credits = 2;
    s.corp.credits = 4;
    s = accessFromHq(s, "snare-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = must(s, { type: "choose_option", optionId: "pay" });
    expect(s.corp.credits).toBe(0);
    expect(s.runner.hand).toHaveLength(5);
    expect(usable(s)).toEqual(names(DRONE));
    expectRefused(s, { ...DRONE, costX: 3 });

    // Named without X, the ability asks for it.
    const asked = must(s, DRONE);
    expect(asked.pendingChoice?.chooser).toBe("runner");
    const amounts = asked.pendingChoice!.options.map((o) => o.id);
    expect(anyOrder(amounts.filter((id) => id !== "cost-x:0"))).toEqual(
      anyOrder(["cost-x:1", "cost-x:2"]),
    );

    s = must(s, { ...DRONE, costX: 2 });
    expect(s.runner.credits).toBe(0);
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual(["recon-drone-1"]);
    if (offers(s, "accept_damage")) s = must(s, { type: "accept_damage" });
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.runner.tags).toBe(1);
    // The access goes on, and the run then ends.
    s = passRun(s);
    expect(s.run).toBeFalsy();
    expect(s.runner.hand).toHaveLength(4);
  });

  it("Neural EMP in the Corp's next turn, 5 credits: no card is being accessed, so it cannot be used and 1 card is trashed (CR 9.9.3a, 9.9.4d)", () => {
    let s = newGame({
      hq: ["neural-emp"],
      grip: ["recon-drone", "sure-gamble", "sure-gamble"],
    });
    s = withRig(s, ["recon-drone"]);
    s = passRun(
      act(toRunnerAction(s), { type: "basic_run", serverId: "archives" }),
    );
    s = endTurn(s);
    s.runner.credits = 5; // as the situation names
    const grip = s.runner.hand.length;
    s = play(s, "neural-emp-1");
    expect(usable(s)).toEqual(names());
    expectRefused(s, { ...DRONE, costX: 1 });
    expectRefused(s, DRONE);
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(grip - 1);
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.runner.credits).toBe(5);
    expect(s.runner.installed).toEqual(["recon-drone-1"]);
    expect(s.corp.clicks).toBe(2);
  });
});
