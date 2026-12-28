/**
 * The Corp's basic action to trash a resource (CR 5.2.6g, 10.5.3) when two
 * cards each add a cost to it. Manuel Lattes de Moura at threat 3 and
 * Sebastião Souza Pessoa each add "the Corp must trash 1 card from HQ", so
 * trashing Manuel then costs [click], 2 credits and 2 cards from HQ, all paid
 * at once or not at all (CR 1.16.10, 1.16.10b).
 * Written from the Comprehensive Rules and the printed cards alone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  startRun,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard, setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SEBASTIAO = "sebastiao-souza-pessoa-activist-organizer";
const MANUEL = "manuel-lattes-de-moura-1";
const KATI = "kati-jones-1";
const WALL = "ice-wall-1";
const ENIGMA = "enigma-1";
const PAD = "pad-campaign-1";

interface Table {
  /** The Runner plays Sebastião; otherwise the default identity. */
  sebastiao: boolean;
  /** The Runner has stolen Government Contracts (3 points), so threat 3 is on (CR 1.17.1a). */
  threat: boolean;
  /** The agenda stolen for the threat: Government Contracts unless named. */
  agenda?: "merger";
  /** Exactly the cards in HQ. */
  hq: readonly string[];
  /** The one resource installed: Manuel unless named. */
  resource?: "manuel-lattes-de-moura" | "kati-jones" | "same-old-thing";
}

/** The Runner plays Privileged Access and takes its tag, installing nothing. */
function takeTag(s: GameState): GameState {
  s = act(toRunnerAction(s), {
    type: "play_event",
    cardId: "privileged-access-1",
    serverId: "archives",
  });
  while (s.run || s.pendingChoice) {
    s = s.pendingChoice ? declineOffer(s) : passRun(s);
  }
  return s;
}

/** The Corp's first action of turn 2, the Runner tagged with one connection installed. */
function corpTurn(table: Table): GameState {
  const resource = table.resource ?? "manuel-lattes-de-moura";
  let s = newGame({
    hq: ["ice-wall", "enigma", "pad-campaign"],
    // The Corp draws Hedge Fund on turn 1; the agenda is then on top.
    rd: ["hedge-fund", table.agenda ?? "government-contracts"],
    grip: [resource, "privileged-access"],
    ...(table.sebastiao ? { runnerIdentity: SEBASTIAO } : {}),
  });
  s = toRunnerAction(runnerInstall(endTurn(s), `${resource}-1`));
  if (table.threat) s = passRun(startRun(s, "rd", "breach", null));
  expect(getPublicView(s, "runner").self.scorePoints).toBe(
    table.threat ? 3 : 0,
  );
  s = endTurn(takeTag(s));
  expect(s.runner.tags).toBe(1);
  // How many cards the Corp holds is not the subject.
  setZone(s, "corp:hq", table.hq);
  expect(s.cards[`${resource}-1`]!.zone).toBe("runner:installed");
  expect(s.corp.credits).toBeGreaterThanOrEqual(2);
  return s;
}

const BOTH = { sebastiao: true, threat: true };

const offered = (s: GameState, cardId: string) =>
  legalActions(s).some(
    (a) => a.type === "basic_trash_resource" && a.cardId === cardId,
  );

/**
 * Take the basic action to trash `cardId`, picking `picks` in turn when the
 * Corp is asked. While it is still being asked, nothing may be paid (CR 1.16.10b).
 */
function trashResource(
  s: GameState,
  cardId: string,
  picks: readonly string[],
): { before: GameState; after: GameState } {
  const before = snapshot(s);
  let after = takeListed(s, { type: "basic_trash_resource", cardId }).state;
  const left = [...picks];
  while (after.pendingChoice) {
    expect(after.pendingChoice.chooser).toBe("corp");
    expectNothingPaid(before, after, cardId);
    const pick = left.shift();
    if (!pick) throw new Error(`asked for more than ${picks.length} cards`);
    after = takeListed(after, {
      type: "choose_option",
      optionId: `cost-card:${pick}`,
    }).state;
  }
  return { before, after };
}

function expectNothingPaid(
  before: GameState,
  now: GameState,
  cardId: string,
): void {
  expect({
    clicks: now.corp.clicks,
    credits: now.corp.credits,
    hq: now.corp.hand,
    archives: now.corp.discardPile,
    resource: now.cards[cardId]!.zone,
  }).toEqual({
    clicks: before.corp.clicks,
    credits: before.corp.credits,
    hq: before.corp.hand,
    archives: before.corp.discardPile,
    resource: "runner:installed",
  });
}

/** [click], 2 credits and exactly `cost` from HQ were paid, and `cardId` was trashed. */
function expectPaid(
  { before, after }: { before: GameState; after: GameState },
  cardId: string,
  cost: readonly string[],
): void {
  expect(anyOrder(after.corp.discardPile)).toEqual(anyOrder(cost));
  expect(after.corp.hand).toEqual(
    before.corp.hand.filter((id) => !cost.includes(id)),
  );
  expectStateDelta(before, after, {
    "corp.clicks": -1,
    "corp.credits": -2,
    [`cards.${cardId}.zone`]: { from: "runner:installed", to: "runner:heap" },
  });
}

/** The action is not offered, and trying it is refused with nothing paid. */
function expectRefused(s: GameState, cardId: string): void {
  const before = snapshot(s);
  expect(offered(s, cardId), "the action is offered").toBe(false);
  const result = applyAction(s, { type: "basic_trash_resource", cardId });
  expect(result.ok, "the action is accepted").toBe(false);
  expectNothingPaid(before, s, cardId);
}

describe("Manuel Lattes de Moura at threat 3 and Sebastião Souza Pessoa: each adds 1 card from HQ to the cost of trashing Manuel with the basic action (CR 5.2.6g, 1.16.10, 1.16.10b)", () => {
  it.each([
    ["Ice Wall", "Enigma", WALL, ENIGMA],
    ["Ice Wall", "PAD Campaign", WALL, PAD],
    ["Enigma", "PAD Campaign", ENIGMA, PAD],
  ])(
    "with 3 cards in HQ, the Corp picks %s and %s, and pays [click], 2 credits and only those two (CR 1.16.10b)",
    (_, __, first, second) => {
      const s = corpTurn({ ...BOTH, hq: [WALL, ENIGMA, PAD] });
      expectPaid(trashResource(s, MANUEL, [first, second]), MANUEL, [
        first,
        second,
      ]);
    },
  );

  it("with 3 cards in HQ, after the Corp picks one card it is asked for a second, with nothing paid yet (CR 1.16.10b)", () => {
    const s = corpTurn({ ...BOTH, hq: [WALL, ENIGMA, PAD] });
    const before = snapshot(s);
    const asked = takeListed(s, {
      type: "basic_trash_resource",
      cardId: MANUEL,
    }).state;
    const now = takeListed(asked, {
      type: "choose_option",
      optionId: `cost-card:${WALL}`,
    }).state;
    expectNothingPaid(before, now, MANUEL);
    expect(now.pendingChoice?.chooser).toBe("corp");
    const ids = now.pendingChoice!.options.map((o) => o.id);
    expect(ids).toEqual(
      expect.arrayContaining([`cost-card:${ENIGMA}`, `cost-card:${PAD}`]),
    );
    expect(ids).not.toContain(`cost-card:${WALL}`);
  });

  it("with exactly 2 cards in HQ, both are trashed with [click] and 2 credits (CR 1.16.10b)", () => {
    const s = corpTurn({ ...BOTH, hq: [WALL, ENIGMA] });
    expectPaid(trashResource(s, MANUEL, [WALL, ENIGMA]), MANUEL, [
      WALL,
      ENIGMA,
    ]);
  });

  it("the 2 cards go to Archives facedown, so the Runner does not learn what they are (CR 4.4.6b, 4.4.6c)", () => {
    const s = corpTurn({ ...BOTH, hq: [WALL, ENIGMA] });
    const { after } = trashResource(s, MANUEL, [WALL, ENIGMA]);
    expect(after.corp.discardPile).toHaveLength(2);
    for (const id of after.corp.discardPile) {
      expect(after.cards[id]!.faceup).toBe(false);
    }
    expect(JSON.stringify(engineIdView(after, "runner"))).not.toMatch(
      /Ice Wall|Enigma/,
    );
  });

  it("with only 1 card in HQ the action is not offered, and trying it is refused with nothing paid (CR 1.16.1, 1.16.10b)", () => {
    expectRefused(corpTurn({ ...BOTH, hq: [WALL] }), MANUEL);
  });

  it("naming only 1 of 3 HQ cards for the cost is refused with nothing paid (CR 1.16.10b)", () => {
    const s = corpTurn({ ...BOTH, hq: [WALL, ENIGMA, PAD] });
    const before = snapshot(s);
    const result = applyAction(s, {
      type: "basic_trash_resource",
      cardId: MANUEL,
      costCardIds: [WALL],
    });
    expect(result.ok, "one card is accepted as the whole cost").toBe(false);
    expectNothingPaid(before, s, MANUEL);
  });

  it("control: with no card in HQ the action is not offered, and trying it is refused with nothing paid (CR 1.16.1, 1.16.10b)", () => {
    expectRefused(corpTurn({ ...BOTH, hq: [] }), MANUEL);
  });
});

describe("control: when only one of the two costs applies, the basic action costs 1 card from HQ (CR 5.2.6g, 1.16.10)", () => {
  const ONE_COST: [string, Omit<Table, "hq">, string][] = [
    [
      "Manuel at threat 3, another identity",
      { sebastiao: false, threat: true },
      MANUEL,
    ],
    [
      "Manuel below threat 3, Sebastião",
      { sebastiao: true, threat: false },
      MANUEL,
    ],
    [
      "Kati Jones at threat 3, Sebastião",
      { ...BOTH, resource: "kati-jones" },
      KATI,
    ],
  ];

  it.each(ONE_COST)(
    "%s: with 3 cards in HQ, the Corp picks the 1 card it trashes (CR 1.16.10)",
    (_, table, cardId) => {
      const s = corpTurn({ ...table, hq: [WALL, ENIGMA, PAD] });
      expectPaid(trashResource(s, cardId, [ENIGMA]), cardId, [ENIGMA]);
    },
  );

  it.each(ONE_COST)(
    "%s: 1 card in HQ is enough (CR 1.16.10)",
    (_, table, cardId) => {
      const s = corpTurn({ ...table, hq: [WALL] });
      expectPaid(trashResource(s, cardId, [WALL]), cardId, [WALL]);
    },
  );

  it.each(ONE_COST)(
    "%s: with no card in HQ the action is refused with nothing paid (CR 1.16.1, 1.16.10b)",
    (_, table, cardId) => {
      expectRefused(corpTurn({ ...table, hq: [] }), cardId);
    },
  );

  it("Manuel below threat 3, another identity: no card from HQ is part of the cost (CR 5.2.6g, 9.3.6f)", () => {
    const s = corpTurn({ sebastiao: false, threat: false, hq: [WALL] });
    expectPaid(trashResource(s, MANUEL, []), MANUEL, []);
  });

  it("Same Old Thing, which has no subtype, at threat 3 with Sebastião: it is no connection, so no card from HQ is part of the cost (CR 5.2.6g)", () => {
    const s = corpTurn({ ...BOTH, resource: "same-old-thing", hq: [WALL] });
    expectPaid(
      trashResource(s, "same-old-thing-1", []),
      "same-old-thing-1",
      [],
    );
  });

  it("Manuel at threat 3 after Malia Z0L0K4 took its abilities, another identity: no card from HQ is part of the cost (CR 5.2.6g)", () => {
    let s = corpTurn({ sebastiao: false, threat: true, hq: [WALL] });
    const malia = putCard(s, "malia-z0l0k4", "corp:hq").id;
    s = rez(corpInstall(s, malia, "new"), malia);
    s = toCorpAction(
      takeListed(s, { type: "choose_option", optionId: `malia:${MANUEL}` })
        .state,
    );
    expectPaid(trashResource(s, MANUEL, []), MANUEL, []);
  });

  it("Manuel with a stolen Merger, worth 3 points to the Runner only: threat 3 is on, so 1 card from HQ is part of the cost (CR 1.17.1a)", () => {
    const s = corpTurn({
      sebastiao: false,
      threat: true,
      agenda: "merger",
      hq: [WALL],
    });
    expectPaid(trashResource(s, MANUEL, [WALL]), MANUEL, [WALL]);
  });
});
