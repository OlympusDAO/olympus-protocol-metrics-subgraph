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
full apply changes the indexer routes. **The current workflow can apply the
routes before an eRPC health check. Before stopping production writers,
changing production storage, or merging the release, verify that CI enforces
the [cache readiness step](#merge-and-verify-the-rollout).**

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

Stage a copy of production before starting deployments. Verify that it has
its own database volumes and artifact bucket. Before starting Hasura or the
indexer, verify their effective Postgres and Hasura settings resolve to the
copy. Check the private hosts, database names, and credential references.
Before deploying the API or publisher, verify that their effective
`ARTIFACT_*` endpoint, bucket name, and credentials target the copy's bucket.

Hold automatic deployments and pause scheduled jobs. In a private release
checkout, copy the full and cache-only definitions in the same `.railway`
directory. Keep the sibling files and install the pinned SDK in that checkout.
Make the rehearsal bootstrap partial import the rehearsal full definition.
Specify the GitHub source branch for new services. Keep the publisher and
monitor schedules disabled in the rehearsal full definition.

From the release checkout, install the tools and dependencies from the
production setup. In a separate shell, set the verified project and copy IDs.

```sh
METRICS_PROJECT_ID=1eff0b7c-1ab5-4f50-8c0d-29086746a17b
METRICS_ENVIRONMENT_ID=VERIFIED_REHEARSAL_ENVIRONMENT_ID
REHEARSAL_BOOTSTRAP_CONFIG="$PWD/.railway/rpc-cache-bootstrap-rehearsal.ts"
REHEARSAL_FULL_CONFIG="$PWD/.railway/railway-rehearsal.ts"
railway link --project "$METRICS_PROJECT_ID" --environment "$METRICS_ENVIRONMENT_ID"
railway status

umask 077
touch railway-plan.json
chmod 600 railway-plan.json
```

Verify the linked copy and `METRICS_ENVIRONMENT_ID` before each mutation.

1. Deploy the existing indexer revision in the copy and record partial indexing.
2. [Provision the cache](#provision-and-configure-the-cache) and set its seven
   archive URLs in the copy. Substitute this command for the bootstrap plan.

   ```sh
   railway config plan --file "$REHEARSAL_BOOTSTRAP_CONFIG" \
     --environment "$METRICS_ENVIRONMENT_ID" --out railway-plan.json
   ```

   Export the reviewed release commit to a clean directory. Replace
   `VERIFIED_RELEASE_COMMIT` with its full SHA.

   ```sh
   REHEARSAL_DIR=$(mktemp -d)
   mkdir "$REHEARSAL_DIR/source"
   git archive --format=tar --output="$REHEARSAL_DIR/source.tar" VERIFIED_RELEASE_COMMIT
   tar -xf "$REHEARSAL_DIR/source.tar" -C "$REHEARSAL_DIR/source"

   railway up "$REHEARSAL_DIR/source" --path-as-root --detach \
     --project "$METRICS_PROJECT_ID" --environment "$METRICS_ENVIRONMENT_ID" \
     --service rpc-cache
   ```

3. From inside the copy, verify `/healthcheck` and a historical read through
   each of the seven eRPC routes. Stop before switching the routes on failure.
4. [Release bootstrap ownership](#release-bootstrap-ownership). Complete the
   [storage preflight](#indexer-storage-preflight) and
   [guard indexer startup](#guard-indexer-startup) before the
   [Config File cutover](#move-existing-services-from-config-as-code-to-iac).
   Prepare storage in the copy using the recorded database port.
   Skip the production merge. Plan and apply the route switch in the copy.
   Use this plan command for all full plans in the rehearsal.

   ```sh
   railway config plan --file "$REHEARSAL_FULL_CONFIG" \
     --environment "$METRICS_ENVIRONMENT_ID" --out railway-plan.json
   ```

   Review the saved plan. Verify that both jobs stay paused. Apply the plan
   after approval.

   ```sh
   pnpm run apply:railway "$METRICS_ENVIRONMENT_ID" --json
   ```

   Before starting the indexer, check the [full apply result](#accept-an-apply-result)
   and verify all seven indexer RPC variables point to the copy's eRPC service.
5. [Release the startup guard](#release-the-startup-guard).
   Deploy the same export to the copy's indexer. Repeat the `railway up`
   command with `--service indexer`. Verify `/healthz` and persisted chain progress.
   Verify the running indexer uses the seven eRPC URLs. Confirm indexer traffic
   reaches the copy's cache.
   Stop the rehearsal workloads when the check is complete.

### Provision and configure the cache

Generate the plan with the [cache-only partial](rpc-cache-bootstrap.ts).

```sh
pnpm run plan:railway:bootstrap --environment "$METRICS_ENVIRONMENT_ID"
```

Review `railway-plan.json`. Expect changes only to `service.rpc-cache`,
`service.rpc-cache-postgres`, and `volume.rpc-cache-postgres-volume`. Verify the
private endpoints, volume attachment, image reference and preserved variables. After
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

In the verified Railway environment, open **rpc-cache → Variables** and set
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
The cache database uses Railway's PostgreSQL `:18` tag. It can pick up newer
18.x images on redeploy. Set Railway's separate
[Image Auto Updates policy](https://docs.railway.com/deployments/image-auto-updates)
if automatic redeploys are wanted.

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
If the set is empty, proceed to the full plan preview below.
Before clearing Hasura's Config File path, set its replacement build and
deploy settings. The fresh-database procedure deploys Hasura before the full
apply.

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

Retain the consumed bootstrap plan privately. Generate a fresh read-only plan
to check what the full rollout will change.

```sh
pnpm run plan:railway --environment "$METRICS_ENVIRONMENT_ID"
```

Review the seven planned indexer routes. Verify that the plan keeps the main
Postgres image, TLS, PGDATA, mount path, and volume identity. IaC reads the
image already configured on the main Postgres service. Stop if the plan shows
an image change. The first RPC cache rollout requires no main Postgres image
maintenance.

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
2. Deploy `rpc-cache` at the merged commit. From inside Railway, verify
   `/healthcheck` and a successful historical read at a known block through
   each of the seven `/metrics/evm/<id>` routes. Stop before changing the routes
   if any check fails.
3. Generate and apply a fresh full plan. This switches the indexer to eRPC.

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

Verify the full apply result. Keep automatic deployments held. Verify that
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
