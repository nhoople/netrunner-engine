/**
 * Hudson 1.0, Eater and Holmegaard limit or stop the Runner's accesses for
 * the rest of one run (written from the rules and the printed text alone).
 *
 * Hudson 1.0 has two subroutines, each "The Runner cannot access more than 1
 * card during this run.", and "Lose [click]: Break 1 subroutine on this ice."
 * Eater: "Interface -> 1[credit]: Break 1 subroutine. You cannot access cards
 * for the remainder of this run." Holmegaard: "Trace[4]. If successful, the
 * Runner cannot access cards or breach the attacked server for the remainder
 * of this run."
 *
 * - CR 7.4.2: a card the Runner is prohibited from accessing is not a
 *   candidate.
 * - CR 7.4.2b: "as long as the Runner has accessed a card during the
 *   indicated run, they are prohibited from accessing other cards during that
 *   run".
 * - CR 7.3.4: "They choose 1 of those cards and access it."
 * - CR 1.2.2: "the 'cannot' ability takes precedence".
 * - CR 7.3.2: a breach of Archives turns its facedown cards faceup.
 *
 * Desperado ("Gain 1[credit] whenever you make a successful run") shows that
 * a run was successful. Every game is played forward with actions
 * `legalActions` lists. Pools of credits and clicks are set directly: how the
 * players got them is not tested.
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE as HQ_RANDOM,
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

const HUDSON = "hudson-1-0-1";
const HUNTER = "hunter-1";
const HOLMEGAARD = "holmegaard-1";
const EATER = "eater-1";
const FLAGSHIP = "flagship-1";
const STRONGBOX = "strongbox-1";
const PAD = "pad-campaign-1";

type Central = "hq" | "rd";
const CENTRALS = ["hq", "rd"] as const;
const INTERFACE = { hq: "hq-interface", rd: "r-d-interface" } as const;

/** The three cards kept in HQ, and the top three of R&D. */
const CARDS = {
  hq: ["enigma-1", "rototurret-1", "wall-of-static-1"],
  rd: ["quandary-1", "tollbooth-1", "neural-katana-1"],
} as const;
const def = (id: string) => id.slice(0, -2);

/** The cards the breach offers for access now. */
function offers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

const nextOf = (server: Central, position = 0): string =>
  server === "hq" ? HQ_RANDOM : CARDS.rd[position]!;

const listed = (s: GameState, type: Action["type"]): boolean =>
  legalActions(s).some((a) => a.type === type);

const refused = (s: GameState, cardId: string): boolean =>
  !applyAction(s, { type: "access_card", cardId }).ok;

/** Play on to the next card offered for access, or to the end of the run. */
const toOffer = (s: GameState): GameState =>
  walk(s, (x) => !x.run || offers(x).length > 0);

/** Access `offer` and leave the card there. */
function access(s: GameState, offer: string): { s: GameState; card: string } {
  const result = applyAction(s, { type: "access_card", cardId: offer });
  if (!result.ok) throw new Error(`access ${offer}: ${result.error}`);
  s = result.state;
  if (listed(s, "finish_access")) s = step(s, { type: "finish_access" });
  return { s: toOffer(s), card: result.accessedCardId ?? offer };
}

/** Access the first card offered until none is; the cards accessed, in order. */
function accessAll(s: GameState): { s: GameState; cards: string[] } {
  const cards: string[] = [];
  while (offers(s).length > 0) {
    const next = access(s, offers(s)[0]!);
    cards.push(next.card);
    s = next.s;
  }
  return { s, cards };
}

/** `count` different cards of the server, in R&D from the top. */
function expectCardsOf(
  server: Central,
  cards: readonly string[],
  count: number,
): void {
  expect(cards).toHaveLength(count);
  expect(new Set(cards).size).toBe(count);
  if (server === "rd") expect(cards).toEqual(CARDS.rd.slice(0, count));
  else for (const id of cards) expect(CARDS.hq).toContain(id);
}

interface Setup {
  /** Corp cards dealt to HQ and installed, besides `CARDS.hq` kept there. */
  readonly corp: readonly string[];
  readonly install: (s: GameState) => GameState;
  /** Cards the Runner installs, in order, and events they hold. */
  readonly rig?: readonly string[];
  readonly events?: readonly string[];
  readonly clicks?: number;
  /** Cards left in HQ in place of `CARDS.hq`. */
  readonly hq?: readonly string[];
}

/** The Runner's action phase. */
function setup(o: Setup): GameState {
  const { rig = [], events = [], hq = CARDS.hq } = o;
  // The mandatory draw takes Hedge Fund; it is not kept.
  let s = newGame({
    hq: [...o.corp, ...hq].map(def),
    rd: ["hedge-fund", ...CARDS.rd.map(def), ...Array(6).fill("ice-wall")],
    grip: [...rig, ...events],
    stack: Array(3).fill("sure-gamble"),
  });
  setZone(s, "corp:hq", [...o.corp, ...hq]);
  setZone(
    s,
    "runner:grip",
    [...rig, ...events].map((id) => `${id}-1`),
  );
  s.corp.credits = 30;
  s = endTurn(o.install(s));
  expect(s.corp.deck.slice(0, 3)).toEqual([...CARDS.rd]);
  s.runner.credits = 30;
  if (o.clicks) s.runner.clicks = o.clicks;
  for (const id of rig) s = runnerInstall(s, `${id}-1`);
  s.runner.credits = 30;
  return s;
}

/** Start `action`'s run and play to the encounter with `ice`. */
function meet(s: GameState, action: Action, ice: string): GameState {
  s = act(s, action);
  s = walk(s, (x) => !x.run || x.run.phase === "encounter_ice", { rez: [ice] });
  expect(s.cards[ice]!.rezzed).toBe(true);
  expect(s.run?.phase).toBe("encounter_ice");
  return s;
}

const runOn = (serverId: ServerId): Action => ({ type: "basic_run", serverId });

/**
 * Meet Hudson 1.0 in a run on `server`, break the subroutines in `broken`
 * for a click each, and play on to the first card offered.
 */
function pastHudson(
  s: GameState,
  server: ServerId,
  broken: readonly number[],
): GameState {
  s = meet(s, runOn(server), HUDSON);
  const clicks = s.runner.clicks;
  for (const subIndex of broken) {
    s = walk(s, (x) => listed(x, "break_bioroid_subroutine"));
    s = step(s, { type: "break_bioroid_subroutine", subIndex });
  }
  expect(s.runner.clicks).toBe(clicks - broken.length);
  return toOffer(s);
}

describe.each(CENTRALS)(
  "Hudson 1.0 on %s, with an Interface that gives 2 cards (CR 7.4.2b)",
  (server) => {
    /** Hudson protects the server. */
    const game = (
      clicks = 6,
      corp: readonly string[] = [],
      install = (s: GameState) => s,
    ) =>
      setup({
        corp: [HUDSON, ...corp],
        install: (s) => install(corpInstall(s, HUDSON, { ice: server })),
        rig: [INTERFACE[server], "desperado"],
        clicks,
      });

    it.each([
      ["both subroutines", []],
      ["only the first subroutine", [1]],
      ["only the second subroutine", [0]],
    ] as const)(
      "%s resolved: the run is successful and gives 1 card in all (CR 7.4.2b)",
      (_title, broken) => {
        const start = game();
        const s = pastHudson(start, server, broken);
        expect(s.runner.credits).toBe(start.runner.credits + 1);
        expect(offers(s)).toEqual([nextOf(server)]);
        const first = access(s, nextOf(server));
        expectCardsOf(server, [first.card], 1);
        expect(offers(first.s)).toEqual([]);
        expect(refused(first.s, nextOf(server, 1))).toBe(true);
        expect(first.s.run).toBeNull();
        // The Runner knows the card they accessed, and no other.
        const view = JSON.stringify(engineIdView(first.s, "runner"));
        for (const id of [...CARDS.hq, ...CARDS.rd]) {
          if (id !== first.card) expect(view, id).not.toContain(id);
        }
      },
    );

    it("control: with both subroutines broken the run gives 2 cards (CR 7.4.2b)", () => {
      expectCardsOf(
        server,
        accessAll(pastHudson(game(), server, [0, 1])).cards,
        2,
      );
    });

    it("the limit ends with the run: the next run there, with both subroutines broken, gives 2 cards (CR 7.4.2b)", () => {
      const first = accessAll(pastHudson(game(), server, []));
      expectCardsOf(server, first.cards, 1);
      const second = accessAll(pastHudson(first.s, server, [0, 1]));
      expectCardsOf(server, second.cards, 2);
    });

    it("another card in the root is the 1 card if the Runner chooses it, and is not offered if they choose a card of the server (CR 7.4.2b, 7.3.4)", () => {
      const s = pastHudson(
        game(6, [STRONGBOX], (x) =>
          corpInstall(x, STRONGBOX, { root: server }),
        ),
        server,
        [],
      );
      expect(anyOrder(offers(s))).toEqual(
        anyOrder([nextOf(server), STRONGBOX]),
      );
      for (const choice of offers(s)) {
        const done = access(s, choice);
        expect(offers(done.s), choice).toEqual([]);
        expect(done.s.run, choice).toBeNull();
      }
    });

    /** Flagship is rezzed in the root, during the run, behind Hudson. */
    const withFlagship = (broken: readonly number[]) => {
      const s = act(
        game(6, [FLAGSHIP], (x) => corpInstall(x, FLAGSHIP, { root: server })),
        runOn(server),
      );
      let at = walk(s, (x) => listed(x, "break_bioroid_subroutine"), {
        rez: [HUDSON, FLAGSHIP],
      });
      for (const subIndex of broken) {
        at = step(at, { type: "break_bioroid_subroutine", subIndex });
      }
      at = toOffer(at);
      expect(at.cards[FLAGSHIP]!.rezzed).toBe(true);
      expect(anyOrder(offers(at))).toEqual(
        anyOrder([nextOf(server), FLAGSHIP]),
      );
      return at;
    };

    it("with Flagship rezzed in the root too, Flagship is the 1 card if accessed first: Hudson's limit does not leave it out (CR 7.4.2b)", () => {
      const first = access(withFlagship([]), FLAGSHIP);
      expect(offers(first.s)).toEqual([]);
      expect(first.s.run).toBeNull();
    });

    it("with Flagship rezzed in the root too, a card of the server accessed first is the 1 card, so not even Flagship is offered (CR 7.4.2b)", () => {
      const first = access(withFlagship([]), nextOf(server));
      expect(offers(first.s)).toEqual([]);
      expect(refused(first.s, FLAGSHIP)).toBe(true);
    });

    it.skipIf(server === "rd")(
      "control: with Hudson's subroutines broken, Flagship can be accessed with 1 card of the server (CR 7.4.2b) (on R&D: filed, area 11)",
      () => {
        const first = access(withFlagship([0, 1]), FLAGSHIP);
        expect(offers(first.s)).toEqual([nextOf(server)]);
        expect(accessAll(first.s).cards).toHaveLength(1);
      },
    );
  },
);

describe("Hudson 1.0 on a remote server and on Archives (CR 7.4.2b, 7.3.4)", () => {
  function remoteGame(): { s: GameState; remote: ServerId } {
    let remote: ServerId | undefined;
    const s = setup({
      corp: [HUDSON, PAD, STRONGBOX],
      install: (x) => {
        x = corpInstall(x, PAD, "new");
        remote = serverOf(x, PAD);
        x = corpInstall(x, STRONGBOX, { root: remote });
        return corpInstall(x, HUDSON, { ice: remote });
      },
      rig: ["hq-interface"],
      clicks: 8,
    });
    return { s, remote: remote! };
  }

  it("remote: both cards in the root are offered, the Runner accesses the one they choose, and the other stays facedown and unknown to them (CR 7.4.2b, 7.3.4, 7.1.2, 10.2.2a)", () => {
    const { s: ready, remote } = remoteGame();
    const s = pastHudson(ready, remote, []);
    expect(anyOrder(offers(s))).toEqual(anyOrder([PAD, STRONGBOX]));
    const title = { [PAD]: "PAD Campaign", [STRONGBOX]: "Strongbox" };
    for (const [choice, other] of [
      [PAD, STRONGBOX],
      [STRONGBOX, PAD],
    ] as const) {
      // The Runner may look at the card while they access it (CR 7.1.2).
      const during = step(s, { type: "access_card", cardId: choice });
      const shown = JSON.stringify(getPublicView(during, "runner"));
      expect(shown).toContain(title[choice]);
      expect(shown).not.toContain(title[other]);
      const done = toOffer(step(during, { type: "finish_access" }));
      expect(offers(done)).toEqual([]);
      expect(refused(done, other)).toBe(true);
      expect(done.run).toBeNull();
      expect(done.cards[other]!.faceup).toBe(false);
      const after = JSON.stringify(getPublicView(done, "runner"));
      expect(after).not.toContain(title[other]);
    }
  });

  it("remote: the limit is gone in the next run there, with both subroutines broken, and in a run on HQ (CR 7.4.2b)", () => {
    const { s: ready, remote } = remoteGame();
    const first = accessAll(pastHudson(ready, remote, [0]));
    expect(first.cards).toHaveLength(1);
    const second = accessAll(pastHudson(first.s, remote, [0, 1]));
    expect(anyOrder(second.cards)).toEqual(anyOrder([PAD, STRONGBOX]));
    const onHq = accessAll(toOffer(act(second.s, runOn("hq"))));
    expect(onHq.cards).toHaveLength(2);
  });

  /** Hudson protects Archives, where the Corp discarded `CARDS.hq`. */
  const archivesGame = () => {
    const filler = [1, 2, 3, 4, 5].map((n) => `hedge-fund-${n}`);
    const s = setup({
      corp: [HUDSON],
      install: (x) => corpInstall(x, HUDSON, { ice: "archives" }),
      hq: [...filler, ...CARDS.hq],
    });
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([...CARDS.hq]));
    return s;
  };

  it("Archives: all 3 cards turn faceup and are offered, and the Runner accesses the 1 they choose (CR 7.4.2b, 7.3.2, 7.3.4)", () => {
    const s = pastHudson(archivesGame(), "archives", []);
    expect(anyOrder(offers(s))).toEqual(anyOrder([...CARDS.hq]));
    for (const id of CARDS.hq) {
      expect(s.cards[id]!.faceup).toBe(true);
      const done = access(s, id);
      expect(done.card).toBe(id);
      expect(offers(done.s)).toEqual([]);
      expect(done.s.run).toBeNull();
    }
  });

  it("control: with both subroutines broken all 3 cards in Archives are accessed (CR 7.4.1d)", () => {
    const { cards } = accessAll(pastHudson(archivesGame(), "archives", [0, 1]));
    expect(anyOrder(cards)).toEqual(anyOrder([...CARDS.hq]));
  });
});

/**
 * In the encounter with Hunter (strength 4, 1 subroutine that does not end
 * the run), raise Eater from strength 2 to 4 and break the subroutine.
 */
function eaterBreaks(s: GameState): GameState {
  const boost = (x: GameState) =>
    legalActions(x).find(
      (a) =>
        a.type !== "break_subroutine" &&
        (("cardId" in a && a.cardId === EATER) ||
          ("breakerId" in a && a.breakerId === EATER)),
    );
  s = walk(s, (x) => !!boost(x));
  const credits = s.runner.credits;
  for (let i = 0; i < 2; i++) s = step(s, boost(s)!);
  s = step(s, { type: "break_subroutine", breakerId: EATER, subIndex: 0 });
  expect(s.runner.credits).toBe(credits - 3);
  return s;
}

/** Take `action`'s run past Hunter, breaking it with Eater if `use`, to the first card offered or the end of the run. */
function pastHunter(s: GameState, action: Action, use: boolean): GameState {
  s = meet(s, action, HUNTER);
  return toOffer(use ? eaterBreaks(s) : s);
}

describe("Eater: cannot access cards, whatever lets the Runner access more (CR 1.2.2, 7.4.2)", () => {
  const event = (cardId: string, serverId: Central): Action => ({
    type: "play_event",
    cardId,
    serverId,
  });
  const game = (server: Central, events: readonly string[]) =>
    setup({
      corp: [HUNTER],
      install: (s) => corpInstall(s, HUNTER, { ice: server }),
      rig: ["eater", INTERFACE[server], "desperado"],
      events,
      clicks: 5,
    });

  it.each([
    ["Legwork and HQ Interface", "hq", "legwork", 3, 0],
    ["The Maker's Eye and R&D Interface", "rd", "the-makers-eye", 4, 0],
    ["Jailbreak and HQ Interface", "hq", "jailbreak", 3, 1],
    ["Jailbreak and R&D Interface", "rd", "jailbreak", 3, 1],
    // Legwork: HQ has only 3 cards.
  ] as const)(
    "%s: no card is offered, the run is still successful, and the next run there gives the Interface's 2 cards (CR 1.2.2, 7.4.2)",
    (_title, server, card, normally, drawn) => {
      const start = game(server, [card]);
      const play = event(`${card}-1`, server);

      const s = pastHunter(start, play, true);
      expect(s.run).toBeNull();
      expect(refused(s, nextOf(server))).toBe(true);
      // The event's cost, 3 for Eater, and 1 from Desperado.
      const cost = card === "jailbreak" ? 0 : 2;
      expect(s.runner.credits).toBe(start.runner.credits - cost - 3 + 1);
      expect(s.runner.hand).toHaveLength(drawn);
      expect(s.corp.hand).toEqual([...CARDS.hq]);
      expect(s.corp.deck).toEqual(start.corp.deck);
      const view = JSON.stringify(engineIdView(s, "runner"));
      for (const id of [...CARDS.hq, ...CARDS.rd])
        expect(view, id).not.toContain(id);

      const next = accessAll(pastHunter(s, runOn(server), false));
      expectCardsOf(server, next.cards, 2);

      // Control: the same event with Eater unused.
      const control = accessAll(pastHunter(start, play, false));
      expect(control.cards).toHaveLength(normally);
      expectCardsOf(server, control.cards.slice(0, 3), 3);
    },
  );

  /** Hostile Takeover and Adrian Seis in the root of a remote behind Hunter. */
  function remoteGame(): { s: GameState; remote: ServerId } {
    let remote: ServerId | undefined;
    const s = setup({
      corp: [HUNTER, "hostile-takeover-1", "adrian-seis-1"],
      install: (x) => {
        x = corpInstall(x, "hostile-takeover-1", "new");
        remote = serverOf(x, "hostile-takeover-1");
        x = corpInstall(x, "adrian-seis-1", { root: remote });
        return corpInstall(x, HUNTER, { ice: remote });
      },
      rig: ["eater", "desperado"],
    });
    return { s, remote: remote! };
  }

  it("remote: an agenda and an upgrade in the root are not offered, the agenda is not stolen, and the run is successful (CR 1.2.2, 7.4.2)", () => {
    const { s: ready, remote } = remoteGame();
    const s = pastHunter(ready, runOn(remote), true);
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(ready.runner.credits - 3 + 1);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.servers[remote]!.root).toEqual([
      "hostile-takeover-1",
      "adrian-seis-1",
    ]);
    const view = JSON.stringify(getPublicView(s, "runner"));
    expect(view).not.toContain("Hostile Takeover");
    expect(view).not.toContain("Adrian Seis");
  });

  it.each([
    ["differ", 0, 1],
    ["match", 1, 1],
  ] as const)(
    "with Adrian Seis rezzed its Psi Game is still played, and when the bids %s no card is offered (CR 1.2.2, 7.4.2)",
    (_title, runner, corp) => {
      const { s: ready, remote } = remoteGame();
      const rezzed = walk(
        act(ready, runOn(remote)),
        (x) => x.run?.phase === "encounter_ice",
        { rez: [HUNTER, "adrian-seis-1"] },
      );
      expect(rezzed.cards["adrian-seis-1"]!.rezzed).toBe(true);
      let s = eaterBreaks(rezzed);
      s = walk(s, (x) => !x.run || listed(x, "psi_runner_bid"));
      const before = { corp: s.corp.credits, runner: s.runner.credits };
      s = step(s, { type: "psi_runner_bid", amount: runner });
      s = step(s, { type: "psi_corp_bid", amount: corp });
      s = toOffer(s);
      expect(offers(s)).toEqual([]);
      expect(s.run).toBeNull();
      expect(s.corp.credits).toBe(before.corp - corp);
      expect(s.runner.scoreArea).toEqual([]);
    },
  );
});

describe("Holmegaard: cannot access cards or breach the server (CR 1.2.2, 7.4.2)", () => {
  it("Archives: the server is not breached, so its facedown cards stay facedown and unknown to the Runner, and the run is still successful (CR 1.2.2, 7.3.2, 10.2.2a)", () => {
    const filler = [1, 2, 3, 4, 5].map((n) => `hedge-fund-${n}`);
    const start = setup({
      corp: [HOLMEGAARD],
      install: (x) => corpInstall(x, HOLMEGAARD, { ice: "archives" }),
      hq: [...filler, ...CARDS.hq],
      rig: ["desperado"],
    });
    expect(anyOrder(start.corp.discardPile)).toEqual(anyOrder([...CARDS.hq]));
    const s = toOffer(meet(start, runOn("archives"), HOLMEGAARD));
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(start.runner.credits + 1);
    const view = JSON.stringify(engineIdView(s, "runner"));
    for (const id of CARDS.hq) {
      expect(s.cards[id]!.faceup).toBe(false);
      expect(view).not.toContain(id);
    }
  });

  it("HQ with Legwork and HQ Interface: no card is offered, the run is still successful, and a run on R&D that turn gives its top card (CR 1.2.2, 7.4.2)", () => {
    const start = setup({
      corp: [HOLMEGAARD],
      install: (x) => corpInstall(x, HOLMEGAARD, { ice: "hq" }),
      rig: ["hq-interface", "desperado"],
      events: ["legwork"],
    });
    const s = toOffer(
      meet(
        start,
        { type: "play_event", cardId: "legwork-1", serverId: "hq" },
        HOLMEGAARD,
      ),
    );
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(start.runner.credits - 2 + 1);
    const view = JSON.stringify(engineIdView(s, "runner"));
    for (const id of CARDS.hq) expect(view).not.toContain(id);
    const next = accessAll(toOffer(act(s, runOn("rd"))));
    expectCardsOf("rd", next.cards, 1);
  });
});
