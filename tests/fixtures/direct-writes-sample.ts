/**
 * Writes that tests/state/direct-writes.ts must see, for the scanner check in
 * tests/state/procedure-write-guard.test.ts. Not imported by anything.
 */
import type { CounterField } from "../../src/state/types/card.js";
import type { GameState } from "../../src/state/types/game.js";

export function sampleWrites(state: GameState): void {
  // A write through a cast.
  (state.run as { position?: number }).position = -1;
  // A compound assignment.
  if (state.run && state.run.position !== null) state.run.position -= 1;
  // A write through a non-null assertion.
  state.run!.attackedServerId = "hq";
  // A card's location written by hand, not through moveCard.
  state.cards["sample"]!.zone = "corp:hq";
  state.corp.hand.push("sample");
  // Credits taken by hand, not through spendCredits.
  state.runner.credits -= 1;
  state.cards["sample"]!.recurringCredits = 0;
  state.badPublicityFund = (state.badPublicityFund ?? 0) - 1;
  // Tags given or removed by hand, not through tags.ts.
  state.runner.tags += 1;
  state.runner.tags = 0;
  // Bad publicity given or removed by hand, not through badPublicity.ts.
  state.corp.badPublicity = (state.corp.badPublicity ?? 0) + 1;
  state.corp.badPublicity = 0;
  // Counters placed or removed by hand, not through counters.ts.
  const card = state.cards["sample"]!;
  card.advancementCounters = (card.advancementCounters ?? 0) + 1;
  card.advancementCounters = 0;
  card.powerCounters = (card.powerCounters ?? 0) + 1;
  card.powerCounters = 0;
  card.virusCounters = (card.virusCounters ?? 0) + 1;
  card.virusCounters = 0;
  card.agendaCounters = (card.agendaCounters ?? 0) + 1;
  card.agendaCounters = 0;
  card.badPublicityCounters = (card.badPublicityCounters ?? 0) + 1;
  card.badPublicityCounters = 0;
  card.hostedCredits = (card.hostedCredits ?? 0) + 1;
  card.hostedCredits = 0;
  // The same through a computed key.
  const key = "powerCounters" as CounterField;
  card[key] = 1;
  // Credits gained by hand, not through gainCredits.
  state.corp.credits += 1;
  // Clicks taken by hand, not through clickHooks.ts.
  state.runner.clicks -= 1;
  // Clicks gained are not counted.
  state.corp.clicks += 1;
  // An untracked property on an untracked type is not counted.
  const view = { label: "" };
  view.label = "x";
}
