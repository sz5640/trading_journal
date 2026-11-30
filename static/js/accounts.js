const AccountManager = (() => {
  let select, dialog, list, nameInput, capitalInput, errorEl;

  function generalAccount(accounts) { return accounts.find((a) => a.is_general) || accounts[0]; }

  async function load() {
    const accounts = await Api.getAccounts();
    select.innerHTML = "";
    accounts.forEach((account) => {
      const option = document.createElement("option");
      option.value = account.id;
      option.textContent = account.name;
      option.dataset.isGeneral = String(Boolean(account.is_general));
      select.appendChild(option);
    });
    const saved = localStorage.getItem("activeAccountId");
    const active = accounts.find((a) => String(a.id) === saved) || generalAccount(accounts);
    select.value = active.id;
    localStorage.setItem("activeAccountId", String(active.id));
    renderList(accounts);
    window.dispatchEvent(new CustomEvent("accountChanged", { detail: { accountId: String(active.id) } }));
  }

  function renderList(accounts) {
    list.innerHTML = "";
    accounts.forEach((account) => {
      const row = document.createElement("div");
      row.className = "account-row";
      const name = document.createElement("strong");
      name.textContent = account.name;
      row.appendChild(name);
      if (!account.is_general) {
        const capital = document.createElement("span");
        capital.textContent = Fmt.money(account.starting_capital);
        row.appendChild(capital);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "btn btn--ghost";
        remove.textContent = "Remove";
        remove.addEventListener("click", () => removeAccount(account));
        row.appendChild(remove);
      } else {
        const label = document.createElement("span");
        label.textContent = "Cannot be removed";
        row.appendChild(label);
      }
      list.appendChild(row);
    });
  }

  async function removeAccount(account) {
    if (!window.confirm(`Remove ${account.name}? Its trades and attached images will be permanently deleted. Its capital transactions will move to General. This cannot be undone.`)) return;
    try {
      await Api.deleteAccount(account.id);
      await load();
      window.dispatchEvent(new CustomEvent("accountChanged"));
    } catch (err) { showError(err.message); }
  }

  function showError(message) {
    errorEl.textContent = message;
    errorEl.classList.remove("hidden");
  }

  async function addAccount() {
    errorEl.classList.add("hidden");
    try {
      await Api.createAccount({ name: nameInput.value, starting_capital: capitalInput.value });
      nameInput.value = "";
      capitalInput.value = "1000";
      await load();
    } catch (err) { showError(err.message); }
  }

  function init() {
    select = document.getElementById("account-select");
    dialog = document.getElementById("accounts-dialog");
    list = document.getElementById("accounts-list");
    nameInput = document.getElementById("account-name");
    capitalInput = document.getElementById("account-capital");
    errorEl = document.getElementById("accounts-error");
    document.getElementById("manage-accounts-btn").addEventListener("click", () => dialog.classList.remove("hidden"));
    document.getElementById("accounts-close").addEventListener("click", () => dialog.classList.add("hidden"));
    document.getElementById("account-add").addEventListener("click", addAccount);
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.classList.add("hidden"); });
    select.addEventListener("change", () => {
      localStorage.setItem("activeAccountId", select.value);
      window.dispatchEvent(new CustomEvent("accountChanged", { detail: { accountId: select.value } }));
    });
    load().catch(() => showError("Could not load accounts."));
  }

  return { init, getActiveId: () => select ? select.value : null };
})();

document.addEventListener("DOMContentLoaded", AccountManager.init);
