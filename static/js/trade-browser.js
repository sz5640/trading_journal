/* Browses the full trade history one trade at a time (Prev/Next), which
 * is the primary way this app is meant to be read back -- not a big table. */

const TradeBrowser = (() => {
  let trades = [];
  let index = -1;
  let loadId = 0;
  let onEdit = () => {};
  let posEl, prevBtn, nextBtn, cardEl;

  function field(label, value) {
    const wrap = document.createElement("div");
    const l = document.createElement("div");
    l.className = "trade-card__field-label";
    l.textContent = label;
    const v = document.createElement("div");
    v.className = "trade-card__field-value";
    v.textContent = value;
    wrap.appendChild(l);
    wrap.appendChild(v);
    return wrap;
  }

  function renderEmpty() {
    cardEl.innerHTML = "";
    const div = document.createElement("div");
    div.className = "empty-state";
    div.textContent = "No trades logged yet. Click “Add Trade” to log your first one.";
    cardEl.appendChild(div);
    posEl.textContent = "No trades yet";
    prevBtn.disabled = true;
    nextBtn.disabled = true;
  }

  function render() {
    if (trades.length === 0) { renderEmpty(); return; }
    index = Math.max(0, Math.min(trades.length - 1, index));
    const t = trades[index];

    posEl.textContent = `Trade ${index + 1} of ${trades.length}`;
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index === trades.length - 1;

    cardEl.innerHTML = "";

    const header = document.createElement("div");
    header.className = "trade-card__header";

    const left = document.createElement("div");
    const ticker = document.createElement("div");
    ticker.className = "trade-card__ticker";
    ticker.textContent = t.ticker;
    const meta = document.createElement("div");
    meta.className = "trade-card__meta";
    meta.textContent = Fmt.dateTimeLong(t.trade_date, Fmt.time12(t.trade_time));
    left.appendChild(ticker);
    left.appendChild(meta);

    const profit = document.createElement("div");
    profit.className = `trade-card__profit ${t.profit >= 0 ? "trade-card__profit--pos" : "trade-card__profit--neg"}`;
    profit.textContent = Fmt.money(t.profit, { sign: true });

    header.appendChild(left);
    header.appendChild(profit);
    cardEl.appendChild(header);

    const grid = document.createElement("div");
    grid.className = "trade-card__grid";
    grid.appendChild(field("Shares", t.shares === null || t.shares === undefined ? "—" : String(t.shares)));
    grid.appendChild(field("Price Bought", t.price_bought === null || t.price_bought === undefined ? "—" : Fmt.money(t.price_bought)));
    grid.appendChild(field("Price Sold", t.price_sold === null || t.price_sold === undefined ? "—" : Fmt.money(t.price_sold)));
    grid.appendChild(field("Time", Fmt.time12(t.trade_time)));
    if (t.break_even) grid.appendChild(field("Outcome", "Break-even"));
    cardEl.appendChild(grid);

    if (t.note) {
      const note = document.createElement("div");
      note.className = "trade-card__note";
      note.textContent = t.note;
      cardEl.appendChild(note);
    }

    const paths = t.images && t.images.length ? t.images : (t.image_path ? [t.image_path] : []);
    if (paths.length) {
      const gallery = document.createElement("div");
      gallery.className = "trade-card__gallery";
      paths.forEach((path) => {
        const img = document.createElement("img");
        img.className = "trade-card__image";
        img.src = `/static/${path}`;
        img.alt = `Chart screenshot for ${t.ticker} on ${t.trade_date}`;
        img.loading = "lazy";
        gallery.appendChild(img);
      });
      cardEl.appendChild(gallery);
    }

    const actions = document.createElement("div");
    actions.className = "trade-card__actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn--ghost";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => onEdit(t));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn--ghost";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => removeTrade(t));

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);
    cardEl.appendChild(actions);
  }

  async function removeTrade(t) {
    if (!window.confirm(`Delete the ${t.ticker} trade from ${t.trade_date}? This cannot be undone.`)) return;
    try {
      await Api.deleteTrade(t.id);
      await load();
      index = Math.min(index, trades.length - 1);
      render();
    } catch (err) {
      window.alert(err.message || "Could not delete trade.");
    }
  }

  async function load() {
    const requestId = ++loadId;
    try {
      const loadedTrades = await Api.getTrades(localStorage.getItem("activeAccountId"));
      if (requestId === loadId) trades = loadedTrades;
    } catch (err) {
      console.error("Failed to load trades:", err);
      if (requestId === loadId) trades = [];
    }
  }

  async function init(opts = {}) {
    onEdit = opts.onEdit || (() => {});
    posEl = document.getElementById("trade-position");
    prevBtn = document.getElementById("trade-prev");
    nextBtn = document.getElementById("trade-next");
    cardEl = document.getElementById("trade-card");

    prevBtn.addEventListener("click", () => { index -= 1; render(); });
    nextBtn.addEventListener("click", () => { index += 1; render(); });

    document.addEventListener("keydown", (e) => {
      const browseView = document.getElementById("browse-view");
      if (!browseView || browseView.classList.contains("hidden")) return;
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (e.key === "ArrowLeft" && !prevBtn.disabled) { index -= 1; render(); }
      if (e.key === "ArrowRight" && !nextBtn.disabled) { index += 1; render(); }
    });

    await load();
    index = trades.length - 1; // start at the most recent trade
    render();
  }

  async function reload(focusId) {
    await load();
    if (focusId) {
      const i = trades.findIndex((t) => t.id === focusId);
      index = i >= 0 ? i : trades.length - 1;
    } else {
      index = trades.length - 1;
    }
    render();
  }

  return { init, reload };
})();
