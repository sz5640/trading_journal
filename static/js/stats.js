/* Statistics panel: period toggle (week/month/year/all) drives the stat
 * tiles plus the equity-curve and hourly-win-rate charts. Win rate is
 * deliberately left in neutral ink -- a low win rate isn't necessarily
 * "bad" for a trader running good risk/reward, so it doesn't get the
 * green/red treatment that signed P&L and growth get. */

const StatsPanel = (() => {
  let period = "month";
  let instrument = "all";
  let toggleEl, instrumentToggleEl, balanceEl, pnlEl, growthEl, winrateEl, winlossEl, equityContainer, hourlyContainer, gainLossContainer, gainLossPerShareBlock, gainLossPerShareContainer;
  let renderId = 0;

  function setValueTone(el, value) {
    el.classList.remove("stat-tile__value--pos", "stat-tile__value--neg");
    if (value !== null && value !== undefined) {
      el.classList.add(value >= 0 ? "stat-tile__value--pos" : "stat-tile__value--neg");
    }
  }

  async function render() {
    const requestId = ++renderId;
    let stats;
    try {
      stats = await Api.getStats(period, localStorage.getItem("activeAccountId"), instrument);
    } catch (err) {
      console.error("Failed to load stats:", err);
      return;
    }
    if (requestId !== renderId) return;

    balanceEl.textContent = Fmt.money(stats.current_balance);

    const accountSelect = document.getElementById("account-select");
    const isGeneral = Boolean(accountSelect && accountSelect.selectedOptions[0]
      && accountSelect.selectedOptions[0].dataset.isGeneral === "true");
    const equityBlock = document.getElementById("equity-chart-block");
    if (equityBlock) equityBlock.classList.toggle("hidden", isGeneral);
    const growthTile = document.getElementById("growth-tile");
    if (growthTile) growthTile.classList.toggle("hidden", isGeneral);
    const balanceTile = document.getElementById("capital-balance-tile");
    if (balanceTile) balanceTile.classList.toggle("hidden", isGeneral);
    const capitalEdit = document.getElementById("edit-capital-btn");
    if (capitalEdit) capitalEdit.classList.toggle("hidden", isGeneral);

    pnlEl.textContent = Fmt.money(stats.period_pnl, { sign: true });
    setValueTone(pnlEl, stats.period_pnl);

    growthEl.textContent = stats.growth_pct === null ? "—" : Fmt.percent(stats.growth_pct);
    setValueTone(growthEl, stats.growth_pct);

    winrateEl.textContent = stats.win_rate === null ? "—" : `${stats.win_rate.toFixed(1)}%`;
    winlossEl.textContent = stats.total_count === 0
      ? "No trades yet"
      : stats.break_even_count || stats.decisive_count < stats.total_count
        ? `${stats.win_count}W / ${stats.loss_count}L of ${stats.decisive_count} decided · ${stats.break_even_count} BE of ${stats.total_count}`
        : `${stats.win_count}W / ${stats.loss_count}L of ${stats.total_count}`;

    if (!isGeneral) Charts.lineChart(equityContainer, stats.equity_curve, {
      formatValue: (v) => Fmt.money(v),
      formatLabel: (d) => Fmt.dateLabel(d),
      ariaLabel: "Equity curve for the selected period",
    });

    Charts.barChart(hourlyContainer, stats.hourly, {
      formatValue: (v) => `${Math.round(v)}%`,
      formatLabel: (h) => Fmt.hour(h),
      ariaLabel: "Win rate by hour of day for the selected period",
    });

    Charts.gainLossBarChart(gainLossContainer, {
      avgGain: stats.avg_gain,
      avgLoss: stats.avg_loss,
      winCount: stats.win_count,
      lossCount: stats.loss_count,
    }, {
      formatValue: (v) => Fmt.money(v, { sign: true }),
      ariaLabel: "Average win versus average loss for the selected period",
    });

    const showPerShare = instrument === "stock" || instrument === "option";
    gainLossPerShareBlock.classList.toggle("hidden", !showPerShare);
    if (showPerShare) {
      Charts.gainLossBarChart(gainLossPerShareContainer, {
        avgGain: stats.avg_gain_per_share,
        avgLoss: stats.avg_loss_per_share,
        winCount: stats.win_count_per_share,
        lossCount: stats.loss_count_per_share,
      }, {
        formatValue: (v) => `${v < 0 ? "-$" : "+$"}${Math.abs(v).toFixed(3)}`,
        ariaLabel: "Average win versus average loss per share for the selected period",
      });
    }
  }

  function setPeriod(p) {
    period = p;
    [...toggleEl.querySelectorAll("button")].forEach((btn) => {
      const active = btn.dataset.period === p;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    render();
  }

  function setInstrument(value) {
    instrument = value;
    [...instrumentToggleEl.querySelectorAll("button")].forEach((btn) => {
      const active = btn.dataset.instrument === value;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    render();
  }

  function init() {
    toggleEl = document.getElementById("period-toggle");
    instrumentToggleEl = document.getElementById("instrument-toggle");
    balanceEl = document.getElementById("stat-balance");
    pnlEl = document.getElementById("stat-pnl");
    growthEl = document.getElementById("stat-growth");
    winrateEl = document.getElementById("stat-winrate");
    winlossEl = document.getElementById("stat-winloss");
    equityContainer = document.getElementById("equity-chart");
    hourlyContainer = document.getElementById("hourly-chart");
    gainLossContainer = document.getElementById("gainloss-chart");
    gainLossPerShareBlock = document.getElementById("gainloss-per-share-chart-block");
    gainLossPerShareContainer = document.getElementById("gainloss-per-share-chart");

    toggleEl.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => setPeriod(btn.dataset.period));
    });
    instrumentToggleEl.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        setInstrument(btn.dataset.instrument);
        localStorage.setItem("activeInstrument", btn.dataset.instrument);
        window.dispatchEvent(new CustomEvent("instrumentChanged", { detail: { instrument: btn.dataset.instrument } }));
      });
    });

    instrument = localStorage.getItem("activeInstrument") || "all";
    setInstrument(instrument);
    window.addEventListener("accountChanged", render);
  }

  return { init, refresh: render };
})();
