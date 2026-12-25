/** Types for stryker/baseline-costs.mjs, which writes stryker/baseline-costs.json. */

export declare const PIECE_MINUTES: number;
export declare function cutFile(
  spans: ([number, number] | [number, number, number])[],
  minutes: number,
  pieceMinutes?: number,
): { pieces: [number, number][]; crossing: number };
export declare function reportOrder(a: string, b: string): number;
export declare function mutantKey(m: {
  mutatorName: string;
  replacement?: string;
  location: {
    start: { line: number; column: number };
    end: { line: number; column: number };
  };
}): string;
export declare function measuredMinutes(
  reports: Iterable<{
    files: Record<string, { mutants: object[] }>;
  }>,
): Record<string, Map<string, number>>;
export declare function readReports(dir: string): Generator<{
  files: Record<string, { mutants: object[] }>;
}>;
export declare function priceOverran(
  measured: Record<string, Map<string, number>>,
  spans: Record<string, { span: [number, number]; key: string }[]>,
  overran: { entries: string[]; minutes: number }[],
): Record<string, Map<string, number>>;
export declare function mutantSpans(
  files: string[],
): Promise<
  Record<string, { span: [number, number]; key: string; atLoad: boolean }[]>
>;
