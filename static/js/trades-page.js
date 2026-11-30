/* Trades page glue: a Browse/Add mode toggle wiring TradeBrowser and
 * TradeForm together (edit -> switch to form; save/cancel -> back to browse).
 * Also honors deep links from the dashboard's day-detail dialog:
 *   /trades?id=123            -> open Browse focused on trade 123
 *   /trades?mode=add&date=... -> open Add with the date pre-filled */

document.addEventListener("DOMContentLoaded", async () => {
  const modeToggle = document.getElementById("mode-toggle");
  const browseView = document.getElementById("browse-view");
  const formView = document.getElementById("form-view");

  function setMode(mode) {
    [...modeToggle.querySelectorAll("button")].forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.mode === mode);
    });
    browseView.classList.toggle("hidden", mode !== "browse");
    formView.classList.toggle("hidden", mode !== "add");
  }

  await TradeForm.init({
    onSaved: (trade) => {
      TradeBrowser.reload(trade.id);
      setMode("browse");
    },
    onCancel: () => setMode("browse"),
  });

  modeToggle.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.mode === "add") TradeForm.reset();
      setMode(btn.dataset.mode);
    });
  });

  window.addEventListener("accountChanged", (event) => {
    TradeForm.setDefaultAccount(event.detail && event.detail.accountId);
    TradeBrowser.reload();
  });
  window.addEventListener("instrumentChanged", () => TradeBrowser.reload());

  await TradeBrowser.init({
    onEdit: (trade) => {
      TradeForm.loadForEdit(trade);
      setMode("add");
    },
  });

  const params = new URLSearchParams(window.location.search);
  const linkedId = params.get("id") ? parseInt(params.get("id"), 10) : null;
  const wantsAdd = params.get("mode") === "add";
  const prefillDate = params.get("date");

  if (wantsAdd) {
    TradeForm.reset(prefillDate);
    setMode("add");
  } else if (linkedId) {
    await TradeBrowser.reload(linkedId);
    setMode("browse");
  }

  // Clean the query string so Prev/Next/refresh don't keep re-focusing it.
  if (params.toString()) {
    window.history.replaceState(null, "", window.location.pathname);
  }
});
