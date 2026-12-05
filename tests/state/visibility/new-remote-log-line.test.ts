/**
 * The engine's log line for a new remote does not name the type of a card
 * installed facedown in its root: an agenda, asset or upgrade there is
 * hidden from the Runner (CR 8.5.16e, 10.2.2a). The engine log is in no
 * seat view today; a host that forwarded its lines would leak the type.
 *
 * A test of the log's own text: LOG-remove deletes it with the log.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
} from "../../../src/index.js";
import { installCorp } from "../../../src/actions/installCorp.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

describe("the log line for a new remote does not name a hidden card's type (CR 8.5.16e, 10.2.2a)", () => {
  it.each(["hostile-takeover", "pad-campaign"])(
    "installing %s facedown into a new remote logs the server, not agenda or asset",
    (defId) => {
      const s = createInitialState();
      putCard(s, defId, "corp:hq", { id: "new" });
      const result = installCorp(
        s,
        "new",
        { kind: "new_remote" },
        { byAbility: true, ignoreInstallCost: true },
      );
      expect(result.ok).toBe(true);
      const line = s.log.find((entry) => entry.startsWith("Created remote-"));
      expect(line).toMatch(/^Created remote-\d+ for a card in its root /);
      expect(line).not.toMatch(/agenda|asset/);
    },
  );
});
