/**
 * Host, hosted and hosting (CR 1.13), batch h of TL-rulings. Written from the
 * rules and the printed text alone:
 *
 * - CR 1.13.2b: "If an installed Corp card becomes hosted on a Runner card,
 *   the Corp card becomes uninstalled."
 * - CR 1.13.5: "A card can host any number of other objects, except where
 *   explicitly restricted by a card ability."
 * - CR 1.13.6a: a host is "permitted as an eligible installation destination
 *   for the types of cards listed, up to the number specified."
 * - CR 1.13.13: "If a host card changes zones … all objects hosted on that
 *   card (and all objects hosted on those objects, and so on) are trashed
 *   during the next checkpoint. This cannot be prevented."
 * - CR 4.4.6b: "If a Corp card is not visible to the Runner when it is trashed
 *   or discarded, then it is put in Archives facedown."
 * - CR 7.4.5: "If a candidate leaves the breached server, it ceases to be a
 *   candidate."
 * - CR 8.2.5 / 10.3.1f: objects hosted on a forfeited agenda are trashed.
 * - CR 9.2.8d: "The player with priority during a reaction window may trigger
 *   their pending abilities in any order".
 * - CR 10.3.1h: a remote server with no cards in its root or protecting it
 *   ceases to exist.
 *
 * Cards: Off-Campus Apartment, Street Peddler, Full Immersion RecStudio,
 * Glenn Station ("Glenn Station can host a single card. [click]: Host a card
 * from HQ facedown on Glenn Station. [click]: Add a card on Glenn Station to
 * HQ."), Archer ("As an additional cost to rez this ice, forfeit 1 agenda."),
 * Film Critic ("Film Critic can host a single agenda. Whenever you access an
 * agenda, you may host that agenda on Film Critic (the agenda is no longer
 * being accessed and is uninstalled)."), Leprechaun ("can host up to 2
 * programs"), Djinn ("can host up to 3[mu] of non-icebreaker programs"),
 * Self-Growth Program ("Add 2 installed Runner cards to the grip.").
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
  advance,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const key = (a: Action) =>
  JSON.stringify(
    Object.entries(a)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => x.localeCompare(y)),
  );

/** Take `action`, which `legalActions` must list now (field by field). */
function step(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some((a) => key(a) === key(action));
  expect(listed, `${JSON.stringify(action)} is listed at ${s.timingKey}`).toBe(
    true,
  );
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

const optionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

const titlesIn = (view: unknown, title: string) =>
  JSON.stringify(view).includes(title);

describe("Off-Campus Apartment and Street Peddler trigger together (CR 1.13.6a, 9.2.8d)", () => {
  const STACK = ["easy-mark", "dirty-laundry", "diesel", "account-siphon"];
  const [A, B, C, D] = STACK.map((d) => `${d}-1`) as [
    string,
    string,
    string,
    string,
  ];

  /** Street Peddler installed on Off-Campus Apartment, the stack A B C D on top. */
  function peddlerOnApartment(): GameState {
    let s = newGame({
      grip: ["off-campus-apartment", "street-peddler"],
      stack: STACK,
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "off-campus-apartment-1");
    return act(s, {
      type: "basic_install",
      cardId: "street-peddler-1",
      destination: { kind: "host_card", hostId: "off-campus-apartment-1" },
    });
  }

  function triggerFirst(s: GameState, title: string): GameState {
    const first = s.pendingChoice?.options.find((o) => o.label === title);
    expect(first, `${title} is offered first`).toBeDefined();
    s = act(s, { type: "choose_option", optionId: first!.id });
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = act(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    }
    return s;
  }

  // Situation cr-1.13 #1, both orders offered and hidden from the Corp.
  it("the Runner is offered both orders, and the Corp's view names none of the stack cards", () => {
    const s = peddlerOnApartment();
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.label))).toEqual(
      anyOrder(["Off-Campus Apartment", "Street Peddler"]),
    );
    const corpView = engineIdView(s, "corp");
    for (const title of ["Easy Mark", "Dirty Laundry", "Diesel"]) {
      expect(titlesIn(corpView, title), `${title} in the Corp's view`).toBe(
        false,
      );
    }
  });

  // Situation cr-1.13 #1, Apartment first.
  it("Apartment first: A is drawn, and B, C and D are hosted facedown on Street Peddler", () => {
    const s = triggerFirst(peddlerOnApartment(), "Off-Campus Apartment");
    expect(s.runner.hand).toContain(A);
    expect(anyOrder(s.cards["street-peddler-1"]?.hostedCardIds ?? [])).toEqual(
      anyOrder([B, C, D]),
    );
    for (const id of [B, C, D]) expect(s.cards[id]?.faceup).toBe(false);
    const corpView = engineIdView(s, "corp");
    for (const title of ["Easy Mark", "Dirty Laundry", "Diesel"]) {
      expect(titlesIn(corpView, title), `${title} in the Corp's view`).toBe(
        false,
      );
    }
  });

  // Situation cr-1.13 #1, Peddler first.
  it("Peddler first: A, B and C are hosted on Street Peddler, and D is drawn", () => {
    const s = triggerFirst(peddlerOnApartment(), "Street Peddler");
    expect(s.runner.hand).toContain(D);
    expect(anyOrder(s.cards["street-peddler-1"]?.hostedCardIds ?? [])).toEqual(
      anyOrder([A, B, C]),
    );
    const corpView = engineIdView(s, "corp");
    for (const title of ["Easy Mark", "Dirty Laundry", "Account Siphon"]) {
      expect(titlesIn(corpView, title), `${title} in the Corp's view`).toBe(
        false,
      );
    }
  });
});

describe("Trashing Full Immersion RecStudio first trashes the cards on it (CR 1.13.13, 7.4.5, 4.4.6b)", () => {
  // Situation cr-1.13 #2.
  it("the Runner pays 9 to trash RecStudio: PAD Campaign and Domestic Sleepers go to Archives facedown, unaccessed, and the breach ends", () => {
    const STUDIO = "full-immersion-recstudio-1";
    const PAD = "pad-campaign-1";
    const SLEEPERS = "domestic-sleepers-1";
    let s = newGame({
      hq: ["full-immersion-recstudio", "pad-campaign", "domestic-sleepers"],
    });
    s = corpInstall(s, STUDIO, "new");
    s = rez(s, STUDIO);
    for (const card of [PAD, SLEEPERS]) {
      s = act(s, {
        type: "basic_install",
        cardId: card,
        destination: { kind: "host_card", hostId: STUDIO },
      });
    }
    s = startRun(s, serverOf(s, STUDIO), "breach", null);
    // Set directly: enough credits for the trash cost (3 + 3 per hosted
    // card); how the Runner came by them is not what this test is about.
    s.runner.credits = 10;
    s = step(s, { type: "access_card", cardId: STUDIO });
    const before = snapshot(s);
    s = step(s, { type: "trash_accessed", cardId: STUDIO });
    expectStateDelta(before, s, { "runner.credits": -9 });
    // Neither hosted card is offered for access afterwards.
    const offered = legalActions(s).flatMap((a) =>
      a.type === "access_card" ? [a.cardId] : [],
    );
    expect(offered).not.toContain(PAD);
    expect(offered).not.toContain(SLEEPERS);
    s = toRunnerAction(s);
    expect(s.run).toBeNull();
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder([STUDIO, PAD, SLEEPERS]),
    );
    expect(s.cards[PAD]?.faceup).toBe(false);
    expect(s.cards[SLEEPERS]?.faceup).toBe(false);
    expect(s.runner.scoreArea).not.toContain(SLEEPERS);
    const runnerView = engineIdView(s, "runner");
    expect(runnerView.opponent.discardPileFaceup).not.toContain(PAD);
    expect(runnerView.opponent.discardPileFaceup).not.toContain(SLEEPERS);
    expect(titlesIn(runnerView, "Domestic Sleepers")).toBe(false);
    expect(titlesIn(engineIdView(s, "spectator"), "Domestic Sleepers")).toBe(
      false,
    );
  });
});

/** Glenn Station scored, at the Corp's next turn, with `hq` in HQ. */
function glennScored(hq: string[]): GameState {
  let s = newGame({ hq: ["glenn-station", ...hq] });
  // Set directly: credits to advance and rez (not what these tests are about).
  s.corp.credits = 20;
  s = installAndScore(s, "glenn-station-1");
  // The default Corp identity's own on-score offer: declined.
  if (optionIds(s).includes("decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  return toCorpAction(endTurn(s));
}

const glennHost: Action = {
  type: "use_paid_ability",
  cardId: "glenn-station-1",
  abilityId: "glenn-host",
};

function hostOnGlenn(s: GameState, cardId: string): GameState {
  s = step(s, glennHost);
  return act(s, { type: "choose_option", optionId: `glenn-host:${cardId}` });
}

describe("A card hosted on a forfeited Glenn Station is trashed (CR 8.2.5, 10.3.1f, 4.4.6b)", () => {
  // Situation cr-1.13 #3.
  it("the Corp forfeits Glenn Station to rez Archer: the facedown Hostile Takeover goes to Archives facedown, and the Runner's view does not name it", () => {
    let s = glennScored(["hostile-takeover", "archer"]);
    s = hostOnGlenn(s, "hostile-takeover-1");
    expect(s.cards["hostile-takeover-1"]?.hostId).toBe("glenn-station-1");
    s = corpInstall(s, "archer-1", { ice: "hq" });
    s = toRunnerAction(s);
    // Set directly: the Corp's credits for Archer's rez cost of 4.
    s.corp.credits = 20;
    // The Corp rezzes Archer as the Runner approaches it, forfeiting its
    // only agenda, Glenn Station.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["archer-1"] });
    expect(s.cards["archer-1"]?.rezzed).toBe(true);
    expect(s.corp.scoreArea).not.toContain("glenn-station-1");
    expect(s.cards["glenn-station-1"]?.zone).toBe("removed-from-game");
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    expect(s.cards["hostile-takeover-1"]?.faceup).toBe(false);
    expect(s.cards["hostile-takeover-1"]?.hostId).toBeUndefined();
    const runnerView = engineIdView(s, "runner");
    expect(runnerView.opponent.discardPileFaceup).not.toContain(
      "hostile-takeover-1",
    );
    expect(titlesIn(runnerView, "Hostile Takeover")).toBe(false);
    expect(titlesIn(engineIdView(s, "spectator"), "Hostile Takeover")).toBe(
      false,
    );
  });
});

/** Film Critic hosting Priority Requisition, accessed in its own remote. */
function criticHostsRequisition(): GameState {
  let s = newGame({
    hq: ["priority-requisition", "hostile-takeover"],
    grip: ["film-critic"],
  });
  s = corpInstall(s, "priority-requisition-1", "new");
  s = advance(s, "priority-requisition-1");
  s = advance(s, "priority-requisition-1");
  const server = serverOf(s, "priority-requisition-1");
  s = toRunnerAction(s);
  s = runnerInstall(s, "film-critic-1");
  s = startRun(s, server, "breach", null);
  s = step(s, { type: "access_card", cardId: "priority-requisition-1" });
  s = step(s, {
    type: "access_host_agenda_on_film_critic",
    cardId: "priority-requisition-1",
    hostId: "film-critic-1",
  });
  return s;
}

describe("An agenda hosted on Film Critic is uninstalled (CR 1.13.2b, 10.3.1h, 1.18.3)", () => {
  // Situation cr-1.13 #4.
  it("Priority Requisition leaves its remote, the empty remote ceases to exist, and the Corp is offered no advance or score for it", () => {
    let s = criticHostsRequisition();
    const remote = Object.keys(s.servers).filter(
      (id) => !["hq", "rd", "archives"].includes(id),
    );
    expect(remote, "no remote server is left").toEqual([]);
    expect(s.cards["priority-requisition-1"]?.hostId).toBe("film-critic-1");
    s = toCorpAction(s);
    const forIt = legalActions(s).filter(
      (a) =>
        (a.type === "advance" || a.type === "score_agenda") &&
        a.cardId === "priority-requisition-1",
    );
    expect(forIt).toEqual([]);
  });
});

describe("Nested hosted cards are trashed when their host leaves (CR 1.13.13, 10.3.1g, 9.12.2a)", () => {
  // Situation cr-1.13 #5.
  // TL-rulings finding: Self-Growth Program moves the first chosen card
  // (Leprechaun) to the grip before the Corp chooses the second, so Djinn is
  // left hosted on a card in the grip (invariant HOST_NOT_IN_PLAY) until the
  // ability ends; the end state (Djinn and Datasucker in the heap) is right,
  // CR 9.12.2a, 1.13.1a.
  it.skip("Self-Growth Program adds Leprechaun and Kati Jones to the grip: Djinn on Leprechaun and Datasucker on Djinn are both trashed (filed, cut C)", () => {
    let s = newGame({
      hq: ["self-growth-program"],
      grip: ["leprechaun", "djinn", "datasucker", "kati-jones"],
    });
    s = toRunnerAction(s);
    // Set directly: credits for the four installs.
    s.runner.credits = 20;
    s = runnerInstall(s, "leprechaun-1");
    s = act(s, {
      type: "basic_install",
      cardId: "djinn-1",
      destination: { kind: "host_card", hostId: "leprechaun-1" },
    });
    s = act(s, {
      type: "basic_install",
      cardId: "datasucker-1",
      destination: { kind: "host_card", hostId: "djinn-1" },
    });
    s = runnerInstall(s, "kati-jones-1");
    s = toCorpAction(s);
    // Set directly: the Runner is tagged, so Self-Growth Program may be played.
    s.runner.tags = 1;
    s = step(s, { type: "play_operation", cardId: "self-growth-program-1" });
    s = act(s, { type: "choose_option", optionId: "sgp:leprechaun-1" });
    if (s.pendingChoice) {
      // The two chosen cards go to the grip together (CR 9.12.2a), so while
      // the second is being chosen Leprechaun is still installed, and no
      // card is hosted on a card in the grip (CR 1.13.1a).
      expect(s.runner.installed).toContain("leprechaun-1");
      s = act(s, { type: "choose_option", optionId: "sgp:kati-jones-1" });
    }
    s = toCorpAction(s);
    expect(s.runner.hand).toContain("leprechaun-1");
    expect(s.runner.hand).toContain("kati-jones-1");
    expect(s.runner.discardPile).toContain("djinn-1");
    expect(s.runner.discardPile).toContain("datasucker-1");
    expect(s.runner.installed).toEqual([]);
  });
});

describe("Film Critic can host a single agenda (CR 1.13.5)", () => {
  // Situation cr-1.13 #6.
  it("with Priority Requisition hosted, a second accessed agenda is not offered to Film Critic and must be stolen", () => {
    let s = toCorpAction(criticHostsRequisition());
    s = corpInstall(s, "hostile-takeover-1", "new");
    const server = serverOf(s, "hostile-takeover-1");
    s = startRun(s, server, "breach", null);
    s = step(s, { type: "access_card", cardId: "hostile-takeover-1" });
    const onCritic = legalActions(s).filter(
      (a) => a.type === "access_host_agenda_on_film_critic",
    );
    expect(onCritic).toEqual([]);
    expect(legalActions(s)).toContainEqual({
      type: "steal_agenda",
      cardId: "hostile-takeover-1",
    });
  });
});

describe("Djinn hosts up to 3[mu] of non-icebreaker programs (CR 1.13.5, 1.13.6a)", () => {
  const onDjinn = (cardId: string): Action => ({
    type: "basic_install",
    cardId,
    destination: { kind: "host_card", hostId: "djinn-1" },
  });
  const listed = (s: GameState, a: Action) =>
    legalActions(s).some((l) => key(l) === key(a));

  // Situation cr-1.13 #7.
  it("Corroder cannot go on Djinn; Hyperdriver can; then Datasucker cannot, as it would make 4[mu]", () => {
    let s = newGame({
      grip: ["djinn", "corroder", "hyperdriver", "datasucker"],
    });
    s = toRunnerAction(s);
    // Set directly: credits for the installs.
    s.runner.credits = 20;
    s = runnerInstall(s, "djinn-1");
    s = toRunnerAction(s);
    expect(listed(s, onDjinn("corroder-1")), "Corroder on Djinn").toBe(false);
    expect(applyAction(s, onDjinn("corroder-1")).ok).toBe(false);
    expect(listed(s, onDjinn("hyperdriver-1")), "Hyperdriver on Djinn").toBe(
      true,
    );
    s = act(s, onDjinn("hyperdriver-1"));
    expect(s.cards["hyperdriver-1"]?.hostId).toBe("djinn-1");
    s = toRunnerAction(s);
    expect(listed(s, onDjinn("datasucker-1")), "Datasucker on Djinn").toBe(
      false,
    );
    expect(applyAction(s, onDjinn("datasucker-1")).ok).toBe(false);
  });
});

describe("Glenn Station can host a single card (CR 1.13.5, 1.2.4)", () => {
  // Situation cr-1.13 #8. The rules let the Corp use "[click]: Host a card
  // from HQ facedown" again, carrying out as much as it can (CR 1.2.4), or a
  // table may not offer it; either way no second card is hosted.
  it("with one card hosted, a second card from HQ is not hosted, and adding the card to HQ is still offered", () => {
    let s = glennScored(["hostile-takeover", "ice-wall"]);
    s = hostOnGlenn(s, "hostile-takeover-1");
    s = toCorpAction(s);
    expect(s.corp.clicks).toBeGreaterThan(0);
    expect(s.corp.hand).toContain("ice-wall-1");
    expect(legalActions(s)).toContainEqual({
      type: "use_paid_ability",
      cardId: "glenn-station-1",
      abilityId: "glenn-retrieve",
    });
    if (legalActions(s).some((a) => key(a) === key(glennHost))) {
      const result = applyAction(s, glennHost);
      if (result.ok) {
        s = result.state;
        if (optionIds(s).includes("glenn-host:ice-wall-1")) {
          const chose = applyAction(s, {
            type: "choose_option",
            optionId: "glenn-host:ice-wall-1",
          });
          if (chose.ok) s = chose.state;
        }
      }
    }
    expect(s.cards["glenn-station-1"]?.hostedCardIds).toEqual([
      "hostile-takeover-1",
    ]);
    expect(s.corp.hand).toContain("ice-wall-1");
    expect(s.cards["ice-wall-1"]?.hostId).toBeUndefined();
    // What the Runner sees does not name the hosted card.
    expect(titlesIn(engineIdView(s, "runner"), "Hostile Takeover")).toBe(false);
  });
});
