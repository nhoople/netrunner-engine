/** Types for stryker/caught.mjs, which mutants count as caught. */

export declare const TIMEOUT_FACTOR: number;
export declare function verdict(mutant: {
  status: string;
  statusReason?: string;
}): string;
export declare function isCaught(status: string): boolean;
