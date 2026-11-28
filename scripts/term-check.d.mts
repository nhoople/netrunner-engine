/** Types for scripts/term-check.mjs, the term check (CR audit tool 1.20). */

export interface TermMapEntry {
  term: string;
  type: string;
  status: string;
  code: string[];
  aliasesBanned: string[];
  notes: string;
  cite: string;
}

export interface TermMap {
  metadata: Record<string, unknown>;
  terms: TermMapEntry[];
}

export interface BannedAlias {
  alias: string;
  /** The CR term to use instead. */
  term: string;
}

export interface BannedTerms {
  /** String values: snake_case ones match as whole words, the rest as whole quoted strings. */
  literals: BannedAlias[];
  /** Identifiers, matched anywhere in the text. */
  identifiers: BannedAlias[];
  /** Member paths, which must name nothing in src/; not matched in text. */
  paths: BannedAlias[];
}

export interface BannedHit {
  name: string;
  /** 1-based line of the hit. */
  line: number;
  /** The CR term to use instead. */
  term: string;
}

export function loadTermMap(path: string): TermMap;
export function bannedTerms(map: TermMap): BannedTerms;
export function findBannedTerms(text: string, banned: BannedTerms): BannedHit[];
