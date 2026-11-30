/* Add/edit trade form: exactly the fields the journal asks for by hand --
 * date, ticker, time, price bought/sold, profit, a note, a picture. */

const TradeForm = (() => {
  let form, idInput, dateInput, timeInput, tickerInput, sharesInput;
  let priceBoughtInput, priceSoldInput, profitInput, noteInput, imageInput, accountInput, instrumentInput, directionInput, breakEvenInput;
  let currentImagesWrap, removeImagesCheckbox, removeImagesLabel;
  let errorsEl, titleEl, submitBtn, cancelBtn, calcBtn;
  let onSaved = () => {};
  let onCancel = () => {};

  const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function showErrors(messages) {
    errorsEl.textContent = messages.join(" ");
    errorsEl.classList.remove("hidden");
  }
  function clearErrors() {
    errorsEl.textContent = "";
    errorsEl.classList.add("hidden");
  }

  function reset(dateOverride) {
    form.reset();
    idInput.value = "";
    titleEl.textContent = "Add Trade";
    submitBtn.textContent = "Save Trade";
    cancelBtn.classList.add("hidden");
    currentImagesWrap.classList.add("hidden");
    currentImagesWrap.innerHTML = "";
    removeImagesLabel.classList.add("hidden");
    removeImagesCheckbox.checked = false;
    breakEvenInput.checked = false;
    if (accountInput.options.length) accountInput.value = accountInput.dataset.default || accountInput.value;
    instrumentInput.value = "stock";
    updateDirectionOptions();
    clearErrors();
    dateInput.value = dateOverride || todayIso();
  }

  function loadForEdit(trade) {
    clearErrors();
    idInput.value = trade.id;
    dateInput.value = trade.trade_date;
    timeInput.value = trade.trade_time;
    tickerInput.value = trade.ticker;
    instrumentInput.value = trade.instrument_type || "stock";
    directionInput.value = trade.direction || "long";
    updateDirectionOptions();
    breakEvenInput.checked = Boolean(trade.break_even);
    sharesInput.value = trade.shares === null || trade.shares === undefined ? "" : trade.shares;
    priceBoughtInput.value = trade.price_bought === null || trade.price_bought === undefined ? "" : trade.price_bought;
    priceSoldInput.value = trade.price_sold === null || trade.price_sold === undefined ? "" : trade.price_sold;
    profitInput.value = trade.profit;
    noteInput.value = trade.note || "";
    imageInput.value = "";
    removeImagesCheckbox.checked = false;
    accountInput.value = trade.account_id || accountInput.dataset.default;

    currentImagesWrap.innerHTML = "";
    const paths = trade.images && trade.images.length ? trade.images : (trade.image_path ? [trade.image_path] : []);
    paths.forEach((path) => {
      const img = document.createElement("img");
      img.src = `/static/${path}`;
      img.alt = "Current trade screenshot";
      currentImagesWrap.appendChild(img);
    });
    currentImagesWrap.classList.toggle("hidden", paths.length === 0);
    removeImagesLabel.classList.toggle("hidden", paths.length === 0);

    titleEl.textContent = `Edit Trade — ${trade.ticker}`;
    submitBtn.textContent = "Save Changes";
    cancelBtn.classList.remove("hidden");
    tickerInput.focus();
  }

  function validate() {
    const errors = [];
    if (!dateInput.value) errors.push("Date is required.");
    if (!timeInput.value) errors.push("Time is required.");
    if (!tickerInput.value.trim()) errors.push("Ticker is required.");
    if (sharesInput.value === "" || Number.isNaN(parseFloat(sharesInput.value))) {
      errors.push("Shares is required and must be a number.");
    } else if (parseFloat(sharesInput.value) <= 0) {
      errors.push("Shares must be greater than zero.");
    }
    if (!instrumentInput.value) errors.push("Instrument type is required.");
    if (!directionInput.value) errors.push("Position type is required.");
    if (profitInput.value === "" || Number.isNaN(parseFloat(profitInput.value))) {
      errors.push("Profit is required and must be a number.");
    }
    [...imageInput.files].forEach((file) => {
      if (!ALLOWED_TYPES.includes(file.type)) errors.push("Each picture must be a PNG, JPG, GIF, or WEBP image.");
      if (file.size > MAX_IMAGE_BYTES) errors.push("Each picture must be under 8MB.");
    });
    return errors;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    clearErrors();
    const errors = validate();
    if (errors.length) { showErrors(errors); return; }

    const fd = new FormData();
    fd.append("trade_date", dateInput.value);
    fd.append("trade_time", timeInput.value);
    fd.append("ticker", tickerInput.value.trim());
    fd.append("shares", sharesInput.value);
    fd.append("price_bought", priceBoughtInput.value);
    fd.append("price_sold", priceSoldInput.value);
    fd.append("profit", profitInput.value);
    fd.append("note", noteInput.value);
    fd.append("instrument_type", instrumentInput.value);
    fd.append("direction", directionInput.value);
    fd.append("break_even", breakEvenInput.checked ? "1" : "0");
    fd.append("account_id", accountInput.value);
    [...imageInput.files].forEach((file) => fd.append("images", file));
    if (removeImagesCheckbox.checked) fd.append("remove_images", "1");

    submitBtn.disabled = true;
    try {
      const id = idInput.value;
      const saved = id ? await Api.updateTrade(id, fd) : await Api.createTrade(fd);
      reset();
      onSaved(saved);
    } catch (err) {
      showErrors(err.errors || [err.message || "Could not save trade."]);
    } finally {
      submitBtn.disabled = false;
    }
  }

  function calcProfitFromShares() {
    clearErrors();
    const bought = parseFloat(priceBoughtInput.value);
    const sold = parseFloat(priceSoldInput.value);
    const shares = parseFloat(sharesInput.value);
    if (Number.isNaN(bought) || Number.isNaN(sold) || Number.isNaN(shares)) {
      showErrors(["Enter shares, price bought, and price sold first to calculate P&L."]);
      return;
    }
    profitInput.value = ((sold - bought) * shares).toFixed(2);
  }

  function updateDirectionOptions() {
    const isOption = instrumentInput.value === "option";
    const stockFutures = instrumentInput.value === "stock" || instrumentInput.value === "futures";
    const previous = directionInput.value;
    directionInput.innerHTML = "";
    const choices = isOption ? [["call", "Call"], ["put", "Put"]] : [["long", "Long"], ["short", "Short"]];
    choices.forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      directionInput.appendChild(option);
    });
    if (choices.some(([value]) => value === previous)) directionInput.value = previous;
  }

  async function init(opts = {}) {
    onSaved = opts.onSaved || (() => {});
    onCancel = opts.onCancel || (() => {});

    form = document.getElementById("trade-form");
    idInput = document.getElementById("f-id");
    dateInput = document.getElementById("f-date");
    timeInput = document.getElementById("f-time");
    tickerInput = document.getElementById("f-ticker");
    sharesInput = document.getElementById("f-shares");
    priceBoughtInput = document.getElementById("f-price-bought");
    priceSoldInput = document.getElementById("f-price-sold");
    profitInput = document.getElementById("f-profit");
    noteInput = document.getElementById("f-note");
    imageInput = document.getElementById("f-images");
    accountInput = document.getElementById("f-account");
    instrumentInput = document.getElementById("f-instrument");
    directionInput = document.getElementById("f-direction");
    breakEvenInput = document.getElementById("f-break-even");
    currentImagesWrap = document.getElementById("current-images-preview");
    removeImagesCheckbox = document.getElementById("f-remove-images");
    removeImagesLabel = document.getElementById("remove-images-label");
    errorsEl = document.getElementById("form-errors");
    titleEl = document.getElementById("form-title");
    submitBtn = document.getElementById("form-submit");
    cancelBtn = document.getElementById("form-cancel");
    calcBtn = document.getElementById("f-calc-profit");

    form.addEventListener("submit", handleSubmit);
    cancelBtn.addEventListener("click", () => { reset(); onCancel(); });
    calcBtn.addEventListener("click", calcProfitFromShares);
    instrumentInput.addEventListener("change", updateDirectionOptions);
    window.addEventListener("accountChanged", (event) => {
      setDefaultAccount(event.detail && event.detail.accountId);
    });
    updateDirectionOptions();

    await loadAccounts();
    reset();
  }
  async function loadAccounts() {
    try {
      const accounts = await Api.getAccounts();
      accountInput.innerHTML = "";
      accounts.forEach((account) => {
        const option = document.createElement("option");
        option.value = account.id;
        option.textContent = account.name;
        accountInput.appendChild(option);
        if (account.is_general) accountInput.dataset.general = String(account.id);
      });
      const savedId = localStorage.getItem("activeAccountId");
      const activeId = accounts.some((account) => String(account.id) === savedId)
        ? savedId
        : accountInput.dataset.general;
      accountInput.dataset.default = activeId;
      accountInput.value = activeId;
    } catch (err) {
      showErrors(["Could not load accounts."]);
    }
  }

  function setDefaultAccount(accountId) {
    if (!accountId) return;
    accountInput.dataset.default = String(accountId);
    if (!idInput.value) accountInput.value = String(accountId);
  }

  return { init, reset, loadForEdit, setDefaultAccount };
})();
