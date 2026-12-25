/** Types for stryker/part-lines.mjs, which keeps a shard to its part of a split file. */
import type { LogLineIgnorer } from "./log-lines.mjs";

export declare const PART_REASON: string;
export declare function partLines(units: string[]): LogLineIgnorer;
export declare const strykerPlugins: {
  kind: "Ignore";
  name: string;
  value: LogLineIgnorer;
}[];
