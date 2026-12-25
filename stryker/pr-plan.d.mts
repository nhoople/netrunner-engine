/** Types for stryker/pr-plan.mjs, how a pull request's mutation run is split and narrowed. */

export interface CoverageMap {
  files: Record<string, { commit: string; tests: string[] }>;
}
interface Report {
  files: Record<
    string,
    { mutants: { static?: boolean; coveredBy?: string[] }[] }
  >;
  testFiles?: Record<string, { tests: { id: string }[] }>;
}
export declare const PR_SHARDS: number;
export declare const MAX_PR_SHARDS: number;
export declare const NARROW_BELOW: number;
export declare function withMutants(mutate: string[]): Promise<string[]>;
export declare function prParts(
  mutate: string[],
  count?: number,
  price?: (entry: string) => number,
  atLoadMinutes?: number,
): Promise<Map<string, number>>;
export declare function prShards(
  mutate: string[],
  most?: number,
  price?: (entry: string) => number,
  atLoadMinutes?: number,
): Promise<number>;
export declare function partEntry(unit: string): string;
export declare function switchLines(text: string): [number, number][];
export declare function partRanges(unit: string): Promise<string[]>;
export declare function touchesOwn(
  units: string[],
  file: string,
  first: number,
  last: number,
): boolean;
export declare function ownsMutant(
  units: string[],
  file: string,
  line: number,
): boolean;
export declare function keepOwn<
  R extends {
    files: Record<
      string,
      { mutants: { location: { start: { line: number } } }[] }
    >;
  },
>(report: R, units: string[]): R;
export declare function repoPath(file: string, top: string): string;
export declare function prShard(
  mutate: string[],
  shard: number,
  count?: number,
  price?: (entry: string) => number,
): string[];
export declare function reportCoverage(
  report: Report,
): Map<string, Set<string>>;
export declare function mergeCoverageMap(
  previous: CoverageMap | undefined,
  reports: Iterable<Report>,
  commit: string,
): CoverageMap;
export declare function prTests(
  map: CoverageMap | undefined,
  mutate: string[],
  changedSince: (commit: string) => string[] | null,
  allTests: string[],
): { tests: string[]; why?: undefined } | { tests: null; why: string };
export declare function reusable(changedFiles: string[]): boolean;
export declare function runAgainInFull(
  status: number,
  byStatus: Record<string, number> | null,
): boolean;
export declare function untriedStatic<
  M extends { status: string; static?: boolean },
>(report: { files: Record<string, { mutants: M[] }> }): M[];
