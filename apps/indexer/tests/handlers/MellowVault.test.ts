import type { EvmOnBlockContext } from "envio";
import type { PublicClient } from "viem";
import { describe, expect, test, vi } from "vitest";
import {
  pushTokenBalanceRecords,
  pushTotalSupply,
  pushTreasuryOhm,
} from "../../src/handlers/BlockHandlers";
import {
  type MellowPosition,
  pushMellowRecords,
  valueMellowPosition,
} from "../../src/handlers/MellowVault";
import { ETHEREUM } from "../../src/snapshot/chains/ethereum";
import { ROBINHOOD, ROBINHOOD_START_BLOCK } from "../../src/snapshot/chains/robinhood";
import { aggregateAcrossChains, computePerChainAggregate } from "../../src/snapshot/global";
import type { SerializedTokenRecord, SerializedTokenSupply } from "../../src/snapshot/types";

// Historical live oracle anchor: Robinhood block 65041639. Balance scenarios
// below are synthetic lifecycle fixtures, not claims that Olympus held shares.
const NOW = 1789615368;
// rUSDG shares / USDG assets, as registered in the Robinhood token definitions.
const USDG_VAULT = { shares: 18, asset: 6 };
const position = (overrides: Partial<MellowPosition> = {}): MellowPosition => ({
  shares: "1000000000000000000",
  priceD18: "988781355978366146250746960814",
  reportTimestamp: 1789551327,
  suspicious: false,
  requests: [],
  ...overrides,
});

describe("Mellow net claim valuation", () => {
  test("inverts the real report with 18/6 decimals", () => {
    const v = valueMellowPosition(position(), 0, NOW, USDG_VAULT);
    expect(v.rate.toNumber()).toBeCloseTo(1.011345929971074, 12);
    expect(v.shares.toString()).toBe("1");
  });
  test("zero holdings do not need a price", () => {
    const v = valueMellowPosition(
      position({ shares: "0", priceD18: "0", reportTimestamp: 0 }),
      0,
      NOW,
      USDG_VAULT,
    );
    expect(v.shares.plus(v.pendingShares).plus(v.fixedAssets).toString()).toBe("0");
  });
  test.each([
    { priceD18: "0" },
    { suspicious: true },
    { reportTimestamp: NOW + 1 },
    { reportTimestamp: 0 },
  ])("rejects unusable NAV instead of silently publishing zero: %o", (override) => {
    expect(() => valueMellowPosition(position(override), 0, NOW, USDG_VAULT)).toThrow(/oracle/);
  });
  test("accepts a stale historical report rather than halting replay", () => {
    expect(() =>
      valueMellowPosition(position({ reportTimestamp: NOW - 89_045 }), 0, NOW, USDG_VAULT),
    ).not.toThrow();
  });
  test("locked redemption shares use NAV, with the post-fee share amount exactly once", () => {
    const v = valueMellowPosition(
      position({
        shares: "0",
        requests: [
          { timestamp: 200, shares: "990000000000000000", assets: "0", isClaimable: false },
        ],
      }),
      100,
      NOW,
      USDG_VAULT,
    );
    expect(v.shares.toString()).toBe("0");
    expect(v.pendingShares.toString()).toBe("0.99");
    expect(v.fixedAssets.toString()).toBe("0");
  });
  test("priced redemption remains fixed even before liquidity is claimable", () => {
    const v = valueMellowPosition(
      position({
        shares: "0",
        priceD18: "0",
        requests: [
          { timestamp: 100, shares: "1000000000000000000", assets: "1005000", isClaimable: false },
        ],
      }),
      100,
      NOW,
      USDG_VAULT,
    );
    expect(v.pendingShares.toString()).toBe("0");
    expect(v.fixedAssets.toString()).toBe("1.005");
  });
  test("processed zero-asset dust is not resurrected as pending NAV", () => {
    const v = valueMellowPosition(
      position({
        shares: "0",
        requests: [{ timestamp: 100, shares: "1", assets: "0", isClaimable: false }],
      }),
      100,
      NOW,
      USDG_VAULT,
    );
    expect(v.pendingShares.plus(v.fixedAssets).toString()).toBe("0");
  });
  test("missing queue history fails closed", () => {
    expect(() =>
      valueMellowPosition(
        position({ requests: [{ timestamp: 100, shares: "1", assets: "1", isClaimable: true }] }),
        0,
        NOW,
        USDG_VAULT,
      ),
    ).toThrow(/history/);
  });
});

describe("Robinhood snapshot integration", () => {
  const block = BigInt(ROBINHOOD_START_BLOCK);
  const client = {} as PublicClient;
  function context(p: MellowPosition) {
    return {
      effect: vi.fn(async () => p),
      MellowQueueState: { get: vi.fn(async () => undefined) },
    };
  }
  test("pre-start makes no contract/effect calls", async () => {
    const ctx = context(position());
    const records: SerializedTokenRecord[] = [];
    await pushMellowRecords(
      ctx as unknown as EvmOnBlockContext,
      ROBINHOOD,
      client,
      records,
      BigInt(NOW),
      block - 1n,
    );
    expect(ctx.effect).not.toHaveBeenCalled();
    expect(records).toEqual([]);
  });
  test("empty baseline emits no phantom records", async () => {
    const ctx = context(position({ shares: "0" }));
    const records: SerializedTokenRecord[] = [];
    await pushMellowRecords(
      ctx as unknown as EvmOnBlockContext,
      ROBINHOOD,
      client,
      records,
      BigInt(NOW),
      block,
    );
    expect(records).toEqual([]);
  });
  test("registered rUSDG routes to its adapter and reaches global totals once", async () => {
    const records: SerializedTokenRecord[] = [];
    // USDG stays registered (the adapter reads its decimals) but the wallet holds none.
    const ctx = {
      effect: vi.fn(async (effect: { name: string }) =>
        effect.name === "readErc20BalanceOf" ? "0" : position(),
      ),
      MellowQueueState: { get: vi.fn(async () => undefined) },
    };
    await pushTokenBalanceRecords(
      ctx as unknown as EvmOnBlockContext,
      ROBINHOOD,
      client,
      records,
      BigInt(NOW),
      block,
    );
    expect(
      ctx.effect.mock.calls.filter(([effect]) => effect.name === "readMellowPosition"),
    ).toHaveLength(1);
    expect(records).toHaveLength(1);
    const chain = computePerChainAggregate(
      4663,
      "Robinhood",
      "2026-09-17",
      block,
      BigInt(NOW),
      records,
      [],
    );
    const total = aggregateAcrossChains("2026-09-17", [chain]);
    expect(total.treasuryMarketValue.toNumber()).toBeCloseTo(1.011345929971074, 12);
    expect(total.treasuryLiquidBacking.toNumber()).toBeCloseTo(1.011345929971074, 12);
    expect(records[0].isLiquid).toBe(true);
    expect(records[0].sourceAddress).toBe(ROBINHOOD.protocolAddresses[0]);
    expect(Number(records[0].value)).toBeCloseTo(1.011345929971074, 12);
  });
  test("a treasury-only chain never invents OHM supply", async () => {
    const supplies: SerializedTokenSupply[] = [];
    await pushTotalSupply({} as EvmOnBlockContext, ROBINHOOD, supplies, BigInt(NOW), block);
    await pushTreasuryOhm({} as EvmOnBlockContext, ROBINHOOD, supplies, BigInt(NOW), block);
    expect(supplies).toEqual([]);
  });
  test.each([
    { timestamp: 200, shares: "990000000000000000", assets: "0", isClaimable: false },
    { timestamp: 100, shares: "1000000000000000000", assets: "1005000", isClaimable: false },
    { timestamp: 100, shares: "1000000000000000000", assets: "1005000", isClaimable: true },
  ])("redemption exposure stays liquid during the cooling-off period: %o", async (request) => {
    const records: SerializedTokenRecord[] = [];
    const ctx = {
      ...context(position({ shares: "0", requests: [request] })),
      MellowQueueState: { get: vi.fn(async () => ({ handledTimestamp: 100n })) },
    };
    await pushMellowRecords(
      ctx as unknown as EvmOnBlockContext,
      ROBINHOOD,
      client,
      records,
      BigInt(NOW),
      block,
    );
    expect(records).toHaveLength(1);
    expect(records[0].isLiquid).toBe(true);
    const aggregate = computePerChainAggregate(
      4663,
      "Robinhood",
      "2026-09-17",
      block,
      BigInt(NOW),
      records,
      [],
    );
    expect(aggregate.treasuryMarketValue.gt(0)).toBe(true);
    expect(aggregate.treasuryLiquidBacking.toString()).toBe(
      aggregate.treasuryMarketValue.toString(),
    );
  });
  test("completed redemption is idle USDG with no residual claim", async () => {
    const records: SerializedTokenRecord[] = [];
    const idleContext = {
      effect: vi.fn(async (effect: { name: string }) =>
        effect.name === "readErc20BalanceOf" ? "1005000" : position({ shares: "0", requests: [] }),
      ),
      MellowQueueState: { get: vi.fn(async () => undefined) },
    };
    await pushTokenBalanceRecords(
      idleContext as unknown as EvmOnBlockContext,
      ROBINHOOD,
      client,
      records,
      BigInt(NOW),
      block,
    );
    expect(records).toHaveLength(1);
    expect(records[0].value).toBe("1.005");
    expect(records[0].isLiquid).toBe(true);
  });
  test("one token pass includes idle USDG, wallet shares and both queue states once", async () => {
    const records: SerializedTokenRecord[] = [];
    const p = position({
      requests: [
        { timestamp: 200, shares: "990000000000000000", assets: "0", isClaimable: false },
        { timestamp: 100, shares: "1000000000000000000", assets: "1005000", isClaimable: false },
      ],
    });
    const ctx = {
      effect: vi.fn(async (effect: { name: string }) =>
        effect.name === "readErc20BalanceOf" ? "10000000" : p,
      ),
      MellowQueueState: { get: vi.fn(async () => ({ handledTimestamp: 100n })) },
    };
    await pushTokenBalanceRecords(
      ctx as unknown as EvmOnBlockContext,
      ROBINHOOD,
      client,
      records,
      BigInt(NOW),
      block,
    );
    expect(ctx.effect).toHaveBeenCalledTimes(2);
    expect(records).toHaveLength(4);
    expect(new Set(records.map((record) => record.id)).size).toBe(4);
    const aggregate = computePerChainAggregate(
      4663,
      "Robinhood",
      "2026-09-17",
      block,
      BigInt(NOW),
      records,
      [],
    );
    expect(aggregate.treasuryMarketValue.toNumber()).toBeCloseTo(
      10 + 1.99 * 1.011345929971074 + 1.005,
      10,
    );
    expect(aggregate.treasuryLiquidBacking.toString()).toBe(
      aggregate.treasuryMarketValue.toString(),
    );
    expect(records.filter((record) => record.isLiquid)).toHaveLength(4);
    expect(records.find((record) => record.token === "rUSDG - Pending redemption")?.isLiquid).toBe(
      true,
    );
    expect(
      records.find((record) => record.token === "USDG - Mellow redemption claim")?.isLiquid,
    ).toBe(true);
  });
  test.each([NOW - 60, NOW - 30 * 86400])(
    "NAV age %s preserves liquid classification without halting replay",
    async (reportTimestamp) => {
      const records: SerializedTokenRecord[] = [];
      await pushMellowRecords(
        context(position({ reportTimestamp })) as unknown as EvmOnBlockContext,
        ROBINHOOD,
        client,
        records,
        BigInt(NOW),
        block,
      );
      expect(records).toHaveLength(1);
      expect(Number(records[0].value)).toBeCloseTo(1.011345929971074, 12);
      expect(records[0].isLiquid).toBe(true);
    },
  );
  test("mixed fixed claims split by claimability without counting principal twice", async () => {
    const records: SerializedTokenRecord[] = [];
    const ctx = {
      ...context(
        position({
          shares: "0",
          priceD18: "0",
          reportTimestamp: 0,
          requests: [
            { timestamp: 99, shares: "1000000000000000000", assets: "1005000", isClaimable: false },
            { timestamp: 100, shares: "2000000000000000000", assets: "2010000", isClaimable: true },
          ],
        }),
      ),
      MellowQueueState: { get: vi.fn(async () => ({ handledTimestamp: 100n })) },
    };
    await pushMellowRecords(
      ctx as unknown as EvmOnBlockContext,
      ROBINHOOD,
      client,
      records,
      BigInt(NOW),
      block,
    );
    expect(records).toHaveLength(2);
    expect(new Set(records.map((record) => record.id)).size).toBe(2);
    expect(records.map((record) => [record.balance, record.isLiquid])).toEqual([
      ["1.005", true],
      ["2.01", true],
    ]);
    const aggregate = computePerChainAggregate(
      4663,
      "Robinhood",
      "2026-09-17",
      block,
      BigInt(NOW),
      records,
      [],
    );
    expect(aggregate.treasuryMarketValue.toString()).toBe("3.015");
    expect(aggregate.treasuryLiquidBacking.toString()).toBe("3.015");
  });
  test("claimable-to-idle transition preserves backing with no residual claim", async () => {
    const totals: string[] = [];
    for (const claimed of [false, true]) {
      const records: SerializedTokenRecord[] = [];
      const ctx = {
        effect: vi.fn(async (effect: { name: string }) =>
          effect.name === "readErc20BalanceOf"
            ? claimed
              ? "1005000"
              : "0"
            : position({
                shares: "0",
                requests: claimed
                  ? []
                  : [
                      {
                        timestamp: 100,
                        shares: "1000000000000000000",
                        assets: "1005000",
                        isClaimable: true,
                      },
                    ],
              }),
        ),
        MellowQueueState: { get: vi.fn(async () => ({ handledTimestamp: 100n })) },
      };
      await pushTokenBalanceRecords(
        ctx as unknown as EvmOnBlockContext,
        ROBINHOOD,
        client,
        records,
        BigInt(NOW),
        block,
      );
      expect(records).toHaveLength(1);
      const aggregate = computePerChainAggregate(
        4663,
        "Robinhood",
        "2026-09-17",
        block,
        BigInt(NOW),
        records,
        [],
      );
      expect(aggregate.treasuryMarketValue.toString()).toBe("1.005");
      totals.push(aggregate.treasuryLiquidBacking.toString());
    }
    expect(totals).toEqual(["1.005", "1.005"]);
  });
  test("coverage reports absent configured chains without a separate date calendar", () => {
    expect(aggregateAcrossChains("2026-09-16", []).chainsMissing).toContain(4663);
    expect(aggregateAcrossChains("2026-09-17", []).chainsMissing).toContain(4663);
  });
});

test("MUSDep values 18-decimal USDe claims separately from live shares", () => {
  const values = valueMellowPosition(
    {
      shares: "1000000000000000000",
      priceD18: "800000000000000000",
      reportTimestamp: NOW,
      suspicious: false,
      requests: [{ timestamp: NOW, shares: "0", assets: "2500000000000000000", isClaimable: true }],
    },
    NOW,
    NOW,
    { shares: 18, asset: 18 },
  );
  expect(values.rate.toFixed()).toBe("1.25");
  expect(values.fixedAssets.toFixed()).toBe("2.5");
  expect(values.claimableAssets.toFixed()).toBe("2.5");
  expect(values.pendingShares.toFixed()).toBe("0");
});

describe("Ethereum MUSDep snapshot records", () => {
  const vault = (() => {
    if (!ETHEREUM.mellowVault) throw new Error("Ethereum Mellow vault is not configured");
    return ETHEREUM.mellowVault;
  })();
  const wallet = "0x245cc372c84b3645bf0ffe6538620b04a217988b";
  // Nominal USDe price isolates labels, units and liquidity from pool pricing.
  const config = {
    ...ETHEREUM,
    protocolAddresses: [wallet],
    liquidityHandlers: [{ kind: "stable" as const, id: "usde-nominal-usd", tokens: [vault.asset] }],
  };
  const lifecycle = position({
    priceD18: "800000000000000000",
    reportTimestamp: NOW,
    requests: [
      { timestamp: 200, shares: "500000000000000000", assets: "0", isClaimable: false },
      { timestamp: 100, shares: "1", assets: "2000000000000000000", isClaimable: false },
      { timestamp: 100, shares: "1", assets: "3000000000000000000", isClaimable: true },
    ],
  });
  async function read(tokens = config.tokens) {
    const records: SerializedTokenRecord[] = [];
    await pushMellowRecords(
      {
        effect: vi.fn(async () => lifecycle),
        MellowQueueState: { get: vi.fn(async () => ({ handledTimestamp: 100n })) },
      } as unknown as EvmOnBlockContext,
      { ...config, tokens },
      {} as PublicClient,
      records,
      BigInt(NOW),
      BigInt(vault.startBlock),
    );
    return records;
  }

  test("labels, units and liquidity come from the token definitions", async () => {
    const records = await read();
    expect(records.map((r) => [r.token, r.tokenAddress, r.balance, r.rate, r.isLiquid])).toEqual([
      ["Mellow USDe+ (MUSDep)", vault.shares, "1", "1.25", false],
      ["MUSDep - Pending redemption", vault.shares, "0.5", "1.25", false],
      ["USDe - Mellow redemption claim", vault.asset, "2", "1", false],
      ["USDe - Mellow claimable redemption", vault.asset, "3", "1", false],
    ]);
    const aggregate = computePerChainAggregate(
      1,
      "Ethereum",
      "2026-09-17",
      BigInt(vault.startBlock),
      BigInt(NOW),
      records,
      [],
    );
    expect(aggregate.treasuryMarketValue.toString()).toBe("6.875");
    expect(aggregate.treasuryLiquidBacking.toString()).toBe("0");
  });

  test("liquidity follows the share token definition, not the asset or its decimals", async () => {
    const records = await read(
      config.tokens.map((token) =>
        token.address === vault.shares ? { ...token, isLiquid: true } : token,
      ),
    );
    expect(records).toHaveLength(4);
    expect(records.every((record) => record.isLiquid)).toBe(true);
  });

  test("an unregistered vault token fails closed instead of assuming 18 decimals", async () => {
    await expect(
      read(config.tokens.filter((token) => token.address !== vault.asset)),
    ).rejects.toThrow(/registered/);
  });
});

test("Robinhood share label is unchanged by the abbreviation split", async () => {
  const records: SerializedTokenRecord[] = [];
  await pushMellowRecords(
    {
      effect: vi.fn(async () => position()),
      MellowQueueState: { get: vi.fn(async () => undefined) },
    } as unknown as EvmOnBlockContext,
    ROBINHOOD,
    {} as PublicClient,
    records,
    BigInt(NOW),
    BigInt(ROBINHOOD_START_BLOCK),
  );
  expect(records.map((record) => record.token)).toEqual(["Mellow USDG Yield Vault (rUSDG)"]);
});
