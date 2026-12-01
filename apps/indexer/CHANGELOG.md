# Changelog

All notable changes to this package will be documented in this file. Dates are displayed in UTC.

## [v0.4.0] - 2026-10-26

- Index Olympus from OHM v1 launch (#336). Ethereum counts OHM v1 supply until the first OHM v2 mint (13,805,112), prices OHM v1 from the v1 SushiSwap pairs, and deducts the contracts the v1 CirculatingSupply oracle excluded, so v1 circulating supply matches that oracle exactly.
- Publish the index, staked OHM and APY before sOHM v3 from sOHM v1/v2 (`readPreV3SOhmState`).
- Value the pre-v2 treasury: the four OHM v1 pairs and the OHM-FRAX v2 / OHM-LUSD v2 pairs as protocol-owned liquidity, the Onsen allocator's MasterChef v1 stakes, and vlCVX v1 (illiquid, read from `lockedBalances().locked` so locks made in the current epoch count).
- Value SPELL, PRIME (illiquid) and agEUR, which were also held after 2022-05-01, so this revises published market value and liquid backing for those dates.
- Price agEUR from the Uniswap V3 agEUR-USDC pools instead of Chainlink EUR/USD, and mark it illiquid from the Euler exploit (16,817,996) through the 2023-05-19 sale. This revises agEUR market value across its whole holding history (market price instead of EUR/USD) and removes it from liquid backing from the exploit to the sale. Token definitions take an optional `illiquidFromBlock` for reclassifications that start at a block.
- Restore the nine tokens legacy tracked and the Envio port dropped: ALCX, CRV, FDT, FOX, FPIS, KP3R, SUSHI, SYN and THOR (all liquid). They were held from 2021-04 to 2023-04 (a CRV tail to 2023-09, and 12,282 FDT still held), so this revises published market value and liquid backing from 2022-05-01 by up to $1.53M (2022-05-04; $0.5-0.6M from 2022-08 to 2022-12). The Chainlink handler takes an optional `quote` token, for feeds priced in ETH.
- Read MasterChef v1 `poolLength()` before `poolInfo(pid)`, so the Onsen read returns 0 for a pool that doesn't exist yet. Before, it hit an invalid opcode at 13,329,600 and the snapshot retried forever.
- Require only Ethereum for `crossChainComplete` before 2022-05-01, Arbitrum's first snapshot date.
- Start the UniV3 WETH-wstETH and WETH-BTRFLY v1 pricing handlers at pool creation.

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
