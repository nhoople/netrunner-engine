/**
 * Paired cut A1: card data fixes (CR audit program, slice Cut A1).
 *
 * Each describe block is one card that the printed-text sweep or a CR audit
 * finding recorded as playing against its printed text, fixed in its card
 * JSON in paired cut A1 (CR 1.2.1: the card text wins over the model). Each
 * test fails on cards v1.148.3 (it passes on v1.148.4) and names the printed behavior.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { checkpointAfterInstruction } from "../../src/legality/checkpoints.js";
import { loadCounters } from "../../src/state/keywordsAndCredits/loadAndEmpty.js";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  evalEffect,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { getCardDef } from "../../src/cards/load.js";
import { hasAbilityFlag } from "../../src/effects/abilityRecord.js";
import { KNOWN_PRIMITIVE_KINDS } from "../../src/effects/ir/knownKinds.js";
import type { Effect } from "../../src/effects/ir/effect.js";
import {
  memoryLimit,
  usedMemory,
} from "../../src/state/turnAndActions/turn.js";
import {
  hostCard,
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../helpers/setup.js";
import { setIdentity } from "../rulings/rulings-helpers.js";
import { placeMark } from "../../src/state/keywordsAndCredits/keywords.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { anyOrder } from "../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The default board with no Runner card marked rezzed (CR 8.1.4f). */
function board(): GameState {
  const s = createInitialState();
  return s;
}

function must(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return r.state;
}

function run(s: GameState, sourceId: string, effect: Effect): void {
  const r = evalEffect({ state: s, sourceId }, effect);
  expect(r.ok, r.ok ? "" : r.error).toBe(true);
}

function use(cardId: string, abilityId: string): Action {
  return { type: "use_paid_ability", cardId, abilityId } as Action;
}

function offered(s: GameState, action: Action): boolean {
  const key = JSON.stringify(action);
  return legalActions(s).some((a) => JSON.stringify(a) === key);
}

function choose(s: GameState, optionId: string): GameState {
  return must(s, { type: "choose_option", optionId });
}

/** The Runner at their first action, with credits to spare. */
function runnerAction(): GameState {
  const s = playToRunnerAction(board());
  s.corp.credits = 30;
  s.runner.credits = 30;
  return s;
}

/** The Runner encountering `defId`, rezzed, as the only ice on HQ (CR 6.9.3). */
function encountering(
  defId: string,
  setup: (s: GameState) => void = () => {},
): { s: GameState; ice: string } {
  const s = runnerAction();
  const ice = putCard(s, defId, "server:hq:ice").id;
  setup(s);
  return { s: startRunAt(s, "hq", "encounter_ice", 0, { rez: [ice] }), ice };
}

function subroutine(defId: string, index: number): Effect {
  const sub = getCardDef(defId).subroutines?.[index];
  if (!sub) throw new Error(`${defId} has no subroutine ${index}`);
  return sub.effect;
}

/** A conditional ability's instructions, by its trigger. */
function conditional(defId: string, trigger: string): Effect {
  const ab = getCardDef(defId).abilities?.find(
    (a) => a.class === "conditional" && a.trigger === trigger,
  );
  if (!ab?.instructions) throw new Error(`${defId} has no ${trigger} ability`);
  return ab.instructions;
}

describe("Boto (CR 1.2.1)", () => {
  it("Boto's third subroutine, like its second, ends the run only if the Corp trashes 1 card from HQ (CR 1.2.1)", () => {
    const { s, ice } = encountering("boto");
    expect(getCardDef("boto").subroutines?.map((sub) => sub.text)).toEqual([
      "Do 2 net damage.",
      "You may trash 1 card from HQ to end the run.",
      "You may trash 1 card from HQ to end the run.",
    ]);
    run(s, ice, subroutine("boto", 2));
    // The Corp is asked first; the run has not ended.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.run?.endedTheRun).toBe(false);
  });
});

describe("Anthill Excavation Contract (CR 1.2.1)", () => {
  it("Anthill Excavation Contract is trashed when the last of its loaded credits is taken (CR 1.2.1)", () => {
    const s = board();
    const remote = newRemote(s);
    const anthill = putCard(
      s,
      "anthill-excavation-contract",
      `server:${remote}:root`,
    );
    anthill.rezzed = true;
    loadCounters(s, anthill, "hostedCredits", 4);
    run(
      s,
      anthill.id,
      conditional("anthill-excavation-contract", "turn_begin"),
    );
    expect(anthill.hostedCredits).toBe(0);
    checkpointAfterInstruction(s, "test");
    expect(s.corp.discardPile).toContain(anthill.id);
    expect(s.servers[remote]?.root ?? []).not.toContain(anthill.id);
  });
});

describe("Loot Box (CR 1.2.1)", () => {
  it("Loot Box's second subroutine trashes Loot Box after the Runner takes a revealed card (CR 1.2.1)", () => {
    const start = encountering("loot-box");
    const ice = start.ice;
    let s = start.s;
    expect(getCardDef("loot-box").subroutines?.[1]?.text).toMatch(
      /Trash this ice\.$/,
    );
    run(s, ice, subroutine("loot-box", 1));
    // Loot Box stays installed while the Runner picks; "Trash this ice" is
    // the last instruction (CR 9.11.3).
    expect(s.pendingChoice).toBeTruthy();
    expect(s.servers.hq.ice).toContain(ice);
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      s = choose(s, s.pendingChoice.options[0]!.id);
    }
    expect(s.corp.discardPile).toContain(ice);
    expect(s.servers.hq.ice).not.toContain(ice);
  });
});

describe("Time Bomb (CR 1.2.1)", () => {
  it("Time Bomb with 2 power counters places its third when the Runner's turn begins and does not go off yet (CR 1.2.1)", () => {
    const s = runnerAction();
    const bomb = putCard(s, "time-bomb", "runner:installed");
    bomb.powerCounters = 2;
    run(s, bomb.id, conditional("time-bomb", "turn_begin"));
    expect(bomb.powerCounters).toBe(3);
    expect(s.runner.installed).toContain(bomb.id);
  });

  it("Time Bomb with 3 power counters goes off: it is trashed and sabotages 3 (CR 1.2.1, 10.12)", () => {
    const s = runnerAction();
    const bomb = putCard(s, "time-bomb", "runner:installed");
    bomb.powerCounters = 3;
    run(s, bomb.id, conditional("time-bomb", "turn_begin"));
    expect(s.runner.discardPile).toContain(bomb.id);
    // Trashing it and sabotaging 3 are one instruction (CR 9.11.3): the
    // Corp is asked to sabotage before any checkpoint returns its counters
    // to the bank (CR 10.3.1l).
    expect(s.pendingChoice?.chooser).toBe("corp");
  });
});

describe("Amanuensis (CR 1.2.1, 1.16.1)", () => {
  it("removing a tag with no power counter on Amanuensis offers no draw (CR 1.16.1)", () => {
    const s = runnerAction();
    const am = putCard(s, "amanuensis", "runner:installed");
    am.powerCounters = 0;
    const grip = s.runner.hand.length;
    run(s, am.id, conditional("amanuensis", "remove_tags"));
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.runner.hand.length).toBe(grip);
  });

  it("with a power counter, the Runner may remove it to draw 2 (CR 1.2.1)", () => {
    let s = runnerAction();
    const am = putCard(s, "amanuensis", "runner:installed");
    am.powerCounters = 1;
    const grip = s.runner.hand.length;
    run(s, am.id, conditional("amanuensis", "remove_tags"));
    s = choose(s, "draw");
    expect(s.cards[am.id]!.powerCounters).toBe(0);
    expect(s.runner.hand.length).toBe(grip + 2);
  });
});

describe("Midnight-3 Arcology (CR 1.2.1)", () => {
  it("scoring Midnight-3 Arcology draws 3 and skips the discard step with no choice to decline (CR 1.2.1)", () => {
    const s = board();
    const agenda = putCard(s, "midnight-3-arcology", "corp:score");
    const hq = s.corp.hand.length;
    run(s, agenda.id, conditional("midnight-3-arcology", "score"));
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.corp.hand.length).toBe(hq + 3);
    expect(s.log.some((l) => /skip/i.test(l) && /discard/i.test(l))).toBe(true);
  });
});

describe("Mindscaping (CR 1.2.1)", () => {
  it("Mindscaping's first mode gains 4 credits, draws 2 and adds 1 HQ card to the top of R&D, as one choice (CR 1.2.1)", () => {
    let s = board();
    const op = putCard(s, "mindscaping", "corp:play-area");
    const play = getCardDef("mindscaping").abilities?.find(
      (a) => a.class === "play",
    )?.instructions;
    run(s, op.id, play!);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["gain-draw", "net-tags"]),
    );
    const credits = s.corp.credits;
    const hq = s.corp.hand.length;
    s = choose(s, "gain-draw");
    expect(s.corp.credits).toBe(credits + 4);
    // 2 drawn; the HQ card to put on top of R&D is chosen next.
    expect(s.corp.hand.length).toBe(hq + 2);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const top = s.pendingChoice!.options[0]!;
    s = choose(s, top.id);
    expect(s.corp.hand.length).toBe(hq + 1);
  });
});

describe("Muse (CR 1.2.1, 1.13)", () => {
  it("a program hosted on Muse uses memory: Muse is not a daemon host (CR 1.2.1)", () => {
    const s = runnerAction();
    const muse = putCard(s, "muse", "runner:installed");
    expect(getCardDef("muse").daemonHost ?? false).toBe(false);
    const before = usedMemory(s);
    hostCard(s, "corroder", muse.id, { installed: true });
    // Corroder uses its 1 MU on Muse (CR 1.20).
    expect(usedMemory(s)).toBe(before + 1);
  });
});

describe("The Tungsten Tailor (CR 1.2.1)", () => {
  it("The Tungsten Tailor gives no memory: it prints no +1 MU (CR 1.2.1)", () => {
    const s = runnerAction();
    const before = memoryLimit(s);
    putCard(s, "the-tungsten-tailor", "runner:installed");
    expect(memoryLimit(s)).toBe(before);
  });
});

describe("Unsmiling Tsarevna (CR 1.2.1)", () => {
  it("Unsmiling Tsarevna's subroutines are a tag, 2 net damage and 'You may draw 2 cards', in that order (CR 1.2.1)", () => {
    expect(
      getCardDef("unsmiling-tsarevna").subroutines?.map((sub) => sub.text),
    ).toEqual([
      "Give the Runner 1 tag.",
      "Do 2 net damage.",
      "You may draw 2 cards.",
    ]);
  });

  it("its third subroutine lets the Corp draw 2 cards (CR 1.2.1)", () => {
    // Rezzed before the run, so its rez ability does not ask the Corp.
    const start = encountering("unsmiling-tsarevna", (s0) => {
      s0.cards[s0.servers.hq.ice[0]!]!.rezzed = true;
    });
    const ice = start.ice;
    let s = start.s;
    const hq = s.corp.hand.length;
    run(s, ice, subroutine("unsmiling-tsarevna", 2));
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = choose(s, "draw");
    expect(s.corp.hand.length).toBe(hq + 2);
  });
});

describe("Smartware Distributor (CR 1.2.1, 9.3.7c)", () => {
  it("Smartware Distributor has one click ability; it takes 1 credit when the Runner's turn begins, at no cost (CR 1.2.1)", () => {
    const def = getCardDef("smartware-distributor");
    expect(def.paidAbilities?.map((a) => a.id)).toEqual(["smartware-load"]);
    const s = runnerAction();
    const sd = putCard(s, "smartware-distributor", "runner:installed");
    sd.hostedCredits = 3;
    expect(offered(s, use(sd.id, "smartware-take"))).toBe(false);
    const credits = s.runner.credits;
    const clicks = s.runner.clicks;
    run(s, sd.id, conditional("smartware-distributor", "turn_begin"));
    expect(s.cards[sd.id]!.hostedCredits).toBe(2);
    expect(s.runner.credits).toBe(credits + 1);
    expect(s.runner.clicks).toBe(clicks);
  });
});

describe("Smartware Distributor at the Runner's turn begin (CR 1.2.1, 5.7.1)", () => {
  it("when the Runner's turn begins, Smartware Distributor gives 1 of its credits (CR 1.2.1)", () => {
    const s0 = board();
    const sd = putCard(s0, "smartware-distributor", "runner:installed");
    sd.hostedCredits = 3;
    const credits = s0.runner.credits;
    const s = playToRunnerAction(s0);
    expect(s.cards[sd.id]!.hostedCredits).toBe(2);
    expect(s.runner.credits).toBe(credits + 1);
  });
});

describe("Flower Sermon (CR 1.2.1, 9.3.6g)", () => {
  it("Flower Sermon's counter ability reveals the top of R&D, draws 2 and puts 1 HQ card on top, once per turn (CR 1.2.1, 9.3.6g)", () => {
    let s = board();
    const fs = putCard(s, "flower-sermon", "corp:score");
    fs.agendaCounters = 5;
    s = playToCorpAction(s);
    const ability = use(fs.id, "flower-sermon-reveal");
    expect(offered(s, ability)).toBe(true);
    const hq = s.corp.hand.length;
    s = must(s, ability);
    expect(s.corp.hand.length).toBe(hq + 2);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = choose(s, s.pendingChoice!.options[0]!.id);
    expect(s.corp.hand.length).toBe(hq + 1);
    expect(s.cards[fs.id]!.agendaCounters).toBe(4);
    expect(offered(s, ability)).toBe(false);
  });
});

/** The Corp's action phase paid ability window, before their first action (CR 5.6.2a). */
function playToCorpAction(s: GameState): GameState {
  for (let i = 0; i < 50; i++) {
    const legal = legalActions(s);
    if (s.timingKey === "corp.actionPaw") return s;
    const next =
      legal.find((a) => a.type === "keep_starting_hand") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = must(s, next);
  }
  throw new Error("the Corp's action was not reached");
}

/** The Runner passes priority in a run's window, so the Corp may act (CR 9.2.3). */
function corpPriority(s: GameState): GameState {
  return must(s, { type: "pass_window" } as Action);
}

describe("Event Horizon and M.I.C. (CR 1.2.1, 9.5)", () => {
  it("Event Horizon's [trash] ability can be used as soon as a run on its server begins (CR 1.2.1, 6.9.1)", () => {
    const s = runnerAction();
    const eh = putCard(s, "event-horizon", "server:hq:ice");
    eh.rezzed = true;
    const begun = corpPriority(startRunAt(s, "hq", "initiation", 0));
    expect(offered(begun, use(eh.id, "event-horizon-trash-etr"))).toBe(true);
  });

  it("M.I.C.'s [trash] ability can be used while the Runner encounters it, not only at approach (CR 1.2.1, 6.9.3)", () => {
    const { s, ice } = encountering("m-i-c");
    expect(offered(corpPriority(s), use(ice, "mic-trash-etr"))).toBe(true);
  });

  it("Event Horizon's and M.I.C.'s [trash] abilities cannot be used during a run on another server (CR 1.2.1)", () => {
    const s = runnerAction();
    const eh = putCard(s, "event-horizon", "server:rd:ice");
    eh.rezzed = true;
    const mic = putCard(s, "m-i-c", "server:archives:ice");
    mic.rezzed = true;
    const begun = corpPriority(startRunAt(s, "hq", "initiation", null));
    expect(offered(begun, use(eh.id, "event-horizon-trash-etr"))).toBe(false);
    expect(offered(begun, use(mic.id, "mic-trash-etr"))).toBe(false);
  });
});

describe("Ping (CR 1.2.1)", () => {
  it("Ping rezzed outside a run against its server gives no tag (CR 1.2.1)", () => {
    const s = board();
    const ping = putCard(s, "ping", "server:hq:ice");
    ping.rezzed = true;
    run(s, ping.id, conditional("ping", "rez"));
    expect(s.runner.tags).toBe(0);
  });
});

describe("Mavirus (CR 1.2.1, 1.21)", () => {
  it("Mavirus's [trash] is a paid ability the Corp can use to purge virus counters (CR 1.2.1, 9.5)", () => {
    let s = board();
    const mav = putCard(s, "mavirus", "server:hq:root");
    mav.rezzed = true;
    const virus = putCard(s, "imp", "runner:installed");
    virus.virusCounters = 2;
    s = playToCorpAction(s);
    const ability = use(mav.id, "mavirus-purge");
    expect(offered(s, ability)).toBe(true);
    s = must(s, ability);
    expect(s.cards[virus.id]!.virusCounters ?? 0).toBe(0);
    expect(s.corp.discardPile).toContain(mav.id);
  });

  it("when accessed, the Corp chooses whether to purge before the net damage (CR 1.2.1)", () => {
    const s = board();
    const mav = putCard(s, "mavirus", "server:hq:root");
    mav.rezzed = true;
    const grip = s.runner.hand.length;
    run(s, mav.id, conditional("mavirus", "access"));
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.runner.hand.length).toBe(grip);
  });

  it("the Runner must reveal Mavirus while accessing it in R&D (CR 1.21)", () => {
    expect(getCardDef("mavirus").mustRevealWhenAccessedFromRd).toBe(true);
  });
});

describe("interface abilities (CR 3.9.5e, 3.9.5g)", () => {
  it("an icebreaker's strength pump is not an interface ability: Wyrm at strength 1 can pump while encountering a strength-2 Enigma (CR 3.9.5e)", () => {
    const { s } = encountering("enigma", (s0) => {
      putCard(s0, "wyrm", "runner:installed", { id: "wyrm-1" });
    });
    expect(offered(s, use("wyrm-1", "wyrm-pump"))).toBe(true);
    // Its -1 strength ability is printed "Interface": not at strength 1 (CR 3.9.5g).
    expect(offered(s, use("wyrm-1", "wyrm-weaken"))).toBe(false);
  });

  it("no pump in the card data is flagged as an interface ability; Banner's and Flashbang's interface abilities are (CR 3.9.5e)", () => {
    for (const id of [
      "abagnale",
      "corroder",
      "black-orchestra",
      "pressure-spike",
      "wyrm",
    ]) {
      for (const ab of getCardDef(id).paidAbilities ?? []) {
        if (/pump|\+\d+ strength/i.test(`${ab.id} ${ab.label}`)) {
          expect(hasAbilityFlag(ab.flag, "interface"), `${id} ${ab.id}`).toBe(
            false,
          );
        }
      }
    }
    expect(
      getCardDef("banner").paidAbilities?.find(
        (a) => a.id === "banner-suppress-etr",
      )?.flag,
    ).toBe("interface");
    expect(
      getCardDef("flashbang").paidAbilities?.find(
        (a) => a.id === "flashbang-derez",
      )?.flag,
    ).toBe("interface");
    expect(
      getCardDef("corsair").paidAbilities?.find(
        (a) => a.id === "corsair-weaken",
      )?.flag,
    ).toBeUndefined();
  });
});

describe("resolve_subroutine_on_rezzed_ice (CR 1.2.1)", () => {
  it("Mycoweb, Orion, Upayoga and Wormhole resolve a subroutine with no 'may': the kind has no may_ prefix (CR 1.2.1)", () => {
    expect(KNOWN_PRIMITIVE_KINDS.has("resolve_subroutine_on_rezzed_ice")).toBe(
      true,
    );
    expect(
      KNOWN_PRIMITIVE_KINDS.has("may_resolve_subroutine_on_rezzed_ice"),
    ).toBe(false);
    for (const id of ["mycoweb", "orion", "upayoga", "wormhole"]) {
      expect(JSON.stringify(getCardDef(id).subroutines)).toContain(
        '"resolve_subroutine_on_rezzed_ice"',
      );
    }
  });
});

/** A run on `server` that nobody acts in, played to its end (CR 6.9). */
function runToEnd(s: GameState, server: ServerId): GameState {
  s = must(s, { type: "basic_run", serverId: server });
  for (let i = 0; i < 100; i++) {
    if (!s.run && legalActions(s).some((a) => a.type === "basic_run")) break;
    if (s.pendingChoice) {
      s = choose(s, s.pendingChoice.options[0]!.id);
      continue;
    }
    const legal = legalActions(s);
    const next = [
      "continue_run",
      "access_card",
      "finish_access",
      "finish_breach",
      "pass_window",
    ]
      .map((t) => legal.find((a) => a.type === t))
      .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  expect(s.run).toBeNull();
  return s;
}

describe('Nyusha "Sable" Sintashta (CR 1.2.1)', () => {
  it("a successful run on another server first does not use up Nyusha's click: the first successful run on the mark that turn still gains it (CR 1.2.1)", () => {
    let s = runnerAction();
    setIdentity(s, "runner", "nyusha-sable-sintashta-symphonic-prodigy");
    placeMark(s, "hq", s.corp.identityId);
    s = runToEnd(s, "archives");
    const clicks = s.runner.clicks;
    s = runToEnd(s, "hq");
    // The run's click is spent and Nyusha gives it back.
    expect(s.runner.clicks).toBe(clicks);
    const again = s.runner.clicks;
    s = runToEnd(s, "hq");
    expect(s.runner.clicks).toBe(again - 1);
  });
});
