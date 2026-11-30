# Trading Journal

A private, local day-trading journal: a home dashboard (calendar + stats)
and a trade-by-trade log you fill in by hand. Everything — the database and
any screenshots you attach — stays on this computer.

## Run it

Requirements: Python 3.9+ (Flask is already installed on this machine; if
you ever set this up elsewhere, run `pip install -r requirements.txt` first).

```
python app.py
```

Then open **http://127.0.0.1:5000** in your browser. Stop the server with
`Ctrl+C` in the terminal.

## What's on each page

**Home** — a month calendar (green = profitable day, red = losing day, each
cell showing that day's $ P&L and % change), plus a Statistics panel with a
Week / Month / Year / All toggle showing your account growth, win rate, and
win rate by hour of day. Your starting capital (defaults to $1,000) drives
every percentage shown — edit it via the "edit starting capital" link under
Current Balance. **Click any day** on the calendar to see that day's trades
and a chart of P&L through the day; click a trade in that list to jump
straight to it on the Trades page, or log a new trade for that date if it's
empty.

**Trades** — browse every trade you've logged one at a time with Prev/Next,
or switch to "Add Trade" to log a new one: date, ticker, time, shares,
price bought/sold, profit or loss, a note, and an optional screenshot. The
"Calculate from shares × price" link fills in Profit/Loss from the other
three fields, but it's always editable by hand (fees, partial fills, etc.).
Mark trades as break-even to keep their P&L (including fees) in account
balances and equity while excluding them from win-rate and average win/loss
statistics. Edit or delete any trade from its card in Browse view.

The Statistics panel also shows average winning and losing P&L per share when
Stocks or Options is selected. This chart is hidden for All and Futures.

**Accounts** — keep separate trade histories and starting capital for each
account. Removing an account permanently deletes its trades and their attached
images; its capital transactions remain in the General account.

## Where your data lives

- `data/trading_journal.db` — a SQLite database with every trade and your
  starting-capital setting.
- `static/uploads/` — the screenshots you attach to trades.

Both are excluded from git via `.gitignore`. Since this is your real trading
record, it's worth backing up that `data/` folder (and `static/uploads/`)
periodically — copy them anywhere you keep backups.

## Project layout

```
app.py                 Flask routes (pages + JSON API)
db.py                  SQLite schema, queries, and the stats/calendar math
templates/              Page shells (Jinja)
static/css/style.css    Theme + all component styles
static/js/               api.js (fetch wrapper), charts.js (SVG line/bar
                          charts), calendar.js, stats.js, dashboard.js,
                          trade-browser.js, trade-form.js, trades-page.js
```

No build step — the frontend is plain HTML/CSS/JS, so editing any file and
refreshing the browser is all it takes to see a change (the dev server also
auto-reloads on Python file changes).
