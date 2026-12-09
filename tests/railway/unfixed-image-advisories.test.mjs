import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import vm from "node:vm";
import { test } from "vitest";
import { parse } from "yaml";

function scanFixture({
  output = "",
  status = 0,
  inspectStatus = 0,
  event = "pull_request",
  service = "rpc-cache",
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), "metrics-advisory-"));
  const summary = join(directory, "summary");
  const calls = join(directory, "calls");
  try {
    for (const command of ["docker", "mise"]) {
      writeFileSync(
        join(directory, command),
        `#!/usr/bin/env node
const fs = require("node:fs");
fs.appendFileSync(process.env.ADVICE_CALLS, JSON.stringify([${JSON.stringify(command)}, ...process.argv.slice(2)]) + "\\n");
if (${JSON.stringify(command)} === "mise") {
  process.stdout.write(process.env.ADVICE_OUTPUT);
  process.exit(Number(process.env.ADVICE_STATUS));
}
process.exit(Number(process.env.INSPECT_STATUS));
`,
        { mode: 0o700 },
      );
    }
    const result = spawnSync(process.execPath, ["scripts/scan-unfixed-image.mjs", "--", service], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        ADVICE_CALLS: calls,
        ADVICE_OUTPUT: output,
        ADVICE_STATUS: String(status),
        INSPECT_STATUS: String(inspectStatus),
        GITHUB_EVENT_NAME: event,
        GITHUB_STEP_SUMMARY: summary,
        RUNNER_TEMP: directory,
      },
    });
    const artifact = join(directory, `unfixed-${service}.md`);
    return {
      ...result,
      calls: existsSync(calls)
        ? readFileSync(calls, "utf8").trim().split("\n").map(JSON.parse)
        : [],
      summary: existsSync(summary) ? readFileSync(summary, "utf8") : "",
      report: existsSync(artifact) ? readFileSync(artifact, "utf8") : null,
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("unfixed scan uses local owned images and reports only nonempty successful findings", () => {
  const output = "CVE-fixture | HIGH | package<&> | 1.0\n";
  const result = scanFixture({ output });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls[0], [
    "docker",
    "image",
    "inspect",
    "localhost/olympus-metrics-rpc-cache:local",
    "--format",
    "{{.Id}}",
  ]);
  const invocation = result.calls[1];
  assert.deepEqual(invocation.slice(0, 6), ["mise", "exec", "--locked", "trivy", "--", "trivy"]);
  for (const [flag, value] of [
    ["--image-src", "docker"],
    ["--input", ""],
    ["--output", ""],
    ["--scanners", "vuln"],
    ["--ignore-status", "fixed"],
    ["--exit-code", "0"],
    ["--severity", "MEDIUM,HIGH,CRITICAL"],
  ])
    assert.equal(invocation[invocation.indexOf(flag) + 1], value);
  assert(invocation.includes("--ignore-unfixed=false"));
  assert.match(result.summary, /Trivy reported unfixed vulnerabilities/);
  assert.match(result.report, /package&lt;&amp;&gt;/);
  assert.match(result.stdout, /::warning title=Unfixed image vulnerabilities/);
  const empty = scanFixture();
  assert.equal(empty.status, 0, empty.stderr);
  assert.match(empty.report, /No unfixed vulnerabilities/);
  assert(!empty.stdout.includes("::warning"));
});

test("advisory scanner errors fail without writing successful reports", () => {
  for (const status of [1, 2, 7]) {
    const result = scanFixture({ status, output: "partial output" });
    assert.equal(result.status, status);
    assert.equal(result.report, null);
    assert.equal(result.summary, "");
  }
  const absent = scanFixture({ inspectStatus: 1 });
  assert.equal(absent.status, 1);
  assert.equal(absent.calls.length, 1, "missing local image must not scan registry");
  const unowned = scanFixture({ service: "postgres-production" });
  assert.equal(unowned.status, 1);
  assert.deepEqual(unowned.calls, []);
});

test("PR advisory report is bounded, while scheduled scans only report to the job summary", () => {
  const output = "fixture finding\n".repeat(1000);
  const result = scanFixture({ output });
  assert.equal(result.status, 0, result.stderr);
  assert(result.report.length < 4300);
  assert.match(result.report, /Report truncated/);
  assert(result.summary.includes(output));
  const scheduled = scanFixture({ output, event: "schedule" });
  assert.equal(scheduled.status, 0, scheduled.stderr);
  assert.equal(scheduled.report, null);
  assert.match(scheduled.summary, /Trivy reported unfixed vulnerabilities/);
});

test("advisory caller uses same-run reports, least privilege and exact current PR head", async () => {
  const workflow = parse(readFileSync(".github/workflows/unfixed-image-advisories.yml", "utf8"));
  const job = workflow.jobs.comment;
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(workflow.jobs.images.permissions, { contents: "read" });
  assert.equal(workflow.jobs.images.uses, "./.github/workflows/security-scan.yml");
  assert.equal(job.needs, "images");
  assert.equal(
    job.if,
    `\${{ !cancelled() && github.event.pull_request.head.repo.full_name == github.repository }}`,
  );
  assert.equal(job["continue-on-error"], true);
  assert.deepEqual(job.permissions, { "pull-requests": "write" });
  const [download, verify, comment] = job.steps;
  assert.equal(job.steps.length, 3);
  assert.match(download.uses, /^actions\/download-artifact@[a-f0-9]{40}$/);
  assert.equal(download["continue-on-error"], true);
  assert.deepEqual(download.with, {
    pattern: "unfixed-image-*",
    path: `\${{ runner.temp }}/unfixed-reports`,
    "merge-multiple": true,
  });
  assert.equal(verify.env.EXPECTED_REPORTS, `\${{ needs.images.outputs.expected-reports }}`);
  assert.match(comment.uses, /^marocchino\/sticky-pull-request-comment@[a-f0-9]{40}$/);
  assert.equal(comment.with.header, "unfixed-image-advisories");
  assert.equal(comment.with.only_update, `\${{ steps.report.outputs.only_update }}`);
  assert.equal(comment.with.follow_symbolic_links, false);
  assert.match(comment.with.message, /github.event.pull_request.head.sha/);
  assert.match(comment.with.message, /Scanned merge commit: `\$\{\{ github.sha \}\}`/);

  const pr = {
    number: 12,
    state: "open",
    head: { sha: "fixture-head", repo: { full_name: "fixture/metrics" } },
  };
  async function verifyStatus({
    report = "Trivy reported unfixed vulnerabilities.",
    current = pr,
    imageResult = "success",
    download = "success",
    expected = "1",
  } = {}) {
    const directory = mkdtempSync(join(tmpdir(), "metrics-advisory-pr-"));
    try {
      if (report !== null) writeFileSync(join(directory, "unfixed-indexer.md"), report);
      writeFileSync(join(directory, "unrelated.md"), "Trivy reported unfixed vulnerabilities.");
      const outputs = {};
      await vm.runInNewContext(`(async () => {${verify.with.script}\n})()`, {
        require: createRequire(import.meta.url),
        context: { repo: { owner: "fixture", repo: "metrics" }, payload: { pull_request: pr } },
        github: { rest: { pulls: { get: async () => ({ data: current }) } } },
        process: {
          env: {
            REPORT_DIRECTORY: directory,
            IMAGE_RESULT: imageResult,
            DOWNLOAD_RESULT: download,
            EXPECTED_REPORTS: expected,
          },
        },
        core: {
          setOutput(name, value) {
            outputs[name] = value;
          },
        },
      });
      if (outputs.report_path) outputs.report_path = relative(directory, outputs.report_path);
      return outputs;
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  assert.deepEqual(await verifyStatus(), {
    current: "true",
    only_update: false,
    report_path: "unfixed-*.md",
    incomplete: "",
  });
  const clean = await verifyStatus({ report: "No unfixed vulnerabilities." });
  assert.equal(clean.only_update, true);
  assert.equal(clean.incomplete, "");
  for (const current of [
    { ...pr, state: "closed" },
    { ...pr, head: { ...pr.head, sha: "newer" } },
    { ...pr, head: { ...pr.head, repo: { full_name: "fork/metrics" } } },
  ])
    assert.deepEqual(await verifyStatus({ current }), {});
  for (const input of [
    { imageResult: "failure" },
    { expected: "6" },
    { report: null },
    { download: "failure" },
  ]) {
    const result = await verifyStatus(input);
    assert.match(result.incomplete, /advisory reports are unavailable/);
  }
  const unavailable = await verifyStatus({ download: "failure" });
  assert.equal(unavailable.only_update, true);
  assert.equal(unavailable.report_path, "../no-unfixed-reports/*.md");
});

test("shared image jobs keep blocking scans and publish only same-repository PR reports", () => {
  const workflow = parse(readFileSync(".github/workflows/security-scan.yml", "utf8"));
  assert.equal(workflow.on.pull_request, undefined);
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const job = workflow.jobs.images;
  assert.equal(job.outputs["expected-reports"], `\${{ strategy.job-total }}`);
  const blocking = job.steps.find((step) => step.name === "Scan ${{ matrix.name }}");
  assert.match(blocking.run, /--scanners vuln,secret/);
  assert.match(blocking.run, /--exit-code 1/);
  assert(!blocking.run.includes("--ignore-unfixed"));
  const advisory = job.steps.find((step) => step.id === "advisory");
  assert.equal(advisory.run, "pnpm run scan:docker:unfixed -- ${{ matrix.app }}");
  assert.equal(advisory["continue-on-error"], undefined);
  const fallback = job.steps.find((step) => step.name === "Record incomplete advisory scan");
  const upload = job.steps.find((step) => step.name === "Upload advisory report");
  const samePr =
    "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository";
  assert(fallback.if.includes(samePr));
  assert(fallback.if.includes("steps.advisory.outcome != 'success'"));
  assert.match(fallback.run, /Advisory scan did not complete/);
  assert(upload.if.includes(samePr));
  assert.equal(upload["continue-on-error"], true);
  assert.match(upload.uses, /^actions\/upload-artifact@[a-f0-9]{40}$/);
  assert.equal(upload.with.name, "unfixed-image-${{ matrix.app }}");
  assert.equal(upload.with.path, "${{ runner.temp }}/unfixed-${{ matrix.app }}.md");
  assert.equal(upload.with.overwrite, true);
});
