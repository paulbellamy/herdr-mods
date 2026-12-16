# herdr-mods

Mods for [Herdr](https://herdr.dev). Each folder is one mod, laid out for herdr.dev/mods: `mods/<name>/`, an optional `keys.json`, a `RECIPE.md` and a `preview.png`.

| Mod | What it does | Key |
|---|---|---|
| [todos](todos/RECIPE.md) | Per-space todo list shared by you and the agents, with a `todo` CLI | |
| [findfile](findfile/RECIPE.md) | Fuzzy file finder over the focused repo | `cmd-o` |
| [livegrep](livegrep/RECIPE.md) | Live search (ripgrep, else git grep) across the repo, terminal scrollback and agent logs | `cmd-shift-f` |
| [quickswap](quickswap/RECIPE.md) | Fuzzy switcher for spaces, tabs and agents (a fork of `picker`) | `cmd-k` |
| [history](history/RECIPE.md) | Browser-style back and forward through the agents, spaces and tabs you were just looking at: arrow buttons in the tab bar, plus mouse 4/5 | mouse 4/5 |
| [status-spaces](status-spaces/RECIPE.md) | Spaces sidebar showing each space's agent status (working, needs you, done, idle, shell) in place of its avatar, plus a sub-agent count badge, so the Agents panel can go | |
| [children](children/RECIPE.md) | Sub-agents panel for the current tab, space or everything; also the badge popup for status-spaces | |

## Install

Ask your agent in Herdr to add one: "add the mod at github.com/paulbellamy/herdr-mods/tree/main/findfile".

By hand: copy `<mod>/mods/<mod>` into `~/.config/herdr-app/mods/` and merge `<mod>/keys.json` into `~/.config/herdr-app/keys.json`.

`history` has no keys. Add its 68px block beside the tab block in a 42px row (see the recipe), or ask your agent to; do not use autodock, which wraps the personal layout. The block draws the two arrow buttons at the left of the tab bar and hears the side buttons.

`todos` also needs its CLI on your PATH. `todos/install.sh` copies the mod and symlinks `bin/todo` into `~/.local/bin` (set `BIN_DIR` to change it).
