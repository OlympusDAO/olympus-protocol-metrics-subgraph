# Changelog

All notable changes to this package will be documented in this file. Dates are displayed in UTC.

## [v0.4.2]

- Only Ethereum sets a day's `ohmIndex` in `GlobalMetricSnapshot`; other chains keep the stored value. During a rebuild, chains replaying behind Ethereum overwrote past days with a later index, which also skewed `gOhmPrice` and the per-gOHM backing fields.

## [v0.4.1]

- Track Ethereum MUSDep vault shares and OHM-sUSDe V3 treasury positions.
- Read Mellow share and asset decimals, record labels and liquidity from the chain token definitions and name tables.
- Deploying this version needs an explicit operator reset and rebuild: it adds Ethereum addresses to `config.yaml`, and Envio exits at startup when configured addresses differ from stored state.

## [v0.4.0]

- Upgrade Envio to 3.19.0 with native startup compatibility checks and TypeScript 7 CLI handler checks.
- Resume compatible state from the stored checkpoint. Native Envio exits on fatal startup failures.
- Reset the verified indexer schema from the PostgreSQL host for an explicit rebuild.

## [v0.3.3] - 2026-10-23

- Add a per-chain `ohmTotalSupplyEndBlock` so L2 OHM total supply stops counting once bridged OHM is locked in the mainnet CCIP lock/release pool. From that block the chain emits a zero Total Supply row, so the Total Supply category a snapshot wrote earlier the same UTC day doesn't outlive the cutover in the published `ohmSupplyCategories`. L2 treasury and liquidity deductions still apply. Set on Arbitrum, Base and Berachain to the blocks matching the pool funding (Ethereum block 26,245,881, 2026-10-22T04:51:47Z).

## [v0.3.2] - 2026-10-23

- Bump the package version to trigger redeployment with the security and tooling refresh; no indexing behavior changes.

## [v0.3.1] - 2026-09-27

- Keep held and pending rUSDG at NAV outside liquid backing; split fixed redemption claims so only claimable USDG is liquid. Classify each row explicitly and document the required historical replay and publication checks.

## [v0.3.0] - 2026-09

- Index Ethereum ENA and sENA treasury holdings as non-liquid volatile assets.
- Value ENA through a validated one-hour Uniswap V3 ENA/WETH TWAP and sENA through its ERC4626 ENA conversion.

## [v0.2.0] - 2026-09

- Add Robinhood (chain ID 4663) treasury indexing from the configured position baseline.
- Track idle USDG, Mellow rUSDG shares and pending/fixed redemption claims without double counting.
- Include Robinhood in per-chain/global treasury metrics and published chain coverage.
