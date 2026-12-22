# Field check

The field check (TL-gate-fixes) asks one question of every choice the engine puts to a player: if one setting of this choice were wrong, would a test fail? Two slices asked it by hand and found 12 of 36 settings and 17 of 39 untested (#1282, #1284).

Run it on a pull request that opens or moves a choice, before the push gate, and add a test for each change it lists that matters to a player:

```bash
bash ../.claude/scripts/heavy.sh --label 'field check' -- npx tsx scripts/field-check.ts
```

With no option it takes the choices changed since `origin/master`. `--files src/a.ts` takes every choice in a file, `--all` every choice in `src/`, and `--tests <file>` runs only those test files. It writes its list to `reports/field-check.md` and exits 1 when it lists anything.

## What it changes

A choice is what an effect hands `openPendingChoose` or `openHiddenZoneChoice`, or puts in `state.pendingTrashProgram` or `state.pendingCost`. One at a time, it:

- leaves out the first or last card offered, or offers one more card from the same zone;
- hands the choice to the other player;
- lets a player decline who may not, or the reverse;
- changes the prompt, the option labels, the label the other player sees, or the decline label;
- changes the count;
- drops a flag that hides or shows the choice to the other player;
- changes one field of what an option does: a number by one, `true` to `false` (such as `distinct` or a card's face), Corp to Runner, or where a card goes.

`scripts/field-check/changes.ts` holds the list. It changes nothing on disk: the choice is changed in memory as it opens.

## How to read the list

- **No test catches.** Every test that opens the choice still passes with that setting wrong. Some changes make no difference to a player, such as a label the table never shows: say so in the pull request and leave them.
- **Not settled.** A test that opens the choice ran out of time, failed, or cannot run twice in a row, so nothing is claimed.
- **Choices no test opens.** Nothing was tried.
- **Tests that failed with nothing changed.** What they check was not counted. Fix them and run it again.

## What it cannot see

- A choice opened through a shared function counts as one choice, however many cards use it. One test of one card is enough to catch a change there.
- It changes the choice the engine builds, not the card data. A wrong count in a card's JSON is not tried.
- It does not change what goes to the log, since tests may not read the log.
- The seeded playouts (`tests/playout/`) are left out: they replay saved games, so they fail on nearly any change without checking the setting.
- `tests/cards/card-executes.test.ts` is left out: it runs every card's effects and checks only that none throws. A choice that only it opens is listed as one no test opens.
