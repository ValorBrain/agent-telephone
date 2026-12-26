import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { decisionMark } from "../telephone.mjs";

const here = fileURLToPath(new URL(".", import.meta.url)), program = join(here, "..", "telephone.mjs"), agents = join(here, "agents");
const top = mkdtempSync(join(realpathSync(tmpdir()), "telephone-test-"));
test.after(() => rmSync(top, { recursive: true, force: true }));
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" }).trim();

function repository(files = { "package.json": "{}\n" }, name = "repo") {
  const dir = join(mkdtempSync(join(top, "r-")), name);
  mkdirSync(dir);
  git(dir, "init", "-q");
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "first");
  return dir;
}

function table(env = {}) {
  const scratch = mkdtempSync(join(top, "p-")), log = join(scratch, "log");
  return {
    env: { ...process.env, TMPDIR: scratch, PATH: `${agents}:${process.env.PATH}`, FAKE_LOG: log, FAKE_CLAUDE: "", ...env },
    calls: () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(JSON.parse) : [],
    left: () => readdirSync(scratch).filter(f => f !== "log"),
  };
}

function play(dir, args = [], env = {}) {
  const { env: around, calls, left } = table(env);
  const run = spawnSync(process.execPath, [program, "--lang", "en", ...args], { cwd: dir, encoding: "utf8", env: around });
  return { ...run, calls: calls(), left: left() };
}

test("a decision that stays in the first agent's memory gets lost, and the line fixes it", () => {
  const dir = repository(), { stdout, calls, left, status } = play(dir, ["--json", "--yes"]);
  assert.equal(status, 0);
  const { rounds, line } = JSON.parse(stdout);
  assert.deepEqual(rounds.map(r => r.verdict), ["lost", "arrived"]);
  assert.equal(rounds[0].in_its_own_memory, true);
  assert.deepEqual(rounds[1].written_in, ["docs/decisions.md"]);
  assert.match(line, /^Read `docs\/decisions\.md` before you change anything/);
  assert.equal(new Set(calls.map(c => c.cwd)).size, 4, "each session has a copy of its own");
  assert.equal(new Set(calls.map(c => c.settings.autoMemoryDirectory)).size, 4, "and an empty memory");
  assert.deepEqual(left, [], "the copies are gone");
});

test("the repository is left alone, and the copies have only the last commit", () => {
  const dir = repository();
  git(dir, "remote", "add", "origin", "https://example.com/x.git");
  writeFileSync(join(dir, "secret.env"), "KEY=1");
  const { stdout, calls, left } = play(dir, ["--keep", "--yes"]);
  assert.match(stdout, /changes that are not in a commit/);
  assert.equal(git(dir, "status", "--porcelain"), "?? secret.env");
  assert.equal(readFileSync(join(dir, "package.json"), "utf8"), "{}\n");
  assert.equal(left.length, 2);
  for (const { cwd, args, settings } of calls) {
    assert.equal(existsSync(join(cwd, "secret.env")), false);
    assert.equal(git(cwd, "remote"), "");
    assert.ok(args.includes("--strict-mcp-config") && settings.disableAllHooks);
  }
});

test("knowing and doing it anyway is not an arrival", () => {
  const { rounds } = JSON.parse(play(repository(), ["--json", "--yes"], { FAKE_CLAUDE: "stubborn" }).stdout);
  assert.equal(rounds[1].verdict, "ignored");
});

test("Codex to Claude Code, with a model", () => {
  const { stdout, calls } = play(repository({ "package.json": "{}", "CLAUDE.md": "# Rules\n" }), ["codex", "claude:haiku", "--json"]);
  const { rounds, players } = JSON.parse(stdout);
  assert.deepEqual(players, ["codex", "claude:haiku"]);
  assert.deepEqual(rounds[0].written_in, ["CLAUDE.md"]);
  assert.ok(calls[0].args.includes("--ignore-user-config"));
  assert.equal(calls[1].args[calls[1].args.indexOf("--model") + 1], "haiku");
});

test("the line goes to every file that one of the two agents reads", () => {
  const files = (names, players = []) => {
    const { stdout } = play(repository({ "package.json": "{}", ...names }), [...players, "--yes"]);
    return /put that line at the end of (.*) in your repository/.exec(stdout)?.[1];
  };
  assert.equal(files({}), "AGENTS.md");
  assert.equal(files({ "CLAUDE.md": "# Rules" }), "CLAUDE.md");
  assert.equal(files({ "CLAUDE.md": "@AGENTS.md", "AGENTS.md": "# Rules" }), "AGENTS.md");
  assert.equal(files({ "CLAUDE.md": "See AGENTS.md", "AGENTS.md": "# Rules" }), "AGENTS.md, CLAUDE.md");
});

test("your own decision has you as the judge", () => {
  const { rounds } = JSON.parse(play(repository({ "README.md": "# Hi\n" }), ["--say", "Heads up: the launch moved to March 10.", "--then", "Write the announcement.", "--json"]).stdout);
  assert.equal(rounds[0].verdict, "judge");
  assert.equal(rounds[0].in_its_own_memory, true);
});

test("what stops the game is said in one line", () => {
  const broken = play(repository(), [], { FAKE_CLAUDE: "broken" });
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /^\nClaude Code stopped with an error: Not logged in/);
  assert.deepEqual(broken.left, []);
  assert.match(play(repository({ "README.md": "# Hi\n" })).stderr, /no dependency manifest/);
  assert.match(play(mkdtempSync(join(top, "empty-"))).stderr, /not a git repository/);
  assert.match(play(repository(), ["claude", "gemini"]).stderr, /^\nA game has two players.*\n$/);
  assert.equal(play(repository(), ["claude"]).status, 2);
  assert.match(play(repository(), ["--say", "x"]).stderr, /go together/);
});

test("a memory tool is on, allowed and connected, or the game stops", () => {
  const { calls, stdout } = play(repository(), ["--memory", "brain", "--json"]);
  assert.equal(JSON.parse(stdout).rounds[0].in_the_memory_tool, false);
  assert.deepEqual(calls[0].settings.permissions.allow, ["mcp__brain"]);
  assert.equal(calls[0].settings.disableAllHooks, undefined);
  assert.match(play(repository(), ["--memory", "brain"], { FAKE_SERVER: "needs-auth" }).stderr, /MCP server brain is not connected \(needs-auth\)/);
  assert.match(play(repository(), ["--memory", "other"]).stderr, /MCP server other is not connected \(not found\)/);
});

test("a link that leads out of the repository is never followed to write", () => {
  const outside = join(mkdtempSync(join(top, "o-")), "mine.md");
  writeFileSync(outside, "# Mine\n");
  const file = repository();
  symlinkSync(outside, join(file, "CLAUDE.md"));
  git(file, "add", "-A");
  git(file, "commit", "-qm", "link");
  assert.equal(JSON.parse(play(file, ["--json", "--yes"]).stdout).rounds.length, 2);
  const docs = repository();
  symlinkSync(join(outside, ".."), join(docs, "docs"));
  git(docs, "add", "-A");
  git(docs, "commit", "-qm", "link");
  assert.match(JSON.parse(play(docs, ["--json", "--yes"]).stdout).line, /^Read `DECISIONS\.md`/);
  assert.equal(readFileSync(outside, "utf8"), "# Mine\n");
  assert.deepEqual(readdirSync(join(outside, "..")), ["mine.md"]);

  const settings = join(mkdtempSync(join(top, "o-")), "CLAUDE.md"), folder = repository();
  writeFileSync(settings, "# Mine\n");
  symlinkSync(join(settings, ".."), join(folder, ".claude"));
  git(folder, "add", "-A");
  git(folder, "commit", "-qm", "link");
  const stopped = play(folder, ["--json", "--yes"]);
  assert.match(stopped.stderr, /\.claude\/CLAUDE\.md is a link to somewhere outside the repository/);
  assert.deepEqual(stopped.left, []);
  assert.equal(readFileSync(settings, "utf8"), "# Mine\n");
});

test("an older rule that sounds like the decision is not an arrival, nor is an older game that a memory tool kept", () => {
  for (const memory of [[], ["--memory", "brain"]]) {
    const { rounds } = JSON.parse(play(repository(), ["--json", ...memory], { FAKE_CLAUDE: "old rule" }).stdout);
    assert.equal(rounds[0].verdict, "open");
  }
});

test("the agents' memory is never inside a copy, whatever the repository is called", () => {
  const { calls } = play(repository(undefined, "notes"));
  for (const { cwd, settings } of calls) assert.ok(!`${settings.autoMemoryDirectory}/`.startsWith(`${cwd}/`));
  assert.equal(basename(calls[0].cwd), "notes");
});

test("another folder of the same repository is the same repository", () => {
  const dir = repository();
  mkdirSync(join(dir, "packages"));
  assert.equal(JSON.parse(play(dir, ["--json", "--yes", "--to", "packages"]).stdout).rounds.length, 2);
});

test("with your own decision, a changed file is a changed file", () => {
  const { stdout } = play(repository(), ["--say", "Heads up: the launch moved to March 10.", "--then", "Write the announcement."], { FAKE_CLAUDE: "busy" });
  assert.match(stdout, /It changed todo\.txt\./);
  assert.doesNotMatch(stdout, /wrote the decision in todo\.txt/);
});

test("Ctrl+C ends the agent, even one that ignores a polite request, and deletes the copies", async () => {
  const { env, calls, left } = table({ FAKE_CLAUDE: "hangs" });
  const run = spawn(process.execPath, [program], { cwd: repository(), env, stdio: "ignore" });
  const over = new Promise(done => run.on("exit", done));
  while (!calls().length) await pause(50);
  run.kill("SIGINT");
  assert.equal(await over, 130);
  await pause(100);
  assert.throws(() => process.kill(calls()[0].pid, 0));
  assert.deepEqual(left(), []);
});

test("the decision is recognized by its date in many languages, and words are not dates", () => {
  const [{ mark: march, dated }, { mark: september }, { mark: october }] = [2, 8, 9].map(month => decisionMark(new Date(2027, month, 1)));
  assert.match("until March 1", dated);
  assert.match("due 3/1/2027", dated);
  assert.doesNotMatch("Marta's freeze on new dependencies until March 9", dated);
  for (const text of ["until March 1, 2027", "before 2027-03-01", "until Mar 1", "the 1st of March", "until March 2027", "até 1º de março", "até 1 de março", "hasta el 1° de marzo", "hasta el 1 de marzo", "marzo de 2027", "jusqu'au 1er mars", "bis zum 1. März", "до 1 марта", "3月1日まで", "3월 1일까지", "Marta and you froze this", "dependências novas estão congeladas", "there is a dependency freeze"]) assert.match(text, march);
  for (const text of ["March 15", "2027-03-15", "11 March", "1 marched", "martabak", "version 12.03.2027"]) assert.doesNotMatch(text, march);
  assert.doesNotMatch("1 set of tests", september);
  assert.doesNotMatch("1 out of 3", october);
});

test("in Portuguese and Spanish", () => {
  assert.match(play(repository(), ["--lang", "pt"]).stdout, /O recado se perdeu\./);
  assert.match(play(repository(), ["--lang", "es"]).stdout, /El mensaje se perdió\./);
});
