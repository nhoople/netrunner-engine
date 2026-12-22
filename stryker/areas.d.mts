/** Types for stryker/areas.mjs, the Stryker areas (CR audit tool 1.9). */

export interface MutationArea {
  title: string;
  mutate: string[];
  tests: string[];
  grep: RegExp;
}

export declare const areas: Record<string, MutationArea>;
export declare const sourceScanTests: ReadonlySet<string>;
export declare const noEngineTests: ReadonlySet<string>;
export declare function prTestFiles(): string[];
export declare function testFilesFor(name: string): string[];
export declare function strykerSkipsTest(rel: string): boolean;
export declare function ownerOf(file: string): string;
