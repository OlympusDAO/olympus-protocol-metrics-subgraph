import { parseAbi } from "viem";

// Verified Robinhood implementations: see docs/robinhood-mellow-integration.md.
// Ethereum MUSDep runs the same share manager and redeem queue bytecode
// behind 0x000000000c79d2b5cd58ae545afc83030233d7b6 (runtime SHA-256
// 4133a63d48e447364b8384694f1f05c025c748c6e55694e4140ab879ca962322) and
// 0x000000000c139266ba06170ed1deaca6d11903c1 (runtime SHA-256
// 9aa40259b94e71477ff8dc15cc6f8a7e065c1601dd3c43d663dd2bb81a68b2da). Its oracle implementation
// 0x0000000f0d3d1c31b72368366a4049c05e291d58 differs from Robinhood's and
// returns the same getReport shape. A claim removes the request from
// requestsOf: tx 0x1e538185e0e6e25887c1f9a5a09fa445df8eecda05115d63b153d969c337678c,
// read at Ethereum blocks 26,650,700 and 26,650,701.
export const MELLOW_ABI = parseAbi([
  "function sharesOf(address account) view returns (uint256)",
  "function getReport(address asset) view returns (uint224 priceD18, uint32 timestamp, bool isSuspicious)",
  "function requestsOf(address account, uint256 offset, uint256 limit) view returns ((uint256 timestamp, uint256 shares, bool isClaimable, uint256 assets)[] requests)",
]);
