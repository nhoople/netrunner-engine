/** Types for scripts/check-broken-on-purpose.mjs, the PR body's Broken on purpose check. */

/** The check tools; a path ending in `/` covers its folder. */
export declare const CHECK_TOOLS: string[];

/** The files in `files` that are check tools. */
export declare function checkTools(files: string[]): string[];

/** What is wrong with `body`'s Broken on purpose line, or null. */
export declare function brokenOnPurposeProblem(body: string): string | null;
