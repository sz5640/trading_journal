"""SQLite access layer for the trading journal.

Everything the app needs to read or write lives here: schema setup, plain
CRUD for trades, the starting-capital setting, and the aggregation math used
by the calendar and stats endpoints. Routes in app.py should not write raw
SQL themselves -- they call into this module.
"""

import calendar as calendar_module
import os
import sqlite3
from contextlib import contextmanager
from datetime import date, timedelta

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "data", "trading_journal.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    is_general INTEGER NOT NULL DEFAULT 0,
    starting_capital REAL NOT NULL DEFAULT 1000,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER,
    trade_date TEXT NOT NULL,
    trade_time TEXT NOT NULL,
    ticker TEXT NOT NULL,
    instrument_type TEXT NOT NULL DEFAULT 'stock',
    direction TEXT NOT NULL DEFAULT 'long',
    break_even INTEGER NOT NULL DEFAULT 0,
    shares REAL,
    price_bought REAL,
    price_sold REAL,
    profit REAL NOT NULL,
    note TEXT,
    image_path TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(account_id) REFERENCES accounts(id)
);
CREATE INDEX IF NOT EXISTS idx_trades_date ON trades(trade_date, trade_time);
CREATE TABLE IF NOT EXISTS capital_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    transaction_date TEXT NOT NULL,
    transaction_time TEXT NOT NULL,
    amount REAL NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(account_id) REFERENCES accounts(id)
);
CREATE TABLE IF NOT EXISTS trade_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trade_id INTEGER NOT NULL,
    image_path TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(trade_id) REFERENCES trades(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

TRADE_FIELDS = [
    "trade_date", "trade_time", "ticker", "instrument_type", "direction", "break_even", "shares", "account_id",
    "price_bought", "price_sold", "profit", "note", "image_path",
]


@contextmanager
def get_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with get_db() as conn:
        conn.executescript(SCHEMA)

        # Migration: earlier versions of this app created `trades` without a
        # `shares` column. CREATE TABLE IF NOT EXISTS is a no-op on a table
        # that already exists, so add the column by hand if it's missing.
        cols = {row["name"] for row in conn.execute("PRAGMA table_info(trades)")}
        if "shares" not in cols:
            conn.execute("ALTER TABLE trades ADD COLUMN shares REAL")
        if "account_id" not in cols:
            conn.execute("ALTER TABLE trades ADD COLUMN account_id INTEGER")
        if "instrument_type" not in cols:
            conn.execute("ALTER TABLE trades ADD COLUMN instrument_type TEXT NOT NULL DEFAULT 'stock'")
        if "direction" not in cols:
            conn.execute("ALTER TABLE trades ADD COLUMN direction TEXT NOT NULL DEFAULT 'long'")
        if "break_even" not in cols:
            conn.execute("ALTER TABLE trades ADD COLUMN break_even INTEGER NOT NULL DEFAULT 0")

        account_cols = {row["name"] for row in conn.execute("PRAGMA table_info(accounts)")}
        if "created_at" not in account_cols:
            conn.execute("ALTER TABLE accounts ADD COLUMN created_at TEXT")
        conn.execute("UPDATE accounts SET created_at = datetime('now') WHERE created_at IS NULL")

        general = conn.execute(
            "SELECT id FROM accounts WHERE is_general = 1 ORDER BY id ASC LIMIT 1"
        ).fetchone()
        if general is None:
            cur = conn.execute(
                "INSERT INTO accounts (name, is_general, starting_capital) VALUES ('General', 1, 1000)"
            )
            general_id = cur.lastrowid
        else:
            general_id = general["id"]
        conn.execute("UPDATE trades SET account_id = ? WHERE account_id IS NULL", (general_id,))

        row = conn.execute(
            "SELECT 1 FROM settings WHERE key = 'starting_capital'"
        ).fetchone()
        if row is None:
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('starting_capital', '1000')"
            )


# --------------------------------------------------------------- accounts

def list_accounts():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM accounts ORDER BY is_general DESC, name ASC").fetchall()
        return [dict(r) for r in rows]


def get_account(account_id):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM accounts WHERE id = ?", (account_id,)).fetchone()
        return dict(row) if row else None


def create_account(name, starting_capital=1000):
    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO accounts (name, is_general, starting_capital, created_at) VALUES (?, 0, ?, datetime('now'))",
            (name.strip(), float(starting_capital)),
        )
        return cur.lastrowid


def update_account(account_id, name, starting_capital):
    with get_db() as conn:
        conn.execute(
            "UPDATE accounts SET name = ?, starting_capital = ? WHERE id = ? AND is_general = 0",
            (name.strip(), float(starting_capital), account_id),
        )


def delete_account(account_id):
    """Delete a personal account and its trades; return unused image paths.

    Capital transactions remain part of the General account, matching the
    journal's aggregate-account behavior. Return None if the account cannot
    be removed.
    """
    with get_db() as conn:
        account = conn.execute(
            "SELECT id, is_general FROM accounts WHERE id = ?", (account_id,),
        ).fetchone()
        if not account or account["is_general"]:
            return None
        general = conn.execute("SELECT id FROM accounts WHERE is_general = 1 LIMIT 1").fetchone()
        if not general:
            return None

        image_paths = {
            row["image_path"]
            for row in conn.execute(
                """SELECT image_path FROM trades
                   WHERE account_id = ? AND image_path IS NOT NULL
                   UNION
                   SELECT ti.image_path FROM trade_images ti
                   JOIN trades t ON t.id = ti.trade_id
                   WHERE t.account_id = ?""",
                (account_id, account_id),
            )
        }
        conn.execute(
            "DELETE FROM trade_images WHERE trade_id IN (SELECT id FROM trades WHERE account_id = ?)",
            (account_id,),
        )
        conn.execute("DELETE FROM trades WHERE account_id = ?", (account_id,))
        conn.execute("UPDATE capital_transactions SET account_id = ? WHERE account_id = ?", (general["id"], account_id))
        conn.execute("DELETE FROM accounts WHERE id = ?", (account_id,))

        unused_paths = []
        for image_path in image_paths:
            still_used = conn.execute(
                """SELECT 1 FROM trades WHERE image_path = ?
                   UNION ALL
                   SELECT 1 FROM trade_images WHERE image_path = ?
                   LIMIT 1""",
                (image_path, image_path),
            ).fetchone()
            if not still_used:
                unused_paths.append(image_path)
        return unused_paths


# ------------------------------------------------------ capital transactions

def list_capital_transactions(account_id=None):
    with get_db() as conn:
        if account_id:
            account = conn.execute("SELECT is_general FROM accounts WHERE id = ?", (account_id,)).fetchone()
            if account and account["is_general"]:
                rows = conn.execute(
                    "SELECT t.*, a.name AS account_name FROM capital_transactions t JOIN accounts a ON a.id = t.account_id ORDER BY transaction_date ASC, transaction_time ASC, t.id ASC"
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT t.*, a.name AS account_name FROM capital_transactions t JOIN accounts a ON a.id = t.account_id WHERE t.account_id = ? ORDER BY transaction_date ASC, transaction_time ASC, t.id ASC",
                    (account_id,),
                ).fetchall()
        else:
            rows = conn.execute(
                "SELECT t.*, a.name AS account_name FROM capital_transactions t JOIN accounts a ON a.id = t.account_id ORDER BY transaction_date ASC, transaction_time ASC, t.id ASC"
            ).fetchall()
        return [dict(r) for r in rows]


def create_capital_transaction(account_id, transaction_date, transaction_time, amount, note=None):
    with get_db() as conn:
        account = conn.execute("SELECT id, is_general FROM accounts WHERE id = ?", (account_id,)).fetchone()
        if not account or account["is_general"]:
            raise ValueError("Choose a specific account.")
        cur = conn.execute(
            """INSERT INTO capital_transactions
               (account_id, transaction_date, transaction_time, amount, note)
               VALUES (?, ?, ?, ?, ?)""",
            (account_id, transaction_date, transaction_time, float(amount), note),
        )
        return cur.lastrowid


def get_capital_transaction(transaction_id):
    with get_db() as conn:
        row = conn.execute(
            "SELECT t.*, a.name AS account_name FROM capital_transactions t JOIN accounts a ON a.id = t.account_id WHERE t.id = ?",
            (transaction_id,),
        ).fetchone()
        return dict(row) if row else None


def delete_capital_transaction(transaction_id):
    with get_db() as conn:
        row = conn.execute("SELECT id FROM capital_transactions WHERE id = ?", (transaction_id,)).fetchone()
        if not row:
            return False
        conn.execute("DELETE FROM capital_transactions WHERE id = ?", (transaction_id,))
        return True


def _sum_transactions_before(conn, date_str, account_id=None):
    if account_id:
        account = conn.execute("SELECT is_general FROM accounts WHERE id = ?", (account_id,)).fetchone()
        if account and not account["is_general"]:
            row = conn.execute(
                "SELECT COALESCE(SUM(amount), 0) AS s FROM capital_transactions WHERE transaction_date < ? AND account_id = ?",
                (date_str, account_id),
            ).fetchone()
            return row["s"]
    row = conn.execute(
        "SELECT COALESCE(SUM(amount), 0) AS s FROM capital_transactions WHERE transaction_date < ?",
        (date_str,),
    ).fetchone()
    return row["s"]


def _sum_transactions_all(conn, account_id=None):
    if account_id:
        account = conn.execute("SELECT is_general FROM accounts WHERE id = ?", (account_id,)).fetchone()
        if account and not account["is_general"]:
            row = conn.execute(
                "SELECT COALESCE(SUM(amount), 0) AS s FROM capital_transactions WHERE account_id = ?",
                (account_id,),
            ).fetchone()
            return row["s"]
    row = conn.execute("SELECT COALESCE(SUM(amount), 0) AS s FROM capital_transactions").fetchone()
    return row["s"]


# ---------------------------------------------------------------- settings

def get_starting_capital(account_id=None):
    with get_db() as conn:
        if account_id:
            row = conn.execute("SELECT starting_capital, is_general FROM accounts WHERE id = ?", (account_id,)).fetchone()
            if not row:
                return 1000.0
            if not row["is_general"]:
                return row["starting_capital"]
        general = conn.execute("SELECT starting_capital FROM accounts WHERE is_general = 1 LIMIT 1").fetchone()
        if general:
            return general["starting_capital"]
        row = conn.execute("SELECT value FROM settings WHERE key = 'starting_capital'").fetchone()
        return float(row["value"]) if row else 1000.0


def set_starting_capital(value, account_id=None):
    value = float(value)
    with get_db() as conn:
        if account_id:
            account = conn.execute("SELECT is_general FROM accounts WHERE id = ?", (account_id,)).fetchone()
            if account and account["is_general"]:
                conn.execute("UPDATE accounts SET starting_capital = ? WHERE id = ?", (value, account_id))
            else:
                conn.execute("UPDATE accounts SET starting_capital = ? WHERE id = ?", (value, account_id))
        else:
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('starting_capital', ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (str(value),),
            )
            conn.execute("UPDATE accounts SET starting_capital = ? WHERE is_general = 1", (value,))
    return value


# ------------------------------------------------------------------ trades

def _trade_images(conn, trade_id):
    rows = conn.execute(
        "SELECT image_path FROM trade_images WHERE trade_id = ? ORDER BY id ASC",
        (trade_id,),
    ).fetchall()
    return [row["image_path"] for row in rows]


def list_trades(account_id=None, instrument_type=None):
    with get_db() as conn:
        where = []
        params = []
        if instrument_type and instrument_type != "all":
            where.append("instrument_type = ?")
            params.append(instrument_type)
        if account_id:
            account = conn.execute("SELECT is_general, created_at FROM accounts WHERE id = ?", (account_id,)).fetchone()
            if account and not account["is_general"]:
                where.append("account_id = ?")
                params.append(account_id)
            elif account and account["is_general"]:
                pass
            else:
                where.append("account_id = ?")
                params.append(account_id)
        clause = " WHERE " + " AND ".join(where) if where else ""
        rows = conn.execute(
            "SELECT * FROM trades" + clause + " ORDER BY trade_date ASC, trade_time ASC, id ASC",
            tuple(params),
        ).fetchall()
        result = []
        for row in rows:
            trade = dict(row)
            trade["images"] = _trade_images(conn, trade["id"])
            result.append(trade)
        return result


def get_trade(trade_id):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM trades WHERE id = ?", (trade_id,)).fetchone()
        if not row:
            return None
        trade = dict(row)
        trade["images"] = _trade_images(conn, trade_id)
        return trade


def create_trade(data):
    with get_db() as conn:
        cur = conn.execute(
            """INSERT INTO trades
               (account_id, trade_date, trade_time, ticker, instrument_type, direction, break_even, shares, price_bought, price_sold, profit, note, image_path)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                data["account_id"], data["trade_date"], data["trade_time"], data["ticker"],
                data["instrument_type"], data["direction"], data["break_even"], data.get("shares"),
                data.get("price_bought"), data.get("price_sold"), data["profit"],
                data.get("note"), data.get("image_path"),
            ),
        )
        trade_id = cur.lastrowid
        for image_path in data.get("images", []):
            conn.execute("INSERT INTO trade_images (trade_id, image_path) VALUES (?, ?)", (trade_id, image_path))
        return trade_id


def update_trade(trade_id, data):
    fields = [f for f in TRADE_FIELDS if f in data]
    if not fields:
        return
    set_clause = ", ".join(f"{f} = ?" for f in fields)
    values = [data[f] for f in fields] + [trade_id]
    with get_db() as conn:
        conn.execute(f"UPDATE trades SET {set_clause} WHERE id = ?", values)


def add_trade_image(trade_id, image_path):
    with get_db() as conn:
        conn.execute("INSERT INTO trade_images (trade_id, image_path) VALUES (?, ?)", (trade_id, image_path))


def replace_trade_images(trade_id, image_paths):
    with get_db() as conn:
        conn.execute("DELETE FROM trade_images WHERE trade_id = ?", (trade_id,))
        for image_path in image_paths:
            conn.execute("INSERT INTO trade_images (trade_id, image_path) VALUES (?, ?)", (trade_id, image_path))


def delete_trade(trade_id):
    """Deletes the trade and returns all image paths so the caller can remove files."""
    with get_db() as conn:
        rows = conn.execute("SELECT image_path FROM trade_images WHERE trade_id = ?", (trade_id,)).fetchall()
        legacy = conn.execute("SELECT image_path FROM trades WHERE id = ?", (trade_id,)).fetchone()
        paths = [row["image_path"] for row in rows]
        if legacy and legacy["image_path"] and legacy["image_path"] not in paths:
            paths.append(legacy["image_path"])
        conn.execute("DELETE FROM trade_images WHERE trade_id = ?", (trade_id,))
        conn.execute("DELETE FROM trades WHERE id = ?", (trade_id,))
        return paths


# ------------------------------------------------------------- aggregation

def _account_where(account_id):
    if not account_id:
        return "", ()
    with get_db() as conn:
        account = conn.execute("SELECT is_general, created_at FROM accounts WHERE id = ?", (account_id,)).fetchone()
    if account and account["is_general"]:
        return "", ()
    if account:
        return " AND account_id = ? AND trade_date >= ?", (account_id, account["created_at"][:10])
    return " AND account_id = ?", (account_id,)


def _account_creation_date(conn, account_id):
    if not account_id:
        return None
    row = conn.execute("SELECT created_at, is_general FROM accounts WHERE id = ?", (account_id,)).fetchone()
    if not row:
        return None
    if row["is_general"]:
        return None
    return row["created_at"][:10]


def _sum_profit_before(conn, date_str, account_id=None, instrument_type=None):
    where, params = _account_where(account_id)
    creation_date = _account_creation_date(conn, account_id)
    if creation_date:
        if date_str <= creation_date:
            return 0
        where += " AND trade_date >= ?"
        params += (creation_date,)
    if instrument_type and instrument_type != "all":
        where += " AND instrument_type = ?"
        params += (instrument_type,)
    row = conn.execute(
        f"SELECT COALESCE(SUM(profit), 0) AS s FROM trades WHERE trade_date < ?{where}",
        (date_str,) + params,
    ).fetchone()
    return row["s"]


def _sum_profit_all(conn, account_id=None, instrument_type=None):
    where, params = _account_where(account_id)
    creation_date = _account_creation_date(conn, account_id)
    if creation_date:
        where += " AND trade_date >= ?"
        params += (creation_date,)
    if instrument_type and instrument_type != "all":
        where += " AND instrument_type = ?"
        params += (instrument_type,)
    row = conn.execute(f"SELECT COALESCE(SUM(profit), 0) AS s FROM trades WHERE 1=1{where}", params).fetchone()
    return row["s"]


def _avg_gain_loss(trades):
    """Mean dollar profit of winning trades and mean dollar profit of losing
    trades (a negative number), excluding break-even trades. Either is None if there were
    no trades of that kind."""
    gains = [t["profit"] for t in trades if not t.get("break_even") and t["profit"] > 0]
    losses = [t["profit"] for t in trades if not t.get("break_even") and t["profit"] < 0]
    avg_gain = sum(gains) / len(gains) if gains else None
    avg_loss = sum(losses) / len(losses) if losses else None
    return avg_gain, avg_loss


def _avg_gain_loss_per_share(trades):
    """Mean per-share P&L per winning and losing trade, excluding break-evens."""
    gains = [
        t["profit"] / t["shares"]
        for t in trades
        if not t.get("break_even") and t["profit"] > 0 and t.get("shares") is not None and t["shares"] > 0
    ]
    losses = [
        t["profit"] / t["shares"]
        for t in trades
        if not t.get("break_even") and t["profit"] < 0 and t.get("shares") is not None and t["shares"] > 0
    ]
    avg_gain = sum(gains) / len(gains) if gains else None
    avg_loss = sum(losses) / len(losses) if losses else None
    return avg_gain, avg_loss, len(gains), len(losses)


def get_calendar_month(year, month, account_id=None, instrument_type=None):
    """Per-day P&L/percent for every day in `year-month` that has at least
    one trade. Days with no trades are simply absent -- the frontend renders
    those as neutral."""
    first_day = date(year, month, 1)
    last_day_num = calendar_module.monthrange(year, month)[1]
    last_day = date(year, month, last_day_num)
    first_str, last_str = first_day.isoformat(), last_day.isoformat()

    starting_capital = get_starting_capital(account_id)
    with get_db() as conn:
        balance_before = starting_capital + _sum_profit_before(conn, first_str, account_id, instrument_type) + _sum_transactions_before(conn, first_str, account_id)
        where, params = _account_where(account_id)
        if instrument_type and instrument_type != "all":
            where += " AND instrument_type = ?"
            params += (instrument_type,)
        rows = conn.execute(
            f"""SELECT trade_date, SUM(profit) AS pnl, COUNT(*) AS trade_count
               FROM trades WHERE trade_date >= ? AND trade_date <= ?{where}
               GROUP BY trade_date ORDER BY trade_date ASC""",
            (first_str, last_str) + params,
        ).fetchall()

    running = balance_before
    days = []
    for row in rows:
        day_pnl = row["pnl"]
        pct = (day_pnl / running * 100) if running > 0 else None
        days.append({
            "date": row["trade_date"],
            "pnl": day_pnl,
            "pct": pct,
            "trade_count": row["trade_count"],
        })
        running += day_pnl
    return days


def get_day_detail(date_str, account_id=None, instrument_type=None):
    """Everything the calendar's day-click modal needs: that day's trades in
    order, its $ / % summary, and an intraday cumulative-P&L-vs-time series
    (starting at 0, stepping with each trade) for the day's chart."""
    starting_capital = get_starting_capital(account_id)
    with get_db() as conn:
        balance_before = starting_capital + _sum_profit_before(conn, date_str, account_id, instrument_type) + _sum_transactions_before(conn, date_str, account_id)
        where, params = _account_where(account_id)
        if instrument_type and instrument_type != "all":
            where += " AND instrument_type = ?"
            params += (instrument_type,)
        rows = conn.execute(
            f"SELECT * FROM trades WHERE trade_date = ?{where} ORDER BY trade_time ASC, id ASC",
            (date_str,) + params,
        ).fetchall()

    trades = [dict(r) for r in rows]
    day_pnl = sum(t["profit"] for t in trades)
    pct = (day_pnl / balance_before * 100) if balance_before > 0 else None
    avg_gain, avg_loss = _avg_gain_loss(trades)
    decided_trades = [t for t in trades if not t.get("break_even") and t["profit"] != 0]
    win_count = sum(1 for t in decided_trades if t["profit"] > 0)
    loss_count = sum(1 for t in decided_trades if t["profit"] < 0)
    break_even_count = sum(1 for t in trades if t.get("break_even"))
    decisive_count = win_count + loss_count
    win_rate = (win_count / decisive_count * 100) if decisive_count else None

    intraday = []
    if trades:
        intraday.append({"time": "Open", "pnl": 0})
        running = 0
        for t in trades:
            running += t["profit"]
            intraday.append({"time": t["trade_time"], "pnl": running})

    return {
        "date": date_str,
        "pnl": day_pnl,
        "pct": pct,
        "trade_count": len(trades),
        "decisive_count": decisive_count,
        "break_even_count": break_even_count,
        "win_rate": win_rate,
        "avg_gain": avg_gain,
        "avg_loss": avg_loss,
        "win_count": win_count,
        "loss_count": loss_count,
        "trades": trades,
        "intraday": intraday,
    }


def _period_bounds(period, today=None):
    today = today or date.today()
    if period == "week":
        start = today - timedelta(days=today.weekday())  # Monday
        end = start + timedelta(days=6)
    elif period == "month":
        start = today.replace(day=1)
        end = today.replace(day=calendar_module.monthrange(today.year, today.month)[1])
    elif period == "year":
        start = date(today.year, 1, 1)
        end = date(today.year, 12, 31)
    else:  # 'all'
        start, end = None, None
    return start, end


def get_stats(period, account_id=None, instrument_type=None):
    starting_capital = get_starting_capital(account_id)
    start, end = _period_bounds(period)
    start_str = start.isoformat() if start else None
    end_str = end.isoformat() if end else None

    with get_db() as conn:
        current_balance = starting_capital + _sum_profit_all(conn, account_id, instrument_type) + _sum_transactions_all(conn, account_id)
        where, params = _account_where(account_id)
        if instrument_type and instrument_type != "all":
            where += " AND instrument_type = ?"
            params += (instrument_type,)

        if start_str:
            balance_at_start = starting_capital + _sum_profit_before(conn, start_str, account_id, instrument_type) + _sum_transactions_before(conn, start_str, account_id)
            trade_rows = conn.execute(
                f"""SELECT * FROM trades WHERE trade_date >= ? AND trade_date <= ?{where}
                   ORDER BY trade_date ASC, trade_time ASC, id ASC""",
                (start_str, end_str) + params,
            ).fetchall()
        else:
            balance_at_start = starting_capital
            trade_rows = conn.execute(
                f"SELECT * FROM trades WHERE 1=1{where} ORDER BY trade_date ASC, trade_time ASC, id ASC",
                params,
            ).fetchall()

    trades = [dict(r) for r in trade_rows]
    period_pnl = sum(t["profit"] for t in trades)
    total_count = len(trades)
    growth_pct = (period_pnl / balance_at_start * 100) if trades and balance_at_start > 0 else None

    decided_trades = [t for t in trades if not t.get("break_even") and t["profit"] != 0]
    win_count = sum(1 for t in decided_trades if t["profit"] > 0)
    loss_count = sum(1 for t in decided_trades if t["profit"] < 0)
    break_even_count = sum(1 for t in trades if t.get("break_even"))
    decisive_count = win_count + loss_count
    win_rate = (win_count / decisive_count * 100) if decisive_count else None
    avg_gain, avg_loss = _avg_gain_loss(trades)
    if instrument_type in {"stock", "option"}:
        (
            avg_gain_per_share, avg_loss_per_share,
            win_count_per_share, loss_count_per_share,
        ) = _avg_gain_loss_per_share(trades)
    else:
        avg_gain_per_share, avg_loss_per_share = None, None
        win_count_per_share, loss_count_per_share = 0, 0

    hourly_map = {}
    for t in decided_trades:
        hour = int(t["trade_time"].split(":")[0])
        bucket = hourly_map.setdefault(hour, {"wins": 0, "total": 0})
        bucket["total"] += 1
        if t["profit"] > 0:
            bucket["wins"] += 1
    hourly = [
        {"hour": h, "win_rate": b["wins"] / b["total"] * 100, "count": b["total"]}
        for h, b in sorted(hourly_map.items())
    ]

    with get_db() as conn:
        if account_id:
            account = conn.execute("SELECT is_general, created_at FROM accounts WHERE id = ?", (account_id,)).fetchone()
            if account and not account["is_general"]:
                creation_date = account["created_at"][:10]
                effective_start = max(start_str, creation_date) if start_str else creation_date
                tx_rows = conn.execute(
                    "SELECT transaction_date, amount FROM capital_transactions WHERE transaction_date >= ? AND transaction_date <= ? AND account_id = ? ORDER BY transaction_date ASC",
                    (effective_start, end_str or "9999-12-31", account_id),
                ).fetchall()
            else:
                if start_str:
                    tx_rows = conn.execute(
                        "SELECT transaction_date, amount FROM capital_transactions WHERE transaction_date >= ? AND transaction_date <= ? ORDER BY transaction_date ASC",
                        (start_str, end_str),
                    ).fetchall()
                else:
                    tx_rows = conn.execute("SELECT transaction_date, amount FROM capital_transactions ORDER BY transaction_date ASC").fetchall()
        else:
            if start_str:
                tx_rows = conn.execute(
                    "SELECT transaction_date, amount FROM capital_transactions WHERE transaction_date >= ? AND transaction_date <= ? ORDER BY transaction_date ASC",
                    (start_str, end_str),
                ).fetchall()
            else:
                tx_rows = conn.execute("SELECT transaction_date, amount FROM capital_transactions ORDER BY transaction_date ASC").fetchall()

    equity_curve = []
    day_changes = {}
    for t in trades:
        day_changes[t["trade_date"]] = day_changes.get(t["trade_date"], 0) + t["profit"]
    for tx in tx_rows:
        day_changes[tx["transaction_date"]] = day_changes.get(tx["transaction_date"], 0) + tx["amount"]

    equity_curve.append({"date": start_str or "Start", "balance": balance_at_start})
    running = balance_at_start
    for d in sorted(day_changes):
        running += day_changes[d]
        equity_curve.append({"date": d, "balance": running})

    return {
        "period": period,
        "current_balance": current_balance,
        "period_pnl": period_pnl,
        "growth_pct": growth_pct,
        "win_rate": win_rate,
        "win_count": win_count,
        "loss_count": loss_count,
        "total_count": total_count,
        "decisive_count": decisive_count,
        "break_even_count": break_even_count,
        "avg_gain": avg_gain,
        "avg_loss": avg_loss,
        "avg_gain_per_share": avg_gain_per_share,
        "avg_loss_per_share": avg_loss_per_share,
        "win_count_per_share": win_count_per_share,
        "loss_count_per_share": loss_count_per_share,
        "hourly": hourly,
        "equity_curve": equity_curve,
    }
