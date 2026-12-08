// Concrete, costed farm plans and net-$/hour economics derived from each protocol's own
// snapshot fields (chains, category, TVL, age) and the fitted implied value. Never special-cases names.

export const CHAIN_GAS_USD: Record<string, number> = {
  Ethereum: 5.0,
  Bitcoin: 3.5,
  Tron: 0.4,
  Linea: 0.2,
  Scroll: 0.2,
  Avalanche: 0.18,
  Binance: 0.15,
  'zkSync Era': 0.15,
  Arbitrum: 0.12,
  Blast: 0.1,
  Optimism: 0.08,
  Base: 0.06,
  Monad: 0.05,
  Berachain: 0.05,
  Plasma: 0.05,
  Sonic: 0.05,
  Mantle: 0.04,
  Polygon: 0.03,
  'Hyperliquid L1': 0.02,
  Solana: 0.01,
  Sui: 0.01,
  Aptos: 0.01,
};

export const DEFAULT_CHAIN_GAS_USD = 0.25;
export const AIRDROP_POOL_SHARE = 0.08;
export const ACTIVE_FARMER_MULT = 3.0;
export const CARRY_APY = 0.015;

export interface FarmInput {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
}

export interface FarmStepDetail {
  title: string;
  action: string;
  cost_usd: number;
  time_min: number;
  text: string;
}

export interface FarmEconomics {
  primary_chain: string;
  secondary_chain: string | null;
  gas_per_tx_usd: number;
  capital_usd: number;
  hold_days: number;
  weeks: number;
  tx_count: number;
  gas_cost_usd: number;
  fee_cost_usd: number;
  carry_cost_usd: number;
  total_cost_usd: number;
  active_hours: number;
  gross_ev_usd: number;
  net_ev_usd: number;
  net_per_hour: number;
  breakeven_ev_usd: number;
  verdict: 'Positive' | 'Marginal' | 'Negative';
}

export interface FarmPlan {
  steps: FarmStepDetail[];
  farm_steps: string[];
  econ: FarmEconomics;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

export function chainGasUsd(chain: string): number {
  return CHAIN_GAS_USD[chain] ?? DEFAULT_CHAIN_GAS_USD;
}

function pickChains(chains: string[]): { primary: string; secondary: string | null } {
  if (chains.length === 0) return { primary: 'Mainnet', secondary: null };
  const sorted = [...chains].sort((a, b) => {
    const ga = chainGasUsd(a);
    const gb = chainGasUsd(b);
    return ga - gb || (a < b ? -1 : a > b ? 1 : 0);
  });
  return { primary: sorted[0]!, secondary: sorted.length > 1 ? sorted[1]! : null };
}

function capitalForTvl(tvl: number): number {
  if (tvl >= 500_000_000) return 5000;
  if (tvl >= 100_000_000) return 2500;
  if (tvl >= 20_000_000) return 1500;
  return 1000;
}

function holdDaysForAge(ageDays: number | null): number {
  if (ageDays === null) return 45;
  if (ageDays < 120) return 75;
  if (ageDays < 365) return 60;
  if (ageDays < 730) return 45;
  return 30;
}

function categoryParams(category: string | null): {
  setupTxs: number;
  feeRate: number;
  setupMin: number;
  weeklyMin: number;
  coreAction: (name: string, cap: number, chain: string) => string;
  weeklyAction: (name: string, chain: string) => string;
} {
  const c = (category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('leveraged farm')) {
    return {
      setupTxs: 3,
      feeRate: 0.002,
      setupMin: 20,
      weeklyMin: 8,
      coreAction: (n, cap, ch) => `Execute a $${Math.round(cap * 0.2)} warmup swap then add $${cap} concentrated LP to ${n}'s deepest pool on ${ch}.`,
      weeklyAction: (n, ch) => `Rebalance or compound LP fees and route one $${50} swap through ${n} on ${ch} weekly.`,
    };
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('prediction')) {
    return {
      setupTxs: 3,
      feeRate: 0.002,
      setupMin: 22,
      weeklyMin: 8,
      coreAction: (n, cap, ch) => `Deposit $${cap} USDC margin into ${n} on ${ch} and open a low-leverage hedged position.`,
      weeklyAction: (n, ch) => `Rotate a delta-neutral maker order or market position on ${n} (${ch}) for weekly volume.`,
    };
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    const setupTxs = c.includes('cdp') ? 3 : 2;
    return {
      setupTxs,
      feeRate: 0.0005,
      setupMin: 18,
      weeklyMin: 6,
      coreAction: (n, cap, ch) => `Supply $${cap} USDC/ETH collateral on ${n} (${ch}) and borrow ~35% LTV to qualify for dual-side points.`,
      weeklyAction: (n, ch) => `Repay or top up collateral ratio by 5% on ${n} (${ch}) to refresh active borrower snapshots.`,
    };
  }
  if (c.includes('yield') || c.includes('basis') || c.includes('curator') || c.includes('allocator')) {
    return {
      setupTxs: 2,
      feeRate: 0.001,
      setupMin: 16,
      weeklyMin: 6,
      coreAction: (n, cap, ch) => `Deposit $${cap} into ${n}'s flagship vault on ${ch} and retain the receipt shares.`,
      weeklyAction: (n, ch) => `Check vault APY drift, claim accrued yield points, and roll $25 on ${n} (${ch}).`,
    };
  }
  if (c.includes('rwa') || c.includes('stable')) {
    return {
      setupTxs: 2,
      feeRate: 0.0005,
      setupMin: 18,
      weeklyMin: 6,
      coreAction: (n, cap, ch) => `Mint or subscribe $${cap} of ${n}'s yield-bearing stable/RWA instrument on ${ch}.`,
      weeklyAction: (n, ch) => `Verify reserve proof and rotate $25 between ${n} pools on ${ch} for epoch activity.`,
    };
  }
  return {
    setupTxs: 2,
    feeRate: 0.0005,
    setupMin: 16,
    weeklyMin: 6,
    coreAction: (n, cap, ch) => `Deposit $${cap} USDC into ${n}'s core liquidity module on ${ch} and hold receipt tokens.`,
    weeklyAction: (n, ch) => `Perform one qualifying interaction (deposit, vote, or claim) on ${n} (${ch}) weekly.`,
  };
}

function clampStep(s: string): string {
  const t = s.trim();
  if (t.length > 600) return `${t.slice(0, 596)}...`;
  if (t.length < 20) return `${t} Verify position on protocol dashboard.`;
  return t;
}

export function buildFarmPlan(p: FarmInput, ageDays: number | null, impliedValueUsd: number): FarmPlan {
  const { primary, secondary } = pickChains(p.chains);
  const gasPerTx = chainGasUsd(primary);
  const capital = capitalForTvl(p.tvl_usd);
  const holdDays = holdDaysForAge(ageDays);
  const weeks = Math.max(4, Math.round(holdDays / 7));
  const spec = categoryParams(p.category);

  const fundTxs = 1;
  const setupTxs = spec.setupTxs;
  const weeklyTxs = weeks;
  const midTxs = secondary !== null ? 2 : 1;
  const claimTxs = 2;
  const totalTxs = fundTxs + setupTxs + weeklyTxs + midTxs + claimTxs;

  const feeCost = r2(capital * spec.feeRate);
  const carryCost = r2(capital * CARRY_APY * (holdDays / 365));

  const step1Cost = r2(fundTxs * gasPerTx);
  const step2Gas = r2(setupTxs * gasPerTx);
  const step2Cost = r2(step2Gas + feeCost);
  const step3Cost = r2(weeklyTxs * gasPerTx);
  const step4Gas = secondary !== null ? r2(chainGasUsd(secondary) * 2) : r2(gasPerTx);
  const step5Cost = 0;
  const step6Cost = r2(claimTxs * gasPerTx);

  const gasCost = r2(step1Cost + step2Gas + step3Cost + step4Gas + step6Cost);
  const totalCost = r2(gasCost + feeCost + carryCost);

  const step1Min = 10;
  const step2Min = spec.setupMin;
  const step3Min = weeks * spec.weeklyMin;
  const step4Min = secondary !== null ? 15 : 8;
  const step5Min = 10;
  const step6Min = 12;
  const totalMin = step1Min + step2Min + step3Min + step4Min + step5Min + step6Min;
  const activeHours = r2(totalMin / 60);

  const durFactor = Math.min(1.5, Math.max(0.75, holdDays / 45));
  const grossEv = r2(impliedValueUsd * AIRDROP_POOL_SHARE * ACTIVE_FARMER_MULT * (capital / Math.max(1, p.tvl_usd)) * durFactor);
  const netEv = r2(grossEv - totalCost);
  const netPerHour = r2(netEv / Math.max(0.25, activeHours));
  const verdict: FarmEconomics['verdict'] = netPerHour >= 15 ? 'Positive' : netPerHour >= 0 ? 'Marginal' : 'Negative';

  const hasEthAlternative = primary !== 'Ethereum' && p.chains.includes('Ethereum');
  const ethNote = hasEthAlternative ? ` (avoids ~$5.00/tx Ethereum L1 gas)` : '';
  const step4Cost = r2(step4Gas + carryCost);

  const steps: FarmStepDetail[] = [
    {
      title: 'Fund segregated wallet',
      action: `Isolate a dedicated wallet with $${capital} USDC plus $${Math.max(5, Math.ceil(gasCost * 2))} gas on ${primary}${ethNote}.`,
      cost_usd: step1Cost,
      time_min: step1Min,
      text: clampStep(`Fund a fresh wallet with $${capital} USDC and $${Math.max(5, Math.ceil(gasCost * 2))} gas on ${primary}${ethNote} for ${p.name}. Cost: $${step1Cost.toFixed(2)} transfer gas ($${capital} working capital). Time: ${step1Min} min.`),
    },
    {
      title: 'Deploy core position',
      action: spec.coreAction(p.name, capital, primary),
      cost_usd: step2Cost,
      time_min: step2Min,
      text: clampStep(`${spec.coreAction(p.name, capital, primary)} Cost: $${step2Cost.toFixed(2)} (${setupTxs} txs at $${gasPerTx.toFixed(2)} + $${feeCost.toFixed(2)} fees). Time: ${step2Min} min.`),
    },
    {
      title: 'Weekly activity cadence',
      action: `${spec.weeklyAction(p.name, primary)} Repeat across ${weeks} weekly epochs.`,
      cost_usd: step3Cost,
      time_min: step3Min,
      text: clampStep(`${spec.weeklyAction(p.name, primary)} Repeat across ${weeks} weekly epochs (~${spec.weeklyMin} min/wk). Cost: $${step3Cost.toFixed(2)} total gas (${weeklyTxs} txs). Time: ${step3Min} min total over ${holdDays}d.`),
    },
    {
      title: secondary !== null ? `Cross-chain depth (${secondary})` : 'Hold & carry checkpoint',
      action:
        secondary !== null
          ? `Deploy 20% ($${Math.round(capital * 0.2)}) on ${secondary} via ${p.name} to capture multi-chain eligibility while holding ${holdDays} days.`
          : `Maintain uninterrupted TVL on ${primary} for ${holdDays} days; verify position health at day ${Math.round(holdDays / 2)}.`,
      cost_usd: step4Cost,
      time_min: step4Min,
      text: clampStep(
        (secondary !== null
          ? `Deploy 20% ($${Math.round(capital * 0.2)}) on ${secondary} via ${p.name} for multi-chain eligibility over ${holdDays} days.`
          : `Maintain uninterrupted TVL on ${primary} for ${holdDays} days; verify position health at day ${Math.round(holdDays / 2)}.`) +
          ` Cost: $${step4Cost.toFixed(2)} ($${step4Gas.toFixed(2)} gas + $${carryCost.toFixed(2)} 1.5% net carry). Time: ${step4Min} min.`,
      ),
    },
    {
      title: 'Snapshot & claim check',
      action: `Confirm ${p.name} points/epoch accrual on ${primary} and bookmark official claim contract before withdrawing.`,
      cost_usd: step5Cost,
      time_min: step5Min,
      text: clampStep(`Confirm ${p.name} points/epoch accrual on ${primary} and verify official claim contract before withdrawing. Cost: $0.00 read-only check. Time: ${step5Min} min.`),
    },
    {
      title: 'Unwind & verdict log',
      action: `Unwind $${capital} on ${primary} after ${holdDays}d, log tx hashes; estimated net EV $${netEv.toFixed(2)} ($${netPerHour.toFixed(2)}/hr).`,
      cost_usd: step6Cost,
      time_min: step6Min,
      text: clampStep(`Unwind $${capital} from ${p.name} (${primary}) after ${holdDays}d and log txs; est. gross $${grossEv.toFixed(2)} minus $${totalCost.toFixed(2)} cost = $${netEv.toFixed(2)} (${netPerHour >= 0 ? '+' : ''}$${netPerHour.toFixed(2)}/hr). Cost: $${step6Cost.toFixed(2)} unwind gas. Time: ${step6Min} min.`),
    },
  ];

  return {
    steps,
    farm_steps: steps.map((s) => s.text),
    econ: {
      primary_chain: primary,
      secondary_chain: secondary,
      gas_per_tx_usd: gasPerTx,
      capital_usd: capital,
      hold_days: holdDays,
      weeks,
      tx_count: totalTxs,
      gas_cost_usd: gasCost,
      fee_cost_usd: feeCost,
      carry_cost_usd: carryCost,
      total_cost_usd: totalCost,
      active_hours: activeHours,
      gross_ev_usd: grossEv,
      net_ev_usd: netEv,
      net_per_hour: netPerHour,
      breakeven_ev_usd: totalCost,
      verdict,
    },
  };
}
