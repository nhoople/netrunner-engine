/** Types for stryker/part-checker.mjs, which keeps a shard to its part of a split file. */

interface CheckedMutant {
  id: string;
  fileName: string;
  location: { start: { line: number; column: number } };
}
export declare const strykerPlugins: {
  kind: "Checker";
  name: "part";
  injectableClass: new () => {
    init(): Promise<void>;
    group(mutants: CheckedMutant[]): Promise<string[][]>;
    check(
      mutants: CheckedMutant[],
    ): Promise<Record<string, { status: string; reason?: string }>>;
  };
}[];
