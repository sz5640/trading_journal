/* Month-view calendar: fetches per-day P&L aggregates for the visible
 * month and paints each day green/red/neutral. Navigation is local to
 * this component -- it does not affect the stats period toggle. */

const CalendarView = (() => {
  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];

  let state = { year: 0, month: 0 };
  let instrument = "all";
  let renderId = 0;
  let titleEl, gridEl, prevBtn, nextBtn;
  let onDayClick = () => {};

  function pad2(n) { return String(n).padStart(2, "0"); }
  function isoDate(y, m, d) { return `${y}-${pad2(m)}-${pad2(d)}`; }

  async function render() {
    const requestId = ++renderId;
    titleEl.textContent = `${MONTH_NAMES[state.month - 1]} ${state.year}`;

    let data = [];
    try {
      data = await Api.getCalendar(state.year, state.month, localStorage.getItem("activeAccountId"), instrument);
    } catch (err) {
      console.error("Failed to load calendar:", err);
    }
    if (requestId !== renderId) return;
    const byDate = {};
    data.forEach((d) => { byDate[d.date] = d; });

    gridEl.innerHTML = "";
    const firstOfMonth = new Date(state.year, state.month - 1, 1);
    const leading = firstOfMonth.getDay();
    const daysInMonth = new Date(state.year, state.month, 0).getDate();
    const today = new Date();
    const todayIso = isoDate(today.getFullYear(), today.getMonth() + 1, today.getDate());

    for (let i = 0; i < leading; i++) {
      const blank = document.createElement("div");
      blank.className = "cal-day cal-day--outside";
      gridEl.appendChild(blank);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = isoDate(state.year, state.month, day);
      const agg = byDate[iso];

      const cell = document.createElement("div");
      cell.className = "cal-day";
      if (agg) cell.classList.add(agg.pnl >= 0 ? "cal-day--pos" : "cal-day--neg");
      if (iso === todayIso) cell.classList.add("cal-day--today");
      cell.tabIndex = 0;
      cell.setAttribute("role", "button");

      const num = document.createElement("span");
      num.className = "cal-day__num";
      num.textContent = String(day);
      cell.appendChild(num);

      if (agg) {
        const pnl = document.createElement("span");
        pnl.className = "cal-day__pnl";
        pnl.textContent = Fmt.money(agg.pnl, { sign: true });
        cell.appendChild(pnl);

        const pct = document.createElement("span");
        pct.className = "cal-day__pct";
        pct.textContent = agg.pct === null ? "—" : Fmt.percent(agg.pct);
        cell.appendChild(pct);

        cell.title = `${iso}: ${Fmt.money(agg.pnl, { sign: true })} (${agg.trade_count} trade${agg.trade_count === 1 ? "" : "s"})`;
        cell.setAttribute("aria-label", `${iso}: ${Fmt.money(agg.pnl, { sign: true })}, ${agg.trade_count} trade${agg.trade_count === 1 ? "" : "s"}. Click for details.`);
      } else {
        cell.setAttribute("aria-label", `${iso}: no trades. Click for details.`);
      }

      cell.addEventListener("click", () => onDayClick(iso));
      cell.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onDayClick(iso); }
      });

      gridEl.appendChild(cell);
    }
  }

  function shiftMonth(delta) {
    let { year, month } = state;
    month += delta;
    if (month < 1) { month = 12; year -= 1; }
    if (month > 12) { month = 1; year += 1; }
    state = { year, month };
    render();
  }

  function init(opts = {}) {
    onDayClick = opts.onDayClick || (() => {});
    titleEl = document.getElementById("cal-title");
    gridEl = document.getElementById("calendar-days");
    prevBtn = document.getElementById("cal-prev");
    nextBtn = document.getElementById("cal-next");

    const now = new Date();
    state = { year: now.getFullYear(), month: now.getMonth() + 1 };

    instrument = localStorage.getItem("activeInstrument") || "all";
    window.addEventListener("instrumentChanged", (e) => {
      instrument = e.detail.instrument;
      render();
    });
    prevBtn.addEventListener("click", () => shiftMonth(-1));
    nextBtn.addEventListener("click", () => shiftMonth(1));

    render();
  }

  return { init, refresh: render };
})();
