// Token Launch Radar v2: Huber-robust size curve, twice held-out validated,
// L2-regularized logistic token-issuance odds, 200x bootstrap rank intervals,
// full 758-protocol accounting ledger, and costed farm economics.
// Node 22 standard library only, 100% deterministic.

import { buildFarmPlan, CHAIN_GAS_USD, type FarmEconomics } from './farm.ts';

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface HuberFit {
  a: number;
  b: number;
}

export interface SplitComparison {
  name: string;
  n_peers: number;
  flat_025_medae: number;
  starter_full_medae: number;
  huber_only_medae: number;
  selected_medae: number;
  fold_a_medae: number;
  fold_b_medae: number;
}

export interface AblationPoint {
  w_g: number;
  w_m: number;
  tvl_medae: number;
  age_medae: number;
  passes_both: boolean;
}

export interface OddsWeightInfo {
  feature: string;
  weight: number;
}

export interface ModelSummary {
  model_version: string;
  a: number;
  b: number;
  w_g: number;
  w_m: number;
  w_o: number;
  growth_floor: number;
  growth_cap: number;
  maturity_days: number;
  unknown_age_days: number;
  median_age_days: number;
  peers_n: number;
  residual_medae_tvl: number;
  residual_medae_age: number;
  residual_p75_abs: number;
  bootstrap_runs: number;
}

export interface BoardRow {
  rank: number;
  rank_low: number;
  rank_high: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  curve_value_usd: number;
  token_odds: number;
  implied_value_usd: number;
  model: {
    a: number;
    b: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    token_odds: number;
    age_days: number | null;
  };
  farm_economics: FarmEconomics;
  farm_steps: string[];
}

export interface RadarStepCompact {
  t: string;
  a: string;
  c: number;
  m: number;
}

export interface RadarRow {
  rank: number;
  rank_low: number;
  rank_high: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  curve_value_usd: number;
  token_odds: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  implied_value_usd: number;
  econ: FarmEconomics;
  steps: RadarStepCompact[];
}

/** Compact tuple: [slug, name, category, primaryChain, tvl_usd, mcap_usd, statusCode, detail] */
export type LedgerTuple = [string, string, string, string, number, number | null, 'ranked' | 'live-token' | 'excluded', string];

/** Compact peer tuple for detail SVG: [log10_tvl, log10_mcap, name, category] */
export type PeerTuple = [number, number, string, string];

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  counts: {
    total: number;
    ranked: number;
    watchlist: number;
    early: number;
    live: number;
    excluded: number;
    excluded_reasons: Record<string, number>;
  };
  model: ModelSummary;
  evidence: {
    splits: { tvl: SplitComparison; age: SplitComparison };
    ablation: AblationPoint[];
    odds: {
      n_total: number;
      n_pos: number;
      oof_auc_5fold: number;
      tvl_auc_2fold: number;
      age_auc_2fold: number;
      top_weights: OddsWeightInfo[];
    };
  };
  peers: PeerTuple[];
  gas: Record<string, number>;
  rows: RadarRow[];
  ledger: LedgerTuple[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export const MODEL_VERSION = 'radar-2-huber-odds';
const DAY_MS = 86_400_000;
const GROWTH_FLOOR = -60;
const GROWTH_CAP = 120;
const MATURITY_DAYS = 1095;
const UNKNOWN_AGE_DAYS = 365;
const BOOTSTRAP_RUNS = 200;

const EXCL_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCL_WORDS = /\b(wrapped|staked|staking)\b/i;
const EXCL_EXCH = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round8 = (n: number): number => Math.round(n * 1e8) / 1e8;
const cmpSlug = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && EXCL_CATS.has(p.category)) return `Category: ${p.category}`;
  if (VERSIONED.test(p.name)) return 'Versioned deployment suffix';
  if (EXCL_WORDS.test(p.name)) return 'Wrapped/staked product';
  if (EXCL_EXCH.test(p.name)) return 'Exchange-prefixed product';
  return null;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = (sortedAsc.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo]!;
  return sortedAsc[lo]! + (sortedAsc[hi]! - sortedAsc[lo]!) * (idx - lo);
}

/** Huber IRLS fit for y = a + b * x with scale = 1.4826 * MAD, delta = 1.345 * scale. */
export function fitHuber(xs: number[], ys: number[], iters = 50): HuberFit {
  const n = xs.length;
  if (n === 0) return { a: 0, b: 0 };
  const meanY = ys.reduce((s, v) => s + v, 0) / n;
  if (n === 1) return { a: meanY, b: 0 };
  let a = 0;
  let b = 0.5;
  const w = new Array<number>(n).fill(1);
  for (let it = 0; it < iters; it++) {
    const prevA = a;
    const prevB = b;
    let sw = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < n; i++) {
      const wi = w[i]!;
      const xi = xs[i]!;
      const yi = ys[i]!;
      sw += wi;
      sx += wi * xi;
      sy += wi * yi;
      sxx += wi * xi * xi;
      sxy += wi * xi * yi;
    }
    const det = sw * sxx - sx * sx;
    if (Math.abs(det) < 1e-12) return it === 0 ? { a: meanY, b: 0 } : { a, b };
    a = (sxx * sy - sx * sxy) / det;
    b = (sw * sxy - sx * sy) / det;
    if (it > 0 && Math.max(Math.abs(a - prevA), Math.abs(b - prevB)) < 1e-9) break;
    const absRes = new Array<number>(n);
    for (let i = 0; i < n; i++) absRes[i] = Math.abs(ys[i]! - (a + b * xs[i]!));
    const scale = Math.max(1e-6, median(absRes) * 1.4826);
    const c = 1.345 * scale;
    for (let i = 0; i < n; i++) {
      const ar = absRes[i]!;
      w[i] = ar <= c ? 1 : c / ar;
    }
  }
  return { a, b };
}

function growthMultiplier(change7d: number | null, wg: number): { growthPct: number; mult: number } {
  const raw = finite(change7d, 0);
  const growthPct = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, raw));
  return { growthPct, mult: 1 + (growthPct / 100) * wg };
}

function maturityMultiplier(age: number | null, wm: number): number {
  const eff = age ?? UNKNOWN_AGE_DAYS;
  return 1 - wm + (Math.min(Math.max(eff, 0), MATURITY_DAYS) / MATURITY_DAYS) * wm;
}

function evalSplit(
  name: string,
  orderedPeers: SnapshotProtocol[],
  asOf: string,
  wg: number,
  wm: number,
): SplitComparison {
  const mid = Math.floor(orderedPeers.length / 2);
  const halfA = orderedPeers.slice(0, mid);
  const halfB = orderedPeers.slice(mid);
  const fitA = fitHuber(halfA.map((p) => Math.log10(p.tvl_usd)), halfA.map((p) => Math.log10(p.mcap_usd!)));
  const fitB = fitHuber(halfB.map((p) => Math.log10(p.tvl_usd)), halfB.map((p) => Math.log10(p.mcap_usd!)));

  const errs = (test: SnapshotProtocol[], f: HuberFit, curWg: number, curWm: number): number[] =>
    test.map((p) => {
      const gm = growthMultiplier(p.change_7d, curWg).mult;
      const mm = maturityMultiplier(ageDays(asOf, p.listed_at), curWm);
      const pred = f.a + f.b * Math.log10(p.tvl_usd) + Math.log10(Math.max(0.05, gm * mm));
      return Math.abs(Math.log10(p.mcap_usd!) - pred);
    });

  const flatErrs = orderedPeers.map((p) => Math.abs(Math.log10(p.mcap_usd!) - Math.log10(p.tvl_usd * 0.25)));
  const starterErrs = orderedPeers.map((p) => {
    const gm = growthMultiplier(p.change_7d, 0.5).mult;
    const mm = maturityMultiplier(ageDays(asOf, p.listed_at), 0.4);
    return Math.abs(Math.log10(p.mcap_usd!) - Math.log10(p.tvl_usd * 0.25 * gm * mm));
  });
  const huberOnlyA = errs(halfB, fitA, 0, 0);
  const huberOnlyB = errs(halfA, fitB, 0, 0);
  const selA = errs(halfB, fitA, wg, wm);
  const selB = errs(halfA, fitB, wg, wm);

  return {
    name,
    n_peers: orderedPeers.length,
    flat_025_medae: round4(median(flatErrs)),
    starter_full_medae: round4(median(starterErrs)),
    huber_only_medae: round4(median([...huberOnlyA, ...huberOnlyB])),
    selected_medae: round4(median([...selA, ...selB])),
    fold_a_medae: round4(median(selA)),
    fold_b_medae: round4(median(selB)),
  };
}

interface LogisticModel {
  featureNames: string[];
  weights: number[];
  predict: (x: number[]) => number;
}

function fitLogistic(X: number[][], y: number[], featureNames: string[], l2 = 20.0): LogisticModel {
  const n = X.length;
  if (n === 0 || X[0] === undefined) throw new Error('fitLogistic: empty training matrix');
  const d = X[0].length;
  const mean = new Array<number>(d).fill(0);
  const std = new Array<number>(d).fill(1);
  for (let j = 1; j < d; j++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += X[i]![j]!;
    mean[j] = s / n;
    let v = 0;
    for (let i = 0; i < n; i++) v += (X[i]![j]! - mean[j]!) ** 2;
    std[j] = Math.sqrt(v / n) || 1;
  }
  const Xs = X.map((row) => row.map((v, j) => (j === 0 ? 1 : (v - mean[j]!) / std[j]!)));
  const w = new Array<number>(d).fill(0);

  for (let it = 0; it < 25; it++) {
    const grad = new Array<number>(d).fill(0);
    const H = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (let i = 0; i < n; i++) {
      let z = 0;
      for (let j = 0; j < d; j++) z += w[j]! * Xs[i]![j]!;
      const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      const r = p - y[i]!;
      const wt = Math.max(1e-6, p * (1 - p));
      for (let j = 0; j < d; j++) {
        grad[j] += r * Xs[i]![j]!;
        for (let k = j; k < d; k++) H[j]![k] += wt * Xs[i]![j]! * Xs[i]![k]!;
      }
    }
    for (let j = 0; j < d; j++) {
      if (j > 0) {
        grad[j] += l2 * w[j]!;
        H[j]![j] += l2;
      }
      for (let k = 0; k < j; k++) H[j]![k] = H[k]![j]!;
    }
    const A = H.map((row, i) => [...row, grad[i]!]);
    for (let i = 0; i < d; i++) {
      let piv = i;
      for (let r = i + 1; r < d; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[piv]![i]!)) piv = r;
      const tmp = A[i]!;
      A[i] = A[piv]!;
      A[piv] = tmp;
      const div = Math.abs(A[i]![i]!) < 1e-12 ? 1e-12 : A[i]![i]!;
      for (let c = i; c <= d; c++) A[i]![c] /= div;
      for (let r = 0; r < d; r++) {
        if (r === i) continue;
        const f = A[r]![i]!;
        for (let c = i; c <= d; c++) A[r]![c] -= f * A[i]![c]!;
      }
    }
    for (let j = 0; j < d; j++) w[j] -= A[j]![d]!;
  }

  return {
    featureNames,
    weights: w,
    predict(row: number[]): number {
      let z = w[0]!;
      for (let j = 1; j < d; j++) z += w[j]! * ((row[j]! - mean[j]!) / std[j]!);
      const raw = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      return Math.min(0.98, Math.max(0.02, raw));
    },
  };
}

function computeAuc(probs: number[], y: number[]): number {
  let pos = 0;
  let neg = 0;
  let wins = 0;
  for (let i = 0; i < y.length; i++) {
    if (y[i] === 1) pos++;
    else neg++;
  }
  if (pos === 0 || neg === 0) return 0.5;
  for (let i = 0; i < y.length; i++) {
    if (y[i] !== 1) continue;
    for (let j = 0; j < y.length; j++) {
      if (y[j] !== 0) continue;
      if (probs[i]! > probs[j]!) wins += 1;
      else if (probs[i]! === probs[j]!) wins += 0.5;
    }
  }
  return wins / (pos * neg);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const asOf = snapshot.as_of;
  const watchlistSet = new Set(snapshot.watchlist);

  // 1. Classify all 758 protocols into ranked (pre-token eligible), live-token, or excluded.
  const excludedReasons: Record<string, number> = {};
  const eligiblePreToken: SnapshotProtocol[] = [];
  const liveProtocols: SnapshotProtocol[] = [];
  const ledgerPre: Array<{ p: SnapshotProtocol; status: 'ranked' | 'live-token' | 'excluded'; detail: string }> = [];

  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) {
      liveProtocols.push(p);
      ledgerPre.push({ p, status: 'live-token', detail: p.symbol ?? p.gecko_id ?? 'Live token' });
      continue;
    }
    const reason = exclusionReason(p);
    if (reason === null || watchlistSet.has(p.slug)) {
      eligiblePreToken.push(p);
      ledgerPre.push({ p, status: 'ranked', detail: '' });
    } else {
      excludedReasons[reason] = (excludedReasons[reason] ?? 0) + 1;
      ledgerPre.push({ p, status: 'excluded', detail: reason });
    }
  }

  // 2. Peer universe for size curve: non-excluded protocols with positive TVL & positive mcap.
  const peers = snapshot.protocols
    .filter((p) => exclusionReason(p) === null && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => cmpSlug(a.slug, b.slug));

  const fullHuber = fitHuber(
    peers.map((p) => Math.log10(p.tvl_usd)),
    peers.map((p) => Math.log10(p.mcap_usd!)),
  );

  // 3. Twice held-out validation (TVL halves + listed_at halves) and term selection.
  const peersByTvl = [...peers].sort((a, b) => a.tvl_usd - b.tvl_usd || cmpSlug(a.slug, b.slug));
  const peersByAge = [...peers].sort(
    (a, b) => (a.listed_at ?? '9999-99-99').localeCompare(b.listed_at ?? '9999-99-99') || cmpSlug(a.slug, b.slug),
  );

  const baseTvl = evalSplit('TVL halves', peersByTvl, asOf, 0, 0).huber_only_medae;
  const baseAge = evalSplit('Listing-date halves', peersByAge, asOf, 0, 0).huber_only_medae;

  const wgGrid = [0, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5];
  const wmGrid = [0, 0.2, 0.4];
  const ablation: AblationPoint[] = [];
  let bestWg = 0;
  let bestWm = 0;
  let bestScore = baseTvl + baseAge;

  for (const wg of wgGrid) {
    for (const wm of wmGrid) {
      const sTvl = evalSplit('TVL halves', peersByTvl, asOf, wg, wm).selected_medae;
      const sAge = evalSplit('Listing-date halves', peersByAge, asOf, wg, wm).selected_medae;
      const passes = (wg === 0 && wm === 0) || (sTvl < baseTvl && sAge < baseAge);
      ablation.push({ w_g: wg, w_m: wm, tvl_medae: sTvl, age_medae: sAge, passes_both: passes });
      if (passes && sTvl + sAge < bestScore) {
        bestScore = sTvl + sAge;
        bestWg = wg;
        bestWm = wm;
      }
    }
  }

  const splitTvl = evalSplit('TVL halves (2-fold)', peersByTvl, asOf, bestWg, bestWm);
  const splitAge = evalSplit('Listing-date halves (2-fold)', peersByAge, asOf, bestWg, bestWm);

  const peerAbsRes = peers
    .map((p) => Math.abs(Math.log10(p.mcap_usd!) - (fullHuber.a + fullHuber.b * Math.log10(p.tvl_usd))))
    .sort((a, b) => a - b);
  const residualP75 = round4(quantile(peerAbsRes, 0.75));

  // 4. Token-issuance odds logistic model across all 758 protocols.
  const knownAges = snapshot.protocols
    .map((p) => ageDays(asOf, p.listed_at))
    .filter((d): d is number => d !== null);
  const medAgeDays = Math.round(median(knownAges));

  const catCounts: Record<string, number> = {};
  for (const p of snapshot.protocols) {
    const c = p.category ?? 'Other';
    catCounts[c] = (catCounts[c] ?? 0) + 1;
  }
  const topCats = Object.entries(catCounts)
    .filter((e) => e[1] >= 10)
    .sort((a, b) => b[1] - a[1] || cmpSlug(a[0], b[0]))
    .map((e) => e[0]);
  const topChains = ['Ethereum', 'Arbitrum', 'Binance', 'Base', 'Solana', 'Polygon', 'Optimism', 'Avalanche', 'Bitcoin', 'Tron'];

  const featureNames = [
    'Intercept',
    'log10(TVL)',
    'Age (years)',
    'log10(Age + 30d)',
    'Age missing',
    '7d growth (clamped)',
    '|7d growth|',
    'log2(Chains)',
    'Single chain',
    'Versioned suffix',
    'Wrapped/staked word',
    ...topCats.map((c) => `Cat: ${c}`),
    ...topChains.map((c) => `Chain: ${c}`),
  ];

  const featVec = (p: SnapshotProtocol): number[] => {
    const age = ageDays(asOf, p.listed_at);
    const effAge = age ?? medAgeDays;
    const g = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, finite(p.change_7d, 0))) / 100;
    return [
      1,
      Math.log10(Math.max(1, p.tvl_usd)),
      effAge / 365,
      Math.log10(effAge + 30),
      age === null ? 1 : 0,
      g,
      Math.abs(g),
      Math.log2(Math.max(1, p.chains.length)),
      p.chains.length <= 1 ? 1 : 0,
      VERSIONED.test(p.name) ? 1 : 0,
      EXCL_WORDS.test(p.name) ? 1 : 0,
      ...topCats.map((c) => (p.category === c ? 1 : 0)),
      ...topChains.map((c) => (p.chains.includes(c) ? 1 : 0)),
    ];
  };

  const allRows = snapshot.protocols.map((p) => ({
    p,
    x: featVec(p),
    y: isPreToken(p) ? 0 : 1,
  }));

  // 5-fold OOF AUC
  const oofP: number[] = [];
  const oofY: number[] = [];
  for (let f = 0; f < 5; f++) {
    const tr = allRows.filter((_, i) => i % 5 !== f);
    const te = allRows.filter((_, i) => i % 5 === f);
    const m = fitLogistic(tr.map((r) => r.x), tr.map((r) => r.y), featureNames);
    for (const r of te) {
      oofP.push(m.predict(r.x));
      oofY.push(r.y);
    }
  }
  const oofAuc5Fold = round4(computeAuc(oofP, oofY));

  // TVL 2-fold AUC
  const allByTvl = [...allRows].sort((a, b) => a.p.tvl_usd - b.p.tvl_usd || cmpSlug(a.p.slug, b.p.slug));
  const midAll = Math.floor(allByTvl.length / 2);
  const mt1 = fitLogistic(allByTvl.slice(0, midAll).map((r) => r.x), allByTvl.slice(0, midAll).map((r) => r.y), featureNames);
  const mt2 = fitLogistic(allByTvl.slice(midAll).map((r) => r.x), allByTvl.slice(midAll).map((r) => r.y), featureNames);
  const tvlAuc2Fold = round4(
    computeAuc(
      [...allByTvl.slice(midAll).map((r) => mt1.predict(r.x)), ...allByTvl.slice(0, midAll).map((r) => mt2.predict(r.x))],
      [...allByTvl.slice(midAll).map((r) => r.y), ...allByTvl.slice(0, midAll).map((r) => r.y)],
    ),
  );

  // Listing-date 2-fold AUC
  const allByAge = [...allRows].sort(
    (a, b) => (a.p.listed_at ?? '9999-99-99').localeCompare(b.p.listed_at ?? '9999-99-99') || cmpSlug(a.p.slug, b.p.slug),
  );
  const ma1 = fitLogistic(allByAge.slice(0, midAll).map((r) => r.x), allByAge.slice(0, midAll).map((r) => r.y), featureNames);
  const ma2 = fitLogistic(allByAge.slice(midAll).map((r) => r.x), allByAge.slice(midAll).map((r) => r.y), featureNames);
  const ageAuc2Fold = round4(
    computeAuc(
      [...allByAge.slice(midAll).map((r) => ma1.predict(r.x)), ...allByAge.slice(0, midAll).map((r) => ma2.predict(r.x))],
      [...allByAge.slice(midAll).map((r) => r.y), ...allByAge.slice(0, midAll).map((r) => r.y)],
    ),
  );

  const fullOddsModel = fitLogistic(allRows.map((r) => r.x), allRows.map((r) => r.y), featureNames);
  const topWeights: OddsWeightInfo[] = fullOddsModel.featureNames
    .map((feature, idx) => ({ feature, weight: round4(fullOddsModel.weights[idx]!) }))
    .filter((w) => w.feature !== 'Intercept')
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight) || cmpSlug(a.feature, b.feature))
    .slice(0, 10);

  // 5. Score all eligible pre-token protocols.
  const scored = eligiblePreToken.map((p) => {
    const age = ageDays(asOf, p.listed_at);
    const logTvl = Math.log10(Math.max(1, p.tvl_usd));
    const curveVal = Math.pow(10, fullHuber.a + fullHuber.b * logTvl);
    const { growthPct, mult: gMult } = growthMultiplier(p.change_7d, bestWg);
    const mMult = maturityMultiplier(age, bestWm);
    const odds = fullOddsModel.predict(featVec(p));
    const implied = Math.max(1, Math.round(curveVal * gMult * mMult * odds));
    return {
      p,
      age,
      logTvl,
      curveVal: Math.max(1, Math.round(curveVal)),
      growthPct,
      gMult,
      mMult,
      odds,
      implied,
    };
  });

  scored.sort((a, b) => b.implied - a.implied || cmpSlug(a.p.slug, b.p.slug));

  // 6. 200x deterministic bootstrap rank ranges (resample peers, refit Huber curve, re-rank).
  const rng = mulberry32(0x52414441);
  const peerXs = peers.map((p) => Math.log10(p.tvl_usd));
  const peerYs = peers.map((p) => Math.log10(p.mcap_usd!));
  const np = peers.length;
  const nr = scored.length;
  const bootRanks: number[][] = Array.from({ length: nr }, () => new Array<number>(BOOTSTRAP_RUNS));

  for (let b = 0; b < BOOTSTRAP_RUNS; b++) {
    const bx = new Array<number>(np);
    const by = new Array<number>(np);
    for (let i = 0; i < np; i++) {
      const idx = Math.floor(rng() * np);
      bx[i] = peerXs[idx]!;
      by[i] = peerYs[idx]!;
    }
    const fitB = fitHuber(bx, by, 30);
    const vals = scored.map((s, idx) => ({
      idx,
      v: Math.pow(10, fitB.a + fitB.b * s.logTvl) * s.gMult * s.mMult * s.odds,
    }));
    vals.sort((x, y) => y.v - x.v || x.idx - y.idx);
    for (let r = 0; r < nr; r++) bootRanks[vals[r]!.idx]![b] = r + 1;
  }

  const rankRanges = bootRanks.map((arr, idx) => {
    const sorted = [...arr].sort((a, b) => a - b);
    const actual = idx + 1;
    return {
      low: Math.min(actual, Math.round(quantile(sorted, 0.05))),
      high: Math.max(actual, Math.round(quantile(sorted, 0.95))),
    };
  });

  // 7. Build board.json rows & radar.rows with costed farm plans.
  const rankMap = new Map<string, number>();
  const board: BoardRow[] = [];
  const radarRows: RadarRow[] = [];

  for (let i = 0; i < scored.length; i++) {
    const s = scored[i]!;
    const rank = i + 1;
    rankMap.set(s.p.slug, rank);
    const { low, high } = rankRanges[i]!;
    const isWl = watchlistSet.has(s.p.slug);
    const farm = buildFarmPlan(s.p, s.age, s.implied);

    board.push({
      rank,
      rank_low: low,
      rank_high: high,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      watchlist: isWl,
      age_days: s.age,
      curve_value_usd: s.curveVal,
      token_odds: round4(s.odds),
      implied_value_usd: s.implied,
      model: {
        a: round8(fullHuber.a),
        b: round8(fullHuber.b),
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.gMult),
        maturity_multiplier: round4(s.mMult),
        token_odds: round4(s.odds),
        age_days: s.age,
      },
      farm_economics: farm.econ,
      farm_steps: farm.farm_steps,
    });

    radarRows.push({
      rank,
      rank_low: low,
      rank_high: high,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.age,
      watchlist: isWl,
      curve_value_usd: s.curveVal,
      token_odds: round4(s.odds),
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.gMult),
      maturity_multiplier: round4(s.mMult),
      implied_value_usd: s.implied,
      econ: farm.econ,
      steps: farm.steps.map((st) => ({ t: st.title, a: st.action, c: st.cost_usd, m: st.time_min })),
    });
  }

  const ledger: LedgerTuple[] = ledgerPre
    .map((item): LedgerTuple => [
      item.p.slug,
      item.p.name,
      item.p.category ?? 'Other',
      item.p.chains[0] ?? '—',
      item.p.tvl_usd,
      item.p.mcap_usd,
      item.status,
      item.status === 'ranked' ? `#${rankMap.get(item.p.slug) ?? 0}` : item.detail,
    ])
    .sort((a, b) => b[4] - a[4] || cmpSlug(a[0], b[0]));

  const sortedExcludedReasons: Record<string, number> = {};
  for (const k of Object.keys(excludedReasons).sort(cmpSlug)) sortedExcludedReasons[k] = excludedReasons[k]!;

  const excludedCount = ledger.filter((l) => l[6] === 'excluded').length;
  const watchlistInBoard = board.filter((r) => r.watchlist).length;

  const radar: RadarData = {
    as_of: asOf,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    counts: {
      total: snapshot.protocols.length,
      ranked: board.length,
      watchlist: watchlistInBoard,
      early: board.length - watchlistInBoard,
      live: liveProtocols.length,
      excluded: excludedCount,
      excluded_reasons: sortedExcludedReasons,
    },
    model: {
      model_version: MODEL_VERSION,
      a: round8(fullHuber.a),
      b: round8(fullHuber.b),
      w_g: bestWg,
      w_m: bestWm,
      w_o: 1.0,
      growth_floor: GROWTH_FLOOR,
      growth_cap: GROWTH_CAP,
      maturity_days: MATURITY_DAYS,
      unknown_age_days: UNKNOWN_AGE_DAYS,
      median_age_days: medAgeDays,
      peers_n: peers.length,
      residual_medae_tvl: splitTvl.selected_medae,
      residual_medae_age: splitAge.selected_medae,
      residual_p75_abs: residualP75,
      bootstrap_runs: BOOTSTRAP_RUNS,
    },
    evidence: {
      splits: { tvl: splitTvl, age: splitAge },
      ablation,
      odds: {
        n_total: snapshot.protocols.length,
        n_pos: liveProtocols.length,
        oof_auc_5fold: oofAuc5Fold,
        tvl_auc_2fold: tvlAuc2Fold,
        age_auc_2fold: ageAuc2Fold,
        top_weights: topWeights,
      },
    },
    peers: peers.map((p) => [round4(Math.log10(p.tvl_usd)), round4(Math.log10(p.mcap_usd!)), p.name, p.category ?? 'Other']),
    gas: CHAIN_GAS_USD,
    rows: radarRows,
    ledger,
  };

  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, expected 100..4000`;
  const knownSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!knownSlugs.has(r.slug)) return `unknown slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.name.trim().length === 0) return `${r.slug} has empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) {
      return `${r.slug} has invalid implied_value_usd ${r.implied_value_usd}`;
    }
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has a trimmed farm step of ${len} characters`;
    }
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
