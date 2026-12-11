/**
 * Architect: the card the Corp installs facedown from the cards its first
 * subroutine looked at is, for the Runner, an ordinary facedown installed
 * card in its server at every stop of the rest of the run, the same as once
 * the run has ended.
 *
 * Architect: "Players cannot trash this ice. [subroutine] Look at the top 5
 * cards of R&D. You may install 1 of those cards, ignoring the install
 * cost. [subroutine] You may install 1 card from Archives or HQ."
 *
 * - CR 1.21.2: "A player should look at that card without showing it to the
 *   other player if it is not normally visible to that player."
 * - CR 8.5.16a: the card is placed "with the same faceup or facedown status
 *   it will have when the installation is complete"; CR 8.5.16e: "Move the
 *   card to the chosen install location. It becomes installed."
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 *   CR 10.2.3a: open information is what is "available to both players":
 *   that a card is installed, and in which server, is open.
 *
 * The board is reached by legal moves: R&D is dealt before the game's first
 * action (a zone the Corp starts with cards in), the Corp installs
 * Architect protecting HQ, the Runner runs HQ and the Corp rezzes Architect
 * on approach, paying its cost.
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
import { corpInstall, newGame, toRunnerAction } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

const ARCHITECT = "architect-1";
/** The looked-at card the Corp installs: PAD Campaign, an asset it does not rez. */
const PICKED = "rd-card-1";
const LOOKED = [
  "pad-campaign",
  "hedge-fund",
  "hedge-fund",
  "hedge-fund",
  "hedge-fund",
];

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** The answer to the Corp's open choice that `test` picks. */
function answer(s: GameState, test: (id: string) => boolean): Action {
  const action = legalActions(s).find(
    (a) => a.type === "choose_option" && test(a.optionId),
  );
  if (!action) {
    throw new Error(
      `no such option at ${s.timingKey}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return action;
}

/** Where the Runner sees PICKED: its server and its entry there, by engine id. */
function runnerSeesPicked(s: GameState) {
  for (const server of engineIdView(s, "runner").servers) {
    const card = server.root.find((c) => c.id === PICKED);
    if (card) return { server: server.id, card };
  }
  return undefined;
}

/** The Runner's raw view of the roots of the remote servers (seat refs). */
const runnerRemoteRoots = (s: GameState) =>
  getPublicView(s, "runner")
    .servers.filter((x) => x.kind === "remote")
    .map((x) => ({ id: x.id, root: x.root }));

describe("Architect: the card installed from the looked-at cards is a plain facedown installed card to the Runner for the rest of the run (CR 1.21.2, 8.5.16, 10.2.2a, 10.2.3a)", () => {
  it("at every stop from the install to the end of the run, the Runner sees the installed PAD Campaign as a facedown, unnamed card in its remote, by the same reference as once the run has ended (CR 1.21.2, 8.5.16, 10.2.2a, 10.2.3a)", () => {
    let s = newGame({ hq: ["architect"] });
    const looked = LOOKED.map(
      (defId, i) => putCard(s, defId, "corp:rd", { id: `rd-card-${i + 1}` }).id,
    );
    const below = ["rd-below-1", "rd-below-2"].map(
      (id) => putCard(s, "hedge-fund", "corp:rd", { id }).id,
    );
    setZone(s, "corp:rd", [...looked, ...below]);
    s = corpInstall(s, ARCHITECT, { ice: "hq" });
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: "hq" });

    // The run, played by the host one step at a time: the Corp rezzes
    // Architect on approach, the Runner breaks nothing. The first
    // subroutine: the Corp installs PAD Campaign in a new remote. The
    // second: the Corp installs nothing. The Runner accesses as offered.
    const afterInstall: GameState[] = [];
    for (let i = 0; i < 80 && (s.run || s.pendingChoice); i++) {
      const legal = legalActions(s);
      let next: Action | undefined;
      if (s.pendingChoice?.chooser === "corp") {
        next = answer(
          s,
          (id) =>
            (id.includes(PICKED) && !/decline|skip/.test(id)) ||
            id.includes("new_remote") ||
            id === "choose-cards-done",
        );
      } else if (s.pendingChoice) {
        next = legal.find((a) => a.type === "choose_option");
      } else {
        next =
          legal.find((a) => a.type === "rez_ice" && a.cardId === ARCHITECT) ??
          legal.find((a) => a.type === "access_card") ??
          legal.find((a) => a.type === "finish_access") ??
          legal.find((a) => a.type === "finish_breach") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window");
      }
      if (!next) throw new Error(`no step at ${s.timingKey}`);
      s = step(s, next);
      if (s.run && s.cards[PICKED]?.zone?.startsWith("server:")) {
        afterInstall.push(s);
      }
    }
    const end = s;
    expect(end.run).toBeNull();

    // At least one stop between the install and the end of the run.
    expect(afterInstall.length).toBeGreaterThan(0);

    // Once the run has ended: a facedown, unnamed card in a remote's root.
    const atEnd = runnerSeesPicked(end);
    expect(atEnd).toBeDefined();
    expect(atEnd!.server).not.toBe("hq");
    expect(atEnd!.card).toMatchObject({
      title: null,
      rezzed: false,
      type: null,
    });
    const endRoots = runnerRemoteRoots(end);

    // The first stop after the install (Architect's second subroutine is
    // still resolving), and every later stop in the run: the same.
    for (const at of afterInstall) {
      const seen = runnerSeesPicked(at);
      expect(seen, at.timingKey).toEqual(atEnd);
      expect(runnerRemoteRoots(at), at.timingKey).toEqual(endRoots);
      expect(JSON.stringify(getPublicView(at, "runner"))).not.toContain(
        "PAD Campaign",
      );
    }
  });
});
