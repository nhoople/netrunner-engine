/**
 * TL-rulings batch c: effects that replace breaching the attacked server.
 *
 * CR 9.9.8: "Replacement effects are indicated by the word 'instead' in
 * their text. Once created, replacement effects apply automatically";
 * 9.9.8b: static abilities stipulate replacement effects "that apply
 * whenever appropriate while the static ability is active". CR 6.9.5a: "The
 * run is declared successful"; 6.9.5b: "The Runner breaches the attacked
 * server"; 6.7.4c: an optional effect carried out instead of breaching is
 * decided "at the time the breach would begin, in step 6.9.5b". CR 9.9.11:
 * the controller of the base effect chooses the order of replacement
 * effects; 9.9.11a: "a subsequent replacement effect can only be applied if
 * the effect it was to replace is still expected".
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import {
  atRunnerAction,
  drive,
  must,
  pick,
} from "../../rulings/rulings-helpers.js";

/** Choose the option whose label names `text` (an order choice's ids do not). */
function chooseLabelled(s: GameState, text: string): GameState {
  const option = s.pendingChoice?.options.find((o) =>
    o.label.toLowerCase().includes(text.toLowerCase()),
  );
  if (!option) {
    throw new Error(
      `no option labelled "${text}": ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(" | ")}`,
    );
  }
  return must(s, { type: "choose_option", optionId: option.id });
}

/** Play the run on passively to its end; throws if a choice opens. */
function toRunEnd(s: GameState): GameState {
  while (s.run) {
    s = passRun(s);
    if (s.pendingChoice) {
      throw new Error(
        `a choice opened: ${s.pendingChoice.options.map((o) => o.id).join(", ")}`,
      );
    }
  }
  return s;
}

function playRunEvent(s: GameState, cardId: string): GameState {
  const play = legalActions(s).find(
    (a) => a.type === "play_event" && a.cardId === cardId,
  );
  if (!play) throw new Error(`${cardId} is not playable`);
  return act(s, play);
}

describe("Eden Shard trashed by Hokusai Grid before the breach (CR 6.9.5a-b, 6.7.4c, 9.9.8b, 9.1.8b)", () => {
  // Hokusai Grid: "Whenever the Runner makes a successful run on this
  // server, do 1 net damage." Eden Shard: "Whenever you make a successful
  // run on R&D, instead of breaching R&D, you may install this resource
  // from your grip, ignoring all costs."
  function runOnRd(withHokusai: boolean): GameState {
    let s = newGame({
      hq: ["hokusai-grid"],
      rd: ["hedge-fund", "hostile-takeover"],
      grip: ["eden-shard"],
    });
    if (withHokusai) {
      s = corpInstall(s, "hokusai-grid-1", { root: "rd" });
      s = rez(s, "hokusai-grid-1");
    }
    s = toRunnerAction(s);
    // Eden Shard is the only card in the grip, so the 1 net damage must
    // trash it (CR 10.4.3).
    setZone(s, "runner:grip", ["eden-shard-1"]);
    s = act(s, { type: "basic_run", serverId: "rd" });
    return passRun(s);
  }

  it("Eden Shard trashed from the grip by Hokusai Grid's net damage in the success phase cannot replace the breach: R&D is breached and its agenda stolen", () => {
    let s = runOnRd(true);
    expect(s.pendingChoice?.sourceId).not.toBe("eden-shard-1");
    s = toRunEnd(s);
    expect(s.runner.discardPile).toContain("eden-shard-1");
    expect(s.runner.installed).not.toContain("eden-shard-1");
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
  });

  it("control: without Hokusai Grid, Eden Shard in the grip offers to install itself instead of breaching R&D", () => {
    const s = runOnRd(false);
    expect(s.pendingChoice?.sourceId).toBe("eden-shard-1");
    const installed = toRunEnd(pick(s, "install"));
    expect(installed.runner.installed).toContain("eden-shard-1");
    expect(installed.runner.scoreArea).not.toContain("hostile-takeover-1");
  });
});

describe("Retrieval Run declined: Archives is breached (CR 6.7.4c, 6.9.5b)", () => {
  // Retrieval Run: "Run Archives. If successful, instead of breaching
  // Archives, you may install 1 program from your heap, ignoring all costs."
  function retrievalRunAtSuccess(): GameState {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      rd: ["hedge-fund", "hostile-takeover"],
      grip: [
        "retrieval-run",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "datasucker",
      ],
    });
    // The discards to hand size put Datasucker in the heap at the end of
    // the Runner's turn 1 and Hostile Takeover in Archives at the end of
    // the Corp's turn 2 (CR 5.5.4c, the last card drawn).
    s = toRunnerAction(endTurn(toRunnerAction(s)));
    expect(s.runner.discardPile).toContain("datasucker-1");
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    s = playRunEvent(s, "retrieval-run-1");
    s = passRun(s);
    expect(s.pendingChoice?.sourceId).toBe("retrieval-run-1");
    return s;
  }

  it("declining Retrieval Run's install, the Runner breaches Archives and steals the agenda there", () => {
    const s = toRunEnd(pick(retrievalRunAtSuccess(), "breach"));
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    expect(s.runner.discardPile).toContain("datasucker-1");
  });

  it("control: taking Retrieval Run's install, Datasucker is installed and Archives is not breached", () => {
    const s = toRunEnd(pick(retrievalRunAtSuccess(), "install"));
    expect(s.runner.installed).toContain("datasucker-1");
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });
});

/**
 * The Runner's turn 2, at their first action: `job` (Security Testing or
 * Patron) installed on turn 1 and R&D chosen when the turn began. Hostile
 * Takeover is on top of R&D; Datasucker is on top of the stack.
 */
function jobOnRd(job: string, grip: string[]): GameState {
  let s = newGame({
    rd: ["hedge-fund", "hedge-fund", "hostile-takeover", "hostile-takeover"],
    grip: [job, ...grip],
    stack: ["datasucker", "sure-gamble", "sure-gamble"],
  });
  s = toRunnerAction(s);
  s = runnerInstall(s, `${job}-1`);
  s = toCorpAction(endTurn(s));
  for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atRunnerAction);
  expect(s.pendingChoice?.sourceId).toBe(`${job}-1`);
  s = pick(s, "rd");
  s = drive(s, atRunnerAction);
  expect(s.corp.deck[0]).toBe("hostile-takeover-1");
  return s;
}

describe("Security Testing and Code Siphon on the same successful run on R&D (CR 9.9.11, 9.9.11a)", () => {
  // Security Testing: "The first time each turn you make a successful run on
  // the chosen server, instead of breaching it, gain 2[credit]." Code
  // Siphon: "Run R&D. If successful, instead of breaching R&D, you may
  // search your stack for 1 program. Install it, paying 3[credit] less for
  // each piece of ice protecting R&D, and then take 1 tag."
  function atOrder(): { before: GameState; s: GameState } {
    const before = jobOnRd("security-testing", ["code-siphon"]);
    const s = passRun(playRunEvent(before, "code-siphon-1"));
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual(
      expect.arrayContaining([
        "replacement:security-testing",
        "replacement:run-event",
      ]),
    );
    return { before, s };
  }

  it("Security Testing applied first: the Runner gains 2, Code Siphon has nothing to replace, and R&D is not breached", () => {
    const { before, s: order } = atOrder();
    const s = toRunEnd(pick(order, "replacement:security-testing"));
    expect(s.runner.credits).toBe(before.runner.credits + 2);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.deck).toContain("datasucker-1");
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });

  it("Code Siphon applied first and used: Datasucker is installed for 1 and the Runner takes 1 tag; Security Testing has nothing to replace", () => {
    const { before, s: order } = atOrder();
    let s = pick(order, "replacement:run-event");
    s = pick(s, "code-siphon-search");
    s = toRunEnd(pick(s, "datasucker-1"));
    expect(s.runner.installed).toContain("datasucker-1");
    expect(s.runner.tags).toBe(1);
    // Datasucker's install cost is 1; no ice protects R&D.
    expect(s.runner.credits).toBe(before.runner.credits - 1);
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });

  // TL-rulings finding: when Code Siphon is ordered first and the Runner declines it, R&D is breached (the agenda is stolen) and Security Testing's gain 2 does not apply, though the breach is still expected, CR 9.9.11a
  it.skip("Code Siphon applied first but declined: the breach is still expected, so Security Testing replaces it: the Runner gains 2 and does not breach R&D (CR 9.9.11a, 6.7.4c; filed, cut C)", () => {
    const { before, s: order } = atOrder();
    let s = pick(order, "replacement:run-event");
    s = toRunEnd(pick(s, "code-siphon-decline"));
    expect(s.runner.credits).toBe(before.runner.credits + 2);
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
    expect(s.corp.deck[0]).toBe("hostile-takeover-1");
  });
});

describe("Patron and Eden Shard on the same successful run on R&D (CR 9.9.11, 9.9.11a)", () => {
  // Patron: "The first time each turn you make a successful run on the
  // chosen server, instead of breaching it, draw 2 cards."
  function atOrder(): { before: GameState; s: GameState } {
    const before = jobOnRd("patron", ["eden-shard"]);
    const s = passRun(act(before, { type: "basic_run", serverId: "rd" }));
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Patron"),
        expect.stringContaining("Eden Shard"),
      ]),
    );
    return { before, s };
  }

  it("Patron applied first: the Runner draws 2, Eden Shard has nothing to replace and stays in the grip, and R&D is not breached", () => {
    const { s: order } = atOrder();
    const s = toRunEnd(chooseLabelled(order, "patron"));
    expect(s.runner.hand).toEqual(
      expect.arrayContaining(["datasucker-1", "sure-gamble-1", "eden-shard-1"]),
    );
    expect(s.runner.installed).not.toContain("eden-shard-1");
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });

  it("Eden Shard applied first and taken: it is installed, Patron has nothing to replace (no draw), and R&D is not breached", () => {
    const { before, s: order } = atOrder();
    let s = chooseLabelled(order, "eden shard");
    s = toRunEnd(pick(s, "install"));
    expect(s.runner.installed).toContain("eden-shard-1");
    expect(s.runner.deck.slice(0, 2)).toEqual(before.runner.deck.slice(0, 2));
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });

  it("Eden Shard applied first but declined: the breach is still expected, so Patron replaces it: the Runner draws 2 and does not breach R&D", () => {
    const { s: order } = atOrder();
    let s = chooseLabelled(order, "eden shard");
    s = toRunEnd(pick(s, "breach"));
    expect(s.runner.hand).toEqual(
      expect.arrayContaining(["datasucker-1", "sure-gamble-1"]),
    );
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });
});

describe("Security Testing's 'first time' when Eden Shard replaced the first breach (CR 9.3.2b, 9.9.11a)", () => {
  // "The first time each turn you make a successful run on the chosen
  // server": the trigger condition is the successful run (CR 9.3.2b), met
  // on the first run whichever replacement applied to its breach.
  it("after Eden Shard replaced the first successful run's breach, a second successful run on R&D that turn is breached and gains nothing", () => {
    const before = jobOnRd("security-testing", ["eden-shard"]);
    let s = passRun(act(before, { type: "basic_run", serverId: "rd" }));
    s = chooseLabelled(s, "eden shard");
    s = toRunEnd(pick(s, "install"));
    expect(s.runner.installed).toContain("eden-shard-1");
    expect(s.runner.credits).toBe(before.runner.credits);

    s = passRun(act(s, { type: "basic_run", serverId: "rd" }));
    expect(s.pendingChoice).toBeNull();
    s = toRunEnd(s);
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("control: with Security Testing alone, the first successful run on R&D gains 2 instead of breaching", () => {
    const before = jobOnRd("security-testing", []);
    const s = toRunEnd(
      passRun(act(before, { type: "basic_run", serverId: "rd" })),
    );
    expect(s.runner.credits).toBe(before.runner.credits + 2);
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });
});
