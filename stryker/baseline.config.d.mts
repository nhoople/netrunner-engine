/** Types for stryker/baseline.config.mjs, one baseline chunk's Stryker config. */
declare const config: { timeoutMS: number; mutate: string[] } & Record<
  string,
  unknown
>;
export default config;
