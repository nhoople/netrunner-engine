/** Types for stryker/likely-tests.mjs, the test files a mutation run tries first. */

export interface LikelyTable {
  source: string;
  tests: string[];
  files: Record<string, number[]>;
}
export declare function likelyTable(
  previous: LikelyTable | undefined,
  reports: Iterable<{
    files: Record<
      string,
      { mutants: { status: string; killedBy?: string[] }[] }
    >;
    testFiles?: Record<string, { tests: { id: string }[] }>;
  }>,
  source: string,
): LikelyTable;
export declare const AT_LOAD_FIRST: string[];
export declare function likelyFirst(
  table: LikelyTable,
  mutate: string[],
  changed?: string[],
): string[];
export declare function rankFirst<S extends { moduleId: string }>(
  specs: S[],
  likely: string[],
  failed?: (spec: S) => boolean,
): S[];
