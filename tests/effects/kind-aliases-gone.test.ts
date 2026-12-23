/**
 * Paired cut B2 (CR audit standardization): card JSON names only kinds the
 * engine knows, and the old kinds the areas merged are gone. Cards v1.148.7
 * rewrote every use of the 27 kind aliases to its merged kind
 * (install_corp_card, may_run_server, run_server, may_jack_out, bypass_ice),
 * and the engine deleted src/effects/kindAliases.ts. Renamed and merged
 * one-off kinds (Diviner, Tracker, Dorm Computer, Labyrinthine Servers,
 * No One Home, Tucana, Psychographics) are gone too.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { assertCardsPinnedTag, cardsDataPresent } from "../../src/index.js";
import { KNOWN_PRIMITIVE_KINDS } from "../../src/effects/ir/knownKinds.js";

beforeAll(() => {
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertCardsPinnedTag("v1.148.10");
});

const ROOT = process.cwd();

/** The 27 aliases src/effects/kindAliases.ts mapped to merged kinds. */
const REMOVED_ALIASES = [
  "may_start_run",
  "counter_surveillance_run",
  "offer_jack_out",
  "bypass_current_ice",
  "bypass_current_encounter",
  "may_install_from_hq_paying_costs",
  "install_from_hq_paying_costs",
  "may_install_from_hq_in_remote_root_paying_costs",
  "install_up_to_from_hq_paying_costs",
  "install_ice_from_hq_ignore_costs",
  "may_install_ice_from_hq_discount_then_move_source",
  "install_hq_new_remotes_with_advancements",
  "may_install_from_archives_in_remote_root_with_advancements",
  "install_from_archives",
  "may_install_from_archives_ignore_costs",
  "install_up_to_n_from_archives_paying",
  "may_install_from_hq_or_archives_ignore_costs",
  "may_install_from_hq_ignore_costs_then_place_advancements",
  "install_from_hq_on_remote_root_place_advancement_cannot_score_or_rez_until_next_corp_turn",
  "install_ice_from_hq_outermost_remote_ignore_costs_place_advancements",
  "install_mushin_from_hq_root",
  "install_agenda_faceup",
  "install_2_from_hq_ignore_costs",
  "reveal_hq_subtype_install_and_rez_ignore_costs",
  "haas_pet_project_setup",
  "may_install_next_design_ice",
  "install_and_rez_from_archives_paying_costs_rfg_other_copies",
];

/** One-off kinds cut B2 renamed or merged into a general form. */
const REMOVED_ONE_OFFS = [
  "prevent_tracker_run_chosen_first_sub", // Tracker
  "prevent_dorm_computer_run_all_tags", // Dorm Computer
  "prevent_labyrinthine_jack_out", // Labyrinthine Servers
  "cotc_no_one_home", // No One Home
  "prevent_no_one_home", // No One Home
  "search_rd_install_rez_ice_on_source_server", // Tucana
  "place_advancements_x_from_tags", // Psychographics
  "place_advancements_x_from_tags_resolve", // Psychographics
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.name.endsWith(".json")) out.push(path);
  }
  return out.sort();
}

/** Every `{ op: "do", action: { kind } }` kind in a card, with its path. */
function actionKinds(
  node: unknown,
  at: string,
  out: Array<[string, string]>,
): void {
  if (Array.isArray(node)) {
    node.forEach((v, i) => actionKinds(v, `${at}[${i}]`, out));
    return;
  }
  if (node === null || typeof node !== "object") return;
  const rec = node as Record<string, unknown>;
  const action = rec.action as Record<string, unknown> | undefined;
  if (rec.op === "do" && action && typeof action.kind === "string") {
    out.push([action.kind, at]);
  }
  for (const [k, v] of Object.entries(rec)) actionKinds(v, `${at}.${k}`, out);
}

describe("card JSON names only known kinds (paired cut B2)", () => {
  it("every action kind in vendor card JSON is a known primitive", () => {
    const unknown: string[] = [];
    let seen = 0;
    for (const side of ["corp", "runner"]) {
      for (const file of walk(join(ROOT, "vendor/cards-data/rules", side))) {
        const card = JSON.parse(readFileSync(file, "utf8")) as { id: string };
        const kinds: Array<[string, string]> = [];
        actionKinds(card, card.id, kinds);
        seen += kinds.length;
        for (const [kind, at] of kinds) {
          if (!KNOWN_PRIMITIVE_KINDS.has(kind))
            unknown.push(`${kind} at ${at}`);
        }
      }
    }
    expect(seen).toBeGreaterThan(1000);
    expect(unknown).toEqual([]);
  });

  it("no kind alias or removed one-off kind is known any more", () => {
    expect(existsSync(join(ROOT, "src/effects/kindAliases.ts"))).toBe(false);
    const stillKnown = [...REMOVED_ALIASES, ...REMOVED_ONE_OFFS].filter((k) =>
      KNOWN_PRIMITIVE_KINDS.has(k),
    );
    expect(stillKnown).toEqual([]);
  });
});
