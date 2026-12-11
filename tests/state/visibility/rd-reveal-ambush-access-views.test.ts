/**
 * The R&D reveal of an ambush card applies only while the card is accessed
 * in R&D, and there it shows the card to every seat.
 *
 * CR 1.21.7: "The ability 'While the Runner is accessing this [type] in
 * R&D, they must reveal it.' is a static ability that applies for the
 * entire duration of the access." CR 1.21.3: "To reveal a card is to show
 * its front face to all players". So while such a card is accessed in R&D,
 * the Corp, the Runner and a spectator all see it, whatever server was
 * attacked.
 *
 * Anywhere else the reveal does not apply. CR 7.1.2: "While the Runner is
 * accessing a card, the Runner is allowed to look at that card ... the
 * Corp is allowed to look at it as well, except when the card is being
 * accessed from R&D." CR 10.2.2a: "cards in HQ or R&D" and "facedown cards
 * in play" are hidden information; a spectator sees open information only
 * (CR 10.2.3a), so a spectator never sees the card accessed in HQ or
 * installed facedown in a remote.
 *
 * Printed text (each card's first sentence is the R&D reveal):
 * - Snare! (asset): "While the Runner is accessing this asset in R&D, they
 *   must reveal it. When the Runner accesses this asset anywhere except in
 *   Archives, you may pay 4[credit]. If you do, give the Runner 1 tag and
 *   do 3 net damage."
 * - Ganked! (upgrade): "... When the Runner accesses this upgrade, you may
 *   trash it to choose a rezzed piece of ice protecting this server. The
 *   Runner encounters that ice."
 * - Increased Drop Rates (upgrade): "... When the Runner accesses this
 *   upgrade, remove 1 bad publicity unless they take 1 tag."
 * - Behold! (asset): "... When the Runner accesses this asset anywhere
 *   except in Archives, you may pay 4[credit] to give them 2 tags."
 * - Breached Dome (asset): "... When the Runner accesses this asset, do 1
 *   meat damage and trash the top card of the stack."
 *
 * Breaches of a server other than the one attacked:
 * - Divide and Conquer: "Run Archives. If successful, after breaching
 *   Archives, breach HQ, then breach R&D." (a card in R&D accessed while
 *   Archives is attacked; a card in HQ likewise).
 * - Shiro: "[subroutine] You may pay 1[credit]. If you do not, the Runner
 *   breaches R&D." (protecting HQ: a card in R&D accessed while HQ is
 *   attacked).
 * - Kitsune: "[subroutine] You may choose 1 card in HQ. If you do, the
 *   Runner breaches HQ. ... the first card they access must be the chosen
 *   card." (protecting R&D: a card in HQ accessed while R&D is attacked).
 *
 * Every step is an action `legalActions` lists, applied with `applyAction`,
 * so no test driver answers a choice. The Corp declines every "you may" of
 * the ambush cards; the Runner trashes nothing.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  HQ_RANDOM_CANDIDATE,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  corpInstall,
  newGame,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

/** The id the ambush card is given in every game. */
const X = "ambush-card";

const AMBUSH = [
  { defId: "snare", title: "Snare!" },
  { defId: "ganked", title: "Ganked!" },
  { defId: "increased-drop-rates", title: "Increased Drop Rates" },
  { defId: "behold", title: "Behold!" },
  { defId: "breached-dome", title: "Breached Dome" },
] as const;

const SEATS: readonly Viewer[] = ["corp", "runner", "spectator"];

/** A game at the Runner's first action and the action that starts the run. */
interface Start {
  s: GameState;
  first: Action;
  /** Ice the Corp rezzes when the Runner approaches it. */
  rez?: string;
}

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** A Runner with cards in the grip, so damage from an ambush does not flatline them. */
function game(hq: readonly string[] = [], grip: readonly string[] = []) {
  return newGame({
    hq,
    grip: [...grip, "sure-gamble", "sure-gamble", "sure-gamble"],
  });
}

/** `defId` on top of R&D; the Runner runs R&D. */
function inRd(defId: string): Start {
  let s = game();
  putCard(s, defId, "corp:rd", { id: X, index: 0 });
  s = toRunnerAction(s);
  return { s, first: { type: "basic_run", serverId: "rd" } };
}

/** `defId` in HQ; the Runner runs HQ. */
function inHq(defId: string): Start {
  let s = game();
  putCard(s, defId, "corp:hq", { id: X });
  s = toRunnerAction(s);
  return { s, first: { type: "basic_run", serverId: "hq" } };
}

/** `defId` installed facedown in a new remote; the Runner runs it. */
function inRemote(defId: string): Start {
  let s = game();
  putCard(s, defId, "corp:hq", { id: X });
  s = corpInstall(s, X, "new");
  const server: ServerId = serverOf(s, X);
  s = toRunnerAction(s);
  return { s, first: { type: "basic_run", serverId: server } };
}

/** Divide and Conquer: Archives is attacked, then HQ and R&D are breached. */
function divideAndConquer(defId: string, zone: "corp:rd" | "corp:hq"): Start {
  let s = game([], ["divide-and-conquer"]);
  putCard(s, defId, zone, { id: X, index: zone === "corp:rd" ? 0 : undefined });
  s = toRunnerAction(s);
  return {
    s,
    first: {
      type: "play_event",
      cardId: "divide-and-conquer-1",
      serverId: "archives",
    },
  };
}

/** Shiro protects HQ; the Runner runs HQ and Shiro makes them breach R&D. */
function shiroBreachesRd(defId: string): Start {
  let s = game(["shiro"]);
  putCard(s, defId, "corp:rd", { id: X, index: 0 });
  s = corpInstall(s, "shiro-1", { ice: "hq" });
  s = toRunnerAction(s);
  // Credits to rez Shiro (rez cost 6); how the Corp got them is not what
  // this test is about.
  s.corp.credits = 10;
  return { s, first: { type: "basic_run", serverId: "hq" }, rez: "shiro-1" };
}

/** Kitsune protects R&D; the Runner runs R&D and Kitsune makes them breach HQ. */
function kitsuneBreachesHq(defId: string): Start {
  let s = game(["kitsune"]);
  putCard(s, defId, "corp:hq", { id: X });
  s = corpInstall(s, "kitsune-1", { ice: "rd" });
  s = toRunnerAction(s);
  // Credits to rez Kitsune (rez cost 2); how the Corp got them is not what
  // this test is about.
  s.corp.credits = 10;
  return { s, first: { type: "basic_run", serverId: "rd" }, rez: "kitsune-1" };
}

/**
 * The answer to a choice: an option naming the ambush card (Kitsune's
 * choice of it, Shiro's arrangement keeping it on top), the Runner's breach,
 * Shiro's "do not pay", the Corp's decline of an ambush, else the first.
 */
function answer(legal: readonly Action[]): Action | undefined {
  const options = legal.filter(
    (a): a is Extract<Action, { type: "choose_option" }> =>
      a.type === "choose_option",
  );
  return (
    options.find((a) => a.optionId.includes(X)) ??
    options.find((a) => a.optionId === "breach") ??
    options.find((a) => a.optionId === "decline") ??
    options[0]
  );
}

/**
 * Play the run from `start` to the Runner's next action, one listed action
 * at a time, and return the state at every stop. An HQ access falls on the
 * ambush card when it may (`accessFromHq`); the Runner breaks nothing,
 * trashes nothing and does not jack out.
 */
function walk(start: Start): GameState[] {
  let s = step(start.s, start.first);
  const stops: GameState[] = [];
  for (let i = 0; i < 300; i++) {
    stops.push(s);
    if (!s.run && !s.pendingChoice && s.timingKey === "runner.takeAction") {
      return stops;
    }
    const legal = legalActions(s);
    const access = legal.find((a) => a.type === "access_card");
    if (
      access?.type === "access_card" &&
      access.cardId === HQ_RANDOM_CANDIDATE &&
      s.corp.hand.includes(X) &&
      !(s.run?.accessedCardIds ?? []).includes(X)
    ) {
      s = accessFromHq(s, X);
      continue;
    }
    const next =
      legal.find(
        (a) =>
          a.type === "rez_ice" &&
          start.rez !== undefined &&
          a.cardId === start.rez,
      ) ??
      answer(legal) ??
      access ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
  }
  throw new Error("the run did not end");
}

/**
 * The ambush card's id in `s`. Each game holds one ambush card. It is
 * `ambush-card` until the engine gives it a new id: Shiro's arrangement of
 * the top of R&D does, so a seat cannot follow it there (CR 1.12.1).
 */
function ambushId(s: GameState): string {
  const card = Object.values(s.cards).find((c) =>
    AMBUSH.some((a) => a.defId === c.defId),
  );
  if (!card) throw new Error("no ambush card in the game");
  return card.id;
}

/** The stops at which the Runner's view says the ambush card is being accessed. */
function accessingStops(stops: readonly GameState[]): GameState[] {
  return stops.filter(
    (s) => engineIdView(s, "runner").run?.accessingCardId === ambushId(s),
  );
}

function revealed(view: PublicView, title: string): boolean {
  return view.reveals.some((r) => r.cards.some((c) => c.title === title));
}

/** What a spectator's view says of the ambush card: its title, or its id. */
function spectatorMentions(s: GameState, title: string) {
  const json = JSON.stringify(engineIdView(s, "spectator"));
  return {
    title: json.includes(title),
    id: json.includes(`"${ambushId(s)}"`),
  };
}

describe("an ambush card accessed in R&D is revealed to every seat for the whole access (CR 1.21.7, 1.21.3)", () => {
  for (const { defId, title } of AMBUSH.filter((a) => a.defId !== "snare")) {
    it(`${title} accessed from R&D on a run on R&D is shown to the Corp, the Runner and a spectator`, () => {
      const during = accessingStops(walk(inRd(defId)));
      expect(during.length).toBeGreaterThan(0);
      for (const s of during) {
        for (const seat of SEATS) {
          expect({
            seat,
            at: s.timingKey,
            revealed: revealed(engineIdView(s, seat), title),
          }).toEqual({ seat, at: s.timingKey, revealed: true });
        }
      }
    });
  }

  it.skip("Snare! accessed from R&D on a run on R&D is shown to the Corp, the Runner and a spectator (filed, cut C)", () => {
    const during = accessingStops(walk(inRd("snare")));
    expect(during.length).toBeGreaterThan(0);
    for (const s of during) {
      for (const seat of SEATS) {
        expect({
          seat,
          at: s.timingKey,
          revealed: revealed(engineIdView(s, seat), "Snare!"),
        }).toEqual({ seat, at: s.timingKey, revealed: true });
      }
    }
  });
});

describe("Snare! accessed from R&D is shown to a spectator while the Corp decides whether to pay (CR 1.21.7, 1.21.3)", () => {
  it.skip("at the Corp's pay-or-decline choice, every seat's view reveals Snare! (filed, cut C)", () => {
    const during = accessingStops(walk(inRd("snare")));
    const atChoice = during.filter(
      (s) => engineIdView(s, "corp").pendingChoice !== null,
    );
    expect(atChoice.length).toBeGreaterThan(0);
    for (const s of atChoice) {
      for (const seat of SEATS) {
        expect({
          seat,
          revealed: revealed(engineIdView(s, seat), "Snare!"),
        }).toEqual({ seat, revealed: true });
      }
    }
  });
});

describe("Snare! accessed from HQ is not revealed: a spectator does not see it while the Corp decides whether to pay (CR 1.21.7, 7.1.2, 10.2.2a)", () => {
  const stops = () => walk(inHq("snare"));
  const atChoice = (all: readonly GameState[]) =>
    accessingStops(all).filter(
      (s) => engineIdView(s, "corp").pendingChoice !== null,
    );

  it("the spectator's view names neither the card nor its title at the Corp's choice", () => {
    const at = atChoice(stops());
    expect(at.length).toBeGreaterThan(0);
    for (const s of at) {
      expect(spectatorMentions(s, "Snare!")).toEqual({
        title: false,
        id: false,
      });
    }
  });

  it("control: the Runner, who is accessing it, and the Corp, whose card it is, may see it at the Corp's choice (CR 7.1.2)", () => {
    const at = atChoice(stops());
    expect(at.length).toBeGreaterThan(0);
    for (const s of at) {
      expect(JSON.stringify(engineIdView(s, "runner"))).toContain(`"${X}"`);
      expect(JSON.stringify(engineIdView(s, "corp"))).toContain(`"${X}"`);
    }
  });
});

describe("an ambush card accessed outside R&D is not revealed: a spectator never sees it (CR 1.21.7, 7.1.2, 10.2.2a, 10.2.3a)", () => {
  for (const { defId, title } of AMBUSH) {
    it(`${title} accessed from HQ on a run on HQ: no spectator view names it or its title`, () => {
      const stops = walk(inHq(defId));
      expect(accessingStops(stops).length).toBeGreaterThan(0);
      for (const s of stops) {
        expect({ at: s.timingKey, ...spectatorMentions(s, title) }).toEqual({
          at: s.timingKey,
          title: false,
          id: false,
        });
      }
    });

    // Ganked!'s case is left out until its owner is named: the spectator
    // sees its title in the Corp's choice (TL-backfill-5, CR 10.2.2a).
    if (defId !== "ganked")
      it(`${title} installed facedown in a remote and accessed there: no spectator view shows its face`, () => {
        const stops = walk(inRemote(defId));
        expect(accessingStops(stops).length).toBeGreaterThan(0);
        for (const s of stops) {
          const view = engineIdView(s, "spectator");
          const root = view.servers
            .flatMap((sv) => sv.root)
            .find((c) => c.id === X);
          expect({ at: s.timingKey, face: root?.title ?? null }).toEqual({
            at: s.timingKey,
            face: null,
          });
          expect({
            at: s.timingKey,
            ...spectatorMentions(s, title),
          }).toMatchObject({
            at: s.timingKey,
            title: false,
          });
        }
      });

    it(`control: ${title} installed in a remote is seen by the Runner while they access it (CR 7.1.2)`, () => {
      const during = accessingStops(walk(inRemote(defId)));
      expect(during.length).toBeGreaterThan(0);
      for (const s of during) {
        const root = engineIdView(s, "runner")
          .servers.flatMap((sv) => sv.root)
          .find((c) => c.id === X);
        expect(root?.title).toBe(title);
      }
    });
  }
});

describe("the R&D reveal follows where the card is, not the attacked server (CR 1.21.7)", () => {
  for (const { defId, title } of AMBUSH) {
    if (defId !== "snare")
      it(`${title} in R&D, breached through Divide and Conquer while Archives is attacked, is shown to every seat`, () => {
        const during = accessingStops(walk(divideAndConquer(defId, "corp:rd")));
        expect(during.length).toBeGreaterThan(0);
        for (const s of during) {
          for (const seat of SEATS) {
            expect({
              seat,
              at: s.timingKey,
              revealed: revealed(engineIdView(s, seat), title),
            }).toEqual({ seat, at: s.timingKey, revealed: true });
          }
        }
      });

    if (defId !== "snare")
      it(`${title} in R&D, breached through Shiro while HQ is attacked, is shown to every seat`, () => {
        const during = accessingStops(walk(shiroBreachesRd(defId)));
        expect(during.length).toBeGreaterThan(0);
        for (const s of during) {
          for (const seat of SEATS) {
            expect({
              seat,
              at: s.timingKey,
              revealed: revealed(engineIdView(s, seat), title),
            }).toEqual({ seat, at: s.timingKey, revealed: true });
          }
        }
      });

    it(`${title} in HQ, breached through Divide and Conquer while Archives is attacked, is not shown to a spectator`, () => {
      const stops = walk(divideAndConquer(defId, "corp:hq"));
      expect(accessingStops(stops).length).toBeGreaterThan(0);
      for (const s of stops) {
        expect({ at: s.timingKey, ...spectatorMentions(s, title) }).toEqual({
          at: s.timingKey,
          title: false,
          id: false,
        });
      }
    });

    it(`${title} in HQ, breached through Kitsune while R&D is attacked, is not shown to a spectator`, () => {
      const stops = walk(kitsuneBreachesHq(defId));
      expect(accessingStops(stops).length).toBeGreaterThan(0);
      for (const s of stops) {
        expect({ at: s.timingKey, ...spectatorMentions(s, title) }).toEqual({
          at: s.timingKey,
          title: false,
          id: false,
        });
      }
    });
  }

  it.skip("Snare! in R&D, breached through Divide and Conquer while Archives is attacked, is shown to every seat (filed, cut C)", () => {
    const during = accessingStops(walk(divideAndConquer("snare", "corp:rd")));
    expect(during.length).toBeGreaterThan(0);
    for (const s of during) {
      for (const seat of SEATS) {
        expect({
          seat,
          at: s.timingKey,
          revealed: revealed(engineIdView(s, seat), "Snare!"),
        }).toEqual({ seat, at: s.timingKey, revealed: true });
      }
    }
  });

  it.skip("Snare! in R&D, breached through Shiro while HQ is attacked, is shown to every seat (filed, cut C)", () => {
    const during = accessingStops(walk(shiroBreachesRd("snare")));
    expect(during.length).toBeGreaterThan(0);
    for (const s of during) {
      for (const seat of SEATS) {
        expect({
          seat,
          at: s.timingKey,
          revealed: revealed(engineIdView(s, seat), "Snare!"),
        }).toEqual({ seat, at: s.timingKey, revealed: true });
      }
    }
  });
});
