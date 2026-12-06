/**
 * An offer to rez, or the other branch an ability takes when the Corp does
 * not rez, does not tell the Runner what a facedown card is or what the
 * Corp could afford (CR 10.2.2a). Before slice 7c these offers opened, or
 * listed their rez option, only when the Corp could rez the card:
 *
 * - Zaibatsu Loyalty's offer to rez before an expose opened only for a
 *   facedown Zaibatsu Loyalty the Corp could rez;
 * - False Echo's and Forged Activation Orders' "rez or the other branch"
 *   listed the rez only when the Corp could afford it;
 * - Cyber Threat made the run at once when the Corp could rez no ice;
 * - Awakening Center offered its rez only for hosted ice the Corp could
 *   afford, paying 7 less;
 * - Bioroid Efficiency Research and Sensor Net Activation opened a choice
 *   only when a facedown card was a bioroid.
 *
 * Now each opens on what the Runner can see (a facedown card where the
 * ability could find one), and the Runner and a spectator see that it is
 * open, not its options (`optionCountHidden`). Each test compares their
 * views with two different facedown cards in the same place, and fails on
 * the engine before 7c.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  evalEffect,
  fx,
  getPublicView,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { beginExpose } from "../../../src/state/visibility/expose.js";
import {
  installCorpOnHost,
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/** The default board with two remotes, the Runner's cards not rezzed. */
function board(): GameState {
  const s = createInitialState();
  // The default board marks Marjanah in the grip rezzed, which no Runner
  // card can be (CR 8.1.4f; area 16): undone here.
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  newRemote(s, "remote-1");
  newRemote(s, "remote-2");
  return s;
}

/** The Corp's turn, with `credits`. */
function corpTurn(credits: number): GameState {
  const s = board();
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = credits;
  s.priorityStack = [];
  return s;
}

/** A card put in a zone; rezzed and faceup when `rezzed`. */
function card(
  s: GameState,
  defId: string,
  id: string,
  zone: ZoneId,
  rezzed = false,
) {
  const c = putCard(s, defId, zone, { id });
  c.rezzed = rezzed;
  c.faceup = rezzed;
  return c;
}

function runKind(s: GameState, sourceId: string, kind: string, extra = {}) {
  const r = evalEffect(
    { state: s, sourceId },
    fx.do({ kind, ...extra } as never),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error}`);
}

function step(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`${state.timingKey}: ${result.error}`);
  return result.state;
}

/** The two states look the same to the Runner and to a spectator. */
function expectSameViews(a: GameState, b: GameState) {
  expect(a.pendingChoice).toBeTruthy();
  expect(b.pendingChoice).toBeTruthy();
  for (const viewer of ["runner", "spectator"] as const) {
    expect(getPublicView(b, viewer)).toEqual(getPublicView(a, viewer));
  }
}

const ids = (s: GameState) => s.pendingChoice!.options.map((o) => o.id);

describe("an offer to rez looks the same whatever the facedown card is (CR 10.2.2a)", () => {
  it("Zaibatsu Loyalty: an expose looks the same with a facedown Zaibatsu Loyalty or a facedown PAD Campaign in another root", () => {
    const expose = (defId: string) => {
      const s = corpTurn(5);
      card(s, "pad-campaign", "exposed", "server:remote-1:root");
      card(s, defId, "facedown", "server:remote-2:root");
      runKind(s, s.runner.identityId, "expose", {
        pick: "choose",
        cardId: "exposed",
      });
      return s;
    };
    const zaibatsu = expose("zaibatsu-loyalty");
    const pad = expose("pad-campaign");
    expect(ids(zaibatsu)).toEqual(["zaibatsu-rez:facedown", "decline-rez"]);
    expect(ids(pad)).toEqual(["decline-rez"]);
    expectSameViews(zaibatsu, pad);
  });

  it("Zaibatsu Loyalty: a facedown Zaibatsu the Corp can rez and one it may not rez this turn look the same", () => {
    const expose = (canRezIt: boolean) => {
      const s = corpTurn(5);
      card(s, "pad-campaign", "exposed", "server:remote-1:root");
      card(s, "zaibatsu-loyalty", "facedown", "server:remote-2:root");
      if (!canRezIt) s.turn.dagCannotRezCardIds = ["facedown"];
      runKind(s, s.runner.identityId, "expose", {
        pick: "choose",
        cardId: "exposed",
      });
      return s;
    };
    const can = expose(true);
    const cannot = expose(false);
    expect(ids(can)).toEqual(["zaibatsu-rez:facedown", "decline-rez"]);
    expect(ids(cannot)).toEqual(["decline-rez"]);
    expectSameViews(can, cannot);
  });

  it("Zaibatsu Loyalty: with every unrezzed root card faceup and none of them Zaibatsu Loyalty, the expose goes on at once", () => {
    const s = corpTurn(5);
    const pad = card(s, "pad-campaign", "exposed", "server:remote-1:root");
    // Exposed earlier and left faceup: the Runner knows what it is.
    pad.faceup = true;
    runKind(s, s.runner.identityId, "expose", {
      pick: "choose",
      cardId: "exposed",
    });
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.reveals?.at(-1)?.sourceTitle).toBe("Expose");
  });

  it("Zaibatsu Loyalty: an expose that begins while another choice is open goes on, rather than waiting for an offer that cannot open (CR 1.21.4)", () => {
    const s = corpTurn(5);
    card(s, "pad-campaign", "exposed", "server:remote-1:root");
    card(s, "zaibatsu-loyalty", "facedown", "server:remote-2:root");
    runKind(s, s.runner.identityId, "rez_card_ignoring_costs");
    const open = s.pendingChoice;
    expect(open).toBeTruthy();
    expect(beginExpose(s, "exposed")).toBe("done");
    expect(s.pendingExpose ?? null).toBeNull();
    expect(s.pendingChoice).toBe(open);
    expect(s.reveals?.at(-1)?.sourceTitle).toBe("Expose");
  });

  it("False Echo: an Ice Wall the Corp can afford and an Enigma it cannot", () => {
    const pass = (defId: string) => {
      const s0 = board();
      card(s0, defId, "facedown", "server:hq:ice");
      card(s0, "false-echo", "echo-1", "runner:installed").faceup = true;
      const s = startRunAt(playToRunnerAction(s0), "hq", "movement", 0);
      s.corp.credits = 1;
      // The Runner passed the unrezzed ice: they trash False Echo.
      expect(ids(s)).toEqual(["trash", "decline"]);
      return step(s, { type: "choose_option", optionId: "trash" });
    };
    const wall = pass("ice-wall");
    const enigma = pass("enigma");
    expect(ids(wall)).toEqual(["rez", "hq"]);
    expect(ids(enigma)).toEqual(["hq"]);
    expectSameViews(wall, enigma);
  });

  it("Forged Activation Orders: an Ice Wall the Corp can afford and an Enigma it cannot", () => {
    const offer = (defId: string) => {
      const s = corpTurn(1);
      card(s, defId, "facedown", "server:hq:ice");
      card(s, "forged-activation-orders", "fao-1", "runner:play-area");
      runKind(s, "fao-1", "offer_forged_activation_orders_rez", {
        cardId: "facedown",
      });
      return s;
    };
    const wall = offer("ice-wall");
    const enigma = offer("enigma");
    expect(ids(wall)).toEqual(["fao-rez", "fao-trash"]);
    expect(ids(enigma)).toEqual(["fao-trash"]);
    expectSameViews(wall, enigma);
  });

  it("Cyber Threat: an Ice Wall the Corp can afford and an Enigma it cannot", () => {
    const play = (defId: string) => {
      const s0 = board();
      card(s0, defId, "facedown", "server:remote-1:ice");
      const s = playToRunnerAction(s0);
      s.corp.credits = 1;
      card(s, "cyber-threat", "ct-1", "runner:play-area");
      runKind(s, "ct-1", "cyber_threat_server", { serverId: "remote-1" });
      return s;
    };
    const wall = play("ice-wall");
    const enigma = play("enigma");
    expect(ids(wall)).toEqual(["rez:facedown", "decline"]);
    expect(ids(enigma)).toEqual(["decline"]);
    expect(enigma.pendingStartRun ?? null).toBeNull();
    expectSameViews(wall, enigma);
  });

  it("Cyber Threat: with no unrezzed ice protecting the server, the run is made at once", () => {
    const s0 = board();
    card(s0, "ice-wall", "rezzed-wall", "server:remote-1:ice", true);
    const s = playToRunnerAction(s0);
    card(s, "cyber-threat", "ct-1", "runner:play-area");
    runKind(s, "ct-1", "cyber_threat_server", { serverId: "remote-1" });
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.pendingStartRun?.serverId).toBe("remote-1");
  });

  it("Awakening Center: a hosted Ichi 1.0 the Corp can afford, paying 7 less, and a Wotan it cannot", () => {
    const pass = (defId: string) => {
      const s0 = board();
      card(s0, "awakening-center", "ac-1", "server:remote-1:root", true);
      installCorpOnHost(s0, defId, "ac-1", { id: "facedown" });
      card(s0, "ice-wall", "outer", "server:remote-1:ice");
      let s = playToRunnerAction(s0);
      s.corp.credits = 0;
      s = step(s, { type: "basic_run", serverId: "remote-1" });
      for (let i = 0; i < 12 && s.run && !s.pendingChoice; i += 1) {
        s = step(
          s,
          s.timingKey === "run.jackOutWindow"
            ? { type: "continue_run" }
            : { type: "pass_window" },
        );
      }
      return s;
    };
    const ichi = pass("ichi-1-0");
    const wotan = pass("wotan");
    expect(ichi.pendingChoice?.sourceId).toBe("ac-1");
    expect(ids(ichi)).toEqual(["awakening-rez:facedown", "decline"]);
    expect(ids(wotan)).toEqual(["decline"]);
    expectSameViews(ichi, wotan);
  });

  it("Bioroid Efficiency Research: a facedown Ichi 1.0 it can rez and a facedown Ice Wall that is not a bioroid", () => {
    const play = (defId: string) => {
      const s = corpTurn(0);
      card(s, defId, "facedown", "server:hq:ice");
      card(s, "bioroid-efficiency-research", "ber-1", "corp:play-area");
      runKind(s, "ber-1", "rez_bioroid_and_host");
      return s;
    };
    const ichi = play("ichi-1-0");
    const wall = play("ice-wall");
    expect(ids(ichi)).toEqual(["ber:facedown"]);
    expect(ids(wall)).toEqual(["ber:none"]);
    expectSameViews(ichi, wall);
  });

  it("Sensor Net Activation: a facedown Ichi 1.0 it can rez and a facedown Ice Wall that is not a bioroid", () => {
    const use = (defId: string) => {
      const s = corpTurn(0);
      card(s, defId, "facedown", "server:hq:ice");
      card(s, "sensor-net-activation", "sna-1", "corp:score");
      runKind(
        s,
        "sna-1",
        "rez_sensor_net_bioroid_ignoring_costs_derez_turn_end",
      );
      return s;
    };
    const ichi = use("ichi-1-0");
    const wall = use("ice-wall");
    expect(ids(ichi)).toEqual(["sensor-net:facedown"]);
    expect(ids(wall)).toEqual(["sensor-net:none"]);
    expectSameViews(ichi, wall);
  });
});

describe("a bioroid installed onto Awakening Center is installed ice, which a rez of a piece of ice can rez (CR 8.5.1a, 1.16.4b)", () => {
  /** Only a facedown Ichi 1.0 on Awakening Center; no ice in a server. */
  function hostedIchi(): GameState {
    const s = corpTurn(0);
    card(s, "awakening-center", "ac-1", "server:remote-1:root", true);
    installCorpOnHost(s, "ichi-1-0", "ac-1", { id: "hosted" });
    return s;
  }

  it("Bioroid Efficiency Research offers it", () => {
    const s = hostedIchi();
    card(s, "bioroid-efficiency-research", "ber-1", "corp:play-area");
    runKind(s, "ber-1", "rez_bioroid_and_host");
    expect(ids(s)).toEqual(["ber:hosted"]);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
  });

  it("Sensor Net Activation offers it", () => {
    const s = hostedIchi();
    card(s, "sensor-net-activation", "sna-1", "corp:score");
    runKind(s, "sna-1", "rez_sensor_net_bioroid_ignoring_costs_derez_turn_end");
    expect(ids(s)).toEqual(["sensor-net:hosted"]);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
  });
});
