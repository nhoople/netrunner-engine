/**
 * For a test that runs git in throwaway repositories: drops the GIT_*
 * variables this process was given (a git hook sets GIT_DIR and
 * GIT_INDEX_FILE, which would point the test's git at the shared checkout)
 * and leaves out the machine's own git config.
 */
export function isolateGit(): void {
  for (const name of Object.keys(process.env))
    if (name.startsWith("GIT_")) delete process.env[name];
  process.env.GIT_CONFIG_GLOBAL = "/dev/null";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
}
