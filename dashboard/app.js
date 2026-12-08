(() => {
  'use strict';
  const D = window.RADAR;
  if (!D) {
    document.getElementById('app').innerHTML = '<div class="card">No window.RADAR dataset loaded.</div>';
    return;
  }

  const M = D.model;
  const EV = D.evidence;
  const C = D.counts;
  const bySlug = new Map(D.rows.map((r) => [r.slug, r]));
  const categories = [...new Set(D.rows.map((r) => r.category || 'Other'))].sort();
  const chainFreq = {};
  for (const r of D.rows) for (const ch of r.chains) chainFreq[ch] = (chainFreq[ch] || 0) + 1;
  const topChains = Object.entries(chainFreq)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, 10)
    .map((e) => e[0]);

  const S = {
    tab: 'board',
    detailSlug: null,
    q: '',
    chains: new Set(),
    cat: 'ALL',
    minTvl: 0,
    wlOnly: false,
    posOnly: false,
    sortKey: 'live_rank',
    sortDir: 1,
    showWhatIf: false,
    wg: M.w_g,
    wm: M.w_m,
    wo: M.w_o,
    compare: [],
    ledgerTab: 'all',
    ledgerQ: '',
  };

  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const fmtUsd = (n) => {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
    return `${sign}$${Math.round(abs)}`;
  };

  const fmtPct = (v) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
  };

  const fmtHr = (v) => `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(2)}/hr`;

  function computeImpliedValue(row, wg, wm, wo) {
    if (wg === M.w_g && wm === M.w_m && wo === M.w_o) {
      return {
        implied: row.implied_value_usd,
        gMult: row.growth_multiplier,
        mMult: row.maturity_multiplier,
        oMult: row.token_odds,
        grossEv: row.econ.gross_ev_usd,
        netEv: row.econ.net_ev_usd,
        netHr: row.econ.net_per_hour,
        verdict: row.econ.verdict,
      };
    }
    const gMult = 1 + (row.growth_pct / 100) * wg;
    const effAge = row.age_days === null ? M.unknown_age_days : row.age_days;
    const mMult = 1 - wm + (Math.min(Math.max(effAge, 0), M.maturity_days) / M.maturity_days) * wm;
    const oMult = Math.pow(row.token_odds, wo);
    const implied = Math.max(1, Math.round(row.curve_value_usd * gMult * mMult * oMult));
    const dur = Math.min(1.5, Math.max(0.75, row.econ.hold_days / 45));
    const grossEv = Math.round(implied * 0.08 * 3.0 * (row.econ.capital_usd / Math.max(1, row.tvl_usd)) * dur * 100) / 100;
    const netEv = Math.round((grossEv - row.econ.total_cost_usd) * 100) / 100;
    const netHr = Math.round((netEv / Math.max(0.25, row.econ.active_hours)) * 100) / 100;
    const verdict = netHr >= 15 ? 'Positive' : netHr >= 0 ? 'Marginal' : 'Negative';
    return { implied, gMult, mMult, oMult, grossEv, netEv, netHr, verdict };
  }

  function recomputeBoard() {
    for (const r of D.rows) {
      const c = computeImpliedValue(r, S.wg, S.wm, S.wo);
      r.live_implied = c.implied;
      r.live_gMult = c.gMult;
      r.live_mMult = c.mMult;
      r.live_oMult = c.oMult;
      r.live_gross = c.grossEv;
      r.live_net = c.netEv;
      r.live_hr = c.netHr;
      r.live_verdict = c.verdict;
    }
    const ordered = [...D.rows].sort((a, b) => b.live_implied - a.live_implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    ordered.forEach((r, i) => {
      r.live_rank = i + 1;
      r.rank_delta = r.rank - r.live_rank;
    });
  }

  function filteredRows() {
    const q = S.q.trim().toLowerCase();
    const list = D.rows.filter((r) => {
      if (q && !r.name.toLowerCase().includes(q) && !r.slug.toLowerCase().includes(q) && !(r.category || '').toLowerCase().includes(q)) return false;
      if (S.cat !== 'ALL' && (r.category || 'Other') !== S.cat) return false;
      if (S.minTvl > 0 && r.tvl_usd < S.minTvl) return false;
      if (S.wlOnly && !r.watchlist) return false;
      if (S.posOnly && r.live_verdict !== 'Positive') return false;
      if (S.chains.size > 0 && !r.chains.some((ch) => S.chains.has(ch))) return false;
      return true;
    });
    const dir = S.sortDir;
    const k = S.sortKey;
    list.sort((a, b) => {
      let va, vb;
      if (k === 'name') return dir * a.name.localeCompare(b.name);
      if (k === 'age_days') {
        va = a.age_days ?? -1;
        vb = b.age_days ?? -1;
      } else if (k === 'change_7d') {
        va = a.change_7d ?? -999;
        vb = b.change_7d ?? -999;
      } else {
        va = a[k] ?? 0;
        vb = b[k] ?? 0;
      }
      return dir * (va - vb) || a.live_rank - b.live_rank;
    });
    return list;
  }

  function verdictPill(v, text) {
    const cls = v === 'Positive' ? 'teal' : v === 'Marginal' ? 'amber' : 'coral';
    return `<span class="pill ${cls}">${esc(text || v)}</span>`;
  }

  function syncChrome() {
    document.getElementById('ver-tag').textContent = D.model_version;
    document.getElementById('brand-sub').textContent = `${D.as_of} · ${C.ranked} pre-token ranked (${C.watchlist} watchlist, ${C.early} early) · ${C.total} accounted`;
    document.getElementById('n-board').textContent = String(C.ranked);
    document.getElementById('n-cmp').textContent = `${S.compare.length}/3`;
    document.getElementById('n-ledger').textContent = String(C.total);
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === S.tab && !S.detailSlug);
    });
  }

  function syncHash() {
    if (S.detailSlug) {
      location.hash = `#detail=${encodeURIComponent(S.detailSlug)}`;
      return;
    }
    if (S.tab !== 'board') {
      location.hash = `#${S.tab}`;
      return;
    }
    const parts = [];
    if (S.chains.size > 0) parts.push(`chains=${[...S.chains].map(encodeURIComponent).join(',')}`);
    if (S.cat !== 'ALL') parts.push(`cat=${encodeURIComponent(S.cat)}`);
    if (S.wlOnly) parts.push('wl=1');
    if (S.posOnly) parts.push('pos=1');
    if (S.minTvl > 0) parts.push(`tvl=${S.minTvl}`);
    if (S.q) parts.push(`q=${encodeURIComponent(S.q)}`);
    location.hash = parts.length ? `#filter?${parts.join('&')}` : '#board';
  }

  function applyHash() {
    const h = location.hash || '';
    if (h.startsWith('#detail=')) {
      const slug = decodeURIComponent(h.slice(8));
      if (bySlug.has(slug)) {
        S.detailSlug = slug;
        S.tab = 'board';
        return;
      }
    }
    S.detailSlug = null;
    if (h === '#compare') S.tab = 'compare';
    else if (h === '#ledger') S.tab = 'ledger';
    else if (h === '#evidence') S.tab = 'evidence';
    else {
      S.tab = 'board';
      if (h.startsWith('#filter?')) {
        const p = new URLSearchParams(h.slice(8));
        S.chains = new Set((p.get('chains') || '').split(',').filter(Boolean).map(decodeURIComponent));
        S.cat = p.get('cat') || 'ALL';
        S.wlOnly = p.get('wl') === '1';
        S.posOnly = p.get('pos') === '1';
        S.minTvl = Number(p.get('tvl') || 0);
        S.q = p.get('q') || '';
      }
    }
  }

  function renderWhatIfHtml() {
    const custom = S.wg !== M.w_g || S.wm !== M.w_m || S.wo !== M.w_o;
    return `
      <div class="whatif-bar">
        <div class="slider-grp">
          <label for="sl-wg">Growth w_g</label>
          <input id="sl-wg" type="range" min="0" max="0.6" step="0.05" value="${S.wg}">
          <span class="num" id="val-wg">${S.wg.toFixed(2)}</span>
        </div>
        <div class="slider-grp">
          <label for="sl-wm">Maturity w_m</label>
          <input id="sl-wm" type="range" min="0" max="0.6" step="0.05" value="${S.wm}">
          <span class="num" id="val-wm">${S.wm.toFixed(2)}</span>
        </div>
        <div class="slider-grp">
          <label for="sl-wo">Odds exp w_o</label>
          <input id="sl-wo" type="range" min="0" max="1.5" step="0.1" value="${S.wo}">
          <span class="num" id="val-wo">${S.wo.toFixed(1)}</span>
        </div>
        <span class="pchain">${custom ? 'Live re-rank active' : 'Fitted defaults'}</span>
        ${custom ? '<button class="btn btn-sm" id="btn-reset-wi">Reset Fitted</button>' : ''}
      </div>`;
  }

  function renderBoard() {
    const rows = filteredRows();
    const posCount = D.rows.filter((r) => r.live_verdict === 'Positive').length;
    const isFiltered = S.q || S.chains.size > 0 || S.cat !== 'ALL' || S.minTvl > 0 || S.wlOnly || S.posOnly;
    const exclEntries = Object.entries(C.excluded_reasons).map(([k, v]) => `${k}: ${v}`).join(' · ');

    const th = (key, label, cls = '') => {
      const on = S.sortKey === key;
      const arrow = on ? (S.sortDir === 1 ? ' ▲' : ' ▼') : '';
      return `<th class="sort ${cls} ${on ? 'on' : ''}" data-sort="${key}">${label}${arrow}</th>`;
    };

    const html = `
      <section class="cover-grid">
        <div class="card">
          <div class="card-title"><span>Universe &amp; Integrity Strip</span><span class="num">${esc(D.source)}</span></div>
          <div class="kpi-row">
            <div class="kpi"><div class="kpi-l">Ranked Pre-Token</div><div class="kpi-v">${C.ranked}</div><div class="kpi-s">${C.watchlist} watchlist + ${C.early} early</div></div>
            <div class="kpi"><div class="kpi-l">Accounted Ledger</div><div class="kpi-v">${C.total}</div><div class="kpi-s">${C.live} live-token + ${C.excluded} excluded</div></div>
            <div class="kpi"><div class="kpi-l">Positive Farm EV</div><div class="kpi-v" style="color:var(--teal)">${posCount}</div><div class="kpi-s">Net ≥ $15/hr after gas &amp; carry</div></div>
            <div class="kpi"><div class="kpi-l">Watchlist Coverage</div><div class="kpi-v">100%</div><div class="kpi-s">${C.watchlist}/${C.watchlist} ≥ ${fmtUsd(D.floor_usd)} floor</div></div>
          </div>
          <div class="integrity">
            <span class="pill teal">Pre-token = no gecko_id, symbol, or mcap</span>
            <span class="pill wrap">Excluded (${C.excluded}): ${esc(exclEntries)}</span>
          </div>
        </div>
        <div class="card">
          <div class="card-title"><span>How to Read This Board</span><button class="btn btn-sm" id="btn-go-ev">Full Evidence →</button></div>
          <p class="guide-text">
            Implied value fits <span class="num">log10(mcap) = ${M.a.toFixed(8)} + ${M.b.toFixed(8)}·log10(TVL)</span> via Huber IRLS across ${M.peers_n} eligible token-having peers, adjusted by twice-validated 7d growth (<span class="num">w_g=${M.w_g}</span>), listing maturity (<span class="num">w_m=${M.w_m}</span>), and L2-logistic token-issuance odds (<span class="num">P∈[0.02,0.98]</span>) fitted on all ${C.total} protocols. Rank ranges show 5–95% bands across ${M.bootstrap_runs} peer bootstrap refits.
          </p>
          <div class="guide-metrics">
            <div class="gm"><div class="gm-k">TVL Split MedAE</div><div class="gm-v">${EV.splits.tvl.selected_medae} <span class="pchain">vs ${EV.splits.tvl.flat_025_medae}</span></div></div>
            <div class="gm"><div class="gm-k">Age Split MedAE</div><div class="gm-v">${EV.splits.age.selected_medae} <span class="pchain">vs ${EV.splits.age.flat_025_medae}</span></div></div>
            <div class="gm"><div class="gm-k">Odds 5-Fold AUC</div><div class="gm-v">${EV.odds.oof_auc_5fold} <span class="pchain">(N=${EV.odds.n_total})</span></div></div>
          </div>
        </div>
      </section>

      <section class="toolbar">
        <div class="toolbar-row">
          <input class="inp inp-search" id="f-q" type="search" placeholder="Search protocol, slug, category..." value="${esc(S.q)}">
          <select class="sel" id="f-cat">
            <option value="ALL">All categories (${categories.length})</option>
            ${categories.map((c) => `<option value="${esc(c)}" ${S.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select class="sel" id="f-tvl">
            <option value="0" ${S.minTvl === 0 ? 'selected' : ''}>Min TVL: $5M+</option>
            <option value="20000000" ${S.minTvl === 20000000 ? 'selected' : ''}>Min TVL: $20M+</option>
            <option value="50000000" ${S.minTvl === 50000000 ? 'selected' : ''}>Min TVL: $50M+</option>
            <option value="100000000" ${S.minTvl === 100000000 ? 'selected' : ''}>Min TVL: $100M+</option>
          </select>
          <button class="btn ${S.wlOnly ? 'active' : ''}" id="f-wl">Watchlist Only</button>
          <button class="btn ${S.posOnly ? 'active' : ''}" id="f-pos">Positive $/hr</button>
          <button class="btn ${S.showWhatIf ? 'active' : ''}" id="btn-wi">What-If Sliders</button>
          ${isFiltered ? '<button class="btn btn-sm" id="btn-clear">Clear Filters</button>' : ''}
        </div>
        <div class="chain-chips">
          <span class="chip-lbl">Chains:</span>
          ${topChains.map((ch) => `<button class="chip ${S.chains.has(ch) ? 'on' : ''}" data-chain="${esc(ch)}">${esc(ch)}</button>`).join('')}
        </div>
      </section>

      ${S.showWhatIf ? renderWhatIfHtml() : ''}

      ${
        isFiltered
          ? `<div class="filter-banner">
              <span>Showing <strong>${rows.length}</strong> of ${C.ranked} ranked protocols · ${S.chains.size ? `Chains: ${[...S.chains].join(', ')} ` : ''}${S.cat !== 'ALL' ? `· Category: ${esc(S.cat)} ` : ''}${S.wlOnly ? '· Watchlist only ' : ''}${S.posOnly ? '· Positive verdict ' : ''}${S.minTvl ? `· TVL ≥ ${fmtUsd(S.minTvl)}` : ''}</span>
              <button class="btn btn-sm" id="btn-clear-2">Reset</button>
            </div>`
          : ''
      }

      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              ${th('live_rank', 'Rank [5–95%]')}
              <th>Cmp</th>
              ${th('name', 'Protocol')}
              <th>Category</th>
              <th>Chains</th>
              ${th('tvl_usd', 'TVL', 'r')}
              ${th('change_7d', '7d %', 'r')}
              ${th('age_days', 'Age', 'r')}
              ${th('live_implied', 'Implied Value', 'r')}
              ${th('token_odds', 'Token Odds', 'r')}
              ${th('live_hr', 'Farm Verdict', 'r')}
            </tr>
          </thead>
          <tbody>
            ${
              rows.length === 0
                ? '<tr><td colspan="11" style="text-align:center;padding:24px;color:var(--muted)">No protocols match active filters.</td></tr>'
                : rows
                    .map((r) => {
                      const delta = r.rank_delta > 0 ? `<span class="delta-up">▲${r.rank_delta}</span>` : r.rank_delta < 0 ? `<span class="delta-dn">▼${-r.rank_delta}</span>` : '';
                      const chLabel = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ` +${r.chains.length - 2}` : '');
                      const inCmp = S.compare.includes(r.slug);
                      return `<tr class="row-click" data-slug="${esc(r.slug)}">
                        <td class="num"><strong>#${r.live_rank}</strong>${delta}<span class="rng">[${r.rank_low}–${r.rank_high}]</span></td>
                        <td onclick="event.stopPropagation()"><input type="checkbox" class="cmp-chk" data-cmp="${esc(r.slug)}" ${inCmp ? 'checked' : ''} aria-label="Compare ${esc(r.name)}"></td>
                        <td><span class="pname">${esc(r.name)}</span> ${r.watchlist ? '<span class="pill blue">WL</span>' : ''}</td>
                        <td><span class="pill">${esc(r.category || 'Other')}</span></td>
                        <td class="pchain">${esc(chLabel || '—')}</td>
                        <td class="r num">${fmtUsd(r.tvl_usd)}</td>
                        <td class="r num" style="color:${(r.change_7d ?? 0) >= 0 ? 'var(--teal)' : 'var(--coral)'}">${fmtPct(r.change_7d)}</td>
                        <td class="r num">${r.age_days === null ? '—' : `${r.age_days}d`}</td>
                        <td class="r num"><strong>${fmtUsd(r.live_implied)}</strong></td>
                        <td class="r num"><div class="odds-box"><span>${(r.token_odds * 100).toFixed(0)}%</span><span class="odds-bar"><span class="odds-fill" style="width:${(r.token_odds * 100).toFixed(0)}%"></span></span></div></td>
                        <td class="r num">${verdictPill(r.live_verdict, fmtHr(r.live_hr))}</td>
                      </tr>`;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    `;
    document.getElementById('app').innerHTML = html;
    bindBoardEvents();
  }

  function renderSizeCurveSvg(row) {
    const W = 540;
    const H = 250;
    const pad = { l: 48, r: 18, t: 18, b: 34 };
    const xMin = 6.5;
    const xMax = 10.3;
    const yMin = 5.8;
    const yMax = 10.0;
    const px = (x) => pad.l + ((x - xMin) / (xMax - xMin)) * (W - pad.l - pad.r);
    const py = (y) => H - pad.b - ((y - yMin) / (yMax - yMin)) * (H - pad.t - pad.b);

    const x1 = xMin;
    const x2 = xMax;
    const y1 = M.a + M.b * x1;
    const y2 = M.a + M.b * x2;
    const band = M.residual_medae_tvl;
    const bandPoly = `${px(x1).toFixed(1)},${py(y1 + band).toFixed(1)} ${px(x2).toFixed(1)},${py(y2 + band).toFixed(1)} ${px(x2).toFixed(1)},${py(y2 - band).toFixed(1)} ${px(x1).toFixed(1)},${py(y1 - band).toFixed(1)}`;
    const baseY1 = Math.log10(Math.pow(10, x1) * 0.25);
    const baseY2 = Math.log10(Math.pow(10, x2) * 0.25);

    const dots = D.peers
      .map(([lt, lm]) => `<circle cx="${px(lt).toFixed(1)}" cy="${py(lm).toFixed(1)}" r="2.6" fill="#60a5fa" fill-opacity="0.48"/>`)
      .join('');

    const rx = Math.min(xMax, Math.max(xMin, Math.log10(Math.max(1, row.tvl_usd))));
    const ryCurve = Math.min(yMax, Math.max(yMin, Math.log10(Math.max(1, row.curve_value_usd))));
    const ryImp = Math.min(yMax, Math.max(yMin, Math.log10(Math.max(1, row.live_implied))));

    const xTicks = [7, 8, 9, 10].map((v) => ({ v, lbl: v === 7 ? '$10M' : v === 8 ? '$100M' : v === 9 ? '$1B' : '$10B' }));
    const yTicks = [6, 7, 8, 9, 10].map((v) => ({ v, lbl: v === 6 ? '$1M' : v === 7 ? '$10M' : v === 8 ? '$100M' : v === 9 ? '$1B' : '$10B' }));

    return `
      <div class="svg-wrap">
        <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="Huber size curve vs peers">
          ${yTicks.map((t) => `<line x1="${pad.l}" y1="${py(t.v)}" x2="${W - pad.r}" y2="${py(t.v)}" stroke="#1e2b40" stroke-width="1"/><text x="${pad.l - 6}" y="${py(t.v) + 3}" text-anchor="end" fill="#8b9bb4" font-size="10">${t.lbl}</text>`).join('')}
          ${xTicks.map((t) => `<line x1="${px(t.v)}" y1="${pad.t}" x2="${px(t.v)}" y2="${H - pad.b}" stroke="#1e2b40" stroke-width="1"/><text x="${px(t.v)}" y="${H - pad.b + 14}" text-anchor="middle" fill="#8b9bb4" font-size="10">${t.lbl}</text>`).join('')}
          <polygon points="${bandPoly}" fill="#2dd4bf" fill-opacity="0.13"/>
          <line x1="${px(x1)}" y1="${py(baseY1)}" x2="${px(x2)}" y2="${py(baseY2)}" stroke="#61728d" stroke-width="1.3" stroke-dasharray="4 4"/>
          <line x1="${px(x1)}" y1="${py(y1)}" x2="${px(x2)}" y2="${py(y2)}" stroke="#2dd4bf" stroke-width="2.2"/>
          ${dots}
          <line x1="${px(rx)}" y1="${py(ryCurve)}" x2="${px(rx)}" y2="${py(ryImp)}" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="2 2"/>
          <circle cx="${px(rx)}" cy="${py(ryCurve)}" r="4.5" fill="none" stroke="#2dd4bf" stroke-width="2"/>
          <circle cx="${px(rx)}" cy="${py(ryImp)}" r="5.5" fill="#f59e0b" stroke="#080c12" stroke-width="1.5"/>
          <text x="${px(rx) + 8}" y="${py(ryImp) + 3}" fill="#f59e0b" font-size="10.5" font-weight="700">${esc(row.name.slice(0, 18))}</text>
          <text x="${W / 2}" y="${H - 4}" text-anchor="middle" fill="#61728d" font-size="10">Protocol TVL (log10)</text>
        </svg>
        <div class="svg-cap">
          <span>Blue: ${M.peers_n} peers · Teal: Huber fit ±${band} MedAE · Dashed: 0.25×TVL</span>
          <span style="color:var(--amber)">● Implied (${fmtUsd(row.live_implied)})</span>
        </div>
      </div>`;
  }

  function renderDetail(slug) {
    const r = bySlug.get(slug);
    if (!r) {
      S.detailSlug = null;
      renderBoard();
      return;
    }
    const e = r.econ;
    const inCmp = S.compare.includes(r.slug);
    const html = `
      <div class="detail-head">
        <div>
          <button class="btn btn-sm" id="btn-back" style="margin-bottom:6px">← Back to Board</button>
          <div class="detail-title">
            <span>${esc(r.name)}</span>
            <span class="pill blue">#${r.live_rank} [${r.rank_low}–${r.rank_high}]</span>
            ${r.watchlist ? '<span class="pill teal">Watchlist</span>' : '<span class="pill">Early Radar</span>'}
            <span class="pill">${esc(r.category || 'Other')}</span>
          </div>
          <div class="pchain">Slug: <span class="num">${esc(r.slug)}</span> · Listed: ${esc(r.listed_at || 'unknown')} · Chains: ${esc(r.chains.join(', ') || '—')}</div>
        </div>
        <div>
          <button class="btn ${inCmp ? 'active' : ''}" id="btn-det-cmp">${inCmp ? 'Pinned in Compare' : '+ Add to Compare'}</button>
        </div>
      </div>

      ${renderWhatIfHtml()}

      <div class="stat-grid">
        <div class="stat"><div class="stat-k">Implied Value (Live)</div><div class="stat-v" style="color:var(--teal)">${fmtUsd(r.live_implied)}</div></div>
        <div class="stat"><div class="stat-k">Fitted Curve Base</div><div class="stat-v">${fmtUsd(r.curve_value_usd)}</div></div>
        <div class="stat"><div class="stat-k">Protocol TVL (7d)</div><div class="stat-v">${fmtUsd(r.tvl_usd)} <span style="font-size:12px;color:${(r.change_7d ?? 0) >= 0 ? 'var(--teal)' : 'var(--coral)'}">${fmtPct(r.change_7d)}</span></div></div>
        <div class="stat"><div class="stat-k">Token Odds (Logistic)</div><div class="stat-v">${(r.token_odds * 100).toFixed(1)}%</div></div>
      </div>

      <section class="detail-grid">
        <div class="card">
          <div class="card-title"><span>Size-Curve Position &amp; Valuation Formula</span><span class="num">N=${M.peers_n} peers</span></div>
          ${renderSizeCurveSvg(r)}
          <div class="formula-box">
            implied = curve(${fmtUsd(r.curve_value_usd)}) × growth(${r.live_gMult.toFixed(3)}×) × maturity(${r.live_mMult.toFixed(3)}×) × odds^${S.wo.toFixed(1)}(${r.live_oMult.toFixed(3)}×) = ${fmtUsd(r.live_implied)}
          </div>
          <div class="integrity">
            <span class="pill">7d growth clamped: ${fmtPct(r.growth_pct)}</span>
            <span class="pill">Age: ${r.age_days === null ? `unknown (${M.unknown_age_days}d prior)` : `${r.age_days} days`}</span>
            <span class="pill">Bootstrap 5–95% rank: #${r.rank_low}–#${r.rank_high}</span>
          </div>
        </div>

        <div class="card">
          <div class="card-title"><span>Costed Farm Plan &amp; Net-$/Hour Verdict</span>${verdictPill(r.live_verdict, `${r.live_verdict} (${fmtHr(r.live_hr)})`)}</div>
          <div class="econ-grid">
            <div class="stat"><div class="stat-k">Primary Chain</div><div class="stat-v">${esc(e.primary_chain)}</div><div class="kpi-s">$${e.gas_per_tx_usd.toFixed(2)}/tx · ${e.tx_count} txs</div></div>
            <div class="stat"><div class="stat-k">Ticket / Hold</div><div class="stat-v">${fmtUsd(e.capital_usd)}</div><div class="kpi-s">${e.hold_days}d (${e.weeks} wks)</div></div>
            <div class="stat"><div class="stat-k">Total Friction</div><div class="stat-v">$${e.total_cost_usd.toFixed(2)}</div><div class="kpi-s">Gas $${e.gas_cost_usd.toFixed(2)} + Fee $${e.fee_cost_usd.toFixed(2)} + Carry $${e.carry_cost_usd.toFixed(2)}</div></div>
            <div class="stat"><div class="stat-k">Est. Gross EV</div><div class="stat-v">$${r.live_gross.toFixed(2)}</div><div class="kpi-s">8% pool × 3× active share</div></div>
            <div class="stat"><div class="stat-k">Net EV (${e.active_hours}h)</div><div class="stat-v" style="color:${r.live_net >= 0 ? 'var(--teal)' : 'var(--coral)'}">${r.live_net >= 0 ? '+' : '-'}$${Math.abs(r.live_net).toFixed(2)}</div><div class="kpi-s">Break-even: $${e.breakeven_ev_usd.toFixed(2)}</div></div>
            <div class="stat"><div class="stat-k">Hourly Verdict</div><div class="stat-v">${fmtHr(r.live_hr)}</div><div class="kpi-s">${e.secondary_chain ? `+ ${esc(e.secondary_chain)}` : 'Single-chain focus'}</div></div>
          </div>
          <div class="step-list">
            ${r.steps
              .map((st, idx) => {
                const actionText =
                  idx === 5
                    ? `Unwind $${e.capital_usd} on ${e.primary_chain} after ${e.hold_days}d, log tx hashes; estimated net EV ${r.live_net >= 0 ? '+' : '-'}$${Math.abs(r.live_net).toFixed(2)} (${fmtHr(r.live_hr)}).`
                    : st.a;
                return `<div class="step-card">
                  <div class="step-num">${idx + 1}</div>
                  <div><div class="step-t">${esc(st.t)}</div><div class="step-a">${esc(actionText)}</div></div>
                  <div class="step-meta">$${st.c.toFixed(2)}<br>${st.m} min</div>
                </div>`;
              })
              .join('')}
          </div>
        </div>
      </section>
    `;
    document.getElementById('app').innerHTML = html;
    bindWhatIfEvents();
    document.getElementById('btn-back').addEventListener('click', () => {
      S.detailSlug = null;
      render();
    });
    document.getElementById('btn-det-cmp').addEventListener('click', () => {
      toggleCompare(r.slug);
      render();
    });
  }

  function renderCompare() {
    const picks = [...S.compare];
    for (const r of D.rows) {
      if (picks.length >= 3) break;
      if (!picks.includes(r.slug)) picks.push(r.slug);
    }
    const selRows = picks.slice(0, 3).map((s) => bySlug.get(s)).filter(Boolean);
    const opts = D.rows.map((r) => `<option value="${esc(r.slug)}">#${r.live_rank} ${esc(r.name)} (${fmtUsd(r.live_implied)})</option>`).join('');

    const metrics = [
      ['Rank [5–95%]', (r) => `#${r.live_rank} [${r.rank_low}–${r.rank_high}]`, (r) => -r.live_rank],
      ['Category', (r) => r.category || 'Other', null],
      ['Primary Farm Chain', (r) => `${r.econ.primary_chain} ($${r.econ.gas_per_tx_usd.toFixed(2)}/tx)`, null],
      ['TVL', (r) => fmtUsd(r.tvl_usd), (r) => r.tvl_usd],
      ['7d Growth', (r) => fmtPct(r.change_7d), (r) => r.change_7d ?? -999],
      ['Age (Days)', (r) => (r.age_days === null ? '—' : `${r.age_days}d`), (r) => r.age_days ?? -1],
      ['Curve Base Value', (r) => fmtUsd(r.curve_value_usd), (r) => r.curve_value_usd],
      ['Token Odds', (r) => `${(r.token_odds * 100).toFixed(1)}%`, (r) => r.token_odds],
      ['Implied Value', (r) => fmtUsd(r.live_implied), (r) => r.live_implied],
      ['Farm Capital / Hold', (r) => `${fmtUsd(r.econ.capital_usd)} · ${r.econ.hold_days}d`, null],
      ['Total Friction Cost', (r) => `$${r.econ.total_cost_usd.toFixed(2)}`, (r) => -r.econ.total_cost_usd],
      ['Net EV ($)', (r) => `${r.live_net >= 0 ? '+' : '-'}$${Math.abs(r.live_net).toFixed(2)}`, (r) => r.live_net],
      ['Net $/Hour Verdict', (r) => `${fmtHr(r.live_hr)} (${r.live_verdict})`, (r) => r.live_hr],
    ];

    const html = `
      <div class="card" style="margin-bottom:12px">
        <div class="card-title"><span>Side-by-Side Protocol Comparison (Pick Any 3)</span><span class="pchain">Best metric per row highlighted in teal</span></div>
        <div class="cmp-pickers">
          ${[0, 1, 2]
            .map(
              (i) => `<select class="sel cmp-sel" data-idx="${i}">${opts.replace(`value="${esc(picks[i] || '')}"`, `value="${esc(picks[i] || '')}" selected`)}</select>`,
            )
            .join('')}
        </div>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th>Metric</th>${selRows.map((r) => `<th><a href="#detail=${encodeURIComponent(r.slug)}" style="color:var(--teal);text-decoration:none">${esc(r.name)}</a></th>`).join('')}</tr></thead>
          <tbody>
            ${metrics
              .map(([label, fmt, scoreFn]) => {
                let best = -Infinity;
                if (scoreFn) for (const r of selRows) best = Math.max(best, scoreFn(r));
                return `<tr><td><strong>${label}</strong></td>${selRows
                  .map((r) => {
                    const isBest = scoreFn && scoreFn(r) === best;
                    return `<td class="num ${isBest ? 'cmp-best' : ''}">${esc(fmt(r))}</td>`;
                  })
                  .join('')}</tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
    document.getElementById('app').innerHTML = html;
    document.querySelectorAll('.cmp-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        const nextSlug = e.target.value;
        const cur = picks.slice(0, 3);
        const existing = cur.indexOf(nextSlug);
        if (existing >= 0 && existing !== idx) cur[existing] = cur[idx];
        cur[idx] = nextSlug;
        S.compare = cur;
        render();
      });
    });
  }

  function renderLedger() {
    const q = S.ledgerQ.trim().toLowerCase();
    const list = D.ledger.filter((t) => {
      if (S.ledgerTab !== 'all' && t[6] !== S.ledgerTab) return false;
      if (q && !t[1].toLowerCase().includes(q) && !t[0].toLowerCase().includes(q) && !t[2].toLowerCase().includes(q)) return false;
      return true;
    });
    const html = `
      <div class="card" style="margin-bottom:12px">
        <div class="card-title"><span>Complete 758-Protocol Snapshot Accounting Ledger</span><span class="num">${C.ranked} ranked + ${C.live} live-token + ${C.excluded} excluded = ${C.total}</span></div>
        <div class="toolbar-row">
          <input class="inp inp-search" id="l-q" type="search" placeholder="Search all 758 protocols..." value="${esc(S.ledgerQ)}">
          <button class="btn ${S.ledgerTab === 'all' ? 'active' : ''}" data-lt="all">All (${C.total})</button>
          <button class="btn ${S.ledgerTab === 'ranked' ? 'active' : ''}" data-lt="ranked">Ranked Pre-Token (${C.ranked})</button>
          <button class="btn ${S.ledgerTab === 'live-token' ? 'active' : ''}" data-lt="live-token">Live Token Set Aside (${C.live})</button>
          <button class="btn ${S.ledgerTab === 'excluded' ? 'active' : ''}" data-lt="excluded">Excluded (${C.excluded})</button>
        </div>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th>Protocol</th><th>Category</th><th>Primary Chain</th><th class="r">TVL</th><th class="r">Market Cap</th><th>Status</th><th>Rank / Reason</th></tr></thead>
          <tbody>
            ${list
              .map(([slug, name, cat, ch, tvl, mcap, st, det]) => {
                const pillCls = st === 'ranked' ? 'teal' : st === 'live-token' ? 'blue' : 'amber';
                const link = st === 'ranked' ? `<a href="#detail=${encodeURIComponent(slug)}" style="color:var(--text);text-decoration:none;font-weight:600">${esc(name)}</a>` : `<span class="pname">${esc(name)}</span>`;
                return `<tr>
                  <td>${link} <span class="pchain">(${esc(slug)})</span></td>
                  <td>${esc(cat)}</td>
                  <td class="pchain">${esc(ch)}</td>
                  <td class="r num">${fmtUsd(tvl)}</td>
                  <td class="r num">${fmtUsd(mcap)}</td>
                  <td><span class="pill ${pillCls}">${esc(st)}</span></td>
                  <td class="num">${esc(det)}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
    document.getElementById('app').innerHTML = html;
    document.getElementById('l-q').addEventListener('input', (e) => {
      S.ledgerQ = e.target.value;
      renderLedger();
      const inp = document.getElementById('l-q');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    document.querySelectorAll('[data-lt]').forEach((b) =>
      b.addEventListener('click', () => {
        S.ledgerTab = b.dataset.lt;
        renderLedger();
      }),
    );
  }

  function renderEvidence() {
    const sp = [EV.splits.tvl, EV.splits.age];
    const maxW = Math.max(...EV.odds.top_weights.map((w) => Math.abs(w.weight)), 0.01);
    const gasEntries = Object.entries(D.gas).sort((a, b) => b[1] - a[1]);

    const html = `
      <div class="ev-grid">
        <div class="card">
          <div class="card-title"><span>Size-Curve Fit &amp; Twice Held-Out Validation</span><span class="num">Huber IRLS (N=${M.peers_n})</span></div>
          <p class="guide-text">Fitted on ${M.peers_n} eligible token-having peers: <span class="num">log10(mcap) = ${M.a.toFixed(8)} + ${M.b.toFixed(8)}·log10(TVL)</span>. Terms <span class="num">(w_g=${M.w_g}, w_m=${M.w_m})</span> are kept only because they strictly beat the unadjusted Huber curve and the starter flat <span class="num">0.25×TVL</span> baseline on BOTH independent 2-fold held-out splits.</p>
          <table>
            <thead><tr><th>Validation Split</th><th class="r">Flat 0.25×TVL</th><th class="r">Starter Full</th><th class="r">Huber Only</th><th class="r">Selected Fit</th></tr></thead>
            <tbody>
              ${sp
                .map(
                  (s) => `<tr>
                    <td>${esc(s.name)}</td>
                    <td class="r num">${s.flat_025_medae.toFixed(4)}</td>
                    <td class="r num">${s.starter_full_medae.toFixed(4)}</td>
                    <td class="r num">${s.huber_only_medae.toFixed(4)}</td>
                    <td class="r num" style="color:var(--teal);font-weight:700">${s.selected_medae.toFixed(4)}</td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-title"><span>Logistic Token-Issuance Odds Model</span><span class="num">N=${EV.odds.n_total} (${EV.odds.n_pos} live)</span></div>
          <div class="kpi-row" style="grid-template-columns:repeat(3,1fr)">
            <div class="kpi"><div class="kpi-l">5-Fold OOF AUC</div><div class="kpi-v" style="color:var(--teal)">${EV.odds.oof_auc_5fold}</div></div>
            <div class="kpi"><div class="kpi-l">TVL Split AUC</div><div class="kpi-v">${EV.odds.tvl_auc_2fold}</div></div>
            <div class="kpi"><div class="kpi-l">Age Split AUC</div><div class="kpi-v">${EV.odds.age_auc_2fold}</div></div>
          </div>
          ${EV.odds.top_weights
            .map((w) => {
              const pct = Math.min(100, (Math.abs(w.weight) / maxW) * 100);
              return `<div class="wbar-row">
                <span class="pchain">${esc(w.feature)}</span>
                <div class="wbar-track"><div class="${w.weight >= 0 ? 'wbar-pos' : 'wbar-neg'}" style="width:${pct.toFixed(1)}%"></div></div>
                <span class="num r">${w.weight >= 0 ? '+' : ''}${w.weight.toFixed(3)}</span>
              </div>`;
            })
            .join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>Assumed Per-Transaction Gas Schedule &amp; Farm Economics Model</span><span class="num">200× Bootstrap Ranks</span></div>
        <p class="guide-text">Pro-rata farm EV assumes an 8% community token pool, 3× active-farmer share vs passive TVL, 1.5% annualized net yield carry drag, and category-specific swap/margin fees. Fallback gas for unlisted chains: $0.25/tx.</p>
        <div class="gas-grid">
          ${gasEntries.map(([ch, g]) => `<div class="gas-item"><span>${esc(ch)}</span><span class="num">$${g.toFixed(2)}/tx</span></div>`).join('')}
        </div>
      </div>
    `;
    document.getElementById('app').innerHTML = html;
  }

  function toggleCompare(slug) {
    const idx = S.compare.indexOf(slug);
    if (idx >= 0) S.compare.splice(idx, 1);
    else {
      if (S.compare.length >= 3) S.compare.shift();
      S.compare.push(slug);
    }
  }

  function bindWhatIfEvents() {
    const wg = document.getElementById('sl-wg');
    const wm = document.getElementById('sl-wm');
    const wo = document.getElementById('sl-wo');
    if (!wg) return;
    const onMove = (e) => {
      const activeId = e.target && e.target.id;
      S.wg = Number(wg.value);
      S.wm = Number(wm.value);
      S.wo = Number(wo.value);
      recomputeBoard();
      render();
      if (activeId) {
        const el = document.getElementById(activeId);
        if (el) el.focus();
      }
    };
    wg.addEventListener('input', onMove);
    wm.addEventListener('input', onMove);
    wo.addEventListener('input', onMove);
    const rst = document.getElementById('btn-reset-wi');
    if (rst) {
      rst.addEventListener('click', () => {
        S.wg = M.w_g;
        S.wm = M.w_m;
        S.wo = M.w_o;
        recomputeBoard();
        render();
      });
    }
  }

  function bindBoardEvents() {
    document.getElementById('btn-go-ev').addEventListener('click', () => {
      S.tab = 'evidence';
      render();
    });
    document.getElementById('f-q').addEventListener('input', (e) => {
      S.q = e.target.value;
      renderBoard();
      const inp = document.getElementById('f-q');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    document.getElementById('f-cat').addEventListener('change', (e) => {
      S.cat = e.target.value;
      render();
    });
    document.getElementById('f-tvl').addEventListener('change', (e) => {
      S.minTvl = Number(e.target.value);
      render();
    });
    document.getElementById('f-wl').addEventListener('click', () => {
      S.wlOnly = !S.wlOnly;
      render();
    });
    document.getElementById('f-pos').addEventListener('click', () => {
      S.posOnly = !S.posOnly;
      render();
    });
    document.getElementById('btn-wi').addEventListener('click', () => {
      S.showWhatIf = !S.showWhatIf;
      render();
    });
    for (const id of ['btn-clear', 'btn-clear-2']) {
      const b = document.getElementById(id);
      if (b) {
        b.addEventListener('click', () => {
          S.q = '';
          S.chains.clear();
          S.cat = 'ALL';
          S.minTvl = 0;
          S.wlOnly = false;
          S.posOnly = false;
          render();
        });
      }
    }
    document.querySelectorAll('[data-chain]').forEach((b) => {
      b.addEventListener('click', () => {
        const ch = b.dataset.chain;
        if (S.chains.has(ch)) S.chains.delete(ch);
        else S.chains.add(ch);
        render();
      });
    });
    document.querySelectorAll('th.sort').forEach((th) => {
      th.addEventListener('click', () => {
        const k = th.dataset.sort;
        if (S.sortKey === k) S.sortDir *= -1;
        else {
          S.sortKey = k;
          S.sortDir = k === 'live_rank' || k === 'name' ? 1 : -1;
        }
        renderBoard();
      });
    });
    document.querySelectorAll('.row-click').forEach((tr) => {
      tr.addEventListener('click', () => {
        S.detailSlug = tr.dataset.slug;
        render();
      });
    });
    document.querySelectorAll('.cmp-chk').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        toggleCompare(e.target.dataset.cmp);
        syncChrome();
        document.querySelectorAll('.cmp-chk').forEach((el) => {
          el.checked = S.compare.includes(el.dataset.cmp);
        });
      });
    });
    bindWhatIfEvents();
  }

  function render() {
    syncChrome();
    syncHash();
    if (S.detailSlug) renderDetail(S.detailSlug);
    else if (S.tab === 'compare') renderCompare();
    else if (S.tab === 'ledger') renderLedger();
    else if (S.tab === 'evidence') renderEvidence();
    else renderBoard();
  }

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      S.detailSlug = null;
      S.tab = btn.dataset.tab;
      render();
    });
  });

  window.addEventListener('hashchange', () => {
    applyHash();
    render();
  });

  recomputeBoard();
  applyHash();
  render();
})();
