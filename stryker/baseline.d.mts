/** Types for stryker/baseline.mjs, the whole-engine mutation baseline's chunks. */

export declare const BASELINE_CHUNKS: number;
export declare const BASELINE_QUARTERS: number;
export declare function baselineFiles(): string[];
export declare function baselineChunks(
  count?: number,
  files?: string[],
): string[][];
export declare function baselineRunChunks(
  quarter?: string,
  count?: number,
): number[];
