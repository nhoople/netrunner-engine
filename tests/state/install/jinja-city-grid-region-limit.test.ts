/**
 * Jinja City Grid: "Limit 1 region per server." Breaker Bay Grid prints the
 * same line; both are region upgrades.
 *
 * CR 3.6.5d: "When the Corp installs a card with the subtype region into the
 * root of a server that already has a region, they must trash the
 * already-installed region." CR 8.5.6a: "If the card to be installed is a
 * region, the Corp must trash any other region from that server." That
 * trash is a step of the install (CR 8.5.16c), so the install completes with
 * one region in the root, and the old one is in Archives with the faceup or
 * facedown status it had while installed (CR 8.5.7). Other cards in the
 * root the Corp "may" trash (CR 8.5.6a), so it may keep them.
 *
 * Each test plays every way the Corp can answer the open install choice
 * (`everyFinish`) and checks each one: no way of finishing keeps both
 * regions.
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
import { corpInstall, newGame, rez, serverOf } from "../../helpers/game.js";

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

/** The basic install actions `legalActions` lists for `cardId` into `server`'s root. */
function installsInto(s: GameState, cardId: string, server: ServerId) {
  return legalActions(s).filter(
    (a): a is Extract<Action, { type: "basic_install" }> =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.destination.kind === "remote_root" &&
      a.destination.serverId === server,
  );
}

/**
 * Every state the Corp can reach by answering the open choices one way or
 * another until none is open (test-local: no shared helper walks every
 * branch of a choice).
 */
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

/** Every finish of every listed install of `cardId` into `server`'s root. */
function finishesOfInstall(
  s: GameState,
  cardId: string,
  server: ServerId,
): GameState[] {
  const listed = installsInto(s, cardId, server);
  expect(listed.length, "the install into that root is listed").toBeGreaterThan(
    0,
  );
  const out: GameState[] = [];
  for (const action of listed) {
    const r = applyAction(s, action);
    if (!r.ok) throw new Error(r.error);
    out.push(...everyFinish(r.state));
  }
  return out;
}

const root = (s: GameState, server: ServerId) =>
  [...(s.servers[server]?.root ?? [])].sort();

describe("Jinja City Grid: a second region in the same root (CR 3.6.5d, 8.5.6a, 8.5.16c)", () => {
  it("installing Breaker Bay Grid where Jinja City Grid sits: every way to finish leaves only Breaker Bay Grid in the root and Jinja City Grid facedown in Archives (CR 3.6.5d, 8.5.6a, 8.5.7)", () => {
    let s = newGame({ hq: ["jinja-city-grid", "breaker-bay-grid"] });
    s = corpInstall(s, "jinja-city-grid-1", "new");
    const server = serverOf(s, "jinja-city-grid-1");
    s = toNextCorpAction(s);

    const finishes = finishesOfInstall(s, "breaker-bay-grid-1", server);
    const installed = finishes.filter(
      (f) => f.cards["breaker-bay-grid-1"]?.zone === `server:${server}:root`,
    );
    expect(installed.length, "the install can be finished").toBeGreaterThan(0);
    for (const f of installed) {
      expect(root(f, server)).toEqual(["breaker-bay-grid-1"]);
      expect(f.cards["jinja-city-grid-1"]?.zone).toBe("corp:archives");
      expect(f.cards["jinja-city-grid-1"]?.faceup).toBe(false);
    }
  });

  it("a rezzed Jinja City Grid is trashed the same way and reaches Archives faceup (CR 3.6.5c, 3.6.5d, 8.5.7)", () => {
    // Jinja City Grid rez cost 1; the Corp starts with 5 credits.
    let s = newGame({ hq: ["jinja-city-grid", "breaker-bay-grid"] });
    s = corpInstall(s, "jinja-city-grid-1", "new");
    const server = serverOf(s, "jinja-city-grid-1");
    s = rez(s, "jinja-city-grid-1");
    s = toNextCorpAction(s);
    expect(s.cards["jinja-city-grid-1"]?.rezzed).toBe(true);

    const finishes = finishesOfInstall(s, "breaker-bay-grid-1", server);
    const installed = finishes.filter(
      (f) => f.cards["breaker-bay-grid-1"]?.zone === `server:${server}:root`,
    );
    expect(installed.length).toBeGreaterThan(0);
    for (const f of installed) {
      expect(root(f, server)).toEqual(["breaker-bay-grid-1"]);
      expect(f.cards["jinja-city-grid-1"]?.zone).toBe("corp:archives");
      expect(f.cards["jinja-city-grid-1"]?.faceup).toBe(true);
    }
  });

  it("with Ash 2X3ZB9CY also in the root, every finish trashes Jinja City Grid, and some finish keeps Ash 2X3ZB9CY (CR 8.5.6a)", () => {
    let s = newGame({
      hq: ["jinja-city-grid", "ash-2x3zb9cy", "breaker-bay-grid"],
    });
    s = corpInstall(s, "jinja-city-grid-1", "new");
    const server = serverOf(s, "jinja-city-grid-1");
    s = corpInstall(s, "ash-2x3zb9cy-1", { root: server });
    s = toNextCorpAction(s);
    expect(root(s, server)).toEqual(["ash-2x3zb9cy-1", "jinja-city-grid-1"]);

    const installed = finishesOfInstall(s, "breaker-bay-grid-1", server).filter(
      (f) => f.cards["breaker-bay-grid-1"]?.zone === `server:${server}:root`,
    );
    expect(installed.length).toBeGreaterThan(0);
    for (const f of installed) {
      expect(f.cards["jinja-city-grid-1"]?.zone).toBe("corp:archives");
      expect(root(f, server)).not.toContain("jinja-city-grid-1");
    }
    // Ash is not a region: the Corp may keep it.
    expect(
      installed.some((f) => root(f, server).includes("ash-2x3zb9cy-1")),
    ).toBe(true);
  });

  it("control: two upgrades that are not regions, Ash 2X3ZB9CY and Caprice Nisei, share a root with nothing trashed (CR 8.5.6a)", () => {
    let s = newGame({ hq: ["ash-2x3zb9cy", "caprice-nisei"] });
    s = corpInstall(s, "ash-2x3zb9cy-1", "new");
    const server = serverOf(s, "ash-2x3zb9cy-1");
    s = corpInstall(s, "caprice-nisei-1", { root: server });
    expect(s.pendingChoice ?? null).toBeNull();
    expect(root(s, server)).toEqual(["ash-2x3zb9cy-1", "caprice-nisei-1"]);
    expect(s.corp.discardPile).toEqual([]);
  });
});
