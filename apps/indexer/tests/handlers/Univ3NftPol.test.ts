import BigNumber from "bignumber.js";
import type { EvmOnBlockContext } from "envio";
import type { PublicClient } from "viem";
import { describe, expect, test, vi } from "vitest";

import { pushUniv3NftPol, univ3PoolKey } from "../../src/handlers/Univ3NftPol";
import { ETHEREUM } from "../../src/snapshot/chains/ethereum";
import type { SerializedTokenRecord, SerializedTokenSupply } from "../../src/snapshot/types";

vi.mock("../../src/pricing", () => ({
  getPrice: vi.fn(async () => ({ price: new BigNumber(1) })),
}));

const ohm = "0x64aa3364f17a4d01c6f1751fd97c2bd3d7e7f1d5";
const weth = "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2";
const pool03 = "0x88051b0eea095007d3bef21ab287be961f3d8598";
const pool1 = "0x584ec2562b937c4ac0452184d8d83346382b5d3a";
// Synthetic amounts/prices exercise production routing; not a live NFT valuation.
const position = (fee: number) => ({
  token0: ohm,
  token1: weth,
  fee,
  tickLower: -1000,
  tickUpper: 1000,
  liquidity: "1000000000000000000",
});

async function snapshot(fees: number[]) {
  const get = vi.fn(async (id: string) => ({
    sqrtPriceX96: id.endsWith(pool1) ? (2n ** 96n * 101n) / 100n : 2n ** 96n,
  }));
  const context = {
    effect: vi.fn(async () => ({ positions: fees.map(position) })),
    Univ3PoolState: { get },
  };
  const records: SerializedTokenRecord[] = [];
  const supplies: SerializedTokenSupply[] = [];
  await pushUniv3NftPol(
    context as unknown as EvmOnBlockContext,
    { ...ETHEREUM, protocolAddresses: [ETHEREUM.protocolAddresses[0]] },
    {} as PublicClient,
    records,
    supplies,
    1_790_460_000n,
    26_000_000n,
  );
  return { records, supplies, get };
}

describe("fee-aware UniV3 POL", () => {
  test("normalizes pair order and case without collapsing fee tiers", () => {
    expect(univ3PoolKey([ohm, weth], 3000)).not.toBe(univ3PoolKey([ohm, weth], 10000));
    expect(univ3PoolKey([ohm.toUpperCase(), weth], 10000)).toBe(univ3PoolKey([weth, ohm], 10000));
  });

  test("uses each fee tier's pool state and emits separate POL and supply records", async () => {
    const { records, supplies, get } = await snapshot([3000, 10000]);
    expect(get.mock.calls.map(([id]) => id)).toEqual([`1-${pool03}`, `1-${pool1}`]);
    expect(records.map((record) => record.tokenAddress)).toEqual([pool03, pool1]);
    expect(records.map((record) => record.token)).toEqual([
      "UniswapV3 0.3% WETH-OHM",
      "UniswapV3 1% WETH-OHM",
    ]);
    expect(supplies).toHaveLength(2);
    expect(records[0].value).not.toBe(records[1].value);
  });

  test("does not value an unknown fee tier against another pool for the same pair", async () => {
    const { records, supplies, get } = await snapshot([500]);
    expect(records).toEqual([]);
    expect(supplies).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  test("aggregates multiple NFTs only within their matching pool", async () => {
    const single = await snapshot([10000]);
    const multiple = await snapshot([10000, 10000]);
    expect(multiple.records).toHaveLength(1);
    expect(new BigNumber(multiple.records[0].value).toString()).toBe(
      new BigNumber(single.records[0].value).times(2).toString(),
    );
    expect(multiple.supplies).toHaveLength(1);
  });

  test("the new 1% pool is POL, not a price-oracle candidate", () => {
    expect(ETHEREUM.ownedLiquidityHandlers.some((handler) => handler.id === pool1)).toBe(true);
    expect(ETHEREUM.liquidityHandlers.some((handler) => handler.id === pool1)).toBe(false);
  });
});

describe("Ethereum OHM/sUSDe Treasury POL", () => {
  const pool = "0xb7b56800403618db5a7182abf5caca434f61b99f";
  const wallet = "0x245cc372c84b3645bf0ffe6538620b04a217988b";
  // Initialize and Mint, NFT 1414398, tx 0xa5c5789dabc75df3752d32b958e64b8f0b26c5d841a6b7404ce11b26d784fe91.
  const initial = 8684944732655275222395949259970834n;
  const mint = {
    ...position(3000),
    token1: "0x9d39a5de30e57443bff2a8307a4256c8797a3497",
    tickLower: 229740,
    tickUpper: 232020,
    liquidity: "16855440694951899050",
  };

  async function read(positions: (typeof mint)[], sqrtPriceX96 = initial, block = 26_545_939n) {
    const records: SerializedTokenRecord[] = [];
    const supplies: SerializedTokenSupply[] = [];
    const get = vi.fn(async (id: string) => (id === "1-" + pool ? { sqrtPriceX96 } : undefined));
    await pushUniv3NftPol(
      {
        effect: async () => ({ positions }),
        Univ3PoolState: { get },
      } as unknown as EvmOnBlockContext,
      { ...ETHEREUM, protocolAddresses: [wallet] },
      {} as PublicClient,
      records,
      supplies,
      1_796_256_695n,
      block,
    );
    return { records, supplies };
  }

  test("registers the DAO position without changing price discovery", async () => {
    expect(ETHEREUM.protocolAddresses).toContain(wallet);
    expect(ETHEREUM.liquidityHandlers.some((h) => h.id === pool)).toBe(false);
    expect(ETHEREUM.ownedLiquidityHandlers.find((h) => h.id === pool)).toMatchObject({
      fee: 3000,
      startBlock: 26545939,
    });
    const { records, supplies } = await read([mint]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      tokenAddress: pool,
      token: "UniswapV3 OHM-sUSDe",
      sourceAddress: wallet,
    });
    // Unit-price mock isolates share amounts and decimal normalization.
    expect(Number(records[0].valueExcludingOhm)).toBeCloseTo(198199.8, 4);
    expect(Number(records[0].multiplier)).toBe(1);
    expect(supplies).toHaveLength(0);
  });

  test("omits absent, withdrawn and other-fee positions", async () => {
    expect(await read([], initial, 26545938n)).toEqual({ records: [], supplies: [] });
    expect(
      await read([
        { ...mint, liquidity: "0" },
        { ...mint, fee: 500 },
      ]),
    ).toEqual({ records: [], supplies: [] });
  });

  test("aggregates in-range NFTs once and excludes OHM from backing", async () => {
    const mid = 8200000000000000000000000000000000n;
    const single = await read([mint], mid);
    const { records, supplies } = await read([mint, mint], mid);
    expect(records).toHaveLength(1);
    expect(supplies).toHaveLength(1);
    expect(Number(records[0].valueExcludingOhm)).toBeGreaterThan(0);
    expect(Number(records[0].valueExcludingOhm)).toBeLessThan(Number(records[0].value));
    expect(Number(records[0].valueExcludingOhm)).toBeCloseTo(
      2 * Number(single.records[0].valueExcludingOhm),
      5,
    );
  });
});
