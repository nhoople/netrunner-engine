/**
 * The one download the scripts here use for pinned data. GitHub sometimes
 * answers 503 for some minutes, so a 5xx or 429 answer, or no whole answer at
 * all (no connection, or one that drops, also partway through the file), is
 * asked for again after a growing wait, for about 5 minutes in all. Any other
 * answer, such as the 404 of a wrong pin, fails at once, and so does the last
 * try. netrunner-game has its own copy.
 */

/** The first wait. Tests shorten it, and every other wait with it. */
const FIRST_WAIT_MS = Number(process.env.DOWNLOAD_RETRY_WAIT_MS ?? 2000);
/**
 * Each wait as a multiple of the first: 2, 4, 8, 16 and 32 s, then a minute
 * at a time, 302 s in all. GitHub's 503s outlasted 30 s three times
 * (engine#1318, engine#1323).
 */
const WAITS = [1, 2, 4, 8, 16, 30, 30, 30, 30];
const TRIES = WAITS.length + 1;

// The global timer, looked up at each wait, so a test can use a fake clock.
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** The whole file at `url`. An error for an HTTP answer carries its `status`. */
export async function download(url, headers = {}) {
  // Outside the loop: an address that cannot be read is not worth another try.
  const request = new Request(url, { headers });
  for (let tried = 1; ; tried++) {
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
    const wait = WAITS[tried - 1] * FIRST_WAIT_MS;
    const why = [error.message, error.cause?.message]
      .filter(Boolean)
      .join(": ");
    console.error(
      `${why}. Trying ${url} again in ${wait / 1000} s (try ${tried + 1} of ${TRIES})`,
    );
    await sleep(wait);
  }
}
