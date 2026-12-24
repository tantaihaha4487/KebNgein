import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Regression checks for the boot-start unit (issue #55). They pin the safety properties of
// deploy/systemd/kebngein-prod.service and its contract with release.sh and cutover.sh. They
// do not replace systemd-analyze or a real reboot; see "Start the production stack after a
// host reboot" in deploy/README.md.

const repo = process.cwd();
const read = (rel: string) => readFileSync(path.join(repo, rel), "utf8").replaceAll("\r\n", "\n");

type Unit = Map<string, Map<string, string[]>>;

// Minimal systemd unit parser: sections, comments, line continuations, repeated keys, and an
// empty assignment resetting a list (as systemd does for ExecStart= and friends).
function parseUnit(source: string): Unit {
  const unit: Unit = new Map();
  let section: Map<string, string[]> | undefined;
  for (const raw of source.replace(/\\\n/g, " ").split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      section = unit.get(header[1]) ?? new Map();
      unit.set(header[1], section);
      continue;
    }
    const eq = line.indexOf("=");
    assert.ok(section && eq > 0, `unexpected unit line: ${line}`);
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    section.set(key, value === "" ? [] : [...(section.get(key) ?? []), value]);
  }
  return unit;
}

function only(unit: Unit, sectionName: string, key: string): string {
  const values = unit.get(sectionName)?.get(key) ?? [];
  assert.equal(values.length, 1, `[${sectionName}] ${key} must be set exactly once`);
  return values[0];
}

const COMPOSE_GLOBAL_VALUE_FLAGS = new Set(["--env-file", "-f", "--file", "-p", "--project-name", "--project-directory", "--profile", "--ansi", "--progress", "--parallel"]);
const COMPOSE_UP_VALUE_FLAGS = new Set(["--pull", "-t", "--timeout", "--wait-timeout", "--scale", "--exit-code-from", "--attach", "--no-attach"]);

type ComposeCommand = { cli: string; envFiles: string[]; files: string[]; globals: string[]; sub: string; args: string[] };

// Split an Exec line into the docker CLI, Compose global options, subcommand and its arguments.
function parseCompose(exec: string): ComposeCommand {
  // Quotes, escapes and $VAR expansion would change systemd's argv; keep the split exact.
  assert.doesNotMatch(exec, /["'\\$]/, `Exec line must be plain words: ${exec}`);
  const [cli, compose, ...rest] = exec.split(/\s+/);
  assert.equal(compose, "compose", `expected "<docker> compose …": ${exec}`);
  const result: ComposeCommand = { cli, envFiles: [], files: [], globals: [], sub: "", args: [] };
  while (rest.length > 0 && rest[0].startsWith("-")) {
    const token = rest.shift()!;
    const [flag, inline] = token.includes("=") ? token.split(/=(.*)/s, 2) : [token, undefined];
    const value = inline ?? (COMPOSE_GLOBAL_VALUE_FLAGS.has(flag) ? rest.shift() : undefined);
    if (flag === "--env-file") result.envFiles.push(value!);
    else if (flag === "-f" || flag === "--file") result.files.push(value!);
    else result.globals.push(flag);
  }
  result.sub = rest.shift() ?? "";
  result.args = rest;
  return result;
}

describe("kebngein-prod.service", () => {
  const unit = parseUnit(read("deploy/systemd/kebngein-prod.service"));
  const service = unit.get("Service");
  const workdir = only(unit, "Service", "WorkingDirectory");
  const start = parseCompose(only(unit, "Service", "ExecStart"));
  const stop = parseCompose(only(unit, "Service", "ExecStop"));
  const inWorkdir = (file: string) => path.posix.resolve(workdir, file);

  test("is a oneshot that stays active after Compose returns and retries a failed start", () => {
    assert.equal(only(unit, "Service", "Type"), "oneshot");
    assert.match(only(unit, "Service", "RemainAfterExit"), /^(yes|true|on|1)$/i);
    // Restart=always is not allowed for oneshot; on-failure is the retry this unit relies on.
    assert.equal(only(unit, "Service", "Restart"), "on-failure");
    const restartSec = service?.get("RestartSec")?.at(-1);
    if (restartSec !== undefined) assert.match(restartSec, /^[1-9]\d*s?$/, "RestartSec must be a positive delay");
  });

  test("runs in the stack directory under the owning user's home, as a user unit", () => {
    // The checked-in default. A host with another path edits its installed copy.
    assert.equal(workdir, "%h/app/kebngein-prod");
    // User units always run as their owner; User=/Group= would not apply there.
    assert.equal(service?.has("User"), false);
    assert.equal(service?.has("Group"), false);
  });

  test("starts and stops through the same absolute CLI, .env.docker and docker-compose.yml", () => {
    for (const command of [start, stop]) {
      // Absolute path: no PATH lookup at boot, and no "-" prefix that would hide a failure from Restart=.
      assert.ok(path.posix.isAbsolute(command.cli), `CLI must be an absolute path: ${command.cli}`);
      assert.deepEqual(command.envFiles.map(inWorkdir), [inWorkdir(".env.docker")]);
      assert.deepEqual(command.files.map(inWorkdir), [inWorkdir("docker-compose.yml")]);
      // Project name and directory must match release.sh/cutover.sh, which derive them the same way.
      assert.deepEqual(command.globals, [], `unexpected Compose global options: ${command.globals}`);
    }
    assert.equal(stop.cli, start.cli);
  });

  test("ExecStart brings up the default services detached, without build, pull or recreation", () => {
    assert.equal(start.sub, "up");
    const flags = new Set<string>();
    const positional: string[] = [];
    for (let i = 0; i < start.args.length; i++) {
      const token = start.args[i];
      if (COMPOSE_UP_VALUE_FLAGS.has(token)) flags.add(`${token}=${start.args[++i]}`);
      else if (token.startsWith("-")) flags.add(token);
      else positional.push(token);
    }
    assert.ok(flags.has("--detach") || flags.has("-d"), "must run detached");
    assert.ok(flags.has("--no-build"), "must not build");
    assert.ok(flags.has("--pull=never"), "must not pull");
    assert.ok(flags.has("--no-recreate"), "must keep existing containers, such as a released app");
    for (const forbidden of ["--build", "--force-recreate", "--always-recreate-deps", "--renew-anon-volumes", "-V", "--remove-orphans"]) {
      assert.equal(flags.has(forbidden), false, `must not pass ${forbidden}`);
    }
    assert.deepEqual([...flags].filter((flag) => flag.startsWith("--pull=") && flag !== "--pull=never"), []);
    assert.deepEqual(positional, [], "must start the default service set");
  });

  test("ExecStop stops containers and never removes containers, volumes or images", () => {
    assert.equal(stop.sub, "stop");
    const destructive = new Set(["down", "rm", "kill", "-v", "--volumes", "--rmi", "--remove-orphans"]);
    for (const [key, values] of service ?? []) {
      if (!key.startsWith("Exec")) continue;
      for (const value of values) {
        const hits = value.split(/\s+/).filter((token) => destructive.has(token));
        assert.deepEqual(hits, [], `${key} must not run ${hits.join(" ")}`);
      }
    }
  });

  test("leaves image and project selection to .env.docker", () => {
    // A unit-level variable would override the file that release tooling keeps up to date.
    for (const key of ["Environment", "EnvironmentFile"]) {
      for (const value of service?.get(key) ?? []) {
        assert.doesNotMatch(value, /KEBNGEIN_APP_IMAGE|COMPOSE_[A-Z_]+/, `${key} must not set ${value}`);
      }
    }
  });

  test("is wanted by the user manager's default.target", () => {
    assert.deepEqual(unit.get("Install")?.get("WantedBy"), ["default.target"]);
  });
});

describe("release and cutover stay compatible with the boot unit", () => {
  const scripts = ["deploy/release.sh", "deploy/cutover.sh", "deploy/ci/host-deploy-worker.sh"].map((rel) => [rel, read(rel)] as const);

  test("no release path operates the boot unit", () => {
    for (const [rel, source] of scripts) {
      assert.doesNotMatch(source, /systemctl|loginctl|kebngein-prod/, `${rel} must not manage the boot unit`);
    }
  });

  test("release tooling uses the stack's .env.docker and docker-compose.yml", () => {
    const [[, release], [, cutover], [, worker]] = scripts;
    assert.match(release, /env_file="\$\{DEPLOY_ENV_FILE:-\$root\/\.env\.docker\}"/);
    assert.match(release, /compose=\(docker compose --env-file "\$env_file" -f "\$root\/docker-compose\.yml"\)/);
    assert.match(cutover, /live_env="\$root\/\.env\.docker"/);
    assert.match(cutover, /compose=\(docker compose --env-file "\$live_env" -f "\$root\/docker-compose\.yml"\)/);
    assert.match(worker, /env_file="\$stack\/\.env\.docker"/);
  });

  test("the image the unit starts comes from KEBNGEIN_APP_IMAGE, which release tooling records", () => {
    const [, [, cutover], [, worker]] = scripts;
    const compose = read("docker-compose.yml");
    assert.match(compose, /\n {2}app:\n {4}image: "\$\{KEBNGEIN_APP_IMAGE:\?[^"]*\}"\n {4}pull_policy: never\n/);
    // cutover.sh writes the running digest into the swapped .env.docker; the worker records it after a release.
    assert.match(cutover, /printf 'KEBNGEIN_APP_IMAGE=%s\\n' "\$image" >> "\$new_env"/);
    assert.match(worker, /if release "\$image"; then\n\s+if record_image "\$image"; then/);
  });
});

// Run a copy of release.sh against fake docker and curl in a private temporary directory.
// Nothing here reaches a container engine, systemd, the network, a real .env or MongoDB.
const bashSkip =
  process.platform === "win32"
    ? "release.sh integration needs Linux/macOS bash"
    : spawnSync("bash", ["-c", "exit 0"], { stdio: "ignore", timeout: 5000 }).status !== 0
      ? "bash is not available"
      : false;

describe("release.sh with fake docker and curl", { skip: bashSkip }, () => {
  const imageId = "a".repeat(64);
  const image = `registry.invalid/kebngein@sha256:${"b".repeat(64)}`;
  let tmp = "";
  let stack = "";
  let bin = "";

  // Each fake appends "<tool>\x1f<KEBNGEIN_APP_IMAGE>\x1f<arg>…" to $FAKE_LOG.
  const logLine = `{ printf '%s\\037%s' "$(basename "$0")" "\${KEBNGEIN_APP_IMAGE-}"; for a in "$@"; do printf '\\037%s' "$a"; done; printf '\\n'; } >> "$FAKE_LOG"`;
  const fakeDocker = `#!/bin/sh
${logLine}
case "$1" in
  image) [ "$2" = inspect ] && { echo "sha256:$FAKE_IMAGE_ID"; exit 0; } ;;
  inspect) echo "sha256:\${FAKE_CONTAINER_IMAGE_ID:-$FAKE_IMAGE_ID}"; exit 0 ;;
  compose)
    shift
    while [ $# -gt 1 ]; do
      case "$1" in --env-file|-f) shift 2 ;; *) break ;; esac
    done
    case "$1" in
      up) exit 0 ;;
      ps) echo fake-app-container; exit 0 ;;
      port) echo 127.0.0.1:18080; exit 0 ;;
    esac ;;
esac
echo "fake docker: unexpected call: $*" >&2
exit 97
`;

  before(() => {
    tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "kebngein-release-test-")));
    stack = path.join(tmp, "stack");
    bin = path.join(tmp, "bin");
    mkdirSync(path.join(stack, "deploy"), { recursive: true });
    mkdirSync(bin);
    mkdirSync(path.join(tmp, "home"));
    // The copy resolves its stack root to the temporary directory, never this checkout.
    copyFileSync(path.join(repo, "deploy/release.sh"), path.join(stack, "deploy/release.sh"));
    writeFileSync(path.join(bin, "docker"), fakeDocker, { mode: 0o755 });
    writeFileSync(path.join(bin, "curl"), `#!/bin/sh\n${logLine}\nexit 0\n`, { mode: 0o755 });
    // Tripwires: release.sh must not reach for any of these.
    for (const tool of ["podman", "systemctl", "loginctl", "ssh"]) {
      writeFileSync(path.join(bin, tool), `#!/bin/sh\n${logLine}\nexit 99\n`, { mode: 0o755 });
    }
  });

  after(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  function runRelease(name: string, ref: string, extraEnv: Record<string, string> = {}) {
    const log = path.join(tmp, `${name}.log`);
    writeFileSync(log, "");
    // An explicit environment: no inherited DOCKER_HOST, DEPLOY_ENV_FILE or .env values.
    const result = spawnSync("bash", [path.join(stack, "deploy/release.sh"), ref], {
      cwd: tmp,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? "/usr/bin:/bin"}`,
        HOME: path.join(tmp, "home"),
        FAKE_LOG: log,
        FAKE_IMAGE_ID: imageId,
        ...extraEnv,
      },
    });
    const calls = readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [tool, appImage, ...args] = line.split("\x1f");
        return { tool, appImage, args };
      });
    return { ...result, calls };
  }

  test("replaces only the app with the pinned image, verifies it, and checks HTTP through Nginx", () => {
    const run = runRelease("success", image);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, `Serving ${image}\n`);
    assert.deepEqual(run.calls.map((call) => call.tool).filter((tool) => tool !== "docker" && tool !== "curl"), []);

    const docker = run.calls.filter((call) => call.tool === "docker");
    const composeCalls = docker.filter((call) => call.args[0] === "compose");
    // Without DEPLOY_ENV_FILE these are the same files the unit uses from its WorkingDirectory.
    const prefix = ["compose", "--env-file", path.join(stack, ".env.docker"), "-f", path.join(stack, "docker-compose.yml")];
    for (const call of composeCalls) assert.deepEqual(call.args.slice(0, prefix.length), prefix);

    const subcommands = composeCalls.map((call) => call.args.slice(prefix.length));
    assert.deepEqual(subcommands, [
      ["up", "-d", "--no-deps", "--wait", "--wait-timeout", "120", "app"],
      ["ps", "-q", "app"],
      ["port", "nginx", "8080"],
    ]);
    const up = composeCalls[0];
    assert.equal(up.appImage, image, "KEBNGEIN_APP_IMAGE must pin the requested digest for compose up");

    assert.deepEqual(
      docker.filter((call) => call.args[0] !== "compose").map((call) => call.args),
      [
        ["image", "inspect", "--format", "{{.Id}}", image],
        ["inspect", "--format", "{{.Image}}", "fake-app-container"],
      ],
    );

    const curl = run.calls.filter((call) => call.tool === "curl");
    assert.equal(curl.length, 1);
    assert.equal(curl[0].args.at(-1), "http://127.0.0.1:18080/");
    assert.ok(curl[0].args.includes("--fail"));
    assert.ok(curl[0].args.includes("--max-time"));
  });

  test("passes DEPLOY_ENV_FILE to every compose call", () => {
    const envFile = path.join(tmp, "synthetic.env");
    const run = runRelease("env-file", image, { DEPLOY_ENV_FILE: envFile });
    assert.equal(run.status, 0, run.stderr);
    const composeCalls = run.calls.filter((call) => call.tool === "docker" && call.args[0] === "compose");
    assert.equal(composeCalls.length, 3);
    for (const call of composeCalls) assert.deepEqual(call.args.slice(1, 3), ["--env-file", envFile]);
  });

  test("fails before the HTTP check when the started container runs another image", () => {
    const run = runRelease("mismatch", image, { FAKE_CONTAINER_IMAGE_ID: "c".repeat(64) });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /does not match/);
    assert.equal(run.calls.some((call) => call.tool === "curl"), false);
  });

  test("refuses a mutable tag without calling docker", () => {
    const run = runRelease("tag", "registry.invalid/kebngein:latest");
    assert.equal(run.status, 2);
    assert.deepEqual(run.calls, []);
  });
});
