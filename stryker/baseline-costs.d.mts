/** Types for stryker/baseline-costs.mjs, which writes stryker/baseline-costs.json. */

export declare const PIECE_MINUTES: number;
export declare function cutFile(
  spans: [number, number][],
  minutes: number,
  pieceMinutes?: number,
): { pieces: [number, number][]; crossing: number };
