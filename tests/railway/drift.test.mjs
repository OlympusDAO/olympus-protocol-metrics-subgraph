import assert from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { test } from "vitest";

const privateMarker = "fixture-private-plan-value-do-not-log";
const projectId = "fixture-project";
const environmentId = "fixture-production";
const target = {
  projectId,
  environmentId,
  environment: { id: environmentId, name: "production" },
};
const makePlan = (partial, extra = {}) => ({
  kind: "railway.config.plan",
  version: 1,
  environmentId,
  configEtag: "fixture-etag",
  claim: false,
  changeSet: { version: 1, ...(partial === null ? {} : { partial }), changes: [], diagnostics: [] },
  ...extra,
});
const change = { kind: "variable.set", address: `service.${privateMarker}`, value: privateMarker };
const stagedPlans = [
  { file: ".railway/base.ts", partial: "base" },
  { file: ".railway/railway.ts", partial: "applications" },
];
const wholePlans = [{ file: ".railway/railway.ts", partial: null }];

async function check({
  plans = {},
  descriptors = stagedPlans,
  token = "fixture-only",
  deployToken,
  project = projectId,
  environment = environmentId,
  tokenTarget = target,
  tokenResult,
  heads = [],
  ciFailed = false,
  expectedError,
} = {}) {
  const directory = fs.mkdtempSync(join(tmpdir(), "metrics-railway-drift-test-"));
  const attempts = [];
  const calls = [];
  const notes = [];
  const summary = [];
  let headReads = 0;
  let privateUmask = false;
  const module = { exports: {} };
  const sandbox = {
    module,
    process: {
      env: {
        RAILWAY_TOKEN: token,
        RAILWAY_API_TOKEN: deployToken,
        RAILWAY_PROJECT_ID: project,
        RAILWAY_ENVIRONMENT_ID: environment,
        RUNNER_TEMP: directory,
      },
      umask(mode) {
        assert.equal(mode, 0o077);
        privateUmask = true;
      },
    },
    require(name) {
      if (name === "node:fs") return fs;
      assert.equal(name, "node:child_process");
      return {
        spawnSync(command, args, options) {
          attempts.push(args[0]);
          assert.equal(command, "railway");
          assert.deepEqual([...options.stdio], ["ignore", "pipe", "pipe"]);
          assert.equal(options.env._, "railway");
          assert.equal(options.env.RAILWAY_TOKEN, token);
          assert.equal(options.env.RAILWAY_API_TOKEN, undefined);
          if (args[0] === "api") {
            assert.match(args[1], /projectToken\s*\{/);
            assert.deepEqual([...args.slice(2)], ["--variables", "{}", "--compact"]);
            calls.push("target");
            return (
              tokenResult ?? {
                status: 0,
                stdout: JSON.stringify({ data: { projectToken: tokenTarget } }),
              }
            );
          }
          const file = args[3];
          const index = descriptors.findIndex((descriptor) => descriptor.file === file);
          assert(index >= 0, "only declared plan files may be run");
          const { partial } = descriptors[index];
          assert.deepEqual(
            [...args.slice(0, 7)],
            ["config", "plan", "--file", file, "--environment", environmentId, "--out"],
          );
          const path = args[7];
          assert(path.startsWith(`${directory}/railway-drift-`));
          assert(path.endsWith(`/plan-${index}.json`));
          assert(privateUmask, "saved plans must be private");
          const label = partial ?? "whole project";
          calls.push(label);
          const fixture = plans[label] ?? {};
          if (!fixture.missing) {
            fs.writeFileSync(
              path,
              fixture.raw ?? JSON.stringify(fixture.plan ?? makePlan(partial)),
              { mode: 0o600 },
            );
          }
          return {
            status: fixture.status ?? 0,
            error: fixture.error,
            stdout: privateMarker,
            stderr: privateMarker,
          };
        },
      };
    },
  };
  try {
    vm.runInNewContext(fs.readFileSync("scripts/railway-drift.cjs", "utf8"), sandbox);
    const result = module.exports.checkDrift({
      github: {
        rest: {
          repos: {
            getBranch: async () => {
              const head = heads[headReads++] ?? "merged-release";
              if (head instanceof Error) throw head;
              return { data: { commit: { sha: head } } };
            },
          },
        },
      },
      context: { repo: {}, sha: "merged-release" },
      ciFailed,
      plans: descriptors,
      core: {
        info(message) {
          notes.push(message);
        },
        summary: {
          addRaw(message) {
            summary.push(message);
            return this;
          },
          async write() {},
        },
      },
    });
    if (expectedError)
      await assert.rejects(result, (error) => {
        assert.match(error.message, expectedError);
        for (let cause = error; cause; cause = cause.cause)
          assert(
            !String(cause).includes(privateMarker),
            "thrown errors must not expose native output",
          );
        return true;
      });
    else await result;
    assert.equal(summary.length, 1);
    assert(![...notes, ...summary].join("\n").includes(privateMarker));
    assert.equal(attempts.length, calls.length, "record every attempted Railway command");
    assert.deepEqual(fs.readdirSync(directory), [], "private native plans must be removed");
    return { attempts, calls, summary: summary.join("\n"), headReads };
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test("clean plans and failed production CI are reported independently", async () => {
  for (const ciFailed of [false, true]) {
    const result = await check({ ciFailed });
    assert.deepEqual(result.calls, ["target", "base", "applications"]);
    assert.match(result.summary, /base: clean; 0 planned changes; ownership claim: not required/);
    assert.match(result.summary, /applications: clean; 0 planned changes/);
    assert.equal(result.summary.includes("Production CI completed without success"), ciFailed);
    assert(result.headReads >= 4);
  }
});

test("explicit whole-project plan verifies the omitted native partial field", async () => {
  const clean = await check({ descriptors: wholePlans });
  assert.deepEqual(clean.calls, ["target", "whole project"]);
  assert.match(clean.summary, /whole project: clean/);
  const wrong = await check({
    descriptors: wholePlans,
    plans: { "whole project": { plan: makePlan("applications") } },
    expectedError: /could not be verified/,
  });
  assert.match(wrong.summary, /whole project: unverifiable/);
  const claim = await check({
    descriptors: wholePlans,
    plans: { "whole project": { plan: makePlan(null, { claim: true }) } },
    expectedError: /drift detected/,
  });
  assert.match(claim.summary, /whole project: drift; 0 planned changes; ownership claim: required/);
});

test("missing or ambiguous descriptors fail closed without Railway access", async () => {
  for (const descriptors of [
    null,
    [],
    [{ file: ".railway/railway.ts" }],
    [{ partial: null }],
    [stagedPlans[0], { ...stagedPlans[1], file: stagedPlans[0].file }],
    [stagedPlans[0], { ...stagedPlans[1], partial: "base" }],
  ]) {
    const result = await check({ descriptors, expectedError: /plan descriptors are invalid/ });
    assert.deepEqual(result.attempts, []);
    assert.deepEqual(result.calls, []);
    assert.match(result.summary, /Unverifiable: explicit Railway plan descriptors/);
  }
});

test("pending changes and ownership-only claims both count as drift, with both partials reported", async () => {
  const result = await check({
    plans: {
      base: { plan: makePlan("base", { claim: true }) },
      applications: {
        plan: makePlan("applications", {
          changeSet: { version: 1, partial: "applications", changes: [change] },
        }),
      },
    },
    expectedError: /drift detected/,
  });
  assert.deepEqual(result.calls, ["target", "base", "applications"]);
  assert.match(result.summary, /base: drift; 0 planned changes; ownership claim: required/);
  assert.match(
    result.summary,
    /applications: drift; 1 planned changes; ownership claim: not required/,
  );
});

test("native and malformed plan failures are unverifiable, not hidden drift, and do not skip the other partial", async () => {
  for (const invalid of [
    { status: 7 },
    { error: { code: "ETIMEDOUT" } },
    { missing: true },
    { raw: privateMarker },
    { plan: makePlan("base", { kind: "wrong" }) },
    { plan: makePlan("base", { version: 2 }) },
    { plan: makePlan("base", { environmentId: "preview" }) },
    { plan: makePlan("base", { configEtag: undefined }) },
    { plan: makePlan("base", { configEtag: 1 }) },
    { plan: makePlan("base", { configEtag: "" }) },
    { plan: makePlan("base", { configEtag: " " }) },
    { plan: makePlan("applications") },
    { plan: makePlan("base", { claim: "true" }) },
    { plan: makePlan("base", { changeSet: { version: 2, partial: "base", changes: [] } }) },
    { plan: makePlan("base", { changeSet: { version: 1, partial: "base", changes: [null] } }) },
    { plan: makePlan("base", { diagnostics: [{ severity: "error", message: privateMarker }] }) },
    {
      plan: makePlan("base", {
        changeSet: {
          version: 1,
          partial: "base",
          changes: [],
          diagnostics: [{ severity: "error", message: privateMarker }],
        },
      }),
    },
  ]) {
    const result = await check({
      plans: { base: invalid, applications: { plan: makePlan("applications", { claim: true }) } },
      expectedError: /could not be verified/,
    });
    assert.deepEqual(result.calls, ["target", "base", "applications"]);
    assert.match(result.summary, /base: unverifiable/);
    assert.match(result.summary, /applications: drift/);
  }
});

test("partial plans with different environment ETags are unverifiable", async () => {
  const result = await check({
    plans: { applications: { plan: makePlan("applications", { configEtag: privateMarker }) } },
    expectedError: /could not be verified/,
  });
  assert.deepEqual(result.calls, ["target", "base", "applications"]);
  assert.match(result.summary, /base: clean/);
  assert.match(
    result.summary,
    /applications: unverifiable \(environment configuration changed between native plans\)/,
  );
  assert.doesNotMatch(result.summary, /applications: clean/);
});

test("wrong or malformed production project token refuses all plans", async () => {
  for (const input of [
    { token: "" },
    { deployToken: "fixture-broader-token" },
    { project: "" },
    { environment: "" },
    { tokenTarget: { ...target, projectId: "not-project" } },
    { tokenTarget: { ...target, environmentId: "preview" } },
    { tokenTarget: { ...target, environment: { id: environmentId, name: "Production" } } },
    { tokenTarget: { ...target, environment: { id: "preview", name: "production" } } },
    { tokenResult: { status: 1, stdout: privateMarker } },
    { tokenResult: { status: 0, stdout: privateMarker } },
    {
      tokenResult: {
        status: 0,
        stdout: JSON.stringify({
          data: { projectToken: target },
          errors: [{ message: privateMarker }],
        }),
      },
    },
  ]) {
    const result = await check({ ...input, expectedError: /target verification failed/ });
    if ("token" in input || "deployToken" in input || "project" in input || "environment" in input)
      assert.deepEqual(result.attempts, []);
    else assert.deepEqual(result.attempts, ["api"]);
    assert(!result.calls.includes("base") && !result.calls.includes("applications"));
    assert.match(result.summary, /Unverifiable: production project token or target/);
  }
});

test("superseded master is deferred before credential access or between partials", async () => {
  const initial = await check({ heads: ["newer-release"] });
  assert.deepEqual(initial.calls, []);
  assert.match(initial.summary, /Deferred: master advanced before planning/);
  const mid = await check({
    heads: ["merged-release", "merged-release", "newer-release", new Error(privateMarker)],
  });
  assert.deepEqual(mid.calls, ["target", "base"]);
  assert.equal(mid.headReads, 3);
  assert.match(mid.summary, /Deferred: master advanced during planning/);
  const final = await check({
    heads: ["merged-release", "merged-release", "merged-release", "newer-release"],
  });
  assert.deepEqual(final.calls, ["target", "base", "applications"]);
  assert.match(final.summary, /results are no longer current/);
});

test("master verification errors report unverifiable and retain no private plans", async () => {
  const initial = await check({
    heads: [new Error(privateMarker)],
    expectedError: /revision verification failed/,
  });
  assert.deepEqual(initial.calls, []);
  assert.match(initial.summary, /Unverifiable: current master could not be checked/);
  const mid = await check({
    heads: ["merged-release", "merged-release", new Error(privateMarker)],
    expectedError: /could not be verified/,
  });
  assert.deepEqual(mid.calls, ["target", "base"]);
  assert.match(mid.summary, /Unverifiable: drift check could not complete/);
});
