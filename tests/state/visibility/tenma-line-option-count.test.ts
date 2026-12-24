/**
 * How many ice the Corp may pick for a swap of 2 installed ice: hidden from
 * the Runner and a spectator only when it turns on a facedown ice.
 *
 * - CR 8.8.2: "A card can only ever be swapped into a location it is
 *   normally allowed to occupy", and with no legal exchange the effect does
 *   nothing. Awakening Center (upgrade) hosts only bioroid ice, so whether a
 *   facedown ice may trade with the ice there tells whether it is a bioroid.
 * - CR 10.2.2a, 10.2.2b: a facedown card in play is hidden information, and
 *   a player may not learn it without a game effect.
 * - CR 10.2.3a, 10.2.3b: what does not turn on a hidden card is open
 *   information, and may not be hidden.
 *
 * Tenma Line (asset): "[click]: Swap 2 pieces of installed ice." Metamorph
 * (ice) swaps "2 other installed pieces of ice". Tāo Salonga (Runner
 * identity) lets the Runner swap 2 installed ice.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
  fx,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const OTHERS: readonly Viewer[] = ["runner", "spectator"];
const CENTER = "awakening-center-1";

/** One ice of a board: its card, and whether it is rezzed. */
type Ice = { defId: string; rezzed?: boolean };

/**
 * The Corp's action with Tenma Line rezzed, `hosted` (if any) on a rezzed
 * Awakening Center in the root of HQ, and `rd` and `archives` protecting
 * those servers. Each ice has the id of its place.
 */
function board(ice: { hosted?: Ice; rd?: Ice; archives?: Ice }): GameState {
  let s = newGame({ hq: ["tenma-line", "awakening-center"] });
  for (const [id, one] of Object.entries(ice)) {
    putCard(s, one.defId, "corp:hq", { id });
  }
  // Clicks and credits to build the board in one turn: how the Corp came by
  // them is not what the test is about.
  s.corp.clicks = 12;
  s.corp.credits = 40;
  s = rez(corpInstall(s, "tenma-line-1", "new"), "tenma-line-1");
  s = rez(corpInstall(s, CENTER, { root: "hq" }), CENTER);
  if (ice.hosted) {
    s = act(s, {
      type: "basic_install",
      cardId: "hosted",
      destination: { kind: "host_upgrade", hostId: CENTER },
    });
  }
  if (ice.rd) s = corpInstall(s, "rd", { ice: "rd" });
  if (ice.archives) s = corpInstall(s, "archives", { ice: "archives" });
  s = toCorpAction(s);
  for (const [id, one] of Object.entries(ice)) {
    if (one.rezzed) Object.assign(s.cards[id]!, { rezzed: true, faceup: true });
  }
  return s;
}

const useTenma = (s: GameState) =>
  act(s, {
    type: "use_paid_ability",
    cardId: "tenma-line-1",
    abilityId: "tenma-swap",
  });

function choose(s: GameState, optionId: string): GameState {
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(`${optionId}: ${r.error}`);
  return r.state;
}

/** The ids of the options the chooser has. */
const ids = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);

/** How many options `viewer` counts, or "hidden". */
function counted(s: GameState, viewer: Viewer): number | "hidden" | undefined {
  const choice = getPublicView(s, viewer).pendingChoice;
  return choice?.optionCountHidden ? "hidden" : choice?.options.length;
}

const eli: Ice = { defId: "eli-1-0" };
const viktor: Ice = { defId: "viktor-1-0" };
const enigma: Ice = { defId: "enigma" };
const up = (ice: Ice): Ice => ({ ...ice, rezzed: true });

describe("the count is hidden when it turns on a facedown ice (CR 8.8.2, 10.2.2a, 10.2.2b)", () => {
  it("with no legal swap, the Runner and a spectator see the choice they see with one", () => {
    const none = useTenma(board({ hosted: eli, rd: enigma }));
    const one = useTenma(board({ hosted: eli, rd: viktor }));
    expect(ids(one)).toEqual(["tenma:rd", "tenma:hosted"]);
    expect(none.pendingChoice?.options.map((o) => o.label)).toEqual([
      "No legal swap",
    ]);
    for (const viewer of OTHERS) {
      expect(counted(one, viewer)).toBe("hidden");
      expect(getPublicView(none, viewer)).toEqual(getPublicView(one, viewer));
    }
  });

  it("with no legal swap, answering the choice moves no ice", () => {
    const s = useTenma(board({ hosted: eli, rd: enigma }));
    const after = choose(s, ids(s)![0]!);
    expect(after.pendingChoice).toBeFalsy();
    expect(after.servers.rd?.ice).toEqual(["rd"]);
    expect(after.cards.hosted?.hostId).toBe(CENTER);
  });

  it("a rezzed ice on Awakening Center: the count turns on the one facedown ice", () => {
    const none = useTenma(board({ hosted: up(eli), rd: enigma }));
    const one = useTenma(board({ hosted: up(eli), rd: viktor }));
    for (const viewer of OTHERS) {
      expect(counted(one, viewer)).toBe("hidden");
      expect(getPublicView(none, viewer)).toEqual(getPublicView(one, viewer));
    }
  });

  it("Metamorph's swap of 2 other ice hides it too", () => {
    const open = (rd: Ice) => {
      const s = board({ hosted: eli, rd, archives: up(enigma) });
      const r = evalEffect(
        { state: s, sourceId: "archives" },
        fx.do({ kind: "may_swap_two_installed_ice", otherThanSource: true }),
      );
      expect(r.ok).toBe(true);
      return s;
    };
    expect(ids(open(viktor))).toEqual(["tenma:rd", "tenma:hosted"]);
    for (const viewer of OTHERS) {
      expect(counted(open(viktor), viewer)).toBe("hidden");
      expect(getPublicView(open(enigma), viewer)).toEqual(
        getPublicView(open(viktor), viewer),
      );
    }
  });
});

describe("the second pick, when a facedown ice may decide it (CR 10.2.2a, 10.2.3b)", () => {
  it("only 2 ice to swap: the one pick left is counted", () => {
    const s = useTenma(board({ hosted: eli, rd: viktor }));
    for (const first of ["tenma:hosted", "tenma:rd"]) {
      const second = choose(s, first);
      expect(ids(second)).toHaveLength(1);
      for (const viewer of OTHERS) expect(counted(second, viewer)).toBe(1);
    }
  });

  it("4 ice: a count of 1 is hidden, since it would tell that the hosted ice was picked and the facedown one is a bioroid", () => {
    const s = board({ hosted: eli, rd: viktor, archives: up(enigma) });
    putCard(s, "ice-wall", "corp:hq", { id: "extra" });
    const four = corpInstall(s, "extra", { ice: "hq" });
    Object.assign(four.cards.extra!, { rezzed: true, faceup: true });
    const first = useTenma(toCorpAction(four));
    const fromHosted = choose(first, "tenma:hosted");
    expect(ids(fromHosted)).toEqual(["tenma:rd"]);
    const fromFacedown = choose(first, "tenma:rd");
    expect(ids(fromFacedown)).toHaveLength(3);
    for (const viewer of OTHERS) {
      expect(counted(fromHosted, viewer)).toBe("hidden");
      expect(getPublicView(fromHosted, viewer).pendingChoice).toEqual(
        getPublicView(fromFacedown, viewer).pendingChoice,
      );
    }
  });
});

describe("the count stays visible when no facedown ice decides it (CR 10.2.3a, 10.2.3b)", () => {
  it("an ice on each of two Awakening Centers, both facedown: only bioroids can be there, so 2 picks, then 1", () => {
    let s = newGame({
      hq: ["tenma-line", "awakening-center", "awakening-center"],
    });
    putCard(s, "eli-1-0", "corp:hq", { id: "hosted" });
    putCard(s, "viktor-1-0", "corp:hq", { id: "hosted-2" });
    // Clicks and credits to build the board in one turn, as above.
    s.corp.clicks = 12;
    s.corp.credits = 40;
    s = rez(corpInstall(s, "tenma-line-1", "new"), "tenma-line-1");
    for (const [center, root, cardId] of [
      [CENTER, "hq", "hosted"],
      ["awakening-center-2", "rd", "hosted-2"],
    ] as const) {
      s = rez(corpInstall(s, center, { root }), center);
      s = act(s, {
        type: "basic_install",
        cardId,
        destination: { kind: "host_upgrade", hostId: center },
      });
    }
    s = useTenma(toCorpAction(s));
    const second = choose(s, "tenma:hosted");
    for (const viewer of OTHERS) {
      expect(counted(s, viewer)).toBe(2);
      expect(counted(second, viewer)).toBe(1);
    }
    const end = choose(second, "tenma:hosted-2");
    expect(end.cards.hosted?.hostId).toBe("awakening-center-2");
    expect(end.cards["hosted-2"]?.hostId).toBe(CENTER);
  });

  it("facedown ice in two servers, none on Awakening Center: 2 picks, then 1", () => {
    const s = useTenma(board({ rd: viktor, archives: enigma }));
    const second = choose(s, "tenma:rd");
    for (const viewer of OTHERS) {
      expect(counted(s, viewer)).toBe(2);
      expect(counted(second, viewer)).toBe(1);
      // Which ice each option is stays hidden: it is facedown.
      const text = JSON.stringify(getPublicView(s, viewer).pendingChoice);
      expect(text).not.toMatch(/Viktor|Enigma|tenma:/);
    }
  });

  it("a rezzed bioroid may trade with the rezzed hosted ice, and the facedown ice with the bioroid: 3 picks whatever the facedown ice is", () => {
    for (const archives of [enigma, viktor]) {
      const s = useTenma(
        board({ hosted: up(eli), rd: up(viktor), archives: archives }),
      );
      for (const viewer of OTHERS) expect(counted(s, viewer)).toBe(3);
      // From the hosted ice, the facedown ice is a second pick only if it is
      // a bioroid; from the rezzed bioroid, both others always are.
      const fromHosted = choose(s, "tenma:hosted");
      const fromBioroid = choose(s, "tenma:rd");
      for (const viewer of OTHERS) {
        expect(counted(fromHosted, viewer)).toBe("hidden");
        expect(counted(fromBioroid, viewer)).toBe(2);
      }
    }
  });

  it("a rezzed ice that is no bioroid may never go to Awakening Center: 1 second pick", () => {
    const s = useTenma(
      board({ hosted: eli, rd: up(enigma), archives: viktor }),
    );
    const second = choose(s, "tenma:rd");
    expect(ids(second)).toEqual(["tenma:archives"]);
    for (const viewer of OTHERS) expect(counted(second, viewer)).toBe(1);
  });

  it("no legal swap that everyone can see: no choice opens (CR 8.8.2)", () => {
    const rezzed = useTenma(board({ hosted: eli, rd: up(enigma) }));
    expect(rezzed.pendingChoice).toBeFalsy();
    const alone = useTenma(board({ rd: viktor }));
    expect(alone.pendingChoice).toBeFalsy();
  });

  it("Tāo Salonga: the Runner picks from what they can see, so the count is open to all", () => {
    const s = board({ hosted: eli, rd: viktor, archives: enigma });
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      fx.do({
        kind: "may_swap_two_installed_ice",
        chooser: "runner",
        mayDecline: true,
      }),
    );
    expect(r.ok).toBe(true);
    expect(ids(s)).toEqual(["decline", "tenma:rd", "tenma:archives"]);
    for (const viewer of ["runner", "corp", "spectator"] as const) {
      expect(counted(s, viewer)).toBe(3);
    }
    expect(s.pendingChoice?.hiddenFromOpponent ?? false).toBe(false);
  });
});

describe("the picks are marked hidden from the other side whenever the count is, or one is facedown (CR 10.2.2a, 10.2.2b)", () => {
  const marked = (s: GameState) => s.pendingChoice?.hiddenFromOpponent ?? false;

  it("one facedown ice among rezzed ones: hidden", () => {
    const s = useTenma(board({ rd: viktor, archives: up(enigma) }));
    expect(ids(s)).toHaveLength(2);
    expect(marked(s)).toBe(true);
  });

  it("every ice rezzed: not hidden", () => {
    const s = useTenma(board({ rd: up(viktor), archives: up(enigma) }));
    expect(ids(s)).toHaveLength(2);
    expect(marked(s)).toBe(false);
  });

  it("only a rezzed pick left, its count hidden: hidden, or the mark would tell that the facedown ice is no bioroid", () => {
    const s = useTenma(
      board({ hosted: up(eli), rd: up(viktor), archives: enigma }),
    );
    const second = choose(s, "tenma:hosted");
    expect(ids(second)).toEqual(["tenma:rd"]);
    expect(counted(second, "runner")).toBe("hidden");
    expect(marked(second)).toBe(true);
  });
});
