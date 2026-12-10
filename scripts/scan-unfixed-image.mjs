import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const { built } = JSON.parse(readFileSync(join(root, ".railway/images.json"), "utf8"));
const args = process.argv.slice(2);
if (args[0] === "--") args.shift();
const [service] = args;
if (args.length !== 1 || !Object.hasOwn(built, service)) {
  console.error("Usage: pnpm run scan:docker:unfixed -- <service>");
  process.exit(1);
}
const image = built[service];
const env = { ...process.env };
if (env.DOCKER_CONTEXT) delete env.DOCKER_HOST;

function run(command, parameters, capture = false) {
  const result = spawnSync(command, parameters, {
    cwd: root,
    stdio: ["ignore", capture ? "pipe" : "ignore", "inherit"],
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    env,
  });
  if (capture) process.stdout.write(result.stdout ?? "");
  if (result.error || result.signal || result.status !== 0) {
    process.exitCode = result.status || 1;
    throw new Error(`Command failed: ${command} (${result.error?.code ?? result.signal ?? result.status})`);
  }
  return result.stdout;
}

try {
  // Only inspect the locally built image, never silently fall back to a registry.
  run("docker", ["image", "inspect", image, "--format", "{{.Id}}"]);
  const output = run(
    "mise",
    [
      "exec",
      "--locked",
      "trivy",
      "--",
      "trivy",
      ...(env.TRIVY_CACHE_DIR ? ["--cache-dir", env.TRIVY_CACHE_DIR] : []),
      "image",
      "--image-src",
      "docker",
      "--input",
      "",
      "--output",
      "",
      "--format",
      "template",
      "--template",
      '{{range .}}{{range .Vulnerabilities}}{{printf "%s | %s | %s | %s\\n" .VulnerabilityID .Severity .PkgName .InstalledVersion}}{{end}}{{end}}',
      "--scanners",
      "vuln",
      "--ignore-unfixed=false",
      "--ignore-status",
      "fixed",
      "--severity",
      "MEDIUM,HIGH,CRITICAL",
      "--ignorefile",
      ".trivyignore",
      "--exit-code",
      "0",
      image,
    ],
    true,
  );
  const findings = output.trim().length > 0;
  const message = findings
    ? "Trivy reported unfixed vulnerabilities. These do not block release."
    : "No unfixed vulnerabilities at the configured severities.";
  const report = output.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `## ${service}: Unfixed vulnerabilities (advisory)\n\n${message}\n\n<pre>${report}</pre>\n`);
  if (env.GITHUB_EVENT_NAME === "pull_request" && env.RUNNER_TEMP) {
    const excerpt = findings
      ? `\n\n<pre>${report.slice(0, 4000)}</pre>${report.length > 4000 ? "\nReport truncated; see job summary." : ""}`
      : "";
    try {
      writeFileSync(join(env.RUNNER_TEMP, `unfixed-${service}.md`), `### ${service}\n\n${message}${excerpt}\n`);
    } catch {
      console.warn("Unfixed advisory report unavailable; see job summary.");
    }
  }
  if (findings && env.GITHUB_STEP_SUMMARY) {
    const warning = `${service}:\n${output.slice(0, 16000)}${output.length > 16000 ? "\nReport truncated; see job summary." : ""}`
      .replaceAll("%", "%25")
      .replaceAll("\r", "%0D")
      .replaceAll("\n", "%0A");
    console.log(`::warning title=Unfixed image vulnerabilities::${warning}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode ||= 1;
}
