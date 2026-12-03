# Railway infrastructure

The `treasury-subgraph` definition preserves existing services, database/volume
identities and credentials, and adds a private persistent RPC cache. Only
`metrics-api` may have HTTP domains. See [security posture](../docs/security-posture.md)
for exposure, storage and native CLI limits; this runbook does not certify live state.

Application sources follow `master` with `checkSuites: true` (Wait for CI).
The CI workflow applies infrastructure after source and owned-image/integration
checks, before GitHub-triggered app deployments proceed. Plan evaluates
executable authoring config and previews changes without provider writes. Apply
changes infrastructure and service source/image/env/build/network settings and
may redeploy or restart services; it is not a database migration.

Routine deployments are automatic: credential-free PR checks → reviewed
`master` merge → required checks → trusted production plan and automatic apply
inside CI → app deployment. The serialized `railway-apply` job reconciles every
reviewed merge, including docs-only changes. It waits for exact-SHA Dependency
Audit, managed CodeQL and external checks, rejects stale master revisions before
bootstrap and again before apply, and accepts only complete native applied/noop
results. Direct master pushes fail CI instead of bypassing IaC. Manual commands
below remain for separately authorized bootstrap, maintenance and recovery.

`master` is production. `develop` still exists as the GitHub default branch, but
there is no staging/develop environment. Merging into `develop` does not release
production. Retiring that branch and retargeting open PRs is separate work; never
map both branches to production.

Live activation first requires protected production branch/environment rules
and environment-only credentials, with repository-token fallback removed.
Production credentials must never reach PR jobs. In GitHub environment
`treasury-subgraph / production`, configure environment-only `RAILWAY_DEPLOY_TOKEN`.
The job maps it to `RAILWAY_API_TOKEN` only for native plan/apply against the exact
project/environment IDs below. It never falls back to `RAILWAY_TOKEN`. No live
secret, branch or environment settings are changed by these source edits.

Verify Wait for CI on every GitHub-backed service before activation. Production
push workflows and the infrastructure job do not automatically cancel older runs.
Manual cancellation is not a deployment stop: Railway can ignore a cancelled
workflow when another workflow succeeded. Native IaC may itself start builds or
restart services during apply; this is not an atomic infrastructure/code rollout.
Use compatible staged changes for dependent service replacements. Main Postgres
image changes require separately approved maintenance. Envio storage resets
require the [manual reset procedure](#manual-indexer-reset).

## Reconcile public domains

The public HTTP policy allows only `metrics-api`, on port `8080`. The Railway
service uses that port for its listener in every environment and for the
production custom domain. The local API and Compose still default to `3000`.
[Networking policy](networking.ts) and [service declaration](railway.ts).

Keep a Railway-generated domain on the base environment's `metrics-api` service.
[Railway automatically generates PR domains](https://docs.railway.com/environments#domains-in-pr-environments)
only when the corresponding base service has a Railway-generated domain. A
custom domain alone does not enable this. Production custom domains are not
assigned to previews.

A preview may predate the base service's generated domain, or its generated
route may have been removed. Inspect the base and selected preview
`metrics-api` domain inventories first. Confirm the preview is missing its
generated domain and its API is listening with `PORT=8080`. After separate
approval, create the missing domain with explicit preview identifiers.

```sh
railway domain --project PROJECT_ID --environment PR_ENVIRONMENT_ID --service metrics-api --port 8080 --json
```

Request `/operations/health` through the generated preview domain and verify
HTTP 200.

Native config plan/apply does not provision generated domains; the IaC `domains`
field configures custom domains.

CLI 5.75.0 cannot delete existing HTTP domains through its native config diff.
Before planning, inventory the whole environment's services and HTTP/TCP exposure
with complete pagination, including cache services when provisioned. Unreadable
metadata is not evidence of absence. Preserve all domains on `metrics-api`.
Planning rejects explicit generated or custom API domain targets other than 8080.
Automatic/null targets remain allowed; verify their effective routing after apply.
Keep a private record of the target, timestamp, service/domain IDs and exact
scoped deletions; obtain separate live approval for those named operations.

These native command templates require exact reviewed IDs; do not loop over domains:

```sh
railway domain list --project PROJECT_ID --environment ENVIRONMENT_ID --service SERVICE_ID --json
railway domain delete DOMAIN_ID --project PROJECT_ID --environment ENVIRONMENT_ID --service SERVICE_ID --yes --json
```

Run deletion only after approval. If inventory changes or a command fails, stop
and re-inventory before continuing. Then verify zero generated/custom domains on
every non-API service, TCP proxies separately, and unchanged volume/resource
identities and private connectivity. Do not decrypt variables or log credentials.
Continue with a fresh native plan; domain deletion does not replace plan approval.
See the pinned [native domain command](https://github.com/railwayapp/cli/blob/v5.75.0/src/commands/domain.rs).

## Preview the change

Run `mise install node pnpm railway trivy jactionlint zizmor --locked` to install the pinned Node, pnpm and Railway CLI versions. With a Railway login or token that can read the production project, link project `1eff0b7c-1ab5-4f50-8c0d-29086746a17b` and environment `34764411-35d7-466c-8249-612730c36c07`.

Before the first plan in the current operator shell, restrict the output file.
Git ignore is not filesystem protection; native CLI writes inherit permissions.
Keep plans and private archives at 0600 and avoid shell logging/uploads.

```bash
umask 077
touch railway-plan.json
chmod 600 railway-plan.json
pnpm install --frozen-lockfile
railway status
railway config migrate status
pnpm run plan:railway --environment 34764411-35d7-466c-8249-612730c36c07
```

The plan aliases write native `config plan --out railway-plan.json`. Review that
artifact and obtain separate live approval; do not regenerate it between review
and apply. `apply:railway` uses that pinned plan and requires the reviewed
environment name or ID. Repeat the file preparation in a new shell or if the
artifact is removed. Keep plans, variable exports and credentials outside Git.

Review resource IDs, volumes, passwords, private endpoints, image pins and
networking changes before approval. Preserve both databases’ TLS, PGDATA and
mount contracts. See the [security posture](../docs/security-posture.md).

## First RPC cache rollout

Run these steps in order. The cache-only apply provisions eRPC and its
database. The production workflow must then deploy and verify eRPC before the
full apply changes the indexer routes. **The cache readiness step is still
pending in CI. Rehearse it in a preview before merging the first release.**

### Link production and prepare the plan file

From the release checkout, install the pinned tools and dependencies. Use the
same shell for the commands below.

```sh
mise install node pnpm railway trivy jactionlint zizmor --locked
pnpm install --frozen-lockfile

METRICS_PROJECT_ID=1eff0b7c-1ab5-4f50-8c0d-29086746a17b
METRICS_ENVIRONMENT_ID=34764411-35d7-466c-8249-612730c36c07
railway link --project "$METRICS_PROJECT_ID" --environment "$METRICS_ENVIRONMENT_ID"
railway status

umask 077
touch railway-plan.json
chmod 600 railway-plan.json
```

Confirm that the linked environment is `production` in `treasury-subgraph`.
Keep the saved plan and any variable exports outside Git.

### Provision and configure the cache

Generate the plan with the [cache-only partial](rpc-cache-bootstrap.ts).

```sh
pnpm run plan:railway:bootstrap --environment "$METRICS_ENVIRONMENT_ID"
```

Review `railway-plan.json`. Expect changes only to `service.rpc-cache`,
`service.rpc-cache-postgres`, and `volume.rpc-cache-postgres-volume`. Verify the
private endpoints, volume attachment, image pin and preserved variables. After
separate live approval, apply that saved plan.

```sh
pnpm run apply:railway "$METRICS_ENVIRONMENT_ID" --json
```

Require top-level `applied` and a complete list of `applied` or `noop` changes
with no failed diagnostics. An empty reviewed plan can return `noop`. An exit
code of zero alone is insufficient. Stop on a staged, partial or failed apply.
Inspect the raw result locally and keep it private.
Confirm that the three resources exist, that the cache database has its own
volume, and that both cache services have only private network endpoints. The
cache build can fail while its Dockerfile is absent from `master`. The running
indexer keeps its current RPC URLs.

In Railway, open **production → rpc-cache → Variables** and set
`UPSTREAM_RPC_URL_<id>` for chains **1, 137, 250, 8453, 42161, 80094, and 4663**.
Use archive endpoints. To set a variable with the CLI, send the value on stdin
from a private file. Repeat this example for each chain with its own key and
URL. The command saves the variable without triggering a deployment.

```sh
railway variable set --project "$METRICS_PROJECT_ID" \
  --environment "$METRICS_ENVIRONMENT_ID" --service rpc-cache \
  --skip-deploys --stdin UPSTREAM_RPC_URL_250 < /path/to/private/fantom-rpc-url
```

Confirm that `rpc-cache` tracks `master` and has Wait for CI enabled.

### Release bootstrap ownership

The full IaC plan can adopt the three cache resources once the named partial
releases them. Preview the release and confirm that it lists exactly the cache,
its database, and its volume.

```sh
railway status
railway config partials release rpc-cache-bootstrap --dry-run
```

After approval, release the ownership and verify that the partial is gone.
Railway keeps the services, variables, and volume in place.

```sh
railway config partials release rpc-cache-bootstrap
railway config partials list
```

### Move existing services from Config as Code to IaC

Before merging the removal of the legacy files, inspect the linked production
environment.

```sh
railway config migrate status
```

Review the replacement build and deploy settings in [the IaC definition](railway.ts).
Hold automatic deployments for `hasura`, `indexer`, `metrics-api`, and
`metrics-publisher` until the rollout is complete. Keep Wait for CI enabled.
Record the full set of those services that still have Config File paths.
If the set is empty, proceed to the full plan preview below.
The CLI warns that clearing Config File paths can redeploy services and affect
environments that inherit production. Review the affected environments before
approval. Start the interactive cutover.

```sh
railway config migrate cutover
```

At the command's confirmation prompt, verify that the displayed environment is
`production` and the displayed services exactly match the recorded set. Decline
if a service is missing or unexpected. Confirm the approved changes and check
the result.

```sh
railway config migrate status
```

Expect none of the four services to have a Config File path. Check that service
and volume identities are preserved. Keep the local migration snapshot outside
Git. While the legacy files are available to the services,
`railway config migrate undo` can restore their saved paths.

Retain the consumed bootstrap plan privately. Generate a fresh read-only plan
to check what the full rollout will change.

```sh
pnpm run plan:railway --environment "$METRICS_ENVIRONMENT_ID"
```

Review the seven planned indexer routes and the main Postgres source. Resolve
any main Postgres image change through separately approved maintenance before
the full apply. Use the [pinned image inventory](images.json) and preserve TLS,
PGDATA, the mount path, and the existing volume identity.

### Prepare Envio 3.19 storage

Envio 3.19.0 rejected storage initialized by the deployed 3.14.0 revision in a
disposable rehearsal. It reported `version` as incompatible and preserved the
stored configuration and test row. Prepare fresh storage before the full IaC
apply, which can start the indexer.

This rollout uses an in-place reset. Schedule the approved reset and replay
when the reviewed 3.19 build can follow it, then use the commands below. Keep
3.14 stopped until 3.19 starts on the empty schema. Serve the current manifest
during replay.

Parallel replay requires a separate storage and publisher cutover plan before
merging. It uses isolated Postgres and a separate artifact bucket. Before any
production apply can start 3.19, the approved cutover must connect the production
indexer and Hasura to prepared storage reachable in production, with Hasura
healthy and the indexer held. Switching the API bucket only changes which
artifacts the API serves.

#### Manual indexer reset

Envio exits nonzero when it refuses incompatible stored configuration or
addresses. Startup never resets storage. Inspect the indexer logs and restore
the compatible configuration if possible. Use this procedure only after an
operator approves a rebuild from the configured chain start blocks.

1. Verify the Railway project and environment IDs. Record the main indexer's
   Postgres service, `ENVIO_PG_DATABASE`, `ENVIO_PG_PORT`, and effective schema.
   Check both `ENVIO_PG_SCHEMA` and `ENVIO_PG_PUBLIC_SCHEMA` in the indexer's
   runtime environment. Proceed only when the effective schema is `public`.
   Perform the reset on the main `Postgres` service. The separate eRPC database
   is outside this procedure.
2. Stop all writers to the indexer schema, including every indexer replica,
   and prevent automatic restarts until the reset finishes. Stop Hasura when
   it uses this schema. Pause publisher runs until the rebuilt dataset is ready.
3. Use the verified IDs to open a shell on the main `Postgres` service. Complete
   normal SSH host verification during this interactive connection.

   ```sh
   railway ssh --project PROJECT_ID --environment ENVIRONMENT_ID --service Postgres
   ```

   From that shell, substitute the verified port and database name, and an
   authorized role that can drop and recreate the schema.

   ```sh
   psql -X -v ON_ERROR_STOP=1 --host 127.0.0.1 --port VERIFIED_DB_PORT --dbname VERIFIED_DB_NAME --username VERIFIED_DB_ROLE
   ```

   Confirm the connection with `\conninfo` and
   `SELECT current_database(), current_user;`. Check
   `pg_stat_activity` for remaining writer sessions. Inspect all schema
   objects and dependencies, and record the owner and grants with `\dn+ public`.
   Stop if any unrelated objects or dependencies would be dropped. Take a
   database backup and verify it is available for recovery.
4. Exit the interactive session. From the repository root, run the
   [checked-in reset script](../scripts/reset-indexer-schema.sql) with the same
   verified IDs, database port, database name, and role. The streamed command
   uses the service's existing `POSTGRES_PASSWORD` for its verified
   `POSTGRES_USER` role. A different role requires separately approved noninteractive
   authentication.

   ```sh
   railway ssh --project PROJECT_ID --environment ENVIRONMENT_ID --service Postgres -- \
     'PGPASSWORD="$POSTGRES_PASSWORD" psql -X -w -v ON_ERROR_STOP=1 --host 127.0.0.1 --port VERIFIED_DB_PORT --dbname VERIFIED_DB_NAME --username VERIFIED_DB_ROLE --file=-' \
     < scripts/reset-indexer-schema.sql
   ```

   The script requires `public.envio_info` and the standard PostgreSQL
   `public` schema owned by `pg_database_owner`, with `USAGE` granted to
   `PUBLIC`. It also preserves a direct `USAGE` and `CREATE` grant from the
   schema owner to the database owner when present. It checks the recreated
   owner and grants before committing. For other owners or grants, keep the
   services stopped and use a separately reviewed manual restore that recreates
   the recorded owner and exact grants. Verify the grants before committing
   that restore.

5. Start Hasura if you stopped it. Verify that its private `/healthz` endpoint
   returns HTTP 200 while the indexer is still stopped. For the first RPC cache
   rollout, keep 3.14 stopped and continue to the merge and verification step
   below. For a standalone reset, deploy the reviewed indexer build. Verify the
   indexer's native `/healthz` response and chain progress before resuming
   downstream work.

The metrics API serves the current published manifest during the rebuild. Before
publication resumes after an explicit reset, set the publisher
`INDEXER_DEPLOYMENT_ID` to a fresh value so it regenerates the full historical
range. A reset on the same commit does not change that identity; retaining it
would refresh only recent and unpublished months. The publisher waits for complete,
fresh all-chain data and uploads the regenerated shards before switching the
manifest. Keep the default Envio schema on Railway so every deployment uses the
existing index database.

### Merge and verify the rollout

Merge the reviewed release to `master` after the production prerequisites and
the preview rehearsal are complete. CI must follow this order.

1. Run the required release checks.
2. Deploy `rpc-cache` at the merged commit. From inside Railway, verify
   `/healthcheck` and a successful historical read at a known block through
   each of the seven `/metrics/evm/<id>` routes. Stop before changing the routes
   if any check fails.
3. Generate and apply a fresh full plan. This switches the indexer to eRPC.

After CI completes, check the active deployments in Railway. For any held
service that still needs the new build, use **Deploy Latest Commit** and
verify that it uses the reviewed merge commit. Verify that the indexer starts on
the prepared Envio 3.19 storage and that `/healthz` returns HTTP 200. Check
progress on all chains before resuming the held automatic deployments. For an
in-place reset, set the
publisher deployment ID as described above and keep publication paused until
the rebuilt data is ready. Verify that the new manifest and daily metrics are
available after the publisher runs.

For route rollback, restore the original RPC URLs from the team secret store
while retaining both databases.

## Accept an apply result

Only after separate live approval, apply the reviewed artifact with the explicit
reviewed environment and native JSON output:

```sh
pnpm run apply:railway production --json
```

Substitute the reviewed preview name or environment ID when applicable; do not
append another `--environment` option. `--json` bypasses native confirmation:
it is a mutation, not a dry run, and does not replace separate live approval.

CLI 5.75.0 can exit zero and print success for a failed/partial pinned apply.
Inspect the native top-level `status`, every `changes[].status` and diagnostics:

- Require top-level `applied` and a complete change list with individual statuses
  `applied` or `noop`, with no failed/unresolved diagnostics.
- Top-level `noop` is acceptable only for the reviewed empty plan/result.
- `staged` is pending configuration, not completed deployment/cutover. Stop on
  `failed`, `partially_applied`, `applying`, missing/unknown statuses or any failed,
  pending, missing/unknown per-change status. Do not retry mutations blindly.

Inspect sensitive raw results locally without shell logging, uploads or commits.
Keep only a redacted status summary, reviewed target/plan identity and approval
reference in the private operator record. Do not decrypt variables.

After apply, inventory the whole environment’s HTTP/TCP exposure: no HTTP domains
on non-API services and no public TCP proxies. Verify preserved resource/volume
identities, private connectivity, health, indexed progress and published output.
Retain the consumed plan privately, then generate a fresh read-only plan for the
same target. Review remaining changes; a subsequent apply needs separate approval.
Saved-plan apply does not reevaluate the source guard. This manual procedure is
not an automated checker or proof of live success.

Native implementation: [runner](https://github.com/railwayapp/cli/blob/v5.75.0/src/commands/config/runner.rs),
[saved-plan path](https://github.com/railwayapp/cli/blob/v5.75.0/src/iac/saved_plan.rs),
[engine](https://github.com/railwayapp/cli/blob/v5.75.0/src/iac/engine.rs).

## Local validation

Use [canonical validation](../docs/validation.md) for commands, scan policy and
required integration. See [artifact permissions](../docs/artifact-permissions.md)
for provider IAM limitations and [cache capacity](../docs/cache-capacity.md).
No live plan/apply is part of local validation.
