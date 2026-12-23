/**
 * Apocalypse trashes an unrezzed Architect: "Players cannot trash this ice"
 * is an ability of Architect, and an unrezzed Corp card's abilities are not
 * active. Expected values come from the rules and the printed text only:
 *
 * - Apocalypse: "Play only if you made a successful run on HQ, R&D and
 *   Archives this turn. Trash all installed Corp cards. Turn all installed
 *   Runner cards facedown."
 * - Architect: "Players cannot trash this ice."
 * - Inside Job: "Run any server. The first time you encounter a piece of ice
 *   during that run, bypass it." (the control's run on HQ past a rezzed
 *   Architect, so none of its subroutines resolve).
 * - CR 1.8.3a: "Corp cards that are installed and rezzed ... are active."
 *   CR 1.8.3c: "Corp cards other than operations are installed unrezzed, and
 *   thus inactive". CR 9.1.7: "By default, a card's abilities are active if
 *   and only if that card is active". None of the exceptions of CR 9.1.8
 *   covers "Players cannot trash this ice."
 * - CR 4.4.6b: "If a Corp card is not visible to the Runner when it is
 *   trashed or discarded, then it is put in Archives facedown." CR 4.4.6c:
 *   "The facedown cards in Archives are visible only to the Corp."
 * - CR 10.2.2a: hidden information includes "facedown cards in play or in
 *   Archives". CR 10.2.2b: "A player cannot learn hidden information without
 *   the aid of a game effect, rule, or another player verbally communicating
 *   the information." CR 10.2.3a: a spectator sees open information only.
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
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  passRun,
  play,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ICE = "hidden-ice";
const VIEWERS: readonly Viewer[] = ["runner", "spectator"];

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Turn 1: PAD Campaign in a new remote, `iceDef` (as `hidden-ice`)
 * protecting HQ. On the Runner's turn the Runner makes a successful run on
 * HQ (with Inside Job and the Corp rezzing the ice on approach when
 * `rezIce`, else a basic run passing the unrezzed ice), R&D and Archives.
 * Returns the state where the Runner may play Apocalypse.
 */
function threeRuns(iceDef: string, rezIce: boolean): GameState {
  let s = newGame({ hq: ["pad-campaign"], grip: ["apocalypse", "inside-job"] });
  putCard(s, iceDef, "corp:hq", { id: ICE });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, ICE, { ice: "hq" });
  s = toRunnerAction(s);
  if (rezIce) {
    s = hostStep(s, {
      type: "play_event",
      cardId: "inside-job-1",
      serverId: "hq",
    });
    // A test-local walk: pass each window until the Corp may rez the ice
    // as the Runner approaches it (CR 6.9.2b).
    for (let i = 0; i < 20; i++) {
      const legal = legalActions(s);
      if (legal.some((a) => a.type === "rez_ice" && a.cardId === ICE)) break;
      const pass = legal.find((a) => a.type === "pass_window");
      if (!pass || s.pendingChoice) {
        throw new Error(`no rez offer for ${ICE} at ${s.timingKey}`);
      }
      s = hostStep(s, pass);
    }
    s = hostStep(s, { type: "rez_ice", cardId: ICE });
  } else {
    s = hostStep(s, { type: "basic_run", serverId: "hq" });
  }
  s = passRun(s);
  if (s.run) throw new Error(`the HQ run stopped at ${s.timingKey}`);
  for (const server of ["rd", "archives"] as const) {
    s = hostStep(toRunnerAction(s), { type: "basic_run", serverId: server });
    s = passRun(s);
    if (s.run) throw new Error(`the ${server} run stopped at ${s.timingKey}`);
  }
  return toRunnerAction(s);
}

function installedIceOnHq(s: GameState, viewer: Viewer): string[] {
  return (
    engineIdView(s, viewer)
      .servers.find((x) => x.id === "hq")
      ?.ice.map((i) => i.id) ?? []
  );
}

describe("Apocalypse trashes an unrezzed Architect, whose 'cannot trash' ability is inactive (CR 1.8.3c, 9.1.7)", () => {
  it("Apocalypse trashes an unrezzed Architect along with every other installed Corp card (CR 1.8.3c, 9.1.7)", () => {
    const before = threeRuns("architect", false);
    expect(installedIceOnHq(before, "corp")).toEqual([ICE]);
    const after = play(before, "apocalypse-1");
    const corp = engineIdView(after, "corp");
    expect(corp.self.discardPile).toEqual(
      expect.arrayContaining([ICE, "pad-campaign-1"]),
    );
    expect(corp.self.installed).toEqual([]);
    expect(installedIceOnHq(after, "runner")).toEqual([]);
  });

  it("the trashed unrezzed ice goes to Archives facedown: the Runner's and the spectator's views are the same whether it was Architect or Ice Wall (CR 4.4.6b, 10.2.2b)", () => {
    const a = play(threeRuns("architect", false), "apocalypse-1");
    const b = play(threeRuns("ice-wall", false), "apocalypse-1");
    expect(a.timingKey).toBe(b.timingKey);
    expect(engineIdView(a, "corp").self.discardPile).toContain(ICE);
    expect(engineIdView(b, "corp").self.discardPile).toContain(ICE);
    for (const viewer of VIEWERS) {
      expect(getPublicView(a, viewer), viewer).toEqual(
        getPublicView(b, viewer),
      );
      expect(
        engineIdView(a, viewer).opponent.discardPileFaceup,
        viewer,
      ).not.toContain(ICE);
    }
  });

  it("control: the Corp sees its own installed ice, so its views of the two games differ before Apocalypse (CR 1.21.2a)", () => {
    const a = threeRuns("architect", false);
    const b = threeRuns("ice-wall", false);
    expect(a.timingKey).toBe(b.timingKey);
    expect(getPublicView(a, "corp")).not.toEqual(getPublicView(b, "corp"));
  });

  it("control: Apocalypse does not trash a rezzed Architect ('Players cannot trash this ice'), and still trashes the rest (CR 1.8.3a)", () => {
    const before = threeRuns("architect", true);
    expect(
      engineIdView(before, "runner").servers.find((x) => x.id === "hq")?.ice,
    ).toEqual([
      expect.objectContaining({ id: ICE, rezzed: true, title: "Architect" }),
    ]);
    const after = play(before, "apocalypse-1");
    const corp = engineIdView(after, "corp");
    expect(corp.self.discardPile).toContain("pad-campaign-1");
    expect(corp.self.discardPile).not.toContain(ICE);
    expect(installedIceOnHq(after, "runner")).toEqual([ICE]);
  });
});
