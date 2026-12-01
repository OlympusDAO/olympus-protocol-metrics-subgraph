import { addr, bytes32, token } from "../math";
import type {
  ChainConfig,
  CoolerClearinghouse,
  LendingDeployment,
  LiquidityHandler,
  LiquidityPosition,
  ProtocolPosition,
} from "../types";
import { rpcUrls } from "./rpc";

// ---- Ethereum-only wallets (Olympus mainnet contracts + multisigs). ----
// These previously lived in src/snapshot/wallets.ts and got re-exported to
// every chain config. Per @0xJem on PR #311 (Step 5.1) they're inlined here
// because no other chain has any business referencing them — they're all
// concrete mainnet addresses, and the per-chain wallet-iteration code paths
// were trimmed in 883983a so non-Ethereum chains no longer pull them in.
// Cross-chain bridge wallets (CROSS_CHAIN_*) stay in ../wallets because each
// is genuinely shared by exactly one non-Ethereum chain.

// Treasury / DAO wallets.
const TREASURY_ADDRESS_V1 = addr("0x886CE997aa9ee4F8c2282E182aB72A705762399D");
const TREASURY_ADDRESS_V2 = addr("0x31f8cc382c9898b273eff4e0b7626a6987c846e8");
const TREASURY_ADDRESS_V3 = addr("0x9A315BdF513367C0377FB36545857d12e85813Ef");
const DAO_WALLET = addr("0x245cc372c84b3645bf0ffe6538620b04a217988b");
const DAO_WORKING_CAPITAL = addr("0xF65A665D650B5De224F46D729e2bD0885EeA9dA5");
// Lending markets holding deployed DAI principal (legacy MYSO_LENDING / VENDOR_LENDING).
const MYSO_LENDING = addr("0xb339953fc028b9998775c00594a74dd1488ee2c6");
const VENDOR_LENDING = addr("0x83234a159dbd60a32457df158fafcbdf3d1ccc08");
// OHM supply-side contracts (legacy OhmCalculations).
const OLYMPUS_INCUR_DEBT = addr("0xd9d87586774fb9d036fa95a5991474513ff6c96e");
const OLYMPUS_ASSOCIATION = addr("0x4c71db02aeeb336cbd8f3d2cc866911f6e2fbd94");
const SILO_LENDING = addr("0xb2374f84b3cEeFF6492943Df613C9BcF45322a0c");
const EULER_LENDING = addr("0x27182842E098f60e3D576794A5bFFb0777E025d3");
// OHM V1 contracts the v1 CirculatingSupply oracle
// (0x0EFFf9199Aa1Ac3C3E34E957567C1BE8bF295034) excludes. Roles read on-chain.
const OHM_V1_STAKING_DISTRIBUTOR = addr("0xbe731507810C8747C3E01E62c676b1cA6F93242f");
// Same shape as the distributor (stakingContract(), nextEpochBlock()).
const OHM_V1_STAKING_DISTRIBUTOR_2 = addr("0xcE6568338708400D03F430d29F2Eb40a33a3f4C4");
const OHM_V1_SLP_BOND = addr("0xd27001d1aAEd5f002C722Ad729de88a91239fF29");
const OHM_V1_SLP_BOND_2 = addr("0x13E8484a86327f5882d1340ed0D7643a29548536");
const OHM_V1_AOHM_MIGRATION = addr("0xC7f56EC779cB9e60afA116d73F3708761197dB3d"); // aOHM()
// Role unconfirmed (no OHM-family getters); listed because the oracle lists it.
const OHM_V1_UNCONFIRMED_EXCLUSION = addr("0x39Baa524eab3f5C9D0738BdF781c3eC9C8D34867");
const OHM_V1_NON_CIRCULATING = [
  OHM_V1_STAKING_DISTRIBUTOR,
  OHM_V1_STAKING_DISTRIBUTOR_2,
  OHM_V1_SLP_BOND,
  OHM_V1_SLP_BOND_2,
  OHM_V1_AOHM_MIGRATION,
  OHM_V1_UNCONFIRMED_EXCLUSION,
];
// Bophades TRSRY module — two historical versions. The active one holds the
// balance; the inactive one reads zero. Kernel upgrade events are tracked
// separately (see Erc20Transfers.ts handlers + BophadesKernel handler).
const TRSRY = addr("0xa8687A15D4BE32CC8F0a8a7B9704a4C3993D9613");
const TRSRY_V1_1 = addr("0xea1560F36F71a2F54deFA75ed9EaA15E8655bE22");

const BUYBACK_MS = addr("0xf7deb867e65306be0cb33918ac1b8f89a72109db");
const YIELD_FARMING_MS = addr("0x2075e3b46470cfcE124Daaf52b46Dcf965727Dd1");
const OTC_ESCROW = addr("0xe3312c3f1ab30878d9686452f7205ebe11e965eb");
const BOND_MANAGER = addr("0xf577c77ee3578c7f216327f41b5d7221ead2b2a3");
const BOND_FIXED_EXPIRY_TELLER = addr("0x007fe70dc9797c4198528ae43d8195fff82bdc95");
const MIGRATION_CONTRACT = addr("0x184f3fad8618a6f458c16bae63f70c426fe784b3");
// Bophades BondCallback policy. Holds bond reserves (DAI) between
// batchToTreasury sweeps to TRSRY; OHM it receives is burned in the same tx.
const BOND_CALLBACK = addr("0x73df08CE9dcC8d74d22F23282c4d49F13b4c795E");

// Bonds.
const BONDS_DEPOSIT = addr("0x9025046c6fb25Fb39e720d97a8FD881ED69a1Ef6");
const BONDS_INVERSE_DEPOSIT = addr("0xBA42BE149e5260EbA4B82418A6306f55D532eA47");

// Allocators (mainnet).
const AAVE_ALLOCATOR = addr("0x0e1177e47151Be72e5992E0975000E73Ab5fd9D4");
const AAVE_ALLOCATOR_V2 = addr("0x0d33c811d0fcc711bcb388dfb3a152de445be66f");
const AURA_ALLOCATOR = addr("0x872ebDd8129Aa328C89f6BF032bBD77a4c4BaC7e");
const AURA_ALLOCATOR_V2 = addr("0x8CaF91A6bb38D55fB530dEc0faB535FA78d98FaD");
const BALANCER_ALLOCATOR = addr("0xa9b52a2d0ffdbabdb2cb23ebb7cd879cac6618a6");
const CONVEX_ALLOCATOR1 = addr("0x3dF5A355457dB3A4B5C744B8623A7721BF56dF78");
const CONVEX_ALLOCATOR2 = addr("0x408a9A09d97103022F53300A3A14Ca6c3FF867E8");
const CONVEX_ALLOCATOR3 = addr("0xDbf0683fC4FC8Ac11e64a6817d3285ec4f2Fc42d");
const CONVEX_CVX_ALLOCATOR = addr("0xdfc95aaf0a107daae2b350458ded4b7906e7f728");
const CONVEX_CVX_VL_ALLOCATOR = addr("0x2d643df5de4e9ba063760d475beaa62821c71681");
const CONVEX_STAKING_PROXY_FRAXBP = addr("0x943C1dfA7dA96e54242bD2c78DD3eF5C7b24b18C");
const CONVEX_STAKING_PROXY_OHM_FRAXBP = addr("0x75E7f7D871F4B5db0fA9B0f01B7422352Ec9618f");
const LUSD_ALLOCATOR = addr("0x97b3ef4c558ec456d59cb95c65bfb79046e31fca");
const MAKER_DSR_ALLOCATOR = addr("0x0EA26319836fF05B8C5C5afD83b8aB17dd46d063");
const MAKER_DSR_ALLOCATOR_PROXY = addr("0x5db0761487e26B555F5Bfd5E40F4CBC3E1a7d11E");
const RARI_ALLOCATOR = addr("0x061C8610A784b8A1599De5B1157631e35180d818");
const VEFXS_ALLOCATOR = addr("0xde7b85f52577b113181921a7aa8fc0c22e309475");
// Onsen allocator: staked OHM V1 SLP in SushiSwap MasterChef v1. Not a
// protocol wallet (see onsenStaked below).
const ONSEN_ALLOCATOR = addr("0x0316508a1b5abf1CAe42912Dc2C8B9774b682fFC");
const SUSHI_MASTERCHEF_V1 = addr("0xc2EdaD668740f1aA35E4D8f227fB8E17dcA888Cd");

// Cooler clearinghouses.
const COOLER_LOANS_CLEARINGHOUSE_V1 = addr("0xD6A6E8d9e82534bD65821142fcCd91ec9cF31880");
const COOLER_LOANS_CLEARINGHOUSE_V1_1 = addr("0xE6343ad0675C9b8D3f32679ae6aDbA0766A2ab4c");
const COOLER_LOANS_CLEARINGHOUSE_V2 = addr("0x1e094fE00E13Fd06D64EeA4FB3cD912893606fE0");
const COOLER_LOANS_V2_MONOCOOLER = addr("0xdb591Ea2e5Db886dA872654D58f6cc584b68e7cC");

// Full Ethereum wallet list. Previously WALLET_ADDRESSES in wallets.ts;
// inlined here so Ethereum's protocolAddresses is self-contained.
const WALLET_ADDRESSES = [
  AAVE_ALLOCATOR_V2,
  AAVE_ALLOCATOR,
  AURA_ALLOCATOR_V2,
  AURA_ALLOCATOR,
  BALANCER_ALLOCATOR,
  BOND_CALLBACK,
  BONDS_DEPOSIT,
  BONDS_INVERSE_DEPOSIT,
  BUYBACK_MS,
  CONVEX_ALLOCATOR1,
  CONVEX_ALLOCATOR2,
  CONVEX_ALLOCATOR3,
  CONVEX_CVX_ALLOCATOR,
  CONVEX_CVX_VL_ALLOCATOR,
  CONVEX_STAKING_PROXY_FRAXBP,
  CONVEX_STAKING_PROXY_OHM_FRAXBP,
  DAO_WALLET,
  DAO_WORKING_CAPITAL,
  LUSD_ALLOCATOR,
  MAKER_DSR_ALLOCATOR_PROXY,
  MAKER_DSR_ALLOCATOR,
  OTC_ESCROW,
  RARI_ALLOCATOR,
  TREASURY_ADDRESS_V1,
  TREASURY_ADDRESS_V2,
  TREASURY_ADDRESS_V3,
  TRSRY,
  TRSRY_V1_1,
  VEFXS_ALLOCATOR,
  COOLER_LOANS_CLEARINGHOUSE_V1,
  COOLER_LOANS_CLEARINGHOUSE_V1_1,
  COOLER_LOANS_CLEARINGHOUSE_V2,
  COOLER_LOANS_V2_MONOCOOLER,
  YIELD_FARMING_MS,
];

// Ethereum mainnet — the largest surface in the migration. This file is the
// "baseline" Ethereum config: core treasury tokens, the inherited 36-wallet
// list from shared/Wallets.ts, Chainlink feeds for the major stables + WETH,
// and the minimum pool set to give OHM / wstETH / weETH a price. Phase 4
// follow-up commits add the exotic positions documented in
// docs/envio-migration/inventory-ethereum.md: Bophades dynamic resolution,
// Cooler clearinghouse receivables, BLV vault registry, GnosisAuction
// cross-data-source state, OHM v1→v2 migration offsets, Aura/Convex wrappers,
// Curve / FraxSwap / ERC4626 vault handlers, Univ3 NFT POL positions.

// ---- Token addresses (per inventory-ethereum.md sections 2.1 and 2.4). ----

const ERC20_OHM_V1 = addr("0x383518188c0c6d7730d91b2c03a03c837814a899");
const ERC20_OHM_V2 = addr("0x64aa3364f17a4d01c6f1751fd97c2bd3d7e7f1d5");
const ERC20_GOHM = addr("0x0ab87046fBb341D058F17CBC4c1133F25a20a52f");
const ERC20_SOHM_V3 = addr("0x04906695D6D12CF5459975d7C3C03356E4Ccd460");
// sOHM V2 — rebasing predecessor of sOHM V3. Legacy treasury subgraph
// includes it in TREASURY OHM accounting only after block 18_260_000
// (`SOHM_V2_INDEX_BLOCK`), per inventory-ethereum.md §"sOHM V2 Balance
// Indexing". Treated as direct OHM-equivalent (1 sOHM V2 = 1 OHM).
const ERC20_SOHM_V2 = addr("0x04f2694c8fcee23e8fd0dfea1d4f5bb8c352111f");
const ERC20_SOHM_V2_TREASURY_START_BLOCK = 18_260_000;
// sOHM V1 (12,084,973). Publishes the index and staked OHM before sOHM V2.
const ERC20_SOHM_V1 = addr("0x31932e6e45012476ba3a3a4953cba62aee77fbbe");
// Start block from which gOHM / sOHM V3 in protocol wallets contribute to
// TREASURY OHM (per inventory-ethereum.md §"gOHM Indexing Start").
const ERC20_GOHM_TREASURY_START_BLOCK = 17_115_000;

const ERC20_DAI = addr("0x6b175474e89094c44da98b954eedeac495271d0f");
const ERC20_FRAX = addr("0x853d955acef822db058eb8505911ed77f175b99e");
const ERC20_LUSD = addr("0x5f98805a4e8be255a32880fdec7f6728c6568ba0");
const ERC20_USDC = addr("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48");
const ERC20_USDT = addr("0xdAC17F958D2ee523a2206206994597C13D831ec7");
const ERC20_USDE = addr("0x4c9EDD5852cd905f086C759E8383e09bff1E68B3");
const ERC20_USDS = addr("0xdC035D45d973E3EC169d2276DDab16f1e407384F");

// ERC4626 yield-bearing vault tokens (per inventory §2.3 + §5).
// `convertToAssets()` provides the share→asset rate; the underlying is
// independently priced via Chainlink. Prices recurse through their
// underlying asset.
const ERC20_SDAI = addr("0x83F20F44975D03b1b09e64809B757c47f942BEeA");
const ERC20_ENA = addr("0x57e114b691db790c35207b2e685d4a43181e6061");
const ERC20_SENA = addr("0x8be3460a480c80728a8c4d7a5d5303c85ba7b3b9");
const LP_UNISWAP_V3_ENA_WETH = addr("0xc3db44adc1fcdfd5671f555236eae49f4a8eea18");
const ERC20_SUSDE = addr("0x9D39A5DE30e57443BfF2A8307A4256c8797A3497");
const ERC20_SUSDS = addr("0xa3931d71877C0E7a3148CB7Eb4463524FEc27fbD");
// Real Gauntlet Olympus sUSDS Vault — ERC4626 on Ethereum. The earlier
// address `0x0Eb5B03c0303f2F47cD81d7BE4275AF8Ed347576` here was a Gnosis Safe
// (Olympus Treasury MS) and reverted on every ERC20 method, silently zeroing
// the position in the rollup. Legacy uses this address at
// subgraphs/ethereum/src/utils/Constants.ts ERC4626_GAUNTLET_SUSDS_VAULT.
const ERC20_GAUNTLET_SUSDS_VAULT = addr("0x3365184e87d2Bd75961780454A5810BEc956F0dD");

// Aave receipt tokens (assets) + variable-debt tokens (liabilities). Receipts
// price at the underlying asset's rate; variable-debt tokens carry
// isLiability=true so their value subtracts from treasury MV.
const ERC20_ADAI = addr("0x028171bca77440897b824ca71d1c56cac55b68a3");
const ERC20_AETH_USDE = addr("0x4f5923fc5fd4a93352581b38b7cd26943012decf");
// Aave V3 sUSDe supply receipt. Yield Farming MS holds this as part of the
// "aEthsUSDe loop" position; legacy treasury reports it as the largest
// missing position on Envio (~$1M peak in early April 2026). Priced 1:1
// through the existing sUSDe ERC4626 handler. Same Aave scaled-balance
// mechanics as aDAI / aEthUSDe → nonStandardBalance.
const ERC20_AETH_SUSDE = addr("0x4579a27af00a62c0eb156349f31b345c08386419");
const ERC20_VAR_DEBT_ETH_USDT = addr("0x6df1c1e379bc5a00a7b4c6e67a203333772f45a8");
const ERC20_VAR_DEBT_ETH_USDC = addr("0x72e95b8931767c79ba4eee721354d6e99a61d004");

const ERC20_WETH = addr("0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2");
const ERC20_WSTETH = addr("0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0");
const ERC20_WEETH = addr("0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee");

// Long-tail volatiles (per inventory §2.2).
const ERC20_FXS = addr("0x3432b6a60d23ca0dfca7761b7ab56459d9c964d0");
// veFXS: vote-escrow FXS lock receipt. Olympus's VeFXS Allocator holds these
// (legacy CONTRACT_NAME_MAP "FXS - Staked" / abbrev "veFXS"). Price 1:1 with
// FXS via remap. Lock-decay changes balanceOf without emitting Transfer →
// nonStandardBalance.
const ERC20_FXS_VE = addr("0xc8418af6358ffdda74e09ca9cc3fe03ca6adc5b0");
const ERC20_LDO = addr("0x5a98fcbea516cf06857215779fd812ca3bef1b32");
const ERC20_LQTY = addr("0x6dea81c8171d0ba574754ef6f8b412f2ed88c54d");

// Treasury tokens legacy valued that Envio didn't (parity diff vs the legacy
// subgraph, May 2022 onward). Addresses, categories, names and price paths
// mirror legacy subgraphs/ethereum/src/utils/Constants.ts.
const ERC20_FEI = addr("0x956F47F50A910163D8BF957Cf5846D573E7f87CA");
const ERC20_UST = addr("0xa693b19d2931d498c5b318df961919bb4aee87a5"); // Wormhole UST, 6 decimals
const ERC20_WBTC = addr("0x2260fac5e5542a773aa44fbcfedf7c193bc2c599");
const ERC20_TRIBE = addr("0xc7283b66Eb1EB5FB86327f08e1B5816b0720212B");
const ERC20_TOKE = addr("0x2e9d63788249371f1dfc918a52f8d799f4a38c94");
const ERC20_XSUSHI = addr("0x8798249c2e607446efb7ad49ec89dd1865ff4272");
const ERC20_BOND = addr("0x0391D2021f89DC339F60Fff84546EA23E337750f"); // BarnBridge
const ERC20_CVX = addr("0x4e3fbd56cd56c3e72c1403e103b45db9da5b9d2b");
const ERC20_CVX_VL = addr("0x72a19342e8F1838460eBFCCEf09F6585e32db86E"); // CvxLockerV2
// CvxLocker (v1). The CVX allocator held ~810k-814k vlCVX in it from Dec 2021
// until it unlocked in Apr 2022; Convex then moved to CvxLockerV2.
const ERC20_CVX_VL_V1 = addr("0xD18140b4B819b895A3dba5442F959fA44994AF50");
const ERC20_AURA = addr("0xC0c293ce456fF0ED870ADd98a0828Dd4d2903DBF");
const ERC20_AURA_VL = addr("0x3Fa73f1E5d8A792C80F426fc8F84FBF7Ce9bBCAC"); // AuraLocker
const ERC20_AURA_BAL = addr("0x616e8BfA43F920657B3497DBf40D6b1A02D4608d");
const ERC20_BAL = addr("0xba100000625a3754423978a60c9317c58a424e3d");
const ERC20_BB_A_USD = addr("0xA13a9247ea42D743238089903570127DdA72fE44");
const ERC20_CVX_FRAX_3CRV = addr("0xbe0f6478e0e4894cfb14f32855603a083a57c7da");
// Tokens the treasury acquired before May 2022 and held past it: SPELL
// (Treasury V2 from 2021-09, then V3 and the DAO wallet, sold 2023-04), PRIME
// (on-chain symbol D2D; Treasury V2 since 2021-12, still held) and agEUR
// (on-chain symbol EURA; Treasury V3 from 2021-12, then the DAO wallet, sold
// 2023-05). Creation blocks from getCode.
const ERC20_SPELL = addr("0x090185f2135308BaD17527004364eBcC2D37e5F6");
const ERC20_SPELL_BLOCK = 12_454_535;
const ERC20_PRIME = addr("0x43D4A3cd90ddD2F8f4f693170C9c8098163502ad");
const ERC20_PRIME_BLOCK = 13_726_726;
const ERC20_AGEUR = addr("0x1a7e4e63778B4f12a199C062f3eFdD288afCBce8");
const ERC20_AGEUR_BLOCK = 13_473_069;
// Their price sources: the deepest venue over each holding window.
// SushiSwap SPELL-WETH (created 12,519,150) held 1.57B SPELL / 7,015 WETH at
// 14,000,000, far above the Uniswap V2/V3 SPELL pools. Balancer D2D-USDC 80/20
// (created 13,823,879) is the only PRIME pool with more than a few dollars;
// it held 3.34M PRIME / $351k USDC at 13,900,000 but only $213 of USDC at
// 26,277,686. agEUR prices from the Uniswap V3 agEUR-USDC pools, not EUR/USD,
// so the depeg after the Euler exploit shows in its mark (0.631 USDC in the
// 0.01% pool at 16,831,200, where EUR/USD read 1.074). The 0.05% pool was the
// deep one until 2022 and the 0.01% pool after; pricing takes the deeper.
const LP_SUSHI_SPELL_WETH = addr("0xb5De0C3753b6E1B4dBA616Db82767F17513E6d4E");
const LP_SUSHI_SPELL_WETH_BLOCK = 12_519_150;
const LP_BALANCER_POOL_D2D_USDC = bytes32(
  "0x27c9f71cc31464b906e0006d4fcbc8900f48f15f00020000000000000000010f",
);
const LP_BALANCER_D2D_USDC_BLOCK = 13_823_879;
const LP_UNISWAP_V3_AGEUR_USDC_005 = addr("0x7ED3F364668cd2b9449a8660974a26A092C64849");
const LP_UNISWAP_V3_AGEUR_USDC_005_BLOCK = 13_576_174; // getCode
const LP_UNISWAP_V3_AGEUR_USDC_001 = addr("0x735a26a57A0A0069dfABd41595A970faF5E1ee8b");
const LP_UNISWAP_V3_AGEUR_USDC_001_BLOCK = 14_615_707; // getCode
// Euler exploit (first exploit tx 0xc310a0af..., 2023-03-13 08:50:59 UTC).
// Angle had reserves in Euler and paused agEUR minting and burning.
const EULER_EXPLOIT_BLOCK = 16_817_996;
// Tokens legacy tracked (ERC20_TOKENS) that the Envio port dropped, mostly
// Olympus Pro fees in Treasury V2/V3. First held 2021-04 (SUSHI) to 2022-04
// (FPIS); sold 2023-01-25 to 2023-04-05, except CRV (under 1 CRV from
// 2023-09-20) and FDT (12,282 still in Treasury V2). Creation blocks from
// getCode.
const ERC20_ALCX = addr("0xdbdb4d16eda451d0503b854cf79d55697f90c8df");
const ERC20_ALCX_BLOCK = 11_937_199;
const ERC20_CRV = addr("0xd533a949740bb3306d119cc777fa900ba034cd52");
const ERC20_CRV_BLOCK = 10_647_806;
const ERC20_FDT = addr("0xed1480d12be41d92f36f5f7bdd88212e381a3677");
const ERC20_FDT_BLOCK = 13_542_271;
const ERC20_FOX = addr("0xc770eefad204b5180df6a14ee197d99d808ee52d");
const ERC20_FOX_BLOCK = 7_446_830;
const ERC20_FPIS = addr("0xc2544a32872a91f4a553b404c6950e89de901fdb");
const ERC20_FPIS_BLOCK = 14_482_720;
const ERC20_KP3R = addr("0x1ceb5cb57c4d4e2b2433641b95dd330a33185a44");
const ERC20_KP3R_BLOCK = 11_143_904;
const ERC20_SUSHI = addr("0x6b3595068778dd592e39a122f4f5a5cf09c90fe2");
const ERC20_SUSHI_BLOCK = 10_736_094;
const ERC20_SYN = addr("0x0f2d719407fdbeff09d87557abb7232601fd9f29");
const ERC20_SYN_BLOCK = 13_025_432;
const ERC20_THOR = addr("0xa5f2211b9b8170f694421f2046281775e8468044");
const ERC20_THOR_BLOCK = 13_456_700;
// Their price sources. Chainlink where a feed answers over the holding window:
// CRV/USD, FOX/USD (first answer 13,810,120), and ALCX, KP3R and SUSHI
// against ETH. Otherwise legacy's pool, except for SYN: legacy's SYN-FRAX pair
// was empty from 15,000,000, so SYN prices from SushiSwap SYN-WETH. FOX-ETH
// covers FOX before its feed. FDT has no market before the Balancer pool.
const CHAINLINK_FEED_CRV_USD = addr("0xCd627aA160A6fA45Eb793D19Ef54f5062F20f33f");
const CHAINLINK_FEED_FOX_USD = addr("0xccA02FFEFAcE21325befD6616cB4Ba5fCB047480");
const CHAINLINK_FEED_FOX_USD_BLOCK = 13_810_120;
const CHAINLINK_FEED_ALCX_ETH = addr("0x194a9AaF2e0b67c35915cD01101585A33Fe25CAa");
const CHAINLINK_FEED_KP3R_ETH = addr("0xe7015CCb7E5F788B8c1010FC22343473EaaC3741");
const CHAINLINK_FEED_SUSHI_ETH = addr("0xe572CeF69f43c2E488b33924AF04BDacE19079cf");
const LP_UNISWAP_V2_FOX_ETH = addr("0x470e8de2ebaef52014a47cb5e6af86884947f08c");
const LP_SUSHI_SYN_WETH = addr("0x4a86c01d67965f8cb3d0aaa2c655705e64097c31");
const LP_SUSHI_SYN_WETH_BLOCK = 13_116_399;
const LP_SUSHI_THOR_WETH = addr("0x3d3f13f2529ec3c84b2940155effbf9b39a8f3ec");
const LP_SUSHI_THOR_WETH_BLOCK = 13_547_236;
const LP_BALANCER_POOL_WETH_FDT = bytes32(
  "0x2d344a84bac123660b021eebe4eb6f12ba25fe8600020000000000000000018a",
);
const LP_BALANCER_WETH_FDT_BLOCK = 14_528_660;
const LP_UNISWAP_V3_FPIS_FRAX = addr("0x8fe536c7dc019455cce34746755c64bbe2aa163b");
const LP_UNISWAP_V3_FPIS_FRAX_BLOCK = 14_546_561;

// Price pools for the tokens above (legacy LIQUIDITY_POOL_TOKEN_LOOKUP).
const LP_UNISWAP_V3_FEI_USDC = addr("0xdf50fbde8180c8785842c8e316ebe06f542d3443");
const LP_UNISWAP_V2_ETH_WBTC = addr("0xceff51756c56ceffca006cd410b03ffc46dd3a58");
const LP_UNISWAP_V2_TRIBE_ETH = addr("0x7ce01885a13c652241ae02ea7369ee8d466802eb");
const LP_UNISWAP_V2_TOKE_ETH = addr("0xd4e7a6e2d03e4e48dfc27dd3f46df1c176647e38");
const LP_UNISWAP_V2_XSUSHI_ETH = addr("0x36e2fcccc59e5747ff63a03ea2e5c0c2c14911e7");
const LP_UNISWAP_V2_BOND_USDC = addr("0x6591c4bcd6d7a1eb4e537da8b78676c1576ba244");
const LP_UNISWAP_V2_CVX_ETH = addr("0x05767d9ef41dc40689678ffca0608878fb3de906");
const LP_BALANCER_POOL_AURA_WETH = bytes32(
  "0xc29562b045d80fd77c69bec09541f5c16fe20d9d000200000000000000000251",
);
const LP_BALANCER_POOL_BAL_WETH = bytes32(
  "0x5c6ee304399dbdb9c8ef030ab642b10820db8f56000200000000000000000014",
);
const LP_BALANCER_POOL_GRAVIAURA_AURABAL_WETH = bytes32(
  "0x0578292cb20a443ba1cde459c985ce14ca2bdee5000100000000000000000269",
);

// Start blocks are contract deployments (Blockscout creation txs) unless the
// legacy subgraph gated later. UST stops being valued after its collapse.
const ERC20_UST_BLOCK = 13_408_366; // legacy ERC20_UST_BLOCK
const ERC20_UST_LAST_ACTIVE_BLOCK = 14_730_000; // legacy ERC20_UST_BLOCK_DEATH
const ERC20_CVX_BLOCK = 12_460_000; // legacy ERC20_CVX_BLOCK
const ERC20_CVX_VL_BLOCK = 14_320_609;
const ERC20_CVX_VL_V1_BLOCK = 13_153_663; // getCode
const ERC20_AURA_BLOCK = 14_932_168;
const ERC20_AURA_VL_BLOCK = 14_932_220;
const ERC20_AURA_BAL_BLOCK = 14_932_194;
const ERC20_BB_A_USD_BLOCK = 15_489_162;
const LP_UNISWAP_V3_FEI_USDC_BLOCK = 13_754_443;
const LP_UNISWAP_V2_TRIBE_ETH_BLOCK = 12_168_590;
const LP_UNISWAP_V2_TOKE_ETH_BLOCK = 12_976_921;
const LP_UNISWAP_V2_CVX_ETH_BLOCK = 12_451_311;
const LP_BALANCER_AURA_WETH_BLOCK = 14_967_724;
const LP_BALANCER_BAL_WETH_BLOCK = 12_369_384;
const LP_BALANCER_GRAVIAURA_AURABAL_WETH_BLOCK = 15_007_813;
const ERC20_BTRFLY_V1 = addr("0xc0d4ceb216b3ba9c3701b291766fdcba977cec3a");
const ERC20_BTRFLY_V1_STAKED = addr("0xCC94Faf235cC5D3Bf4bEd3a30db5984306c86aBC"); // xBTRFLY
const ERC20_BTRFLY_V2 = addr("0xc55126051b22ebb829d00368f4b12bde432de5da");
const ERC20_BTRFLY_V2_RL = addr("0x742B70151cd3Bc7ab598aAFF1d54B90c3ebC6027"); // rlBTRFLY
// cvxCRV — Convex's liquid wrapper of staked CRV. Held by Convex vlCVX
// Allocator as a reward-accrual token; priced via the UniswapV2 cvxCRV-ETH
// pool (recurses to ETH/USD via Chainlink). Standard ERC20 — `_mint`
// emits Transfer, so the event-driven ledger works.
const ERC20_CVX_CRV = addr("0x62b9c7356a2dc64a1969e19c23e4f579f9810aa7");
const LP_UNISWAP_V2_CVX_CRV_ETH = addr("0x4b893b0e9c2fe8bf5d531d0c9c603b1483b4ce30");

const NATIVE_ETH = "0x0000000000000000000000000000000000000000";

// ---- Chainlink feeds (per inventory section 4.1). ----

const CHAINLINK_FEED_DAI_USD = addr("0xaed0c38402a5d19df6e4c03f4e2dced6e29c1ee9");
const CHAINLINK_FEED_FRAX_USD = addr("0xb9e1e3a9feff48998e45fa90847ed4d467e8bcfd");
const CHAINLINK_FEED_LUSD_USD = addr("0x3D7aE7E594f2f2091Ad8798313450130d0Aba3a0");
const CHAINLINK_FEED_USDC_USD = addr("0x8fffffd4afb6115b954bd326cbe7b4ba576818f6");
const CHAINLINK_FEED_USDT_USD = addr("0x3e7d1eab13ad0104d2750b8863b489d65364e32d");
const CHAINLINK_FEED_USDE_USD = addr("0xa569d910839Ae8865Da8F8e70FfFb0cBA869F961");
const CHAINLINK_FEED_ETH_USD = addr("0x5f4ec3df9cbd43714fe2740f5e3616155c5b8419");

// ---- Pricing pools (per inventory section 5). ----

// Curve POL pools (per inventory §5).
const LP_CURVE_OHM_ETH = addr("0x6ec38b3228251a0C5D491Faf66858e2E23d7728B");
const LP_CURVE_OHM_FRAXBP = addr("0xFc1e8bf3E81383Ef07Be24c3FD146745719DE48D");
const LP_CURVE_FRAX_USDC_POOL = addr("0xDcEF968d416a41Cdac0ED8702fAC8128A64241A2");
// FraxBP LP token (separate from the pool address per Curve V2 lp_token()).
const LP_CURVE_FRAX_USDC_LP = addr("0x3175Df0976dFA876431C2E9eE6Bc45b65d3473CC");
// OHM-ETH and OHM-FraxBP LP tokens are separate from their pools (pool.token()).
const LP_CURVE_OHM_ETH_TOKEN = addr("0x3660bd168494d61ffdac21e403d0f6356cf90fd7");
const LP_CURVE_OHM_FRAXBP_TOKEN = addr("0x5271045F7B73c17825A7A7aee6917eE46b0B7520");

// Curve OHM-ETH holds WETH as coin 1 (pool.coins(1)). FraxBP coins are FRAX
// and USDC. Coin order per Curve registry.
const CURVE_OHM_ETH_COINS = [ERC20_OHM_V2, ERC20_WETH];
const CURVE_OHM_FRAXBP_COINS = [ERC20_OHM_V2, LP_CURVE_FRAX_USDC_LP];
const CURVE_FRAX_USDC_COINS = [ERC20_FRAX, ERC20_USDC];

// FraxSwap pools (per inventory §5).
const LP_FRAXSWAP_V1_OHM_FRAX = addr("0x38633ed142bcc8128b45ab04a2e4a6e53774699f");
const LP_FRAXSWAP_V2_OHM_FRAX = addr("0x5769071665eb8Db80e7e9226F92336Bb2897DCFA");

// Convex BaseRewardPool wrappers — 1:1 ERC20 wrappers of staked Curve LP
// tokens. Pricing recurses through the `remap` handlers below back to the
// underlying Curve LP pool. Per inventory §5.
const CONVEX_REWARD_OHM_ETH = addr("0xd683C7051a28fA150EB3F4BD92263865D4a67778"); // wraps Curve OHM-ETH LP
const CONVEX_REWARD_OHM_FRAXBP = addr("0x27A8c58e3DE84280826d615D80ddb33930383fE9"); // wraps Curve OHM-FraxBP LP
const CONVEX_REWARD_FRAX_USDC = addr("0x7e880867363A7e321f5d260Cade2B0Bb2F717B02"); // wraps Curve FRAX-USDC LP

// Balancer V2 Vault.
const BALANCER_VAULT = addr("0xba12222222228d8ba445958a75a0704d566bf2c8");

// Balancer pools + BPTs (per inventory §5). For Balancer V2 weighted pools,
// the first 20 bytes of poolId == the BPT address.
const LP_BALANCER_POOL_OHM_WETH = bytes32(
  "0xd1ec5e215e8148d76f4460e4097fd3d5ae0a35580002000000000000000003d3",
);
const LP_BALANCER_POOL_OHM_DAI = bytes32(
  "0x76fcf0e8c7ff37a47a799fa2cd4c13cde0d981c90002000000000000000003d2",
);
const LP_BALANCER_POOL_OHM_DAI_WETH = bytes32(
  "0xc45d42f801105e861e86658648e3678ad7aa70f900010000000000000000011e",
);
const LP_BALANCER_POOL_OHM_WSTETH = bytes32(
  "0xd4f79ca0ac83192693bce4699d0c10c66aa6cf0f00020000000000000000047e",
);
const BPT_OHM_WETH = addr("0xd1ec5e215e8148d76f4460e4097fd3d5ae0a3558");
const BPT_OHM_DAI = addr("0x76fcf0e8c7ff37a47a799fa2cd4c13cde0d981c9");
const BPT_OHM_DAI_WETH = addr("0xc45d42f801105e861e86658648e3678ad7aa70f9");
const BPT_OHM_WSTETH = addr("0xd4f79ca0ac83192693bce4699d0c10c66aa6cf0f");

// Aura vault wrappers (per inventory §5 "Aura Staking Contracts"). 1:1 ERC20
// wrappers of the underlying BPT — priced via `remap` to the BPT.
const AURA_VAULT_OHM_WETH = addr("0x978653c02f2fbbdfd67cbc7f45c42262f213e0b5");
const AURA_VAULT_OHM_DAI = addr("0xB9D6ED734Ccbdd0b9CadFED712Cf8AC6D0917EcD");
const AURA_VAULT_OHM_DAI_WETH = addr("0xF01e29461f1FCEdD82f5258Da006295E23b4Fab3");
const AURA_VAULT_OHM_WSTETH = addr("0x636024f9ddef77e625161b2ccf3a2adfbfad3615");

const LP_UNISWAP_V3_WETH_OHM = addr("0x88051b0eea095007d3bef21ab287be961f3d8598");
const LP_UNISWAP_V3_WETH_OHM_ONE_PERCENT = addr("0x584eC2562b937C4AC0452184D8d83346382B5D3a");
const LP_UNISWAP_V3_OHM_SUSDS = addr("0x0858e2B0F9D75f7300B38D64482aC2C8DF06a755");
const LP_UNISWAP_V3_WETH_WSTETH = addr("0x109830a1aaad605bbf02a9dfa7b0b92ec2fb7daa");
const LP_UNISWAP_V3_WEETH_WETH = addr("0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93");
const LP_UNISWAP_V3_FXS_ETH = addr("0xcd8286b48936cdac20518247dbd310ab681a9fbf");
const LP_UNISWAP_V3_LDO_WETH = addr("0xa3f558aebaecaf0e11ca4b2199cc5ed341edfd74");
const LP_UNISWAP_V3_LQTY_WETH = addr("0xd1d5a4c0ea98971894772dcd6d2f1dc71083c44e");
const LP_UNISWAP_V3_WETH_BTRFLY_V1 = addr("0xdf9ab3c649005ebfdf682d2302ca1f673e0d37a2");
const LP_UNISWAP_V3_WETH_BTRFLY_V2 = addr("0x3e6e23198679419cd73bb6376518dcc5168c8260");

// Curve / FraxSwap pool deployment blocks. These pools' POL contributions
// only start at the listed blocks; before that the effect's revert handling
// makes the contribution zero anyway, but startBlock keeps the indexer
// from doing useless RPC calls.
const LP_CURVE_OHM_ETH_BLOCK = 14_490_000; // ~2022-03-22
const LP_CURVE_OHM_FRAXBP_BLOCK = 15_300_000; // ~2022-08-15
const LP_CURVE_FRAX_USDC_BLOCK = 14_950_000; // ~2022-05-28
const LP_FRAXSWAP_V1_OHM_FRAX_BLOCK = 14_490_000;
const LP_FRAXSWAP_V2_OHM_FRAX_BLOCK = 15_395_619; // pair deployment, 2022-08-23
// UniV3 pool creation blocks (getCode). Before them the pools have no state.
const LP_UNISWAP_V3_WETH_WSTETH_BLOCK = 15_384_250;
const LP_UNISWAP_V3_WETH_BTRFLY_V1_BLOCK = 13_826_232;

// Balancer + Aura deployment blocks (approximate; effect reverts before
// the actual creation gracefully zero out).
const LP_BALANCER_OHM_WETH_BLOCK = 15_650_000;
const LP_BALANCER_OHM_DAI_BLOCK = 15_650_000;
const LP_BALANCER_OHM_DAI_WETH_BLOCK = 14_790_000;
const LP_BALANCER_OHM_WSTETH_BLOCK = 16_800_000;

// ---- Block windows (per inventory section 2.1). ----

const ETHEREUM_START_BLOCK = 12_000_000; // 2021-03-08, before OHM V1 (12,084,967).
// OHM V1 creation (getCode binary search), 2021-03-21 22:48 UTC.
const ERC20_OHM_V1_BLOCK = 12_084_967;
// OHM V2 deployment. Its supply stays 0 until the first mint below.
const ERC20_OHM_V2_BLOCK = 13_782_589;
// First OHM V2 mint, to the migrator in its migrateContracts tx
// (0x418b240a…5019), 2021-12-14 19:10 UTC. OHM supply switches from V1 to V2
// here: from the V2 deployment to this block, V2 supply was 0 while V1 kept
// circulating.
const ERC20_OHM_V2_FIRST_MINT_BLOCK = 13_805_112;
// sOHM V3 deployment (per inventory-ethereum.md §2.1). LogRebase from sOHM V3
// feeds OhmIndexState; gOHM pricing becomes available once the first rebase
// after this block is observed.
const ERC20_SOHM_V3_BLOCK = 13_806_000;
const ERC20_SDAI_BLOCK = 17_675_440;
// Verified Ethereum contract creation blocks; pool deployment is later than ENA.
// First treasury sENA acquisition; ENA is its underlying pricing asset.
const ERC20_ENA_BLOCK = 25_042_334;
const ERC20_SENA_BLOCK = 25_042_334;
const LP_UNISWAP_V3_ENA_WETH_BLOCK = 25_042_334;
const ERC20_SUSDE_BLOCK = 20_265_440;
const ERC20_SUSDS_BLOCK = 20_722_900;
const ERC20_GAUNTLET_SUSDS_VAULT_BLOCK = 21_924_854;
const ERC20_USDE_BLOCK = 20_289_094;
const ERC20_WEETH_BLOCK = 18_961_223;
const NATIVE_ETH_BLOCK = 21_810_000;
const ERC20_FXS_BLOCK = 11_465_584;
const ERC20_FXS_VE_BLOCK = 13_833_298;
// cvxCRV token + cvxCRV-ETH UniV2 pool deployment blocks (eth_getCode
// binary search).
const ERC20_CVX_CRV_BLOCK = 12_451_018;
const LP_UNISWAP_V2_CVX_CRV_ETH_BLOCK = 12_496_006;
// Olympus's Aave V3 position deployment block on Ethereum (per
// inventory-ethereum.md §2 + §5: aEthUSDe, varDebtEth USDC/USDT, aEthSUSDe).
// Also the graft block on the legacy subgraph; matches when the treasury first
// took an Aave V3 position. Indexing earlier yields no Transfers to/from
// treasury wallets so it's pure waste.
const ERC20_AAVE_V3_BLOCK = 24_707_147;

const PROTOCOL_ADDRESSES = WALLET_ADDRESSES;

const names: Record<string, string> = {
  // Treasury / protocol wallets — names mirror legacy
  // subgraphs/ethereum/src/utils/Constants.ts CONTRACT_NAME_MAP so consumers
  // (parity diffs, dashboards, frontend tables) see the same source labels.
  [AAVE_ALLOCATOR]: "Aave Allocator V1",
  [AAVE_ALLOCATOR_V2]: "Aave Allocator V2",
  [BONDS_DEPOSIT]: "Bond Depository",
  [BONDS_INVERSE_DEPOSIT]: "Bond (Inverse) Depository",
  [BUYBACK_MS]: "Buyback MS",
  [CONVEX_CVX_VL_ALLOCATOR]: "Convex vlCVX Allocator",
  [COOLER_LOANS_CLEARINGHOUSE_V1]: "Cooler Loans Clearinghouse V1",
  [COOLER_LOANS_CLEARINGHOUSE_V1_1]: "Cooler Loans Clearinghouse V1.1",
  [COOLER_LOANS_CLEARINGHOUSE_V2]: "Cooler Loans Clearinghouse V2",
  [COOLER_LOANS_V2_MONOCOOLER]: "Cooler Loans V2 MonoCooler",
  [DAO_WALLET]: "Treasury MS (Formerly DAO Wallet)",
  [RARI_ALLOCATOR]: "Rari Allocator",
  [TREASURY_ADDRESS_V2]: "Treasury Wallet V2",
  [TREASURY_ADDRESS_V3]: "Treasury Wallet V3",
  [TRSRY]: "Bophades Treasury",
  [MAKER_DSR_ALLOCATOR]: "Maker DSR Allocator",
  [MAKER_DSR_ALLOCATOR_PROXY]: "Maker DSR Allocator Proxy",
  [VEFXS_ALLOCATOR]: "VeFXS Allocator",
  [LUSD_ALLOCATOR]: "LUSD Allocator",
  [CONVEX_ALLOCATOR1]: "Convex Allocator 1",
  [CONVEX_ALLOCATOR2]: "Convex Allocator 2",
  [CONVEX_ALLOCATOR3]: "Convex Allocator 3",
  [CONVEX_CVX_ALLOCATOR]: "Convex Allocator",
  [AURA_ALLOCATOR]: "AURA Allocator",
  [AURA_ALLOCATOR_V2]: "AURA Allocator V2",
  [DAO_WORKING_CAPITAL]: "DAO Working Capital",
  [MYSO_LENDING]: "Myso Finance",
  [VENDOR_LENDING]: "Vendor Finance",
  [OLYMPUS_INCUR_DEBT]: "IncurDebt",
  [OLYMPUS_ASSOCIATION]: "Olympus Association",
  [ONSEN_ALLOCATOR]: "Onsen Allocator",
  [OHM_V1_STAKING_DISTRIBUTOR]: "Staking Distributor V1",
  [OHM_V1_STAKING_DISTRIBUTOR_2]: "Staking Distributor V1 (2)",
  [OHM_V1_SLP_BOND]: "OHM-DAI SLP Bond V1",
  [OHM_V1_SLP_BOND_2]: "OHM-DAI SLP Bond V1 (2)",
  [OHM_V1_AOHM_MIGRATION]: "aOHM Migration",
  [OHM_V1_UNCONFIRMED_EXCLUSION]: "Circulating Supply Exclusion 0x39Ba",
  [SILO_LENDING]: "Silo Router",
  [EULER_LENDING]: "Euler Protocol",
  [TREASURY_ADDRESS_V1]: "Treasury Wallet V1",
  [OTC_ESCROW]: "OTC Escrow",
  [CONVEX_STAKING_PROXY_FRAXBP]: "Convex Staking Proxy - FraxBP",
  [CONVEX_STAKING_PROXY_OHM_FRAXBP]: "Convex Staking Proxy - OHM-FraxBP",
  [BOND_MANAGER]: "Bond Manager",
  [BOND_FIXED_EXPIRY_TELLER]: "Bond Fixed Expiry Teller",
  [MIGRATION_CONTRACT]: "Migration Contract",
  [BOND_CALLBACK]: "Bond Callback",
  // Tokens and pools
  [CONVEX_REWARD_OHM_ETH]: "Convex Staked Curve OHM-ETH",
  [CONVEX_REWARD_OHM_FRAXBP]: "Convex Staked Curve OHM-FraxBP",
  [CONVEX_REWARD_FRAX_USDC]: "Convex Staked Curve FRAX-USDC",
  [BPT_OHM_WETH]: "Balancer OHM-WETH BPT",
  [BPT_OHM_DAI]: "Balancer OHM-DAI BPT",
  [BPT_OHM_DAI_WETH]: "Balancer OHM-DAI-WETH BPT",
  [BPT_OHM_WSTETH]: "Balancer OHM-wstETH BPT",
  [AURA_VAULT_OHM_WETH]: "Aura Staked OHM-WETH",
  [AURA_VAULT_OHM_DAI]: "Aura Staked OHM-DAI",
  [AURA_VAULT_OHM_DAI_WETH]: "Aura Staked OHM-DAI-WETH",
  [AURA_VAULT_OHM_WSTETH]: "Aura Staked OHM-wstETH",
  [LP_CURVE_OHM_ETH]: "Curve OHM-ETH",
  [LP_CURVE_OHM_FRAXBP]: "Curve OHM-FraxBP",
  [LP_CURVE_FRAX_USDC_LP]: "Curve FRAX-USDC",
  [LP_FRAXSWAP_V1_OHM_FRAX]: "FraxSwap V1 OHM-FRAX",
  [LP_FRAXSWAP_V2_OHM_FRAX]: "FraxSwap V2 OHM-FRAX",
  [ERC20_SDAI]: "Savings DAI",
  [ERC20_ENA]: "Ethena",
  [ERC20_SENA]: "Staked ENA",
  [ERC20_SUSDE]: "Staked USDe",
  [ERC20_SUSDS]: "Savings USDS",
  [ERC20_GAUNTLET_SUSDS_VAULT]: "Gauntlet sUSDS Vault",
  [ERC20_ADAI]: "Aave DAI",
  [ERC20_AETH_USDE]: "Aave Ethereum USDe",
  [ERC20_AETH_SUSDE]: "Aave Ethereum sUSDe",
  [ERC20_VAR_DEBT_ETH_USDC]: "Aave Ethereum Variable Debt USDC",
  [ERC20_VAR_DEBT_ETH_USDT]: "Aave Ethereum Variable Debt USDT",
  [ERC20_BTRFLY_V1]: "BTRFLY",
  [ERC20_BTRFLY_V1_STAKED]: "Staked BTRFLY",
  [ERC20_BTRFLY_V2]: "BTRFLY V2",
  [ERC20_BTRFLY_V2_RL]: "Revenue-Locked BTRFLY",
  [ERC20_DAI]: "DAI",
  [ERC20_FEI]: "FEI",
  [ERC20_UST]: "UST",
  [ERC20_WBTC]: "wBTC",
  [ERC20_TRIBE]: "TRIBE",
  [ERC20_TOKE]: "TOKE",
  [ERC20_XSUSHI]: "SUSHI - Staked",
  [ERC20_BOND]: "BarnBridge Governance",
  [ERC20_CVX]: "Convex",
  [ERC20_CVX_VL]: "Convex - Vote-Locked",
  [ERC20_CVX_VL_V1]: "Convex - Vote-Locked",
  [ERC20_AURA]: "Aura Finance",
  [ERC20_AURA_VL]: "Aura Finance - Vote-Locked",
  [ERC20_AURA_BAL]: "auraBAL",
  [ERC20_BAL]: "Balancer",
  [ERC20_BB_A_USD]: "Balancer Aave Boosted StablePool",
  [ERC20_CVX_FRAX_3CRV]: "Curve FRAX3Pool",
  [ERC20_SPELL]: "Spell Token",
  [ERC20_PRIME]: "PrimeDAO",
  [ERC20_AGEUR]: "agEUR",
  [ERC20_ALCX]: "Alchemix",
  [ERC20_CRV]: "Curve",
  [ERC20_FDT]: "FDT",
  [ERC20_FOX]: "FOX",
  [ERC20_FPIS]: "FPIS",
  [ERC20_KP3R]: "KP3R",
  [ERC20_SUSHI]: "SushiSwap",
  [ERC20_SYN]: "SYN",
  [ERC20_THOR]: "THOR",
  [ERC20_CVX_CRV]: "Curve - Convex CRV Reward Pool",
  [ERC20_FRAX]: "FRAX",
  [ERC20_FXS]: "Frax Share",
  [ERC20_FXS_VE]: "FXS - Staked",
  [LP_UNISWAP_V2_CVX_CRV_ETH]: "Uniswap V2 cvxCRV-ETH Liquidity Pool",
  [ERC20_GOHM]: "Governance OHM",
  [ERC20_SOHM_V3]: "Staked OHM V3",
  [ERC20_SOHM_V2]: "Staked OHM V2",
  [ERC20_LDO]: "Lido DAO",
  [ERC20_LQTY]: "Liquity",
  [ERC20_LUSD]: "Liquity USD",
  [ERC20_OHM_V1]: "OHM V1",
  [ERC20_OHM_V2]: "OHM",
  [ERC20_USDC]: "USDC",
  [ERC20_USDE]: "USDe",
  [ERC20_USDS]: "USDS",
  [ERC20_USDT]: "USDT",
  [ERC20_WEETH]: "Wrapped eETH",
  [NATIVE_ETH]: "ETH",
  [ERC20_WETH]: "Wrapped ETH",
  [ERC20_WSTETH]: "Wrapped staked ETH",
  [LP_UNISWAP_V3_FXS_ETH]: "UniswapV3 FXS-ETH",
  [LP_UNISWAP_V3_LDO_WETH]: "UniswapV3 LDO-WETH",
  [LP_UNISWAP_V3_LQTY_WETH]: "UniswapV3 LQTY-WETH",
  [LP_UNISWAP_V3_WEETH_WETH]: "UniswapV3 weETH-WETH",
  [LP_UNISWAP_V3_WETH_BTRFLY_V1]: "UniswapV3 WETH-BTRFLY V1",
  [LP_UNISWAP_V3_WETH_BTRFLY_V2]: "UniswapV3 WETH-BTRFLY V2",
  [LP_UNISWAP_V3_WETH_OHM]: "UniswapV3 0.3% WETH-OHM",
  [LP_UNISWAP_V3_WETH_OHM_ONE_PERCENT]: "UniswapV3 1% WETH-OHM",
  [LP_UNISWAP_V3_OHM_SUSDS]: "UniswapV3 OHM-sUSDS",
  [LP_UNISWAP_V3_WETH_WSTETH]: "UniswapV3 WETH-wstETH",
};

const abbreviations: Record<string, string> = {
  [CONVEX_REWARD_OHM_ETH]: "cvxCurveOhmEth",
  [CONVEX_REWARD_OHM_FRAXBP]: "cvxCurveOhmFraxBp",
  [CONVEX_REWARD_FRAX_USDC]: "cvxFraxUsdc",
  [AURA_VAULT_OHM_WETH]: "auraOhmWeth",
  [AURA_VAULT_OHM_DAI]: "auraOhmDai",
  [AURA_VAULT_OHM_DAI_WETH]: "auraOhmDaiWeth",
  [AURA_VAULT_OHM_WSTETH]: "auraOhmWsteth",
  [ERC20_SDAI]: "sDAI",
  [ERC20_ENA]: "ENA",
  [ERC20_SENA]: "sENA",
  [ERC20_SUSDE]: "sUSDe",
  [ERC20_SUSDS]: "sUSDS",
  [ERC20_GAUNTLET_SUSDS_VAULT]: "gtSUSDS",
  [ERC20_ADAI]: "aDAI",
  [ERC20_AETH_USDE]: "aEthUSDe",
  [ERC20_AETH_SUSDE]: "aEthsUSDe",
  [ERC20_VAR_DEBT_ETH_USDC]: "variableDebtEthUSDC",
  [ERC20_VAR_DEBT_ETH_USDT]: "variableDebtEthUSDT",
  [ERC20_BTRFLY_V1]: "BTRFLY",
  [ERC20_BTRFLY_V1_STAKED]: "xBTRFLY",
  [ERC20_BTRFLY_V2]: "BTRFLY",
  [ERC20_BTRFLY_V2_RL]: "rlBTRFLY",
  [ERC20_CVX_CRV]: "cvxCRV",
  [ERC20_FXS]: "FXS",
  [ERC20_FXS_VE]: "veFXS",
  [ERC20_GOHM]: "gOHM",
  [ERC20_SOHM_V3]: "sOHM",
  [ERC20_SOHM_V2]: "sOHM",
  [ERC20_LDO]: "LDO",
  [ERC20_LQTY]: "LQTY",
  [ERC20_OHM_V1]: "OHM V1",
  [ERC20_OHM_V2]: "OHM",
  [ERC20_USDE]: "USDe",
  [ERC20_USDS]: "USDS",
  [ERC20_WEETH]: "weETH",
  [NATIVE_ETH]: "ETH",
  [ERC20_WETH]: "wETH",
  [ERC20_WSTETH]: "wstETH",
  [ERC20_XSUSHI]: "xSUSHI",
  [ERC20_BOND]: "BOND",
  [ERC20_CVX]: "CVX",
  [ERC20_CVX_VL]: "vlCVX",
  [ERC20_CVX_VL_V1]: "vlCVX V1",
  [ERC20_AURA]: "AURA",
  [ERC20_AURA_VL]: "vlAURA",
  [ERC20_BAL]: "BAL",
  [ERC20_BB_A_USD]: "bb-a-USD",
  [ERC20_CVX_FRAX_3CRV]: "cvxFRAX3CRV",
  [ERC20_SPELL]: "SPELL",
  [ERC20_PRIME]: "D2D",
  [ERC20_ALCX]: "ALCX",
  [ERC20_CRV]: "CRV",
  [ERC20_FDT]: "FDT",
  [ERC20_FOX]: "FOX",
  [ERC20_FPIS]: "FPIS",
  [ERC20_KP3R]: "KP3R",
  [ERC20_SUSHI]: "SUSHI",
  [ERC20_SYN]: "SYN",
  [ERC20_THOR]: "THOR",
};

// OHM gets priced via the WETH-OHM UniV3 pool, which recurses through WETH
// (Chainlink). Phase 4 follow-up wires the legacy "largest non-OHM reserves"
// dynamic OHM price selection across multiple pools (OHM-DAI V2 SLP, OHM-DAI
// Balancer, etc.).
const univ3WethOhm: LiquidityHandler = {
  kind: "univ3",
  tokens: [ERC20_OHM_V2, ERC20_WETH],
  id: LP_UNISWAP_V3_WETH_OHM,
  fee: 3000,
  startBlock: ERC20_OHM_V2_BLOCK,
};

// Treasury concentrated WETH-OHM position in the 1% fee-tier pool. This is
// intentionally an owned-liquidity handler only: the smaller pool is POL but
// should not become an OHM oracle candidate.
const univ3WethOhmOnePercent: LiquidityHandler = {
  kind: "univ3",
  tokens: [ERC20_OHM_V2, ERC20_WETH],
  id: LP_UNISWAP_V3_WETH_OHM_ONE_PERCENT,
  fee: 10000,
  startBlock: 25_000_000,
};

// OHM-sUSDS UniV3 pool (per inventory-ethereum.md §6). Treasury holds NFT
// positions in this pool, so it counts as POL — pushUniv3NftPol matches the
// pool by token pair against this list. Pool deployment block from on-chain
// eth_getCode binary search.
const LP_UNISWAP_V3_OHM_SUSDS_BLOCK = 21_309_466;
const univ3OhmSusds: LiquidityHandler = {
  kind: "univ3",
  tokens: [ERC20_OHM_V2, ERC20_SUSDS],
  id: LP_UNISWAP_V3_OHM_SUSDS,
  fee: 3000,
  startBlock: LP_UNISWAP_V3_OHM_SUSDS_BLOCK,
};

const ownedLiquidityHandlers: LiquidityHandler[] = [
  univ3WethOhm,
  univ3WethOhmOnePercent,
  univ3OhmSusds,
];

// Cooler Loans clearinghouses. Each clearinghouse's principal receivable is
// added to the snapshot as a DAI / USDS TokenRecord priced via the
// corresponding Chainlink feed. The underlying RPC call gracefully returns
// null on revert (pre-deploy), so a start block that's too early is harmless.
// One that's too late silently drops live loans: V1 and V1.1 were deployed in
// Sep 2023 but previously started at Nov / Dec 2023 blocks, which hid up to
// ~$84M of receivables. V1 and V1.1 now start at their deployment blocks
// (creation txs 0xb37655b7…fd38 and the V1.1 Clearinghouse creation tx).
const COOLER_LOANS_V1_BLOCK = 18_185_779;
const COOLER_LOANS_V1_1_BLOCK = 18_234_505;
const COOLER_LOANS_V2_BLOCK = 19_620_000;
const COOLER_LOANS_V2_MONOCOOLER_BLOCK = 22_423_121;

const coolerClearinghouses: CoolerClearinghouse[] = [
  {
    address: COOLER_LOANS_CLEARINGHOUSE_V1,
    kind: "clearinghouse",
    name: "Cooler Loans Clearinghouse V1",
    receivableToken: ERC20_DAI,
    startBlock: COOLER_LOANS_V1_BLOCK,
  },
  {
    address: COOLER_LOANS_CLEARINGHOUSE_V1_1,
    kind: "clearinghouse",
    name: "Cooler Loans Clearinghouse V1.1",
    receivableToken: ERC20_DAI,
    startBlock: COOLER_LOANS_V1_1_BLOCK,
  },
  {
    address: COOLER_LOANS_CLEARINGHOUSE_V2,
    kind: "clearinghouse",
    name: "Cooler Loans Clearinghouse V2",
    receivableToken: ERC20_DAI,
    startBlock: COOLER_LOANS_V2_BLOCK,
  },
  {
    address: COOLER_LOANS_V2_MONOCOOLER,
    kind: "monocooler",
    name: "Cooler Loans V2 MonoCooler",
    receivableToken: ERC20_USDS,
    // Per Phase 1 decision #5: MonoCooler debt is USDS-denominated but legacy
    // prices it via the DAI Chainlink rate. Preserve the exact behavior for
    // parity; flag for review in the Phase 6 changelog.
    priceToken: ERC20_DAI,
    startBlock: COOLER_LOANS_V2_MONOCOOLER_BLOCK,
  },
];

// Maker DSR. From Feb 2023 until the move into sDAI in Jan 2024 most treasury
// DAI sat in the DSR through the DSR Allocator's DSProxy (above $160M in Sep
// 2023). Without this read that whole position drops out of market value and
// liquid backing. Start block is the DSR Allocator + DSProxy deployment
// (tx 0x6e1bd99394992774a90d92e171992ad3502d2d00b68e559e055365220109a5d5).
const MAKER_DSR_POT = addr("0x197E90f9FAD81970bA7976f33CbD77088E5D7cf7");
const MAKER_DSR_START_BLOCK = 16_221_318;

const LP_SUSHI_OHM_DAI = addr("0x055475920a8c93cffb64d039a8205f7acc7722d3");
const LP_SUSHI_OHM_ETH = addr("0x69b81152c5a8d35a67b32a4d3772795d96cae4da");
const LP_SUSHI_OHM_DAI_BLOCK = 13_826_593;
const LP_SUSHI_OHM_ETH_BLOCK = 13_805_112;
// SushiSwap OHM V2 pairs. The deepest OHM pools through 2022, so legacy's
// OHM price came from here (getBaseOhmUsdRate picks the largest non-OHM
// reserves); they also value the treasury's SushiSwap POL.
const sushiOhmDai: LiquidityHandler = {
  kind: "univ2",
  tokens: [ERC20_OHM_V2, ERC20_DAI],
  id: LP_SUSHI_OHM_DAI,
  startBlock: LP_SUSHI_OHM_DAI_BLOCK,
};
const sushiOhmEth: LiquidityHandler = {
  kind: "univ2",
  tokens: [ERC20_OHM_V2, ERC20_WETH],
  id: LP_SUSHI_OHM_ETH,
  startBlock: LP_SUSHI_OHM_ETH_BLOCK,
};

// OHM V1 pairs, the OHM price sources before the v2 launch (legacy
// PAIR_UNISWAP_V2_OHM_*). Creation blocks from getCode. The router takes the
// deepest, which is SushiSwap OHM-DAI. Uni OHM-FRAX V1 is only a POL pricing
// handler, not an OHM price source: FRAX had no Chainlink feed before
// 12,974,035, and as a price source the pair would price FRAX off OHM.
const LP_SUSHI_OHM_DAI_V1 = addr("0x34d7d7Aaf50AD4944B70B320aCB24C95fa2def7c");
const LP_SUSHI_OHM_ETH_V1 = addr("0xfffae4a0f4ac251f4705717cd24cadccc9f33e06");
const LP_SUSHI_OHM_LUSD_V1 = addr("0xfdf12d1f85b5082877a6e070524f50f6c84faa6b");
const sushiOhmDaiV1: LiquidityHandler = {
  kind: "univ2",
  tokens: [ERC20_OHM_V1, ERC20_DAI],
  id: LP_SUSHI_OHM_DAI_V1,
  startBlock: 12_092_097,
};
const sushiOhmEthV1: LiquidityHandler = {
  kind: "univ2",
  tokens: [ERC20_OHM_V1, ERC20_WETH],
  id: LP_SUSHI_OHM_ETH_V1,
  startBlock: 12_310_798,
};
const sushiOhmLusdV1: LiquidityHandler = {
  kind: "univ2",
  tokens: [ERC20_OHM_V1, ERC20_LUSD],
  id: LP_SUSHI_OHM_LUSD_V1,
  startBlock: 13_327_921,
};

const liquidityHandlers: LiquidityHandler[] = [
  // Chainlink feeds (highest priority via CHAINLINK_PRIORITY = 10^30).
  // aDAI / aEthUSDe / varDebtEthUSDT / varDebtEthUSDC piggyback the same
  // feeds as their underlyings — one feed serves many tokens via the
  // handler's `tokens` array.
  {
    kind: "chainlink",
    tokens: [ERC20_DAI, ERC20_ADAI],
    id: CHAINLINK_FEED_DAI_USD,
    decimals: 8,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_FRAX],
    id: CHAINLINK_FEED_FRAX_USD,
    decimals: 8,
    // Proxy deployment block (verified via eth_getCode binary search).
    // Before this block the contract doesn't exist and `latestAnswer()`
    // reverts; the try/catch in the effect handles it, but skipping the call
    // entirely avoids ~63s of retryRpc backoff per pre-deployment snapshot.
    startBlock: 12_974_035,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_LUSD],
    id: CHAINLINK_FEED_LUSD_USD,
    decimals: 8,
    startBlock: 13_038_711,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_USDC, ERC20_VAR_DEBT_ETH_USDC],
    id: CHAINLINK_FEED_USDC_USD,
    decimals: 8,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_USDT, ERC20_VAR_DEBT_ETH_USDT],
    id: CHAINLINK_FEED_USDT_USD,
    decimals: 8,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_USDE, ERC20_AETH_USDE],
    id: CHAINLINK_FEED_USDE_USD,
    decimals: 8,
    startBlock: ERC20_USDE_BLOCK,
  },
  // USDS uses the DAI feed (no USDS feed exists). Per inventory section 2.2.
  {
    kind: "chainlink",
    tokens: [ERC20_USDS],
    id: CHAINLINK_FEED_DAI_USD,
    decimals: 8,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_WETH],
    id: CHAINLINK_FEED_ETH_USD,
    decimals: 8,
    startBlock: ETHEREUM_START_BLOCK,
  },
  // Stable fallback for stables that may have Chainlink seeding lag.
  {
    kind: "stable",
    tokens: [ERC20_DAI, ERC20_FRAX, ERC20_LUSD, ERC20_USDC, ERC20_USDT, ERC20_USDE, ERC20_USDS],
    id: "stable-usd",
  },
  // OHM pricing via the WETH-OHM UniV3 pool (recurses to WETH via Chainlink).
  univ3WethOhm,
  sushiOhmDai,
  sushiOhmEth,
  sushiOhmDaiV1,
  sushiOhmEthV1,
  sushiOhmLusdV1,
  // OHM-sUSDS UniV3 pool — both a price candidate and an owned-liquidity
  // (POL) source. Listed here so the router can use it for OHM pricing in
  // addition to WETH-OHM, and so pushUniv3NftPol recognizes the pair when
  // matching NFT positions. Inventory: docs/envio-migration/inventory-ethereum.md §6.
  univ3OhmSusds,
  // No verified Ethereum Chainlink ENA feed: use a 1h ENA/WETH TWAP.
  // Warn on >10% spot deviation; WETH uses its existing Chainlink USD route.
  {
    kind: "univ3",
    tokens: [ERC20_ENA, ERC20_WETH],
    id: LP_UNISWAP_V3_ENA_WETH,
    fee: 3000,
    startBlock: LP_UNISWAP_V3_ENA_WETH_BLOCK,
    twap: { pricedToken: ERC20_ENA, seconds: 3600, spotWarningBps: 1000 },
  },
  {
    kind: "erc4626",
    tokens: [ERC20_SENA],
    id: ERC20_SENA,
    underlying: ERC20_ENA,
    decimals: 18,
    underlyingDecimals: 18,
    startBlock: ERC20_SENA_BLOCK,
  },
  // wstETH and weETH price via their WETH UniV3 pools.
  {
    kind: "univ3",
    tokens: [ERC20_WETH, ERC20_WSTETH],
    id: LP_UNISWAP_V3_WETH_WSTETH,
    fee: 100,
    startBlock: LP_UNISWAP_V3_WETH_WSTETH_BLOCK,
  },
  {
    kind: "univ3",
    tokens: [ERC20_WEETH, ERC20_WETH],
    id: LP_UNISWAP_V3_WEETH_WETH,
    fee: 100,
    startBlock: ERC20_WEETH_BLOCK,
  },
  // Long-tail volatiles priced via WETH UniV3 pools (each recurses to WETH
  // Chainlink). xBTRFLY and rlBTRFLY remap to their respective unwrapped/
  // unlocked equivalents; rlBTRFLY's 0.89 illiquid multiplier is encoded on
  // its TokenDefinition.
  {
    kind: "univ3",
    tokens: [ERC20_FXS, ERC20_WETH],
    id: LP_UNISWAP_V3_FXS_ETH,
    fee: 10000,
    startBlock: ERC20_FXS_BLOCK,
  },
  {
    kind: "univ3",
    tokens: [ERC20_LDO, ERC20_WETH],
    id: LP_UNISWAP_V3_LDO_WETH,
    fee: 3000,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "univ3",
    tokens: [ERC20_LQTY, ERC20_WETH],
    id: LP_UNISWAP_V3_LQTY_WETH,
    fee: 3000,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "univ3",
    tokens: [ERC20_WETH, ERC20_BTRFLY_V1],
    id: LP_UNISWAP_V3_WETH_BTRFLY_V1,
    fee: 10000,
    startBlock: LP_UNISWAP_V3_WETH_BTRFLY_V1_BLOCK,
  },
  {
    kind: "univ3",
    tokens: [ERC20_WETH, ERC20_BTRFLY_V2],
    id: LP_UNISWAP_V3_WETH_BTRFLY_V2,
    fee: 10000,
    startBlock: ETHEREUM_START_BLOCK,
  },
  // cvxCRV — Convex's liquid staked-CRV wrapper. Held by Convex vlCVX
  // Allocator; pricing via the cvxCRV-ETH UniV2 pool (recurses to ETH via
  // Chainlink). Legacy: LIQUIDITY_POOL_TOKEN_LOOKUP[ERC20_CVX_CRV] =
  // PairHandler(UniswapV2, PAIR_UNISWAP_V2_CVX_CRV_ETH).
  {
    kind: "univ2",
    tokens: [ERC20_CVX_CRV, ERC20_WETH],
    id: LP_UNISWAP_V2_CVX_CRV_ETH,
    startBlock: LP_UNISWAP_V2_CVX_CRV_ETH_BLOCK,
  },
  // Price paths for tokens ported from legacy (see ERC20_FEI et al.). Each
  // recurses to a Chainlink-priced base (WETH / USDC).
  {
    kind: "univ3",
    tokens: [ERC20_FEI, ERC20_USDC],
    id: LP_UNISWAP_V3_FEI_USDC,
    fee: 100,
    startBlock: LP_UNISWAP_V3_FEI_USDC_BLOCK,
  },
  // UST (0xa693...) has no pool of its own: legacy's UST-ETH pair holds the
  // other UST contract (0xa47c...), so pricing through it valued the treasury's
  // UST at ~$0. Legacy's records show ~$1 until its post-collapse cutoff, which
  // the token's lastActiveBlock already applies.
  { kind: "stable", tokens: [ERC20_UST], id: "stable-ust", startBlock: ERC20_UST_BLOCK },
  {
    kind: "univ2",
    tokens: [ERC20_WBTC, ERC20_WETH],
    id: LP_UNISWAP_V2_ETH_WBTC,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_TRIBE, ERC20_WETH],
    id: LP_UNISWAP_V2_TRIBE_ETH,
    startBlock: LP_UNISWAP_V2_TRIBE_ETH_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_TOKE, ERC20_WETH],
    id: LP_UNISWAP_V2_TOKE_ETH,
    startBlock: LP_UNISWAP_V2_TOKE_ETH_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_XSUSHI, ERC20_WETH],
    id: LP_UNISWAP_V2_XSUSHI_ETH,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_BOND, ERC20_USDC],
    id: LP_UNISWAP_V2_BOND_USDC,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_CVX, ERC20_WETH],
    id: LP_UNISWAP_V2_CVX_ETH,
    startBlock: LP_UNISWAP_V2_CVX_ETH_BLOCK,
  },
  {
    kind: "balancer",
    tokens: [ERC20_AURA, ERC20_WETH],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_AURA_WETH,
    startBlock: LP_BALANCER_AURA_WETH_BLOCK,
  },
  {
    kind: "balancer",
    tokens: [ERC20_BAL, ERC20_WETH],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_BAL_WETH,
    startBlock: LP_BALANCER_BAL_WETH_BLOCK,
  },
  // graviAURA has no price path of its own; auraBAL prices off the WETH leg.
  {
    kind: "balancer",
    tokens: [ERC20_AURA_BAL, ERC20_WETH],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_GRAVIAURA_AURABAL_WETH,
    startBlock: LP_BALANCER_GRAVIAURA_AURABAL_WETH_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_SPELL, ERC20_WETH],
    id: LP_SUSHI_SPELL_WETH,
    startBlock: LP_SUSHI_SPELL_WETH_BLOCK,
  },
  {
    kind: "balancer",
    tokens: [ERC20_PRIME, ERC20_USDC],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_D2D_USDC,
    startBlock: LP_BALANCER_D2D_USDC_BLOCK,
  },
  {
    kind: "univ3",
    tokens: [ERC20_AGEUR, ERC20_USDC],
    id: LP_UNISWAP_V3_AGEUR_USDC_005,
    fee: 500,
    startBlock: LP_UNISWAP_V3_AGEUR_USDC_005_BLOCK,
  },
  {
    kind: "univ3",
    tokens: [ERC20_AGEUR, ERC20_USDC],
    id: LP_UNISWAP_V3_AGEUR_USDC_001,
    fee: 100,
    startBlock: LP_UNISWAP_V3_AGEUR_USDC_001_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_CRV],
    id: CHAINLINK_FEED_CRV_USD,
    decimals: 8,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_FOX],
    id: CHAINLINK_FEED_FOX_USD,
    decimals: 8,
    startBlock: CHAINLINK_FEED_FOX_USD_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_ALCX],
    id: CHAINLINK_FEED_ALCX_ETH,
    decimals: 18,
    quote: ERC20_WETH,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_KP3R],
    id: CHAINLINK_FEED_KP3R_ETH,
    decimals: 18,
    quote: ERC20_WETH,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "chainlink",
    tokens: [ERC20_SUSHI],
    id: CHAINLINK_FEED_SUSHI_ETH,
    decimals: 18,
    quote: ERC20_WETH,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_FOX, ERC20_WETH],
    id: LP_UNISWAP_V2_FOX_ETH,
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_SYN, ERC20_WETH],
    id: LP_SUSHI_SYN_WETH,
    startBlock: LP_SUSHI_SYN_WETH_BLOCK,
  },
  {
    kind: "univ2",
    tokens: [ERC20_THOR, ERC20_WETH],
    id: LP_SUSHI_THOR_WETH,
    startBlock: LP_SUSHI_THOR_WETH_BLOCK,
  },
  {
    kind: "balancer",
    tokens: [ERC20_FDT, ERC20_WETH],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_WETH_FDT,
    startBlock: LP_BALANCER_WETH_FDT_BLOCK,
  },
  {
    kind: "univ3",
    tokens: [ERC20_FPIS, ERC20_FRAX],
    id: LP_UNISWAP_V3_FPIS_FRAX,
    fee: 10000,
    startBlock: LP_UNISWAP_V3_FPIS_FRAX_BLOCK,
  },
  // Lock receipts price as their underlying (legacy getUnstakedToken), and
  // Curve / Balancer stable derivatives price at the USDC rate (legacy
  // resolvePrice special case).
  { kind: "remap", tokens: [ERC20_CVX_VL], id: ERC20_CVX_VL, target: ERC20_CVX },
  { kind: "remap", tokens: [ERC20_CVX_VL_V1], id: ERC20_CVX_VL_V1, target: ERC20_CVX },
  { kind: "remap", tokens: [ERC20_AURA_VL], id: ERC20_AURA_VL, target: ERC20_AURA },
  { kind: "remap", tokens: [ERC20_BB_A_USD], id: ERC20_BB_A_USD, target: ERC20_USDC },
  {
    kind: "remap",
    tokens: [ERC20_CVX_FRAX_3CRV],
    id: ERC20_CVX_FRAX_3CRV,
    target: ERC20_USDC,
  },
  // Staked / locked variants remap to their base tokens for pricing.
  {
    kind: "remap",
    tokens: [ERC20_BTRFLY_V1_STAKED],
    id: ERC20_BTRFLY_V1_STAKED,
    target: ERC20_BTRFLY_V1,
  },
  {
    kind: "remap",
    tokens: [ERC20_BTRFLY_V2_RL],
    id: ERC20_BTRFLY_V2_RL,
    target: ERC20_BTRFLY_V2,
  },
  // Balancer V2 POL pools. BPT pricing is handled by getPrice when the
  // requested token == bptAddressFromPoolId(handler.id).
  {
    kind: "balancer",
    tokens: [ERC20_OHM_V2, ERC20_WETH],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_OHM_WETH,
    startBlock: LP_BALANCER_OHM_WETH_BLOCK,
  },
  {
    kind: "balancer",
    tokens: [ERC20_OHM_V2, ERC20_DAI],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_OHM_DAI,
    startBlock: LP_BALANCER_OHM_DAI_BLOCK,
  },
  {
    kind: "balancer",
    tokens: [ERC20_OHM_V2, ERC20_DAI, ERC20_WETH],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_OHM_DAI_WETH,
    startBlock: LP_BALANCER_OHM_DAI_WETH_BLOCK,
  },
  {
    kind: "balancer",
    tokens: [ERC20_OHM_V2, ERC20_WSTETH],
    vault: BALANCER_VAULT,
    id: LP_BALANCER_POOL_OHM_WSTETH,
    startBlock: LP_BALANCER_OHM_WSTETH_BLOCK,
  },
  // Aura vault wrappers — 1:1 ERC20 wrappers of underlying BPTs. Pricing
  // routes through the Balancer handler via the BPT address.
  {
    kind: "remap",
    tokens: [AURA_VAULT_OHM_WETH],
    id: AURA_VAULT_OHM_WETH,
    target: BPT_OHM_WETH,
  },
  {
    kind: "remap",
    tokens: [AURA_VAULT_OHM_DAI],
    id: AURA_VAULT_OHM_DAI,
    target: BPT_OHM_DAI,
  },
  {
    kind: "remap",
    tokens: [AURA_VAULT_OHM_DAI_WETH],
    id: AURA_VAULT_OHM_DAI_WETH,
    target: BPT_OHM_DAI_WETH,
  },
  {
    kind: "remap",
    tokens: [AURA_VAULT_OHM_WSTETH],
    id: AURA_VAULT_OHM_WSTETH,
    target: BPT_OHM_WSTETH,
  },
  // Convex staked-LP wrappers — 1:1 ERC20 wrappers of underlying Curve LPs.
  // Treasury balances of these come in via TreasuryERC20 Transfer events;
  // pricing routes through the underlying Curve handler. Per inventory §5.
  {
    kind: "remap",
    tokens: [CONVEX_REWARD_OHM_ETH],
    id: CONVEX_REWARD_OHM_ETH,
    target: LP_CURVE_OHM_ETH_TOKEN,
  },
  {
    kind: "remap",
    tokens: [CONVEX_REWARD_OHM_FRAXBP],
    id: CONVEX_REWARD_OHM_FRAXBP,
    target: LP_CURVE_OHM_FRAXBP_TOKEN,
  },
  {
    kind: "remap",
    tokens: [CONVEX_REWARD_FRAX_USDC],
    id: CONVEX_REWARD_FRAX_USDC,
    target: LP_CURVE_FRAX_USDC_LP,
  },
  // veFXS prices 1:1 with FXS (locked FXS, same underlying). Legacy uses
  // UNSTAKED_TOKEN_MAPPING(ERC20_FXS_VE → ERC20_FXS) to drive its price.
  { kind: "remap", tokens: [ERC20_FXS_VE], id: ERC20_FXS_VE, target: ERC20_FXS },
  // ERC4626 yield-bearing vault shares (sDAI / sUSDe / sUSDS / gauntlet
  // sUSDS). `convertToAssets()` provides the share→asset rate; underlying
  // recurses to its Chainlink feed. Carries Chainlink-equivalent priority.
  {
    kind: "erc4626",
    tokens: [ERC20_SDAI],
    id: ERC20_SDAI,
    underlying: ERC20_DAI,
    decimals: 18,
    underlyingDecimals: 18,
    startBlock: ERC20_SDAI_BLOCK,
  },
  {
    // Add ERC20_AETH_SUSDE here so the Aave receipt prices via the same
    // sUSDe vault — 1 aEthSUSDe ≈ 1 sUSDe so the share→asset conversion
    // from sUSDe.convertToAssets(1e18) is the correct rate for both.
    kind: "erc4626",
    tokens: [ERC20_SUSDE, ERC20_AETH_SUSDE],
    id: ERC20_SUSDE,
    underlying: ERC20_USDE,
    decimals: 18,
    underlyingDecimals: 18,
    startBlock: ERC20_SUSDE_BLOCK,
  },
  {
    kind: "erc4626",
    tokens: [ERC20_SUSDS],
    id: ERC20_SUSDS,
    underlying: ERC20_USDS,
    decimals: 18,
    underlyingDecimals: 18,
    startBlock: ERC20_SUSDS_BLOCK,
  },
  {
    kind: "erc4626",
    tokens: [ERC20_GAUNTLET_SUSDS_VAULT],
    id: ERC20_GAUNTLET_SUSDS_VAULT,
    underlying: ERC20_USDS,
    decimals: 18,
    underlyingDecimals: 18,
    startBlock: ERC20_GAUNTLET_SUSDS_VAULT_BLOCK,
  },
  // Curve pools (POL). LP-token price = (Σ balance × coin price) / totalSupply.
  {
    kind: "curve",
    tokens: [LP_CURVE_OHM_ETH_TOKEN],
    id: LP_CURVE_OHM_ETH,
    lpToken: LP_CURVE_OHM_ETH_TOKEN,
    coins: CURVE_OHM_ETH_COINS,
    coinDecimals: [9, 18],
    startBlock: LP_CURVE_OHM_ETH_BLOCK,
  },
  {
    kind: "curve",
    tokens: [LP_CURVE_OHM_FRAXBP_TOKEN],
    id: LP_CURVE_OHM_FRAXBP,
    lpToken: LP_CURVE_OHM_FRAXBP_TOKEN,
    coins: CURVE_OHM_FRAXBP_COINS,
    coinDecimals: [9, 18],
    startBlock: LP_CURVE_OHM_FRAXBP_BLOCK,
  },
  {
    kind: "curve",
    tokens: [LP_CURVE_FRAX_USDC_LP],
    id: LP_CURVE_FRAX_USDC_POOL,
    // FRAX-USDC is a Curve V2 pool — LP token lives at a separate address
    // (returned by lp_token() in legacy; hard-coded here).
    lpToken: LP_CURVE_FRAX_USDC_LP,
    coins: CURVE_FRAX_USDC_COINS,
    coinDecimals: [18, 6],
    startBlock: LP_CURVE_FRAX_USDC_BLOCK,
  },
  // FraxSwap V1/V2 OHM-FRAX (TWAMM, UniV2-compatible reserves).
  {
    kind: "fraxswap",
    tokens: [LP_FRAXSWAP_V1_OHM_FRAX],
    id: LP_FRAXSWAP_V1_OHM_FRAX,
    token0: ERC20_OHM_V2,
    token1: ERC20_FRAX,
    decimals0: 9,
    decimals1: 18,
    startBlock: LP_FRAXSWAP_V1_OHM_FRAX_BLOCK,
  },
  {
    kind: "fraxswap",
    tokens: [LP_FRAXSWAP_V2_OHM_FRAX],
    id: LP_FRAXSWAP_V2_OHM_FRAX,
    token0: ERC20_OHM_V2,
    token1: ERC20_FRAX,
    decimals0: 9,
    decimals1: 18,
    startBlock: LP_FRAXSWAP_V2_OHM_FRAX_BLOCK,
  },
  // Native ETH prices via WETH (1:1).
  { kind: "remap", tokens: [NATIVE_ETH], id: NATIVE_ETH, target: ERC20_WETH },
  // gOHM = OHM × sOHM-V3 rebase index. The handler reads OhmIndexState
  // (populated by SOhmV3.LogRebase) and recurses to the OHM price via the
  // WETH-OHM UniV3 pool. Carries GOHM_PRIORITY so the deterministic formula
  // wins over any pool-derived gOHM quote (matches legacy resolvePrice).
  {
    kind: "gohm",
    tokens: [ERC20_GOHM],
    id: ERC20_SOHM_V3,
    ohmToken: ERC20_OHM_V2,
    startBlock: ERC20_SOHM_V3_BLOCK,
  },
];

// ---- Protocol positions (handlers/ProtocolPositions.ts). Contracts and
// labels mirror legacy TokenStablecoins / TokenVolatile helpers. `wallets`
// are the holders legacy recorded for each position, which keeps snapshot
// RPC bounded instead of scanning every protocol wallet for every read.
const LIQUITY_STABILITY_POOL = addr("0x66017d22b0f8556afdd19fc67041899eb65a21bb");
const LIQUITY_LQTY_STAKING = addr("0x4f9Fbb3f1E99B56e0Fe2892e623Ed36A76Fc605d");
const LIQUITY_BLOCK = 12_178_594; // legacy LUSD start block; Liquity launch
const TOKEMAK_STAKING = addr("0x96f98ed74639689c3a11daf38ef86e59f43417d3");
const CONVEX_FRAX_3CRV_REWARD_POOL = addr("0xB900EF131301B307dB5eFcbed9DBb50A3e209B2e");
const CONVEX_CRV_REWARD_POOL = addr("0x3fe65692bfcd0e6cf84cb1e7d24108e434a7587e");
// Legacy CVX_CRV_WRITE_OFF_BLOCK: cvxCRV bricked in the vlCVX allocator.
const CONVEX_CVX_CRV_WRITE_OFF_BLOCK = 18_121_728;
const AURA_STAKING_AURA_BAL = addr("0x00A7BA8Ae7bca0B10A32Ea1f8e2a1Da980c6CAd2");
const AURA_POOL_OHM_DAI_WETH = addr("0xF01e29461f1FCEdD82f5258Da006295E23b4Fab3");
const AURA_POOL_OHM_DAI = addr("0xB9D6ED734Ccbdd0b9CadFED712Cf8AC6D0917EcD");
const AURA_POOL_OHM_WETH = addr("0x978653c02f2fbbdfd67cbc7f45c42262f213e0b5");
const AURA_POOL_OHM_WSTETH = addr("0x636024f9ddef77e625161b2ccf3a2adfbfad3615");
const AURA_STABLE_REWARD_POOL = addr("0x62D7d772b2d909A0779d15299F4FC87e34513c6d");
const RARI_ALLOCATOR_BLOCK = 14_550_000; // legacy RARI_ALLOCATOR_BLOCK
const RARI_ALLOCATOR_LAST_ACTIVE_BLOCK = 14_983_058; // legacy stops reading after this

const AURA_HOLDERS = [AURA_ALLOCATOR, AURA_ALLOCATOR_V2, DAO_WALLET];

const auraRewards = (pool: string, poolName: string): ProtocolPosition => ({
  kind: "read",
  contract: pool,
  method: "aura.earned",
  token: ERC20_BAL,
  label: `Balancer - Rewards from ${poolName} (BAL)`,
  wallets: AURA_HOLDERS,
  startBlock: ERC20_AURA_BLOCK,
});

const protocolPositions: ProtocolPosition[] = [
  // Liquity stability pool: compounded LUSD plus ETH and LQTY gains.
  {
    kind: "read",
    contract: LIQUITY_STABILITY_POOL,
    method: "stabilityPool.compoundedLusd",
    token: ERC20_LUSD,
    label: "LUSD - Stability Pool",
    wallets: [LUSD_ALLOCATOR, DAO_WALLET],
    startBlock: LIQUITY_BLOCK,
  },
  {
    kind: "read",
    contract: LIQUITY_STABILITY_POOL,
    method: "stabilityPool.ethGain",
    token: ERC20_WETH,
    label: "wETH - Stability Pool",
    wallets: [LUSD_ALLOCATOR, DAO_WALLET],
    startBlock: LIQUITY_BLOCK,
  },
  {
    kind: "read",
    contract: LIQUITY_STABILITY_POOL,
    method: "stabilityPool.lqtyGain",
    token: ERC20_LQTY,
    label: "LQTY - Stability Pool",
    wallets: [LUSD_ALLOCATOR, DAO_WALLET],
    startBlock: LIQUITY_BLOCK,
  },
  {
    kind: "read",
    contract: LIQUITY_LQTY_STAKING,
    method: "liquity.stakes",
    token: ERC20_LQTY,
    label: "LQTY - Staked",
    wallets: [LUSD_ALLOCATOR, DAO_WALLET],
    startBlock: LIQUITY_BLOCK,
  },
  {
    kind: "read",
    contract: TOKEMAK_STAKING,
    method: "erc20.balanceOf",
    token: ERC20_TOKE,
    label: "TOKE - Staked",
    wallets: [DAO_WALLET, TREASURY_ADDRESS_V3],
    startBlock: ETHEREUM_START_BLOCK,
  },
  // Convex reward pools. BaseRewardPool emits no Transfer for stakes.
  {
    kind: "read",
    contract: CONVEX_FRAX_3CRV_REWARD_POOL,
    method: "erc20.balanceOf",
    token: ERC20_CVX_FRAX_3CRV,
    label: "Curve FRAX3Pool - Convex FRAX3CRV Reward Pool (cvxFRAX3CRV)",
    wallets: [
      CONVEX_ALLOCATOR1,
      CONVEX_ALLOCATOR2,
      CONVEX_ALLOCATOR3,
      CONVEX_CVX_ALLOCATOR,
      CONVEX_CVX_VL_ALLOCATOR,
    ],
    startBlock: ETHEREUM_START_BLOCK,
  },
  {
    kind: "read",
    contract: CONVEX_CRV_REWARD_POOL,
    method: "erc20.balanceOf",
    token: ERC20_CVX_CRV,
    label: "Curve - Convex CRV Reward Pool (cvxCRV)",
    wallets: [CONVEX_CVX_ALLOCATOR, CONVEX_CVX_VL_ALLOCATOR],
    startBlock: ERC20_CVX_CRV_BLOCK,
    writeOffFromBlock: CONVEX_CVX_CRV_WRITE_OFF_BLOCK,
  },
  // Vote-lock positions. The locked part is the token's own balanceOf
  // (vlCVX nonStandardBalance); these add what's unlockable but unwithdrawn.
  {
    kind: "read",
    contract: ERC20_CVX_VL,
    method: "vlCvx.unlockable",
    token: ERC20_CVX_VL,
    label: "Convex - Unlocked (vlCVX)",
    wallets: [CONVEX_CVX_VL_ALLOCATOR, DAO_WALLET],
    startBlock: ERC20_CVX_VL_BLOCK,
  },
  // Expired vlCVX v1 the CVX allocator hadn't withdrawn yet (810,426 at block
  // 14,500,000). It's claimable CVX, so it's valued and classified as CVX.
  // liquidity: liquid. G1 pass: withdraw (already unlocked), then hold CVX. G2 pass: withdraw, 0%. G3 pass: Convex CvxLocker normal at the time. (assessed 2026-10-26)
  {
    kind: "read",
    contract: ERC20_CVX_VL_V1,
    method: "vlCvx.unlockable",
    token: ERC20_CVX,
    label: "Convex - Unlocked (vlCVX V1)",
    wallets: [CONVEX_CVX_ALLOCATOR],
    startBlock: ERC20_CVX_VL_V1_BLOCK,
  },
  {
    kind: "read",
    contract: ERC20_AURA_VL,
    method: "auraLocker.total",
    token: ERC20_AURA_VL,
    label: "Aura Finance - Vote-Locked (vlAURA)",
    wallets: AURA_HOLDERS,
    startBlock: ERC20_AURA_VL_BLOCK,
  },
  {
    kind: "read",
    contract: ERC20_BTRFLY_V2_RL,
    method: "rlBtrfly.unlockable",
    token: ERC20_BTRFLY_V2_RL,
    label: "Redacted Cartel V2 - Staked - Unlocked (rlBTRFLY)",
    wallets: [DAO_WALLET],
    startBlock: ETHEREUM_START_BLOCK,
  },
  // Aura: staked auraBAL and pending rewards.
  {
    kind: "read",
    contract: AURA_STAKING_AURA_BAL,
    method: "erc20.balanceOf",
    token: ERC20_AURA_BAL,
    label: "auraBAL - Staked in auraBAL Staking Vault",
    wallets: AURA_HOLDERS,
    startBlock: ERC20_AURA_BAL_BLOCK,
  },
  auraRewards(AURA_STAKING_AURA_BAL, "auraBAL Staking Vault"),
  auraRewards(AURA_POOL_OHM_DAI_WETH, "Aura OHM-DAI-wETH Deposit Vault"),
  auraRewards(AURA_POOL_OHM_DAI, "Aura OHM-DAI Deposit Vault"),
  auraRewards(AURA_POOL_OHM_WETH, "Aura OHM-wETH Deposit Vault"),
  auraRewards(AURA_POOL_OHM_WSTETH, "Aura OHM-wstETH Deposit Vault"),
  {
    kind: "read",
    contract: AURA_STABLE_REWARD_POOL,
    method: "aura.earned",
    token: ERC20_BB_A_USD,
    label: `Balancer Aave Boosted StablePool - Rewards from ${AURA_STABLE_REWARD_POOL} (bb-a-USD)`,
    wallets: AURA_HOLDERS,
    startBlock: ERC20_BB_A_USD_BLOCK,
  },
  // Rari allocator: ids legacy mapped (legacy ALLOCATOR_RARI_ID).
  {
    kind: "rari",
    allocator: RARI_ALLOCATOR,
    allocations: [
      { id: 3, token: ERC20_DAI, label: "DAI" },
      { id: 4, token: ERC20_TRIBE, label: "TRIBE" },
    ],
    startBlock: RARI_ALLOCATOR_BLOCK,
    lastActiveBlock: RARI_ALLOCATOR_LAST_ACTIVE_BLOCK,
  },
  // Lending markets recognised at deployed principal (legacy
  // MYSO_DEPLOYMENTS / VENDOR_DEPLOYMENTS, with the linked txs there).
  {
    kind: "fixed",
    source: MYSO_LENDING,
    token: ERC20_DAI,
    label: "DAI",
    entries: [
      { block: 16_898_161, amount: "500000" },
      { block: 16_975_846, amount: "-471186.4848231525" },
      { block: 18_185_779, amount: "-28813.5151768475" }, // write-off
    ],
  },
  {
    kind: "fixed",
    source: VENDOR_LENDING,
    token: ERC20_DAI,
    label: "DAI",
    entries: [
      { block: 16_897_393, amount: "500000" },
      { block: 18_227_657, amount: "-500000" },
    ],
  },
];

// ---- Protocol-owned liquidity (handlers/LiquidityPositions.ts). Pools,
// holders, staking contracts and labels mirror the legacy LIQUIDITY_OWNED
// records (Balancer, SushiSwap, Curve, FraxSwap). wETH-FDT gauge deposits
// and OHM-BTRFLY V1 stayed under $0.2M and aren't ported.
const LP_BALANCER_OHM_DAI_WETH_DEPLOY_BLOCK = 13_929_694;
// Aura deposit tokens (legacy record token) for each Aura staking pool.
const AURA_DEPOSIT_OHM_DAI_WETH = addr("0x622A725a79C7fE37AD839C640cD62d546712B3A9");
const AURA_DEPOSIT_OHM_DAI = addr("0xB23Dfc0C4502a271976F1ee65321C51Be2529640");
const AURA_DEPOSIT_OHM_WETH = addr("0xA02D8861FBFD0bA3D8EbaFA447Fe7680a3FA9a93");
const AURA_DEPOSIT_OHM_WSTETH = addr("0x0EF97ef0e20F84e82ec2D79CBD9Eda923C3DAF09");
const CONVEX_DEPOSIT_OHM_ETH = addr("0x9bb0daf4361e1b84f5a44914595c46f07e9d12a4"); // cvxOHMETH
const FRAX_FARM_FRAXBP = addr("0x963f487796d54d2f27bA6F3Fbe91154cA103b199");
const FRAX_FARM_OHM_FRAXBP = addr("0xc96e1a26264D965078bd01eaceB129A65C09FFE7");
const STKCVX_FRAXBP = addr("0x8a53ee42FB458D4897e15cc7dEa3F75D0F1c3475");
const STKCVX_OHM_FRAXBP = addr("0x81b0dCDa53482A2EA9eb496342dC787643323e95");

function pricingHandler(id: string): LiquidityHandler {
  const handler = liquidityHandlers.find((value) => value.id === id);
  if (!handler) throw new Error(`No Ethereum pricing handler ${id}`);
  return handler;
}

const POL_WALLETS = [TREASURY_ADDRESS_V3, DAO_WALLET];
// Before Treasury V3 the bonded LP sat in Treasury V1, then V2.
const PRE_V2_POL_WALLETS = [
  TREASURY_ADDRESS_V1,
  TREASURY_ADDRESS_V2,
  TREASURY_ADDRESS_V3,
  DAO_WALLET,
];

// OHM-FRAX and OHM-LUSD pairs only valued as POL. Not OHM price sources: as
// price handlers they'd also price FRAX/LUSD, and the V2 pairs would join the
// OHM V2 price selection on published dates.
const LP_UNI_OHM_FRAX_V1 = addr("0x2dce0dda1c2f98e0f171de8333c3c6fe1bbf4877");
const LP_UNI_OHM_FRAX_V2 = addr("0xB612c37688861f1f90761DC7F382C2aF3a50Cc39");
const LP_SUSHI_OHM_LUSD_V2 = addr("0x46E4D8A1322B9448905225E52F914094dBd6dDdF");
const uniOhmFraxV1: LiquidityHandler = {
  kind: "univ2",
  tokens: [ERC20_OHM_V1, ERC20_FRAX],
  id: LP_UNI_OHM_FRAX_V1,
  startBlock: 12_563_434,
};
const uniOhmFraxV2: LiquidityHandler = {
  kind: "univ2",
  tokens: [ERC20_OHM_V2, ERC20_FRAX],
  id: LP_UNI_OHM_FRAX_V2,
  startBlock: 13_823_710,
};
const sushiOhmLusdV2: LiquidityHandler = {
  kind: "univ2",
  tokens: [ERC20_OHM_V2, ERC20_LUSD],
  id: LP_SUSHI_OHM_LUSD_V2,
  startBlock: 14_381_693,
};

// The Onsen allocator staked OHM-DAI v1 (pid 185) and OHM-LUSD v1 (pid 323)
// SLP in SushiSwap's MasterChef v1. It isn't a protocol wallet: its 217
// ERC20 transfers (SUSHI harvests swapped to xSUSHI and sent to Treasury V2)
// all pass through within one transaction, so it never held anything at a
// snapshot. Read from its creation to the block it withdrew both stakes.
const onsenStaked = (pid: number, poolLabel: string): LiquidityPosition["sources"][number] => ({
  kind: "masterchef",
  contract: SUSHI_MASTERCHEF_V1,
  pid,
  label: `${poolLabel} - Staked in Onsen`,
  wallets: [ONSEN_ALLOCATOR],
  startBlock: 12_744_441,
  lastActiveBlock: 14_360_925,
});

// OHM V1 pairs and the two V2 pairs the treasury held before May 2022. None
// is held by a protocol wallet from 14,670,310 on (HyperSync Transfer scan).
const preV2Position = (
  pricing: LiquidityHandler,
  poolLabel: string,
  extra: LiquidityPosition["sources"] = [],
): LiquidityPosition => ({
  pricing,
  lpToken: pricing.id,
  poolLabel,
  sources: [{ kind: "wallet", label: poolLabel, wallets: PRE_V2_POL_WALLETS }, ...extra],
  startBlock: pricing.startBlock ?? ETHEREUM_START_BLOCK,
});

const auraStaked = (pool: string, deposit: string, poolLabel: string, vault: string) =>
  ({
    kind: "read",
    contract: pool,
    method: "erc20.balanceOf",
    receiptToken: deposit,
    label: `${poolLabel} - Staked in ${vault}`,
    wallets: AURA_HOLDERS,
  }) as const;

const liquidityPositions: LiquidityPosition[] = [
  {
    pricing: sushiOhmDai,
    lpToken: LP_SUSHI_OHM_DAI,
    poolLabel: "SushiSwap OHM V2-DAI Liquidity Pool",
    sources: [
      { kind: "wallet", label: "SushiSwap OHM V2-DAI Liquidity Pool", wallets: POL_WALLETS },
    ],
    startBlock: LP_SUSHI_OHM_DAI_BLOCK,
  },
  {
    pricing: sushiOhmEth,
    lpToken: LP_SUSHI_OHM_ETH,
    poolLabel: "SushiSwap OHM V2-ETH Liquidity Pool",
    sources: [
      { kind: "wallet", label: "SushiSwap OHM V2-ETH Liquidity Pool", wallets: POL_WALLETS },
    ],
    startBlock: LP_SUSHI_OHM_ETH_BLOCK,
  },
  // The shared OHM-DAI-wETH price handler starts at 14,790,000 so it can't
  // shift historical OHM price; POL valuation uses it from deployment.
  {
    pricing: {
      ...pricingHandler(LP_BALANCER_POOL_OHM_DAI_WETH),
      startBlock: LP_BALANCER_OHM_DAI_WETH_DEPLOY_BLOCK,
    },
    lpToken: BPT_OHM_DAI_WETH,
    poolLabel: "Balancer OHM-DAI-wETH Liquidity Pool",
    sources: [
      { kind: "wallet", label: "Balancer OHM-DAI-wETH Liquidity Pool", wallets: POL_WALLETS },
      auraStaked(
        AURA_VAULT_OHM_DAI_WETH,
        AURA_DEPOSIT_OHM_DAI_WETH,
        "Balancer OHM-DAI-wETH Liquidity Pool",
        "Aura OHM-DAI-wETH Deposit Vault",
      ),
    ],
    startBlock: LP_BALANCER_OHM_DAI_WETH_DEPLOY_BLOCK,
  },
  {
    pricing: pricingHandler(LP_BALANCER_POOL_OHM_WETH),
    lpToken: BPT_OHM_WETH,
    poolLabel: "Balancer OHM-wETH Liquidity Pool",
    sources: [
      { kind: "wallet", label: "Balancer OHM-wETH Liquidity Pool", wallets: POL_WALLETS },
      auraStaked(
        AURA_VAULT_OHM_WETH,
        AURA_DEPOSIT_OHM_WETH,
        "Balancer OHM-wETH Liquidity Pool",
        "Aura OHM-wETH Deposit Vault",
      ),
    ],
    startBlock: LP_BALANCER_OHM_WETH_BLOCK,
  },
  {
    pricing: pricingHandler(LP_BALANCER_POOL_OHM_DAI),
    lpToken: BPT_OHM_DAI,
    poolLabel: "Balancer OHM-DAI Liquidity Pool",
    sources: [
      { kind: "wallet", label: "Balancer OHM-DAI Liquidity Pool", wallets: POL_WALLETS },
      auraStaked(
        AURA_VAULT_OHM_DAI,
        AURA_DEPOSIT_OHM_DAI,
        "Balancer OHM-DAI Liquidity Pool",
        "Aura OHM-DAI Deposit Vault",
      ),
    ],
    startBlock: LP_BALANCER_OHM_DAI_BLOCK,
  },
  {
    pricing: pricingHandler(LP_BALANCER_POOL_OHM_WSTETH),
    lpToken: BPT_OHM_WSTETH,
    poolLabel: "Balancer OHM-wstETH Liquidity Pool",
    sources: [
      { kind: "wallet", label: "Balancer OHM-wstETH Liquidity Pool", wallets: POL_WALLETS },
      auraStaked(
        AURA_VAULT_OHM_WSTETH,
        AURA_DEPOSIT_OHM_WSTETH,
        "Balancer OHM-wstETH Liquidity Pool",
        "Aura OHM-wstETH Deposit Vault",
      ),
    ],
    startBlock: LP_BALANCER_OHM_WSTETH_BLOCK,
  },
  {
    pricing: pricingHandler(LP_CURVE_OHM_ETH),
    lpToken: LP_CURVE_OHM_ETH_TOKEN,
    poolLabel: "Curve OHM-ETH Liquidity Pool",
    sources: [
      { kind: "wallet", label: "Curve OHM-ETH Liquidity Pool", wallets: POL_WALLETS },
      {
        kind: "read",
        contract: CONVEX_REWARD_OHM_ETH,
        method: "erc20.balanceOf",
        receiptToken: CONVEX_DEPOSIT_OHM_ETH,
        label: "Curve OHM-ETH Liquidity Pool - Staked in Convex (cvxOHMETH)",
        wallets: POL_WALLETS,
      },
    ],
    startBlock: LP_CURVE_OHM_ETH_BLOCK,
  },
  {
    pricing: pricingHandler(LP_CURVE_FRAX_USDC_POOL),
    lpToken: LP_CURVE_FRAX_USDC_LP,
    poolLabel: "Curve FraxBP Liquidity Pool",
    category: "Stable",
    sources: [
      {
        kind: "read",
        contract: FRAX_FARM_FRAXBP,
        method: "frax.lockedLiquidity",
        receiptToken: STKCVX_FRAXBP,
        label: "Curve FraxBP - Staked in Frax",
        wallets: [CONVEX_STAKING_PROXY_FRAXBP],
      },
    ],
    startBlock: LP_CURVE_FRAX_USDC_BLOCK,
  },
  {
    pricing: pricingHandler(LP_CURVE_OHM_FRAXBP),
    lpToken: LP_CURVE_OHM_FRAXBP_TOKEN,
    poolLabel: "Curve OHM-FraxBP Liquidity Pool",
    sources: [
      { kind: "wallet", label: "Curve OHM-FraxBP Liquidity Pool", wallets: POL_WALLETS },
      {
        kind: "read",
        contract: FRAX_FARM_OHM_FRAXBP,
        method: "frax.lockedLiquidity",
        receiptToken: STKCVX_OHM_FRAXBP,
        label: "Curve OHM-FraxBP - Staked in Frax",
        wallets: [CONVEX_STAKING_PROXY_OHM_FRAXBP],
      },
    ],
    startBlock: LP_CURVE_OHM_FRAXBP_BLOCK,
  },
  {
    pricing: pricingHandler(LP_FRAXSWAP_V1_OHM_FRAX),
    lpToken: LP_FRAXSWAP_V1_OHM_FRAX,
    poolLabel: "FraxSwap V1 OHM-FRAX Liquidity Pool",
    sources: [
      { kind: "wallet", label: "FraxSwap V1 OHM-FRAX Liquidity Pool", wallets: POL_WALLETS },
    ],
    startBlock: LP_FRAXSWAP_V1_OHM_FRAX_BLOCK,
  },
  {
    pricing: pricingHandler(LP_FRAXSWAP_V2_OHM_FRAX),
    lpToken: LP_FRAXSWAP_V2_OHM_FRAX,
    poolLabel: "FraxSwap V2 OHM-FRAX Liquidity Pool",
    sources: [
      { kind: "wallet", label: "FraxSwap V2 OHM-FRAX Liquidity Pool", wallets: POL_WALLETS },
    ],
    startBlock: LP_FRAXSWAP_V2_OHM_FRAX_BLOCK,
  },
  preV2Position(pricingHandler(LP_SUSHI_OHM_DAI_V1), "SushiSwap OHM V1-DAI Liquidity Pool", [
    onsenStaked(185, "SushiSwap OHM V1-DAI Liquidity Pool"),
  ]),
  preV2Position(pricingHandler(LP_SUSHI_OHM_ETH_V1), "SushiSwap OHM V1-ETH Liquidity Pool"),
  preV2Position(uniOhmFraxV1, "Uniswap V2 OHM V1-FRAX Liquidity Pool"),
  preV2Position(pricingHandler(LP_SUSHI_OHM_LUSD_V1), "SushiSwap OHM V1-LUSD Liquidity Pool", [
    onsenStaked(323, "SushiSwap OHM V1-LUSD Liquidity Pool"),
  ]),
  preV2Position(uniOhmFraxV2, "Uniswap V2 OHM V2-FRAX Liquidity Pool"),
  preV2Position(sushiOhmLusdV2, "SushiSwap OHM V2-LUSD Liquidity Pool"),
];

// ---- OHM supply parity with legacy OhmCalculations.
const OLYMPUS_INCUR_DEBT_BLOCK = 17_620_000; // legacy OLYMPUS_INCUR_DEBT_BLOCK
const OLYMPUS_ASSOCIATION_LAST_ACTIVE_BLOCK = 17_114_999; // legacy counts it before 17,115,000
// Legacy switched Silo to its collateral token balances at 18,121,728; those
// read zero for protocol wallets, so the deployment schedule ends there.
const SILO_DEPLOYMENTS_LAST_ACTIVE_BLOCK = 18_121_727;

const lendingDeployments: LendingDeployment[] = [
  {
    source: SILO_LENDING,
    entries: [
      { block: 16_627_144, amount: "20000" },
      { block: 16_834_221, amount: "28081.19399535" },
      { block: 17_016_622, amount: "25000" },
      { block: 17_464_332, amount: "-25000" },
    ],
    lastActiveBlock: SILO_DEPLOYMENTS_LAST_ACTIVE_BLOCK,
  },
  {
    source: EULER_LENDING,
    entries: [
      { block: 16_627_152, amount: "30000" },
      { block: 16_818_299, amount: "-27239.193995359" },
      { block: 17_348_446, amount: "-2760.806004641" }, // settled in ETH / USDC
    ],
  },
];

export const ETHEREUM: ChainConfig = {
  chainId: 1,
  blockchain: "Ethereum",
  startBlock: ETHEREUM_START_BLOCK,
  rpcUrls: rpcUrls("ETHEREUM", "https://eth.llamarpc.com"),
  ohmToken: ERC20_OHM_V2,
  ohmStartBlock: ERC20_OHM_V1_BLOCK,
  ohmEras: [
    { token: ERC20_OHM_V1, startBlock: ERC20_OHM_V1_BLOCK },
    { token: ERC20_OHM_V2, startBlock: ERC20_OHM_V2_FIRST_MINT_BLOCK },
  ],
  nativeToken: NATIVE_ETH,
  tokens: [
    token({
      address: NATIVE_ETH,
      category: "Volatile",
      isLiquid: true,
      isBluechip: true,
      startBlock: NATIVE_ETH_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_DAI,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_FRAX,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_LUSD,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_USDC,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 6,
    }),
    token({
      address: ERC20_USDT,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 6,
    }),
    token({
      address: ERC20_USDE,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_USDE_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_USDS,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    // Aave V2 aDAI receipt. Stores SCALED balance internally; balanceOf returns
    // scaledBalance × liquidityIndex, which grows over time as interest accrues.
    // Mint/Burn events DO fire, but they emit the user-facing amount (deposit
    // or withdrawal value at the time), not the scaled amount — so subscribing
    // to them alone can't reconstruct the silent index-driven growth between
    // mints/burns. A full fix would index LendingPool.ReserveDataUpdated for
    // the liquidityIndex and recompute balance = scaledBalance × index. For now
    // we keep nonStandardBalance (snapshot-time balanceOf is exact and cheap
    // — ~3 wallets × 1 call per 8h snapshot).
    token({
      address: ERC20_ADAI,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
      nonStandardBalance: true,
    }),
    // Aave V3 aEthUSDe receipt — same scaled-balance / silent-rebase mechanics
    // as aDAI. Same justification for keeping nonStandardBalance.
    token({
      address: ERC20_AETH_USDE,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_AAVE_V3_BLOCK,
      decimals: 18,
      nonStandardBalance: true,
    }),
    // Aave V3 aEthSUSDe receipt — Aave supply token for sUSDe. Same Aave
    // scaled-balance mechanics as aEthUSDe / aDAI, so nonStandardBalance.
    // 1 aEthSUSDe ≈ 1 sUSDe at the Aave reserve index, so pricing chains
    // through the existing sUSDe ERC4626 handler (added in liquidityHandlers
    // below).
    token({
      address: ERC20_AETH_SUSDE,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_AAVE_V3_BLOCK,
      decimals: 18,
      nonStandardBalance: true,
    }),
    // Aave V3 variable-debt receipts — liabilities (subtract from treasury MV).
    // Underlying tokens are 6-decimal USDC/USDT, so the debt tokens share those
    // decimals. Aave debt tokens also use scaled balances (variableBorrowIndex)
    // with silent accrual — same nonStandardBalance justification as aDAI.
    token({
      address: ERC20_VAR_DEBT_ETH_USDC,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_AAVE_V3_BLOCK,
      decimals: 6,
      isLiability: true,
      nonStandardBalance: true,
    }),
    token({
      address: ERC20_VAR_DEBT_ETH_USDT,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_AAVE_V3_BLOCK,
      decimals: 6,
      isLiability: true,
      nonStandardBalance: true,
    }),
    // Treasury classification: include ENA and sENA in market value, but
    // exclude both from liquid backing. sENA emits ERC20 Transfer on mint
    // and burn, so it uses the ordinary transfer ledger (not Erc4626Vault).
    token({
      address: ERC20_ENA,
      category: "Volatile",
      isLiquid: false,
      isBluechip: false,
      startBlock: ERC20_ENA_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_SENA,
      category: "Volatile",
      isLiquid: false,
      isBluechip: false,
      startBlock: ERC20_SENA_BLOCK,
      decimals: 18,
    }),
    // ERC4626 yield-bearing stables. Underlying price comes from Chainlink;
    // share→asset rate from `convertToAssets()` via Erc4626PriceHandler. Share
    // mints/burns are tracked event-driven via the Erc4626Vault handlers in
    // Erc20Transfers.ts — sDAI (and similar) emit only the ERC4626 Deposit
    // event on mint (no Transfer-from-zero), so the Erc4626 handler routes
    // Deposit (+shares to owner) / Withdraw (-shares from owner) through the
    // existing balance helper. Plain Transfer (wallet→wallet) still flows
    // through the TreasuryERC20 handler.
    token({
      address: ERC20_SDAI,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_SDAI_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_SUSDE,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_SUSDE_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_SUSDS,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_SUSDS_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_GAUNTLET_SUSDS_VAULT,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_GAUNTLET_SUSDS_VAULT_BLOCK,
      decimals: 18,
    }),
    // Convex staked-LP wrappers (POL category — protocol-owned liquidity).
    // Pricing routes through the underlying Curve LP via `remap` handlers.
    token({
      address: CONVEX_REWARD_OHM_ETH,
      category: "POL",
      isLiquid: false,
      isBluechip: false,
      startBlock: LP_CURVE_OHM_ETH_BLOCK,
      decimals: 18,
    }),
    token({
      address: CONVEX_REWARD_OHM_FRAXBP,
      category: "POL",
      isLiquid: false,
      isBluechip: false,
      startBlock: LP_CURVE_OHM_FRAXBP_BLOCK,
      decimals: 18,
    }),
    token({
      address: CONVEX_REWARD_FRAX_USDC,
      category: "POL",
      isLiquid: false,
      isBluechip: false,
      startBlock: LP_CURVE_FRAX_USDC_BLOCK,
      decimals: 18,
    }),
    // Aura vault wrappers (POL). Pricing routes through Balancer BPT remap.
    token({
      address: AURA_VAULT_OHM_WETH,
      category: "POL",
      isLiquid: false,
      isBluechip: false,
      startBlock: LP_BALANCER_OHM_WETH_BLOCK,
      decimals: 18,
    }),
    token({
      address: AURA_VAULT_OHM_DAI,
      category: "POL",
      isLiquid: false,
      isBluechip: false,
      startBlock: LP_BALANCER_OHM_DAI_BLOCK,
      decimals: 18,
    }),
    token({
      address: AURA_VAULT_OHM_DAI_WETH,
      category: "POL",
      isLiquid: false,
      isBluechip: false,
      startBlock: LP_BALANCER_OHM_DAI_WETH_BLOCK,
      decimals: 18,
    }),
    token({
      address: AURA_VAULT_OHM_WSTETH,
      category: "POL",
      isLiquid: false,
      isBluechip: false,
      startBlock: LP_BALANCER_OHM_WSTETH_BLOCK,
      decimals: 18,
    }),
    // WETH9 deposit/withdraw mutate balance without Transfer. Handled
    // event-driven by the Wrapped9 handlers in Erc20Transfers.ts (Deposit
    // = synthetic Transfer-in, Withdrawal = synthetic Transfer-out) so the
    // TokenBalance ledger stays in sync without a per-snapshot balanceOf call.
    token({
      address: ERC20_WETH,
      category: "Volatile",
      isLiquid: true,
      isBluechip: true,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_WSTETH,
      category: "Volatile",
      isLiquid: true,
      isBluechip: true,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_WEETH,
      category: "Volatile",
      isLiquid: true,
      isBluechip: true,
      startBlock: ERC20_WEETH_BLOCK,
      decimals: 18,
    }),
    // Long-tail volatiles (no hard-coded multiplier).
    token({
      address: ERC20_FXS,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_FXS_BLOCK,
      decimals: 18,
    }),
    // veFXS — vote-escrow FXS lock receipt. Held in VeFXS Allocator.
    // Categorized Volatile/isLiquid=false (legacy parity). balanceOf is the
    // boosted, decaying voting power (up to 4x the lock), so read the locked
    // FXS amount instead, as legacy getVeFXSAllocatorRecords did. The amount
    // still counts after the lock expires, until it's withdrawn. Priced 1:1
    // with FXS via the remap LiquidityHandler.
    token({
      address: ERC20_FXS_VE,
      category: "Volatile",
      isLiquid: false,
      isBluechip: false,
      startBlock: ERC20_FXS_VE_BLOCK,
      decimals: 18,
      positionRead: { method: "veFxs.lockedAmount", wallets: [VEFXS_ALLOCATOR] },
    }),
    // cvxCRV — Convex's liquid staked-CRV wrapper. Standard ERC20 (mints
    // emit Transfer), so the event-driven TokenBalance is correct — no
    // nonStandardBalance flag needed. Priced via cvxCRV-ETH UniV2 handler.
    token({
      address: ERC20_CVX_CRV,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_CVX_CRV_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_LDO,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_LQTY,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    // BTRFLY V1 is 9 decimals on-chain (matches OHM V1's decimals). Earlier
    // config carried decimals: 18 which made our balance computation off by
    // 10^9 — fixed.
    token({
      address: ERC20_BTRFLY_V1,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 9,
    }),
    // xBTRFLY V1 is also 9 decimals on-chain (same fix as BTRFLY V1). It's a
    // staking-rebase receipt — balanceOf accrues silently like sOHM, so
    // nonStandardBalance is the right call. Indexing the rebase event would
    // be ideal but Redacted V1 is dormant; not worth the build for a tiny
    // residual (~$400).
    token({
      address: ERC20_BTRFLY_V1_STAKED,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 9,
      nonStandardBalance: true,
    }),
    token({
      address: ERC20_BTRFLY_V2,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    // rlBTRFLY carries the legacy 0.89 illiquid multiplier (per inventory §2.2,
    // PriceHandlerCustomMapping legacy hard-code). Locking mints no Transfer
    // (the contract only emits Locked / Withdrawn), so the ledger never moves;
    // balanceOf returns the active locked amount.
    token({
      address: ERC20_BTRFLY_V2_RL,
      category: "Volatile",
      isLiquid: false,
      isBluechip: false,
      multiplier: "0.89",
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
      nonStandardBalance: true,
    }),
    // Tokens ported from legacy ERC20_TOKENS. Categories, liquidity and
    // multipliers match legacy.
    token({
      address: ERC20_FEI,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_UST,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_UST_BLOCK,
      lastActiveBlock: ERC20_UST_LAST_ACTIVE_BLOCK,
      decimals: 6,
    }),
    token({
      address: ERC20_WBTC,
      category: "Volatile",
      isLiquid: true,
      isBluechip: true,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 8,
    }),
    token({
      address: ERC20_TRIBE,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_TOKE,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_XSUSHI,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_BOND,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      multiplier: "0.77",
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_CVX,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_CVX_BLOCK,
      decimals: 18,
    }),
    // CvxLockerV2 emits no Transfer; balanceOf is the vote-locked CVX.
    token({
      address: ERC20_CVX_VL,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_CVX_VL_BLOCK,
      decimals: 18,
      nonStandardBalance: true,
    }),
    token({
      address: ERC20_AURA,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_AURA_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (SushiSwap SPELL-WETH), 7 daily slices. G2 pass: 0.08% per slice of 951k SPELL ($2.5k) at 16,900,000; 0.06% at 14,000,000. G3 n/a (no third party). (assessed 2026-10-26)
    token({
      address: ERC20_SPELL,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_SPELL_BLOCK,
      decimals: 18,
    }),
    // liquidity: illiquid. DEX: G2 fail (Balancer D2D-USDC 80/20 is the only market; a 71.4k PRIME slice of the 500k position moves it ~10% against 1.69M PRIME / $213 USDC at 26,277,686, ~5.3% at 13,900,000). G3 n/a (no passing path). (assessed 2026-10-26)
    token({
      address: ERC20_PRIME,
      category: "Volatile",
      isLiquid: false,
      isBluechip: false,
      startBlock: ERC20_PRIME_BLOCK,
      decimals: 18,
    }),
    // Until the Euler exploit (16,817,996):
    // liquidity: liquid. G1 pass: DEX (Uniswap V3 agEUR-USDC, $2.76M USDC at 15,000,000) or Angle redemption, 7 daily slices. G2 pass: ~0% per slice of 4.7k agEUR. G3 pass: Angle normal. (assessed 2026-12-01)
    // From the Euler exploit until the DAO sold the 33,010.53 agEUR through CoW on 2023-05-19 (dust after):
    // liquidity: illiquid. DEX: G2 fail (at 16,831,200 the 0.01% pool held $14k USDC and the 0.05% pool $1.8k against a 4.7k agEUR slice, with the two pools quoting 0.631 and 1.000). redeem: G3 fail (Angle paused minting and burning, reserves stuck in Euler). (assessed 2026-12-01)
    token({
      address: ERC20_AGEUR,
      category: "Volatile",
      isLiquid: true,
      illiquidFromBlock: EULER_EXPLOIT_BLOCK,
      isBluechip: false,
      startBlock: ERC20_AGEUR_BLOCK,
      decimals: 18,
    }),
    // Slices below are 1/7 of each token's peak position, quoted at blocks
    // where it was held (historical reserves or on-chain quotes).
    // liquidity: liquid. G1 pass: DEX (SushiSwap ALCX-WETH), 7 daily slices. G2 pass: 0.54% per slice of 488 ALCX ($97k) at 13,800,000; 0.55% ($7.5k) at 16,400,000. G3 n/a (no third party). (assessed 2026-11-17)
    token({
      address: ERC20_ALCX,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_ALCX_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (Curve CRV/ETH), 7 daily slices. G2 pass: 0.07% per slice of 59.4k CRV ($41k) at 15,000,000; 0.11% ($43k) at 16,400,000 (get_dy at the block). G3 n/a (no third party). (assessed 2026-11-17)
    token({
      address: ERC20_CRV,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_CRV_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (Balancer WETH-FDT 80/20, the only market), 7 daily slices. G2 pass: 1.22% per slice of the 12,282 FDT still in Treasury V2 ($1) at 26,436,000; 1.23% per slice of 55k FDT at 14,800,000. G3 n/a (no third party). The DAO wallet's 5M FDT (16,091,728 to 16,628,542, ~$12-20k) failed G2 at 16% per slice; the flag can't vary by block. (assessed 2026-11-17)
    token({
      address: ERC20_FDT,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_FDT_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (Uniswap V2 FOX-ETH), 7 daily slices. G2 pass: 0.59% per slice of 73.8k FOX ($32k) at 13,800,000; 0.44% ($2.9k) at 16,400,000. G3 n/a (no third party). (assessed 2026-11-17)
    token({
      address: ERC20_FOX,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_FOX_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (Uniswap V3 FPIS-FRAX 1%), 7 daily slices. G2 pass: 4.96% per slice of 8,369 FPIS ($23k) at 14,800,000; 3.63% ($9.8k) at 16,400,000 (QuoterV1 at the block). G3 n/a (no third party). (assessed 2026-11-17)
    token({
      address: ERC20_FPIS,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_FPIS_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (SushiSwap KP3R-WETH and Uniswap V3 KP3R-WETH 1%), 7 daily slices. G2 pass: 0.95% per slice of 197 KP3R ($72k) on SushiSwap alone at 14,400,000; at 16,400,000 ($13.6k) half a slice costs 1.97% on SushiSwap and 3.81% on Uniswap V3 (alone: 5.21% and 6.63%). G3 n/a (no third party). (assessed 2026-11-17)
    token({
      address: ERC20_KP3R,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_KP3R_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (SushiSwap SUSHI-WETH), 7 daily slices. G2 pass: 0.32% per slice of 1,041 SUSHI ($7.3k) at 14,000,000 and ($1.2k) at 16,400,000. G3 n/a (no third party). (assessed 2026-11-17)
    token({
      address: ERC20_SUSHI,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_SUSHI_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (SushiSwap SYN-WETH), 7 daily slices. G2 pass: 0.52% per slice of 6,953 SYN ($12k) at 13,800,000; 0.42% ($4.5k) at 16,400,000. G3 n/a (no third party). (assessed 2026-11-17)
    token({
      address: ERC20_SYN,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_SYN_BLOCK,
      decimals: 18,
    }),
    // liquidity: liquid. G1 pass: DEX (SushiSwap THOR-WETH), 7 daily slices. G2 pass: 1.88% per slice of 19.4k THOR ($15k) at 14,400,000; 1.19% ($5.5k) at 16,400,000. G3 n/a (no third party). (assessed 2026-11-17)
    token({
      address: ERC20_THOR,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_THOR_BLOCK,
      decimals: 18,
    }),
    // CvxLocker v1 emits no Transfer. Read lockedBalances().locked, not
    // balanceOf: balanceOf is voting weight and leaves out locks made in the
    // current epoch (810,426 vs 814,369.958 locked at block 13,958,400).
    // Expired CVX is the separate "Unlocked (vlCVX V1)" read. Only the CVX
    // allocator ever locked in it.
    // liquidity: illiquid. unlock: G1 fail (17-week lock, lockDuration 10,281,600s). DEX: G1 fail (non-transferable). G3 n/a (no passing path). (assessed 2026-10-26)
    token({
      address: ERC20_CVX_VL_V1,
      category: "Volatile",
      isLiquid: false,
      isBluechip: false,
      startBlock: ERC20_CVX_VL_V1_BLOCK,
      decimals: 18,
      positionRead: { method: "vlCvx.locked", wallets: [CONVEX_CVX_ALLOCATOR] },
    }),
    // vlAURA is valued from AuraLocker.lockedBalances, not balanceOf; the
    // definition carries its category and price path.
    token({
      address: ERC20_AURA_VL,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_AURA_VL_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_AURA_BAL,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_AURA_BAL_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_BAL,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    token({
      address: ERC20_BB_A_USD,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ERC20_BB_A_USD_BLOCK,
      decimals: 18,
    }),
    // cvxFRAX3CRV is held staked in Convex reward pools, valued from the
    // pool's balanceOf rather than the wallet ledger.
    token({
      address: ERC20_CVX_FRAX_3CRV,
      category: "Stable",
      isLiquid: true,
      isBluechip: false,
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
    // OHM V1 and V2 are tracked but value-excluded from treasury MV when held
    // by protocol wallets (multiplier 0). For the baseline, the protocol
    // wallet blacklist below excludes both from treasury balance entirely;
    // they get counted on the supply side.
    // OHM V1 mints with Transfer(OHM V1, to, amount), not from 0x0, so its
    // Erc20Supply needs mintsFromSelf.
    token({
      address: ERC20_OHM_V1,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      multiplier: "0",
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 9,
      mintsFromSelf: true,
    }),
    token({
      address: ERC20_OHM_V2,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      multiplier: "0",
      startBlock: ERC20_OHM_V2_BLOCK,
      decimals: 9,
    }),
    token({
      address: ERC20_GOHM,
      category: "Volatile",
      isLiquid: true,
      isBluechip: false,
      multiplier: "0",
      startBlock: ETHEREUM_START_BLOCK,
      decimals: 18,
    }),
  ],
  names,
  abbreviations,
  protocolAddresses: PROTOCOL_ADDRESSES,
  circulatingSupplyWallets: PROTOCOL_ADDRESSES,
  // Per inventory section 3: OHM V1/V2/gOHM held in protocol wallets is
  // excluded from treasury market value (counted on the supply side via
  // getTreasuryOHMRecords). Phase 4 follow-up will refine this once Bophades
  // dynamic wallets are wired (Buyback MS becomes IN the MV after block
  // 20514801 per OHM_IN_MARKET_VALUE_BLOCK).
  treasuryBlacklist: {
    [ERC20_OHM_V1]: PROTOCOL_ADDRESSES,
    [ERC20_OHM_V2]: PROTOCOL_ADDRESSES,
    [ERC20_GOHM]: PROTOCOL_ADDRESSES,
  },
  basePriceFeeds: {},
  coolerClearinghouses,
  makerDsr: {
    pot: MAKER_DSR_POT,
    depositToken: ERC20_DAI,
    startBlock: MAKER_DSR_START_BLOCK,
  },
  protocolPositions,
  liquidityPositions,
  incurDebt: { address: OLYMPUS_INCUR_DEBT, startBlock: OLYMPUS_INCUR_DEBT_BLOCK },
  lendingDeployments,
  treasuryOhmExtraWallets: [
    {
      address: OLYMPUS_ASSOCIATION,
      token: ERC20_OHM_V2,
      lastActiveBlock: OLYMPUS_ASSOCIATION_LAST_ACTIVE_BLOCK,
    },
    // The v1 CirculatingSupply oracle's nonCirculatingOHMAddresses, so v1
    // circulating supply matches its OHMCirculatingSupply() exactly. The DAO
    // wallet, also on the list, is a protocol wallet. Used before the oracle
    // existed (12,235,926) too. v1 bond depositories' vesting payouts stay
    // circulating, as the oracle had them.
    ...OHM_V1_NON_CIRCULATING.map((address) => ({ address, token: ERC20_OHM_V1 })),
  ],
  // Olympus Boosted Liquidity Vault registry (per inventory §8). The effect
  // iterates active vaults and reads getPoolOhmShare() per vault. Starts at
  // the registry's deployment (first code at 17,067,350); reads revert and
  // return empty before then. Legacy had no gate, so the earlier
  // OHM_INCUR_DEBT_BLOCK start dropped ~155k OHM of BLV supply in Apr-Jun 2023.
  blvRegistry: {
    address: addr("0x375E06C694B5E50aF8be8FB03495A612eA3e2275"),
    startBlock: 17_067_350,
  },
  // Olympus V1 BondManager + Gnosis EasyAuction. Drives the bond
  // pre-minted / vesting / vested supply rows. Indexer-side runtime is
  // gated by the BOND_MANAGER_BLOCK = 16_226_955.
  bondManager: {
    address: BOND_MANAGER,
    startBlock: 16_226_955,
  },
  // Additional OHM-equivalent tokens to count toward the TREASURY supply
  // bucket alongside `ohmToken` (= OHM V2). Legacy treasury subgraph
  // includes gOHM / sOHM V2 / sOHM V3 balances at protocol wallets here;
  // omitting them inflates historical `ohmBackedSupply` (~2.0M OHM gap
  // on 2024-10-01 traced entirely to ~9.4K gOHM held by protocol wallets
  // at that time, × ~213 sOHM-V3 index).
  treasuryOhmEquivalents: [
    {
      tokenAddress: ERC20_GOHM,
      decimals: 18,
      startBlock: ERC20_GOHM_TREASURY_START_BLOCK,
      convertVia: "gohm-index",
    },
    {
      tokenAddress: ERC20_SOHM_V3,
      decimals: 9,
      startBlock: ERC20_GOHM_TREASURY_START_BLOCK,
      convertVia: "direct",
    },
    {
      tokenAddress: ERC20_SOHM_V2,
      decimals: 9,
      startBlock: ERC20_SOHM_V2_TREASURY_START_BLOCK,
      convertVia: "direct",
    },
  ],
  // OHM V1 → V2 migration offset. Per inventory §7: 2013 × sOHM-V3 index
  // OHM is subtracted from total supply between [14_381_564, 24_550_660)
  // to account for stranded gOHM pre-minted for OHM V1 LP migrations.
  migrationOffset: {
    migrationContract: MIGRATION_CONTRACT,
    sOhmAddress: ERC20_SOHM_V3,
    offsetOhm: "2013",
    startBlock: 14_381_564,
    endBlock: 24_550_660,
  },
  preV3SOhm: { v1: ERC20_SOHM_V1, v2: ERC20_SOHM_V2 },
  // Olympus staking contracts (per inventory §8 + Constants.ts:139-143). The
  // APY effect reads the per-epoch distribution from whichever versions are
  // active at the snapshot block (V1 always tried; V2/V3 gated).
  stakingContracts: {
    v1: addr("0x0822f3c03dcc24d200aff33493dc08d0e1f274a2"),
    v2: addr("0xfd31c7d00ca47653c6ce64af53c1571f9c36566a"),
    v2StartBlock: 12_622_679,
    v3: addr("0xB63cac384247597756545b500253ff8E607a8020"),
    v3StartBlock: 13_804_019,
  },
  // UniV3 NonfungiblePositionManager (per inventory §5). Treasury POL via
  // UniV3 NFTs (WETH-OHM, OHM-sUSDS) is enumerated per snapshot.
  univ3PositionManager: {
    address: addr("0xC36442b4a4522E871399CD717aBDD847Ab11FE88"),
    startBlock: ERC20_OHM_V2_BLOCK,
  },
  liquidityHandlers,
  ownedLiquidityHandlers,
};
