/** Types for stryker/base.mjs, the settings every Stryker config shares. */
export declare function strykerConfig(
  name: string,
  mutate: string[],
  changedTests?: string[],
): { plugins: string[]; ignorers: string[] };
