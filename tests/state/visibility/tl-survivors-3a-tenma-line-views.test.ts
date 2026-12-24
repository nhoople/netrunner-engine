/**
 * What each seat sees while the Corp picks 2 installed ice for Tenma Line.
 *
 * Tenma Line (asset, printed): "[click]: Swap 2 pieces of installed ice."
 * The Corp makes both picks (CR 1.14.5).
 *
 * - CR 10.2.2a: hidden information "includes facedown cards in play".
 *   CR 10.2.2b: "A player cannot learn hidden information without the aid of
 *   a game effect, rule, or another player verbally communicating the
 *   information." The Corp may look at its own (CR 1.21.2, 1.21.2a).
 * - CR 8.8.2: "A card can only ever be swapped into a location it is
 *   normally allowed to occupy." Awakening Center (upgrade): "You can
 *   install bioroid ice onto this upgrade at no install cost." So how many
 *   ice the Corp may pick depends on which facedown ice are bioroid, and the
 *   Runner and a spectator may not see that number.
 * - CR 10.2.3a: with every ice rezzed, the options are open information.
 * - CR 8.8.1, 8.8.3: the two ice exchange locations and stay installed.
 *
 * Every game is set up by legal moves (tests/helpers/game.ts). The games of
 * a comparison differ only in which cards the facedown ice are.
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
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const OTHERS: readonly Viewer[] = ["runner", "spectator"];
const TENMA = "tenma-line-1";
const WALL = "ice-wall-1";
const HOSTED = "hosted-ice";
const A = "ice-a";
const B = "ice-b";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/** Use Tenma Line's ability from the Corp's action. */
const useTenma = (s: GameState) =>
  step(s, {
    type: "use_paid_ability",
    cardId: TENMA,
    abilityId: "tenma-swap",
  });

/** Pick the ice `cardId` in the open choice. */
function pick(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId}: ${s.pendingChoice?.options.map((o) => o.id).join(", ")}`,
    );
  }
  return step(s, { type: "choose_option", optionId: option.id });
}

/** The ids in `cardIds` named by the options `viewer` sees. */
function offered(
  s: GameState,
  viewer: Viewer,
  cardIds: readonly string[],
): string[] {
  const options = engineIdView(s, viewer).pendingChoice?.options ?? [];
  return anyOrder(cardIds.filter((c) => options.some((o) => o.id.includes(c))));
}

/** The facedown ice of one game, by definition id. */
interface Facedown {
  name: string;
  hosted: string;
  a: string;
  /** Absent: the game has no third facedown ice. */
  b?: string;
}

/**
 * The Corp's second turn. Tenma Line is rezzed in a remote; Awakening Center
 * is rezzed in the root of HQ, hosting `hosted-ice`; Ice Wall protects R&D,
 * rezzed on the Runner's run there; `ice-a` protects Archives and `ice-b`,
 * if any, Tenma Line's remote. Those three are facedown.
 */
function board(ice: Facedown): GameState {
  let s = newGame({ hq: ["tenma-line", "awakening-center", "ice-wall"] });
  putCard(s, ice.hosted, "corp:hq", { id: HOSTED });
  putCard(s, ice.a, "corp:hq", { id: A });
  if (ice.b) putCard(s, ice.b, "corp:hq", { id: B });
  // Clicks and credits to build the board in one turn: how the Corp came by
  // them is not what the test is about.
  s.corp.clicks = 12;
  s.corp.credits = 40;
  s = rez(corpInstall(s, TENMA, "new"), TENMA);
  s = rez(
    corpInstall(s, "awakening-center-1", { root: "hq" }),
    "awakening-center-1",
  );
  s = act(s, {
    type: "basic_install",
    cardId: HOSTED,
    destination: { kind: "host_upgrade", hostId: "awakening-center-1" },
  });
  s = corpInstall(s, WALL, { ice: "rd" });
  s = corpInstall(s, A, { ice: "archives" });
  if (ice.b) s = corpInstall(s, B, { ice: serverOf(s, TENMA) });
  s = passRun(startRun(s, "rd", "encounter_ice", 0, { rez: [WALL] }));
  s = toCorpAction(s);
  for (const id of facedownIds(ice)) expect(s.cards[id]?.rezzed).toBe(false);
  expect(s.cards[WALL]?.rezzed).toBe(true);
  return s;
}

const facedownIds = (ice: Facedown) => (ice.b ? [HOSTED, A, B] : [HOSTED, A]);

interface Walk {
  name: string;
  views: Map<Viewer, PublicView[]>;
  end: GameState;
}

/**
 * Use Tenma Line, pick `picks` in turn, and play on passively to the
 * Runner's next action, recording the Runner's and the spectator's view
 * at every stop on the way, the first and the last included.
 */
function walk(ice: Facedown, picks: readonly string[]): Walk {
  let s = board(ice);
  const views = new Map<Viewer, PublicView[]>(OTHERS.map((v) => [v, []]));
  const record = () => {
    for (const v of OTHERS) views.get(v)!.push(getPublicView(s, v));
  };
  record();
  s = useTenma(s);
  const left = [...picks];
  for (let i = 0; i < 100; i++) {
    record();
    if (s.timingKey === "runner.takeAction" && !s.pendingChoice) {
      return { name: ice.name, views, end: s };
    }
    if (s.pendingChoice) {
      const next = left.shift();
      if (!next) throw new Error(`a third choice opened at ${s.timingKey}`);
      s = pick(s, next);
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error(`the Runner's action was not reached (at ${s.timingKey})`);
}

/** The views of every walk equal the first walk's, for each viewer. */
function expectSameViews(walks: readonly Walk[]) {
  const [first, ...rest] = walks;
  const stops = (views: readonly PublicView[]) =>
    views.map(
      (v) =>
        `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"}, options ${v.pendingChoice?.options.length ?? "-"}`,
    );
  for (const viewer of OTHERS) {
    const base = first!.views.get(viewer)!;
    for (const w of rest) {
      const views = w.views.get(viewer)!;
      const what = `${viewer}, ${w.name} vs ${first!.name}`;
      expect(stops(views), `the stops: ${what}`).toEqual(stops(base));
      expect(views, `the views: ${what}`).toEqual(base);
    }
  }
}

/** No recorded view holds the title or definition of a facedown ice. */
function expectNoFacedownNames(w: Walk, ice: Facedown) {
  for (const viewer of OTHERS) {
    const text = JSON.stringify(w.views.get(viewer));
    for (const id of facedownIds(ice)) {
      const { title, defId } = w.end.cards[id]!;
      expect(text, `${viewer}: ${title}, ${w.name}`).not.toContain(title);
      expect(text, `${viewer}: ${defId}, ${w.name}`).not.toContain(defId);
    }
  }
}

const NO_OTHER: Facedown = {
  name: "no other bioroid",
  hosted: "eli-1-0",
  a: "enigma",
  b: "wall-of-static",
};
const A_BIOROID: Facedown = {
  name: "ice-a a bioroid",
  hosted: "eli-1-0",
  a: "viktor-1-0",
  b: "enigma",
};
const BOTH_BIOROID: Facedown = {
  name: "ice-a and ice-b bioroids",
  hosted: "eli-1-0",
  a: "viktor-1-0",
  b: "ichi-1-0",
};
const OTHER_HOSTED: Facedown = {
  name: "another bioroid hosted",
  hosted: "heimdall-1-0",
  a: "ichi-1-0",
  b: "quandary",
};

describe("Tenma Line: the Runner and a spectator see the same game whatever the facedown ice are (CR 10.2.2a, 10.2.2b, 8.8.2)", () => {
  const ALL = [HOSTED, A, B, WALL];

  it("control: the Corp's own view shows its options, and how many it has depends on which facedown ice are bioroid (CR 1.21.2a, 8.8.2)", () => {
    const none = useTenma(board(NO_OTHER));
    const one = useTenma(board(A_BIOROID));
    expect(offered(none, "corp", ALL)).toEqual(anyOrder([A, B, WALL]));
    expect(offered(one, "corp", ALL)).toEqual(anyOrder(ALL));
    expect(offered(pick(none, A), "corp", ALL)).toEqual(anyOrder([B, WALL]));
    expect(offered(pick(one, A), "corp", ALL)).toEqual(
      anyOrder([HOSTED, B, WALL]),
    );
    const labels = getPublicView(one, "corp").pendingChoice!.options.map(
      (o) => o.label,
    );
    for (const title of ["Eli 1.0", "Viktor 1.0", "Enigma", "Ice Wall"]) {
      expect(
        labels.filter((l) => l.includes(title)),
        title,
      ).toHaveLength(1);
    }
  });

  it("neither view ever holds the title or definition of a facedown ice", () => {
    for (const g of [NO_OTHER, A_BIOROID, BOTH_BIOROID, OTHER_HOSTED]) {
      expectNoFacedownNames(walk(g, [A, B]), g);
    }
    expectNoFacedownNames(walk(A_BIOROID, [HOSTED, A]), A_BIOROID);
  });

  it("control: same views when the facedown ice differ but the Corp has as many options at each pick", () => {
    expectSameViews(
      [A_BIOROID, BOTH_BIOROID, OTHER_HOSTED].map((g) => walk(g, [WALL, B])),
    );
  });

  // The Corp's option count is shown, and it follows which facedown ice are
  // bioroid: the fix hides the count (`optionCountHidden`), as other choices do.
  it.skip.each([
    { what: "two facedown ice", picks: [A, B] },
    { what: "a facedown ice, then the rezzed Ice Wall", picks: [A, WALL] },
    { what: "the rezzed Ice Wall, then a facedown ice", picks: [WALL, B] },
  ])(
    "same views at both picks and after the swap, however many swaps are legal: $what (filed, cut C, CR 10.2.2a, 10.2.2b)",
    ({ picks }) => {
      const games = [NO_OTHER, A_BIOROID, BOTH_BIOROID, OTHER_HOSTED];
      const walks = games.map((g) => walk(g, picks));
      expectSameViews(walks);
      // The swap happened: each picked ice is where the other was.
      const start = board(games[0]!);
      for (const w of walks) {
        expect(w.end.cards[picks[0]!]?.zone).toBe(start.cards[picks[1]!]?.zone);
        expect(w.end.cards[picks[1]!]?.zone).toBe(start.cards[picks[0]!]?.zone);
      }
    },
  );

  it.skip("same views when the hosted ice trades with another facedown bioroid (filed, cut C, CR 10.2.2a, 10.2.2b)", () => {
    const games = [A_BIOROID, BOTH_BIOROID, OTHER_HOSTED];
    const walks = games.map((g) => walk(g, [HOSTED, A]));
    expectSameViews(walks);
    for (const w of walks) {
      expect(w.end.cards[A]?.hostId).toBe("awakening-center-1");
      expect(w.end.servers.archives?.ice).toEqual([HOSTED]);
    }
  });

  it.skip("same views when the second pick has one legal ice or two (filed, cut C, CR 10.2.2a, 10.2.2b)", () => {
    const games: Facedown[] = [
      { name: "one legal", hosted: "eli-1-0", a: "enigma" },
      { name: "two legal", hosted: "eli-1-0", a: "viktor-1-0" },
    ];
    expect(
      games.map((g) => offered(pick(useTenma(board(g)), A), "corp", ALL)),
      "the Corp's second picks",
    ).toEqual([[WALL], anyOrder([HOSTED, WALL])]);
    const walks = games.map((g) => walk(g, [A, WALL]));
    expectSameViews(walks);
  });
});

describe("Tenma Line: with every ice rezzed, the Runner and a spectator see the options the Corp has (CR 10.2.3a)", () => {
  /** Ice Wall on HQ, Wall of Static on R&D, Enigma on Archives, all rezzed. */
  function allRezzed(): GameState {
    let s = newGame({
      hq: ["tenma-line", "ice-wall", "wall-of-static", "enigma"],
    });
    // Enough to build and rez the board: not what the test is about.
    s.corp.clicks = 12;
    s.corp.credits = 40;
    s = rez(corpInstall(s, TENMA, "new"), TENMA);
    s = corpInstall(s, WALL, { ice: "hq" });
    s = corpInstall(s, "wall-of-static-1", { ice: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: [WALL] }));
    s = passRun(
      startRun(s, "rd", "encounter_ice", 0, { rez: ["wall-of-static-1"] }),
    );
    s = passRun(
      startRun(s, "archives", "encounter_ice", 0, { rez: ["enigma-1"] }),
    );
    return toCorpAction(s);
  }
  const ICE = [WALL, "wall-of-static-1", "enigma-1"];

  /** Each option as `viewer` sees it: its id and its label. */
  const shown = (s: GameState, viewer: Viewer) =>
    engineIdView(s, viewer).pendingChoice?.options.map(({ id, label }) => ({
      id,
      label,
    }));

  it("both picks name the same ice to all three", () => {
    const start = allRezzed();
    for (const id of ICE) expect(start.cards[id]?.rezzed, id).toBe(true);
    const first = useTenma(start);
    const second = pick(first, "wall-of-static-1");
    for (const [s, ice] of [
      [first, ICE],
      [second, [WALL, "enigma-1"]],
    ] as const) {
      expect(offered(s, "corp", ICE)).toEqual(anyOrder(ice));
      for (const viewer of OTHERS) {
        expect(offered(s, viewer, ICE), viewer).toEqual(anyOrder(ice));
        expect(shown(s, viewer), viewer).toEqual(shown(s, "corp"));
        const labels = shown(s, viewer)!.map((o) => o.label);
        for (const id of ice) {
          const { title } = start.cards[id]!;
          expect(
            labels.filter((l) => l.includes(title)),
            `${viewer}: ${title}`,
          ).toHaveLength(1);
        }
      }
    }
  });
});

describe("Tenma Line: copies of the same ice are told apart by where they are (CR 10.2.3a, 8.8.1)", () => {
  /** Each Ice Wall's server and its place there, 1 the outermost. */
  const COPIES: ReadonlyArray<{ id: string; server: ServerId; place: number }> =
    [
      { id: "ice-wall-1", server: "hq", place: 1 },
      { id: "ice-wall-2", server: "rd", place: 1 },
      { id: "ice-wall-3", server: "archives", place: 2 },
      { id: "ice-wall-4", server: "archives", place: 1 },
    ];

  /**
   * Four rezzed Ice Walls where `COPIES` says (the later install is the
   * outer one, CR 3.4.2b), and a rezzed Enigma on Tenma Line's remote.
   */
  function copies(): { s: GameState; remote: ServerId } {
    let s = newGame({
      hq: ["tenma-line", "enigma", ...Array<string>(4).fill("ice-wall")],
    });
    // Enough to build and rez the board: not what the test is about.
    s.corp.clicks = 12;
    s.corp.credits = 40;
    s = rez(corpInstall(s, TENMA, "new"), TENMA);
    const remote = serverOf(s, TENMA);
    s = corpInstall(s, "enigma-1", { ice: remote });
    for (const c of COPIES) s = corpInstall(s, c.id, { ice: c.server });
    s = toRunnerAction(s);
    // Five runs in one turn, one of which meets Enigma ("The Runner loses
    // [click]"): how the Runner came by the clicks is not under test.
    s.runner.clicks = 8;
    // The inner copy on Archives is rezzed first: a rezzed outer one would
    // end the run before it.
    for (const c of COPIES) {
      s = passRun(
        startRun(s, c.server, "encounter_ice", c.place - 1, { rez: [c.id] }),
      );
    }
    s = passRun(startRun(s, remote, "encounter_ice", 0, { rez: ["enigma-1"] }));
    s = toCorpAction(s);
    expect(s.cards["enigma-1"]?.rezzed).toBe(true);
    for (const c of COPIES) {
      expect(s.cards[c.id]?.rezzed, c.id).toBe(true);
      expect(s.servers[c.server]?.ice[c.place - 1]).toBe(c.id);
    }
    return { s, remote };
  }

  /** Whether `label` places an ice at `place` on `server`, and nowhere else. */
  const places = (label: string, server: ServerId, place: number) =>
    ["hq", "rd", "archives"].every(
      (x) => new RegExp(`\\b${x}\\b`, "i").test(label) === (x === server),
    ) && label.includes(`position ${place} from the outermost`);

  const labels = (s: GameState, viewer: Viewer) =>
    (engineIdView(s, viewer).pendingChoice?.options ?? []).filter((o) =>
      o.label.includes("Ice Wall"),
    );

  it("at both picks, no two options read alike, and each copy's option says its server and position, to every seat", () => {
    const first = useTenma(copies().s);
    const second = pick(first, "ice-wall-3");
    for (const [s, there] of [
      [first, COPIES],
      [second, COPIES.filter((c) => c.id !== "ice-wall-3")],
    ] as const) {
      const all = getPublicView(s, "corp").pendingChoice!.options.map(
        (o) => o.label,
      );
      expect(new Set(all).size, all.join("; ")).toBe(all.length);
      for (const viewer of ["corp", ...OTHERS] as const) {
        const seen = labels(s, viewer);
        expect(seen, viewer).toHaveLength(there.length);
        for (const o of seen) {
          const c = there.find((x) => o.id.includes(x.id));
          expect(c, `${viewer}: ${o.id}`).toBeDefined();
          expect(
            places(o.label, c!.server, c!.place),
            `${viewer}: "${o.label}" for ${c!.id}`,
          ).toBe(true);
        }
      }
    }
  });

  it.each(COPIES)(
    "picking the copy the label places on $server, position $place, moves that copy and no other",
    ({ id, server, place }) => {
      const { s, remote } = copies();
      const iceOf = (x: GameState) =>
        Object.fromEntries(
          Object.values(x.servers).map((v) => [v.id, [...v.ice]]),
        );
      const expected = iceOf(s);
      expected[server]![place - 1] = "enigma-1";
      expected[remote] = [id];
      const first = useTenma(s);
      const option = labels(first, "corp").filter((o) =>
        places(o.label, server, place),
      );
      expect(option).toHaveLength(1);
      const end = pick(
        step(first, { type: "choose_option", optionId: option[0]!.id }),
        "enigma-1",
      );
      expect(iceOf(end)).toEqual(expected);
    },
  );

  it("two copies protecting Archives trade positions with each other", () => {
    const { s } = copies();
    expect(s.servers.archives?.ice).toEqual(["ice-wall-4", "ice-wall-3"]);
    const end = pick(pick(useTenma(s), "ice-wall-4"), "ice-wall-3");
    expect(end.servers.archives?.ice).toEqual(["ice-wall-3", "ice-wall-4"]);
    expect(end.servers.hq?.ice).toEqual(["ice-wall-1"]);
    expect(end.servers.rd?.ice).toEqual(["ice-wall-2"]);
  });
});
