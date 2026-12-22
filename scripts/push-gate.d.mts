/** Types for scripts/push-gate.mjs, the engine push gate. */

export declare const GENERATED: string[];

export interface GateStep {
  name: string;
  cmd: string[];
  env?: Record<string, string>;
  /** Skip this step unless the named step passed. */
  after?: string;
  /** Files put back as they were before the step ran. */
  restore?: string[];
  /** Folders the step writes files into: the gate does not start when one is a link or holds one. */
  fills?: string[];
}

export interface GateRecord {
  commit: string;
  /** The tree the run started from, uncommitted files included. */
  source: string;
  /** The tree when the run ended, with any regenerated tables. */
  tree: string;
  passed: boolean;
  steps: Array<{
    name: string;
    status: "pass" | "fail" | "skipped";
    seconds: number;
  }>;
  regenerated: string[];
  unexpected: string[];
  at: string;
  log: string;
}

export declare function recordDir(cwd: string): string;
export declare function worktreeTree(cwd: string): string;
export declare function defaultSteps(out: string): GateStep[];
export declare function runGate(options: {
  cwd: string;
  steps: GateStep[];
  log?: (line: string) => void;
}): GateRecord;
export declare function verdict(record: GateRecord): {
  code: number;
  text: string;
};
export declare function exemption(cwd: string, rev: string): string | null;
export declare function checkPush(
  cwd: string,
  rev?: string,
): { allow: boolean; reason: string };
