// Find a file in the focused terminal's git repo and open it in $VISUAL/$EDITOR (else nvim) in a new tab.
// Type to filter, ↑/↓ and Enter to open, Esc to leave. A path starting with / or ~ opens
// that file or folder directly, inside the repo or not.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, focused, spaces, run, theme, props, closeOverlay, home } from "herdr";

// Resolved in the new tab's shell, since a mod can't read the environment.
const editor = (...args) => ["sh", "-c", 'exec ${VISUAL:-${EDITOR:-nvim}} "$@"', "editor", ...args];

const DEBOUNCE_MS = 60;
const LIMIT = 50;

// fzf-style (v1) score, or null when q isn't a subsequence of s (same as quickswap).
const BOUNDARY = new Set([" ", "-", "_", "/", "."]);
function score(q, s) {
  if (!q) return 0;
  let i = 0, end = -1;
  for (let k = 0; k < s.length; k++) if (s[k] === q[i] && ++i === q.length) { end = k; break; }
  if (end < 0) return null;
  let start = end;
  for (let k = end, j = q.length - 1; j >= 0; k--) if (s[k] === q[j]) { start = k; j--; }
  let total = 0, j = 0, prev = -2, inGap = false;
  for (let k = start; k <= end; k++) {
    if (j < q.length && s[k] === q[j]) {
      total += 16;
      if (k === 0 || BOUNDARY.has(s[k - 1])) total += 8;
      if (prev === k - 1) total += 6;
      prev = k; j++; inGap = false;
    } else {
      total -= inGap ? 1 : 3;
      inGap = true;
    }
  }
  return total - (end - start) * 0.01;
}

export default class FindFile extends View {
  init(_props, cx) {
    this.files = null; // [{ path, lower, base }]
    this.error = null;
    this.filter = "";
    this.results = [];
    this.at = 0;
    this.typed = 0;
    this.input = InputState.new({ placeholder: "Find a file…" });
    this.input.on("change", (_e, cx) => {
      const n = ++this.typed;
      cx.timer.after(DEBOUNCE_MS, (cx) => {
        if (n !== this.typed) return;
        if (this.isPath()) {
          cx.spawn(async (cx) => {
            const hit = await this.lookPath();
            if (n !== this.typed) return;
            this.results = hit ? [hit] : [];
            this.at = 0;
            cx.notify();
          });
          return;
        }
        this.filter = this.input.value().toLowerCase();
        this.search();
        cx.notify();
      });
    });
    this.input.on("submit", (_e, cx) => {
      // Enter can beat the debounce.
      if (this.isPath()) return cx.spawn(async () => this.open(await this.lookPath()));
      const f = this.input.value().toLowerCase();
      if (f !== this.filter) { this.filter = f; this.search(); }
      this.open(this.results[this.at]);
    });
    this.input.focus();
    cx.timer.after(50, () => this.input.focus());
    cx.spawn(async (cx) => {
      try {
        const cwd = focused()?.cwd ?? spaces().find((s) => s.active)?.folder;
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd });
        if (top.code !== 0) throw new Error(`${cwd} is not in a git repo`);
        this.root = top.stdout.trim();
        const ls = await exec("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: this.root });
        this.files = ls.stdout.split("\n").filter(Boolean).map((path) => ({
          path,
          lower: path.toLowerCase(),
          base: path.slice(path.lastIndexOf("/") + 1).toLowerCase(),
        }));
        this.search();
      } catch (e) {
        this.error = e.message ?? String(e);
      }
      cx.notify();
    });
  }

  // Rank files for this.filter; a longer query only rescores the previous matches.
  search() {
    const f = this.filter;
    this.at = 0;
    if (!this.files) return;
    if (!f) {
      this.pool = null;
      this.results = this.files.slice(0, LIMIT);
      return;
    }
    const from = this.pool && this.poolFor && f.startsWith(this.poolFor) ? this.pool : this.files;
    const scored = [];
    for (const file of from) {
      const s = score(f, file.lower);
      if (s === null) continue;
      // A match in the file name beats one spread over the directories.
      const b = score(f, file.base);
      scored.push({ file, s: s + (b === null ? 0 : 20) });
    }
    this.pool = scored.map((x) => x.file);
    this.poolFor = f;
    scored.sort((a, b) => b.s - a.s || a.file.path.length - b.file.path.length);
    const cut = (scored[0]?.s ?? 0) * 0.6;
    this.results = scored.filter((x) => x.s >= cut).slice(0, LIMIT).map((x) => x.file);
  }

  pathText() {
    // Pasted paths often carry quotes or a trailing newline.
    return this.input.value().trim().replace(/^(['"])(.*)\1$/, "$2");
  }

  isPath() {
    return /^[~/]/.test(this.pathText());
  }

  async lookPath() {
    const path = this.pathText().replace(/^~(?=\/|$)/, home()).replace(/(.)\/+$/, "$1");
    const dir = (await exec("test", ["-d", path])).code === 0;
    if (!dir && (await exec("test", ["-e", path])).code !== 0) return null;
    const base = path.slice(path.lastIndexOf("/") + 1) || "/";
    return { path, base, abs: true, dir };
  }

  close() {
    closeOverlay(props().overlay);
  }

  open(file) {
    if (!file) return;
    this.close();
    if (file.abs) {
      const folder = file.dir ? file.path : file.path.slice(0, file.path.lastIndexOf("/")) || "/";
      run("tab.new", { name: file.base, folder, argv: editor(file.dir ? "." : file.path) });
      return;
    }
    // "./" so a path starting with "-" isn't read as a flag; not every editor takes "--".
    run("tab.new", { name: file.base, folder: this.root, argv: editor(`./${file.path}`) });
  }

  render() {
    const t = theme();
    const rows = this.results;
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const empty = this.isPath() ? "No such file or folder." : this.error ?? (this.files === null ? "Listing files…" : "No matching files.");

    const row = (file, i) => {
      const slash = file.path.lastIndexOf("/");
      return h_flex()
        .id(`ff-${file.path}`)
        .mx(4)
        .px(10)
        .h(30)
        .flex_none()
        .rounded(7)
        .gap(8)
        .items_center()
        .cursor_pointer()
        .when(i === this.at, (el) => el.bg(t.hover))
        .hover((x) => x.bg(t.hover))
        .on_click(() => this.open(file))
        .child(div().flex_none().text_color(t.foreground).child(file.dir ? `${file.base}/` : file.path.slice(slash + 1)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(slash > 0 ? file.path.slice(0, slash) : ""));
    };

    return v_flex()
      .id("findfile")
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "down" && rows.length) this.at = (this.at + 1) % rows.length;
        else if (k === "up" && rows.length) this.at = (this.at + rows.length - 1) % rows.length;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex()
          .items_center()
          .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Find file"))
          .child(div().text_size(11).text_color(t.dim).child(this.root ? this.root.replace(/^.*\//, "") : "")),
      )
      .child(
        h_flex().h(36).flex_none().px(10).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        rows.length
          ? v_flex().h(Math.min(420, 6 + rows.length * 30)).min_h(0).flex_shrink(1).overflow_y_scrollbar().children(rows.map(row))
          : div().px(10).py(10).text_color(this.error ? t.blocked : t.dim).child(empty),
      );
  }
}
