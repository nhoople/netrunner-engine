/**
 * A run field does not name a card's new object on account of its old one.
 *
 * A card that changes zone is a new object (CR 1.12.1, 1.12.3) with no memory
 * of the earlier one (CR 1.12.2). So when a card a run field names goes to a
 * zone a viewer cannot follow it through (HQ, the grip, facedown in Archives:
 * CR 10.2.2a, 10.2.2b, 4.4.2, 4.4.6c) and is installed again in the same run,
 * that field may not give the viewer the new card's ref: it would tell them
 * which hidden card was installed.
 *
 * Each game below stops at three points: `named` (the card has not moved),
 * `hidden` (it is in the hidden zone), and `back` (it is installed again).
 * The ref the board uses is read by the card's position, in the same view as
 * the field, from `getPublicView` itself: `engineIdView` would hide the refs.
 *
 * Every step is a legal action but in the last group, where no legal line is
 * known: there `moveCard` moves the card. Credits are set, since how the
 * players earned them is not what these tests are about.
 *
 * run-card-ids-in-view.test.ts has every field, also those play never shows.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState, ZoneId } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { addCandidateDuringBreach } from "../../../src/state/access/access.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import type {
  PublicRunState,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  listCardInRun,
  nameCardInRun,
} from "../../../src/state/visibility/runCardNames.js";
import {
  cardsInZone,
  moveCard,
  settleObjects,
} from "../../../src/state/zones.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { step, walk, walkAndTake } from "../../helpers/walk.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

type Field = keyof PublicRunState;

interface Line {
  /** The card that moves. */
  card: string;
  named: GameState;
  hidden: GameState;
  back: GameState;
}

/** The refs a view gives `id` by its place in the zones it lists. */
function refsOf(s: GameState, viewer: Viewer, id: string): string[] {
  const v = getPublicView(s, viewer);
  const refs: Array<string | undefined> = [];
  for (const server of v.servers) {
    const { ice, root } = s.servers[server.id]!;
    refs.push(
      server.ice[ice.indexOf(id)]?.id,
      server.root[root.indexOf(id)]?.id,
    );
  }
  const rig = viewer === "runner" ? v.self.installed : v.opponent.installed;
  refs.push(rig[s.runner.installed.indexOf(id)]);
  if (viewer !== "spectator") {
    refs.push(v.self.hand[s[viewer].hand.indexOf(id)]);
  }
  const scored = viewer === "runner" ? v.opponent.scoreArea : v.self.scoreArea;
  refs.push(scored[s.corp.scoreArea.indexOf(id)]);
  // The Corp's Archives, when the viewer's list of it leaves no card out.
  const archives =
    viewer === "runner" ? v.opponent.discardPileFaceup : v.self.discardPile;
  if (archives.length === s.corp.discardPile.length) {
    refs.push(archives[s.corp.discardPile.indexOf(id)]);
  }
  return refs.filter((ref) => ref !== undefined);
}

/** The one ref `viewer` has for `id`, in the zone it is in. */
function refOf(s: GameState, viewer: Viewer, id: string): string {
  const refs = refsOf(s, viewer, id);
  expect(refs, `${viewer}'s ref for ${id}`).toEqual([
    expect.stringMatching(/^obj/),
  ]);
  return refs[0]!;
}

/** What the run field holds in `viewer`'s view, as text: values and keys. */
function fieldText(s: GameState, viewer: Viewer, field: Field): string {
  const { run } = getPublicView(s, viewer);
  expect(run, "the run is still going").not.toBeNull();
  return JSON.stringify(run![field]) ?? "";
}

const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];
const NOT_CORP: readonly Viewer[] = ["runner", "spectator"];
const NOT_RUNNER: readonly Viewer[] = ["corp", "spectator"];

const POETRI = "poetri-luxury-brands-all-the-rage";
const LEELA = "leela-patel-trained-pragmatist";
const AGENDA = "hostile-takeover-1";

function rich(s: GameState): GameState {
  s.corp.credits = 40;
  s.runner.credits = 40;
  return s;
}

/** A name for the next run to begin with, as if its card had since moved. */
let earlierName: { field: Field; card: string } | null = null;

function run(s: GameState, serverId: "hq" | "rd"): GameState {
  s = act(s, { type: "basic_run", serverId });
  return earlierName
    ? withEarlierName(s, earlierName.field, earlierName.card)
    : s;
}

/**
 * `field` names the object `card` was before it went through a hidden zone,
 * so the Runner and a spectator lost track of it. The field is set with what
 * the engine sets it with, and `moveCard` moves the card, where no legal line
 * is known in which one card does the same thing twice in a run.
 */
function withEarlierName(s: GameState, field: Field, card: string): GameState {
  s = structuredClone(s);
  const run = s.run!;
  switch (field) {
    case "iceRezzedThisRunIds":
    case "lokiIceIds":
    case "peepingTomIceIds":
    case "thunderboltGrantedIceIds":
      listCardInRun(run, field, card);
      break;
    case "howlerId":
    case "stealForbiddenAccessCardId":
      nameCardInRun(run, field, card);
      break;
    case "kgEncounterBonusSubtypes":
      evalEffect(
        { state: s, sourceId: card },
        {
          op: "do",
          action: {
            kind: "panchatantra_apply_subtype",
            iceId: card,
            subtype: "ap",
          },
        },
      );
      break;
    default:
      throw new Error(`no earlier name is set up for ${field}`);
  }
  return movedAndBack(s, card);
}

/** The card goes through HQ (or R&D, from HQ) and back to its place. */
function movedAndBack(s: GameState, card: string): GameState {
  s = structuredClone(s);
  const { zone } = s.cards[card]!;
  const index = cardsInZone(s, zone).indexOf(card);
  moveCard(s, card, zone === "corp:hq" ? "corp:rd" : "corp:hq");
  settleObjects(s);
  moveCard(s, card, zone, { index });
  settleObjects(s);
  return s;
}

const LISTS: readonly Field[] = [
  "iceRezzedThisRunIds",
  "lokiIceIds",
  "peepingTomIceIds",
  "thunderboltGrantedIceIds",
];

const breaching = (s: GameState): boolean =>
  s.timingKey === "breach.awaitAccess";

const encountering = (id: string) => (s: GameState) =>
  s.run?.encounter?.iceId === id &&
  s.timingKey === "run.encounterPaw" &&
  !s.pendingChoice;

const installedAgain = (id: string) => (s: GameState) =>
  !s.run || (s.cards[id]!.zone.startsWith("server:") && !s.pendingChoice);

/** Answer each choice with the first of `wanted` it offers. */
const prefer =
  (...wanted: string[]) =>
  (s: GameState): string | undefined =>
    wanted.find((id) => optionIds(s).includes(id));

/** Take the listed action `find` picks, now. */
function take(s: GameState, find: (a: Action) => boolean): GameState {
  const action = legalActions(s).find(find);
  if (!action) throw new Error(`the action is not listed at ${s.timingKey}`);
  return step(s, action);
}

const usesAbility = (cardId: string, abilityId: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  a.abilityId === abilityId;

/** Steal the agenda from HQ; its theft opens the Corp's choice. */
function stealFromHq(s: GameState, agendaId = AGENDA): GameState {
  s = accessFromHq(s, agendaId);
  return take(s, (a) => a.type === "steal_agenda");
}

/** Poétrï Luxury Brands installs `card` from HQ (an agenda was stolen). */
function poetriInstalls(s: GameState, card: string, at = "hq"): GameState {
  s = pick(s, `choose-card:${card}`);
  return pick(s, `install-dest:${at}`);
}

/**
 * Inside Job bypasses Himitsu-Bako, which returns itself to HQ. The Runner
 * steals the agenda it protected, so Poétrï installs it again.
 */
function himitsuBypassed(): Line {
  const card = "himitsu-bako-1";
  let s = rich(
    newGame({
      corpIdentity: POETRI,
      hq: ["himitsu-bako", "hostile-takeover", "brasilia-government-grid"],
      grip: ["panchatantra", "inside-job"],
    }),
  );
  s = corpInstall(s, AGENDA, "new");
  // A second card in the root, so the breach goes on after the theft.
  s = corpInstall(s, "brasilia-government-grid-1", { root: "remote-1" });
  s = corpInstall(s, card, { ice: "remote-1" });
  s = endTurn(s);
  s = act(s, {
    type: "play_event",
    cardId: "inside-job-1",
    serverId: "remote-1",
  });
  const named = walk(s, (x) => x.timingKey === "run.passIcePaw", {
    rez: [card],
    answer: prefer("decline"),
  });
  const hidden = walkAndTake(named, (l) =>
    l.find(usesAbility(card, "himitsu-bako-hq")),
  );
  s = walkAndTake(hidden, (l) =>
    l.find((a) => a.type === "access_card" && a.cardId === AGENDA),
  );
  s = take(s, (a) => a.type === "steal_agenda");
  return { card, named, hidden, back: poetriInstalls(s, card) };
}

/**
 * Panchatantra gives Himitsu-Bako a subtype, Saker breaks it and the Runner
 * passes it. It returns itself to HQ, and Poétrï installs it again.
 */
function himitsuBroken(): Line {
  const card = "himitsu-bako-1";
  let s = rich(
    newGame({
      corpIdentity: POETRI,
      hq: ["himitsu-bako", "hostile-takeover", "brasilia-government-grid"],
      grip: ["panchatantra", "saker"],
    }),
  );
  s = corpInstall(s, card, { ice: "hq" });
  s = corpInstall(s, "brasilia-government-grid-1", { root: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "panchatantra-1");
  s = runnerInstall(s, "saker-1");
  s = run(s, "hq");
  s = walk(
    s,
    (x) =>
      encountering(card)(x) &&
      legalActions(x).some(usesAbility("saker-1", "saker-pump")),
    { rez: [card], answer: prefer("accept", "pancha:ap") },
  );
  s = take(s, usesAbility("saker-1", "saker-pump"));
  s = take(s, (a) => a.type === "break_subroutine");
  const named = walk(s, (x) => x.timingKey === "run.passIcePaw");
  const hidden = walkAndTake(named, (l) =>
    l.find(usesAbility(card, "himitsu-bako-hq")),
  );
  s = stealFromHq(walk(hidden, breaching, { answer: prefer("breach") }));
  return { card, named, hidden, back: poetriInstalls(s, card) };
}

/**
 * Window of Opportunity derezzes Ice Wall and the Runner passes it unrezzed.
 * A theft from HQ has Leela return it to HQ and Poétrï install it again.
 */
function iceWallDerezzed(): Line {
  const card = "ice-wall-1";
  let s = rich(
    newGame({
      corpIdentity: POETRI,
      runnerIdentity: LEELA,
      hq: ["ice-wall", "hostile-takeover", "brasilia-government-grid"],
      grip: ["window-of-opportunity"],
    }),
  );
  s = corpInstall(s, card, { ice: "hq" });
  // A card in the root, so the breach goes on after the theft. It is rezzed,
  // so Ice Wall is the only card Leela can return.
  s = corpInstall(s, "brasilia-government-grid-1", { root: "hq" });
  s = rez(s, "brasilia-government-grid-1");
  s = endTurn(toCorpAction(endTurn(s)));
  // An earlier run, in which the Corp rezzes Ice Wall and it ends the run.
  s = walk(run(s, "hq"), (x) => !x.run, { rez: [card] });
  s = act(s, {
    type: "play_event",
    cardId: "window-of-opportunity-1",
    serverId: "hq",
  });
  const named = walk(s, breaching, {
    answer: (x) =>
      prefer("decline", "breach")(x) ??
      optionIds(x).find((id) => id.includes(card)),
  });
  const hidden = stealFromHq(named);
  expect(hidden.corp.hand).toContain(card);
  return { card, named, hidden, back: poetriInstalls(hidden, card) };
}

/**
 * The Runner passes Ice Wall unrezzed, and False Echo returns it to HQ.
 * Drafter, further in, installs it again at the outermost position. Cell
 * Portal then moves the Runner back out, to pass the new Ice Wall as well.
 */
function iceWallPassed(): Line & { passedAgain: GameState } {
  const card = "ice-wall-1";
  let s = rich(
    newGame({
      hq: ["cell-portal", "drafter", "ice-wall"],
      grip: ["false-echo"],
    }),
  );
  for (const id of ["cell-portal-1", "drafter-1", card]) {
    s = corpInstall(s, id, { ice: "rd" });
  }
  s = runnerInstall(endTurn(s), "false-echo-1");
  const named = walk(run(s, "rd"), (x) => optionIds(x).includes("trash"));
  s = pick(named, "trash");
  const hidden = pick(s, "hq");
  const back = walk(hidden, installedAgain(card), {
    rez: ["drafter-1"],
    answer: prefer("decline", `choose-card:${card}`, "install-dest:rd"),
  });
  const passedAgain = walk(
    walk(back, (x) => x.run?.encounter?.iceId === "cell-portal-1", {
      rez: ["cell-portal-1"],
    }),
    (x) => x.run?.position === 0 && x.timingKey === "run.passIcePaw",
    { answer: prefer("continue") },
  );
  return { card, named, hidden, back, passedAgain };
}

/**
 * The Runner passes two unrezzed ice. Drafter's install trashes both, so two
 * facedown cards lie in Archives. A second Drafter installs one of them.
 */
function iceWallFacedownInArchives(): Line {
  const card = "ice-wall-1";
  const other = "wall-of-static-1";
  let s = rich(
    newGame({
      hq: ["drafter", "drafter", "ice-wall", "wall-of-static", "enigma"],
    }),
  );
  for (const id of ["drafter-1", "drafter-2", other]) {
    s = corpInstall(s, id, { ice: "rd" });
  }
  s = rich(toCorpAction(endTurn(s)));
  s = run(endTurn(corpInstall(s, card, { ice: "rd" })), "rd");
  const rezzed = ["drafter-1", "drafter-2"];
  const named = walk(s, (x) => x.run?.encounter?.iceId === "drafter-2", {
    rez: rezzed,
  });
  const hidden = walk(named, (x) => x.timingKey === "run.passIcePaw", {
    answer: prefer(
      "decline",
      "choose-card:enigma-1",
      "install-dest-trash:rd",
      `choose-card:${card}`,
      `choose-card:${other}`,
      "choose-cards-done",
    ),
  });
  expect(hidden.corp.discardPile).toEqual(
    expect.arrayContaining([card, other]),
  );
  const back = walk(hidden, installedAgain(card), {
    rez: rezzed,
    answer: prefer("decline", `choose-card:${card}`, "install-dest:rd"),
  });
  return { card, named, hidden, back };
}

/**
 * Brasília Government Grid, in the root of HQ, derezzes `card` when the Corp
 * rezzes Pup. The Runner steals from HQ: Leela returns `card` to HQ and
 * Poétrï installs it again, protecting R&D.
 */
function derezzedByBrasilia(
  card: string,
  hq: string[],
  installs: string[],
  answers: string[],
  breaks = false,
): Line {
  const grid = "brasilia-government-grid-1";
  let s = rich(
    newGame({
      corpIdentity: POETRI,
      runnerIdentity: LEELA,
      hq: ["pup", "pup", "brasilia-government-grid", "hostile-takeover", ...hq],
    }),
  );
  s = rez(corpInstall(s, grid, { root: "hq" }), grid);
  s = corpInstall(s, "pup-1", { ice: "hq" });
  s = corpInstall(s, installs[0]!, { ice: "hq" });
  s = rich(toCorpAction(endTurn(s)));
  for (const id of installs.slice(1)) s = corpInstall(s, id, { ice: "hq" });
  s = run(endTurn(s), "hq");
  const options = {
    rez: ["pup-1", ...installs],
    answer: prefer(
      ...answers,
      `brasilia-derez:${card}`,
      "decline-brasilia",
      "unless-pay",
      "breach",
    ),
  };
  if (breaks) {
    // The Runner spends clicks to break the bioroid, which would end the run.
    s = walk(s, encountering(card), {
      ...options,
      answer: prefer(...answers, "decline-brasilia"),
    });
    const breaksOne = (a: Action) => a.type === "break_bioroid_subroutine";
    while (legalActions(s).some(breaksOne)) s = take(s, breaksOne);
  }
  const named = walk(s, breaching, options);
  const hidden = stealFromHq(named);
  expect(hidden.corp.hand).toContain(card);
  return { card, named, hidden, back: poetriInstalls(hidden, card, "rd") };
}

/** Loki copies the other Pup, which the Runner has already met. */
const loki = (): Line =>
  derezzedByBrasilia("loki-1", ["loki"], ["loki-1", "pup-2"], ["loki:pup-2"]);

const peepingTom = (): Line =>
  derezzedByBrasilia(
    "peeping-tom-1",
    ["peeping-tom"],
    ["peeping-tom-1"],
    ["peeping-type:program"],
  );

/** Howler installs and rezzes Eli 1.0, directly inward from itself. */
const howler = (): Line =>
  derezzedByBrasilia(
    "eli-1-0-1",
    ["howler", "eli-1-0"],
    ["howler-1"],
    ["choose-card:eli-1-0-1", "install-dest:hq"],
    true,
  );

/**
 * Thunderbolt Armaments makes Hákarl 1.0 stronger as it is rezzed. Ankusa
 * breaks it, which adds it to HQ, and Drafter installs it again.
 */
function hakarl(): Line {
  const card = "hakarl-1-0-1";
  let s = rich(
    newGame({
      corpIdentity: "thunderbolt-armaments-peace-through-power",
      hq: ["hakarl-1-0", "drafter"],
      grip: ["ankusa"],
    }),
  );
  s = corpInstall(s, "drafter-1", { ice: "rd" });
  s = corpInstall(s, card, { ice: "rd" });
  s = runnerInstall(endTurn(s), "ankusa-1");
  const named = walk(
    run(s, "rd"),
    (x) => encountering(card)(x) && legalActions(x).length > 1,
    { rez: [card], answer: prefer("decline", "none") },
  );
  s = named;
  const breaksOne = (a: Action) => a.type === "break_subroutine";
  while (!legalActions(s).some(breaksOne)) {
    s = take(
      s,
      (a) => a.type === "use_paid_ability" && a.cardId === "ankusa-1",
    );
  }
  while (legalActions(s).some(breaksOne)) s = take(s, breaksOne);
  const hidden = s;
  const back = walk(hidden, installedAgain(card), {
    rez: ["drafter-1"],
    answer: prefer("decline", `choose-card:${card}`, "install-dest:rd"),
  });
  return { card, named, hidden, back };
}

/**
 * Kitsune has the Runner access The Future Perfect in HQ, and the bids
 * differ, so it is not stolen. That breach over, Drafter installs it.
 */
function futurePerfect(): Line {
  const card = "the-future-perfect-1";
  let s = rich(newGame({ hq: ["kitsune", "drafter", "the-future-perfect"] }));
  s = corpInstall(s, "drafter-1", { ice: "rd" });
  s = corpInstall(s, "kitsune-1", { ice: "rd" });
  s = run(endTurn(s), "rd");
  const bidding = (x: GameState) =>
    legalActions(x).some((a) => a.type === "psi_runner_bid");
  s = walk(s, bidding, {
    rez: ["kitsune-1"],
    answer: prefer(`kitsune:${card}`),
  });
  s = step(s, { type: "psi_runner_bid", amount: 0 });
  const named = step(s, { type: "psi_corp_bid", amount: 1 });
  const hidden = walk(named, (x) => x.timingKey === "run.passIcePaw");
  const back = walk(hidden, installedAgain(card), {
    rez: ["drafter-1"],
    answer: prefer(
      "decline",
      `choose-card:${card}`,
      "install-dest:__new_remote__",
    ),
  });
  return { card, named, hidden, back };
}

/**
 * An event run in which Golden is installed, fully breaks Drafter, and adds
 * itself to the grip to derez it. Arissana (or, once her ability is used,
 * Diana's Hunt) installs it from the grip again.
 */
function golden(event: "compile" | "beta-build" | "dianas-hunt"): Line {
  const card = "golden-1";
  const hunt = event === "dianas-hunt";
  const arissana = "arissana-rocha-nahu-street-artist-1";
  const arissanaInstalls = (s: GameState): GameState =>
    pick(
      walkAndTake(s, (l) =>
        l.find(usesAbility(arissana, "arissana-install-program")),
      ),
      `arissana-install:${card}`,
    );
  let s = rich(
    newGame({
      runnerIdentity: "arissana-rocha-nahu-street-artist",
      hq: ["drafter", "drafter"],
      grip: [event, "system-seizure", ...(hunt ? ["golden"] : [])],
      stack: hunt ? [] : ["golden", "sure-gamble", "sure-gamble"],
    }),
  );
  s = corpInstall(s, "drafter-1", { ice: "rd" });
  s = corpInstall(s, "drafter-2", { ice: "rd" });
  s = toRunnerAction(play(endTurn(s), "system-seizure-1"));
  s = walkAndPlayRun(s, `${event}-1`);
  const answer = (x: GameState): string | undefined =>
    hunt
      ? prefer("diana-decline")(x)
      : (optionIds(x).find((id) => id.endsWith(card)) ??
        prefer("accept", "stack", "rd")(x));
  if (hunt) s = arissanaInstalls(s);
  s = walk(
    s,
    (x) =>
      encountering("drafter-2")(x) &&
      legalActions(x).some(usesAbility(card, "golden-pump")),
    { rez: ["drafter-2"], answer },
  );
  s = take(s, usesAbility(card, "golden-pump"));
  for (let i = 0; i < 2; i++) {
    s = walkAndTake(s, (l) => l.find((a) => a.type === "break_subroutine"));
  }
  const named = s;
  const hidden = walkAndTake(named, (l) =>
    l.find(usesAbility(card, "golden-derez")),
  );
  const back = hunt
    ? walk(hidden, (x) => x.cards[card]!.zone === "runner:installed", {
        rez: ["drafter-1"],
        answer: (x) =>
          optionIds(x).find((id) => id.endsWith(card)) ?? prefer("accept")(x),
      })
    : arissanaInstalls(hidden);
  return { card, named, hidden, back };
}

/** Play the run event, on R&D when it names its server as it is played. */
function walkAndPlayRun(s: GameState, cardId: string): GameState {
  return take(
    s,
    (a) =>
      "cardId" in a &&
      a.cardId === cardId &&
      (!("serverId" in a) || a.serverId === undefined || a.serverId === "rd"),
  );
}

/** Move the card with the engine's own move: no legal line is known. */
function moved(s: GameState, card: string, to: ZoneId): GameState {
  s = structuredClone(s);
  expect(moveCard(s, card, to)).toBe(true);
  return s;
}

/** `named` was reached by play; the card goes out and back by hand. */
function movedByHand(
  card: string,
  named: GameState,
  out: ZoneId,
  to: ZoneId,
): Line {
  const hidden = moved(named, card, out);
  return { card, named, hidden, back: moved(hidden, card, to) };
}

/** The Psi Game of Adrian Seis, in the root of HQ, as the Runner succeeds. */
function adrianSeis(corpBid: 0 | 1): Line {
  const card = "adrian-seis-1";
  let s = rich(newGame({ hq: ["adrian-seis"] }));
  s = run(endTurn(corpInstall(s, card, { root: "hq" })), "hq");
  const bidding = (x: GameState) =>
    legalActions(x).some((a) => a.type === "psi_runner_bid");
  s = walk(s, bidding, { rez: [card] });
  s = step(s, { type: "psi_runner_bid", amount: 0 });
  s = step(s, { type: "psi_corp_bid", amount: corpBid });

  // The Runner's own ability of the same window is answered before the bids'
  // outcome goes on (CR 9.2.8d).
  s = pick(s, "breach");
  return movedByHand(card, s, "corp:hq", "server:hq:root");
}

/** Kitsune chose Ice Wall in HQ, which is not accessed yet. */
function kitsuneChoice(): Line & { trashed: GameState } {
  const card = "ice-wall-1";
  let s = rich(newGame({ hq: ["kitsune", "ice-wall"] }));
  s = run(endTurn(corpInstall(s, "kitsune-1", { ice: "rd" })), "rd");
  const named = walk(s, breaching, {
    rez: ["kitsune-1"],
    answer: prefer(`kitsune:${card}`),
  });
  return {
    card,
    named,
    hidden: named,
    back: moved(named, card, "server:hq:ice"),
    trashed: walk(named, (x) => x.timingKey === "run.passIcePaw"),
  };
}

/**
 * The Runner trashes Flagship as they access it, and steals The Basalt
 * Spire, which returns it from Archives to HQ. Only the install is by hand.
 */
function flagship(): Line & { trashed: GameState } {
  const card = "flagship-1";
  let s = rich(
    newGame({ corpIdentity: POETRI, hq: ["flagship", "the-basalt-spire"] }),
  );
  s = endTurn(rez(corpInstall(s, card, { root: "hq" }), card));
  s = walk(run(s, "hq"), breaching);
  s = step(s, { type: "access_card", cardId: card });
  s = take(s, (a) => a.type === "trash_accessed");
  const trashed = walk(s, breaching);
  s = pick(stealFromHq(trashed, "the-basalt-spire-1"), "archives-hq");
  expect(s.cards[card]!.zone).toBe("corp:hq");
  return {
    card,
    named: trashed,
    hidden: s,
    back: moved(s, card, "server:hq:root"),
    trashed,
  };
}

/** House of Knives' ability is used from the score area, once per run. */
function houseOfKnives(): Line {
  const card = "house-of-knives-1";
  let s = rich(newGame({ hq: ["house-of-knives"] }));
  s = installAndScore(s, card);
  if (s.pendingChoice) s = pick(s, "decline");
  s = run(endTurn(s), "rd");
  s = walkAndTake(s, (l) => l.find(usesAbility(card, "hok-damage")));
  return movedByHand(card, s, "corp:hq", "server:rd:root");
}

/** Utae's "X" break ability is used, once per run. */
function utae(): Line {
  const card = "utae-1";
  let s = rich(newGame({ hq: ["enigma"], grip: ["utae"] }));
  s = endTurn(corpInstall(s, "enigma-1", { ice: "rd" }));
  s = run(runnerInstall(s, card), "rd");
  s = walk(
    s,
    (x) =>
      encountering("enigma-1")(x) &&
      legalActions(x).some(usesAbility(card, "utae-pump")),
    { rez: ["enigma-1"] },
  );
  s = take(s, usesAbility(card, "utae-pump"));
  s = take(s, usesAbility(card, "utae-break-x"));
  return movedByHand(card, s, "runner:grip", "runner:installed");
}

/** The games, each played once. */
const LINES = {
  himitsuBypassed,
  himitsuBroken,
  iceWallDerezzed,
  iceWallPassed,
  iceWallFacedownInArchives,
  loki,
  peepingTom,
  howler,
  hakarl,
  futurePerfect,
  goldenCompile: () => golden("compile"),
  goldenBetaBuild: () => golden("beta-build"),
  goldenDianasHunt: () => golden("dianas-hunt"),
  adrianSeisBidsMatch: () => adrianSeis(0),
  adrianSeisBidsDiffer: () => adrianSeis(1),
  kitsuneChoice,
  flagship,
  houseOfKnives,
  utae,
} satisfies Record<string, () => Line>;
type LineName = keyof typeof LINES;

const played = new Map<LineName, Line>();
function lineOf<N extends LineName>(name: N): ReturnType<(typeof LINES)[N]> {
  if (!played.has(name)) played.set(name, LINES[name]());
  return played.get(name) as ReturnType<(typeof LINES)[N]>;
}

type Case = [field: Field, line: LineName, how: string];

/** Corp cards: the Runner and a spectator may not follow them through HQ. */
const CORP_CARDS: Case[] = [
  ["passedIceIds", "himitsuBroken", "through HQ"],
  ["passedIceIds", "iceWallFacedownInArchives", "facedown through Archives"],
  ["lastPassedUnrezzedIceId", "iceWallPassed", "through HQ"],
  ["lastPassedRezzedIceId", "himitsuBroken", "through HQ"],
  ["bypassedIceIds", "himitsuBypassed", "through HQ"],
  ["iceRezzedThisRunIds", "himitsuBroken", "through HQ"],
  ["firstEncounteredIceId", "himitsuBroken", "through HQ"],
  ["lastEncounteredIceId", "himitsuBroken", "through HQ"],
  ["iceRezzedDuringApproachId", "himitsuBroken", "through HQ"],
  ["eventDerezzedIceId", "iceWallDerezzed", "through HQ"],
  ["inFullyBrokenHqProtectingIceIds", "himitsuBroken", "through HQ"],
  ["kgEncounterBonusSubtypes", "himitsuBroken", "through HQ"],
  ["peepingTomIceIds", "peepingTom", "through HQ"],
  ["lokiIceIds", "loki", "through HQ"],
  ["thunderboltGrantedIceIds", "hakarl", "through HQ"],
  ["howlerInstalledIceId", "howler", "through HQ"],
  ["stealForbiddenAccessCardId", "futurePerfect", "from HQ, its breach over"],
  // The card is moved by hand: no legal line is known.
  ["accessOnlyCardIds", "adrianSeisBidsDiffer", "through HQ, by hand"],
  ["forbiddenAccessCardIds", "adrianSeisBidsMatch", "through HQ, by hand"],
  ["firstHqAccessCardId", "kitsuneChoice", "from HQ, by hand"],
  ["persistentAccessCaps", "flagship", "through HQ, the install by hand"],
  ["usedAbilitiesThisRun", "houseOfKnives", "through HQ, by hand"],
];

/** Runner cards: the Corp and a spectator may not follow them. */
const RUNNER_CARDS: Case[] = [
  ["breakersThatBroke", "goldenCompile", "through the grip"],
  ["programsUsedThisRun", "goldenCompile", "through the grip"],
  ["strengthDurationRunInsteadBreakerIds", "goldenCompile", "through the grip"],
  ["winCompileInstalledProgramId", "goldenCompile", "through the grip"],
  ["betaBuildTrackedInstallId", "goldenBetaBuild", "through the grip"],
  ["identityInstalledProgramId", "goldenDianasHunt", "through the grip"],
  // The card is moved by hand: no legal line is known.
  ["usedAbilitiesThisRun", "utae", "through the grip, by hand"],
];

/**
 * No "has not moved" control: these two are named while in HQ, and Flagship
 * once it is in Archives (a control below has that).
 */
const NEVER_IN_PLAY: readonly LineName[] = [
  "futurePerfect",
  "kitsuneChoice",
  "flagship",
];

describe.each([
  { kind: "a Corp card", cases: CORP_CARDS, others: NOT_CORP, own: "corp" },
  {
    kind: "a Runner card",
    cases: RUNNER_CARDS,
    others: NOT_RUNNER,
    own: "runner",
  },
] as const)("a run field that names $kind", ({ cases, others, own }) => {
  describe.each(cases)("%s (%s, %s)", (field, name) => {
    it.each(others)(
      "does not give the %s the ref of the card installed again, a new object (CR 1.12.1, 1.12.2, 10.2.2b)",
      (viewer) => {
        const { card, back } = lineOf(name);
        const ref = refOf(back, viewer, card);
        expect(fieldText(back, viewer, field)).not.toContain(ref);
      },
    );

    if (!NEVER_IN_PLAY.includes(name)) {
      it("control: names the card to every viewer while it has not moved (CR 10.2.3a)", () => {
        const { card, named } = lineOf(name);
        for (const viewer of VIEWERS) {
          const ref = refOf(named, viewer, card);
          expect(fieldText(named, viewer, field), viewer).toContain(ref);
        }
      });
    }

    it("control: names the card to its own side while it is hidden from the others (CR 10.2.2a)", () => {
      const { card, hidden } = lineOf(name);
      const ref = refOf(hidden, own, card);
      expect(fieldText(hidden, own, field)).toContain(ref);
      for (const viewer of others) {
        expect(refsOf(hidden, viewer, card), viewer).toEqual([]);
      }
    });
  });
});

describe("a run field names a card a viewer can follow, or the new object for what it does itself", () => {
  it.each([
    ["firstEncounteredIceId", "kitsuneChoice", "kitsune-1"],
    ["iceRezzedThisRunIds", "kitsuneChoice", "kitsune-1"],
    ["persistentAccessCaps", "flagship", "flagship-1"],
  ] as const)(
    "control: %s still names a card trashed faceup to Archives to every viewer (CR 10.2.3a)",
    (field, name, card) => {
      const { trashed } = lineOf(name);
      expect(trashed.cards[card]!.zone).toBe("corp:archives");
      for (const viewer of VIEWERS) {
        const ref = refOf(trashed, viewer, card);
        expect(fieldText(trashed, viewer, field), viewer).toContain(ref);
      }
    },
  );

  it.each(["lastPassedUnrezzedIceId", "passedIceIds"] as const)(
    "control: %s names the ice installed again once the Runner passes that ice (CR 1.12.1)",
    (field) => {
      const { card, passedAgain } = lineOf("iceWallPassed");
      for (const viewer of VIEWERS) {
        const ref = refOf(passedAgain, viewer, card);
        expect(fieldText(passedAgain, viewer, field), viewer).toContain(ref);
      }
    },
  );
});

/**
 * The new object does what the run named the old one for: the seats watched
 * it, so the name for that is shown, and the earlier one stays hidden
 * (CR 1.12.1, 10.2.3a).
 */
describe("a card that does the same thing again as a new object is named for it (CR 1.12.1)", () => {
  /** The Runner breaks the inner Drafter with the Golden installed again. */
  function goldenBreaksAgain(): GameState {
    const card = "golden-1";
    let s = walk(
      lineOf("goldenCompile").back,
      (x) =>
        encountering("drafter-1")(x) &&
        legalActions(x).some(usesAbility(card, "golden-pump")),
      { rez: ["drafter-1"], answer: prefer("decline") },
    );
    s = take(s, usesAbility(card, "golden-pump"));
    return walkAndTake(s, (l) => l.find((a) => a.type === "break_subroutine"));
  }

  it.each(["breakersThatBroke", "programsUsedThisRun"] as const)(
    "%s shows the Corp and a spectator Golden's second use, after its first",
    (field) => {
      const s = goldenBreaksAgain();
      for (const viewer of NOT_RUNNER) {
        const ref = refOf(s, viewer, "golden-1");
        expect(getPublicView(s, viewer).run![field], viewer).toEqual([
          null,
          ref,
        ]);
      }
    },
  );

  const AGAIN: Array<[Field, LineName, string]> = [
    ["iceRezzedThisRunIds", "himitsuBroken", "himitsu-bako-1"],
    ["kgEncounterBonusSubtypes", "himitsuBroken", "himitsu-bako-1"],
    ["lokiIceIds", "loki", "loki-1"],
    ["peepingTomIceIds", "peepingTom", "peeping-tom-1"],
    ["thunderboltGrantedIceIds", "hakarl", "hakarl-1-0-1"],
    ["howlerId", "howler", "howler-1"],
  ];

  it.each(AGAIN)("%s (%s)", (field, name, card) => {
    earlierName = { field, card };
    let named: GameState;
    try {
      named = LINES[name]().named;
    } finally {
      earlierName = null;
    }
    for (const viewer of NOT_CORP) {
      const ref = refOf(named, viewer, card);
      expect(fieldText(named, viewer, field), viewer).toContain(ref);
      if (!LISTS.includes(field)) continue;
      expect(getPublicView(named, viewer).run![field], viewer).toEqual([
        null,
        ref,
      ]);
    }
  });

  it("persistentAccessCaps (flagship), trashed again from the root of HQ", () => {
    const card = "flagship-1";
    let s = structuredClone(lineOf("flagship").back);
    // No legal line is known in which it is accessed twice in one breach, and
    // its own limit ends that breach, so the engine's own trash is called.
    addCandidateDuringBreach(s, card);
    s = walk(s, (x) => x.run?.accessingCardId === card, {
      answer: prefer("choose-cards-done", `root-access:yes:${card}`),
    });
    s = structuredClone(s);
    s.cards[card]!.rezzed = true;
    trashCard(s, card, { by: "runner", cause: "cost" });
    for (const viewer of NOT_CORP) {
      const ref = refOf(s, viewer, card);
      const shown = fieldText(s, viewer, "persistentAccessCaps");
      expect(shown, viewer).toContain(ref);
    }
  });

  it("stealForbiddenAccessCardId (futurePerfect), to the Runner who accesses it", () => {
    const card = "the-future-perfect-1";
    const field = "stealForbiddenAccessCardId";
    const plain = getPublicView(lineOf("futurePerfect").named, "runner").run!;
    expect(plain[field], "control").toMatch(/^obj/);
    earlierName = { field, card };
    try {
      const { named } = LINES.futurePerfect();
      expect(getPublicView(named, "runner").run![field]).toMatch(/^obj/);
    } finally {
      earlierName = null;
    }
  });
});

/**
 * Chum: "The next piece of ice the Runner encounters during this run gets +2
 * strength. When that encounter ends, if the Runner did not fully break that
 * ice, do 3 net damage." The run names Chum until then, so a Chum that moved
 * before that encounter is not named in it either (CR 1.12.1, 10.2.2b).
 */
describe("Chum is named during the next encounter only if it has not moved", () => {
  function nextEncounter(moved: boolean): GameState {
    let s = rich(newGame({ hq: ["chum", "ice-wall"] }));
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "chum-1", { ice: "rd" });
    const rezzed = ["chum-1", "ice-wall-1"];
    s = walk(run(endTurn(s), "rd"), (x) => !!x.run?.chumNextIce, {
      rez: rezzed,
    });
    if (moved) s = movedAndBack(s, "chum-1");
    return walk(s, encountering("ice-wall-1"), { rez: rezzed });
  }

  it.each([false, true])("moved: %s", (moved) => {
    const s = nextEncounter(moved);
    for (const viewer of NOT_CORP) {
      const ref = refOf(s, viewer, "chum-1");
      const shown = fieldText(s, viewer, "chumActiveEncounter");
      expect(shown.includes(ref), viewer).toBe(!moved);
    }
  });
});

/**
 * Window of Opportunity: "When that run ends, the Corp may rez the ice
 * derezzed this way, ignoring all costs." Ice that left play is not that ice
 * (CR 1.12.2), and an offer to rez it would tell the Runner which card it is (CR 10.2.2b).
 */
describe("Window of Opportunity's offer is for the ice it derezzed (CR 1.12.2)", () => {
  /** Is the Corp offered that rez as the run ends? */
  function offered(s: GameState, answer: string): boolean {
    let seen = false;
    walk(s, (x) => !x.run, {
      answer: (x) => {
        if (optionIds(x).includes(answer)) return answer;
        seen = true;
        return optionIds(x).find((id) => id.startsWith("decline"));
      },
    });
    return seen;
  }

  it("control: it is offered when the ice has not moved", () => {
    expect(offered(lineOf("iceWallDerezzed").named, "breach")).toBe(true);
  });

  it("it is not offered for the ice installed again", () => {
    expect(offered(lineOf("iceWallDerezzed").back, "breach")).toBe(false);
  });

  it("it is not offered for the ice in HQ", () => {
    const { hidden } = lineOf("iceWallDerezzed");
    const s = pick(hidden, "choose-cards-done");
    expect(offered(s, "breach")).toBe(false);
  });
});
