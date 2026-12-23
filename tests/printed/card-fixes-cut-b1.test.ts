/**
 * Paired cut B1: card data fixes (CR audit program, slice Cut B1).
 *
 * Each describe block is one card, or one group of cards, that a cut B
 * findings row recorded as playing against its printed text, fixed in its
 * card JSON in paired cut B1 (CR 1.2.1: the card text wins over the model).
 * Each test names the printed behavior and fails on cards v1.148.5 unless it
 * says it is a guard.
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
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { getCardDef } from "../../src/cards/load.js";
import type { Effect } from "../../src/effects/ir/effect.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../effects/kind-coverage.js";
import {
  hostCard,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../helpers/setup.js";
import {
  corpTurn,
  fresh,
  installIce,
  installRoot,
  installRunner,
  runnerTurn,
  setIdentity,
  toHand,
} from "../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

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

function optionIds(s: GameState): string[] {
  return s.pendingChoice?.options.map((o) => o.id) ?? [];
}

/** The first `do` of `kind` anywhere in a card's abilities. */
function action(defId: string, kind: string): Effect {
  const walk = (tree: unknown): Effect | undefined => {
    if (!tree || typeof tree !== "object") return undefined;
    const node = tree as Record<string, unknown>;
    if (node.op === "do" && (node.action as { kind?: string })?.kind === kind) {
      return node as unknown as Effect;
    }
    for (const value of Object.values(node)) {
      const found = walk(value);
      if (found) return found;
    }
    return undefined;
  };
  const found = walk(getCardDef(defId));
  if (!found) throw new Error(`${defId} has no ${kind}`);
  return found;
}

/** The Runner at their first action, with credits to spare. */
function runnerAction(): GameState {
  const s = playToRunnerAction(createInitialState());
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

describe("Lionsmane (CR 1.16.11b, 6.1.5)", () => {
  it("Lionsmane's third subroutine: the Runner may jack out, the jack-out procedure, so Au Revoir pays its credit (CR 1.16.11b, 6.1.5)", () => {
    const { s, ice } = encountering("lionsmane", (b) => {
      putCard(b, "au-revoir", "runner:installed");
    });
    run(s, ice, subroutine("lionsmane", 2));
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toEqual(["unless-pay", "unless-instruction"]);
    const credits = s.runner.credits;
    const after = choose(s, "unless-pay");
    // "Whenever you jack out, gain 1[credit]" (Au Revoir).
    expect(after.runner.credits).toBe(credits + 1);
    expect(after.run?.endedTheRun ?? true).toBe(true);
  });

  it("when the Runner cannot jack out, Lionsmane offers no choice: the net damage resolves (CR 1.16.11b)", () => {
    const { s, ice } = encountering("lionsmane");
    // Armored Servers: each use adds 1 card from the grip to the cost to
    // jack out; one more than the grip holds cannot be paid (CR 1.16.10c).
    const armored = putCard(s, "armored-servers", "corp:score").id;
    const activate = action(
      "armored-servers",
      "armored_servers_activate_this_run",
    );
    for (let i = 0; i <= s.runner.hand.length; i++) run(s, armored, activate);
    run(s, ice, subroutine("lionsmane", 2));
    expect(optionIds(s)).not.toContain("unless-pay");
    expect(optionIds(s)).not.toContain("jack-out");
  });
});

describe("Flip Switch (CR 6.1.5)", () => {
  it("Flip Switch's [trash] ability jacks the Runner out, so Au Revoir pays its credit (CR 6.1.5)", () => {
    const { s } = encountering("ice-wall", (b) => {
      putCard(b, "au-revoir", "runner:installed");
      putCard(b, "flip-switch", "runner:installed", { id: "fs" });
    });
    const credits = s.runner.credits;
    const after = must(s, use("fs", "flip-switch-jack-out"));
    expect(after.runner.credits).toBe(credits + 1);
    expect(after.runner.discardPile).toContain("fs");
  });
});

describe("Maglectric Rapid (748 Mod) (CR 1.16.11a)", () => {
  it("trashing Maglectric Rapid derezzes 1 installed Corp card: no Decline once it is trashed (CR 1.16.11a, 8.1.3)", () => {
    const s = runnerTurn(fresh());
    installRunner(s, "maglectric-rapid-748-mod", "mag");
    installIce(s, "ice-wall", "iw", "hq", true);
    coversKind("derez_installed");
    run(s, "mag", action("maglectric-rapid-748-mod", "derez_installed"));
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toEqual(["derez:iw"]);
    const before = snapshot(s);
    const after = choose(s, "derez:iw");
    expectStateDelta(before, after, { "cards.iw.rezzed": { to: false } });
  });
});

describe("Hermes (CR 1.15.2, 8.1.1)", () => {
  it("Hermes: the Runner adds 1 unrezzed Corp card to HQ, and sees it only by where it is (CR 1.15.2, 8.1.1, 10.2.2a)", () => {
    const s = runnerTurn(fresh());
    installRunner(s, "hermes", "her");
    installIce(s, "ice-wall", "iw-rezzed", "hq", true);
    installRoot(s, "pad-campaign", "pad", false);
    run(s, "her", getCardDef("hermes").onAgendaScoredOrStolen!);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toEqual(["hq:pad"]);
    expect(s.pendingChoice?.options[0]?.label).not.toContain("PAD Campaign");
    const after = choose(s, "hq:pad");
    expect(after.corp.hand).toContain("pad");
  });

  it("Hermes fires when the Corp scores an agenda: an installed Runner card's scored-or-stolen ability (CR 1.2.1)", () => {
    let s = corpTurn(fresh());
    installRunner(s, "hermes", "her");
    installRoot(s, "pad-campaign", "pad", false);
    const agenda = installRoot(s, "hostile-takeover", "ht", false);
    agenda.advancementCounters = 2;
    s.timingKey = "corp.actionPaw";
    s = must(s, { type: "score_agenda", cardId: "ht" });
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toEqual(["hq:pad"]);
  });
});

describe("Mycoweb (CR 1.2.1)", () => {
  it("Mycoweb's first subroutine installs only a piece of ice from Archives (CR 1.2.1)", () => {
    const s = corpTurn(fresh());
    installIce(s, "mycoweb", "myco", "hq");
    putCard(s, "ice-wall", "corp:archives", { id: "iw" });
    putCard(s, "pad-campaign", "corp:archives", { id: "pad" });
    run(s, "myco", subroutine("mycoweb", 0));
    expect(optionIds(s)).toEqual(["choose-card:iw", "choose-cards-done"]);
  });
});

describe("IP Enforcement (CR 8.6.2a)", () => {
  it("IP Enforcement's play cost is X: the Corp pays X credits and removes exactly X tags, with no second choice (CR 8.6.2a, 1.16.1)", () => {
    let s = corpTurn(fresh(), 10);
    s.runner.tags = 3;
    toHand(s, "corp", "ip-enforcement", "ip");
    s = must(s, { type: "play_operation", cardId: "ip" });
    // X is at most the Runner's tags.
    expect(optionIds(s)).toEqual([
      "play-cost-x:0",
      "play-cost-x:1",
      "play-cost-x:2",
      "play-cost-x:3",
    ]);
    s = choose(s, "play-cost-x:2");
    expect(s.corp.credits).toBe(8);
    expect(s.runner.tags).toBe(1);
  });
});

describe("one sentence, one instruction (CR 9.11.3)", () => {
  it("each one-sentence seq the cut B1 sweep found resolves as one instruction (CR 9.11.3)", () => {
    const cards = [
      "acacia",
      "anthill-excavation-contract",
      "breached-dome",
      "build-script",
      "dewi-subrotoputri-pedagogical-dhalang",
      "geothermal-fracking",
      "green-level-clearance",
      "hard-at-work",
      "hoshiko-shiro-untold-protagonist",
      "liza-talking-thunder-prominent-legislator",
      "meridian",
      "nebula-talent-management-making-stars",
      "palana-agroplex",
      "process-automation",
      "public-health-portal",
      "time-bomb",
      "virtual-intelligence-p-i-you-can-call-me-vic",
      "vulture-fund",
      "wyldside",
      "zer0",
    ];
    const missing = cards.filter(
      (id) => !JSON.stringify(getCardDef(id)).includes('"oneInstruction":true'),
    );
    expect(missing).toEqual([]);
  });
});

describe("mandatory installs (CR 1.2.1)", () => {
  it("Red Level Clearance's install mode installs 1 card from HQ with no way to decline (CR 1.2.1)", () => {
    const s = corpTurn(fresh());
    toHand(s, "corp", "pad-campaign", "pad");
    putCard(s, "red-level-clearance", "corp:hq", { id: "rlc" });
    run(s, "rlc", action("red-level-clearance", "install_corp_card"));
    expect(optionIds(s)).toEqual(["choose-card:pad"]);
  });

  it("Vaporframe Fabricator's click ability installs 1 card from HQ with no way to decline (CR 1.2.1)", () => {
    const s = corpTurn(fresh());
    installRoot(s, "vaporframe-fabricator", "vf", true);
    toHand(s, "corp", "pad-campaign", "pad");
    run(s, "vf", action("vaporframe-fabricator", "install_corp_card"));
    expect(optionIds(s)).toEqual(["choose-card:pad"]);
  });

  it("Project Ingatan installs 1 card from Archives with no way to decline (CR 1.2.1)", () => {
    const s = corpTurn(fresh());
    putCard(s, "project-ingatan", "corp:hq", { id: "pi" });
    putCard(s, "pad-campaign", "corp:archives", { id: "pad" });
    run(s, "pi", action("project-ingatan", "install_corp_card"));
    expect(optionIds(s)).toEqual(["choose-card:pad"]);
  });
});

describe("Synapse Global (CR 1.21.3)", () => {
  it("Synapse Global reveals the card it installs from HQ, because its text says so (CR 1.21.3)", () => {
    let s = corpTurn(fresh(), 0);
    setIdentity(s, "corp", "synapse-global-faster-than-thought");
    toHand(s, "corp", "adonis-campaign", "adonis");
    run(
      s,
      s.corp.identityId,
      action(
        "synapse-global-faster-than-thought",
        "may_install_from_hq_ignore_costs",
      ),
    );
    s = choose(s, "choose-card:adonis");
    s = choose(s, s.pendingChoice!.options[0]!.id);
    expect(
      (s.reveals ?? []).some((r) =>
        r.cards.some((c) => c.defId === "adonis-campaign"),
      ),
    ).toBe(true);
  });
});

describe("install-only-on limits (CR 1.13.6c)", () => {
  function grip(defId: string): { s: GameState; id: string } {
    const s = runnerAction();
    putCard(s, "ice-wall", "server:hq:ice", { id: "unrezzed" });
    const rezzed = putCard(s, "enigma", "server:rd:ice", { id: "rezzed" });
    rezzed.rezzed = true;
    rezzed.faceup = true;
    const id = putCard(s, defId, "runner:grip").id;
    return { s, id };
  }
  const installs = (s: GameState, id: string) =>
    legalActions(s)
      .filter((a) => a.type === "basic_install" && a.cardId === id)
      .map((a) => JSON.stringify((a as { destination: unknown }).destination));

  it("Egret installs only on rezzed ice, from its card data (CR 1.13.6c)", () => {
    const { s, id } = grip("egret");
    expect(getCardDef("egret").installOnIce).toBe("rezzed");
    expect(installs(s, id)).toEqual(['{"kind":"host_ice","iceId":"rezzed"}']);
  });

  it("Parasite installs only on rezzed ice (CR 1.13.6c)", () => {
    expect(getCardDef("parasite").installOnIce).toBe("rezzed");
  });

  it("Bishop installs in the rig; its click ability hosts it on ice (CR 1.2.1)", () => {
    const { s, id } = grip("bishop");
    expect(installs(s, id)).toEqual(['{"kind":"installed"}']);
  });

  it("The Personal Touch cannot be installed with no icebreaker installed (CR 1.13.6c)", () => {
    const { s, id } = grip("the-personal-touch");
    expect(installs(s, id)).toEqual([]);
    putCard(s, "corroder", "runner:installed");
    expect(installs(s, id).length).toBeGreaterThan(0);
  });
});

describe("Lightning Laboratory (CR 1.2.4, 1.15.2e)", () => {
  it("Lightning Laboratory derezzes exactly 2 pieces of ice when the turn ends, from its card data (CR 1.2.4, 1.15.2e)", () => {
    expect(
      getCardDef("lightning-laboratory").derezIceProtectingServerWhenTurnEnds,
    ).toEqual({ count: 2 });
  });
});

describe("realloc() (CR 1.16.2a), a guard", () => {
  it("realloc() gains the printed rez cost of each piece of ice it derezzes; it passes on both pins (CR 1.16.2a)", () => {
    const s = corpTurn(fresh(), 0);
    installIce(s, "enigma", "en", "hq", true);
    putCard(s, "realloc", "corp:hq", { id: "rl" });
    run(s, "rl", {
      op: "do",
      action: { kind: "resolve_realloc", iceIds: ["en"] },
    });
    expect(s.corp.credits).toBe(getCardDef("enigma").rezCost);
    expect(s.cards.en!.rezzed).toBe(false);
  });
});

describe("Autoscripter (CR 1.2.1)", () => {
  it("a program installed from the heap gives no click: Autoscripter counts a program from the grip during the Runner's turn (CR 1.2.1)", () => {
    let s = runnerAction();
    putCard(s, "autoscripter", "runner:installed");
    putCard(s, "clone-chip", "runner:installed", { id: "cc" });
    putCard(s, "corroder", "runner:heap", { id: "cor" });
    s.timingKey = "runner.actionPaw";
    const clicks = s.runner.clicks;
    s = must(s, use("cc", "clone-chip-install"));
    expect(s.cards.cor!.zone).toBe("runner:installed");
    expect(s.runner.clicks).toBe(clicks);
  });

  it("a guard: the first program the Runner installs from the grip on their turn gains a click; it passes on both pins (CR 1.2.1)", () => {
    let s = runnerAction();
    putCard(s, "autoscripter", "runner:installed");
    const gb = putCard(s, "gordian-blade", "runner:grip").id;
    const clicks = s.runner.clicks;
    s = must(s, {
      type: "basic_install",
      cardId: gb,
      destination: { kind: "installed" },
    });
    // The install action spends a click; Autoscripter gives it back.
    expect(s.runner.clicks).toBe(clicks);
  });
});

describe("Detente (CR 1.16.1)", () => {
  it("Detente's click ability costs adding 2 hosted cards to HQ: with 1 hosted card it cannot be used (CR 1.16.1)", () => {
    const s = runnerAction();
    putCard(s, "detente", "runner:installed", { id: "det" });
    hostCard(s, "hedge-fund", "det", { faceup: true });
    expect(offered(s, use("det", "detente-return-access"))).toBe(false);
    hostCard(s, "hedge-fund", "det", { faceup: true });
    expect(offered(s, use("det", "detente-return-access"))).toBe(true);
  });
});

describe("Recon Drone (CR 1.16.1)", () => {
  it("Recon Drone's X credits are a cost in its card data (CR 1.16.1)", () => {
    const ab = getCardDef("recon-drone").paidAbilities?.[0];
    expect(ab?.cost).toEqual({ creditsX: true, trashSelf: true });
  });
});

describe("Daily Quest (CR 5.6.2a)", () => {
  function dailyQuest(): GameState {
    const s = corpTurn(fresh(), 10);
    installRoot(s, "daily-quest", "dq", false);
    return s;
  }

  it("Daily Quest cannot be rezzed during the Corp's draw phase: only during their action phase (CR 5.6.2a)", () => {
    const s = dailyQuest();
    s.turnPhase = "corp_draw";
    s.timingKey = "corp.drawPaw";
    const r = applyAction(s, { type: "rez_asset", cardId: "dq" });
    expect(r.ok).toBe(false);
    expect(s.cards.dq!.rezzed).toBe(false);
  });

  it("Daily Quest can be rezzed during the Corp's action phase (CR 5.6.2a)", () => {
    const s = dailyQuest();
    s.turnPhase = "corp_action";
    s.timingKey = "corp.actionPaw";
    const after = must(s, { type: "rez_asset", cardId: "dq" });
    expect(after.cards.dq!.rezzed).toBe(true);
  });
});

describe("Tithonium and Biawak (CR 1.16.2e)", () => {
  /** The Corp approached by a run on HQ, with `defId` unrezzed on HQ. */
  function approached(defId: string): GameState {
    const s = runnerAction();
    installIce(s, defId, "ice", "hq", false);
    putCard(s, "hostile-takeover", "corp:score", { id: "ag" }).faceup = true;
    s.corp.credits = 0;
    return startRunAt(s, "hq", "approach_ice", 0, { step: "run.approachPaw" });
  }

  it("Tithonium can be rezzed with 0 credits by forfeiting an agenda instead of paying its rez cost (CR 1.16.2e)", () => {
    let s = approached("tithonium");
    s = must(s, { type: "rez_ice", cardId: "ice" });
    s = choose(s, "rez-forfeit:ag");
    expect(s.cards.ice!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
    expect(s.corp.scoreArea).not.toContain("ag");
  });

  it("Biawak's forfeit pays 10 of its rez cost; the Corp pays the rest in credits (CR 1.16.2e)", () => {
    let s = approached("biawak");
    const rest = getCardDef("biawak").rezCost! - 10;
    s.corp.credits = rest + 1;
    s = must(s, { type: "rez_ice", cardId: "ice" });
    s = choose(s, "rez-forfeit:ag");
    expect(s.cards.ice!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(1);
  });
});
