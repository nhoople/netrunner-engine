export interface PinnedRuling {
  question?: string;
  answer?: string;
  text?: string;
  supersededBy?: number;
}
export interface RulingCheck {
  cr: string;
  checked: string;
  verdict: string;
  rules: string[];
  hash: string;
  reason?: string;
}
export const RECORD_PATH: string;
export function fingerprint(ruling: PinnedRuling): string;
export function pinnedRuling(key: string): PinnedRuling | undefined;
export function recordProblems(
  checks: Record<string, RulingCheck>,
  rulingFor: (key: string) => PinnedRuling | undefined,
  crNumbers: ReadonlySet<string>,
): string[];
export function changelogRules(
  yaml: string,
  nodes: ReadonlyArray<{ id: string; number: string | null }>,
): { touched: string[]; unknown: string[] };
export function rulingsTouched(
  checks: Record<string, RulingCheck>,
  touched: readonly string[],
): Array<{ key: string; verdict: string; rules: string[] }>;
export function formatRecord(checks: Record<string, RulingCheck>): string;
