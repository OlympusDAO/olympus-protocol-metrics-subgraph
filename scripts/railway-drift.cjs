async function masterIsCurrent({ github, context }) {
  const { data: branch } = await github.rest.repos.getBranch({
    ...context.repo,
    branch: "master",
  });
  return branch.commit.sha === context.sha;
}

module.exports = {
  async checkDrift({ github, context, core, ciFailed = false, plans }) {
    const lines = ["## Railway configuration drift", ""];
    const note = (message) => {
      core.info(message);
      lines.push(`- ${message}`);
    };
    const writeSummary = () => core.summary.addRaw(`${lines.join("\n")}\n`).write();
    if (ciFailed)
      note("Production CI completed without success; checking for unapplied configuration.");
    let current;
    try {
      current = await masterIsCurrent({ github, context });
    } catch {
      note("Unverifiable: current master could not be checked; no plans run.");
      await writeSummary();
      throw new Error("Railway drift revision verification failed.");
    }
    if (!current) {
      note("Deferred: master advanced before planning.");
      await writeSummary();
      return;
    }
    if (
      !Array.isArray(plans) ||
      plans.length === 0 ||
      !plans.every(
        (plan) =>
          typeof plan?.file === "string" &&
          plan.file.trim() &&
          (plan.partial === null || (typeof plan.partial === "string" && plan.partial.trim())),
      ) ||
      new Set(plans.map(({ partial }) => partial)).size !== plans.length ||
      new Set(plans.map(({ file }) => file)).size !== plans.length
    ) {
      note("Unverifiable: explicit Railway plan descriptors are missing or invalid; no plans run.");
      await writeSummary();
      throw new Error("Railway drift plan descriptors are invalid.");
    }
    const {
      RAILWAY_TOKEN,
      RAILWAY_API_TOKEN,
      RAILWAY_PROJECT_ID,
      RAILWAY_ENVIRONMENT_ID,
      RUNNER_TEMP,
    } = process.env;
    const { spawnSync } = require("node:child_process");
    const railway = (args, timeout) => {
      const result = spawnSync("railway", args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout,
        maxBuffer: 16 * 1024 * 1024,
        // railway/iac uses this executable to check the native CLI version.
        env: { ...process.env, _: "railway" },
      });
      if (result.error || result.status !== 0) throw new Error("Native Railway command failed.");
      return result.stdout;
    };
    try {
      if (
        !RAILWAY_TOKEN ||
        RAILWAY_API_TOKEN ||
        !RAILWAY_PROJECT_ID ||
        !RAILWAY_ENVIRONMENT_ID ||
        !RUNNER_TEMP
      )
        throw new Error("Missing project token or target configuration.");
      const response = JSON.parse(
        railway(
          [
            "api",
            "query { projectToken { projectId environmentId environment { id name } } }",
            "--variables",
            "{}",
            "--compact",
          ],
          30_000,
        ),
      );
      const target = response?.data?.projectToken;
      if (
        response?.errors?.length ||
        target?.projectId !== RAILWAY_PROJECT_ID ||
        target?.environmentId !== RAILWAY_ENVIRONMENT_ID ||
        target?.environment?.id !== RAILWAY_ENVIRONMENT_ID ||
        target?.environment?.name !== "production"
      )
        throw new Error("Project token does not target verified production.");
    } catch {
      note("Unverifiable: production project token or target could not be verified; no plans run.");
      await writeSummary();
      throw new Error("Railway drift target verification failed; raw output withheld.");
    }

    const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
    let directory;
    let configEtag;
    let drift = false;
    let failed = false;
    let deferred = false;
    try {
      process.umask(0o077);
      directory = mkdtempSync(`${RUNNER_TEMP}/railway-drift-`);
      for (const [index, { partial, file }] of plans.entries()) {
        if (!(await masterIsCurrent({ github, context }))) {
          deferred = true;
          break;
        }
        const label = partial ?? "whole project";
        try {
          const path = `${directory}/plan-${index}.json`;
          railway(
            [
              "config",
              "plan",
              "--file",
              file,
              "--environment",
              RAILWAY_ENVIRONMENT_ID,
              "--out",
              path,
            ],
            120_000,
          );
          const plan = JSON.parse(readFileSync(path, "utf8"));
          const changes = plan?.changeSet?.changes;
          if (
            plan?.kind !== "railway.config.plan" ||
            plan.version !== 1 ||
            plan.environmentId !== RAILWAY_ENVIRONMENT_ID ||
            typeof plan.configEtag !== "string" ||
            !plan.configEtag.trim() ||
            plan.changeSet?.version !== 1 ||
            (plan.changeSet.partial ?? null) !== partial ||
            (plan.claim !== undefined && typeof plan.claim !== "boolean") ||
            !Array.isArray(changes) ||
            !changes.every(
              (change) => typeof change?.kind === "string" && typeof change.address === "string",
            ) ||
            [plan.diagnostics, plan.changeSet.diagnostics].some(
              (diagnostics) =>
                diagnostics !== undefined &&
                (!Array.isArray(diagnostics) ||
                  diagnostics.some(
                    (diagnostic) => !["info", "warning"].includes(diagnostic?.severity),
                  )),
            )
          )
            throw new Error("Native plan could not be verified.");
          if (configEtag !== undefined && configEtag !== plan.configEtag) {
            failed = true;
            note(
              `${label}: unverifiable (environment configuration changed between native plans).`,
            );
            continue;
          }
          configEtag = plan.configEtag;
          const claim = plan.claim === true;
          const pending = changes.length > 0 || claim;
          drift ||= pending;
          note(
            `${label}: ${pending ? "drift" : "clean"}; ${changes.length} planned changes; ownership claim: ${claim ? "required" : "not required"}.`,
          );
        } catch {
          failed = true;
          note(
            `${label}: unverifiable (native planning or plan validation failed; raw output withheld).`,
          );
        }
      }
      if (!deferred && !(await masterIsCurrent({ github, context }))) deferred = true;
      if (deferred)
        note("Deferred: master advanced during planning; results are no longer current.");
    } catch {
      failed = true;
      note("Unverifiable: drift check could not complete; raw output withheld.");
    } finally {
      try {
        if (directory) rmSync(directory, { recursive: true, force: true });
      } catch {
        failed = true;
        note("Unverifiable: private plan cleanup failed.");
      }
      await writeSummary();
    }
    if (failed)
      throw new Error("Railway drift could not be verified; review a private local plan.");
    if (deferred) return;
    if (drift)
      throw new Error("Railway configuration drift detected; review a private local plan.");
  },
};
