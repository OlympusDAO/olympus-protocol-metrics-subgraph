function readSavedPlan() {
  try {
    return JSON.parse(
      require("node:fs").readFileSync(`${process.env.RUNNER_TEMP}/railway-plan.json`, "utf8"),
    );
  } catch {
    throw new Error("Native Railway plan could not be read; raw output withheld.");
  }
}

function plannedBucketCreates(plan) {
  if (!Array.isArray(plan?.changeSet?.changes))
    throw new Error("Unsupported saved plan change set; refusing automatic production apply.");
  return plan.changeSet.changes.filter(
    (change) =>
      change?.kind === "resource.create" &&
      typeof change.address === "string" &&
      change.address.startsWith("bucket."),
  );
}

class RailwayApiError extends Error {}

function railwayApi(query, variables) {
  const response = require("node:child_process").spawnSync(
    "railway",
    ["api", query, "--variables", JSON.stringify(variables), "--compact"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  try {
    if (response.error || response.status !== 0) throw new Error("Railway API rejected request");
    const result = JSON.parse(response.stdout);
    if (result.errors?.length || !result.data) throw new Error("Railway API response incomplete");
    return result.data;
  } catch {
    throw new RailwayApiError("Railway API request failed; raw output withheld.");
  }
}

async function verifyCurrentMaster({ github, context }) {
  const { data: branch } = await github.rest.repos.getBranch({
    ...context.repo,
    branch: "master",
  });
  if (branch.commit.sha !== context.sha)
    throw new Error("Production branch advanced; refusing an outdated queued apply.");
}

async function provisionPlannedBuckets(plan, creates, release) {
  const project = process.env.RAILWAY_PROJECT_ID;
  const env = process.env.RAILWAY_ENVIRONMENT_ID;
  if (!project || !env || plan.environmentId !== env || !plan.configEtag)
    throw new Error(
      "Bucket provisioning requires a saved plan and ETag for the explicit target environment.",
    );
  const desired = creates.map(({ address, resource }) => {
    const name = resource?.name;
    const region = resource?.config?.region;
    if (
      resource?.type !== "bucket" ||
      typeof name !== "string" ||
      !name.trim() ||
      address !== `bucket.${name}` ||
      !["sjc", "iad", "ams", "sin"].includes(region)
    )
      throw new Error("Saved plan contains an invalid bucket creation.");
    return { name, region };
  });
  const snapshot = railwayApi(
    `query($project: String!, $env: String!) {
      project(id: $project) { id buckets(first: 100) {
        edges { node { id name deletedAt } } pageInfo { hasNextPage }
      } }
      environment(id: $env) {
        id projectId configEtag unmergedChangesCount config(decryptVariables: false)
      }
    }`,
    { project, env },
  );
  const { environment } = snapshot;
  const catalog = snapshot.project?.buckets;
  let config = environment?.config;
  if (typeof config === "string") {
    try {
      config = JSON.parse(config);
    } catch {
      throw new Error("Railway bucket inventory returned invalid environment config.");
    }
  }
  if (
    snapshot.project?.id !== project ||
    environment?.id !== env ||
    environment.projectId !== project ||
    (environment.unmergedChangesCount ?? 0) !== 0 ||
    !config ||
    typeof config !== "object" ||
    Array.isArray(config) ||
    !Array.isArray(catalog?.edges) ||
    catalog.pageInfo?.hasNextPage !== false
  )
    throw new Error(
      "Cannot verify the target bucket inventory or the environment has staged changes.",
    );
  if (environment.configEtag !== plan.configEtag)
    throw new Error("Railway bucket plan has a stale environment ETag; refusing to provision.");

  const patch = Object.create(null);
  for (const { name, region } of desired) {
    const matches = catalog.edges
      .map(({ node }) => node)
      .filter((node) => node?.name === name && !node.deletedAt);
    if (matches.length > 1) throw new Error("Railway returned ambiguous project bucket names.");
    let bucket = matches[0];
    if (!bucket) {
      await verifyCurrentMaster(release);
      bucket = railwayApi(
        `mutation($input: BucketCreateInput!) { bucketCreate(input: $input) { id name } }`,
        { input: { projectId: project, environmentId: null, name } },
      ).bucketCreate;
    }
    if (typeof bucket?.id !== "string" || !bucket.id.trim() || bucket.name !== name)
      throw new Error("Railway did not identify the planned bucket.");

    const current = config.buckets?.[bucket.id];
    if (current && !current.isDeleted && current.isCreated !== false) {
      if (current.region !== region)
        throw new Error("The existing environment bucket has a different region from the plan.");
      continue;
    }
    patch[bucket.id] = { region, isCreated: true };
  }
  if (Object.keys(patch).length) {
    await verifyCurrentMaster(release);
    const committed = railwayApi(
      `mutation($env: String!, $patch: EnvironmentConfig!) {
        environmentPatchCommit(environmentId: $env, patch: $patch, skipDeploys: true,
          commitMessage: "Provision buckets declared in Railway IaC")
      }`,
      { env, patch: { buckets: patch } },
    );
    if (!committed.environmentPatchCommit)
      throw new Error("Railway did not commit the bucket instances.");
  }
}

function cacheInstance() {
  const project = process.env.RAILWAY_PROJECT_ID;
  const env = process.env.RAILWAY_ENVIRONMENT_ID;
  if (!project || !env) throw new Error("Cache deployment requires an explicit Railway target.");
  const { environment } = railwayApi(
    `query($env: String!) {
      environment(id: $env) {
        id projectId serviceInstances(first: 100) {
          pageInfo { hasNextPage }
          edges { node { serviceId serviceName healthcheckPath activeDeployments { id status } } }
        }
      }
    }`,
    { env },
  );
  const instances = environment?.serviceInstances;
  if (
    environment?.id !== env ||
    environment.projectId !== project ||
    instances?.pageInfo?.hasNextPage !== false ||
    !Array.isArray(instances.edges)
  )
    throw new Error("Cannot verify the cache deployment target.");
  const matches = instances.edges
    .map(({ node }) => node)
    .filter((node) => node?.serviceName === "rpc-cache");
  const cache = matches[0];
  if (
    matches.length !== 1 ||
    !cache.serviceId ||
    cache.healthcheckPath !== "/release-health" ||
    !Array.isArray(cache.activeDeployments)
  )
    throw new Error("Base infrastructure did not configure the cache release health check.");
  return cache;
}

function cacheDeploymentActive(deploymentId) {
  try {
    return cacheInstance().activeDeployments.some(
      ({ id, status }) => id === deploymentId && status === "SUCCESS",
    );
  } catch (error) {
    if (error instanceof RailwayApiError) return undefined;
    throw error;
  }
}

// Railway skips an upload whose watched files match the deployed source. Resolve the
// newest real attempt; the caller waits while it is in progress and refuses a failed one.
function currentCacheDeployment(serviceId) {
  const { deployments } = railwayApi(
    `query($env: String!, $service: String!) {
      deployments(first: 50, input: { environmentId: $env, serviceId: $service }) {
        edges { node { id status } }
      }
    }`,
    { env: process.env.RAILWAY_ENVIRONMENT_ID, service: serviceId },
  );
  return deployments?.edges
    ?.map(({ node }) => node)
    .find(({ status }) => !["SKIPPED", "REMOVED"].includes(status));
}

module.exports = {
  async waitForExternalChecks({ github, context, core }) {
    const { data: currentRun } = await github.rest.actions.getWorkflowRun({
      ...context.repo,
      run_id: context.runId,
    });
    if (!currentRun.check_suite_id)
      throw new Error("Cannot identify the CI workflow's own check suite.");
    // GitHub-managed CodeQL has no workflow file and uses the dynamic event.
    const requiredWorkflows = [
      [255339842, "dynamic"],
      ["audit.yml", "push"],
    ];
    for (let attempt = 0; attempt < 120; attempt++) {
      const { data: latestBranch } = await github.rest.repos.getBranch({
        ...context.repo,
        branch: "master",
      });
      if (latestBranch.commit.sha !== context.sha)
        throw new Error("Production branch advanced; refusing an outdated queued release.");
      let workflowsPassed = true;
      for (const [workflow, event] of requiredWorkflows) {
        const { data } = await github.rest.actions.listWorkflowRuns({
          ...context.repo,
          workflow_id: workflow,
          head_sha: context.sha,
          event,
          per_page: 1,
        });
        const run = data.workflow_runs[0];
        if (run?.status === "completed" && run.conclusion !== "success")
          throw new Error(`${workflow}: ${run.conclusion}`);
        workflowsPassed &&= run?.status === "completed" && run.conclusion === "success";
      }
      if (workflowsPassed) {
        const reportedChecks = await github.paginate(github.rest.checks.listForRef, {
          ...context.repo,
          ref: context.sha,
          filter: "latest",
          per_page: 100,
        });
        // Drift is read-only and shares this job's concurrency group. Exclude its exact suites.
        const workflowRuns = await github.paginate(github.rest.actions.listWorkflowRunsForRepo, {
          ...context.repo,
          head_sha: context.sha,
          per_page: 100,
        });
        const driftSuites = new Set(
          workflowRuns
            .filter(
              (run) =>
                run.head_sha === context.sha &&
                typeof run.path === "string" &&
                !run.path.endsWith("@") &&
                run.path.split("@", 1)[0] === ".github/workflows/railway-drift.yml" &&
                ["schedule", "workflow_dispatch"].includes(run.event) &&
                run.check_suite_id,
            )
            .map((run) => run.check_suite_id),
        );
        // This release and any queued drift job cannot finish until this gate returns.
        const checks = reportedChecks.filter(
          (check) =>
            check.check_suite?.id !== currentRun.check_suite_id &&
            !driftSuites.has(check.check_suite?.id),
        );
        const failedCheck = checks.find(
          (check) =>
            check.status === "completed" &&
            !["success", "neutral", "skipped"].includes(check.conclusion),
        );
        if (failedCheck) throw new Error(`${failedCheck.name}: ${failedCheck.conclusion}`);
        const reportedStatuses = await github.paginate(github.rest.repos.listCommitStatusesForRef, {
          ...context.repo,
          ref: context.sha,
          per_page: 100,
        });
        // Newest first. Railway deploys wait for this workflow, so its statuses cannot gate this apply.
        const latestStatuses = new Map();
        for (const status of reportedStatuses) {
          const name = status.context.toLowerCase();
          if (!name.startsWith("treasury-subgraph - ") && !latestStatuses.has(name))
            latestStatuses.set(name, status);
        }
        const statuses = [...latestStatuses.values()];
        const failedStatus = statuses.find((status) => ["failure", "error"].includes(status.state));
        if (failedStatus) throw new Error(`${failedStatus.context}: ${failedStatus.state}`);
        if (
          checks.length > 0 &&
          checks.every((check) => check.status === "completed") &&
          statuses.every((status) => status.state === "success")
        ) {
          const { data: branch } = await github.rest.repos.getBranch({
            ...context.repo,
            branch: "master",
          });
          if (branch.commit.sha !== context.sha)
            throw new Error(
              "Production branch advanced; refusing an outdated queued release before dependency installation or Railway token use.",
            );
          core.info(
            "Native CI jobs and external checks passed; production infrastructure apply may proceed.",
          );
          return;
        }
      }
      core.info(
        "Waiting for dependency audit, CodeQL and external commit checks on the merge commit.",
      );
      await new Promise((resolve) => setTimeout(resolve, 15_000));
    }
    throw new Error(
      "Timed out waiting for external checks; production infrastructure was not applied.",
    );
  },
  async deployBase({ github, context, core }) {
    const stage = { github, context, core, base: true };
    await verifyCurrentMaster(stage);
    const ownership = require("node:child_process").spawnSync(
      "railway",
      ["config", "partials", "list", "--json"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000 },
    );
    let owners;
    try {
      if (ownership.error || ownership.status !== 0) throw new Error("Ownership lookup failed");
      const result = JSON.parse(ownership.stdout);
      if (
        !result.ok ||
        result.environmentId !== process.env.RAILWAY_ENVIRONMENT_ID ||
        !result.iacPartials ||
        typeof result.iacPartials !== "object" ||
        Array.isArray(result.iacPartials)
      )
        throw new Error("Ownership target could not be verified");
      owners = Object.values(result.iacPartials);
    } catch {
      throw new Error("Cannot verify Railway IaC ownership; raw output withheld.");
    }
    if (owners.includes("*"))
      throw new Error(
        "Whole-project IaC ownership requires migration before applying named partials. See the Railway runbook.",
      );
    if (owners.includes("rpc-cache-bootstrap"))
      throw new Error(
        "Transfer existing cache bootstrap ownership to base before this release. See the Railway runbook.",
      );
    await module.exports.plan(stage);
    await module.exports.verify(stage);
    await module.exports.deployPlan(stage);
  },
  async deployCache({ github, context, core }) {
    const { mkdirSync, mkdtempSync, rmSync } = require("node:fs");
    const { spawnSync } = require("node:child_process");
    const cache = cacheInstance();
    await verifyCurrentMaster({ github, context });
    process.umask(0o077);
    const directory = mkdtempSync(`${process.env.RUNNER_TEMP}/metrics-cache-release-`);
    let deploymentId;
    try {
      const run = (command, args) => {
        const result = spawnSync(command, args, {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 120000,
        });
        if (result.error || result.status !== 0)
          throw new Error("Merged cache source upload failed; raw output withheld.");
        return result.stdout;
      };
      mkdirSync(`${directory}/source`, { mode: 0o700 });
      run("git", ["archive", "--format=tar", `--output=${directory}/source.tar`, context.sha]);
      run("tar", ["-xf", `${directory}/source.tar`, "-C", `${directory}/source`]);
      await verifyCurrentMaster({ github, context });
      const output = run("railway", [
        "up",
        `${directory}/source`,
        "--path-as-root",
        "--detach",
        "--json",
        "--project",
        process.env.RAILWAY_PROJECT_ID,
        "--environment",
        process.env.RAILWAY_ENVIRONMENT_ID,
        "--service",
        cache.serviceId,
      ]);
      try {
        deploymentId = JSON.parse(output).deploymentId;
      } catch {
        throw new Error("Cache deployment response was malformed; raw output withheld.");
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    if (typeof deploymentId !== "string" || !deploymentId.trim())
      throw new Error("Railway returned no ID for the merged cache deployment.");
    const deadline = Date.now() + 15 * 60_000;
    while (Date.now() < deadline) {
      await verifyCurrentMaster({ github, context });
      let deployment;
      try {
        ({ deployment } = railwayApi(
          `query($id: String!) { deployment(id: $id) { id status serviceId environmentId meta } }`,
          { id: deploymentId },
        ));
      } catch {
        // The upload can return before backboard registers the deployment.
      }
      if (!deployment) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        continue;
      }
      if (
        deployment?.id !== deploymentId ||
        deployment.serviceId !== cache.serviceId ||
        deployment.environmentId !== process.env.RAILWAY_ENVIRONMENT_ID
      )
        throw new Error("Cannot verify the merged cache deployment identity.");
      if (
        deployment.status === "SKIPPED" &&
        deployment.meta?.skippedReason === "No changes to watched files"
      ) {
        let current;
        let active;
        try {
          current = currentCacheDeployment(cache.serviceId);
          if (current?.status === "SUCCESS") active = cacheDeploymentActive(current.id);
          else if (!current || ["FAILED", "CRASHED"].includes(current.status)) active = false;
        } catch (error) {
          if (!(error instanceof RailwayApiError)) throw error;
        }
        if (active === false)
          throw new Error(
            "Railway skipped the unchanged cache, but no active cache deployment could be verified.",
          );
        if (active) {
          core.setOutput("deployment-id", current.id);
          core.info(
            "Cache source is unchanged; keeping the active, previously verified deployment.",
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 5000));
        continue;
      }
      if (
        ["FAILED", "CRASHED", "REMOVED", "SKIPPED", "CANCELED", "CANCELLED"].includes(
          deployment.status,
        )
      )
        throw new Error("Merged cache deployment failed; application changes were withheld.");
      if (deployment.status === "SUCCESS" && cacheDeploymentActive(deploymentId)) {
        core.setOutput("deployment-id", deploymentId);
        core.info("Merged cache deployment passed the PostgreSQL and seven historical RPC checks.");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    throw new Error(
      "Timed out waiting for the merged cache deployment; application changes were withheld.",
    );
  },
  async plan({ core, base = false }) {
    if (!process.env.RAILWAY_PROJECT_ID || !process.env.RAILWAY_ENVIRONMENT_ID)
      throw new Error(
        "Set explicit RAILWAY_PROJECT_ID and RAILWAY_ENVIRONMENT_ID for production apply.",
      );
    if (!process.env.RAILWAY_API_TOKEN)
      throw new Error("Set the production environment-only RAILWAY_DEPLOY_TOKEN secret.");
    // Authoring evaluation can use this token; run only trusted merged code.
    // Native saved plans and captured output may contain private values.
    process.umask(0o077);
    const planned = require("node:child_process").spawnSync(
      "railway",
      [
        "config",
        "plan",
        ...(base ? ["--file", ".railway/base.ts"] : []),
        "--environment",
        process.env.RAILWAY_ENVIRONMENT_ID,
        "--out",
        `${process.env.RUNNER_TEMP}/railway-plan.json`,
      ],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    if (planned.error || planned.status !== 0)
      throw new Error("Native Railway plan failed; raw output withheld.");
    core.info("Fresh native production plan saved privately for this release.");
  },
  async verify({ github, context }) {
    const plan = readSavedPlan();
    // Native apply binds environment/sourceTree/ETag/hash to this saved plan.
    // CLI 5.75 source updates can redeploy a database despite severity=safe.
    // Main image transitions require the separately approved fresh-data release.
    if (
      plan.kind !== "railway.config.plan" ||
      plan.version !== 1 ||
      plan.changeSet?.version !== 1 ||
      !Array.isArray(plan.changeSet.changes)
    ) {
      throw new Error("Unsupported saved plan change set; refusing automatic production apply.");
    }
    for (const change of plan.changeSet.changes) {
      if (!change || typeof change.kind !== "string" || typeof change.address !== "string") {
        throw new Error("Incomplete saved plan change; refusing automatic production apply.");
      }
      if (
        change.address === "database.Postgres" &&
        change.kind === "resource.update" &&
        change.field === "source" &&
        (typeof change.before?.image !== "string" ||
          typeof change.after?.image !== "string" ||
          change.before.image !== change.after.image)
      ) {
        throw new Error(
          "Main database image transition requires a separately approved manual reset/reindex and native apply; automatic production apply is blocked.",
        );
      }
    }
    await verifyCurrentMaster({ github, context });
  },
  async deployPlan({ github, context, core, base = false }) {
    if (!process.env.RAILWAY_API_TOKEN)
      throw new Error("Set the production environment-only RAILWAY_DEPLOY_TOKEN secret.");
    await verifyCurrentMaster({ github, context });
    let savedPlan = readSavedPlan();
    const buckets = plannedBucketCreates(savedPlan);
    if (buckets.length) {
      const otherChanges = savedPlan.changeSet.changes.filter(
        (change) => !buckets.includes(change),
      );
      // Native apply can create the project bucket without its environment instance.
      await provisionPlannedBuckets(savedPlan, buckets, { github, context });
      await module.exports.plan({ core, base });
      await module.exports.verify({ github, context });
      savedPlan = readSavedPlan();
      if (plannedBucketCreates(savedPlan).length)
        throw new Error(
          "Railway still plans bucket creation; refusing to deploy dependent services.",
        );
      if (
        JSON.stringify(otherChanges.map((change) => JSON.stringify(change)).sort()) !==
        JSON.stringify(savedPlan.changeSet.changes.map((change) => JSON.stringify(change)).sort())
      )
        throw new Error("Railway plan changed outside bucket creation; refusing automatic apply.");
      core.info("Declared bucket instances verified before applying dependent services.");
    }
    if (!base) {
      const deploymentId = process.env.RAILWAY_CACHE_DEPLOYMENT_ID;
      let active;
      for (let attempt = 0; deploymentId && active === undefined && attempt < 3; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 5000));
        active = cacheDeploymentActive(deploymentId);
      }
      if (active !== true)
        throw new Error(
          "The verified cache deployment is no longer active or could not be confirmed; refusing application apply.",
        );
      await verifyCurrentMaster({ github, context });
      if (cacheDeploymentActive(deploymentId) !== true)
        throw new Error(
          "The verified cache deployment is no longer active or could not be confirmed; refusing application apply.",
        );
    }
    // Native 5.75 saved-plan apply can exit zero on failed/partial results.
    // Keep both streams private: outputs/diagnostics can contain secrets.
    const applied = require("node:child_process").spawnSync(
      "railway",
      [
        "config",
        "apply",
        "--environment",
        process.env.RAILWAY_ENVIRONMENT_ID,
        "--plan",
        `${process.env.RUNNER_TEMP}/railway-plan.json`,
        "--yes",
        "--json",
      ],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    if (applied.error || applied.status !== 0)
      throw new Error(
        "Native Railway apply failed; raw output withheld. Verify the target before any retry.",
      );
    let result;
    try {
      result = JSON.parse(applied.stdout);
    } catch {
      throw new Error("Native Railway apply returned malformed JSON; raw output withheld.");
    }
    const accepted = new Set(["applied", "noop"]);
    if (
      !accepted.has(result?.status) ||
      !Array.isArray(result.changes) ||
      !result.changes.every((change) => accepted.has(change?.status)) ||
      result.diagnostics?.some((diagnostic) => diagnostic?.severity === "error") ||
      (result.status === "applied" &&
        savedPlan.changeSet.changes.length > 0 &&
        result.changes.length === 0)
    ) {
      throw new Error(
        "Native Railway apply did not report applied/noop for the result and every change; raw output withheld. Do not retry blindly.",
      );
    }
    if (result.status === "noop") {
      if (result.changes.length !== 0 || savedPlan.changeSet.changes.length !== 0)
        throw new Error("Native Railway no-op requires an empty saved plan and empty result.");
    }
    await module.exports.plan({ core, base });
    await module.exports.verify({ github, context });
    const finalPlan = readSavedPlan();
    if (finalPlan.changeSet.changes.length || finalPlan.claim === true)
      throw new Error(
        `${base ? "Base" : "Application"} infrastructure still has pending changes or an ownership claim after apply. Verify the target before any retry.`,
      );
    core.info(
      "Native apply result and fresh plan verified. Complete HTTP/TCP inventory remains required.",
    );
  },
};
