/**
 * When the Corp must trash cards to install, it cannot finish the install
 * having trashed fewer than it must.
 *
 * - CR 8.5.6a: "If the card to be installed is an asset or agenda, the Corp
 *   must trash any other asset or agenda from that server." The other cards
 *   in the root it "may" trash.
 * - CR 8.5.16c: the trash is a step of every install.
 * - CR 1.16.1: a player who cannot meet a requirement in full cannot use
 *   the effect.
 *
 * Each test plays every way the Corp can answer the open install choice
 * from the action `legalActions` lists (`everyFinish`), and checks each way
 * that installs the card. The region case is in
 * `jinja-city-grid-region-limit.test.ts`.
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
import { passIdle } from "../../../src/demo/passIdle.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { corpInstall, newGame, serverOf } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Pass the Corp's paid ability window after an action, back to its next action. */
function toNextCorpAction(s: GameState): GameState {
  for (let i = 0; i < 10 && s.timingKey !== "corp.takeAction"; i++) {
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) break;
    const r = applyAction(s, pass);
    if (!r.ok) throw new Error(r.error);
    s = passIdle(r.state);
  }
  if (s.timingKey !== "corp.takeAction") {
    throw new Error(`not at the Corp's action: ${s.timingKey}`);
  }
  return s;
}

/** Every state reached by answering the open choices every way, until none is open. */
function everyFinish(s: GameState, depth = 0): GameState[] {
  if (!s.pendingChoice) return [s];
  if (depth > 8) throw new Error("everyFinish: too deep");
  const out: GameState[] = [];
  for (const a of legalActions(s)) {
    if (a.type !== "choose_option") continue;
    const r = applyAction(s, a);
    if (r.ok) out.push(...everyFinish(r.state, depth + 1));
  }
  return out;
}

/** Every finish, with `cardId` installed in `server`'s root, of each listed install there. */
function installedFinishes(
  s: GameState,
  cardId: string,
  server: ServerId,
): GameState[] {
  const listed = legalActions(s).filter(
    (a): a is Extract<Action, { type: "basic_install" }> =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.destination.kind === "remote_root" &&
      a.destination.serverId === server,
  );
  expect(listed.length, "the install into that root is listed").toBeGreaterThan(
    0,
  );
  const out: GameState[] = [];
  for (const action of listed) {
    const r = applyAction(s, action);
    if (!r.ok) throw new Error(r.error);
    out.push(...everyFinish(r.state));
  }
  const installed = out.filter(
    (f) => f.cards[cardId]?.zone === `server:${server}:root`,
  );
  expect(installed.length, "the install can be finished").toBeGreaterThan(0);
  return installed;
}

/** PAD Campaign and Ash 2X3ZB9CY in one remote root, at the Corp's next action. */
function padAndAsh(third: string): { s: GameState; server: ServerId } {
  let s = newGame({ hq: ["pad-campaign", "ash-2x3zb9cy", third] });
  s = corpInstall(s, "pad-campaign-1", "new");
  const server = serverOf(s, "pad-campaign-1");
  s = corpInstall(s, "ash-2x3zb9cy-1", { root: server });
  s = toNextCorpAction(s);
  return { s, server };
}

describe("the Corp cannot finish an install trashing fewer cards than it must (CR 8.5.6a, 8.5.16c, 1.16.1)", () => {
  it("Marilyn Campaign into a root holding PAD Campaign and Ash 2X3ZB9CY: every way to finish trashes PAD Campaign (CR 8.5.6a)", () => {
    const { s, server } = padAndAsh("marilyn-campaign");
    for (const f of installedFinishes(s, "marilyn-campaign-1", server)) {
      expect(f.cards["pad-campaign-1"]?.zone).toBe("corp:archives");
      expect(f.servers[server]?.root).not.toContain("pad-campaign-1");
    }
  });

  it("control: Marilyn Campaign into that root, some way to finish keeps Ash 2X3ZB9CY, which the Corp only may trash (CR 8.5.6a)", () => {
    const { s, server } = padAndAsh("marilyn-campaign");
    const finishes = installedFinishes(s, "marilyn-campaign-1", server);
    expect(
      finishes.some((f) => f.servers[server]?.root.includes("ash-2x3zb9cy-1")),
    ).toBe(true);
  });

  it("Hostile Takeover into a root holding PAD Campaign and Ash 2X3ZB9CY: every way to finish trashes PAD Campaign (CR 8.5.6a)", () => {
    const { s, server } = padAndAsh("hostile-takeover");
    for (const f of installedFinishes(s, "hostile-takeover-1", server)) {
      expect(f.cards["pad-campaign-1"]?.zone).toBe("corp:archives");
      expect(f.servers[server]?.root).not.toContain("pad-campaign-1");
    }
  });

  it("an install action naming only Ash 2X3ZB9CY, or nothing, to trash first does not leave two assets in the root (CR 8.5.6a, 1.16.1)", () => {
    const { s, server } = padAndAsh("marilyn-campaign");
    for (const trashFirstIds of [[], ["ash-2x3zb9cy-1"]]) {
      const r = applyAction(s, {
        type: "basic_install",
        cardId: "marilyn-campaign-1",
        destination: { kind: "remote_root", serverId: server },
        trashFirst: true,
        trashFirstIds,
      });
      // Refused, or carried out with PAD Campaign trashed: never both.
      if (!r.ok) continue;
      for (const f of everyFinish(r.state)) {
        const root = f.servers[server]?.root ?? [];
        expect(
          root.includes("pad-campaign-1") &&
            root.includes("marilyn-campaign-1"),
          `trashFirstIds ${JSON.stringify(trashFirstIds)}: root ${root.join(", ")}`,
        ).toBe(false);
      }
    }
  });
});
