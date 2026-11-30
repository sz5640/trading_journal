"""Local day-trading journal.

Run with:  python app.py
Then open: http://127.0.0.1:5000
"""

import os
import uuid
from datetime import datetime

from flask import Flask, jsonify, render_template, request

import db

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024  # 8MB upload cap

UPLOAD_DIR = os.path.join(app.static_folder, "uploads")
ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "gif", "webp"}
VALID_PERIODS = {"week", "month", "year", "all"}

db.init_db()


# --------------------------------------------------------------- utilities

def _parse_trade_form(form):
    """Validates and coerces the incoming form fields for create/update.
    Returns (data, errors) -- data only contains keys that parsed cleanly."""
    errors = []
    data = {}

    trade_date = (form.get("trade_date") or "").strip()
    try:
        datetime.strptime(trade_date, "%Y-%m-%d")
        data["trade_date"] = trade_date
    except ValueError:
        errors.append("Date is required and must be a valid date.")

    trade_time = (form.get("trade_time") or "").strip()
    try:
        datetime.strptime(trade_time, "%H:%M")
        data["trade_time"] = trade_time
    except ValueError:
        errors.append("Time is required and must be a valid time.")

    ticker = (form.get("ticker") or "").strip().upper()
    if ticker:
        data["ticker"] = ticker
    else:
        errors.append("Ticker is required.")

    instrument_type = (form.get("instrument_type") or "").strip()
    if instrument_type in {"stock", "futures", "option"}:
        data["instrument_type"] = instrument_type
    else:
        errors.append("Instrument type is required.")

    direction = (form.get("direction") or "").strip()
    if direction in {"long", "short", "call", "put"}:
        data["direction"] = direction
    else:
        errors.append("Position type is required.")

    break_even_raw = (form.get("break_even") or "0").strip().lower()
    if break_even_raw in {"1", "true", "on"}:
        data["break_even"] = 1
    elif break_even_raw in {"0", "false", "off"}:
        data["break_even"] = 0
    else:
        errors.append("Break-even must be true or false.")

    profit_raw = (form.get("profit") or "").strip()
    try:
        data["profit"] = float(profit_raw)
    except ValueError:
        errors.append("Profit is required and must be a number.")

    shares_raw = (form.get("shares") or "").strip()
    if shares_raw == "":
        errors.append("Shares is required.")
    else:
        try:
            shares = float(shares_raw)
            if shares <= 0:
                errors.append("Shares must be greater than zero.")
            else:
                data["shares"] = shares
        except ValueError:
            errors.append("Shares must be a number.")

    for field in ("price_bought", "price_sold"):
        raw = (form.get(field) or "").strip()
        if raw == "":
            data[field] = None
        else:
            try:
                data[field] = float(raw)
            except ValueError:
                errors.append(f"{field.replace('_', ' ').title()} must be a number.")

    note = form.get("note")
    data["note"] = note.strip() if note and note.strip() else None

    account_id_raw = (form.get("account_id") or "").strip()
    if account_id_raw:
        try:
            account_id = int(account_id_raw)
            if not db.get_account(account_id):
                errors.append("Account is invalid.")
            else:
                data["account_id"] = account_id
        except ValueError:
            errors.append("Account is invalid.")
    else:
        general = next((a for a in db.list_accounts() if a["is_general"]), None)
        if general:
            data["account_id"] = general["id"]
        else:
            errors.append("Account is required.")

    return data, errors


def _save_image(file_storage):
    if file_storage is None or not file_storage.filename:
        return None
    filename = file_storage.filename
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            "Image must be one of: " + ", ".join(sorted(ALLOWED_EXTENSIONS))
        )
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    new_name = f"{uuid.uuid4().hex}.{ext}"
    file_storage.save(os.path.join(UPLOAD_DIR, new_name))
    return f"uploads/{new_name}"


def _delete_image_file(image_path):
    if not image_path:
        return
    try:
        os.remove(os.path.join(app.static_folder, image_path))
    except OSError:
        pass


# ------------------------------------------------------------------- pages

@app.route("/")
def home():
    return render_template("index.html", active_page="home")


@app.route("/trades")
def trades_page():
    return render_template("trades.html", active_page="trades")


@app.route("/transactions")
def transactions_page():
    return render_template("transactions.html", active_page="transactions")


# --------------------------------------------------------------- trade API

@app.route("/api/trades", methods=["GET"])
def api_list_trades():
    account_raw = request.args.get("account_id")
    account_id = int(account_raw) if account_raw and account_raw.isdigit() else None
    if account_id:
        account = db.get_account(account_id)
        if account and account["is_general"]:
            account_id = None
    instrument_type = request.args.get("instrument")
    if instrument_type not in {None, "all", "stock", "futures", "option"}:
        instrument_type = None
    return jsonify(db.list_trades(account_id, instrument_type))


@app.route("/api/trades/<int:trade_id>", methods=["GET"])
def api_get_trade(trade_id):
    trade = db.get_trade(trade_id)
    if not trade:
        return jsonify({"errors": ["Trade not found."]}), 404
    return jsonify(trade)


@app.route("/api/trades", methods=["POST"])
def api_create_trade():
    data, errors = _parse_trade_form(request.form)
    if errors:
        return jsonify({"errors": errors}), 400
    try:
        image_paths = []
        for file in request.files.getlist("images"):
            image_path = _save_image(file)
            if image_path:
                image_paths.append(image_path)
        data["images"] = image_paths
        data["image_path"] = image_paths[0] if image_paths else None
    except ValueError as exc:
        return jsonify({"errors": [str(exc)]}), 400
    trade_id = db.create_trade(data)
    return jsonify(db.get_trade(trade_id)), 201


@app.route("/api/trades/<int:trade_id>", methods=["PUT"])
def api_update_trade(trade_id):
    existing = db.get_trade(trade_id)
    if not existing:
        return jsonify({"errors": ["Trade not found."]}), 404

    data, errors = _parse_trade_form(request.form)
    if errors:
        return jsonify({"errors": errors}), 400

    try:
        new_images = []
        for file in request.files.getlist("images"):
            image_path = _save_image(file)
            if image_path:
                new_images.append(image_path)
    except ValueError as exc:
        return jsonify({"errors": [str(exc)]}), 400

    if request.form.get("remove_images") == "1":
        for image_path in existing.get("images", []):
            _delete_image_file(image_path)
        db.replace_trade_images(trade_id, [])
        data["image_path"] = None
    if new_images:
        for image_path in new_images:
            db.add_trade_image(trade_id, image_path)
        data["image_path"] = new_images[0]

    db.update_trade(trade_id, data)
    return jsonify(db.get_trade(trade_id))


@app.route("/api/trades/<int:trade_id>", methods=["DELETE"])
def api_delete_trade(trade_id):
    if not db.get_trade(trade_id):
        return jsonify({"errors": ["Trade not found."]}), 404
    image_paths = db.delete_trade(trade_id)
    for image_path in image_paths:
        _delete_image_file(image_path)
    return "", 204


# ------------------------------------------------------------ calendar API

@app.route("/api/calendar", methods=["GET"])
def api_calendar():
    try:
        year = int(request.args.get("year"))
        month = int(request.args.get("month"))
        if not (1 <= month <= 12):
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"errors": ["year and month query params are required (month 1-12)."]}), 400
    account_id = request.args.get("account_id", type=int)
    if account_id:
        account = db.get_account(account_id)
        if account and account["is_general"]:
            account_id = None
    instrument_type = request.args.get("instrument")
    if instrument_type not in {None, "all", "stock", "futures", "option"}:
        instrument_type = None
    return jsonify(db.get_calendar_month(year, month, account_id, instrument_type))


@app.route("/api/calendar/day", methods=["GET"])
def api_calendar_day():
    date_str = (request.args.get("date") or "").strip()
    try:
        datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"errors": ["date query param is required, as YYYY-MM-DD."]}), 400
    account_id = request.args.get("account_id", type=int)
    if account_id:
        account = db.get_account(account_id)
        if account and account["is_general"]:
            account_id = None
    instrument_type = request.args.get("instrument")
    if instrument_type not in {None, "all", "stock", "futures", "option"}:
        instrument_type = None
    return jsonify(db.get_day_detail(date_str, account_id, instrument_type))


# --------------------------------------------------------------- stats API

@app.route("/api/stats", methods=["GET"])
def api_stats():
    period = request.args.get("period", "month")
    if period not in VALID_PERIODS:
        return jsonify({"errors": ["period must be one of: week, month, year, all."]}), 400
    account_id = request.args.get("account_id", type=int)
    if account_id:
        account = db.get_account(account_id)
        if account and account["is_general"]:
            account_id = None
    instrument_type = request.args.get("instrument")
    if instrument_type not in {None, "all", "stock", "futures", "option"}:
        instrument_type = None
    return jsonify(db.get_stats(period, account_id, instrument_type))


# ----------------------------------------------------- capital transactions API

@app.route("/api/capital-transactions", methods=["GET"])
def api_list_capital_transactions():
    account_id = request.args.get("account_id", type=int)
    if account_id:
        account = db.get_account(account_id)
        if account and account["is_general"]:
            account_id = None
    return jsonify(db.list_capital_transactions(account_id))


@app.route("/api/capital-transactions", methods=["POST"])
def api_create_capital_transaction():
    payload = request.get_json(silent=True) or {}
    try:
        account_id = int(payload.get("account_id"))
        transaction_date = payload.get("transaction_date")
        transaction_time = payload.get("transaction_time") or "12:00"
        amount = float(payload.get("amount"))
        if amount == 0:
            raise ValueError
        datetime.strptime(transaction_date, "%Y-%m-%d")
        datetime.strptime(transaction_time, "%H:%M")
    except (TypeError, ValueError):
        return jsonify({"errors": ["Account, valid date/time, and a non-zero amount are required."]}), 400
    note = (payload.get("note") or "").strip() or None
    try:
        transaction_id = db.create_capital_transaction(account_id, transaction_date, transaction_time, amount, note)
    except ValueError as exc:
        return jsonify({"errors": [str(exc)]}), 400
    return jsonify(db.get_capital_transaction(transaction_id)), 201


@app.route("/api/capital-transactions/<int:transaction_id>", methods=["DELETE"])
def api_delete_capital_transaction(transaction_id):
    if not db.delete_capital_transaction(transaction_id):
        return jsonify({"errors": ["Transaction not found."]}), 404
    return "", 204


# ------------------------------------------------------------ settings API

@app.route("/api/accounts", methods=["GET"])
def api_list_accounts():
    return jsonify(db.list_accounts())


@app.route("/api/accounts", methods=["POST"])
def api_create_account():
    payload = request.get_json(silent=True) or {}
    name = (payload.get("name") or "").strip()
    if not name:
        return jsonify({"errors": ["Account name is required."]}), 400
    try:
        capital = float(payload.get("starting_capital", 1000))
        if capital <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"errors": ["Starting capital must be positive."]}), 400
    try:
        account_id = db.create_account(name, capital)
    except Exception:
        return jsonify({"errors": ["An account with that name already exists."]}), 400
    return jsonify(db.get_account(account_id)), 201


@app.route("/api/accounts/<int:account_id>", methods=["PUT"])
def api_update_account(account_id):
    payload = request.get_json(silent=True) or {}
    name = (payload.get("name") or "").strip()
    try:
        capital = float(payload.get("starting_capital"))
        if not name or capital <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"errors": ["Name and positive starting capital are required."]}), 400
    if not db.get_account(account_id) or db.get_account(account_id)["is_general"]:
        return jsonify({"errors": ["Account not found or cannot be edited."]}), 404
    db.update_account(account_id, name, capital)
    return jsonify(db.get_account(account_id))


@app.route("/api/accounts/<int:account_id>", methods=["DELETE"])
def api_delete_account(account_id):
    image_paths = db.delete_account(account_id)
    if image_paths is None:
        return jsonify({"errors": ["Account not found or cannot be removed."]}), 400
    for image_path in image_paths:
        _delete_image_file(image_path)
    return "", 204


@app.route("/api/settings", methods=["GET"])
def api_get_settings():
    account_id = request.args.get("account_id", type=int)
    return jsonify({"starting_capital": db.get_starting_capital(account_id)})


@app.route("/api/settings", methods=["PUT"])
def api_update_settings():
    payload = request.get_json(silent=True) or {}
    try:
        value = float(payload.get("starting_capital"))
        if value <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"errors": ["starting_capital must be a positive number."]}), 400
    account_id = payload.get("account_id")
    try:
        account_id = int(account_id) if account_id not in (None, "") else None
    except (TypeError, ValueError):
        account_id = None
    db.set_starting_capital(value, account_id)
    return jsonify({"starting_capital": value})


# ------------------------------------------------------------- error pages

@app.errorhandler(413)
def too_large(_e):
    return jsonify({"errors": ["Uploaded file is too large (max 8MB)."]}), 413


if __name__ == "__main__":
    app.run(debug=True, port=5000)
