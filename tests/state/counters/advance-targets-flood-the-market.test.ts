/**
 * Flood the Market chooses 1 installed card the Corp can advance.
 *
 * Flood the Market: "As an additional cost to play this operation, spend
 * [click]. Choose 1 installed card you can advance. Place 1 advancement
 * counter on that card for each remote server that has a card in its root
 * and is protected by ice."
 *
 * CR 1.18.3: "Agendas can always be advanced. If a card other than an
 * agenda says that it 'can be advanced' or that 'you can advance' that
 * card, the card can be advanced even while it is unrezzed." Ice Wall:
 * "You can advance this ice." CR 1.15.2: the Corp chooses the target.
 * CR 10.2.2a, 10.2.2b: a facedown card in play is hidden from the Runner,
 * so whether the Corp is asked must not tell the Runner whether a facedown
 * card can be advanced; with every Corp card faceup there is nothing
 * hidden, and a single target needs no choice.
 *
 * Setup by legal moves: on the Corp's first turn a card is installed in a
 * new remote (rezzed or left facedown) and Ice Wall protects that remote;
 * the Runner runs the remote and the Corp rezzes Ice Wall on approach
 * (its subroutine ends the run). Flood the Market is played with the
 * Corp's first action of turn 2. One remote has a card in its root and is
 * protected by ice, so the chosen card takes 1 counter.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const WALL = "ice-wall-1";
const FLOOD = "flood-the-market-1";

const adv = (s: GameState, id: string) => s.cards[id]?.advancementCounters ?? 0;

/**
 * `rootDef` in a new remote (rezzed when `rezRoot`), a rezzed Ice Wall
 * protecting it; the Corp's first action of turn 2.
 */
function icedRemote(rootDef: string, rezRoot: boolean): GameState {
  const root = `${rootDef}-1`;
  let s = newGame({ hq: [rootDef, "ice-wall", "flood-the-market"] });
  s = corpInstall(s, root, "new");
  if (rezRoot) s = rez(s, root);
  const server = serverOf(s, root);
  s = corpInstall(s, WALL, { ice: server });
  s = endTurn(s);
  s = startRun(s, server, "encounter_ice", 0, { rez: [WALL] });
  s = passRun(s);
  s = toCorpAction(endTurn(s));
  expect(s.cards[WALL]?.rezzed, "setup: Ice Wall is rezzed").toBe(true);
  return s;
}

describe("Flood the Market places its counters on the one installed card the Corp chooses (CR 1.18.3, 10.2.2a)", () => {
  it("with every Corp card faceup and a rezzed Ice Wall the only card the Corp can advance, Flood the Market places 1 counter on Ice Wall with no choice (CR 1.18.3)", () => {
    const s = icedRemote("pad-campaign", true);
    expect(s.cards["pad-campaign-1"]?.rezzed, "setup: PAD Campaign").toBe(true);
    const before = snapshot(s);
    const after = play(s, FLOOD);
    expect(after.pendingChoice ?? null, "no choice opens").toBeNull();
    expect(adv(after, WALL), "Ice Wall").toBe(adv(before, WALL) + 1);
    expect(adv(after, "pad-campaign-1"), "PAD Campaign").toBe(0);
  });

  it.each(["hollywood-renovation-1", WALL])(
    "with a faceup Hollywood Renovation and a rezzed Ice Wall, Flood the Market offers both and %s, when chosen, takes the counter (CR 1.18.3, 1.15.2)",
    (chosen) => {
      const s = icedRemote("hollywood-renovation", false);
      const before = snapshot(s);
      let after = play(s, FLOOD);
      expect(after.pendingChoice?.sourceId, "Flood the Market asks").toBe(
        FLOOD,
      );
      const ids = after.pendingChoice!.options.map((o) => o.id);
      expect(
        ids.some((o) => o.includes("hollywood-renovation-1")),
        "an option names Hollywood Renovation",
      ).toBe(true);
      expect(
        ids.some((o) => o.includes(WALL)),
        "an option names Ice Wall",
      ).toBe(true);
      const pick = ids.find((o) => o.includes(chosen))!;
      after = act(after, { type: "choose_option", optionId: pick });
      const other = chosen === WALL ? "hollywood-renovation-1" : WALL;
      expect(adv(after, chosen), `${chosen}, chosen`).toBe(
        adv(before, chosen) + 1,
      );
      expect(adv(after, other), `${other}, not chosen`).toBe(
        adv(before, other),
      );
    },
  );

  it("with a rezzed Ice Wall and a facedown PAD Campaign installed, Flood the Market asks the Corp, so its asking tells the Runner nothing about the facedown card (CR 10.2.2a, 10.2.2b)", () => {
    const s = icedRemote("pad-campaign", false);
    expect(s.cards["pad-campaign-1"]?.rezzed, "setup: PAD Campaign").toBe(
      false,
    );
    const before = snapshot(s);
    let after = play(s, FLOOD);
    expect(after.pendingChoice?.sourceId, "Flood the Market asks").toBe(FLOOD);
    const wall = after.pendingChoice!.options.find((o) => o.id.includes(WALL));
    expect(wall, "an option names Ice Wall").toBeDefined();
    after = act(after, { type: "choose_option", optionId: wall!.id });
    expect(adv(after, WALL), "Ice Wall").toBe(adv(before, WALL) + 1);
  });
});
