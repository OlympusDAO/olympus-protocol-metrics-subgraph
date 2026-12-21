# Olympus Protocol Metrics Indexer

Treasury and protocol metrics indexer for Olympus DAO. Powers the
[Olympus Treasury Dashboard](https://app.olympusdao.finance/).

Built on [Envio HyperIndex](https://docs.envio.dev/) (v3, multichain).
See [security posture and deployment acceptance](docs/security-posture.md) for
service exposure, trust boundaries and current image-validation blockers.
The metrics API publishes its specification at `/openapi.json`; it has no HTML
documentation site at `/docs`. REST endpoints remain available.
The previous implementation used The Graph Protocol with separate
subgraphs per chain; that code has been replaced by the single Envio
indexer in this repository (see `apps/indexer/config.yaml`,
`apps/indexer/schema.graphql`, and `apps/indexer/src/`). The Graph
deployments are no longer maintained.

## Chains indexed

| Chain     | Chain ID | Start block | Source           |
| --------- | -------- | ----------- | ---------------- |
| Ethereum  | 1        | 12,000,000  | HyperSync + RPC  |
| Polygon   | 137      | 23,000,000  | HyperSync + RPC  |
| Fantom    | 250      | 37,320,000  | HyperSync + RPC  |
| Base      | 8453     | 13,204,827  | HyperSync + RPC  |
| Arbitrum  | 42161    | 10,950,000  | HyperSync + RPC  |
| Berachain | 80094    | 799,194     | HyperSync + RPC  |
| Robinhood | 4663     | 65,044,796  | HyperSync + RPC  |

## Setup

```sh
pnpm install --frozen-lockfile
cp .env.compose.sample .env  # then fill in ENVIO_API_TOKEN and any RPC overrides
pnpm codegen         # generates types from the indexer schema/config
```

## Running locally

Use Docker Compose for normal local development and integration testing. It
starts Postgres, Hasura, the indexer, MinIO, and the metrics API with the
service-to-service environment variables wired for local use:

```sh
pnpm run up:compose:core # Postgres + Hasura + indexer
pnpm run up:compose   # full local stack, including storage and metrics API
```

Use the direct Envio commands only when you already have reachable Postgres and
Hasura services and have exported the indexer environment yourself:

```sh
pnpm run dev:indexer   # runs `envio dev` against existing services
pnpm run start:indexer # runs `envio start` against existing services
```

Direct runs require `ENVIO_PG_*`, `HASURA_GRAPHQL_ENDPOINT`,
`HASURA_GRAPHQL_ADMIN_SECRET`, `ENVIO_API_TOKEN`, and per-chain RPC URLs in the
process environment. `HASURA_GRAPHQL_ENDPOINT` must point at Hasura's metadata
endpoint, for example `/v1/metadata`.

Per-chain RPC endpoints are:

- `ENVIO_ETHEREUM_RPC_URL`, `ENVIO_ARBITRUM_RPC_URL`,
  `ENVIO_POLYGON_RPC_URL`, `ENVIO_FANTOM_RPC_URL`,
  `ENVIO_BASE_RPC_URL`, `ENVIO_BERACHAIN_RPC_URL`, `ENVIO_ROBINHOOD_RPC_URL`
- `ENVIO_API_TOKEN` — required for HyperSync access

HyperSync is the primary data source for supported chains; the
configured RPC is the fallback (and the source for snapshot-time
`balanceOf` / pricing reads).

## Snapshots

The indexer runs an 8-hour-cadence block handler (`EightHourSnapshot`)
on every chain that produces three entity types per snapshot:

- `TokenRecord` — one row per (token, wallet) the treasury holds, with
  price, balance, and USD value.
- `TokenSupply` — OHM supply attribution rows (Total Supply, Treasury
  holdings, Liquidity-bound, Lending-bound, etc.) that compose into
  circulating / floating / backed supply at the global level.
- `GlobalMetricSnapshot` — cross-chain rollup keyed by UTC date. Holds
  `treasuryMarketValue`, `treasuryLiquidBacking`, OHM price, supply
  derivations, etc. Per-chain breakdowns live in
  `GlobalMetricChainValues`.

The intervals are tuned per chain (see `BLOCK_HANDLERS` in
`apps/indexer/src/handlers/BlockHandlers.ts`) so each chain emits ~3
snapshots per UTC day.

## OHM supply and CCIP bridging

The legacy LayerZero bridge burned OHM on Ethereum and minted it on the
destination chain, so OHM total supply is the sum of every chain's supply.
CCIP instead locks bridged OHM in the Ethereum lock/release token pool
(`0xa5588e518CE5ee0e4628C005E4edAbD5e87de3aD`), so once the DAO MS funds
that pool with the OHM already minted on the L2s, Ethereum's total supply
covers all OHM on every chain.

`ChainConfig.ohmTotalSupplyEndBlock` (exclusive) zeroes a chain's Total
Supply row from that block on. It is set on Arbitrum, Base and Berachain
to each chain's first block at or after the pool funding (Ethereum block
26,245,881, 2026-10-22T04:51:47Z). Treasury and liquidity deductions still
apply after it: that OHM is still protocol-owned, backed by pool OHM inside
Ethereum's supply.

Chains reached over CCIP that we don't index (Optimism, Robinhood, Solana)
need nothing: OHM bridged there is locked in the same pool, so it's
already in Ethereum's total supply. Index one only if the protocol holds
OHM there, so its treasury or liquidity deductions apply, and set its
`ohmTotalSupplyEndBlock` to its start block so its supply never counts.

Existing indexed data needs an explicit operator reset and rebuild to apply
this cutover to past snapshots; normal Railway deploys resume stored state.
Matching the cutover blocks by timestamp keeps each chain's
snapshots consistent whatever the snapshot schedule. The daily rollup
uses each chain's last snapshot of the UTC day, and every chain's last
snapshot on 2026-10-22 falls after the funding, so that day counts
cleanly.

## Tests

```sh
pnpm test           # vitest, all handler tests
pnpm test -- --watch
pnpm typecheck      # whole-workspace tsc --noEmit, after codegen
pnpm build          # client, API and publisher artifacts
pnpm check          # read-only Biome + workflow lint
pnpm lint           # safe fixes + formatting + workflow lint
pnpm validate       # ordered source validation, including dependency audit
```

Indexer tests use Envio's `createTestIndexer()` to drive handlers against
real block ranges sourced via HyperSync — no mocks for on-chain state. See
`apps/indexer/tests/handlers/` for examples.

## Repository layout

```
apps/indexer/
  config.yaml            Envio contract/chain config (handlers register against it)
  schema.graphql         Entity schema; runs through `pnpm codegen`
  src/
    handlers/            Event + onBlock handlers
    snapshot/
      chains/            Per-chain config (tokens, wallets, pricing handlers)
      *.ts               Cross-chain primitives (math, types, pricing helpers)
    effects/             Envio Effect API wrappers for cached RPC reads
    pricing/             Per-pool pricing logic (UniV2, UniV3, Balancer, Kodiak,
                         Curve, Chainlink, ERC4626, remap)
  tests/                 Vitest handler tests
apps/metrics-api/        Public REST API
apps/metrics-publisher/  Artifact publisher
apps/client/             Published TypeScript API client
packages/                Shared non-app packages
scripts/parity-diff.ts   Compare Envio output to the legacy treasury endpoint
docs/envio-migration/    Migration notes + per-chain inventory of what we index
```

## Adding tokens / wallets / pools

The per-chain config in `apps/indexer/src/snapshot/chains/<chain>.ts` is
the single source of truth. Each chain config exports:

- `tokens`: token definitions (category, decimals, optional
  `nonStandardBalance: true` for tokens whose `balanceOf` is the truth
  rather than the event-accumulated ledger)
- `protocolAddresses`: wallets we treat as treasury for that chain
- `liquidityHandlers`: pools used for pricing
- `ownedLiquidityHandlers`: pools where the treasury holds POL (POL
  totals contribute to TokenSupply Liquidity category)
- `names`, `abbreviations`: human labels for the dashboard

Then add the contract address to the relevant `address` list in
`apps/indexer/config.yaml` if the new token/pool isn't already covered by
an existing `contracts:` entry. Run `pnpm codegen` after any
`apps/indexer/config.yaml` or `apps/indexer/schema.graphql` change.

## Parity with the legacy endpoint

`scripts/parity-diff.ts` diffs `GlobalMetricSnapshot` against the
treasury-subgraph aggregator at
`https://olympus-treasury-subgraph-prod.web.app/graphql`:

```sh
pnpm exec tsx scripts/parity-diff.ts \
  --start 2026-05-15 --end 2026-05-20 \
  --envio https://your-envio-endpoint.example/v1/graphql \
  --treasury https://olympus-treasury-subgraph-prod.web.app/graphql
```

CSV-style output, one line per (date, field) divergence beyond the
tolerance (default 0 — exact match).

## Ethereum Treasury Positions: Mellow USDe+ and OHM/sUSDe

These positions appear separately in treasury snapshots because they represent
different claims on assets. A Mellow share represents a claim on the vault.
A Uniswap position represents the Treasury’s share of liquidity in a pool.

### Mellow USDe+ (MUSDep)

When the Treasury deposits USDe, the indexer values its MUSDep shares using
Mellow’s oracle and the USD price of USDe. It does not assume one share is
worth one dollar. Both MUSDep and USDe use 18 decimals.

During redemption, the indexer values pending shares at the vault’s reported
rate until the queue fixes the amount of USDe owed. It then counts that claim
instead of the pending shares. Once claimed, the USDe appears in the wallet
balance. Each stage contributes value only once.

Vault shares and outstanding claims contribute to treasury market value but
remain provisionally excluded from liquid backing until the exit criteria in
the [asset liquidity rubric](docs/asset-liquidity-rubric.md) are verified.

### OHM/sUSDe on Uniswap V3

Starting at Ethereum block 26,545,939, the indexer tracks Treasury-owned NFTs
in the OHM/sUSDe 0.30% pool. It aggregates matching positions, not the entire
pool, and reports their full value and their value excluding OHM. The latter
keeps the protocol’s own OHM out of backing. The pool is not an OHM price
source, and the reported position value does not measure executable trade depth.

### Deployment

These positions add three Ethereum addresses to `apps/indexer/config.yaml`: the
Mellow redeem queue, MUSDep and the OHM/sUSDe pool. Envio exits nonzero at
startup when configured addresses differ from stored state, and startup never
resets storage. A normal Railway deploy onto existing indexed data therefore
stops the indexer on every chain until the change is reverted or storage is
rebuilt. The API keeps serving the last published manifest meanwhile.

Deploy with the approved [manual indexer reset](.railway/README.md#manual-indexer-reset)
and a full rebuild, then set a fresh publisher `INDEXER_DEPLOYMENT_ID` so the
whole history is republished. The rebuild replays the queue's `ReportHandled`
events from block 26,427,755 and the pool's `Initialize` at block 26,545,939,
so both positions appear from their start blocks. It also applies MUSDep's
provisional illiquid classification to every snapshot that holds it.

## Robinhood Mellow USDG vault

See [accounting and deployment evidence](docs/robinhood-mellow-integration.md).
Robinhood coverage begins at a verified empty Olympus position, not chain genesis.
Mellow NAV and redemption claims are excluded from liquid backing. Production
requires a Robinhood RPC with historical state from the configured start block.
