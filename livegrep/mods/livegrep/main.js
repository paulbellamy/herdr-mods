// Live grep (ripgrep, else git grep) in the focused terminal's git repo, plus every open terminal's scrollback and
// agent session log (Claude, Codex, omp). Enter opens a file match in $VISUAL/$EDITOR (else nvim) in a new tab,
// or focuses the terminal. Type to search, ↑/↓ and Enter to open, Esc to leave.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, EditorState, Editor } from "gpui-base";
import { exec, hc, home, terminals, panes, focused, spaces, run, theme, settings, props, closeOverlay, readTextFile } from "herdr";

// Each search spawns rg, so wait a little longer than the pickers do.
const DEBOUNCE_MS = 150;
const LIMIT = 200;
const TERM_LIMIT = 100;
const SNIP = 80; // chars either side of a log match
const CONTEXT = 9; // preview lines either side of the match; few enough that the excerpt never scrolls, since the highlight bar can't follow a scroll
// The code view can't highlight a line, so a bar is laid over it. Its line height
// isn't exposed: these are measured from a screenshot at font size 12.
const LINE_PX = 19;
const TOP_PX = 0;
// Resolved in the new tab's shell, since a mod can't read the environment.
const editor = (...args) => ["sh", "-c", 'exec ${VISUAL:-${EDITOR:-nvim}} "$@"', "editor", ...args];
let rgCheck;
const hasRg = () => (rgCheck ??= exec("sh", ["-c", "command -v rg"]).then((r) => r.code === 0).catch(() => false));
// Same language table as Herdr's Files panel.
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };

export default class LiveGrep extends View {
  init(_props, cx) {
    this.results = [];
    this.files = new Map(); // path -> lines, or null while reading
    this.error = null;
    this.searching = false;
    this.query = "";
    this.at = 0;
    this.typed = 0;
    this.input = InputState.new({ placeholder: "Search (regex, smart case)…" });
    this.input.on("change", (_e, cx) => {
      const n = ++this.typed;
      cx.timer.after(DEBOUNCE_MS, (cx) => n === this.typed && this.search(this.input.value(), n, cx));
    });
    this.input.on("submit", () => this.open(this.results[this.at]));
    this.screens = new Map(); // address -> { where, lines }
    this.logs = new Map(); // session jsonl path -> { address, where }
    this.loadTerminals(cx);
    this.input.focus();
    cx.timer.after(50, () => this.input.focus());
    cx.spawn(async (cx) => {
      const cwd = focused()?.cwd ?? spaces().find((s) => s.active)?.folder;
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd });
        this.root = top.code === 0 ? top.stdout.trim() : cwd;
      } catch {
        this.root = cwd;
      }
      cx.notify();
    });
  }

  // Snapshot once per open: history doesn't change while you type. Each terminal lands on its own
  // so one slow read doesn't hold up the rest.
  loadTerminals(cx) {
    for (const t of terminals()) {
      if (t.state !== "live") continue;
      const where = t.labels?.where ?? t.name ?? t.address;
      cx.spawn(async (cx) => {
        const r = await hc(["read", t.address, "--lines", "100000"]).catch(() => null);
        if (r?.code === 0) this.screens.set(t.address, { where, lines: r.stdout.split("\n") });
        const log = await this.sessionLog(t.address).catch(() => null);
        if (log) this.logs.set(log.path, { address: t.address, where, agent: log.agent });
        if (this.query.length >= 2) this.search(this.query, this.typed, cx);
      });
    }
  }

  async sessionLog(address) {
    const g = await hc(["get", address, "--json"]);
    const fg = g.code === 0 ? JSON.parse(g.stdout).foreground : null;
    const bin = fg?.argv?.[0]?.split("/").pop();
    if (bin === "claude") {
      // Claude writes ~/.claude/sessions/<pid>.json for each running session.
      const s = JSON.parse((await readTextFile(`${home()}/.claude/sessions/${fg.pid}.json`)) ?? "null");
      if (!s?.sessionId || !s.cwd) return null;
      return { agent: "Claude", path: `${home()}/.claude/projects/${s.cwd.replace(/[^A-Za-z0-9]/g, "-")}/${s.sessionId}.jsonl` };
    }
    if (bin === "codex") {
      // Codex doesn't hold its rollout open; take the newest top-level thread in this folder.
      // Two Codex sessions in one folder both get the newer one.
      const cwd = fg.cwd.replace(/'/g, "''");
      const r = await exec("sqlite3", [`${home()}/.codex/state_5.sqlite`, `select rollout_path from threads where cwd = '${cwd}' and id not in (select child_thread_id from thread_spawn_edges) order by updated_at desc limit 1`]);
      const path = r.code === 0 ? r.stdout.trim() : "";
      return path ? { agent: "Codex", path } : null;
    }
    if (bin === "omp") {
      // omp keeps its session open for writing; __*.jsonl are side logs (advisor).
      const r = await exec("lsof", ["-Fn", "-p", String(fg.pid)]);
      const path = r.stdout.split("\n").map((l) => l.slice(1)).find((n) => n.endsWith(".jsonl") && !n.split("/").pop().startsWith("__"));
      return path ? { agent: "omp", path } : null;
    }
    return null;
  }

  searchScreens(q) {
    let re;
    try {
      re = new RegExp(q, /[A-Z]/.test(q) ? "" : "i");
    } catch {
      return [];
    }
    const out = [];
    for (const [address, { where, lines }] of this.screens) {
      lines.forEach((text, i) => {
        if (out.length < TERM_LIMIT && re.test(text)) out.push({ kind: "screen", address, where, line: i + 1, text: text.trim() });
      });
    }
    return out;
  }

  search(q, n, cx) {
    this.query = q;
    this.at = 0;
    if (q.length < 2 || !this.root) {
      this.results = [];
      this.error = null;
      cx.notify();
      return;
    }
    this.searching = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const rg = await hasRg();
      const icase = q === q.toLowerCase() ? ["-i"] : []; // smart case, as rg's
      let r;
      try {
        // --null / -z put a NUL after the path, so paths with ':' still parse. The "." matters: with
        // no path and a non-terminal stdin, rg searches stdin and waits forever.
        r = rg
          ? await exec("rg", ["--vimgrep", "--null", "--smart-case", "--max-count", "5", "--max-columns", "200", "--max-columns-preview", "-e", q, "--", "."], { cwd: this.root })
          : await exec("git", ["grep", "-z", "-n", "-I", "--untracked", "--max-count", "5", "-E", ...icase, "-e", q], { cwd: this.root });
      } catch (e) {
        r = { code: 2, stdout: "", stderr: e.message ?? String(e) };
      }
      // Log lines are whole JSON messages, often huge: print only a window around each match, kept
      // inside one JSON string so ids and timestamps stay out. Plain groups, since grep -E has no (?:).
      let l = { stdout: "" };
      if (this.logs.size) {
        const snip = `([^"\\\\]|\\\\.){0,${SNIP}}(${q})([^"\\\\]|\\\\.){0,${SNIP}}`;
        l = await (rg
          ? exec("rg", ["--only-matching", "--with-filename", "--null", "--no-line-number", "--smart-case", "--max-count", "20", "-e", snip, "--", ...this.logs.keys()])
          : exec("grep", ["-o", "-H", "--null", "-E", ...icase, "-m", "20", "-e", snip, "--", ...this.logs.keys()])
        ).catch(() => l);
      }
      if (n !== this.typed) return; // a newer query owns the results
      this.searching = false;
      // 0 = matches, 1 = none, more = error (e.g. a half-typed regex): rg exits 2, git grep 128.
      this.error = r.code > 1 ? r.stderr.trim().split("\n").pop() : null;
      this.results = this.searchScreens(q);
      for (const line of l.stdout.split("\n")) {
        const nul = line.indexOf("\0");
        const log = nul < 0 ? null : this.logs.get(line.slice(0, nul));
        if (log && this.results.length < TERM_LIMIT * 2) {
          const text = line.slice(nul + 1).replace(/\\[nt]/g, " ").replace(/\\"/g, '"').trim();
          // Logs repeat a prompt across entries (Claude summary/leaf, Codex event/response).
          if (!this.results.some((h) => h.kind === "log" && h.address === log.address && h.text === text)) this.results.push({ kind: "log", ...log, text });
        }
      }
      const files = this.results.length;
      for (const line of r.stdout.split("\n")) {
        if (this.results.length - files >= LIMIT) break;
        const nul = line.indexOf("\0");
        if (nul < 0) continue;
        // rg: "line:col:text"; git grep -z: "line\0text".
        const m = /^(\d+)(?::\d+:|\0)(.*)$/.exec(line.slice(nul + 1));
        if (m) this.results.push({ path: line.slice(0, nul).replace(/^\.\//, ""), line: m[1], text: m[2].trim() });
      }
      this.select(cx);
      cx.notify();
    });
  }

  // Build the preview for the selected hit: read its file once, then a highlighted excerpt.
  // EditorState needs a live host call, so this runs from handlers and tasks, never render.
  select(cx) {
    const hit = this.results[this.at];
    const key = hit ? `${hit.kind ?? "file"}:${hit.address ?? hit.path}:${hit.line}:${hit.text}` : null;
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.code?.release();
    this.code = null;
    if (!hit || hit.kind === "log") return;
    if (hit.kind === "screen") return this.showCode(this.screens.get(hit.address).lines, hit.line, "txt", cx);
    cx.spawn(async (cx) => {
      if (!this.files.has(hit.path)) {
        const text = await readTextFile(`${this.root}/${hit.path}`).catch(() => null);
        this.files.set(hit.path, (text ?? "").split("\n"));
      }
      if (this.shownKey !== key) return; // moved on meanwhile
      const ext = hit.path.includes(".") ? hit.path.split(".").pop() : "txt";
      this.showCode(this.files.get(hit.path), hit.line, LANG[ext] ?? ext, cx);
    });
  }

  showCode(lines, line, language, cx) {
      const at = Number(line);
      this.from = Math.max(1, at - CONTEXT);
      this.to = Math.min(lines.length, at + CONTEXT);
      const t = theme();
      this.code = EditorState.new({
        language,
        readonly: true,
        line_numbers: false,
        folding: false,
        value: lines.slice(this.from - 1, this.to).join("\n"),
        font_family: settings().font_family ?? settings().font,
        font_size: 12,
        syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 },
      });
      cx.notify();
  }

  close() {
    this.code?.release();
    closeOverlay(props().overlay);
  }

  open(hit) {
    if (!hit) return;
    this.close();
    if (hit.kind) {
      // Sub-agents run without a pane, so peek them over the tab instead.
      const shown = panes().some((p) => p.terminal === hit.address);
      run(shown ? "pane.focus" : "terminal.peek", { terminal: hit.address });
      if (hit.kind === "log") return;
      run("terminal.scroll", { terminal: hit.address, to: "top" });
      run("terminal.scroll", { terminal: hit.address, lines: Math.max(0, hit.line - 1 - CONTEXT) });
      return run("terminal.select", { terminal: hit.address, at: { row: hit.line - 1, col: 0 }, mode: "line" });
    }
    const base = hit.path.slice(hit.path.lastIndexOf("/") + 1);
    run("tab.new", { name: `${base}:${hit.line}`, folder: this.root, argv: editor(`+${hit.line}`, `./${hit.path}`) });
  }

  previewPane(t, hit) {
    const pane = v_flex().flex_1().min_w(0).h_full().rounded(8).bg(t.background).border_1().border_color(t.border).p(8).gap(6).overflow_hidden();
    if (!hit) return pane;
    if (hit.kind === "log")
      return pane
        .child(div().text_size(11.5).text_color(t.dim).child(`${hit.address} · ${hit.where} · ${hit.agent} session log`))
        .child(div().text_color(t.foreground).child(hit.text));
    return pane
      .child(
        h_flex()
          .gap(8)
          .text_size(11.5)
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(hit.kind ? `${hit.address} · ${hit.where}` : hit.path))
          .when(Boolean(this.code), (el) => el.child(div().flex_none().text_color(t.dim).child(`lines ${this.from}–${this.to} · match at ${hit.line}`))),
      )
      .child(
        this.code
          ? div()
              .relative()
              .flex_1()
              .min_h(0)
              .child(Editor.new(this.code))
              .child(
                div()
                  .absolute()
                  .left(0)
                  .w_full()
                  .top(TOP_PX + (Number(hit.line) - this.from) * LINE_PX)
                  .h(LINE_PX)
                  .bg(`${t.accent.slice(0, 7)}55`),
              )
              // Swallows the wheel so the excerpt can't scroll out from under the fixed bar.
              .child(div().id("lg-lock").absolute().inset_0().on_scroll_wheel((_e, cx) => cx.stop_propagation()))
          : div().text_color(t.dim).child("Loading…"),
      );
  }

  render() {
    const t = theme();
    const rows = this.results;
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const sel = rows[this.at];
    const empty = this.error
      ? this.error
      : this.query.length < 2
        ? "Type at least 2 characters."
        : this.searching
          ? "Searching…"
          : "No matches.";

    const progs = new Map(panes().filter((p) => p.terminal).map((p) => [p.terminal, p.program]));
    const icon = (hit) => {
      const p = hit.kind && progs.get(hit.address);
      if (p?.agent && p.icon) return p.tint ? svg(p.icon).size(14).flex_none().text_color(t.muted) : image(p.icon).w(14).h(14).flex_none();
      return svg(hit.kind ? "mods/workspace-chrome/terminal.svg" : "mods/files/file.svg").size(14).flex_none().text_color(t.muted);
    };
    const row = (hit, i) =>
      h_flex()
        .id(`lg-${i}`)
        .gap(8)
        .mx(4)
        .px(10)
        .py(4)
        .flex_none()
        .rounded(7)
        .cursor_pointer()
        .when(i === this.at, (el) => el.bg(t.hover))
        .hover((x) => x.bg(t.hover))
        .on_click(() => this.open(hit))
        .child(icon(hit))
        .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_color(t.foreground).child(hit.text || " "))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(hit.kind === "log" ? `${hit.address} · ${hit.where} · ${hit.agent} log` : hit.kind ? `${hit.address} · ${hit.where} · screen` : `${hit.path}:${hit.line}`)));

    return v_flex()
      .id("livegrep")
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
        this.select(cx);
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Live grep"))
          .when(this.searching, (el) => el.child(div().text_size(11).text_color(t.dim).child("searching…")))
          .child(div().flex_1())
          .child(div().text_size(11).text_color(t.dim).child(rows.length >= LIMIT ? `${LIMIT}+ matches` : rows.length ? `${rows.length} matches` : ""))
          .child(div().pl(8).text_size(11).text_color(t.dim).child(this.root ? this.root.replace(/^.*\//, "") : "")),
      )
      .child(
        h_flex().h(36).flex_none().px(10).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        rows.length
          ? h_flex()
              .h(440)
              .min_h(0)
              .flex_shrink(1)
              .gap(10)
              .items_start()
              .child(v_flex().id("lg-list").w(420).flex_none().h_full().min_h(0).overflow_y_scrollbar().children(rows.map(row)))
              .child(this.previewPane(t, sel))
          : div().px(10).py(10).text_color(this.error ? t.blocked : t.dim).child(empty),
      );
  }
}
