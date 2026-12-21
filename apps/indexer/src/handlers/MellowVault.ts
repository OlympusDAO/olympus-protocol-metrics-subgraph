import BigNumber from "bignumber.js";
import { type EvmOnBlockContext, indexer } from "envio";
import type { PublicClient } from "viem";
import { readMellowPosition } from "../effects/mellow";
import { getPrice } from "../pricing";
import { addr, getTokenDecimals } from "../snapshot/math";
import { createTokenRecord, getContractName, getTokenDefinition } from "../snapshot/records";
import type { ChainConfig, SerializedTokenRecord } from "../snapshot/types";

indexer.onEvent(
  { contract: "MellowRedeemQueue", event: "ReportHandled" },
  async ({ event, context }) => {
    const id = `${context.chain.id}-${event.srcAddress.toLowerCase()}`;
    const value = {
      id,
      handledTimestamp: BigInt(event.params.timestamp),
      block: BigInt(event.block.number),
    };
    context.MellowQueueState.set(value);
    context.MellowQueueUpdate.set({
      ...value,
      id: `${id}-${event.block.number}-${event.logIndex}`,
    });
  },
);

export type MellowPosition = {
  shares: string;
  priceD18: string;
  reportTimestamp: number;
  suspicious: boolean;
  requests: { timestamp: number; shares: string; assets: string; isClaimable: boolean }[];
};

/**
 * Split a wallet position into mutually exclusive claims. pendingShares are
 * post-redemption-fee shares locked in requests not yet priced by ReportHandled;
 * they float with NAV and are no longer part of wallet shares. fixedAssets are
 * asset amounts already priced by ReportHandled, even if not yet claimable. They
 * do not reprice with NAV. Claimed requests disappear and become idle assets.
 * Inputs use raw share / asset units at the given token decimals; outputs use
 * whole units and assets per share.
 */
export function valueMellowPosition(
  position: MellowPosition,
  handledTimestamp: number,
  timestamp: number,
  decimals: { shares: number; asset: number },
) {
  const shareUnit = new BigNumber(10).pow(decimals.shares);
  const assetUnit = new BigNumber(10).pow(decimals.asset);
  let pendingShares = new BigNumber(0);
  let fixedAssets = new BigNumber(0);
  let claimableAssets = new BigNumber(0);
  for (const request of position.requests) {
    if (request.timestamp <= handledTimestamp) {
      // Includes a processed zero-asset/dust claim, even before it is claimable.
      fixedAssets = fixedAssets.plus(request.assets);
      if (request.isClaimable) claimableAssets = claimableAssets.plus(request.assets);
    } else {
      if (request.isClaimable || new BigNumber(request.assets).gt(0))
        throw new Error("Missing Mellow ReportHandled history");
      pendingShares = pendingShares.plus(request.shares);
    }
  }
  const shares = new BigNumber(position.shares);
  const needsNav = shares.plus(pendingShares).gt(0);
  let rate = new BigNumber(0);
  if (needsNav) {
    const price = new BigNumber(position.priceD18);
    if (
      !price.isFinite() ||
      price.lte(0) ||
      position.suspicious ||
      position.reportTimestamp <= 0 ||
      position.reportTimestamp > timestamp
    ) {
      throw new Error("Invalid Mellow oracle report; refusing incomplete treasury snapshot");
    }
    // sharesRaw = assetsRaw * priceD18 / 1e18, so whole assets per whole share
    // = 1e18 * shareUnit / (priceD18 * assetUnit).
    rate = new BigNumber(10).pow(18).times(shareUnit).div(price.times(assetUnit));
  }
  return {
    shares: shares.div(shareUnit),
    pendingShares: pendingShares.div(shareUnit),
    fixedAssets: fixedAssets.div(assetUnit),
    claimableAssets: claimableAssets.div(assetUnit),
    rate,
  };
}

/**
 * Emit mutually exclusive held-share and redemption-claim records at a pinned block.
 * Decimals, labels and liquidity come from the chain's token definitions and
 * name tables for the vault's share and asset tokens. Every record takes the
 * share token's liquidity: a queued or claimable redemption is still a claim on
 * the vault, so a temporary cooling-off period does not change it.
 * Pre-start/zero emit no records.
 */
export async function pushMellowRecords(
  context: EvmOnBlockContext,
  config: ChainConfig,
  client: PublicClient,
  records: SerializedTokenRecord[],
  timestamp: bigint,
  blockNumber: bigint,
): Promise<void> {
  const vault = config.mellowVault;
  if (!vault || blockNumber < BigInt(vault.startBlock)) return;
  const sharesDefinition = getTokenDefinition(config, vault.shares);
  if (!sharesDefinition || !getTokenDefinition(config, vault.asset))
    throw new Error("Mellow vault share and asset tokens must be registered");
  const decimals = {
    shares: getTokenDecimals(config.tokens, vault.shares),
    asset: getTokenDecimals(config.tokens, vault.asset),
  };
  const sharesLabel = getTokenLabel(config, vault.shares);
  const assetLabel = getTokenLabel(config, vault.asset);
  const state = await context.MellowQueueState.get(`${config.chainId}-${vault.redeemQueue}`);
  for (const wallet of config.protocolAddresses) {
    const position = await context.effect(readMellowPosition, {
      chainId: config.chainId,
      wallet,
      atBlock: Number(blockNumber),
    });
    const values = valueMellowPosition(
      position,
      Number(state?.handledTimestamp ?? 0n),
      Number(timestamp),
      decimals,
    );
    if (values.shares.isZero() && values.pendingShares.isZero() && values.fixedAssets.isZero())
      continue;
    const assetPrice = (await getPrice(config, context, client, vault.asset, blockNumber, null))
      .price;
    if (assetPrice.lte(0)) throw new Error("Missing Mellow underlying valuation");
    for (const [name, address, rate, balance] of [
      [
        getContractName(config, vault.shares),
        vault.shares,
        values.rate.times(assetPrice),
        values.shares,
      ],
      [
        `${sharesLabel} - Pending redemption`,
        vault.shares,
        values.rate.times(assetPrice),
        values.pendingShares,
      ],
      [
        `${assetLabel} - Mellow redemption claim`,
        vault.asset,
        assetPrice,
        values.fixedAssets.minus(values.claimableAssets),
      ],
      [
        `${assetLabel} - Mellow claimable redemption`,
        vault.asset,
        assetPrice,
        values.claimableAssets,
      ],
    ] as const) {
      if (balance.isZero()) continue;
      records.push({
        ...createTokenRecord(
          config,
          timestamp,
          name,
          address,
          getContractName(config, wallet),
          wallet,
          rate,
          balance,
          blockNumber,
        ),
        // Asset-denominated claims follow the vault share, not the idle asset.
        isLiquid: sharesDefinition.isLiquid,
      });
    }
  }
}

/** Short token label for derived record names: the abbreviation, else the name. */
function getTokenLabel(config: ChainConfig, tokenAddress: string): string {
  const lower = addr(tokenAddress);
  const label = config.abbreviations[lower] ?? config.names[lower];
  if (!label) throw new Error("Mellow vault token is missing a name");
  return label;
}
