/**
 * TL-rulings batch d: installs an earlier session saw and did not test
 * (items 3, 4, 5, 6, 8, 11, 12 and 15 of the batch).
 *
 * Each expected value comes from the Comprehensive Rules (v26.03) and the
 * card's printed text, quoted at each describe.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";
import { drive, must, optionIds, pick } from "../../rulings/rulings-helpers.js";

const notRun = (s: GameState) => !s.run;

/** Choose the option whose id holds `part` when one is offered; else take the first. */
function tryPick(s: GameState, part: string): GameState {
  const ids = optionIds(s);
  const id = ids.find((o) => o.includes(part)) ?? ids[0]!;
  return must(s, { type: "choose_option", optionId: id });
}

// ---------------------------------------------------------------------------
// Item 3: "cannot install" against a "may install".
// CR 1.2.2: "If a rule or ability directs something to happen, but another
// effect states that it cannot happen, the 'cannot' ability takes
// precedence."
// ---------------------------------------------------------------------------

describe("Jua's 'cannot install' beats Mutual Favor's 'you may install' (CR 1.2.2)", () => {
  // Jua: "When the Runner encounters this ice, they cannot install cards for
  // the remainder of the turn." Mutual Favor: "Search your stack for 1
  // icebreaker and reveal it. ... If you made a successful run this turn,
  // you may install that program. If you do not, add it to your grip."
  function afterRun(server: "hq" | "rd"): GameState {
    let s = newGame({
      hq: ["jua"],
      grip: ["mutual-favor"],
      stack: ["corroder"],
    });
    s = corpInstall(s, "jua-1", { ice: "hq" });
    s = endTurn(s);
    // The run reaches its breach, so it is successful (CR 6.9.5).
    s = startRun(s, server, "breach", null, { rez: ["jua-1"] });
    s = passRun(s);
    s = play(s, "mutual-favor-1");
    s = pick(s, "corroder-1");
    // The Runner tries to install Corroder if asked at all.
    for (let i = 0; i < 3 && s.pendingChoice; i++) s = tryPick(s, "install");
    return s;
  }

  it("after encountering Jua, Mutual Favor's found icebreaker is not installed and goes to the grip", () => {
    const s = afterRun("hq");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:grip");
    expect(engineIdView(s, "runner").self.installed).not.toContain(
      "corroder-1",
    );
  });

  it("control: after a successful run with no Jua encounter, Mutual Favor installs the icebreaker", () => {
    const s = afterRun("rd");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
  });
});

describe("Signal Jamming's 'cannot be installed' beats Brân 1.0's 'you may install' (CR 1.2.2)", () => {
  // Signal Jamming: "[trash]: Cards cannot be installed until the end of the
  // run. Use this ability only during a run on this server." Brân 1.0:
  // "[subroutine] You may install 1 piece of ice from HQ or Archives
  // directly inward from this ice, ignoring all costs."
  function runIntoBran(useJamming: boolean): GameState {
    let s = newGame({ hq: ["signal-jamming", "bran-1-0", "ice-wall"] });
    s = corpInstall(s, "signal-jamming-1", { root: "hq" });
    s = rez(s, "signal-jamming-1");
    s = corpInstall(s, "bran-1-0-1", { ice: "hq" });
    // Brân 1.0 costs 6 to rez; how the Corp got the credits is not the point.
    s.corp.credits = 10;
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bran-1-0-1"] });
    // The Runner passes; the Corp has priority in the encounter's window.
    s = must(s, { type: "pass_window" });
    if (useJamming) {
      s = must(s, {
        type: "use_paid_ability",
        cardId: "signal-jamming-1",
        abilityId: "signal-jamming-forbid",
      });
    }
    // No subroutine is broken; Brân's first subroutine resolves. The Corp
    // tries to install the Ice Wall if asked.
    s = drive(s, notRun);
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      s = tryPick(s, "ice-wall-1");
      s = drive(s, notRun);
    }
    return s;
  }

  it("after Signal Jamming is used, Brân 1.0's subroutine installs no ice", () => {
    const s = runIntoBran(true);
    expect(s.servers.hq.ice).toEqual(["bran-1-0-1"]);
    expect(s.corp.hand).toContain("ice-wall-1");
  });

  it("control: without Signal Jamming, Brân 1.0's subroutine installs the Ice Wall inward from it", () => {
    const s = runIntoBran(false);
    expect(s.servers.hq.ice).toEqual(["bran-1-0-1", "ice-wall-1"]);
  });
});

// ---------------------------------------------------------------------------
// Item 4: install triggers and the rez step of an install-and-rez.
// CR 8.5.15: "the Corp first installs the card normally. After the
// installation is complete, the Corp rezzes the card." CR 8.1.2e: "the Corp
// pays its rez cost ..., a checkpoint occurs ..., then the Corp turns the
// card faceup." CR 9.6.5b, example (Architect Deployment Test): the
// checkpoint after paying the rez cost "is the checkpoint that processes
// that a card was installed". So a "when installed" ability resolves after
// the rez cost is paid, and cannot pay it. CR 1.16.4b: "If they cannot [pay],
// the card is not ... rezzed."
// ---------------------------------------------------------------------------

describe("an install trigger resolves after the rez cost of an install-and-rez is paid (CR 8.5.15, 8.1.2e, 9.6.5b)", () => {
  // Haas-Bioroid: Engineering the Future: "The first time you install a card
  // each turn, gain 1[credit]." Eminent Domain: "[click], 1[credit], reveal
  // and trash this agenda from HQ: Install and rez 1 card from HQ, paying a
  // total of 5[credit] less." Tollbooth: rez cost 8. Protecting HQ with no
  // ice it costs 0 to install, so all 5 come off the rez cost (CR 1.16.2f):
  // 3 to rez.
  function installAndRezTollbooth(credits: number): GameState {
    let s = newGame({
      hq: ["eminent-domain", "tollbooth"],
      corpIdentity: "haas-bioroid-engineering-the-future",
    });
    // The Corp's pool before the ability; how it got there is not the point.
    s.corp.credits = credits;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "eminent-domain-1",
      abilityId: "eminent-expend",
    });
    s = pick(s, "tollbooth-1");
    s = pick(s, "install-dest:hq");
    // 0 off the install cost, 5 off the rez cost.
    s = pick(s, "split-install:0");
    return s;
  }

  it("with 1 credit short of the rez cost, the card is installed but not rezzed, and the install credit comes after", () => {
    // 3 credits: 1 pays Eminent Domain, leaving 2 for a rez cost of 3.
    const s = installAndRezTollbooth(3);
    expect(s.servers.hq.ice).toEqual(["tollbooth-1"]);
    expect(s.cards["tollbooth-1"]!.rezzed).toBe(false);
    expect(
      engineIdView(s, "runner").servers.find((x) => x.id === "hq")!.ice,
    ).toMatchObject([{ id: "tollbooth-1", rezzed: false }]);
    // 3 − 1 (Eminent Domain) + 1 (Engineering the Future).
    expect(s.corp.credits).toBe(3);
  });

  it("control: with the rez cost in the pool, the card is installed and rezzed", () => {
    // 4 credits: 1 pays Eminent Domain, 3 pay the rez cost, then +1.
    const s = installAndRezTollbooth(4);
    expect(s.cards["tollbooth-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Item 5: A Teia with one remote.
// A Teia: IP Recovery: "Limit 2 remote servers. The first time each turn you
// install a card in the root of or protecting a remote server, you may
// install 1 card from HQ in the root of or protecting another remote
// server, ignoring all costs."
// ---------------------------------------------------------------------------

describe("A Teia: IP Recovery with one remote server (printed text; CR 4.6.6j)", () => {
  function firstRemote(): GameState {
    const s = newGame({
      hq: ["pad-campaign", "hostile-takeover", "jinja-city-grid"],
      corpIdentity: "a-teia-ip-recovery",
    });
    return corpInstall(s, "pad-campaign-1", "new");
  }

  it("the first install in a remote lets the Corp install a card from HQ in a second, new remote, ignoring all costs", () => {
    let s = firstRemote();
    const before = snapshot(s);
    s = pick(s, "choose-card:hostile-takeover-1");
    // The only remote is the one just installed in; "another remote server"
    // is a new one, which the limit of 2 allows.
    expect(s.pendingChoice?.options ?? []).toHaveLength(1);
    s = must(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    const remotes = Object.values(s.servers).filter(
      (server) => server.kind === "remote",
    );
    expect(remotes).toHaveLength(2);
    const second = remotes.find((server) =>
      server.root.includes("hostile-takeover-1"),
    );
    expect(second).toBeDefined();
    expect(second!.root).not.toContain("pad-campaign-1");
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("with two remote servers, the Corp cannot create a third (Limit 2 remote servers)", () => {
    let s = firstRemote();
    s = pick(s, "choose-card:hostile-takeover-1");
    s = must(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    s = toCorpAction(s);
    const newRemote = (a: Action) =>
      a.type === "basic_install" && a.destination.kind === "new_remote";
    expect(legalActions(s).some(newRemote)).toBe(false);
    expect(
      applyAction(s, {
        type: "basic_install",
        cardId: "jinja-city-grid-1",
        destination: { kind: "new_remote" },
      }).ok,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Item 6: Humanoid Resources.
// "[click][click][click], [trash]: Gain 4[credit] and draw 3 cards. Install
// up to 2 cards from HQ (one at a time). You may play 1 operation from HQ."
// CR 1.16.4a: install and play costs apply "unless that ability stipulates
// otherwise". CR 1.16.6b: ice costs 1 credit per ice already protecting the
// server. CR 8.6.2: playing an operation requires paying its play cost.
// ---------------------------------------------------------------------------

describe("Humanoid Resources gains 4, draws 3, installs up to 2 paying their costs and plays an operation paying its cost (CR 1.16.4a, 1.16.6b, 8.6.2)", () => {
  it("installs two ice on HQ (0 then 1 credit) and plays Hedge Fund (5 to gain 9)", () => {
    let s = newGame({
      hq: ["humanoid-resources", "ice-wall", "ice-wall", "hedge-fund"],
    });
    s = corpInstall(s, "humanoid-resources-1", "new");
    s = rez(s, "humanoid-resources-1");
    s = toCorpAction(endTurn(s));
    const before = snapshot(s);
    s = must(s, {
      type: "use_paid_ability",
      cardId: "humanoid-resources-1",
      abilityId: "humanoid-resources-main",
    });
    s = pick(s, "choose-card:ice-wall-1");
    s = pick(s, "install-dest:hq");
    s = pick(s, "choose-card:ice-wall-2");
    s = pick(s, "install-dest:hq");
    s = pick(s, "play:hedge-fund-1");
    s = drive(s, (x) => x.timingKey !== "corp.takeAction" && !x.pendingChoice);
    expect(s.pendingChoice).toBeFalsy();
    // Index 0 is the outermost position; the second ice goes outermost (CR 4.6.9d).
    expect(s.servers.hq.ice).toEqual(["ice-wall-2", "ice-wall-1"]);
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["humanoid-resources-1", "hedge-fund-1"]),
    );
    // +4, −0 and −1 for the ice, −5 + 9 for Hedge Fund. Three cards drawn,
    // three left HQ. Three clicks spent.
    expectStateDelta(before, s, {
      "corp.credits": 4 - 0 - 1 - 5 + 9,
      "corp.clicks": -3,
    });
    expect(s.corp.hand).toHaveLength(before.corp.hand.length + 3 - 3);
  });
});

// ---------------------------------------------------------------------------
// Item 8: Diwan with the Corp at 0 credits.
// Diwan: "When you install this program, choose a server. As an additional
// cost to install a card in the root of or protecting that server, the Corp
// must pay 1[credit]." CR 1.16.10b: "If they cannot pay for all of the costs
// at once, then they do not pay any of the costs and the corresponding
// effects cannot occur." CR 1.16.5c: "If a player is directed to ignore 'all
// costs', all elements of the relevant cost are removed, including
// additional costs, so that the total cost becomes 0."
// ---------------------------------------------------------------------------

describe("Diwan on HQ with the Corp at 0 credits (CR 1.16.10b, 1.16.5c, 1.16.4c)", () => {
  function diwanOnHq(hq: string[]): GameState {
    let s = newGame({ hq, grip: ["diwan"] });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "diwan-1");
    s = pick(s, "diwan:hq");
    return toCorpAction(endTurn(s));
  }

  it("the Corp cannot install the first ice protecting HQ, which costs 0 plus Diwan's 1", () => {
    const s = diwanOnHq(["ice-wall"]);
    // The Corp's pool is empty; how it was spent is not the point.
    s.corp.credits = 0;
    const onHq: Action = {
      type: "basic_install",
      cardId: "ice-wall-1",
      destination: { kind: "protect", serverId: "hq" },
    };
    expect(
      legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(onHq)),
    ).toBe(false);
    expect(applyAction(s, onHq).ok).toBe(false);
  });

  it("control: at 0 credits the Corp may install the first ice protecting R&D, which Diwan does not tax", () => {
    let s = diwanOnHq(["ice-wall"]);
    s.corp.credits = 0;
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    expect(s.servers.rd.ice).toEqual(["ice-wall-1"]);
  });

  it("Building Blocks, which ignores all costs, installs and rezzes a barrier protecting HQ with the Corp at 0 credits", () => {
    // Building Blocks: "Reveal a barrier from HQ. Install and rez it,
    // ignoring all costs." Play cost 5: the Corp has 5, then 0.
    let s = diwanOnHq(["building-blocks", "ice-wall"]);
    s.corp.credits = 5;
    s = play(s, "building-blocks-1");
    s = pick(s, "choose-card:ice-wall-1");
    s = pick(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Item 11: Jinja City Grid's drawn ice, and its install cost floor.
// Jinja City Grid: "Whenever you draw a piece of ice, you may reveal it and
// install it protecting this server, paying 4[credit] less." CR 8.4.2: "a
// player sets aside that many cards from the top of their deck facedown.
// The cards are then considered drawn ... When resolving any such abilities
// is complete, the set-aside cards are added to their owner's hand." CR
// 1.16.2a: "if the value determined by this process is less than 0, set the
// value to 0."
// ---------------------------------------------------------------------------

describe("Jinja City Grid: the drawn ice is set aside facedown while it asks, and costs no less than 0 (CR 8.4.2, 8.4.5, 1.16.2a)", () => {
  /** Jinja in a remote with one ice, then the Corp draws an Ice Wall. */
  function drawIceUnderJinja(): GameState {
    let s = newGame({
      hq: ["jinja-city-grid", "enigma"],
      rd: ["hedge-fund", "ice-wall"],
    });
    s = corpInstall(s, "jinja-city-grid-1", "new");
    s = rez(s, "jinja-city-grid-1");
    s = corpInstall(s, "enigma-1", { ice: "remote-1" });
    return act(s, { type: "basic_draw" });
  }

  it("while Jinja asks, the drawn ice is set aside facedown, out of HQ, and the Runner sees no title", () => {
    const s = drawIceUnderJinja();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:set-aside");
    expect(s.corp.hand).not.toContain("ice-wall-1");
    const runnerSees = engineIdView(s, "runner").setAside.find(
      (c) => c.id === "ice-wall-1",
    );
    expect(runnerSees).toMatchObject({ faceup: false, title: null });
    const corpSees = engineIdView(s, "corp").setAside.find(
      (c) => c.id === "ice-wall-1",
    );
    expect(corpSees?.title).toBe("Ice Wall");
  });

  it("installed with Jinja behind 1 ice, the ice costs 1 − 4, so 0: the Corp's credits do not change", () => {
    let s = drawIceUnderJinja();
    const before = snapshot(s);
    s = pick(s, "accept");
    // The Corp may trash ice there first (CR 8.5.6b); it does not.
    s = pick(s, "install-dest:remote-1");
    // Index 0 is the outermost position; a new ice goes outermost (CR 4.6.9d).
    expect(s.servers["remote-1"]!.ice).toEqual(["ice-wall-1", "enigma-1"]);
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("declined, the drawn ice is added to HQ (CR 8.4.5c)", () => {
    let s = drawIceUnderJinja();
    const handCount = engineIdView(s, "runner").opponent.handCount;
    s = pick(s, "decline");
    expect(s.corp.hand).toContain("ice-wall-1");
    expect(engineIdView(s, "runner").opponent.handCount).toBe(handCount + 1);
  });
});

// ---------------------------------------------------------------------------
// Item 12: Off the Books asks where to install.
// Off the Books: "you may remove 1 hosted agenda counter to search R&D for 1
// card and reveal it. ... You may install that card, ignoring all costs."
// CR 4.6.6a: "Whenever a Corp installs an agenda, asset, ice, or upgrade,
// they must choose a destination server for that card." CR 8.5.16b: "Choose
// and declare the install destination."
// ---------------------------------------------------------------------------

describe("Off the Books lets the Corp choose where the found card is installed (CR 4.6.6a, 8.5.16b)", () => {
  /** Score Off the Books with 1 agenda counter, with a remote holding Jinja City Grid. */
  function offTheBooksSearch(): GameState {
    let s = newGame({
      hq: ["off-the-books", "jinja-city-grid"],
      rd: ["hedge-fund", "hedge-fund", "pad-campaign", "ice-wall", "tollbooth"],
    });
    // Four advances cost 4; how the Corp got the credits is not the point.
    s.corp.credits = 10;
    s = corpInstall(s, "off-the-books-1", "new");
    s = advance(s, "off-the-books-1");
    s = advance(s, "off-the-books-1");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "jinja-city-grid-1", "new");
    s = advance(s, "off-the-books-1");
    s = advance(s, "off-the-books-1");
    // 4 counters on a 3: Dividends 1 puts 1 agenda counter on it.
    s = score(s, "off-the-books-1");
    // The default Corp identity offers a choice on scoring; the Corp declines.
    if (s.pendingChoice) s = pick(s, "decline");
    // To the end of the discard phase, where Off the Books asks.
    s = drive(s, () => false);
    s = pick(s, "search");
    return s;
  }

  it("an asset found can go in a new remote or the root of the remote holding Jinja City Grid: the Corp is asked", () => {
    let s = offTheBooksSearch();
    s = pick(s, "pad-campaign-1");
    s = pick(s, "install-found");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.cards["pad-campaign-1"]!.zone).not.toMatch(/^server:/);
    expect(optionIds(s).length).toBeGreaterThan(1);
    expect(optionIds(s).some((id) => id.includes("remote-2"))).toBe(true);
  });

  it("an ice found can be installed protecting HQ, a central server, at the Corp's choice", () => {
    let s = offTheBooksSearch();
    s = pick(s, "ice-wall-1");
    s = pick(s, "install-found");
    s = pick(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
  });
});

// ---------------------------------------------------------------------------
// Item 15: a basic install naming cards to trash that the rules do not let
// the Corp trash.
// CR 8.5.6a: "When installing an agenda or asset in the root of a remote
// server ... the Corp may first trash any number of other cards already
// installed in the root of that server." CR 8.5.6b: "When installing ice
// protecting a server, the Corp may first trash any number of other ice
// already installed protecting that server."
// ---------------------------------------------------------------------------

describe("a basic install trashes only like cards in its own destination (CR 8.5.6a, 8.5.6b)", () => {
  /** PAD Campaign in remote-1, Jinja City Grid in remote-2, the Corp at its third action. */
  function twoRemotes(): GameState {
    let s = newGame({
      hq: ["pad-campaign", "hostile-takeover", "jinja-city-grid", "ice-wall"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "jinja-city-grid-1", "new");
    return toCorpAction(s);
  }

  it("an agenda installed in remote-1 cannot trash a card in remote-2's root", () => {
    const s = twoRemotes();
    const result = applyAction(s, {
      type: "basic_install",
      cardId: "hostile-takeover-1",
      destination: { kind: "remote_root", serverId: "remote-1" },
      trashFirstIds: ["jinja-city-grid-1"],
    });
    expect(result.ok).toBe(false);
  });

  it("an ice installed protecting remote-1 cannot trash the asset in its root", () => {
    const s = twoRemotes();
    const result = applyAction(s, {
      type: "basic_install",
      cardId: "ice-wall-1",
      destination: { kind: "protect", serverId: "remote-1" },
      trashFirstIds: ["pad-campaign-1"],
    });
    expect(result.ok).toBe(false);
  });

  it("control: the listed install of an agenda in remote-1 trashes the asset already there", () => {
    let s = twoRemotes();
    s = corpInstall(s, "hostile-takeover-1", { root: "remote-1" });
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = tryPick(s, "pad-campaign-1");
    }
    expect(s.servers["remote-1"]!.root).toEqual(["hostile-takeover-1"]);
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.servers["remote-2"]!.root).toEqual(["jinja-city-grid-1"]);
  });
});
