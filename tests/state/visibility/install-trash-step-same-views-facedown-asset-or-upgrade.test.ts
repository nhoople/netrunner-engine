/**
 * The Corp's install of an asset into a remote whose root holds a facedown
 * card looks the same to the Runner and a spectator whether that facedown
 * card is an asset or an upgrade.
 *
 * CR 8.5.6a: "When installing an agenda or asset in the root of a remote
 * server, or an upgrade in the root of any server, the Corp may first trash
 * any number of other cards already installed in the root of that server.
 * If the card to be installed is an asset or agenda, the Corp must trash any
 * other asset or agenda from that server." CR 10.2.2a: hidden information
 * includes "facedown cards in play". So whether the facedown card must go
 * is hidden, and the trash step, its question and its options, must not
 * tell the Runner or a spectator. The test takes only trash choices legal
 * in both games: trash the facedown card alone, or it and the rezzed
 * upgrade beside it.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts): the Corp
 * installs the facedown card in a new remote and Ben Musashi (an upgrade)
 * beside it, rezzes Ben Musashi, then takes its install action for PAD
 * Campaign into that root. The two games differ only in the facedown card's
 * definition, given the same id in each.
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
import { corpInstall, newGame, rez, serverOf } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  installHiddenFromRunner,
  trashStepHidden,
} from "../../../src/effects/install/corpInstallTrashFirst.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const OTHERS: readonly Viewer[] = ["runner", "spectator"];

const FACEDOWN = [
  { name: "a facedown asset", defId: "pad-campaign" },
  { name: "a facedown upgrade", defId: "daruma" },
] as const;

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/**
 * The Corp's last action of its first turn: `defId` facedown in a new
 * remote, Ben Musashi rezzed beside it, PAD Campaign in HQ.
 */
function build(defId: string): GameState {
  let s = newGame({ hq: ["ben-musashi", "pad-campaign"] });
  putCard(s, defId, "corp:hq", { id: "facedown-card" });
  s = corpInstall(s, "facedown-card", "new");
  s = corpInstall(s, "ben-musashi-1", {
    root: serverOf(s, "facedown-card"),
  });
  s = rez(s, "ben-musashi-1");
  for (let i = 0; i < 10 && s.timingKey !== "corp.takeAction"; i++) {
    s = step(s, { type: "pass_window" });
  }
  if (s.timingKey !== "corp.takeAction" || s.pendingChoice) {
    throw new Error(`not at the Corp's action (${s.timingKey})`);
  }
  return s;
}

/**
 * Take the listed install of PAD Campaign into the facedown card's root,
 * asking which cards to trash first, then trash `trash` in that order and
 * stop. Records the Runner's and spectator's view at each stop until the
 * Corp's question is answered and the install is done.
 */
function install(s: GameState, trash: readonly string[]) {
  const views = new Map<Viewer, PublicView[]>(OTHERS.map((v) => [v, []]));
  const record = (g: GameState) => {
    for (const v of OTHERS) views.get(v)!.push(getPublicView(g, v));
  };
  const serverId = serverOf(s, "facedown-card");
  const listed = legalActions(s).some(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === "pad-campaign-1" &&
      a.destination.kind === "remote_root" &&
      a.destination.serverId === serverId,
  );
  if (!listed) throw new Error("the install is not listed");
  record(s);
  s = step(s, {
    type: "basic_install",
    cardId: "pad-campaign-1",
    destination: { kind: "remote_root", serverId },
    trashFirst: true,
  });
  const left = [...trash];
  for (let i = 0; i < 10 && s.pendingChoice; i++) {
    record(s);
    const ids = s.pendingChoice.options.map((o) => o.id);
    const next = left.shift();
    const pick = next
      ? ids.find((id) => id === `cost-card:${next}`)
      : ids.find((id) => id === "cost-card-done");
    if (!pick)
      throw new Error(`no option for ${next ?? "done"}: ${ids.join(", ")}`);
    s = step(s, { type: "choose_option", optionId: pick });
  }
  record(s);
  return { views, end: s };
}

describe("installing an asset over a facedown card looks the same to the Runner and a spectator whether that card is an asset or an upgrade (CR 8.5.6a, 10.2.2a)", () => {
  it("control: trashing the facedown card first, PAD Campaign is installed and the facedown card is trashed", () => {
    const start = build("daruma");
    const server = serverOf(start, "facedown-card");
    const before = snapshot(start);
    const { end } = install(start, ["facedown-card"]);
    expectStateDelta(before, end, {
      "cards.facedown-card.zone": {
        from: `server:${server}:root`,
        to: "corp:archives",
      },
      "cards.pad-campaign-1.zone": {
        from: "corp:hq",
        to: `server:${server}:root`,
      },
    });
    expect(end.cards["ben-musashi-1"]?.zone, "Ben Musashi stays").toBe(
      `server:${server}:root`,
    );
  });

  for (const trash of [
    ["facedown-card"],
    ["facedown-card", "ben-musashi-1"],
  ] as const) {
    it(`trashing ${trash.join(" and ")}: the Runner and a spectator see the same install, its trash step included, over a facedown asset or upgrade`, () => {
      const [a, b] = FACEDOWN.map((f) => install(build(f.defId), trash));
      for (const viewer of OTHERS) {
        expect(
          a!.views
            .get(viewer)!
            .some((v) => v.pendingChoice?.chooser === "corp"),
          `${viewer} sees the Corp asked which cards to trash first`,
        ).toBe(true);
        expect(
          b!.views.get(viewer)!.map((v) => v.pendingChoice),
          `${viewer}: the questions, ${FACEDOWN[1].name} vs ${FACEDOWN[0].name}`,
        ).toEqual(a!.views.get(viewer)!.map((v) => v.pendingChoice));
        expect(
          b!.views.get(viewer),
          `${viewer}: the views, ${FACEDOWN[1].name} vs ${FACEDOWN[0].name}`,
        ).toEqual(a!.views.get(viewer));
      }
    });
  }
});

describe("installing an asset the Runner can see over a facedown card keeps the trash step hidden, whether that card is an asset or an upgrade (CR 8.5.6a, 10.2.2a)", () => {
  /**
   * The board of `build(defId)`, with PAD Campaign faceup in Archives (an
   * ability that installs from Archives installs a card the Runner has seen)
   * and, when `rezzed`, the card beside Ben Musashi rezzed too.
   */
  function openAssetOver(defId: string, rezzed: boolean) {
    let s = newGame({ hq: ["ben-musashi", "pad-campaign"] });
    putCard(s, defId, "corp:hq", { id: "facedown-card" });
    s = corpInstall(s, "facedown-card", "new");
    s = corpInstall(s, "ben-musashi-1", {
      root: serverOf(s, "facedown-card"),
    });
    // Credits for the rezzes; how the Corp came by them is not what the
    // test is about.
    s.corp.credits = 10;
    s = rez(s, "ben-musashi-1");
    if (rezzed) s = rez(s, "facedown-card");
    putCard(s, "pad-campaign", "corp:archives", { id: "open-asset" });
    s.cards["open-asset"]!.faceup = true;
    const serverId = serverOf(s, "facedown-card");
    const hidden = installHiddenFromRunner(s, "open-asset");
    return {
      hidden,
      stepHidden: trashStepHidden(s, "open-asset", serverId, hidden),
    };
  }

  for (const { name, defId } of FACEDOWN) {
    it(`over ${name} beside a rezzed upgrade: the Runner sees the asset, but not which cards must go`, () => {
      const { hidden, stepHidden } = openAssetOver(defId, false);
      expect(hidden, "the asset is hidden from the Runner").toBe(false);
      expect(stepHidden, "the trash step is hidden").toBe(true);
    });
  }

  it("control: with every card in the root rezzed, the trash step shows which cards must go", () => {
    expect(openAssetOver("pad-campaign", true).stepHidden).toBe(false);
  });
});
