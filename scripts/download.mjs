/**
 * The one download the scripts here use for pinned data. GitHub sometimes
 * answers 503 for a moment, so a 5xx or 429 answer, or no whole answer at all
 * (no connection, or one that drops, also partway through the file), is asked
 * for again after a growing wait. Any other answer, such as the 404 of a wrong
 * pin, fails at once, and so does the last try. netrunner-game has its own
 * copy.
 */
import { setTimeout as sleep } from "node:timers/promises";

const TRIES = 5;
/** The first wait; each later one is twice as long (2, 4, 8, 16 s). Tests shorten it. */
const FIRST_WAIT_MS = Number(process.env.DOWNLOAD_RETRY_WAIT_MS ?? 2000);

/** The whole file at `url`. An error for an HTTP answer carries its `status`. */
export async function download(url, headers = {}) {
  // Outside the loop: an address that cannot be read is not worth another try.
  const request = new Request(url, { headers });
  for (let tried = 1, wait = FIRST_WAIT_MS; ; tried++, wait *= 2) {
    let error;
    let brief = true;
    try {
      const res = await fetch(request);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      error = Object.assign(new Error(`HTTP ${res.status} for ${url}`), {
        status: res.status,
      });
      brief = res.status >= 500 || res.status === 429;
    } catch (dropped) {
      error = dropped;
    }
    if (!brief || tried === TRIES) throw error;
    const why = [error.message, error.cause?.message]
      .filter(Boolean)
      .join(": ");
    console.error(
      `${why}. Trying ${url} again in ${wait / 1000} s (try ${tried + 1} of ${TRIES})`,
    );
    await sleep(wait);
  }
}
