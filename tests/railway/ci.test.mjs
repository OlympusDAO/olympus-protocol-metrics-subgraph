import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "vitest";
import { parse } from "yaml";

const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
const required = [255339842, "audit.yml"];

function releaseModule(sandbox) {
  const module = { exports: {} };
  vm.runInNewContext(readFileSync("scripts/railway-release.cjs", "utf8"), {
    ...sandbox,
    module,
  });
  return module.exports;
}

async function runWorkflowGate(script, sandbox) {
  const release = releaseModule({
    ...sandbox,
    require(name) {
      assert.fail(`Read-only gates must not load ${name}`);
    },
  });
  return vm.runInNewContext(`(async () => {${script}\n})()`, {
    ...sandbox,
    require(name) {
      assert.equal(name, "./scripts/railway-release.cjs");
      return release;
    },
  });
}

async function runGate(
  response,
  checks = [{ status: "completed", conclusion: "success" }],
  statuses = [],
  branchHead = "merged-release",
  workflowRuns = [],
) {
  const match = workflow.match(
    / {6}- name: Wait for external checks\n[\s\S]*? {10}script: \|\n([\s\S]*?)(?=^ {6}- name:)/m,
  );
  assert(match, "production apply must wait for merge CI");
  const calls = [];
  const attempts = new Map();
  let statusReads = 0;
  const script = match[1].replace(/^ {12}/gm, "");
  const sandbox = {
    process: { env: {} },
    context: {
      repo: { owner: "fixture", repo: "fixture" },
      runId: 42,
      sha: "merged-release",
    },
    core: { info() {} },
    setTimeout(resolve) {
      resolve();
    },
    github: {
      async paginate(method, args) {
        if (method === "workflow-runs") {
          assert.equal(args.head_sha, "merged-release");
          return workflowRuns;
        }
        assert.equal(args.ref, "merged-release");
        if (method === "statuses")
          return typeof statuses === "function" ? statuses(statusReads++) : statuses;
        return checks;
      },
      rest: {
        checks: { listForRef() {} },
        repos: {
          listCommitStatusesForRef: "statuses",
          async getBranch(args) {
            assert.equal(args.branch, "master");
            return {
              data: {
                commit: { sha: typeof branchHead === "function" ? branchHead() : branchHead },
              },
            };
          },
        },
        actions: {
          listWorkflowRunsForRepo: "workflow-runs",
          async getWorkflowRun(args) {
            assert.equal(args.run_id, 42);
            return { data: { check_suite_id: 100 } };
          },
          async listWorkflowRuns(args) {
            calls.push({ ...args });
            const attempt = attempts.get(args.workflow_id) ?? 0;
            attempts.set(args.workflow_id, attempt + 1);
            return {
              data: { workflow_runs: response(args.workflow_id, attempt) },
            };
          },
        },
      },
    },
  };
  await runWorkflowGate(script, sandbox);
  return calls;
}

test("requiring release gates only declares functions without reading environment or loading providers", () => {
  const release = releaseModule({
    process: new Proxy(
      {},
      {
        get() {
          assert.fail("Module loading must not use process or tokens");
        },
      },
    ),
    require(name) {
      assert.fail(`Module loading must not read, spawn or import ${name}`);
    },
  });
  assert.equal(typeof release.waitForExternalChecks, "function");
  assert.equal(typeof release.verify, "function");
});

test("production release checks out the exact push revision before read-only gates and gates bootstrap and credentials", async () => {
  const apply = workflow.split("\n  railway-apply:")[1];
  assert.match(apply, /^ {6}checks: read$/m);
  assert.match(apply, /^ {6}statuses: read$/m);
  const needs = apply.match(/^\s+needs:\s*\[([\s\S]*?)\]/m)?.[1];
  assert(needs, "production apply must declare its deployment gates");
  assert.deepEqual(
    needs
      .split(",")
      .map((job) => job.trim())
      .filter(Boolean)
      .sort(),
    ["source", "images"].sort(),
  );
  assert.deepEqual(parse(workflow).jobs["railway-apply"].environment, {
    name: "production",
    deployment: false,
  });
  const releaseSteps = parse(workflow).jobs["railway-apply"].steps.filter(
    (step) => step.env?.RAILWAY_API_TOKEN,
  );
  assert.equal(releaseSteps.length, 4);
  for (const step of releaseSteps) {
    assert.equal(step.env.RAILWAY_PROJECT_ID, `\${{ vars.RAILWAY_PROJECT_ID }}`);
    assert.equal(step.env.RAILWAY_ENVIRONMENT_ID, `\${{ vars.RAILWAY_ENVIRONMENT_ID }}`);
  }
  assert(!workflow.includes("  railway-plan:"));
  assert(!workflow.includes("run-id:"));
  assert(!apply.includes("actions/upload-artifact@"));
  assert(!apply.includes("actions/download-artifact@"));
  assert(!workflow.includes("secrets.RAILWAY_TOKEN"));
  assert.equal((workflow.match(/secrets.RAILWAY_DEPLOY_TOKEN/g) ?? []).length, 4);
  assert.match(apply, /steps:\n {6}- name: Checkout merged configuration\n/);
  const checkout = apply
    .split("- name: Checkout merged configuration")[1]
    .split("\n      - name:")[0];
  assert(checkout.includes("persist-credentials: false"));
  assert.match(checkout, /ref: \$\{\{ github\.sha \}\}/);
  assert(
    apply.indexOf("- name: Checkout merged configuration") <
      apply.indexOf("- name: Select production infrastructure change"),
  );
  assert(
    apply.indexOf("- name: Select production infrastructure change") <
      apply.indexOf("- name: Wait for external checks"),
  );
  assert(apply.indexOf("- name: Wait for external checks") < apply.indexOf("- name: Bootstrap"));
  assert(
    apply.indexOf("- name: Wait for external checks") <
      apply.indexOf("secrets.RAILWAY_DEPLOY_TOKEN"),
  );
  assert(!apply.includes('install-dependencies: "false"'));
  const steps = parse(workflow).jobs["railway-apply"].steps;
  assert.equal(
    parse(workflow).jobs["railway-apply"].if,
    "github.event_name == 'push' && github.ref == 'refs/heads/master'",
  );
  const eligibility = steps.find((step) => step.name === "Select production infrastructure change");
  assert(eligibility.id, "release selection must declare its output ID");
  const dependentSteps = [
    "Wait for external checks",
    "Bootstrap",
    "Apply base infrastructure",
    "Deploy and verify RPC cache",
    "Plan production changes",
    "Verify production plan target",
    "Apply reviewed production plan",
  ];
  assert.deepEqual(
    steps.map((step) => step.name),
    ["Checkout merged configuration", "Select production infrastructure change", ...dependentSteps],
  );
  assert.equal(parse(workflow).jobs["railway-apply"]["continue-on-error"] ?? false, false);
  assert.equal(
    parse(workflow).concurrency["cancel-in-progress"],
    `\${{ github.event_name == 'pull_request' }}`,
  );
  assert.deepEqual(parse(workflow).jobs["railway-apply"].concurrency, {
    group: "railway-infrastructure-production",
    "cancel-in-progress": false,
    queue: "max",
  });
  assert.equal(steps.find((step) => step.name === "Wait for external checks").env, undefined);
  assert.equal(steps.find((step) => step.name === "Verify production plan target").env, undefined);
  for (const step of steps) assert.equal(step["continue-on-error"] ?? false, false);
  for (const [name, method, args] of [
    ["Wait for external checks", "waitForExternalChecks", "{ github, context, core }"],
    ["Apply base infrastructure", "deployBase", "{ github, context, core }"],
    ["Deploy and verify RPC cache", "deployCache", "{ github, context, core }"],
    ["Plan production changes", "plan", "{ core }"],
    ["Verify production plan target", "verify", "{ github, context }"],
    ["Apply reviewed production plan", "deployPlan", "{ github, context, core }"],
  ])
    assert.equal(
      steps.find((step) => step.name === name).with.script.trim(),
      `await require("./scripts/railway-release.cjs").${method}(${args});`,
    );
  for (const name of dependentSteps)
    assert.equal(
      steps.find((step) => step.name === name).if,
      `steps.${eligibility.id}.outputs.relevant == 'true'`,
      name,
    );
  assert.equal(
    steps.find((step) => step.name === "Apply reviewed production plan").env
      .RAILWAY_CACHE_DEPLOYMENT_ID,
    `\${{ steps.cache.outputs.deployment-id }}`,
  );
  assert.match(apply, /group: railway-infrastructure-production/);
  assert(
    workflow.indexOf("- name: Wait for external checks") <
      workflow.indexOf("- name: Apply reviewed production plan"),
  );
  const calls = await runGate((_name, attempt) =>
    attempt === 0 ? [] : [{ status: "completed", conclusion: "success" }],
  );
  assert.deepEqual([...new Set(calls.map((call) => call.workflow_id))].sort(), required.toSorted());
  for (const call of calls) {
    assert.equal(call.head_sha, "merged-release");
    assert.equal(call.event, call.workflow_id === "audit.yml" ? "push" : "dynamic");
  }
  assert.equal(calls.filter((call) => call.workflow_id === 255339842).length, 2);
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  assert.match(ci, /^ {2}push:\n {4}branches: \[master\]$/m);
  for (const [job, path] of [["images", "security-scan.yml"]]) {
    const declaration = parse(ci).jobs[job];
    assert.equal(declaration.name, "Release images and integration");
    assert.equal(declaration.if, "github.event_name != 'pull_request'");
    assert.equal(declaration.uses, `./.github/workflows/${path}`);
    const reusable = readFileSync(`.github/workflows/${path}`, "utf8");
    assert.deepEqual(parse(reusable).on.schedule, [{ cron: "0 0 * * *" }]);
    assert.match(reusable, /^ {2}workflow_call:$/m);
    assert(!/^ {2}pull_request:/m.test(reusable));
    assert.equal(
      parse(reusable).on.workflow_call.outputs["expected-reports"].value,
      `\${{ jobs.images.outputs.expected-reports }}`,
    );
    assert.equal(
      parse(reusable).jobs.images.outputs["expected-reports"],
      `\${{ strategy.job-total }}`,
    );
    assert(!/^ {2}push:/m.test(reusable));
    assert(!reusable.includes(`group: \${{ github.workflow }}`));
  }
  const audit = readFileSync(".github/workflows/audit.yml", "utf8");
  assert.equal(parse(audit).jobs.audit.name, "Dependency audit");
  assert.deepEqual(parse(audit).on.schedule, [{ cron: "0 0 * * *" }]);
  assert.match(audit, /^ {2}push:\n {4}branches: \[master\]$/m);
  assert(!audit.includes("workflow_call:"));
  assert(!ci.includes("uses: ./.github/workflows/audit.yml"));
});

const mergedPR = {
  number: 7,
  merged_at: "2026-11-13",
  merge_commit_sha: "merged-release",
  base: { ref: "master", repo: { full_name: "fixture/fixture" } },
  head: { sha: "reviewed-head", repo: { full_name: "fixture/fixture" } },
};

async function selectRelease({
  prs,
  eventName = "push",
  ref = "refs/heads/master",
  push = {},
} = {}) {
  const match = workflow.match(
    / {6}- name: Select production infrastructure change\n[\s\S]*? {10}script: \|\n([\s\S]*?)(?=^ {6}- name:)/m,
  );
  assert(match, "CI must select trusted merged changes");
  const outputs = {};
  const calls = [];
  const sandbox = {
    require(name) {
      assert.fail(`Release eligibility must not load ${name} from the checkout`);
    },
    context: {
      repo: { owner: "fixture", repo: "fixture" },
      sha: "merged-release",
      payload: { repository: { full_name: "fixture/fixture" }, ...push },
      eventName,
      ref,
    },
    core: {
      info() {},
      setOutput(name, value) {
        outputs[name] = value;
      },
    },
    github: {
      async paginate(method, args) {
        assert.equal(method, "associated");
        assert.equal(args.commit_sha, "merged-release");
        return prs ?? [mergedPR];
      },
      rest: {
        repos: { listPullRequestsAssociatedWithCommit: "associated" },
        actions: {
          async listWorkflowRuns(args) {
            calls.push(args);
            throw new Error("PR plan lookup must not run");
          },
        },
      },
    },
  };
  const script = match[1].replace(/^ {12}/gm, "");
  await vm.runInNewContext(`(async () => {${script}\n})()`, sandbox);
  return { outputs, calls };
}

test("CI reconciles reviewed master merges including docs-only and fork PRs without PR plans", async () => {
  const { outputs, calls } = await selectRelease();
  assert.equal(outputs.relevant, "true");
  assert.deepEqual(calls, []);
  assert.equal(
    (
      await selectRelease({
        prs: [{ ...mergedPR, title: "docs: correct self-hosting guide" }],
      })
    ).outputs.relevant,
    "true",
  );
  await runGate(() => [{ status: "completed", conclusion: "success" }]);
  assert.equal(
    (
      await selectRelease({
        prs: [{ ...mergedPR, head: { repo: { full_name: "fork/fixture" } } }],
      })
    ).outputs.relevant,
    "true",
  );
  assert.equal(
    (await selectRelease({ prs: [{ ...mergedPR, head: { repo: null } }] })).outputs.relevant,
    "true",
  );
});

test("CI blocks deployment for direct pushes and untrusted merge targets", async () => {
  await assert.rejects(selectRelease({ prs: [] }), /reviewed PR merged into master/);
  for (const flag of ["forced", "created", "deleted"])
    await assert.rejects(selectRelease({ push: { [flag]: true } }), /exact master push/);
  for (const input of [
    { eventName: "pull_request" },
    { eventName: "workflow_dispatch" },
    { ref: "refs/heads/MASTER" },
    { ref: "refs/heads/develop" },
  ])
    await assert.rejects(selectRelease(input), /exact master push/);
  for (const merge_commit_sha of ["another-merge", null]) {
    await assert.rejects(
      selectRelease({ prs: [{ ...mergedPR, merge_commit_sha }] }),
      /reviewed PR merged into master/,
    );
  }
  for (const pr of [
    { ...mergedPR, merged_at: null },
    { ...mergedPR, base: { ...mergedPR.base, ref: "another-branch" } },
    {
      ...mergedPR,
      base: { ref: "master", repo: { full_name: "another/fixture" } },
    },
    { ...mergedPR, base: { ref: "master", repo: null } },
  ]) {
    await assert.rejects(selectRelease({ prs: [pr] }), /reviewed PR merged into master/);
  }
});

test("production apply blocks failed managed CodeQL and additional commit checks", async () => {
  await assert.rejects(
    runGate((name) => [
      {
        status: "completed",
        conclusion: name === 255339842 ? "failure" : "success",
      },
    ]),
    /255339842: failure/,
  );
  for (const status of ["completed", "in_progress"]) {
    await assert.rejects(
      runGate(
        () => [{ status: "completed", conclusion: "success" }],
        [
          {
            name: "Socket Security",
            status,
            conclusion: status === "completed" ? "failure" : null,
          },
        ],
      ),
      status === "completed" ? /Socket Security/ : /Timed out/,
    );
  }
});

test("production apply rejects failed or skipped merge CI", async () => {
  for (const workflow of required)
    for (const conclusion of ["failure", "cancelled", "skipped"]) {
      await assert.rejects(
        runGate((name) => [
          {
            status: "completed",
            conclusion: name === workflow ? conclusion : "success",
          },
        ]),
        new RegExp(conclusion),
      );
    }
});

test("production apply times out when merge CI never finishes", async () => {
  await assert.rejects(
    runGate(() => [{ status: "in_progress", conclusion: null }]),
    /Timed out/,
  );
  await assert.rejects(
    runGate(() => []),
    /Timed out/,
  );
  await assert.rejects(
    runGate((name) =>
      name === "audit.yml" ? [] : [{ status: "completed", conclusion: "success" }],
    ),
    /Timed out/,
  );
  await assert.rejects(
    runGate(() => [{ status: "completed", conclusion: "success" }], []),
    /Timed out/,
  );
});

test("optional neutral or skipped checks do not block successful required workflows", async () => {
  await runGate(
    () => [{ status: "completed", conclusion: "success" }],
    [
      { status: "completed", conclusion: "neutral" },
      { status: "completed", conclusion: "skipped" },
    ],
  );
});

test("production apply excludes its own check suite without ignoring other apply jobs", async () => {
  const ownCheck = {
    name: "apply",
    status: "in_progress",
    conclusion: null,
    check_suite: { id: 100 },
  };
  const success = { status: "completed", conclusion: "success" };
  await runGate(() => [success], [ownCheck, success]);
  await assert.rejects(
    runGate(() => [success], [ownCheck, { ...ownCheck, check_suite: { id: 101 } }, success]),
    /Timed out/,
  );
});

test("production apply excludes only same-SHA scheduled and manual drift check suites", async () => {
  const success = { status: "completed", conclusion: "success" };
  const runs = ["schedule", "workflow_dispatch"].map((event, index) => ({
    head_sha: "merged-release",
    path:
      index === 0
        ? ".github/workflows/railway-drift.yml@master"
        : ".github/workflows/railway-drift.yml",
    event,
    check_suite_id: 201 + index,
  }));
  const checks = [
    success,
    { name: "Plan production drift", status: "queued", check_suite: { id: 201 } },
    {
      name: "Plan production drift",
      status: "completed",
      conclusion: "failure",
      check_suite: { id: 202 },
    },
  ];
  await runGate(() => [success], checks, [], "merged-release", runs);
  for (const change of [
    { head_sha: "older-release" },
    { head_sha: undefined },
    { path: ".github/workflows/other.yml@master" },
    { path: ".github/workflows/railway-drift.yml@" },
    { path: 42 },
    { path: undefined },
    { event: "push" },
    { event: undefined },
    { check_suite_id: undefined },
  ]) {
    await assert.rejects(
      runGate(() => [success], checks, [], "merged-release", [runs[0], { ...runs[1], ...change }]),
      /Plan production drift: failure/,
    );
  }
});

test("production apply blocks failed or pending external commit statuses", async () => {
  const codeql = () => [{ status: "completed", conclusion: "success" }];
  for (const state of ["failure", "error", "pending"]) {
    await assert.rejects(
      runGate(codeql, undefined, [{ context: "security/snyk (Olympus DAO)", state }]),
      state === "pending" ? /Timed out/ : /security\/snyk/,
    );
  }
  const calls = await runGate(codeql, undefined, (attempt) => [
    {
      context: "security/snyk (Olympus DAO)",
      state: attempt === 0 ? "pending" : "success",
    },
  ]);
  assert.equal(calls.length, required.length * 2);
});

test("production apply uses the newest status per context and excludes downstream deployments", async () => {
  const codeql = () => [{ status: "completed", conclusion: "success" }];
  await runGate(codeql, undefined, [
    { context: "security/snyk (Olympus DAO)", state: "success" },
    { context: "security/snyk (Olympus DAO)", state: "failure" },
    { context: "treasury-subgraph - snapshot-publisher", state: "pending" },
    { context: "treasury-subgraph - snapshot-monitor", state: "failure" },
  ]);
  await assert.rejects(
    runGate(codeql, undefined, [
      { context: "security/snyk (Olympus DAO)", state: "pending" },
      { context: "security/snyk (Olympus DAO)", state: "success" },
    ]),
    /Timed out/,
  );
});

async function verifyPlan({
  raw,
  branchHead = "merged-release",
  kind = "railway.config.plan",
  version = 1,
  changeSet = { version: 1, changes: [] },
} = {}) {
  const sandbox = {
    process: {
      env: {
        RUNNER_TEMP: "/fixture-private",
        RAILWAY_ENVIRONMENT_ID: "production",
      },
    },
    context: {
      repo: { owner: "fixture", repo: "fixture" },
      sha: "merged-release",
    },
    require(name) {
      if (name === "node:fs")
        return {
          readFileSync(path) {
            assert.equal(path, "/fixture-private/railway-plan.json");
            if (raw !== undefined) return raw;
            return JSON.stringify({
              kind,
              version,
              changeSet,
            });
          },
        };
      assert.fail(`Unexpected custom saved-plan verification: ${name}`);
    },
    github: {
      rest: {
        repos: {
          async getBranch(args) {
            assert.equal(args.branch, "master");
            return { data: { commit: { sha: branchHead } } };
          },
        },
      },
    },
  };
  await releaseModule(sandbox).verify(sandbox);
}

test("automatic apply blocks existing main DB image transitions but permits normal unrelated changes", async () => {
  await assert.rejects(verifyPlan({ raw: "fixture-private-plan-do-not-log" }), (error) => {
    assert.match(error.message, /Native Railway plan could not be read/);
    assert(!error.message.includes("fixture-private-plan-do-not-log"));
    return true;
  });
  const sourceUpdate = {
    kind: "resource.update",
    address: "database.Postgres",
    field: "source",
    before: {
      type: "image",
      image: "ghcr.io/railwayapp-templates/postgres-ssl:16",
    },
    after: {
      type: "image",
      image: "ghcr.io/railwayapp-templates/postgres-ssl:18@sha256:fixture",
    },
    severity: "safe",
    deployEffect: "deploy",
  };
  const check = (changes) => verifyPlan({ changeSet: { version: 1, changes } });
  await assert.rejects(check([sourceUpdate]), /separately approved manual reset/);
  await assert.rejects(check([{ ...sourceUpdate, before: null }]), /manual reset/);
  await assert.rejects(check([{ ...sourceUpdate, after: {} }]), /manual reset/);
  await check([{ ...sourceUpdate, address: "service.frontend" }]);
  await check([{ ...sourceUpdate, field: "deploy", before: {}, after: {} }]);
  await check([{ ...sourceUpdate, before: sourceUpdate.after }]);
  await check([
    {
      kind: "resource.create",
      address: "database.Postgres",
      resource: { source: sourceUpdate.after },
    },
  ]);
  for (const changeSet of [null, {}, { version: 2, changes: [] }, { version: 1, changes: [null] }])
    await assert.rejects(verifyPlan({ changeSet }), /saved plan/i);
  await assert.rejects(verifyPlan({ kind: "unknown" }), /saved plan/i);
  await assert.rejects(verifyPlan({ version: 2 }), /saved plan/i);
});

test("production apply rejects an older queued release after master advances", async () => {
  let branchReads = 0;
  await assert.rejects(
    runGate(
      () => [],
      undefined,
      [],
      () => (++branchReads === 1 ? "merged-release" : "newer-release"),
    ),
    /advanced/,
  );
  await assert.rejects(
    runGate(() => [{ status: "completed", conclusion: "success" }], undefined, [], "newer-release"),
    /advanced/,
  );
  await assert.rejects(verifyPlan({ branchHead: "newer-release" }), /advanced/);
  assert(
    workflow.indexOf("- name: Verify production plan target") <
      workflow.indexOf("- name: Apply reviewed production plan"),
  );
});

function cacheSnapshot(project, env, deploymentId, healthcheckPath = "/release-health") {
  return {
    environment: {
      id: env,
      projectId: project,
      serviceInstances: {
        pageInfo: { hasNextPage: false },
        edges: [
          {
            node: {
              serviceName: "rpc-cache",
              serviceId: "fixture-cache",
              healthcheckPath,
              activeDeployments: [{ id: deploymentId, status: "SUCCESS" }],
            },
          },
        ],
      },
    },
  };
}

test("the release admits only the healthy deployment from the exact cache source upload", async () => {
  async function deploy({
    status = "SUCCESS",
    healthcheckPath,
    environmentId = "fixture-env",
    unavailable = false,
    activeUnavailable = false,
    skippedReason,
    pendingHistory,
    history = [
      ["uploaded-cache", "SKIPPED"],
      ["queued-cache", "REMOVED"],
      ["old-cache", "SUCCESS"],
    ],
  } = {}) {
    const calls = [];
    let polled = false;
    let inactiveSnapshotReturned = false;
    let activeSnapshotReturned = false;
    const sandbox = {
      context: { repo: {}, sha: "exact-merge" },
      github: {
        rest: { repos: { getBranch: async () => ({ data: { commit: { sha: "exact-merge" } } }) } },
      },
      process: {
        env: {
          RUNNER_TEMP: "/test",
          RAILWAY_PROJECT_ID: "fixture-project",
          RAILWAY_ENVIRONMENT_ID: "fixture-env",
        },
        umask() {},
      },
      setTimeout(resolve) {
        resolve();
      },
      core: {
        info() {},
        setOutput(key, value) {
          if (status !== "SKIPPED")
            assert(activeSnapshotReturned, "deployment must be active before publishing its ID");
          calls.push([key, value]);
        },
      },
      require(name) {
        if (name === "node:fs")
          return { mkdirSync() {}, mkdtempSync: () => "/test/cache", rmSync() {} };
        assert.equal(name, "node:child_process");
        return {
          spawnSync(command, args) {
            if (command === "git") {
              assert.deepEqual(
                [...args],
                ["archive", "--format=tar", "--output=/test/cache/source.tar", "exact-merge"],
              );
              return { status: 0 };
            }
            if (command === "tar") return { status: 0 };
            assert.equal(command, "railway");
            if (args[0] === "up") {
              assert.deepEqual(
                [...args],
                [
                  "up",
                  "/test/cache/source",
                  "--path-as-root",
                  "--detach",
                  "--json",
                  "--project",
                  "fixture-project",
                  "--environment",
                  "fixture-env",
                  "--service",
                  "fixture-cache",
                ],
              );
              return { status: 0, stdout: JSON.stringify({ deploymentId: "uploaded-cache" }) };
            }
            assert.equal(args[0], "api");
            if (unavailable && args[1].includes("deployment(id:")) {
              unavailable = false;
              return { status: 1 };
            }
            if (activeUnavailable && polled && !args[1].includes("deployment(id:")) {
              activeUnavailable = false;
              return { status: 1 };
            }
            if (args[1].includes("deployments(first:")) {
              const attempts = pendingHistory ?? history;
              pendingHistory = undefined;
              const edges = attempts.map(([id, status]) => ({ node: { id, status } }));
              return { status: 0, stdout: JSON.stringify({ data: { deployments: { edges } } }) };
            }
            const deploymentQuery = args[1].includes("deployment(id:");
            const deploymentActive = polled && inactiveSnapshotReturned && status !== "SKIPPED";
            const data = deploymentQuery
              ? {
                  deployment: {
                    id: "uploaded-cache",
                    status,
                    environmentId,
                    serviceId: "fixture-cache",
                    meta: { skippedReason },
                  },
                }
              : cacheSnapshot(
                  "fixture-project",
                  "fixture-env",
                  deploymentActive ? "uploaded-cache" : "old-cache",
                  healthcheckPath,
                );
            if (data.deployment) polled = true;
            else if (deploymentActive) activeSnapshotReturned = true;
            else if (polled) inactiveSnapshotReturned = true;
            return { status: 0, stdout: JSON.stringify({ data }) };
          },
        };
      },
    };
    await releaseModule(sandbox).deployCache(sandbox);
    return calls;
  }
  assert.deepEqual(await deploy(), [["deployment-id", "uploaded-cache"]]);
  assert.deepEqual(await deploy({ unavailable: true }), [["deployment-id", "uploaded-cache"]]);
  assert.deepEqual(await deploy({ activeUnavailable: true }), [
    ["deployment-id", "uploaded-cache"],
  ]);
  await assert.rejects(deploy({ healthcheckPath: "/healthcheck" }), /did not configure/);
  await assert.rejects(deploy({ status: "FAILED" }), /application changes were withheld/);
  await assert.rejects(deploy({ environmentId: "wrong-env" }), /deployment identity/);
  const unchanged = { status: "SKIPPED", skippedReason: "No changes to watched files" };
  assert.deepEqual(await deploy(unchanged), [["deployment-id", "old-cache"]]);
  assert.deepEqual(await deploy({ ...unchanged, activeUnavailable: true }), [
    ["deployment-id", "old-cache"],
  ]);
  assert.deepEqual(
    await deploy({
      ...unchanged,
      pendingHistory: [
        ["new-cache", "BUILDING"],
        ["old-cache", "SUCCESS"],
      ],
    }),
    [["deployment-id", "old-cache"]],
  );
  for (const skippedReason of [undefined, "CI check suite failed"])
    await assert.rejects(
      deploy({ status: "SKIPPED", skippedReason }),
      /application changes were withheld/,
    );
  for (const history of [
    [],
    [
      ["failed-cache", "FAILED"],
      ["old-cache", "SUCCESS"],
    ],
    [["inactive-cache", "SUCCESS"]],
  ])
    await assert.rejects(deploy({ ...unchanged, history }), /no active cache deployment/);
});

test("base apply stops before planning while an earlier owner controls its resources", async () => {
  for (const [owner, expected] of [
    ["*", /Whole-project IaC ownership requires migration/],
    ["rpc-cache-bootstrap", /Transfer existing cache bootstrap ownership/],
  ]) {
    const sandbox = {
      process: { env: { RAILWAY_ENVIRONMENT_ID: "fixture-env" } },
      context: { repo: {}, sha: "exact-merge" },
      github: {
        rest: { repos: { getBranch: async () => ({ data: { commit: { sha: "exact-merge" } } }) } },
      },
      require(name) {
        assert.equal(name, "node:child_process");
        return {
          spawnSync(command, args) {
            assert.equal(command, "railway");
            assert.deepEqual([...args], ["config", "partials", "list", "--json"]);
            return {
              status: 0,
              stdout: JSON.stringify({
                ok: true,
                environmentId: "fixture-env",
                iacPartials: { "service.rpc-cache": owner },
              }),
            };
          },
        };
      },
    };
    await assert.rejects(releaseModule(sandbox).deployBase(sandbox), expected);
  }
});

async function checkNativeApplyResult(result, options = {}) {
  const {
    exitCode = 0,
    raw,
    savedPlan = JSON.stringify({ changeSet: { changes: [] } }),
    error,
    operation = "deployPlan",
    branchHead = "merged-release",
    branchError = false,
    token = "fixture-only",
    project,
    environment,
    activeCache = "verified-cache",
    activeUnavailable = false,
    advanceAfterCache = false,
    replaceAfterCache = false,
    remainingChanges = [],
    remainingClaim = false,
  } = {
    project: "fixture-project-id",
    environment: "fixture-production-id",
    ...options,
  };
  assert(
    workflow.includes(
      `await require("./scripts/railway-release.cjs").${operation}({ ${operation === "deployPlan" ? "github, context, core" : "core"} });`,
    ),
    "CI must invoke the extracted native command with private output",
  );
  let branchChecked = false;
  let cacheChecked = false;
  let cacheReplaced = false;
  let currentPlan = savedPlan;
  let privateUmask = false;
  const privateMarker = "fixture-private-output-do-not-log";
  const logs = [];
  try {
    const sandbox = {
      context: { repo: { owner: "fixture", repo: "fixture" }, sha: "merged-release" },
      github: {
        rest: {
          repos: {
            async getBranch(args) {
              assert.deepEqual(
                { ...args },
                { owner: "fixture", repo: "fixture", branch: "master" },
              );
              if (branchError) throw new Error("fixture branch unavailable");
              branchChecked = true;
              const sha = advanceAfterCache && cacheChecked ? "newer-release" : branchHead;
              if (replaceAfterCache && cacheChecked) cacheReplaced = true;
              return { data: { commit: { sha } } };
            },
          },
        },
      },
      process: {
        env: {
          RAILWAY_API_TOKEN: token,
          RUNNER_TEMP: "/fixture-private",
          RAILWAY_PROJECT_ID: project,
          RAILWAY_ENVIRONMENT_ID: environment,
          RAILWAY_CACHE_DEPLOYMENT_ID: "verified-cache",
        },
        umask(mode) {
          assert.equal(mode, 0o077);
          privateUmask = true;
        },
      },
      core: {
        info(message) {
          logs.push(message);
        },
      },
      setTimeout(resolve) {
        resolve();
      },
      require(name) {
        if (name === "node:fs")
          return {
            readFileSync(path, encoding) {
              assert.equal(path, "/fixture-private/railway-plan.json");
              assert.equal(encoding, "utf8");
              return currentPlan;
            },
          };
        assert.equal(name, "node:child_process");
        return {
          spawnSync(command, args, options) {
            assert.equal(command, "railway");
            if (args[0] === "api") {
              if (activeUnavailable && !cacheChecked) {
                cacheChecked = true;
                return { status: 1 };
              }
              cacheChecked = true;
              return {
                status: 0,
                stdout: JSON.stringify({
                  data: cacheSnapshot(
                    project,
                    environment,
                    cacheReplaced ? "older-cache" : activeCache,
                  ),
                }),
              };
            }
            if (args[1] === "apply") {
              assert(branchChecked, "master must be checked before native apply");
              assert.equal(branchHead, "merged-release");
              assert(!cacheReplaced, "apply must reject a replaced cache");
            }
            if (args[1] === "plan")
              assert(privateUmask, "plan files must be private before native write");
            assert.equal(
              JSON.stringify(args),
              JSON.stringify(
                args[1] === "apply"
                  ? [
                      "config",
                      "apply",
                      "--environment",
                      "fixture-production-id",
                      "--plan",
                      "/fixture-private/railway-plan.json",
                      "--yes",
                      "--json",
                    ]
                  : [
                      "config",
                      "plan",
                      "--environment",
                      "fixture-production-id",
                      "--out",
                      "/fixture-private/railway-plan.json",
                    ],
              ),
            );
            assert.equal(JSON.stringify(options.stdio), '["ignore","pipe","pipe"]');
            if (operation === "deployPlan" && args[1] === "plan") {
              currentPlan = JSON.stringify({
                kind: "railway.config.plan",
                version: 1,
                claim: remainingClaim,
                changeSet: { version: 1, changes: remainingChanges },
              });
              return { status: 0 };
            }
            return {
              status: exitCode,
              error,
              stdout: raw ?? JSON.stringify({ ...result, outputs: privateMarker }),
              stderr: privateMarker,
            };
          },
        };
      },
    };
    await releaseModule(sandbox)[operation](sandbox);
    assert.equal(logs.length, operation === "deployPlan" ? 2 : 1);
  } catch (failure) {
    assert(!failure.message.includes(privateMarker));
    throw failure;
  } finally {
    assert(logs.every((message) => !message.includes(privateMarker)));
  }
}

test("native apply rechecks master before sending the saved plan", async () => {
  const result = { status: "applied", changes: [] };
  await checkNativeApplyResult(result);
  await checkNativeApplyResult(result, { activeUnavailable: true });
  await assert.rejects(checkNativeApplyResult(result, { branchHead: "newer-release" }), /advanced/);
  await assert.rejects(checkNativeApplyResult(result, { advanceAfterCache: true }), /advanced/);
  await assert.rejects(
    checkNativeApplyResult(result, { replaceAfterCache: true }),
    /no longer active/,
  );
  await assert.rejects(checkNativeApplyResult(result, { branchError: true }), /branch unavailable/);
  await assert.rejects(
    checkNativeApplyResult(result, { activeCache: "older-cache" }),
    /no longer active/,
  );
});

test("production apply provisions planned buckets and verifies a fresh plan before deployments", async () => {
  const create = {
    kind: "resource.create",
    address: "bucket.monitor-state",
    resource: { type: "bucket", name: "monitor-state", config: { region: "sjc" } },
  };
  async function reconcile({
    exists = true,
    stillMissing = false,
    drifted = false,
    stale = false,
    staged = 0,
    advanceAfter,
  } = {}) {
    let changes = [create];
    const calls = [];
    const sandbox = {
      context: { repo: { owner: "fixture", repo: "fixture" }, sha: "merged-release" },
      github: {
        rest: {
          repos: {
            async getBranch() {
              calls.push("verify master");
              return {
                data: {
                  commit: {
                    sha: calls.includes(advanceAfter) ? "newer-release" : "merged-release",
                  },
                },
              };
            },
          },
        },
      },
      process: {
        env: {
          RAILWAY_API_TOKEN: "fixture-only",
          RUNNER_TEMP: "/fixture-private",
          RAILWAY_PROJECT_ID: "fixture-project",
          RAILWAY_ENVIRONMENT_ID: "fixture-environment",
        },
        umask() {},
      },
      core: { info() {} },
      require(name) {
        if (name === "node:fs") {
          return {
            readFileSync: () =>
              JSON.stringify({
                kind: "railway.config.plan",
                version: 1,
                environmentId: "fixture-environment",
                configEtag: "reviewed-etag",
                changeSet: { version: 1, changes },
              }),
          };
        }
        assert.equal(name, "node:child_process");
        return {
          spawnSync(command, args) {
            assert.equal(command, "railway");
            if (args[0] === "api") {
              const input = JSON.parse(args[3]);
              let data;
              if (args[1].startsWith("query")) {
                calls.push("inventory");
                assert.deepEqual(input, { project: "fixture-project", env: "fixture-environment" });
                data = {
                  project: {
                    id: "fixture-project",
                    buckets: {
                      edges: exists
                        ? [{ node: { id: "fixture-bucket", name: "monitor-state" } }]
                        : [],
                      pageInfo: { hasNextPage: false },
                    },
                  },
                  environment: {
                    id: "fixture-environment",
                    projectId: "fixture-project",
                    configEtag: stale ? "changed-etag" : "reviewed-etag",
                    unmergedChangesCount: staged,
                    config: { buckets: {} },
                  },
                };
              } else if (args[1].includes("bucketCreate")) {
                calls.push("create bucket");
                assert.deepEqual(input, {
                  input: {
                    projectId: "fixture-project",
                    environmentId: null,
                    name: "monitor-state",
                  },
                });
                data = { bucketCreate: { id: "fixture-bucket", name: "monitor-state" } };
              } else {
                calls.push("attach bucket");
                assert.match(args[1], /skipDeploys: true/);
                assert.deepEqual(input, {
                  env: "fixture-environment",
                  patch: { buckets: { "fixture-bucket": { region: "sjc", isCreated: true } } },
                });
                data = { environmentPatchCommit: "patch-receipt" };
              }
              return { status: 0, stdout: JSON.stringify({ data }) };
            }
            calls.push(args[1]);
            if (args[1] === "plan") {
              assert.deepEqual(
                [...args.slice(0, 4)],
                ["config", "plan", "--file", ".railway/base.ts"],
              );
              changes = [];
              if (stillMissing) changes.push(create);
              if (drifted)
                changes.push({ kind: "resource.update", address: "service.metrics-api" });
              return { status: 0 };
            }
            return { status: 0, stdout: JSON.stringify({ status: "applied", changes: [] }) };
          },
        };
      },
    };
    const apply = releaseModule(sandbox).deployPlan({ ...sandbox, base: true });
    if (stillMissing) {
      await assert.rejects(apply, /still plans bucket creation/);
      assert(!calls.includes("apply"));
    } else if (drifted) {
      await assert.rejects(apply, /changed outside bucket creation/);
      assert(!calls.includes("apply"));
    } else if (staged) {
      await assert.rejects(apply, /staged changes/);
      assert.deepEqual(calls, ["verify master", "inventory"]);
    } else if (stale) {
      await assert.rejects(apply, /stale environment ETag/);
      assert.deepEqual(calls, ["verify master", "inventory"]);
    } else if (advanceAfter) {
      await assert.rejects(apply, /Production branch advanced/);
      assert(!calls.includes("apply"));
      assert(!calls.includes("attach bucket"));
      assert.equal(calls.includes("create bucket"), advanceAfter === "create bucket");
    } else {
      await apply;
      assert.deepEqual(calls, [
        "verify master",
        "inventory",
        ...(exists ? [] : ["verify master", "create bucket"]),
        "verify master",
        "attach bucket",
        "plan",
        "verify master",
        "apply",
        "plan",
        "verify master",
      ]);
    }
  }
  await reconcile();
  await reconcile({ exists: false });
  await reconcile({ stillMissing: true });
  await reconcile({ drifted: true });
  await reconcile({ stale: true });
  await reconcile({ staged: 1 });
  await reconcile({ advanceAfter: "inventory" });
  await reconcile({ exists: false, advanceAfter: "inventory" });
  await reconcile({ exists: false, advanceAfter: "create bucket" });
});

test("native CI apply requires applied/noop result and every change, never exit zero or raw output", async () => {
  await checkNativeApplyResult({
    status: "applied",
    changes: [{ status: "applied" }, { status: "noop" }],
  });
  await checkNativeApplyResult({ status: "noop", changes: [] });
  const pending = { kind: "variable.set", address: "service.indexer" };
  await assert.rejects(
    checkNativeApplyResult(
      { status: "applied", changes: [{ status: "applied" }] },
      {
        savedPlan: JSON.stringify({ changeSet: { changes: [pending] } }),
        remainingChanges: [pending],
      },
    ),
    /Application infrastructure still has pending changes/,
  );
  await assert.rejects(
    checkNativeApplyResult({ status: "applied", changes: [] }, { remainingClaim: true }),
    /Application infrastructure still has pending changes/,
  );
  await assert.rejects(
    checkNativeApplyResult({
      status: "applied",
      changes: [],
      diagnostics: [{ severity: "error" }],
    }),
    /did not report applied/,
  );
  await assert.rejects(
    checkNativeApplyResult(
      { status: "applied", changes: [] },
      {
        savedPlan: JSON.stringify({
          changeSet: { changes: [{ kind: "variable.update", address: "service.indexer" }] },
        }),
      },
    ),
    /did not report applied/,
  );
  await assert.rejects(
    checkNativeApplyResult({ status: "noop", changes: [{ status: "applied" }] }),
    /no-op requires an empty/,
  );
  await assert.rejects(
    checkNativeApplyResult(
      { status: "noop", changes: [] },
      {
        savedPlan: JSON.stringify({
          changeSet: { changes: [{ kind: "update", address: "service.fixture" }] },
        }),
      },
    ),
    /no-op requires an empty/,
  );
  await assert.rejects(
    checkNativeApplyResult(
      { status: "noop", changes: [] },
      { savedPlan: "fixture-private-output-do-not-log invalid JSON" },
    ),
    /plan could not be read/,
  );
  for (const status of ["failed", "partially_applied", "applying", "staged", "unknown", null]) {
    await assert.rejects(
      checkNativeApplyResult({ status, changes: [] }),
      /did not report applied\/noop/,
    );
    await assert.rejects(
      checkNativeApplyResult({ status: "applied", changes: [{ status }] }),
      /did not report applied\/noop/,
    );
  }
  for (const result of [
    {},
    { status: "applied" },
    { status: "applied", changes: {} },
    { status: "applied", changes: [null] },
  ])
    await assert.rejects(checkNativeApplyResult(result), /did not report applied\/noop/);
  await assert.rejects(
    checkNativeApplyResult({}, { raw: "not JSON fixture-private-output-do-not-log" }),
    /malformed JSON/,
  );
  await assert.rejects(
    checkNativeApplyResult({ status: "applied", changes: [] }, { exitCode: 7 }),
    /Native Railway apply failed/,
  );
  await assert.rejects(
    checkNativeApplyResult({}, { error: { code: "ENOENT" } }),
    /Native Railway apply failed/,
  );
});

test("native CI planning is private, fails on missing token and retains native errors", async () => {
  for (const field of ["project", "environment"])
    for (const value of ["", undefined])
      await assert.rejects(
        checkNativeApplyResult({}, { operation: "plan", [field]: value }),
        /RAILWAY_PROJECT_ID|RAILWAY_ENVIRONMENT_ID/,
      );
  await checkNativeApplyResult({}, { operation: "plan" });
  await assert.rejects(
    checkNativeApplyResult({}, { operation: "plan", exitCode: 7 }),
    /Native Railway plan failed/,
  );
  await assert.rejects(
    checkNativeApplyResult({}, { operation: "plan", error: { code: "ENOENT" } }),
    /Native Railway plan failed/,
  );
  await assert.rejects(
    checkNativeApplyResult({}, { operation: "plan", token: "" }),
    /RAILWAY_DEPLOY_TOKEN/,
  );
  await assert.rejects(checkNativeApplyResult({}, { token: "" }), /RAILWAY_DEPLOY_TOKEN/);
});

function recordedSummary(lines) {
  return {
    addRaw(message) {
      lines.push(message);
      return this;
    },
    async write() {},
  };
}

test("scheduled drift distinguishes deferred and failed master CI and rechecks before credentials", async () => {
  const drift = parse(readFileSync(".github/workflows/railway-drift.yml", "utf8"));
  const preflight = drift.jobs.preflight;
  const job = drift.jobs.plan;
  assert.deepEqual(drift.on, { schedule: [{ cron: "0 0 * * *" }], workflow_dispatch: null });
  assert.deepEqual(drift.permissions, {
    contents: "read",
    actions: "read",
    "pull-requests": "read",
  });
  assert.equal(drift.concurrency, undefined);
  assert.equal(preflight.if, "github.ref == 'refs/heads/master'");
  assert.equal(preflight.environment, undefined);
  assert.equal(preflight.concurrency, undefined);
  assert.equal(preflight["continue-on-error"], true);
  assert.equal(preflight.outputs.check, `\${{ steps.release.outputs.check }}`);
  assert.equal(job.needs, "preflight");
  assert.equal(job.if, "needs.preflight.outputs.check == 'true'");
  assert.deepEqual(job.environment, parse(workflow).jobs["railway-apply"].environment);
  assert.deepEqual(job.concurrency, parse(workflow).jobs["railway-apply"].concurrency);
  assert.equal(preflight.steps[0].run, 'test "$GITHUB_REF" = refs/heads/master');
  const gate = preflight.steps.findIndex((step) => step.id === "release");
  assert(gate > 0);
  assert.equal(job["timeout-minutes"], 15);
  assert.equal(job["continue-on-error"], true);
  for (const step of [...preflight.steps, ...job.steps.slice(0, -1)]) {
    assert.equal(step.env, undefined);
  }
  assert.equal(job.steps[0].with.ref, `\${{ github.sha }}`);
  const target = job.steps.at(-2);
  assert.equal(target.id, "current");
  const check = job.steps.at(-1);
  assert.equal(check.if, "steps.current.outputs.check == 'true'");
  assert.deepEqual(check.env, {
    RAILWAY_PROJECT_ID: `\${{ vars.RAILWAY_PROJECT_ID }}`,
    RAILWAY_ENVIRONMENT_ID: `\${{ vars.RAILWAY_ENVIRONMENT_ID }}`,
    RAILWAY_TOKEN: `\${{ secrets.RAILWAY_TOKEN }}`,
  });
  assert.match(check.with.script, /require\("\.\/scripts\/railway-drift\.cjs"\)\.checkDrift\(/);
  assert.match(check.with.script, /\{ file: "\.railway\/base\.ts", partial: "base" \}/);
  assert.match(check.with.script, /\{ file: "\.railway\/railway\.ts", partial: "applications" \}/);
  assert.match(check.with.script, /ciFailed: \$\{\{ steps.current.outputs.ciFailed == 'true' \}\}/);
  const reviewed = {
    merged_at: "2026-12-01",
    merge_commit_sha: "current-master",
    base: { ref: "master", repo: { full_name: "fixture/fixture" } },
  };
  const successful = [{ status: "completed", conclusion: "success" }];
  for (const [runs, branchHead, expected, outcome, prs = [reviewed]] of [
    [[], "current-master", "false", "deferred"],
    [[{ status: "queued" }], "current-master", "false", "deferred"],
    [[{ status: "in_progress" }], "current-master", "false", "deferred"],
    [[{ status: "completed", conclusion: "success" }], "current-master", "true", ""],
    [[{ status: "completed", conclusion: "failure" }], "current-master", "true", ""],
    [[{ status: "completed", conclusion: "cancelled" }], "current-master", "true", ""],
    [[{ status: "completed", conclusion: "success" }], "newer-master", "false", "deferred"],
    [successful, "current-master", undefined, "unverifiable", []],
    [successful, "current-master", undefined, "unverifiable", [{ ...reviewed, merged_at: null }]],
    [
      successful,
      "current-master",
      undefined,
      "unverifiable",
      [{ ...reviewed, merge_commit_sha: "other" }],
    ],
    [
      successful,
      "current-master",
      undefined,
      "unverifiable",
      [{ ...reviewed, base: { ...reviewed.base, ref: "develop" } }],
    ],
    [
      successful,
      "current-master",
      undefined,
      "unverifiable",
      [{ ...reviewed, base: { ...reviewed.base, repo: { full_name: "other/fixture" } } }],
    ],
  ]) {
    const outputs = {};
    const lines = [];
    const gateRun = runWorkflowGate(preflight.steps[gate].with.script, {
      context: { repo: { owner: "fixture", repo: "fixture" }, sha: "current-master" },
      github: {
        async paginate(endpoint, args) {
          assert.equal(endpoint, this.rest.repos.listPullRequestsAssociatedWithCommit);
          assert.equal(args.commit_sha, "current-master");
          return prs;
        },
        rest: {
          actions: {
            async listWorkflowRuns(args) {
              assert.equal(args.workflow_id, "ci.yml");
              assert.equal(args.head_sha, "current-master");
              assert.equal(args.event, "push");
              return { data: { workflow_runs: runs } };
            },
          },
          repos: {
            listPullRequestsAssociatedWithCommit() {},
            async getBranch(args) {
              assert.equal(args.branch, "master");
              return { data: { commit: { sha: branchHead } } };
            },
          },
        },
      },
      core: {
        notice() {},
        summary: recordedSummary(lines),
        setOutput(name, value) {
          outputs[name] = value;
        },
      },
    });
    if (outcome === "unverifiable") await assert.rejects(gateRun, /reviewed PR merged into master/);
    else await gateRun;
    assert.equal(outputs.check, expected);
    if (outcome) assert.match(lines.join("\n"), new RegExp(outcome, "i"));
    else assert.equal(lines.length, 0);
  }
  // A release can be rerun while drift waits for the lock. Re-read the status
  // rather than assuming the preflight's completed run is still completed.
  for (const [runs, branchHead, expected] of [
    [successful, "current-master", true],
    [successful, "newer-master", false],
    [[], "current-master", false],
    [[{ status: "queued" }], "current-master", false],
    [[{ status: "in_progress" }], "current-master", false],
    [[{ status: "completed", conclusion: "failure" }], "current-master", true],
    [[{ status: "completed", conclusion: "cancelled" }], "current-master", true],
  ]) {
    const lines = [];
    const outputs = {};
    const notices = [];
    await runWorkflowGate(target.with.script, {
      context: { repo: {}, sha: "current-master" },
      github: {
        rest: {
          actions: {
            async listWorkflowRuns(args) {
              assert.equal(args.workflow_id, "ci.yml");
              assert.equal(args.head_sha, "current-master");
              assert.equal(args.event, "push");
              return { data: { workflow_runs: runs } };
            },
          },
          repos: {
            async getBranch() {
              return { data: { commit: { sha: branchHead } } };
            },
          },
        },
      },
      core: {
        notice(message) {
          notices.push(message);
        },
        summary: recordedSummary(lines),
        setOutput(name, value) {
          outputs[name] = value;
        },
      },
    });
    assert.equal(outputs.check, String(expected));
    if (!expected) {
      assert.match(lines.join("\n"), /deferred/);
      assert.equal(outputs.ciFailed, undefined);
    } else {
      const failed = runs[0].conclusion !== "success";
      assert.equal(outputs.ciFailed, String(failed));
      assert.equal(
        notices.some((message) => message.includes("unapplied configuration")),
        failed,
      );
    }
  }
});
