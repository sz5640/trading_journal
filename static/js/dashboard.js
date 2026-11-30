/* Home page glue: boots the calendar + stats panel, drives the
 * starting-capital editor dialog (edits there ripple into both, since
 * every percentage on this page is derived from that one setting), and
 * the day-detail dialog opened by clicking a calendar cell. */

document.addEventListener("DOMContentLoaded", () => {
  StatsPanel.init();

  // ------------------------------------------------------- starting capital
  const capitalDialog = document.getElementById("capital-dialog");
  const capitalInput = document.getElementById("capital-input");
  const capitalError = document.getElementById("capital-error");
  const editCapitalBtn = document.getElementById("edit-capital-btn");
  const capitalCancelBtn = document.getElementById("capital-cancel");
  const capitalSaveBtn = document.getElementById("capital-save");

  async function openCapitalDialog() {
    capitalError.classList.add("hidden");
    try {
      const settings = await Api.getSettings(localStorage.getItem("activeAccountId"));
      capitalInput.value = settings.starting_capital;
    } catch (err) {
      capitalInput.value = "";
    }
    capitalDialog.classList.remove("hidden");
    capitalInput.focus();
    capitalInput.select();
  }

  function closeCapitalDialog() {
    capitalDialog.classList.add("hidden");
  }

  async function saveCapital() {
    const value = parseFloat(capitalInput.value);
    if (Number.isNaN(value) || value <= 0) {
      capitalError.textContent = "Enter a starting capital greater than 0.";
      capitalError.classList.remove("hidden");
      return;
    }
    try {
      await Api.updateSettings({ starting_capital: value, account_id: localStorage.getItem("activeAccountId") });
      closeCapitalDialog();
      CalendarView.refresh();
      StatsPanel.refresh();
    } catch (err) {
      capitalError.textContent = err.message || "Could not save starting capital.";
      capitalError.classList.remove("hidden");
    }
  }

  editCapitalBtn.addEventListener("click", openCapitalDialog);
  capitalCancelBtn.addEventListener("click", closeCapitalDialog);
  capitalSaveBtn.addEventListener("click", saveCapital);
  capitalDialog.addEventListener("click", (e) => { if (e.target === capitalDialog) closeCapitalDialog(); });
  capitalInput.addEventListener("keydown", (e) => { if (e.key === "Enter") saveCapital(); });

  // -------------------------------------------------------------- day detail
  const dayDialog = document.getElementById("day-dialog");
  const dayTitle = document.getElementById("day-dialog-title");
  const daySummary = document.getElementById("day-dialog-summary");
  const dayChartEl = document.getElementById("day-chart");
  const dayGainLossEl = document.getElementById("day-gainloss-chart");
  const dayListEl = document.getElementById("day-trades-list");
  const dayCloseBtn = document.getElementById("day-dialog-close");

  function formatDayTitle(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      weekday: "long", month: "long", day: "numeric", year: "numeric",
    });
  }

  function renderDayTrades(trades, iso) {
    dayListEl.innerHTML = "";
    if (trades.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No trades on this day.";
      dayListEl.appendChild(empty);

      const addLink = document.createElement("a");
      addLink.className = "link-btn";
      addLink.href = `/trades?mode=add&date=${iso}`;
      addLink.textContent = "+ Log a trade for this day";
      dayListEl.appendChild(addLink);
      return;
    }

    trades.forEach((t) => {
      const row = document.createElement("a");
      row.className = "day-trade-row";
      row.href = `/trades?id=${t.id}`;

      const left = document.createElement("span");
      const ticker = document.createElement("span");
      ticker.className = "day-trade-row__ticker";
      ticker.textContent = t.ticker;
      const time = document.createElement("span");
      time.className = "day-trade-row__time";
      time.textContent = Fmt.time12(t.trade_time);
      left.appendChild(ticker);
      left.appendChild(time);

      const profit = document.createElement("span");
      profit.className = `day-trade-row__profit ${t.profit >= 0 ? "trade-card__profit--pos" : "trade-card__profit--neg"}`;
      profit.textContent = Fmt.money(t.profit, { sign: true });

      row.appendChild(left);
      row.appendChild(profit);
      dayListEl.appendChild(row);
    });
  }

  async function openDayDialog(iso) {
    dayTitle.textContent = formatDayTitle(iso);
    daySummary.textContent = "Loading…";
    dayChartEl.innerHTML = "";
    dayGainLossEl.innerHTML = "";
    dayListEl.innerHTML = "";
    dayDialog.classList.remove("hidden");

    let detail;
    try {
      detail = await Api.getCalendarDay(iso, localStorage.getItem("activeAccountId"), localStorage.getItem("activeInstrument") || "all");
    } catch (err) {
      daySummary.textContent = "Could not load this day.";
      return;
    }

    if (detail.trade_count === 0) {
      daySummary.textContent = "No trades logged.";
    } else {
      const pct = detail.pct === null ? "—" : Fmt.percent(detail.pct);
      const winRate = detail.win_rate === null ? "—" : `${detail.win_rate.toFixed(1)}%`;
      daySummary.textContent =
        `${Fmt.money(detail.pnl, { sign: true })} (${pct}) · ${winRate} win rate · ${detail.win_count}W / ${detail.loss_count}L` +
        (detail.break_even_count ? ` · ${detail.break_even_count} BE` : "") +
        ` · ${detail.trade_count} trade${detail.trade_count === 1 ? "" : "s"}`;
    }

    const points = detail.intraday.map((p) => ({ date: p.time, balance: p.pnl }));
    Charts.lineChart(dayChartEl, points, {
      formatValue: (v) => Fmt.money(v, { sign: true }),
      formatLabel: (t) => (t === "Open" ? "Open" : Fmt.time12(t)),
      ariaLabel: `Profit and loss through the day on ${iso}`,
    });

    Charts.gainLossBarChart(dayGainLossEl, {
      avgGain: detail.avg_gain,
      avgLoss: detail.avg_loss,
      winCount: detail.win_count,
      lossCount: detail.loss_count,
    }, {
      formatValue: (v) => Fmt.money(v, { sign: true }),
      height: 160,
      ariaLabel: `Average win versus average loss on ${iso}`,
    });

    renderDayTrades(detail.trades, iso);
  }

  function closeDayDialog() {
    dayDialog.classList.add("hidden");
  }

  dayCloseBtn.addEventListener("click", closeDayDialog);
  dayDialog.addEventListener("click", (e) => { if (e.target === dayDialog) closeDayDialog(); });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!dayDialog.classList.contains("hidden")) closeDayDialog();
    else if (!capitalDialog.classList.contains("hidden")) closeCapitalDialog();
  });

  window.addEventListener("accountChanged", () => {
    CalendarView.refresh();
    StatsPanel.refresh();
  });

  CalendarView.init({ onDayClick: openDayDialog });
});
