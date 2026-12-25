/** Types for scripts/download.mjs, the download with retries. */

/**
 * The whole file at `url`. A 5xx or 429 answer and a dropped connection are
 * tried again; any other answer throws `HTTP <status> for <url>`, an error
 * that carries its `status`.
 */
export declare function download(
  url: string,
  headers?: Record<string, string>,
): Promise<Buffer>;
