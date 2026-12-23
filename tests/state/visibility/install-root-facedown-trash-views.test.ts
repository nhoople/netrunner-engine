/**
 * Installing an asset in a remote server whose root holds a facedown Corp
 * card does not tell the Runner or a spectator what that card is.
 *
 * CR 8.5.6a: "When installing an agenda or asset in the root of a remote
 * server ... the Corp may first trash any number of other cards already
 * installed in the root of that server. If the card to be installed is an
 * asset or agenda, the Corp must trash any other asset or agenda from that
 * server." CR 8.5.16c puts that trash among the steps of the install.
 * So a facedown asset or agenda there must go, and a facedown non-region
 * upgrade may stay. Facedown cards are hidden information (CR 10.2.2a),
 * which the Runner may not learn without a game effect or rule
 * (CR 10.2.2b): how the install goes (any choice, its options, where the
 * cards are) must look the same to them whichever card is facedown.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). The two games
 * of a comparison differ only in the definition of one HQ card, given the
 * same id (`hidden-card`) in both, which the Corp installs facedown.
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
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  rez,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { must } from "../../rulings/rulings-helpers.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
const NEW_ASSET = "new-asset";

// PAD Campaign: an asset. Hostile Takeover: an agenda. Caprice Nisei: an
// upgrade (clone, psi), not a region.
const ASSET = "pad-campaign";
const AGENDA = "hostile-takeover";
const UPGRADE = "caprice-nisei";

/**
 * The Corp's first turn: `hiddenDef` (as `hidden-card`) installed facedown
 * in a new remote, rezzed when `rezzed`, and PAD Campaign (`new-asset`) in
 * HQ, at the point where the Corp may take its next action.
 */
function build(hiddenDef: string, rezzed = false): GameState {
  let s = newGame();
  putCard(s, hiddenDef, "corp:hq", { id: HIDDEN });
  putCard(s, ASSET, "corp:hq", { id: NEW_ASSET });
  s = corpInstall(s, HIDDEN, "new");
  if (rezzed) s = rez(s, HIDDEN);
  return s;
}

/**
 * Install `new-asset` in the root of the remote that holds `hidden-card`,
 * by the install the engine lists for that root (with or without the
 * offer to trash first), and have the Corp trash `hidden-card` at each
 * choice that offers it. Returns the state before the install and after
 * each step.
 */
function installTrashingHidden(s: GameState): GameState[] {
  const server = serverOf(s, HIDDEN);
  const steps: GameState[] = [];
  s = toCorpAction(s);
  steps.push(s);
  const install = legalActions(s).find(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === NEW_ASSET &&
      a.destination.kind === "remote_root" &&
      a.destination.serverId === server,
  );
  if (!install) throw new Error(`no install of ${NEW_ASSET} in ${server}`);
  s = must(s, install);
  steps.push(s);
  for (let i = 0; i < 5 && s.pendingChoice?.chooser === "corp"; i++) {
    const option = s.pendingChoice.options.find((o) => o.id.includes(HIDDEN));
    if (!option) break;
    s = must(s, { type: "choose_option", optionId: option.id });
    steps.push(s);
  }
  return steps;
}

const viewsOf = (steps: GameState[], viewer: Viewer) =>
  steps.map((s) => getPublicView(s, viewer));

describe("Corp install into a root holding a facedown card (CR 8.5.6a, 8.5.16c, 10.2.2a, 10.2.2b)", () => {
  for (const viewer of ["runner", "spectator"] as const) {
    it(`the ${viewer} sees every step of the install the same whether the facedown card is an asset or a non-region upgrade (CR 8.5.6a, 10.2.2b)`, () => {
      const withAsset = installTrashingHidden(build(ASSET));
      const withUpgrade = installTrashingHidden(build(UPGRADE));
      expect(withAsset.length).toBe(withUpgrade.length);
      expect(viewsOf(withAsset, viewer)).toEqual(viewsOf(withUpgrade, viewer));
    });

    it(`the ${viewer} sees every step of the install the same whether the facedown card is an agenda or a non-region upgrade (CR 8.5.6a, 10.2.2b)`, () => {
      const withAgenda = installTrashingHidden(build(AGENDA));
      const withUpgrade = installTrashingHidden(build(UPGRADE));
      expect(withAgenda.length).toBe(withUpgrade.length);
      expect(viewsOf(withAgenda, viewer)).toEqual(viewsOf(withUpgrade, viewer));
    });
  }

  it("control: the Corp may keep a facedown non-region upgrade but not a facedown asset (CR 8.5.6a)", () => {
    // The upgrade stays: corpInstall trashes nothing when the Corp may.
    let s = build(UPGRADE);
    const server = serverOf(s, HIDDEN);
    s = corpInstall(s, NEW_ASSET, { root: server });
    expect(s.pendingChoice).toBeNull();
    const kept = engineIdView(s, "corp").servers.find((x) => x.id === server);
    expect(kept?.root.map((c) => c.id)).toEqual([HIDDEN, NEW_ASSET]);

    // The asset cannot stay: stopping without trashing it is refused.
    let t = build(ASSET);
    t = corpInstall(t, NEW_ASSET, { root: server });
    expect(t.pendingChoice?.chooser).toBe("corp");
    const stop = applyAction(t, {
      type: "choose_option",
      optionId: "cost-card-done",
    });
    expect(stop.ok).toBe(false);
  });
});

describe("Corp install into a root holding a rezzed card (CR 8.5.6a)", () => {
  it("a rezzed asset in the root is trashed when the Corp installs another asset there (CR 8.5.6a)", () => {
    let s = build(ASSET, true);
    const server = serverOf(s, HIDDEN);
    const before = snapshot(s);
    const steps = installTrashingHidden(s);
    s = steps[steps.length - 1]!;
    expectStateDelta(before, s, {
      [`cards.${HIDDEN}.zone`]: {
        from: `server:${server}:root`,
        to: "corp:archives",
      },
      [`cards.${NEW_ASSET}.zone`]: {
        from: "corp:hq",
        to: `server:${server}:root`,
      },
    });
    // Nor could the Corp have kept it: stopping without trashing it is refused.
    const open = corpInstall(build(ASSET, true), NEW_ASSET, { root: server });
    expect(open.pendingChoice?.chooser).toBe("corp");
    expect(
      applyAction(open, { type: "choose_option", optionId: "cost-card-done" })
        .ok,
    ).toBe(false);
  });

  it("a rezzed non-region upgrade in the root may stay when the Corp installs an asset there (CR 8.5.6a)", () => {
    let s = build(UPGRADE, true);
    const server = serverOf(s, HIDDEN);
    s = corpInstall(s, NEW_ASSET, { root: server });
    expect(s.pendingChoice).toBeNull();
    const root = engineIdView(s, "runner").servers.find(
      (x) => x.id === server,
    )?.root;
    expect(root?.map((c) => c.id)).toEqual([HIDDEN, NEW_ASSET]);
    expect(root?.[0]?.title).toBe("Caprice Nisei");
  });

  it("control: once the card is rezzed, the Runner sees which card it is (CR 10.2.3a)", () => {
    const title = (hiddenDef: string) => {
      const s = build(hiddenDef, true);
      const server = serverOf(s, HIDDEN);
      return getPublicView(s, "runner")
        .servers.find((x) => x.id === server)
        ?.root.map((c) => c.title);
    };
    expect(title(ASSET)).toEqual(["PAD Campaign"]);
    expect(title(UPGRADE)).toEqual(["Caprice Nisei"]);
  });
});
