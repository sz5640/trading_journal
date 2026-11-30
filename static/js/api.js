/* Thin fetch wrapper around the Flask JSON API. Every function returns a
 * parsed JSON payload and throws an Error (with server-provided messages
 * when available) on a non-2xx response. */

const Api = (() => {
  async function handle(res) {
    let body = null;
    const text = await res.text();
    if (text) {
      try { body = JSON.parse(text); } catch (_e) { body = null; }
    }
    if (!res.ok) {
      const messages = (body && body.errors) || [`Request failed (${res.status})`];
      const err = new Error(messages.join(" "));
      err.status = res.status;
      err.errors = messages;
      throw err;
    }
    return body;
  }

  return {
    getTrades(accountId, instrument) {
      const parts = [];
      if (accountId) parts.push(`account_id=${encodeURIComponent(accountId)}`);
      if (instrument) parts.push(`instrument=${encodeURIComponent(instrument)}`);
      const query = parts.length ? `?${parts.join("&")}` : "";
      return fetch(`/api/trades${query}`).then(handle);
    },
    getTrade(id) {
      return fetch(`/api/trades/${id}`).then(handle);
    },
    createTrade(formData) {
      return fetch("/api/trades", { method: "POST", body: formData }).then(handle);
    },
    updateTrade(id, formData) {
      return fetch(`/api/trades/${id}`, { method: "PUT", body: formData }).then(handle);
    },
    deleteTrade(id) {
      return fetch(`/api/trades/${id}`, { method: "DELETE" }).then(handle);
    },
    getCalendar(year, month, accountId, instrument) {
      const parts = [`year=${year}`, `month=${month}`];
      if (accountId) parts.push(`account_id=${encodeURIComponent(accountId)}`);
      if (instrument) parts.push(`instrument=${encodeURIComponent(instrument)}`);
      return fetch(`/api/calendar?${parts.join("&")}`).then(handle);
    },
    getCalendarDay(dateStr, accountId, instrument) {
      const parts = [`date=${encodeURIComponent(dateStr)}`];
      if (accountId) parts.push(`account_id=${encodeURIComponent(accountId)}`);
      if (instrument) parts.push(`instrument=${encodeURIComponent(instrument)}`);
      return fetch(`/api/calendar/day?${parts.join("&")}`).then(handle);
    },
    getStats(period, accountId, instrument) {
      const parts = [`period=${encodeURIComponent(period)}`];
      if (accountId) parts.push(`account_id=${encodeURIComponent(accountId)}`);
      if (instrument) parts.push(`instrument=${encodeURIComponent(instrument)}`);
      return fetch(`/api/stats?${parts.join("&")}`).then(handle);
    },
    getAccounts() {
      return fetch("/api/accounts").then(handle);
    },
    createAccount(data) {
      return fetch("/api/accounts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(handle);
    },
    updateAccount(id, data) {
      return fetch(`/api/accounts/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(handle);
    },
    deleteAccount(id) {
      return fetch(`/api/accounts/${id}`, { method: "DELETE" }).then(handle);
    },
    getSettings(accountId) {
      const query = accountId ? `?account_id=${encodeURIComponent(accountId)}` : "";
      return fetch(`/api/settings${query}`).then(handle);
    },
    updateSettings(data) {
      return fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).then(handle);
    },
    getCapitalTransactions(accountId) {
      const query = accountId ? `?account_id=${encodeURIComponent(accountId)}` : "";
      return fetch(`/api/capital-transactions${query}`).then(handle);
    },
    createCapitalTransaction(data) {
      return fetch("/api/capital-transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).then(handle);
    },
    deleteCapitalTransaction(id) {
      return fetch(`/api/capital-transactions/${id}`, { method: "DELETE" }).then(handle);
    },
  };
})();

/* Shared formatting helpers used across pages. */
const Fmt = {
  money(v, { sign = false } = {}) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    const s = Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const prefix = v < 0 ? "-$" : sign ? "+$" : "$";
    return `${prefix}${s}`;
  },
  percent(v, { sign = true, decimals = 1 } = {}) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    const s = Math.abs(v).toFixed(decimals);
    const prefix = v < 0 ? "-" : sign ? "+" : "";
    return `${prefix}${s}%`;
  },
  hour(h) {
    const hour12 = h % 12 || 12;
    return `${hour12}${h < 12 ? "AM" : "PM"}`;
  },
  time12(t) {
    if (!t) return "";
    const [h, m] = t.split(":").map(Number);
    const hour12 = h % 12 || 12;
    return `${hour12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  },
  dateLabel(iso) {
    if (!iso || iso === "Start") return iso || "";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  },
  dateTimeLong(iso, time) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const dateStr = new Date(y, m - 1, d).toLocaleDateString(undefined, {
      weekday: "short", month: "short", day: "numeric", year: "numeric",
    });
    return time ? `${dateStr} · ${time}` : dateStr;
  },
};
