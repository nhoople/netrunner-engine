/**
 * An unrezzed card in a remote server that the Runner accesses and leaves
 * there is facedown again once the breach is over: after the run neither
 * the Runner nor a spectator sees its face. During the breach the Runner
 * does.
 *
 * CR 1.21.1: "Facedown cards are oriented so that the face containing the
 * card's information is not visible." CR 7.1.2: "While the Runner is
 * accessing a card, the Runner is allowed to look at that card, even if it
 * would normally not be visible to them." CR 7.3.1a: "After the Runner
 * accesses a card during a breach, that object remains visible to the
 * Runner for the remainder of the breach", and no longer. CR 10.2.2a:
 * "facedown cards in play" are hidden information; a spectator sees open
 * information only (CR 10.2.3a).
 *
 * Every step is an action `legalActions` lists, applied with `applyAction`.
 * The Runner runs the remote, accesses the card and does not trash it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  serverOf,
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

/** The installed card's id, the same in every game: its place is open information. */
const CARD = "remote-card";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Install `defId` facedown in a new remote, run it, access it without
 * trashing it, and play on to the Runner's next action; every stop's state.
 */
function remoteRun(defId: string): GameState[] {
  let s = newGame();
  putCard(s, defId, "corp:hq", { id: CARD });
  s = corpInstall(s, CARD, "new");
  const server = serverOf(s, CARD);
  s = toRunnerAction(s);
  s = step(s, { type: "basic_run", serverId: server });
  const stops: GameState[] = [];
  for (let i = 0; i < 200; i++) {
    stops.push(s);
    if (!s.run && !s.pendingChoice && s.timingKey === "runner.takeAction") {
      return stops;
    }
    const legal = legalActions(s);
    const next =
      legal.find(
        (a) => a.type === "choose_option" && a.optionId === "breach",
      ) ??
      legal.find((a) => a.type === "access_card") ??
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

/** The card's face in `viewer`'s view of its server: its title and type. */
function face(s: GameState, viewer: Viewer) {
  const root = engineIdView(s, viewer)
    .servers.flatMap((sv) => sv.root)
    .find((c) => c.id === CARD);
  if (!root) throw new Error(`${viewer}'s view has no ${CARD} in a root`);
  return { title: root.title, type: root.type, rezzed: root.rezzed };
}

function accessing(stops: readonly GameState[]): GameState[] {
  return stops.filter(
    (s) => engineIdView(s, "runner").run?.accessingCardId === CARD,
  );
}

const last = (stops: readonly GameState[]) => stops[stops.length - 1]!;

describe("an unrezzed remote card the Runner accessed and left is facedown again after the breach (CR 1.21.1, 7.3.1a, 10.2.2a)", () => {
  it("control: while accessing PAD Campaign, the Runner's view shows its face (CR 7.1.2)", () => {
    const during = accessing(remoteRun("pad-campaign"));
    expect(during.length).toBeGreaterThan(0);
    for (const s of during) {
      expect(face(s, "runner")).toEqual({
        title: "PAD Campaign",
        type: "asset",
        rezzed: false,
      });
    }
  });

  it("while the Runner accesses PAD Campaign, a spectator's view does not show its face (CR 10.2.2a, 10.2.3a)", () => {
    const during = accessing(remoteRun("pad-campaign"));
    expect(during.length).toBeGreaterThan(0);
    for (const s of during) {
      expect(face(s, "spectator")).toEqual({
        title: null,
        type: null,
        rezzed: false,
      });
    }
  });

  for (const viewer of ["runner", "spectator"] as const) {
    it(`after the run, the ${viewer}'s view does not show PAD Campaign's face`, () => {
      const stops = remoteRun("pad-campaign");
      expect(accessing(stops).length).toBeGreaterThan(0);
      const after = last(stops);
      expect(after.timingKey).toBe("runner.takeAction");
      expect(face(after, viewer)).toEqual({
        title: null,
        type: null,
        rezzed: false,
      });
      expect(JSON.stringify(engineIdView(after, viewer))).not.toContain(
        "PAD Campaign",
      );
    });

    it(`after the run, the ${viewer}'s view is the same whether the card was PAD Campaign or Melange Mining Corp.`, () => {
      const one = remoteRun("pad-campaign");
      const two = remoteRun("melange-mining-corp");
      expect(two.map((s) => s.timingKey)).toEqual(one.map((s) => s.timingKey));
      expect(accessing(one).length).toBeGreaterThan(0);
      expect(JSON.stringify(engineIdView(last(two), viewer))).toEqual(
        JSON.stringify(engineIdView(last(one), viewer)),
      );
    });
  }

  it("control: during the access, the Runner's view differs between PAD Campaign and Melange Mining Corp.", () => {
    const one = accessing(remoteRun("pad-campaign"));
    const two = accessing(remoteRun("melange-mining-corp"));
    expect(one.length).toBeGreaterThan(0);
    expect(two.length).toBe(one.length);
    expect(face(two[0]!, "runner").title).not.toEqual(
      face(one[0]!, "runner").title,
    );
  });
});
