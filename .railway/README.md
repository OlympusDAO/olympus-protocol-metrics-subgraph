# Railway infrastructure

The `treasury-subgraph` definition preserves existing services, database/volume
identities and credentials, and adds a private persistent RPC cache. Only
`metrics-api` may have HTTP domains. See [security posture](../docs/security-posture.md)
for exposure, storage and native CLI limits; this runbook does not certify live state.

Application sources follow `master` with `checkSuites: true` (Wait for CI).
The CI workflow applies the base and application partials after source and image
checks. It verifies the new cache between the two applies. GitHub-triggered
app deployments follow CI. Plan evaluates
executable authoring config and previews changes without provider writes. Apply
changes infrastructure and service source/image/env/build/network settings and
may redeploy or restart services; it is not a database migration.

Routine deployments start with credential-free PR checks → reviewed
`master` merge → required checks → base apply → cache deployment and verification
→ application apply → app deployment. The serialized `railway-apply` job reconciles every
reviewed merge, including docs-only changes. It waits for exact-SHA Dependency
Audit, managed CodeQL and external checks, rejects stale master revisions before
bootstrap and again before apply, and accepts only complete native applied/noop
results. Direct master pushes fail CI instead of bypassing IaC. Manual commands
below cover rehearsals, maintenance and recovery.

`master` is the production and GitHub default branch. There is no staging/develop
environment. Merging into `develop` does not release production.

Live activation first requires protected production branch/environment rules
and environment-only credentials, with repository-token fallback removed.
Production credentials must never reach PR jobs. In GitHub environment
`production`, configure environment-only `RAILWAY_DEPLOY_TOKEN`. Set the
environment variables `RAILWAY_PROJECT_ID` and `RAILWAY_ENVIRONMENT_ID` in the
same GitHub environment to the production project and environment IDs below.
The job maps the token to `RAILWAY_API_TOKEN` only for release steps against
that configured target. It never falls back to `RAILWAY_TOKEN`.

The **Railway config drift** workflow runs daily at 00:00 UTC and can be triggered
manually on `master`. It uses the same production environment and concurrency
group as reconciliation. Configure `RAILWAY_TOKEN` in the GitHub `production`
environment with a Railway project token for production. The workflow verifies
the token's project, environment ID and exact environment name against the
configured target before planning. It defers for an outdated revision or missing
or pending push CI. The credential-free preflight runs outside the production
concurrency group so it can defer while a release is waiting for Railway
deployments. Only eligible revisions enter the queue. The planning job rechecks
master and push CI before accessing credentials. The revision must be a reviewed
PR merged into master before the project token is used. If push CI completed
unsuccessfully, the drift check reports that separately and checks for unapplied
configuration. The deployment
credential gate is unchanged.
It generates independent read-only plans for both partials in a private temporary
directory, removes the plans after use, and fails if either has pending changes,
needs an ownership claim, or cannot be verified. The drift job is
advisory at workflow level so an unsuccessful drift check cannot cause Railway
Wait for CI to skip an otherwise successful deployment. Check its job summary
for the actual drift result. The release gate excludes
only the exact same-SHA scheduled or manual drift check suites so the shared lock
does not block reconciliation.
The preflight and queue acquisition are not atomic. Avoid rerunning production
CI on the same SHA while a drift plan is queued; Railway can still wait for
that queued check if the rerun starts after preflight.
Only change counts and pending ownership status are logged; raw plans remain
private. Follow the native planning procedure below to investigate a failure
before applying any changes.

Verify Wait for CI on every GitHub-backed service before activation. Production
push workflows and the infrastructure job do not automatically cancel older runs.
Manual cancellation is not a deployment stop: Railway can ignore a cancelled
workflow when another workflow succeeded. Native IaC may itself start builds or
restart services during apply; this is not an atomic infrastructure/code rollout.
Use compatible staged changes for dependent service replacements. Main Postgres
image changes require separately approved maintenance. Envio storage resets
require the [manual reset procedure](#manual-indexer-reset).

The production infrastructure job provisions each bucket marked for creation
in its native plan before applying dependent service changes. It reuses the
project bucket when it already exists, attaches it to the target environment
without starting deployments, then replans. If a bucket creation remains, the
release stops. Native apply can otherwise report success for an absent bucket
instance. [Railway CLI issue #1346](https://github.com/railwayapp/cli/issues/1346)

If a service already deployed with missing bucket credentials, deploy its
reviewed revision again after the bucket appears in the environment. For
`indexer-monitor`, verify that a new scheduled run completes successfully before
accepting the recovery.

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
pnpm run plan:railway:base --environment 34764411-35d7-466c-8249-612730c36c07
# Save the base plan privately if both plans are needed.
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

Prepare the archive RPC variables and Envio storage before the merge. If the
environment has earlier cache-only ownership, transfer it to the base partial.
The [release workflow](#merge-and-verify-the-rollout) applies the base before
it deploys the cache and applies the application configuration.

### Link production and prepare the plan file

From the release checkout, install the pinned tools and dependencies. For a
rehearsal, use the [copy setup](#set-up-a-rehearsal-copy) below in place of this
production setup. Use the same shell for the rollout commands.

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

### Set up a rehearsal copy

Stage a copy of production before starting deployments. Verify that the copy
has separate database volumes and buckets. Verify that the database, Hasura
and `ARTIFACT_*` variables resolve to the copy. Hold automatic deployments
and pause scheduled jobs. Use a private application definition with both cron
schedules disabled. In a private checkout, create the copy and remove the two
`cronSchedule` settings from it.

```sh
REHEARSAL_APPLICATIONS_CONFIG="$PWD/.railway/applications-rehearsal.ts"
cp .railway/railway.ts "$REHEARSAL_APPLICATIONS_CONFIG"
```

Set the project and copy IDs. Verify the linked copy before every mutation.

```sh
METRICS_PROJECT_ID=1eff0b7c-1ab5-4f50-8c0d-29086746a17b
METRICS_ENVIRONMENT_ID=VERIFIED_REHEARSAL_ENVIRONMENT_ID
railway link --project "$METRICS_PROJECT_ID" --environment "$METRICS_ENVIRONMENT_ID"
railway status

umask 077
touch railway-plan.json
chmod 600 railway-plan.json
```

1. Deploy the existing indexer revision in the copy. Record partial indexing.
2. [Configure the archive RPC variables](#configure-archive-rpc-variables).
   If the copy has legacy cache ownership, [transfer it](#transfer-existing-cache-ownership).
3. Plan the base partial. Verify resource identities, image changes and
   database settings. Apply the saved plan after approval. Verify that the
   base plan converges and both buckets exist in the copy.

   ```sh
   pnpm run plan:railway:base --environment "$METRICS_ENVIRONMENT_ID"
   pnpm run apply:railway "$METRICS_ENVIRONMENT_ID" --json
   pnpm run plan:railway:base --environment "$METRICS_ENVIRONMENT_ID"
   ```

   If the native plan proposes bucket creation, verify the live instances
   after the apply. If a bucket is missing, stop the rehearsal before applying
   the application partial.
4. Export the reviewed revision. Replace `VERIFIED_RELEASE_COMMIT` with its
   full SHA. Deploy the export to the copy's cache service.

   ```sh
   REHEARSAL_DIR=$(mktemp -d)
   mkdir "$REHEARSAL_DIR/source"
   git archive --format=tar --output="$REHEARSAL_DIR/source.tar" VERIFIED_RELEASE_COMMIT
   tar -xf "$REHEARSAL_DIR/source.tar" -C "$REHEARSAL_DIR/source"
   railway up "$REHEARSAL_DIR/source" --path-as-root --detach \
     --project "$METRICS_PROJECT_ID" --environment "$METRICS_ENVIRONMENT_ID" \
     --service rpc-cache
   ```

   Verify that the new deployment becomes active. Verify that `/release-health`
   returns HTTP 204 in the copy. The first successful probe checks the cache
   database and all seven archive routes inside the container. Later 204
   responses confirm this earlier activation check. If activation fails, stop
   before the application apply.
5. [Guard indexer startup](#guard-indexer-startup) and complete the
   [Config File cutover](#move-existing-services-from-config-as-code-to-iac) in the copy.
   [Prepare Envio storage](#prepare-envio-319-storage). Plan and apply the
   application partial with the paused schedules. Verify all seven indexer
   RPC variables point to the copy's cache.

   ```sh
   railway config plan --file "$REHEARSAL_APPLICATIONS_CONFIG" \
     --environment "$METRICS_ENVIRONMENT_ID" --out railway-plan.json
   pnpm run apply:railway "$METRICS_ENVIRONMENT_ID" --json
   ```

6. [Release the startup guard](#release-the-startup-guard).
   Deploy the export to the indexer with the same `railway up` command and
   `--service indexer`. Verify `/healthz`, persisted chain progress and cache
   traffic. Stop the rehearsal workloads after verification.

### Configure archive RPC variables

For an existing `rpc-cache` service, keep its seven `UPSTREAM_RPC_URL_*`
variables in Railway. Verify presence without printing the values. If a value
is missing, set it before the first staged release. Example for Fantom:

```sh
railway variable set --project "$METRICS_PROJECT_ID" \
  --environment "$METRICS_ENVIRONMENT_ID" --service rpc-cache \
  --skip-deploys --stdin UPSTREAM_RPC_URL_250 < /path/to/private/fantom-rpc-url
```

For a new cache service, create these Railway shared variables before the base
apply. IaC references them at creation and preserves the service variables on
subsequent plans.

```text
UPSTREAM_RPC_URL_1
UPSTREAM_RPC_URL_137
UPSTREAM_RPC_URL_250
UPSTREAM_RPC_URL_4663
UPSTREAM_RPC_URL_8453
UPSTREAM_RPC_URL_42161
UPSTREAM_RPC_URL_80094
```

### Transfer existing cache ownership

Run `railway config partials list` against the linked target. If
`rpc-cache-bootstrap` owns the cache resources, transfer them to `base` once.
The transfer preserves the services, variables and volume.

If the list shows a `*` owner, stop before applying either partial. Railway
CLI 5.75 requires a named source for ownership transfer. Arrange a whole-project
ownership migration with Railway before using the two partials in that
environment. A fresh environment with no IaC owners can start directly with
the base apply.

```sh
railway config partials transfer rpc-cache-bootstrap base --dry-run \
  --resource service.rpc-cache --resource service.rpc-cache-postgres \
  --resource volume.rpc-cache-postgres-volume
```

Verify the preview lists only those three resources. After approval, use
the preview ETag and verify ownership.

```sh
railway config partials transfer rpc-cache-bootstrap base \
  --resource service.rpc-cache --resource service.rpc-cache-postgres \
  --resource volume.rpc-cache-postgres-volume --base-config-etag VERIFIED_ETAG
railway config partials list
```

### Guard indexer startup

Complete the [storage preflight](#indexer-storage-preflight) before guarding
startup. The legacy Railway entrypoint adds a reset on startup. Even a
Config File change can redeploy that entrypoint.

Verify that all 3.14 instances are stopped. Save the original
`ENVIO_PG_PORT` setting in a private file, including any variable reference.
Set the port to `0` in the verified environment without deploying. The startup
validator rejects this value before connecting to Postgres. IaC preserves it.

```sh
railway variable set --project "$METRICS_PROJECT_ID" \
  --environment "$METRICS_ENVIRONMENT_ID" --service indexer \
  --skip-deploys ENVIO_PG_PORT=0
```

Verify the guard before clearing the indexer Config File. Keep the guard set
through storage preparation and the full IaC apply. Use the original verified
database port for maintenance connections.

### Move existing services from Config as Code to IaC

Before merging the removal of the legacy files, inspect the verified target
environment. The pinned CLI's `config migrate status` and `cutover` recognize
files named `railway.json` or `railway.toml`. These four services use custom
filenames, so inspect and clear their Config File paths directly.

```sh
railway api 'query($id: String!) {
  environment(id: $id) {
    id name
    serviceInstances(first: 100) {
      pageInfo { hasNextPage }
      edges { node { serviceId serviceName railwayConfigFile } }
    }
  }
}' --var id="$METRICS_ENVIRONMENT_ID"
```

Review the replacement build and deploy settings in [the IaC definition](railway.ts).
Hold automatic deployments for `hasura`, `indexer`, `metrics-api`, and
`metrics-publisher` until the rollout is complete. Keep Wait for CI enabled.
Verify that the list is complete. Verify the indexer startup guard is set.
Record the service ID and Config File path
for each of those four services that still has a path.
If the set is empty, proceed to the application plan preview below.
Before clearing Hasura's Config File path, set its replacement build and
deploy settings. The fresh-database procedure deploys Hasura before the
application apply.

Clearing Config File paths can redeploy services and affect environments that
inherit production. Review the affected environments before approval. Verify
that the hold covers config-triggered deployments or that equivalent build
and deploy settings are already in place. After approval, substitute the
verified ID of each recorded service and clear that service's path.

```sh
railway api 'mutation($environment: String!, $service: String!) {
  serviceInstanceUpdate(
    environmentId: $environment, serviceId: $service,
    input: {railwayConfigFile: ""}
  )
}' --var environment="$METRICS_ENVIRONMENT_ID" --var service=VERIFIED_SERVICE_ID
```

Repeat the read-only query and verify that all four Config File paths are empty.
Check that service and volume identities are preserved. Keep the recorded paths
outside Git. To roll back, use the same update with each service's recorded path
while the legacy files are available to the services.

Generate a fresh read-only plan for each partial.

```sh
pnpm run plan:railway:base --environment "$METRICS_ENVIRONMENT_ID"
# Save the base plan privately if both plans are needed.
pnpm run plan:railway --environment "$METRICS_ENVIRONMENT_ID"
```

Review the seven indexer routes in the application plan. In the base plan,
verify the main Postgres image, TLS, PGDATA, mount path and volume identity.
IaC reads the image already configured on the main Postgres service. If the
plan shows a main Postgres image change, stop.

### Prepare Envio 3.19 storage

Envio 3.19.0 rejected storage initialized by the deployed 3.14.0 revision in a
disposable rehearsal. It reported `version` as incompatible and preserved the
stored configuration and test row. Prepare fresh storage before the full IaC
apply, which can start the indexer.

Use the [storage preflight](#indexer-storage-preflight) to choose a procedure.
Use the [in-place reset](#manual-indexer-reset) only when the existing schema
meets its prerequisites. If the owner or grants differ, or the reset would
drop any unrelated objects, [prepare a fresh database](#prepare-a-fresh-indexer-database).
Keep Envio 3.14 stopped after the storage cutover, including during IaC apply.
Serve the current manifest during replay.

Parallel replay requires a separate storage and publisher cutover plan before
merging. It uses isolated Postgres and a separate artifact bucket. Before any
production apply can start 3.19, the approved cutover must connect the production
indexer and Hasura to prepared storage reachable in production, with Hasura
healthy and the indexer held. Switching the API bucket only changes which
artifacts the API serves.

#### Indexer storage preflight

Envio exits nonzero when it refuses incompatible stored configuration or
addresses. Startup never resets storage. If startup fails unexpectedly, inspect
the indexer logs and restore the compatible configuration where possible.
Obtain approval for a rebuild from the configured chain start blocks.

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
   `pg_stat_activity` for remaining writer sessions. Inspect all schema objects
   and dependencies. Record the owner and grants with `\dn+ public`. List the
   extensions in the schema.

   ```sql
   SELECT extname, extversion
   FROM pg_catalog.pg_extension
   WHERE extnamespace = 'public'::regnamespace
   ORDER BY extname;
   ```

   A `PUBLIC` grant with `CREATE` lets every database role that can connect
   create objects in `public`. The reset script rejects this grant.
   `DROP SCHEMA public CASCADE` can remove extensions such as `pgcrypto` and
   objects that depend on them. Stop the in-place procedure if the drop would
   remove any unrelated object or dependency, including in other schemas.
   Use the fresh database procedure in these cases.
4. Take a database backup. Verify that it is available for recovery.

#### Manual indexer reset

Complete the [storage preflight](#indexer-storage-preflight) first. The script
requires `public.envio_info` and the `pg_database_owner` schema owner. It
accepts `PUBLIC` with `USAGE` and preserves an optional direct `USAGE, CREATE`
grant to the database owner. It checks the recreated owner and grants before
committing. If it rejects the existing owner or grants, use the fresh database
procedure.

Exit the interactive session. Run the
[checked-in reset script](../scripts/reset-indexer-schema.sql) from the repository
root. Use the same verified IDs, database port, name, and role. The streamed
command uses the service's `POSTGRES_PASSWORD` for its verified
`POSTGRES_USER` role. A different role needs approved noninteractive authentication.

```sh
railway ssh --project PROJECT_ID --environment ENVIRONMENT_ID --service Postgres -- \
  'PGPASSWORD="$POSTGRES_PASSWORD" psql -X -w -v ON_ERROR_STOP=1 --host 127.0.0.1 --port VERIFIED_DB_PORT --dbname VERIFIED_DB_NAME --username VERIFIED_DB_ROLE --file=-' \
  < scripts/reset-indexer-schema.sql
```

#### Prepare a fresh indexer database

Complete the [storage preflight](#indexer-storage-preflight) first. Keep the
3.14 database for rollback. In the verified main Postgres session, substitute
the approved database name and owner. Run this outside a transaction.

```sql
CREATE DATABASE "APPROVED_NEW_DB_NAME" WITH OWNER "VERIFIED_DB_OWNER" TEMPLATE template0;
```

Connect to the new database as the indexer role. Both queries must return true.

```sql
SELECT pg_catalog.to_regclass('public.envio_info') IS NULL;
SELECT pg_catalog.has_schema_privilege(current_user, 'public', 'CREATE');
```

Verify that the Hasura role can connect and has permission to initialize its catalog.
If Hasura and Envio use separate roles, review the grants before cutover.
Hasura needs access to its catalog and to the tables Envio will create.
Follow the [Hasura PostgreSQL permissions](https://hasura.io/docs/2.0/deployment/postgres-requirements/).

Save the old database settings privately. In Railway, set the indexer's
`ENVIO_PG_DATABASE` to the new name.
Set Hasura's `HASURA_GRAPHQL_DATABASE_URL` to the new database on the same
private host. Keep the port, credentials, and SSL options. Save both changes
without triggering a deployment. Deploy Hasura with its updated variables
before starting Envio. A restart reuses the existing deployment's variables.

For storage rollback, stop 3.19 and hold automatic indexer deployments.
The original 3.14 startup wrapper resets storage. Verify a 3.14 build and
startup command with reset disabled against a disposable copy.
Restore both recorded settings without deploying. Deploy Hasura with the
restored variables and verify its original database connection.
Explicitly deploy the same 3.14 build and startup command that passed the
disposable-copy check.

#### Verify prepared storage

Start Hasura if it is still stopped. Verify that its private `/healthz` endpoint
returns HTTP 200. After a database switch, verify the running Hasura deployment
uses the expected database name. Inspect only the database name from its runtime
URL. Verify that Hasura initialized its catalog in that database.
Keep the indexer stopped. For the first RPC cache rollout, continue to
[merge and verification](#merge-and-verify-the-rollout).
For standalone maintenance, deploy the reviewed indexer build. Verify its
`/healthz` response and chain progress before resuming downstream work.

The metrics API serves the current published manifest during the rebuild. Before
publication resumes after a rebuild, set the publisher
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
2. Plan and apply the `base` partial. Verify that its fresh plan is empty.
3. Upload the merged source to `rpc-cache`. Wait for that deployment to become
   active. Railway probes `/release-health` before it activates the deployment.
   The check verifies the cache database and reads historical state through
   every eRPC route. It bypasses cached results. When Railway skips the upload
   because no watched files changed, CI keeps the active cache deployment. Any
   other skip stops the release.
4. Plan the `applications` partial. Verify that the checked cache deployment is
   still active immediately before applying. This switches the indexer to eRPC.
   Verify that a fresh application plan is empty.

After CI completes, check the active deployments in Railway.
[Release the startup guard](#release-the-startup-guard).
Deploy the reviewed indexer revision with the restored port. Verify a new
deployment ID even when the reviewed commit was already deployed.
For other held services that still need the new build, use **Deploy Latest Commit**.
Verify that each deploy uses the reviewed merge commit. Verify that the indexer
starts on the prepared Envio 3.19 storage and that `/healthz` returns HTTP 200. Check
progress on all chains before resuming the held automatic deployments. Set the
publisher deployment ID as described above and keep publication paused until
the rebuilt data is ready. Verify that the new manifest and daily metrics are
available after the publisher runs.

For route rollback, restore the original RPC URLs from the team secret store
while retaining both databases.

### Release the startup guard

Verify the application apply result. Keep automatic deployments held. Verify that
no 3.14 deployment is running or queued. Before deploying the verified 3.19
revision, restore the original port from the private file without redeploying.

```sh
railway variable set --project "$METRICS_PROJECT_ID" \
  --environment "$METRICS_ENVIRONMENT_ID" --service indexer \
  --skip-deploys --stdin ENVIO_PG_PORT < /path/to/private/indexer-port
```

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
