/** Types for stryker/baseline.mjs, the whole-engine mutation baseline's chunks. */

/** stryker/baseline-costs.json, measured on a baseline run (stryker/baseline-costs.mjs). */
export interface BaselineCosts {
  source: string;
  pieceMinutes: number;
  files: Record<
    string,
    {
      minutes: number;
      /** Each piece's first line and minutes, for a file cut into pieces. */
      pieces?: [number, number][];
      /** Mutants that cross a cut, so no piece mutates them. */
      crossing?: number;
    }
  >;
}

export declare const BASELINE_BUDGET_MINUTES: number;
export declare const BASELINE_NIGHTS: number;
export declare function baselineFiles(): string[];
export declare function baselineBudget(chosen?: string): number;
export declare function baselineTargets(
  chosen?: string,
  night?: string,
): string[];
export declare function baselineCosts(): BaselineCosts;
export declare function baselineChunks(
  files?: string[],
  costs?: BaselineCosts,
  budget?: number,
): string[][];
export declare function baselineNights(
  files?: string[],
  costs?: BaselineCosts,
  nights?: number,
): string[][];
export declare function entryMinutes(
  entry: string,
  costs?: BaselineCosts,
): number;
