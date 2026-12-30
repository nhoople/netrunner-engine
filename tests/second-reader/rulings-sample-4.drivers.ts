/**
 * Second reader, the official rulings part 4 (Ob Superheavy Logistics to
 * Smartware Distributor): one driver per case in `rulings-sample-4.json`. A
 * driver builds the position, plays the listed steps and reports. It does
 * not say what should happen.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { cloneState, legalActions } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { clearRd, optionIds } from "../rulings/rulings-helpers.js";
import { Board, hasOption, offered } from "./harness.js";
import type { Report } from "./harness.js";
import {
  ability,
  accessedSince,
  atEncounter,
  corpTurnBegins,
  corpWindow,
  debug,
  encounterOrOver,
  go,
  handOver,
  idle,
  legalAction as legal,
  letSubsFire,
  playRun,
  raw,
  rezOnApproach,
  run,
  runnerTurnBegins,
  runnerWindow,
  settled,
  spendClicks,
  toAccessOf,
  what,
} from "./driving.js";
import type { Driver, Hook } from "./driving.js";
import { drivers as part2 } from "./rulings-sample-2.drivers.js";
import {
  envelopmentOb,
  publicTrail,
  stolenMessage,
} from "./rulings-sample-3.drivers.js";

const OB = "ob-superheavy-logistics-extract-export-excel";
const ob = (n: string): string => `${OB}#${n}`;

/** Ob Superheavy Logistics' own question: a choice whose source is the Corp's identity. */
const obAsks = (s: GameState): boolean =>
  Boolean(s.pendingChoice) && s.pendingChoice!.sourceId === s.corp.identityId;

/** A hook that notes whether Ob's question was ever asked. */
function watchOb(): { hook: Hook; asked: () => boolean } {
  let asked = false;
  return {
    hook: (s) => {
      if (obAsks(s)) asked = true;
      if (s.pendingChoice) debug("choice:", what(s));
      return undefined;
    },
    asked: () => asked,
  };
}

/** The Corp, on its own turn, uses a card's paid ability; `answers` for what follows. */
function corpUses(
  s: GameState,
  cardId: string,
  answers: string[],
  hook?: Hook,
): { s: GameState; used: boolean } {
  const w = corpWindow(s);
  const use = ability(w, cardId);
  if (!use) return { s: w, used: false };
  const from = w.log.length;
  const t = go(raw(w, use), idle, answers, hook);
  debug(
    "corp used:",
    JSON.stringify(
      t.log
        .slice(from)
        .filter((l) =>
          /Reconstruction|Calibration|advancement|counter/i.test(l),
        )
        .slice(0, 10),
    ),
  );
  return { s: t, used: true };
}

/** During an encounter the Runner hands priority over and the Corp uses an ice's paid ability. */
function corpUsesInEncounter(s: GameState, cardId: string) {
  for (let i = 0; i < 2 && !ability(s, cardId); i++) {
    if (!legal(s, "pass_window") || !atEncounter(s)) break;
    s = handOver(s);
  }
  return { s, use: ability(s, cardId) };
}

/** Border Control trashed in its encounter; Ob Superheavy Logistics fetches Anemone. */
function borderControlOb(
  r: Report,
  opts: { treadLightly: boolean; useAnemone: boolean },
): void {
  const b = new Board(r, "runner", 5);
  b.identity("corp", OB);
  const control = b.ice("border-control", "hq");
  const [fund] = b.hq("hedge-fund", "hedge-fund");
  const [anemone] = b.rd("anemone");
  let s: GameState;
  if (opts.treadLightly) {
    b.rig("hernando-cortez");
    const [tread] = b.grip("tread-lightly");
    b.s.corp.credits = 10;
    s = go(playRun(b.s, tread!, "hq"), encounterOrOver);
  } else {
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    s = go(run(b.s, "hq"), encounterOrOver);
  }
  const { s: at, use } = corpUsesInEncounter(s, control);
  if (!use) throw new Error("Border Control's ability is not offered");
  let anemoneAsked = false;
  s = go(
    raw(at, use),
    idle,
    opts.useAnemone
      ? ["search", anemone!, "install-dest:hq", "trash-hq-net", fund!]
      : ["search", anemone!, "install-dest:hq", "decline"],
    (x) => {
      if (x.pendingChoice) debug("choice:", what(x));
      if (hasOption(x, "trash-hq-net")) anemoneAsked = true;
      return undefined;
    },
  );
  if (opts.useAnemone) r.fact("legal(trash)", anemoneAsked);
  r.snap("trash", s);
}

/**
 * The Corp's turn begins with Svyatogor Excavator and a rezzed card to feed
 * it; Ob Superheavy Logistics then searches. `watch` sees every choice.
 */
function excavatorOb(
  r: Report,
  build: (b: Board) => { victim: string; answers: string[] },
  watch?: Hook,
): GameState {
  const b = new Board(r, "runner", 5);
  b.identity("corp", OB);
  b.remote("svyatogor-excavator", true);
  const { victim, answers } = build(b);
  b.s.corp.credits = 5;
  return corpTurnBegins(b.s, [`trash:${victim}`, "search", ...answers], (x) => {
    if (x.pendingChoice) debug("choice:", what(x));
    return watch?.(x);
  });
}

/** PAD Campaign in a remote; a card whose credits may pay trash costs; 3 or 5 credits. */
function trashCostCredits(
  r: Report,
  holder: string,
  second: "political-operative" | "salsette-slums",
): void {
  const b = new Board(r, "runner", 3);
  const purse = b.rig(holder);
  b.card(purse).recurringCredits = 2;
  const tool = b.rig(second);
  const [pad, server] = b.remote("pad-campaign", true);
  if (second === "political-operative") {
    const w = runnerWindow(b.s);
    const use = ability(w, tool);
    debug("operative:", JSON.stringify(use ?? null));
    // The ability is tried with the purse's credits named for the cost, then as the engine offers it.
    let done: GameState | undefined;
    if (use) done = go(raw(cloneState(w), use), idle, [pad, "4", purse, "2"]);
    // It counts only if PAD Campaign ends up trashed.
    const worked = Boolean(done) && done!.cards[pad]!.zone === "corp:archives";
    r.fact("legal(operative)", worked);
    r.snap("operative", worked ? done! : b.s);
    return;
  }
  let s = toAccessOf(run(b.s, server), pad);
  debug("slums:", JSON.stringify(legalActions(s)).slice(0, 400));
  const slums = legal(s, "access_rfg_paying_trash_cost");
  r.fact("legal(slums)", Boolean(slums));
  if (slums) s = go(raw(s, slums), (x) => !x.pendingChoice, [purse, "2"]);
  r.snap("slums", go(s, idle));
}

/** A card with recurring credits for trash costs: installed, spent on PAD Campaign, refilled. */
function recurringForTrash(r: Report, defId: string): void {
  const b = new Board(r, "runner", 5);
  const [card] = b.grip(defId);
  const [pad, server] = b.remote("pad-campaign", true);
  b.s.config.stopAfterFirstCycle = false;
  let s = go(raw(b.s, legal(b.s, "basic_install", card!)!), idle);
  r.snap("install", s);
  s = toAccessOf(run(s, server), pad);
  const trash = offered(s, "trash_accessed", pad)[0];
  if (trash) s = go(raw(s, trash), (x) => !x.pendingChoice, [card!, "2"]);
  s = go(s, idle);
  r.snap("trash", s);
  s = runnerTurnBegins(corpTurnBegins(spendClicks(s), [], undefined, true));
  r.snap("next", s);
}

/** Regenesis is scored; `before` plays what comes first. Reports whether its ability is offered. */
function regenesis(
  r: Report,
  counters: number,
  before: (b: Board, s: GameState) => GameState,
  archives: string[],
): void {
  const b = new Board(r, "corp", 5);
  const [regen] = b.remote("regenesis");
  b.card(regen).advancementCounters = counters;
  const takeover = b.archives("hostile-takeover", false);
  for (const defId of archives) b.archives(defId, false);
  let s = before(b, b.s);
  const w = corpWindow(s);
  const score = legal(w, "score_agenda", regen);
  let asked = false;
  let listed = false;
  if (score) {
    s = go(raw(w, score), idle, ["accept", takeover], (x) => {
      if (x.pendingChoice) {
        debug("regenesis:", what(x));
        if (hasOption(x, takeover) || hasOption(x, "accept")) asked = true;
        if (hasOption(x, takeover)) listed = true;
      }
      return undefined;
    });
  }
  // A yes/no alone is not enough: the ability counts as offered when a choice
  // listed the agenda, or the agenda ended up in the score area.
  const used = s.cards[takeover]?.zone === "corp:score";
  r.fact("legal(score)", asked && (used || listed), "score");
  r.snap("score", s);
}

/** Running Hot is played; Feedback Filter may be installed. */
function runningHot(
  r: Report,
  opts: {
    grip: string[];
    filter?: boolean;
    coreDamage?: number;
    end?: boolean;
  },
): void {
  const b = new Board(r, "runner", 5);
  const filter = opts.filter ? b.rig("feedback-filter") : undefined;
  const [hot] = b.grip("running-hot", ...opts.grip);
  if (opts.coreDamage) {
    b.s.runner.coreDamage = opts.coreDamage;
  }
  b.s.config.stopAfterFirstCycle = false;
  const can = offered(b.s, "play_event", hot).length > 0;
  let prevention = false;
  let s = b.s;
  if (can) {
    s = go(raw(s, { type: "play_event", cardId: hot! }), idle, [], (x) => {
      if (filter && x.pendingDamage && ability(x, filter)) prevention = true;
      return undefined;
    });
  }
  if (opts.filter) r.fact("legal(play)", prevention);
  else r.fact("legal(play)", can, "play");
  debug(
    "running hot:",
    s.runner.coreDamage,
    s.runner.maxHandSize,
    s.runner.hand.length,
    s.done,
    JSON.stringify(
      s.log.filter((l) => /core|flatline|Feedback|prevent/i.test(l)).slice(-6),
    ),
  );
  r.fact("winner", s.winner ?? "none", "play");
  r.snap("play", s);
  if (opts.end) {
    if (!s.done) s = corpTurnBegins(spendClicks(s), [], undefined, true);
    debug(
      "running hot end:",
      what(s),
      s.runner.maxHandSize,
      s.runner.hand.length,
      s.done,
      s.winner,
    );
    r.fact("winner", s.winner ?? "none", "end");
    r.snap("end", s);
  }
}

/** Rigging Up installs one card from the grip; the charge is taken if offered. */
function riggingUp(r: Report, defId: string): void {
  const b = new Board(r, "runner", 5);
  const [rigging, card] = b.grip("rigging-up", defId);
  let charge = false;
  const s = go(
    raw(b.s, { type: "play_event", cardId: rigging! }),
    idle,
    [card!, "charge", "accept"],
    (x) => {
      if (x.pendingChoice && !hasOption(x, card!)) {
        debug("rigging up:", what(x));
        // Only the charge itself counts, not another yes/no.
        if (hasOption(x, "charge")) charge = true;
      }
      return undefined;
    },
  );
  if (defId !== "revolver") r.fact("legal(play)", charge);
  r.snap("play", s);
}

/** Revolver against Anemone with Tech Trader installed. */
function revolver(r: Report, byTrash: boolean): void {
  const b = new Board(r, "runner", 5);
  const gun = b.rig("revolver");
  b.card(gun).powerCounters = 6;
  b.rig("tech-trader");
  b.ice("anemone", "hq");
  b.hq("hedge-fund");
  let s = go(run(b.s, "hq"), encounterOrOver);
  debug("revolver:", JSON.stringify(legalActions(s)).slice(0, 600));
  const pumpIt = ability(s, gun, "pump");
  if (pumpIt) s = raw(s, pumpIt);
  // Revolver's two ways to break are separate paid abilities.
  const way = ability(s, gun, byTrash ? "trash-break" : "power-break");
  if (!way) throw new Error("the engine does not offer that way to break");
  s = go(raw(s, way), (x) => !x.pendingChoice, ["0"]);
  r.snap("break", s);
}

/** Pravdivost Consulting and a card in a remote the Runner runs. */
function pravdivost(
  r: Report,
  defId: string,
  rezzed: boolean,
): { b: Board; card: string; server: string } {
  const b = new Board(r, "runner", 5);
  b.identity("corp", "pravdivost-consulting-political-solutions");
  const [card, server] = b.remote(defId, rezzed);
  return { b, card, server };
}

export const drivers: Record<string, Driver> = {
  [ob("1")]: (r) =>
    borderControlOb(r, { treadLightly: false, useAnemone: true }),

  [ob("2")]: (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OB);
    const [ngo] = b.remote("ngo-front", true);
    b.card(ngo).advancementCounters = 1;
    const [testing, server] = b.remote("calibration-testing", true);
    const takeover = b.root("hostile-takeover", server);
    const [pad] = b.rd("pad-campaign");
    const first = watchOb();
    let { s } = corpUses(b.s, ngo, ["search", "decline", "done"], first.hook);
    r.fact("legal(ngo)", first.asked(), "ngo");
    r.snap("ngo", s);
    const second = watchOb();
    ({ s } = corpUses(
      s,
      testing,
      [takeover, "search", pad!, "decline"],
      second.hook,
    ));
    r.fact("legal(second)", second.asked(), "second");
    r.snap("second", s);
  },

  [ob("3")]: (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("corp", OB);
    b.remote("rashida-jaheem", true);
    b.hq("hedge-fund", "hedge-fund");
    b.rd(...Array.from({ length: 10 }, () => "pad-campaign"));
    b.s.corp.credits = 5;
    let offer: GameState | undefined;
    const s = corpTurnBegins(
      b.s,
      ["accept", "search", "choose-cards-done"],
      (x) => {
        if (x.pendingChoice) debug("choice:", what(x));
        if (obAsks(x) && !offer) offer = cloneState(x);
        return undefined;
      },
    );
    r.fact("legal(offer)", Boolean(offer), "offer");
    r.snap("offer", offer ?? s);
    r.snap("after", s);
  },

  [ob("4")]: (r) => {
    const s = excavatorOb(r, (b) => {
      const victim = b.root("hokusai-grid", "hq", true);
      const [quest] = b.rd("daily-quest");
      return { victim, answers: [quest!, "__new_remote__", "new"] };
    });
    r.snap("begin", s);
  },

  [ob("5")]: (r) => part2["azef-protocol#1"]!(r),

  [ob("6")]: (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OB);
    b.ice("ice-wall", "hq", false);
    b.ice("ice-wall", "hq", false);
    const [testing, server] = b.remote("calibration-testing", true);
    const takeover = b.root("hostile-takeover", server);
    const [ping] = b.rd("ping");
    const { s } = corpUses(b.s, testing, [
      takeover,
      "search",
      ping!,
      "install-dest:hq",
    ]);
    r.snap("trash", s);
  },

  [ob("7")]: (r) =>
    borderControlOb(r, { treadLightly: true, useAnemone: false }),

  [ob("8")]: (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OB);
    const [pad, server] = b.remote("pad-campaign", true);
    const [nico] = b.hq("nico-campaign");
    b.rd("malapert-data-vault");
    const install = legal(b.s, "basic_install", nico!, server);
    if (!install) throw new Error("no install into the PAD Campaign server");
    const watch = watchOb();
    // The hidden asset's Corp picks PAD Campaign itself (CR 10.2.2a).
    const s = go(
      raw(b.s, install),
      idle,
      [`cost-card:${pad}`, "decline"],
      watch.hook,
    );
    r.fact("legal(install)", watch.asked());
    r.snap("install", s);
  },

  [ob("9")]: (r) => {
    const s = excavatorOb(r, (b) => {
      const victim = b.root("malapert-data-vault", "hq", true);
      // One copy is enough for "only copies of Hostile Takeover", and keeps the title unique.
      clearRd(b.s);
      b.rd("hostile-takeover");
      return { victim, answers: ["choose-cards-done"] };
    });
    r.snap("begin", s);
  },

  [ob("10")]: (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OB);
    b.remote("alexa-belsky", true);
    const [second] = b.remote("alexa-belsky");
    b.rd("ngo-front");
    const w = corpWindow(b.s);
    const rez = offered(w, "rez_asset", second)[0];
    if (!rez) throw new Error("the second Alexa Belsky cannot be rezzed");
    const watch = watchOb();
    const s = go(raw(w, rez), idle, ["decline"], watch.hook);
    r.fact("legal(rez)", watch.asked());
    r.snap("rez", s);
  },

  [ob("11")]: (r) => archerOb(r, false),
  [`${ob("11")}#b`]: (r) => archerOb(r, true),

  [ob("12")]: (r) => envelopmentOb(r),

  [ob("13")]: (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OB);
    const [alexa] = b.remote("alexa-belsky", true);
    const [vanilla] = b.hq("vanilla", "hedge-fund");
    clearRd(b.s);
    b.rd("pad-campaign", "pad-campaign", "pad-campaign");
    const { s, used } = corpUses(
      b.s,
      alexa,
      [
        "search",
        vanilla!,
        "__new_remote__",
        "choose-cards-done",
        "done",
        "0",
        "decline",
      ],
      (x) => {
        if (x.pendingChoice) debug("choice:", what(x));
        return undefined;
      },
    );
    if (!used) throw new Error("Alexa Belsky's ability is not offered");
    r.snap("trash", s);
  },

  [ob("14")]: (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("corp", OB);
    const [daruma, server] = b.remote("daruma", true);
    const takeover = b.root("hostile-takeover", server);
    const [ngo] = b.rd("ngo-front");
    const from = b.s.log.length;
    let ngoOffered = false;
    let s = go(
      run(b.s, server),
      (x) => idle(x) || offered(x, "access_card").length > 0,
      [
        "accept",
        "trash",
        "search",
        ngo!,
        "__new_remote__",
        ngo!,
        takeover,
        "continue",
      ],
      (x) => {
        if (!x.pendingChoice) return undefined;
        debug("choice:", what(x));
        // Daruma's own choice of the card to swap, not Ob's choice of what to install.
        if (
          x.pendingChoice.sourceId === daruma &&
          hasOption(x, ngo!) &&
          x.cards[ngo!]!.zone.startsWith("server:")
        ) {
          ngoOffered = true;
        }
        return undefined;
      },
    );
    r.fact("legal(swap)", ngoOffered, "swap");
    r.snap("swap", s);
    s = go(s, idle);
    r.fact("accessed", accessedSince(s, from), "breach");
    r.snap("breach", s);
  },

  [ob("15")]: (r) => part2["azef-protocol#2"]!(r),

  [ob("16")]: (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OB);
    const [contract] = b.remote("reconstruction-contract", true);
    b.card(contract).advancementCounters = 1;
    b.ice("ice-wall", "hq", false);
    const [ngo] = b.rd("ngo-front");
    const { s, used } = corpUses(
      b.s,
      contract,
      ["search", ngo!, "__new_remote__", ngo!, "1"],
      (x) => {
        if (x.pendingChoice) debug("choice:", what(x));
        return undefined;
      },
    );
    r.fact("legal(trash)", used);
    r.snap("trash", s);
  },

  [`${ob("16")}#b`]: (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OB);
    const [contract] = b.remote("reconstruction-contract", true);
    b.card(contract).advancementCounters = 1;
    b.rd("ngo-front");
    r.fact("legal(trash)", Boolean(ability(corpWindow(b.s), contract)));
    r.snap("trash", b.s);
  },

  [ob("17")]: (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OB);
    const [testing, server] = b.remote("calibration-testing", true);
    b.ice("ice-wall", server, false);
    const [pad] = b.rd("pad-campaign");
    const { s, used } = corpUses(
      b.s,
      testing,
      ["search", pad!, `install-dest:${server}`, server, pad!],
      (x) => {
        if (x.pendingChoice) debug("choice:", what(x));
        return undefined;
      },
    );
    r.fact("legal(trash)", used);
    r.snap("trash", s);
  },

  [ob("18")]: (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("corp", OB);
    const [contract, server] = b.remote("reconstruction-contract", true);
    b.card(contract).advancementCounters = 1;
    const wall = b.ice("ice-wall", "hq", false);
    const [ngo] = b.rd("ngo-front");
    const from = b.s.log.length;
    // The run is started without walking on; the Runner hands priority to the Corp.
    let s = raw(b.s, { type: "basic_run", serverId: server as never });
    for (let i = 0; i < 3 && !ability(s, contract); i++) {
      if (!legal(s, "pass_window")) break;
      s = handOver(s);
    }
    const use = ability(s, contract);
    if (!use)
      throw new Error(
        "Reconstruction Contract's ability is not offered in the run",
      );
    let sameServer = false;
    let destinationAsked = false;
    s = go(
      raw(s, use),
      idle,
      ["search", ngo!, "__new_remote__", wall, "1"],
      (x) => {
        if (!x.pendingChoice) return undefined;
        debug("choice:", what(x));
        const destinations = optionIds(x).filter((id) =>
          id.startsWith("install-dest"),
        );
        if (destinations.length) destinationAsked = true;
        if (destinations.some((id) => id.endsWith(server))) sameServer = true;
        return undefined;
      },
    );
    // With one destination left the engine does not ask. Either way the card
    // must have been installed, and its server says where.
    const zone = s.cards[ngo!]!.zone as string;
    debug("ob#18:", destinationAsked, zone, server);
    if (!zone.startsWith("server:")) {
      throw new Error("Ob Superheavy Logistics installed nothing");
    }
    if (zone === `server:${server}:root`) sameServer = true;
    r.fact("legal(trash)", sameServer);
    r.fact("accessed", accessedSince(s, from));
    r.snap("trash", s);
  },

  [ob("19")]: (r) => {
    let rashidaAsked = false;
    const s = excavatorOb(
      r,
      (b) => {
        const victim = b.root("malapert-data-vault", "hq", true);
        b.hq("hedge-fund", "hedge-fund");
        const [rashida] = b.rd("rashida-jaheem");
        return {
          victim,
          answers: [rashida!, "__new_remote__", "new", "decline"],
        };
      },
      (x) => {
        // Rashida Jaheem's own ability, not Ob's choice of what to install.
        const source = x.pendingChoice
          ? x.cards[x.pendingChoice.sourceId]?.title
          : undefined;
        const labels = (x.pendingChoice?.options ?? []).map(
          (o) => o.label ?? "",
        );
        if (
          source === "Rashida Jaheem" ||
          (optionIds(x).every((id) => id.startsWith("trigger:")) &&
            labels.some((l) => /Rashida/.test(l)))
        ) {
          rashidaAsked = true;
        }
        return undefined;
      },
    );
    r.fact("legal(begin)", rashidaAsked);
    r.snap("begin", s);
  },

  [ob("21")]: (r) => {
    let start: { rng: number | undefined; hq: number } | undefined;
    let step = 0;
    let shuffledAt = -1;
    let drewAt = -1;
    const s = excavatorOb(
      r,
      (b) => {
        const victim = b.root("malapert-data-vault", "hq", true);
        b.hq("hedge-fund", "hedge-fund");
        b.rd(...Array.from({ length: 10 }, () => "pad-campaign"));
        const [doctor] = b.rd("spin-doctor");
        return { victim, answers: [doctor!, "__new_remote__", "new"] };
      },
      (x) => {
        step += 1;
        // Counted from Ob's question: the shuffle draws from the random stream, the draw adds 2 cards.
        if (obAsks(x) && !start)
          start = { rng: x.rngState, hq: x.corp.hand.length };
        if (start) {
          if (shuffledAt < 0 && x.rngState !== start.rng) shuffledAt = step;
          if (drewAt < 0 && x.corp.hand.length >= start.hq + 2) drewAt = step;
        }
        return undefined;
      },
    );
    debug("spin doctor:", shuffledAt, drewAt);
    if (shuffledAt >= 0 && drewAt >= 0 && shuffledAt !== drewAt) {
      r.fact(
        "order(shuffle R&D,Spin Doctor draw)",
        shuffledAt < drewAt ? "shuffle first" : "draw first",
      );
    } else {
      r.cannotObserve(
        "order(shuffle R&D,Spin Doctor draw)",
        "the engine shuffles R&D and draws Spin Doctor's cards inside one step, or does one of them without a trace in the state, so their order cannot be read",
      );
    }
    r.snap("begin", s);
  },

  "overclock#1": (r) => overclockWhitespace(r, 3, true),

  "paricia#1": (r) => recurringForTrash(r, "paricia"),
  "paricia#2": (r) => trashCostCredits(r, "paricia", "political-operative"),
  "paricia#2#b": (r) => trashCostCredits(r, "paricia", "salsette-slums"),

  "patchwork#1": (r) => {
    const b = new Board(r, "runner", 3);
    b.rig("patchwork");
    const [gamble, mark] = b.grip("sure-gamble", "easy-mark");
    const play = legalActions(b.s).find(
      (a) =>
        a.type === "play_event" &&
        a.cardId === gamble &&
        (a as { trashGripForDiscountCardId?: string })
          .trashGripForDiscountCardId === mark,
    );
    debug(
      "patchwork:",
      JSON.stringify(offered(b.s, "play_event")).slice(0, 400),
    );
    r.fact("legal(play)", Boolean(play));
    r.snap("play", play ? go(raw(b.s, play), idle, [mark!, "accept"]) : b.s);
  },

  "pharos#1": (r) => {
    const b = new Board(r, "corp", 5);
    const pharos = b.ice("pharos", "hq", false);
    const can = offered(b.s, "advance", pharos).length > 0;
    r.fact("legal(advance)", can);
    r.snap(
      "advance",
      can ? go(raw(b.s, { type: "advance", cardId: pharos }), idle) : b.s,
    );
  },

  "ping#1": (r) => {
    const { s } = stolenMessage(r, "ping");
    r.snap("steal", go(s, settled, ["accept"]));
  },

  "pravdivost-consulting-political-solutions#1": (r) => {
    const { b, card, server } = pravdivost(r, "chekist-scion", false);
    let asked = false;
    const s = go(run(b.s, server), settled, ["place-adv", card], (x) => {
      if (x.pendingChoice) {
        debug("choice:", what(x));
        // With one card that can be advanced the engine asks only whether to place the counter.
        if (hasOption(x, card) || hasOption(x, "place-adv")) asked = true;
      }
      return undefined;
    });
    r.fact("legal(run)", asked);
    r.snap("run", s);
  },

  "pravdivost-consulting-political-solutions#2": (r) => {
    const { b, card, server } = pravdivost(r, "chekist-scion", false);
    let jackOut = false;
    let placed = false;
    const s = go(run(b.s, server), settled, ["place-adv", card], (x) => {
      if (x.cards[card]!.advancementCounters) placed = true;
      if (placed && x.run && legal(x, "jack_out")) jackOut = true;
      return undefined;
    });
    if (!placed)
      throw new Error("no counter was placed, so the jack out was not tried");
    r.fact("legal(counter)", jackOut, "counter");
    r.snap("counter", s);
    r.snap("breach", s);
  },

  "pravdivost-consulting-political-solutions#3": (r) => {
    const { b, card, server } = pravdivost(r, "ngo-front", true);
    const from = b.s.log.length;
    let usable = false;
    let placed: GameState | undefined;
    const s = go(run(b.s, server), idle, ["place-adv", card], (x) => {
      if (!x.cards[card]!.advancementCounters || !x.run) return undefined;
      if (!placed) placed = cloneState(x);
      // Before the breach: once a card is being accessed the case's window has passed.
      if (!accessedSince(x, from).length && ability(x, card)) usable = true;
      return undefined;
    });
    if (!placed) throw new Error("no counter was placed on NGO Front");
    r.fact("legal(counter)", usable, "counter");
    r.snap("counter", placed);
    r.fact("accessed", accessedSince(s, from), "breach");
    r.snap("breach", s);
  },

  "predictive-planogram#1": (r) => {
    const b = new Board(r, "corp", 5);
    b.s.runner.tags = 1;
    const [plan] = b.hq("predictive-planogram");
    b.rd(...Array.from({ length: 5 }, () => "pad-campaign"));
    let s = raw(b.s, { type: "play_operation", cardId: plan! });
    let asksAfterDraw = 0;
    s = go(s, idle, ["draw", "decline"], (x) => {
      if (!x.pendingChoice) return undefined;
      debug("planogram:", what(x), x.corp.hand.length);
      if (x.corp.hand.length >= 3) asksAfterDraw += 1;
      return undefined;
    });
    r.snap("play", s);
    // A question asked once the cards are drawn is the move the case tries.
    r.fact("legal(more)", asksAfterDraw > 0, "more");
    r.snap("more", s);
  },

  "predictive-planogram#1#b": (r) => {
    const b = new Board(r, "corp", 5);
    b.s.runner.tags = 1;
    const [plan] = b.hq("predictive-planogram");
    b.rd(...Array.from({ length: 5 }, () => "pad-campaign"));
    let both = false;
    const s = go(
      raw(b.s, { type: "play_operation", cardId: plan! }),
      idle,
      ["both", "draw", "gain", "credits"],
      (x) => {
        if (x.pendingChoice) {
          debug("planogram b:", what(x));
          if (hasOption(x, "both")) both = true;
        }
        return undefined;
      },
    );
    r.fact("legal(play)", both);
    r.snap("play", s);
  },

  "psych-mike#1": (r) => shiroTwice(r, (b) => void b.rig("psych-mike")),

  "public-trail#1": (r) =>
    publicTrail(r, { decoy: false, trails: 1, credits: 5 }),

  "ravana-1-0#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.ice("ravana-1-0", "hq");
    b.ice("ravana-1-0", "hq");
    b.hq("hedge-fund");
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    const from = b.s.log.length;
    const s = go(
      run(b.s, "hq"),
      idle,
      ["0", "1", "0", "1", "0", "1", "0", "1"],
      (x) => {
        if (x.pendingChoice) debug("ravana:", what(x));
        return undefined;
      },
    );
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "red-team#1": (r) => redTeam(r),

  "regenesis#1": (r) =>
    regenesis(
      r,
      1,
      (b, s) => {
        const regen = r.ids.get("Regenesis")!;
        const [launch] = b.hq("seamless-launch");
        return go(raw(s, { type: "play_operation", cardId: launch! }), idle, [
          regen,
        ]);
      },
      [],
    ),
  "regenesis#1#b": (r) => regenesis(r, 3, (_b, s) => s, []),
  "regenesis#2": (r) =>
    regenesis(
      r,
      3,
      (b, s) => {
        const [pool] = b.remote("moon-pool", true);
        const fund = r.ids.get("Hedge Fund")!;
        const w = corpWindow(s);
        const t = go(
          raw(w, ability(w, pool)!),
          (x) => !x.pendingChoice,
          [fund, "choose-cards-done", "choose-cards-done", "decline"],
          (x) => {
            if (x.pendingChoice) debug("moon pool:", what(x));
            return undefined;
          },
        );
        r.snap("pool", t);
        return t;
      },
      ["hedge-fund"],
    ),

  "reina-roja-freedom-fighter#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "reina-roja-freedom-fighter");
    const tith = b.ice("tithonium", "hq", false);
    const takeover = b.scored("corp", "hostile-takeover");
    b.s.corp.credits = 0;
    // The run is stepped without walking on, so the approach of Tithonium is not skipped.
    let s = raw(b.s, { type: "basic_run", serverId: "hq" });
    let approached = false;
    for (let i = 0; i < 8 && s.run; i++) {
      debug("tithonium:", what(s));
      if (s.timingKey === "run.approachPaw") approached = true;
      if (offered(s, "rez_ice", tith).length || approached) {
        // Both players get to look: the Runner hands priority to the Corp once.
        if (!offered(s, "rez_ice", tith).length && legal(s, "pass_window")) {
          s = handOver(s);
        }
        break;
      }
      if (!legal(s, "pass_window")) break;
      s = handOver(s);
    }
    if (!approached)
      throw new Error("the approach of Tithonium was never reached");
    debug("tithonium:", what(s), JSON.stringify(legalActions(s)).slice(0, 400));
    const rez =
      offered(s, "rez_ice", tith).find((a) =>
        JSON.stringify(a).includes(takeover),
      ) ?? offered(s, "rez_ice", tith)[0];
    let done: GameState | undefined;
    if (rez) {
      // The Corp chooses to forfeit once it rezzes (CR 1.16.2e).
      done = go(
        raw(s, { type: "rez_ice", cardId: tith }),
        (x) => !x.pendingChoice,
        ["forfeit", takeover],
      );
    }
    r.fact("legal(rez)", Boolean(done) && Boolean(done!.cards[tith]!.rezzed));
    r.snap("rez", done ?? s);
  },

  "reina-roja-freedom-fighter#1#b": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "reina-roja-freedom-fighter");
    const wall = b.ice("ice-wall", "hq", false);
    r.snap("rez", rezOnApproach(run(b.s, "hq"), wall));
  },

  "revolver#1": (r) => revolver(r, false),
  "revolver#1#b": (r) => revolver(r, true),

  "rigging-up#1": (r) => riggingUp(r, "hyperbaric"),
  "rigging-up#2": (r) => riggingUp(r, "corroder"),
  "rigging-up#3": (r) => riggingUp(r, "revolver"),

  "running-hot#1": (r) => runningHot(r, { grip: ["sure-gamble"] }),
  "running-hot#2": (r) =>
    runningHot(r, { grip: ["sure-gamble"], filter: true }),
  "running-hot#3": (r) => runningHot(r, { grip: [] }),
  "running-hot#4": (r) =>
    runningHot(r, { grip: ["sure-gamble"], coreDamage: 5, end: true }),

  "scrubber#1": (r) => recurringForTrash(r, "scrubber"),
  "scrubber#2": (r) => trashCostCredits(r, "scrubber", "political-operative"),
  "scrubber#2#b": (r) => trashCostCredits(r, "scrubber", "salsette-slums"),

  "security-testing#1": (r) => {
    const b = new Board(r, "corp", 5);
    const testing = b.rig("security-testing");
    b.ice("ansel-1-0", "hq");
    b.hq("hedge-fund");
    b.s.runner.credits = 5;
    let s = runnerTurnBegins(b.s, ["server:hq"]);
    s.runner.credits = 5;
    r.snap("begin", s);
    const from = s.log.length;
    s = go(run(s, "hq"), encounterOrOver);
    s = letSubsFire(
      s,
      [testing, "decline", "choose-cards-done"],
      (x) =>
        !x.pendingChoice && (!x.run || x.timingKey === "run.jackOutWindow"),
    );
    s = go(s, idle, ["Security Testing", "security-testing"]);
    r.fact("accessed", accessedSince(s, from), "run");
    r.snap("run", s);
  },

  "security-testing#2": (r) => {
    const b = new Board(r, "corp", 5);
    b.rig("security-testing");
    b.rig("docklands-pass");
    b.hq("hedge-fund", "hedge-fund");
    b.s.runner.credits = 5;
    let s = runnerTurnBegins(b.s, ["server:hq"]);
    s.runner.credits = 5;
    r.snap("begin", s);
    let from = s.log.length;
    s = go(run(s, "hq"), idle, ["Security Testing", "security-testing"]);
    r.fact("accessed", accessedSince(s, from), "first");
    r.snap("first", s);
    from = s.log.length;
    s = go(run(s, "hq"), idle);
    r.fact("accessed", accessedSince(s, from), "second");
    r.snap("second", s);
  },

  "send-a-message#1": (r) => {
    const { s } = stolenMessage(r, "archer", (b) => {
      b.scored("corp", "hostile-takeover");
    });
    r.snap("steal", go(s, idle, ["accept"]));
  },

  "smartware-distributor#1": (r) => {
    const b = new Board(r, "runner", 5);
    const ware = b.rig("smartware-distributor");
    b.card(ware).hostedCredits = 2;
    const use = ability(b.s, ware);
    r.fact("legal(click)", Boolean(use));
    r.snap("click", use ? go(raw(b.s, use), idle) : b.s);
  },
};

/** Envelopment trashes itself; Ob Superheavy Logistics fetches Archer, which wants an agenda forfeited. */
function archerOb(r: Report, forfeit: boolean): void {
  const b = new Board(r, "runner", 5);
  b.identity("corp", OB);
  b.ice("envelopment", "hq");
  const takeover = b.scored("corp", "hostile-takeover");
  const [archer] = b.rd("archer");
  let s = go(run(b.s, "hq"), encounterOrOver);
  let declinable = false;
  s = go(
    raw(s, { type: "pass_window" }),
    (x) => !x.pendingChoice && (!x.run || x.timingKey === "run.jackOutWindow"),
    forfeit
      ? ["search", archer!, "install-dest:hq", takeover, "forfeit"]
      : ["search", archer!, "install-dest:hq", "decline"],
    (x) => {
      if (!x.pendingChoice) return undefined;
      debug("choice:", what(x));
      // The question about Archer's additional cost: an agenda to forfeit, or not.
      if (hasOption(x, takeover) && hasOption(x, "decline")) declinable = true;
      return undefined;
    },
  );
  if (!forfeit) r.fact("legal(trash)", declinable);
  r.snap("trash", s);
}

/** Overclock into Whitespace with a given credit pool. */
export function overclockWhitespace(
  r: Report,
  credits: number,
  firstSub: boolean,
): void {
  const b = new Board(r, "runner", credits);
  b.ice("whitespace", "hq");
  const [clock] = b.grip("overclock");
  let s = go(playRun(b.s, clock!, "hq"), encounterOrOver);
  if (!firstSub) {
    r.snap("run", go(raw(s, { type: "pass_window" }), idle));
    return;
  }
  // The subroutines are resolved one step at a time, looking for a state
  // between the first and the second.
  s = raw(s, { type: "pass_window" });
  let afterFirst: GameState | undefined;
  for (let i = 0; i < 20 && s.run; i++) {
    if (!afterFirst && s.runner.credits < credits - 1)
      afterFirst = cloneState(s);
    const next = legal(s, "continue_run") ?? legal(s, "pass_window");
    if (!next) break;
    s = raw(s, next);
  }
  if (!afterFirst) {
    r.cannotObserve(
      "counters(Overclock,credit)",
      "the engine resolves both of Whitespace's subroutines inside one step, and the run is over, with Overclock out of play, when the state can next be read",
    );
  }
  r.snap("sub", afterFirst ?? s);
  r.snap("end", go(s, idle));
}

/** Shiro's second subroutine and then the breach both access the top card of R&D. */
export function shiroTwice(r: Report, build: (b: Board) => void): void {
  const b = new Board(r, "runner", 5);
  build(b);
  b.ice("shiro", "rd");
  b.rd("hedge-fund");
  const from = b.s.log.length;
  let s = go(run(b.s, "rd"), encounterOrOver);
  // Shiro's first subroutine: the Corp puts the cards back in the order they were in.
  const order = s.corp.deck.slice(0, 3);
  s = go(
    raw(s, { type: "pass_window" }),
    settled,
    [...order.map((id) => `rd-arrange:${id}`), "breach", "gain"],
    (x) => {
      if (x.pendingChoice) debug("shiro:", what(x));
      return undefined;
    },
  );
  debug("shiro top:", s.corp.deck.slice(0, 3).join(","), order.join(","));
  r.fact("accessed", accessedSince(s, from));
  r.snap("run", s);
}

/** Sneakdoor Beta's run, then Red Team on Archives and on HQ. */
export function redTeam(r: Report): void {
  const b = new Board(r, "runner", 5);
  const team = b.rig("red-team");
  b.loaded(team, "hostedCredits", 12);
  const door = b.rig("sneakdoor-beta");
  b.hq("hedge-fund");
  let s = go(raw(b.s, ability(b.s, door)!), idle);
  r.snap("sneak", s);
  const onto = (server: string) =>
    offered(s, "use_paid_ability", team).find(
      (a) => (a as { serverId?: string }).serverId === server,
    );
  debug("red team:", JSON.stringify(offered(s, "use_paid_ability", team)));
  r.fact("legal(archives)", Boolean(onto("archives")), "archives");
  r.snap("archives", s);
  const hq = onto("hq");
  r.fact("legal(hq)", Boolean(hq), "hq");
  if (hq) s = go(raw(s, hq), idle);
  r.snap("hq", s);
}
