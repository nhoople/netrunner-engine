/** Stryker's `Ignorer`, written out because @stryker-mutator/api is not a dependency. */
export interface LogLineIgnorer {
  shouldIgnore(path: unknown): string | undefined;
}
export const LOG_LINE_REASON: string;
export const logLines: LogLineIgnorer;
export const strykerPlugins: {
  kind: "Ignore";
  name: string;
  value: LogLineIgnorer;
}[];
