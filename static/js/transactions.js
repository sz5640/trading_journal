document.addEventListener("DOMContentLoaded", () => {
  const listEl = document.getElementById("transactions-list");
  const dialog = document.getElementById("tx-dialog");
  const accountSelect = document.getElementById("tx-account");
  const dateInput = document.getElementById("tx-date");
  const timeInput = document.getElementById("tx-time");
  const amountInput = document.getElementById("tx-amount");
  const noteInput = document.getElementById("tx-note");
  const errorEl = document.getElementById("tx-error");

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  async function loadAccounts() {
    const accounts = await Api.getAccounts();
    accountSelect.innerHTML = "";
    accounts.filter((a) => !a.is_general).forEach((account) => {
      const option = document.createElement("option");
      option.value = account.id;
      option.textContent = account.name;
      accountSelect.appendChild(option);
    });
  }

  async function load() {
    const accountId = localStorage.getItem("activeAccountId");
    const transactions = await Api.getCapitalTransactions(accountId);
    listEl.innerHTML = "";
    if (!transactions.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No capital transactions yet.";
      listEl.appendChild(empty);
      return;
    }

    transactions.slice().reverse().forEach((tx) => {
      const row = document.createElement("div");
      row.className = "tx-row";
      const left = document.createElement("div");
      const date = document.createElement("strong");
      date.textContent = `${tx.transaction_date} · ${Fmt.time12(tx.transaction_time)}`;
      const meta = document.createElement("div");
      meta.className = "tx-row__meta";
      meta.textContent = tx.account_name + (tx.note ? ` · ${tx.note}` : "");
      left.appendChild(date);
      left.appendChild(meta);

      const amount = document.createElement("strong");
      amount.className = tx.amount >= 0 ? "trade-card__profit--pos" : "trade-card__profit--neg";
      amount.textContent = Fmt.money(tx.amount, { sign: true });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn btn--ghost";
      remove.textContent = "Remove";
      remove.addEventListener("click", async () => {
        if (!window.confirm("Remove this capital transaction?")) return;
        await Api.deleteCapitalTransaction(tx.id);
        await load();
        window.dispatchEvent(new CustomEvent("accountChanged"));
      });

      row.appendChild(left);
      row.appendChild(amount);
      row.appendChild(remove);
      listEl.appendChild(row);
    });
  }

  function openDialog() {
    errorEl.classList.add("hidden");
    dateInput.value = todayIso();
    timeInput.value = "12:00";
    amountInput.value = "";
    noteInput.value = "";
    dialog.classList.remove("hidden");
  }

  async function save() {
    errorEl.classList.add("hidden");
    const amount = parseFloat(amountInput.value);
    if (!accountSelect.value || !dateInput.value || !timeInput.value || Number.isNaN(amount) || amount === 0) {
      errorEl.textContent = "Choose an account and enter a valid date, time, and non-zero amount.";
      errorEl.classList.remove("hidden");
      return;
    }
    try {
      await Api.createCapitalTransaction({
        account_id: accountSelect.value,
        transaction_date: dateInput.value,
        transaction_time: timeInput.value,
        amount,
        note: noteInput.value,
      });
      dialog.classList.add("hidden");
      await load();
      window.dispatchEvent(new CustomEvent("accountChanged"));
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.classList.remove("hidden");
    }
  }

  document.getElementById("tx-add-btn").addEventListener("click", openDialog);
  document.getElementById("tx-close").addEventListener("click", () => dialog.classList.add("hidden"));
  document.getElementById("tx-cancel").addEventListener("click", () => dialog.classList.add("hidden"));
  document.getElementById("tx-save").addEventListener("click", save);
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.classList.add("hidden"); });
  window.addEventListener("accountChanged", load);

  loadAccounts().then(load).catch((err) => {
    errorEl.textContent = err.message;
    errorEl.classList.remove("hidden");
  });
});
