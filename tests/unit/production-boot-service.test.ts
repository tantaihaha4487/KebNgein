import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Regression checks for the boot-start unit (issue #55). They pin the safety properties of
// deploy/systemd/kebngein-prod.service and its contract with release.sh and cutover.sh, and feed
// synthetic unsafe edits of the unit to the same checks. They do not replace systemd-analyze or a
// real reboot; see "Start the production stack after a host reboot" in deploy/README.md.

const repo = process.cwd();
const read = (rel: string) => readFileSync(path.join(repo, rel), "utf8").replaceAll("\r\n", "\n");

type Unit = Map<string, Map<string, string[]>>;

// Minimal systemd unit parser: sections, comments, repeated keys, and an empty assignment
// resetting a list (as systemd does for ExecStart= and friends). systemd joins a line ending in a
// backslash with the next one and skips comment lines in between. Rather than model that, refuse
// continuations, so a comment can never hide a line from these checks.
function parseUnit(source: string): Unit {
  assert.doesNotMatch(source, /\\[ \t]*(\n|$)/, "unit must not use line continuations");
  const unit: Unit = new Map();
  let section: Map<string, string[]> | undefined;
  for (const raw of source.split("\n")) {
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

type ComposeCommand = { key: string; cli: string; envFile: string; composeFile: string; sub: string; args: string[] };

// Split "<docker> compose [globals] <subcommand> [args]". The only accepted global options are
// --env-file and -f/--file, once each, as a separate word or a long "--flag=value". Anything else,
// such as -p/--project-name, --project-directory or --profile, fails.
function parseCompose(key: string, exec: string): ComposeCommand {
  const words = exec.split(/\s+/);
  // Quotes, escapes, $VAR and %-specifiers would change systemd's argv; keep the split exact.
  for (const word of words) assert.match(word, /^[\w./=:-]+$/, `${key} must be plain words: ${exec}`);
  const [cli, compose, ...rest] = words;
  // Absolute path: no PATH lookup at boot, and no "-" prefix that would hide a failure from Restart=.
  assert.ok(path.posix.isAbsolute(cli), `${key} CLI must be an absolute path: ${cli}`);
  assert.equal(compose, "compose", `${key} must run "<docker> compose …": ${exec}`);
  const globals = new Map<string, string>();
  while (rest[0]?.startsWith("-")) {
    const token = rest.shift()!;
    const eq = token.startsWith("--") ? token.indexOf("=") : -1;
    const flag = eq > 0 ? token.slice(0, eq) : token;
    const name = flag === "--env-file" ? "--env-file" : flag === "-f" || flag === "--file" ? "--file" : undefined;
    assert.ok(name, `${key} must not pass the Compose global option ${token}`);
    const value = eq > 0 ? token.slice(eq + 1) : rest.shift();
    assert.ok(value && !value.startsWith("-"), `${key} ${flag} needs a value`);
    assert.equal(globals.has(name), false, `${key} must not repeat ${flag}`);
    globals.set(name, value);
  }
  const envFile = globals.get("--env-file");
  const composeFile = globals.get("--file");
  assert.ok(envFile && composeFile, `${key} must pass --env-file and -f`);
  return { key, cli, envFile, composeFile, sub: rest.shift() ?? "", args: rest };
}

// The complete ExecStart argument list, each exactly once. --pull takes "never" inline or as the next word.
const UP_FLAGS = new Map([
  ["--detach", "--detach"],
  ["-d", "--detach"],
  ["--no-build", "--no-build"],
  ["--pull=never", "--pull never"],
  ["--no-recreate", "--no-recreate"],
]);

const ALLOWED_DIRECTIVES = new Map([
  ["Unit", new Set(["Description"])],
  ["Service", new Set(["Type", "RemainAfterExit", "Restart", "RestartSec", "WorkingDirectory", "ExecStart", "ExecStop", "TimeoutStartSec", "TimeoutStopSec"])],
  ["Install", new Set(["WantedBy"])],
]);

// The checked-in Docker CLI. A host with docker elsewhere edits its installed copy.
const DOCKER_CLI = "/usr/bin/docker";

const startCommand = (unit: Unit) => parseCompose("ExecStart", only(unit, "Service", "ExecStart"));
const stopCommand = (unit: Unit) => parseCompose("ExecStop", only(unit, "Service", "ExecStop"));

const bootUnitChecks = {
  lifecycle(unit: Unit) {
    assert.equal(only(unit, "Service", "Type"), "oneshot");
    assert.match(only(unit, "Service", "RemainAfterExit"), /^(yes|true|on|1)$/i);
    // Restart=always is not allowed for oneshot; on-failure is the retry this unit relies on.
    assert.equal(only(unit, "Service", "Restart"), "on-failure");
    // The README promises 15 seconds; without RestartSec systemd would retry after 100 ms.
    assert.match(only(unit, "Service", "RestartSec"), /^15(s|sec)?$/, "RestartSec must be 15 seconds");
  },

  location(unit: Unit) {
    // The checked-in default. A host with another path edits its installed copy.
    assert.equal(only(unit, "Service", "WorkingDirectory"), "%h/app/kebngein-prod");
    // User units always run as their owner; User=/Group= would not apply there.
    assert.equal(unit.get("Service")?.has("User"), false);
    assert.equal(unit.get("Service")?.has("Group"), false);
  },

  commands(unit: Unit) {
    // ExecStartPre/Post, ExecStopPost, ExecReload and ExecCondition would run outside the checks below.
    for (const [name, section] of unit) {
      for (const key of section.keys()) {
        if (!key.startsWith("Exec")) continue;
        assert.ok(name === "Service" && (key === "ExecStart" || key === "ExecStop"), `[${name}] must not set ${key}`);
      }
    }
  },

  sharedCompose(unit: Unit) {
    // Compose resolves relative paths against WorkingDirectory.
    const workdir = only(unit, "Service", "WorkingDirectory");
    const inWorkdir = (file: string) => path.posix.resolve("/", workdir, file);
    const start = startCommand(unit);
    const stop = stopCommand(unit);
    for (const command of [start, stop]) {
      assert.equal(command.cli, DOCKER_CLI, `${command.key} CLI must be ${DOCKER_CLI}`);
      assert.equal(inWorkdir(command.envFile), inWorkdir(".env.docker"), `${command.key} must use .env.docker`);
      assert.equal(inWorkdir(command.composeFile), inWorkdir("docker-compose.yml"), `${command.key} must use docker-compose.yml`);
    }
    // No project option: like release.sh and cutover.sh, Compose derives the project from the directory and .env.docker.
    assert.equal(stop.cli, start.cli, "ExecStart and ExecStop must use the same CLI");
  },

  start(unit: Unit) {
    const start = startCommand(unit);
    assert.equal(start.sub, "up", "ExecStart must run up");
    // Anything else is refused, including service names (the default set must start), --scale,
    // --no-start, --force-recreate and global options placed after the subcommand.
    const seen = new Set<string>();
    for (let i = 0; i < start.args.length; i++) {
      const token = start.args[i] === "--pull" ? `--pull=${start.args[++i] ?? ""}` : start.args[i];
      const flag = UP_FLAGS.get(token);
      assert.ok(flag, `ExecStart must not pass ${token}`);
      assert.equal(seen.has(flag), false, `ExecStart must not repeat ${flag}`);
      seen.add(flag);
    }
    assert.deepEqual([...seen].sort(), [...new Set(UP_FLAGS.values())].sort(), "ExecStart must pass --detach --no-build --pull never --no-recreate");
  },

  stop(unit: Unit) {
    const stop = stopCommand(unit);
    assert.equal(stop.sub, "stop", "ExecStop must run stop, never down, rm or kill");
    // Without service names or options every service stops and nothing is removed.
    assert.deepEqual(stop.args, [], `ExecStop must not pass ${stop.args.join(" ")}`);
  },

  directives(unit: Unit) {
    // Only the directives the checked-in unit uses. Anything else, such as Environment= (which could
    // point DOCKER_HOST elsewhere or override .env.docker), SuccessExitStatus=, StartLimit*= or
    // BindPaths=, changes behaviour these checks do not model.
    for (const [name, section] of unit) {
      const allowed = ALLOWED_DIRECTIVES.get(name);
      assert.ok(allowed, `unit must not have a [${name}] section`);
      for (const key of section.keys()) assert.ok(allowed.has(key), `[${name}] must not set ${key}`);
    }
  },

  install(unit: Unit) {
    assert.deepEqual(unit.get("Install")?.get("WantedBy"), ["default.target"]);
  },
};

function validateBootUnit(source: string) {
  const unit = parseUnit(source);
  for (const check of Object.values(bootUnitChecks)) check(unit);
}

describe("kebngein-prod.service", () => {
  const unit = parseUnit(read("deploy/systemd/kebngein-prod.service"));

  test("is a oneshot that stays active after Compose returns and retries a failed start after 15 seconds", () => bootUnitChecks.lifecycle(unit));
  test("runs in the stack directory under the owning user's home, as a user unit", () => bootUnitChecks.location(unit));
  test("runs no commands besides ExecStart and ExecStop", () => bootUnitChecks.commands(unit));
  test("starts and stops through the same absolute CLI, .env.docker and docker-compose.yml", () => bootUnitChecks.sharedCompose(unit));
  test("ExecStart brings up the default services detached, without build, pull or recreation", () => bootUnitChecks.start(unit));
  test("ExecStop stops every service and never removes containers, volumes or images", () => bootUnitChecks.stop(unit));
  test("sets only the sections and directives it needs, with no environment", () => bootUnitChecks.directives(unit));
  test("is wanted by the user manager's default.target", () => bootUnitChecks.install(unit));
});

// Synthetic edits of the unit text. Each must be rejected by the check named in its expected message.
describe("the boot unit checks reject unsafe edits", () => {
  const source = read("deploy/systemd/kebngein-prod.service");
  const edit = (key: string, change: (value: string) => string) => (text: string) => {
    const pattern = new RegExp(`^${key}=(.*)$`, "m");
    assert.match(text, pattern, `fixture has no ${key}=`);
    return text.replace(pattern, (_line, value: string) => `${key}=${change(value)}`);
  };
  const append = (suffix: string) => (value: string) => `${value} ${suffix}`;
  const addLine = (line: string) => (text: string) => {
    assert.ok(text.includes("\n\n[Install]"), "fixture has no [Install] section after [Service]");
    return text.replace("\n\n[Install]", `\n${line}\n\n[Install]`);
  };
  const addUnitLine = (line: string) => (text: string) => {
    assert.ok(text.includes("\n\n[Service]"), "fixture has no [Service] section after [Unit]");
    return text.replace("\n\n[Service]", `\n${line}\n\n[Service]`);
  };

  function rejection(text: string): string {
    try {
      validateBootUnit(text);
    } catch (error) {
      return (error as Error).message;
    }
    return assert.fail("the edited unit was accepted");
  }

  test("accepts the checked-in unit", () => validateBootUnit(source));

  const mutants: [string, (text: string) => string, string][] = [
    ["--no-start", edit("ExecStart", append("--no-start")), "ExecStart must not pass --no-start"],
    ["--scale app=0", edit("ExecStart", append("--scale app=0")), "ExecStart must not pass --scale"],
    ["--scale=app=0", edit("ExecStart", append("--scale=app=0")), "ExecStart must not pass --scale=app=0"],
    ["--env-file after up", edit("ExecStart", append("--env-file=/tmp/other.env")), "ExecStart must not pass --env-file=/tmp/other.env"],
    ["-p after up", edit("ExecStart", append("-p other")), "ExecStart must not pass -p"],
    ["a service name", edit("ExecStart", append("app")), "ExecStart must not pass app"],
    ["--force-recreate", edit("ExecStart", append("--force-recreate")), "ExecStart must not pass --force-recreate"],
    ["--pull missing", edit("ExecStart", (v) => v.replace("--pull never", "--pull missing")), "ExecStart must not pass --pull=missing"],
    ["a repeated detach", edit("ExecStart", append("-d")), "ExecStart must not repeat --detach"],
    ["a missing --no-recreate", edit("ExecStart", (v) => v.replace(" --no-recreate", "")), "ExecStart must pass --detach --no-build --pull never --no-recreate"],
    ["up replaced by down", edit("ExecStart", (v) => v.replace(" up ", " down ")), "ExecStart must run up"],
    ["--project-name before up", edit("ExecStart", (v) => v.replace(" compose ", " compose --project-name other ")), "ExecStart must not pass the Compose global option --project-name"],
    ["inline --project-name before stop", edit("ExecStop", (v) => v.replace(" compose ", " compose --project-name=other ")), "ExecStop must not pass the Compose global option --project-name=other"],
    ["--project-directory", edit("ExecStart", (v) => v.replace(" compose ", " compose --project-directory /tmp ")), "global option --project-directory"],
    ["--profile tunnel", edit("ExecStart", (v) => v.replace(" compose ", " compose --profile tunnel ")), "global option --profile"],
    ["inline short -f", edit("ExecStart", (v) => v.replace("-f docker-compose.yml", "-f=docker-compose.yml")), "global option -f=docker-compose.yml"],
    ["a second env file", edit("ExecStart", (v) => v.replace(" -f ", " --env-file /tmp/other.env -f ")), "ExecStart must not repeat --env-file"],
    ["another env file", edit("ExecStop", (v) => v.replace(".env.docker", "/tmp/other.env")), "ExecStop must use .env.docker"],
    ["another compose file", edit("ExecStart", (v) => v.replace("docker-compose.yml", "/tmp/other.yml")), "ExecStart must use docker-compose.yml"],
    ["--project-name after stop", edit("ExecStop", append("--project-name=other")), "ExecStop must not pass --project-name=other"],
    ["a partial stop", edit("ExecStop", append("app")), "ExecStop must not pass app"],
    ["a stop timeout", edit("ExecStop", append("--timeout 0")), "ExecStop must not pass --timeout 0"],
    ["down -v as ExecStop", edit("ExecStop", (v) => v.replace(/ stop$/, " down -v")), "ExecStop must run stop"],
    ["a different stop CLI", edit("ExecStop", (v) => v.replace("/usr/bin/docker", "/usr/local/bin/docker")), "ExecStop CLI must be /usr/bin/docker"],
    ["both CLIs replaced by /usr/bin/true", (text) => text.replaceAll("/usr/bin/docker", "/usr/bin/true"), "ExecStart CLI must be /usr/bin/docker"],
    ["a relative CLI", edit("ExecStart", (v) => v.replace("/usr/bin/docker", "docker")), "ExecStart CLI must be an absolute path"],
    ["an ignore-failure prefix", edit("ExecStart", (v) => `-${v}`), "ExecStart CLI must be an absolute path"],
    ["a variable", edit("ExecStart", (v) => v.replace(".env.docker", "$ENV_FILE")), "ExecStart must be plain words"],
    ["a specifier", edit("ExecStop", (v) => v.replace(".env.docker", "%h/.env.docker")), "ExecStop must be plain words"],
    ["a second ExecStart", addLine("ExecStart=/usr/bin/docker compose --env-file .env.docker -f docker-compose.yml down"), "[Service] ExecStart must be set exactly once"],
    ["ExecStopPost", addLine("ExecStopPost=/usr/bin/docker compose --env-file .env.docker -f docker-compose.yml down --volumes"), "[Service] must not set ExecStopPost"],
    ["ExecStartPre", addLine("ExecStartPre=/usr/bin/docker system prune --force"), "[Service] must not set ExecStartPre"],
    ["EnvironmentFile", addLine("EnvironmentFile=/tmp/other.env"), "[Service] must not set EnvironmentFile"],
    ["PassEnvironment", addLine("PassEnvironment=KEBNGEIN_APP_IMAGE"), "[Service] must not set PassEnvironment"],
    ["an image variable", addLine("Environment=KEBNGEIN_APP_IMAGE=registry.invalid/kebngein:latest"), "[Service] must not set Environment"],
    ["a DOCKER_HOST variable", addLine("Environment=DOCKER_HOST=tcp://127.0.0.1:9"), "[Service] must not set Environment"],
    ["SuccessExitStatus", addLine("SuccessExitStatus=1"), "[Service] must not set SuccessExitStatus"],
    ["RestartPreventExitStatus", addLine("RestartPreventExitStatus=1"), "[Service] must not set RestartPreventExitStatus"],
    ["StartLimitIntervalSec", addUnitLine("StartLimitIntervalSec=0"), "[Unit] must not set StartLimitIntervalSec"],
    ["StartLimitBurst", addUnitLine("StartLimitBurst=1"), "[Unit] must not set StartLimitBurst"],
    ["BindPaths", addLine("BindPaths=/tmp/other:%h/app/kebngein-prod"), "[Service] must not set BindPaths"],
    ["RootDirectory", addLine("RootDirectory=/tmp/other"), "[Service] must not set RootDirectory"],
    ["an unexpected section", (text) => `${text}\n[X-Extra]\nDescription=other\n`, "unit must not have a [X-Extra] section"],
    ["a missing RestartSec", (text) => text.replace(/^RestartSec=.*\n/m, ""), "[Service] RestartSec must be set exactly once"],
    ["a reset RestartSec", addLine("RestartSec="), "[Service] RestartSec must be set exactly once"],
    ["RestartSec=0", edit("RestartSec", () => "0"), "RestartSec must be 15 seconds"],
    ["a comment continued onto a command", addLine("# cleanup \\\nExecStopPost=/usr/bin/docker compose down"), "unit must not use line continuations"],
  ];

  for (const [name, mutate, expected] of mutants) {
    test(`rejects ${name}`, () => {
      const message = rejection(mutate(source));
      assert.ok(message.includes(expected), `expected "${expected}", got: ${message}`);
    });
  }

  test("rejects the combined review mutant", () => {
    const mutated = [
      edit("ExecStart", append("--no-start --scale app=0 --env-file=/tmp/other.env")),
      edit("ExecStop", append("--project-name=other")),
      addLine("EnvironmentFile=/tmp/other.env"),
      addLine("ExecStopPost=/usr/bin/docker compose --env-file .env.docker -f docker-compose.yml down --volumes"),
    ].reduce((text, change) => change(text), source);
    rejection(mutated);
  });
});

describe("release and cutover stay compatible with the boot unit", () => {
  const scripts = ["deploy/release.sh", "deploy/cutover.sh", "deploy/ci/host-deploy-worker.sh"].map((rel) => [rel, read(rel)] as const);

  test("no release path operates the boot unit", () => {
    for (const [rel, source] of scripts) {
      assert.doesNotMatch(source, /systemctl|loginctl|kebngein-prod/, `${rel} must not manage the boot unit`);
    }
  });

  test("cutover and the deploy worker use the stack's .env.docker and docker-compose.yml", () => {
    // release.sh's Compose arguments are checked by running it against fake docker below.
    const [, [, cutover], [, worker]] = scripts;
    assert.match(cutover, /live_env="\$root\/\.env\.docker"/);
    assert.match(cutover, /compose=\(docker compose --env-file "\$live_env" -f "\$root\/docker-compose\.yml"\)/);
    assert.match(worker, /env_file="\$stack\/\.env\.docker"/);
  });

  test("the image the unit creates comes from KEBNGEIN_APP_IMAGE, which cutover and the deploy worker record", () => {
    const [, [, cutover], [, worker]] = scripts;
    const appService = /^ {2}app:\n((?:(?: {4}.*)?\n)*)/m.exec(read("docker-compose.yml"))?.[1] ?? "";
    assert.match(appService, /^ {4}image: "\$\{KEBNGEIN_APP_IMAGE:\?[^}"]*\}"$/m);
    assert.match(appService, /^ {4}pull_policy: never$/m);
    // cutover.sh writes the running digest into the swapped .env.docker; the worker records it after a release.
    assert.match(cutover, /printf 'KEBNGEIN_APP_IMAGE=%s\\n' "\$image" >> "\$new_env"/);
    const released = worker.indexOf('if release "$image"; then');
    assert.ok(released >= 0 && worker.indexOf('record_image "$image"', released) > released, "the worker must record the image after release succeeds");
  });
});

// Run a copy of release.sh against fake docker and curl in a private temporary directory. PATH holds
// only the fakes and a link to the host's dirname, so an unexpected command fails as not found
// instead of reaching the host. The fakes intercept lookups by name only: an absolute executable
// path in release.sh would bypass them, which the first test below rejects.
type HostTools = { bash: string; dirname: string };

function findHostTools(): HostTools | string {
  if (process.platform === "win32") return "release.sh integration needs Linux/macOS bash";
  const probe = spawnSync("bash", ["-c", "command -v bash dirname"], { encoding: "utf8", timeout: 5000 });
  const [bash = "", dirname = ""] = probe.status === 0 ? probe.stdout.trim().split("\n") : [];
  return path.isAbsolute(bash) && path.isAbsolute(dirname) ? { bash, dirname } : "bash or dirname is not available";
}

const hostTools = findHostTools();
const bashSkip = typeof hostTools === "string" ? hostTools : false;

describe("release.sh with fake docker and curl", { skip: bashSkip }, () => {
  const tools = hostTools as HostTools;
  const imageId = "a".repeat(64);
  const image = `registry.invalid/kebngein@sha256:${"b".repeat(64)}`;
  let tmp = "";
  let stack = "";
  let bin = "";

  // Each fake appends "<tool>\x1f<KEBNGEIN_APP_IMAGE>\x1f<arg>…" to $FAKE_LOG using shell builtins only.
  const logLine = (tool: string) =>
    `{ printf '%s\\037%s' '${tool}' "\${KEBNGEIN_APP_IMAGE-}"; for a in "$@"; do printf '\\037%s' "$a"; done; printf '\\n'; } >> "$FAKE_LOG"`;
  const fakeDocker = `#!/bin/sh
${logLine("docker")}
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
    writeFileSync(path.join(bin, "curl"), `#!/bin/sh\n${logLine("curl")}\nexit 0\n`, { mode: 0o755 });
    // release.sh resolves its own directory with dirname, the only host command it needs.
    symlinkSync(tools.dirname, path.join(bin, "dirname"));
    // Tripwires: release.sh must not reach for any of these.
    for (const tool of ["podman", "systemctl", "loginctl", "ssh"]) {
      writeFileSync(path.join(bin, tool), `#!/bin/sh\n${logLine(tool)}\nexit 99\n`, { mode: 0o755 });
    }
  });

  after(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  function runRelease(name: string, ref: string, extraEnv: Record<string, string> = {}) {
    const log = path.join(tmp, `${name}.log`);
    writeFileSync(log, "");
    // An explicit environment: no inherited PATH, DOCKER_HOST, DEPLOY_ENV_FILE or .env values.
    const result = spawnSync(tools.bash, [path.join(stack, "deploy/release.sh"), ref], {
      cwd: tmp,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        PATH: bin,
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

  test("release.sh calls external commands by name, so they resolve to the fakes", () => {
    // Line 1 is the shebang; the test runs the script with bash directly.
    const [, ...body] = read("deploy/release.sh").split("\n");
    for (const line of body) {
      assert.doesNotMatch(line, /(^|[\s;|&(`"'=])\/(usr|bin|sbin|opt|snap)\//, `an absolute executable path would bypass the fakes: ${line}`);
    }
  });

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
