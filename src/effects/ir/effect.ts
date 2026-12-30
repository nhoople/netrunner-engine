/**
 * Effect IR: the effect tree (seq, do, if, prevent, choose) and its ops.
 * The IR is a hand-authored AST for card data, not a CR / nodes.json compiler.
 * A printed ability is classified under CR 9.3 before it is written
 * (`abilityRecord.ts`). The effect tree is the instructions.
 * Unknown IR nodes fail closed at load/eval time.
 * Part of the Effect IR in `effects/ir/`: import each name from the file that declares it.
 */
import type { Cond } from "./cond.js";
import type { Primitive } from "./primitive.js";

export type ChoiceOption = {
  id: string;
  label: string;
  effect: Effect;
};

export type Effect =
  | {
      op: "seq";
      effects: Effect[];
      /**
       * The effects are one printed sentence, so one instruction: no
       * checkpoint between them (CR 9.11.3, 9.1.2). `false` says they are
       * separate instructions, so an ability one of them triggers resolves
       * before the next (CR 9.6.5a, 10.3.2). Without either there is a
       * checkpoint between them, and the next does not wait for a question
       * that checkpoint opens: much of the card data does not say yet which
       * of its effects share a sentence.
       */
      oneInstruction?: boolean;
    }
  | { op: "do"; action: Primitive }
  | { op: "if"; cond: Cond; then: Effect; else?: Effect }
  | { op: "prevent"; forbid: "jack_out" }
  | {
      op: "choose";
      chooser: "corp" | "runner";
      options: ChoiceOption[];
    };

export const KNOWN_EFFECT_OPS = new Set([
  "seq",
  "do",
  "if",
  "prevent",
  "choose",
]);
