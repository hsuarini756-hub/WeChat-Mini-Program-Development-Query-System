from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from html.parser import HTMLParser
from pathlib import Path

import build_scheduled_seed as seed


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BASE = Path.home() / "Desktop" / "微信小程序开发"
DEFAULT_CONFIG = DEFAULT_BASE / "new_excel_import_config.local.json"
DEFAULT_INBOX = DEFAULT_BASE / "新获取名单"
DEFAULT_ARCHIVE_ROOT = DEFAULT_BASE / "定期中奖名单"
TMP_DIR = PROJECT_ROOT / ".tmp_scheduled_import" / "new_excel_import"
LOCK_FILE = TMP_DIR / "import_new_winning_excels.lock"

HEADER_KEYS = (
    seed.INVOICE_KEYS
    + seed.PHONE_KEYS
    + seed.NAME_KEYS
    + seed.PRIZE_LEVEL_KEYS
    + seed.PRIZE_AMOUNT_KEYS
)
EXCEL_SUFFIXES = {".xls", ".xlsx"}
RETRYABLE_FAILURES = {"cloud_import", "notify"}
FILENAME_DATE_RE = re.compile(r"(20\d{2})\D{0,3}(\d{1,2})\D{0,3}(\d{1,2})")


class ImportErrorWithContext(Exception):
    def __init__(self, message: str, *, retryable: bool = False, context: dict | None = None):
        super().__init__(message)
        self.retryable = retryable
        self.context = context or {}


def parse_args():
    parser = argparse.ArgumentParser(description="Import newly collected winning-list Excel files.")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--init-config", action="store_true", help="Write a local config template if it does not exist.")
    parser.add_argument("--dry-run", action="store_true", help="Parse and print what would happen without cloud import or file moves.")
    parser.add_argument("--no-lock", action="store_true", help="Do not create a local run lock.")
    parser.add_argument("--once", action="store_true", help="Alias kept for Windows task readability; the script already runs once.")
    return parser.parse_args()


def main():
    args = parse_args()
    if args.init_config:
        write_config_template(args.config)
        return

    config = load_config(args.config)
    dry_run = bool(args.dry_run or config.get("dry_run"))

    if not dry_run:
        validate_cloud_config(config)

    if not args.no_lock and not dry_run:
        with local_lock():
            summary = run_import(config, dry_run=dry_run)
    else:
        summary = run_import(config, dry_run=dry_run)

    print(json.dumps(summary, ensure_ascii=False, indent=2))
    if summary["failed"]:
        raise SystemExit(1)


def run_import(config: dict, *, dry_run: bool) -> dict:
    inbox = Path(config.get("inbox_dir") or DEFAULT_INBOX)
    archive_root = Path(config.get("archive_root") or DEFAULT_ARCHIVE_ROOT)
    files = discover_excel_files(inbox)
    summary = {
        "dry_run": dry_run,
        "inbox": str(inbox),
        "total_files": len(files),
        "success": 0,
        "failed": 0,
        "skipped_failed_unchanged": 0,
        "results": [],
    }
    if not files:
        return summary

    for file_path in files:
        result = process_file(file_path, archive_root, config, dry_run=dry_run)
        summary["results"].append(result)
        if result["status"] == "success":
            summary["success"] += 1
        elif result["status"] == "skipped_failed_unchanged":
            summary["skipped_failed_unchanged"] += 1
        else:
            summary["failed"] += 1
    return summary


def process_file(file_path: Path, archive_root: Path, config: dict, *, dry_run: bool) -> dict:
    fail_path = failure_path(file_path)
    current_signature = file_signature(file_path)
    old_failure = read_failure(fail_path)
    if old_failure and old_failure.get("signature") == current_signature and not old_failure.get("retryable"):
        return {
            "file": str(file_path),
            "status": "skipped_failed_unchanged",
            "reason": old_failure.get("error") or "unchanged previous parse failure",
            "fail_file": str(fail_path),
        }

    try:
        parsed = parse_excel_file(file_path)
        if dry_run:
            return {
                "file": str(file_path),
                "status": "success",
                "dry_run": True,
                **parsed.public_summary(),
            }

        import_result = import_to_cloud(parsed, config)
        archive_path = move_to_archive(file_path, archive_root, parsed.city_key)
        if fail_path.exists():
            fail_path.unlink()
        subscription_notify = {}
        subscription_notify_error = ""
        try:
            subscription_notify = notify_subscribers(config, parsed)
        except Exception as exc:
            subscription_notify_error = str(exc)
            print(f"[warn] subscription notify failed: {subscription_notify_error}", file=sys.stderr)
        notify_error = ""
        try:
            notify_success(config, parsed, import_result, archive_path, subscription_notify, subscription_notify_error)
        except Exception as exc:
            notify_error = str(exc)
            print(f"[warn] feishu notify failed: {notify_error}", file=sys.stderr)
        return {
            "file": str(file_path),
            "status": "success",
            "archive_path": str(archive_path),
            **parsed.public_summary(),
            "cloud": import_result,
            "subscription_notify": subscription_notify,
            "subscription_notify_error": subscription_notify_error,
            "notify_error": notify_error,
        }
    except ImportErrorWithContext as exc:
        write_failure(file_path, fail_path, str(exc), exc.context, retryable=exc.retryable)
        if not dry_run:
            notify_failure(config, file_path, str(exc), exc.context, retryable=exc.retryable)
        return {
            "file": str(file_path),
            "status": "failed",
            "retryable": exc.retryable,
            "reason": str(exc),
            "fail_file": str(fail_path),
            "context": exc.context,
        }
    except Exception as exc:
        context = {"type": exc.__class__.__name__}
        write_failure(file_path, fail_path, str(exc), context, retryable=True)
        if not dry_run:
            notify_failure(config, file_path, str(exc), context, retryable=True)
        return {
            "file": str(file_path),
            "status": "failed",
            "retryable": True,
            "reason": str(exc),
            "fail_file": str(fail_path),
            "context": context,
        }


class ParsedExcel:
    def __init__(self, *, file_path: Path, city_key: str, city_name: str, period: dict, shards: list[list], records: int, identity_records: int, headers: list[str]):
        self.file_path = file_path
        self.city_key = city_key
        self.city_name = city_name
        self.period = period
        self.shards = shards
        self.records = records
        self.identity_records = identity_records
        self.headers = headers

    def public_summary(self) -> dict:
        return {
            "city": self.city_name,
            "period": self.period["period"],
            "period_name": self.period["period_name"],
            "draw_date": self.period["draw_date"],
            "query_method": self.period.get("query_method", "invoice"),
            "records": self.records,
            "identity_records": self.identity_records,
            "shard_docs": len(self.shards),
        }


def parse_excel_file(file_path: Path) -> ParsedExcel:
    info = parse_filename(file_path)
    code, region_name, *_ = seed.CITY_META[info["city_key"]]
    rows_iter = iter_excel_rows(file_path)
    prefix_rows = []
    for _ in range(40):
        try:
            prefix_rows.append(next(rows_iter))
        except StopIteration:
            break

    header_index, headers = find_header(prefix_rows)
    if headers is None:
        raise ImportErrorWithContext(
            "未识别表头，请确认表格包含发票号码，或姓名/手机号，或中奖金额/奖项等列。",
            context={"city": region_name, "filename": file_path.name},
        )

    columns = find_columns(headers)
    ensure_usable_columns(info["city_key"], columns, headers)
    period = build_period_doc(info, region_name, code, file_path.name)
    shards_map: dict[tuple[str, str, str, str], list] = defaultdict(list)
    parsed_rows = 0
    identity_rows = 0
    invoice_rows = 0
    blank_streak = 0

    all_rows = prefix_rows[header_index + 1 :]
    for row in all_rows:
        row_result = parse_data_row(row, columns, info["city_key"], code, period, shards_map)
        parsed_rows += row_result["records"]
        identity_rows += row_result["identity_records"]
        invoice_rows += row_result["invoice_records"]
        blank_streak = 0 if row_result["records"] else blank_streak + 1

    for row in rows_iter:
        row_result = parse_data_row(row, columns, info["city_key"], code, period, shards_map)
        parsed_rows += row_result["records"]
        identity_rows += row_result["identity_records"]
        invoice_rows += row_result["invoice_records"]
        blank_streak = 0 if row_result["records"] else blank_streak + 1
        if blank_streak > 300:
            break

    if parsed_rows <= 0:
        raise ImportErrorWithContext(
            "没有解析到任何可导入记录，请检查发票号码、手机号、姓名、中奖金额等列是否有数据。",
            context={"city": region_name, "headers": headers[:20], "filename": file_path.name},
        )

    period["result_count"] = parsed_rows
    period["identity_result_count"] = identity_rows
    if identity_rows > 0 and invoice_rows == 0:
        period["query_method"] = "identity"
        period["requires_phone_fragment"] = True
        period["requires_name_initial"] = info["city_key"] not in seed.IDENTITY_PHONE_ONLY
    else:
        period["query_method"] = "invoice"
        period["requires_phone_fragment"] = False
        period["requires_name_initial"] = False

    shards = seed.shard_docs_from_map(shards_map)
    if not shards:
        raise ImportErrorWithContext(
            "解析到了行，但没有生成可查询分片，请检查号码字段。",
            context={"city": region_name, "headers": headers[:20], "filename": file_path.name},
        )

    return ParsedExcel(
        file_path=file_path,
        city_key=info["city_key"],
        city_name=region_name,
        period=period,
        shards=shards,
        records=parsed_rows,
        identity_records=identity_rows,
        headers=headers,
    )


def parse_filename(path: Path) -> dict:
    name = path.stem
    city_key = detect_city(name)
    if not city_key:
        raise ImportErrorWithContext(
            "文件名开头未识别到城市，请按“xx市第xx期2026-xx月-xx日定期大奖中奖名单.xls”命名。",
            context={"filename": path.name},
        )

    issue = parse_issue_number(name)
    draw_date = parse_filename_date(name)
    if not issue:
        raise ImportErrorWithContext(
            "文件名未识别到第几期，请包含“第xx期”。",
            context={"city": seed.CITY_META[city_key][1], "filename": path.name},
        )
    if not draw_date:
        raise ImportErrorWithContext(
            "文件名未识别到开奖日期，请包含类似“2026-07-03”或“2026年7月3日”。",
            context={"city": seed.CITY_META[city_key][1], "filename": path.name},
        )

    slug = seed.CITY_SLUG.get(city_key, city_key)
    if city_key == "湖州":
        period = f"{slug}-2026-week{issue}"
    else:
        period = f"{slug}-2026-issue{issue:02d}"

    return {
        "city_key": city_key,
        "issue": issue,
        "draw_date": draw_date,
        "period": period,
    }


def detect_city(text: str) -> str:
    candidates = sorted(seed.CITY_META.keys(), key=len, reverse=True)
    for key in candidates:
        names = [key]
        if not key.endswith("市"):
            names.append(f"{key}市")
        for name in names:
            if text.startswith(name):
                clean = name[:-1] if name.endswith("市") and name[:-1] in seed.CITY_META else name
                return clean if clean in seed.CITY_META else key
    return ""


def parse_issue_number(text: str) -> int:
    match = re.search(r"第\s*([0-9一二三四五六七八九十两]+)\s*(?:期|周)", text)
    if not match:
        return 0
    raw = match.group(1)
    if raw.isdigit():
        return int(raw)
    return chinese_number(raw)


def chinese_number(text: str) -> int:
    digits = {"零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
    if text == "十":
        return 10
    if "十" in text:
        left, _, right = text.partition("十")
        tens = digits.get(left, 1) if left else 1
        ones = digits.get(right, 0) if right else 0
        return tens * 10 + ones
    return digits.get(text, 0)


def parse_filename_date(text: str) -> str:
    match = FILENAME_DATE_RE.search(text)
    if not match:
        return ""
    year, month, day = [int(x) for x in match.groups()]
    try:
        return datetime(year, month, day).strftime("%Y-%m-%d")
    except ValueError:
        return ""


def build_period_doc(info: dict, region_name: str, region_code: str, source_file: str) -> dict:
    issue = info["issue"]
    city_key = info["city_key"]
    period_name = f"{region_name}第{issue}期"
    invoice_date_from, invoice_date_to = seed.infer_invoice_range(city_key, source_file, info["draw_date"])
    return {
        "region_code": region_code,
        "region_name": region_name,
        "period": info["period"],
        "period_name": period_name,
        "period_year": int(info["draw_date"][:4]),
        "period_index": issue,
        "draw_date": info["draw_date"],
        "invoice_date_from": invoice_date_from,
        "invoice_date_to": invoice_date_to,
        "status": "imported",
        "result_count": 0,
        "identity_result_count": 0,
        "query_method": "invoice",
        "requires_phone_fragment": False,
        "requires_name_initial": False,
        "phone_prefix_length": 3,
        "phone_suffix_length": 4,
        "draw_mode": seed.DRAW_MODE.get(city_key, "scheduled"),
        "source_file": source_file,
        "import_batch_id": f"new-excel-{info['draw_date']}",
    }


def find_header(rows: list[list[str]]) -> tuple[int | None, list[str] | None]:
    best_index = None
    best_headers = None
    best_score = -1
    for index, row in enumerate(rows[:30]):
        headers = [seed.normalize_cell(cell) for cell in row]
        joined = "|".join(headers)
        score = sum(1 for key in HEADER_KEYS if key in joined)
        if any(key in joined for key in seed.INVOICE_KEYS):
            score += 4
        if any(key in joined for key in seed.PHONE_KEYS):
            score += 3
        if any(key in joined for key in seed.NAME_KEYS):
            score += 2
        if score > best_score:
            best_index = index
            best_headers = headers
            best_score = score
    if best_index is None or best_score <= 0:
        return None, None
    return best_index, best_headers


def find_columns(headers: list[str]) -> dict:
    return {
        "invoice": columns_matching(headers, seed.INVOICE_KEYS),
        "phone": columns_matching(headers, seed.PHONE_KEYS),
        "name": columns_matching(headers, seed.NAME_KEYS),
        "level": columns_matching(headers, seed.PRIZE_LEVEL_KEYS),
        "amount": columns_matching(headers, seed.PRIZE_AMOUNT_KEYS),
    }


def columns_matching(headers: list[str], keys: tuple[str, ...]) -> list[int]:
    out = []
    for index, header in enumerate(headers):
        if any(key in header for key in keys):
            out.append(index)
    return out


def ensure_usable_columns(city_key: str, columns: dict, headers: list[str]):
    has_invoice = bool(columns["invoice"])
    has_phone = bool(columns["phone"])
    has_name = bool(columns["name"])
    identity_city = city_key in seed.IDENTITY_NAME_PHONE or city_key in seed.IDENTITY_PHONE_ONLY
    if has_invoice:
        return
    if city_key in seed.IDENTITY_PHONE_ONLY and has_phone:
        return
    if identity_city and has_phone and has_name:
        return
    raise ImportErrorWithContext(
        "缺少可查询字段：发票号城市需要“发票号码”；手机号查询城市需要“姓名 + 手机号”。",
        context={
            "city": seed.CITY_META[city_key][1],
            "headers": headers[:20],
            "found_columns": {key: len(value) for key, value in columns.items()},
        },
    )


def parse_data_row(row: list[str], columns: dict, city_key: str, region_code: str, period: dict, shards_map: dict) -> dict:
    invoices = []
    for index in columns["invoice"]:
        invoices.extend(seed.split_invoice_values(value_at(row, index)))
    phone_value = first_value(row, columns["phone"])
    name_value = first_value(row, columns["name"])
    phone_prefix, phone_suffix = seed.phone_fragments(phone_value)
    initial = seed.name_initial(name_value)
    amount = seed.parse_amount(first_value(row, columns["amount"]), first_value(row, columns["level"]))
    level = seed.compact_level(first_value(row, columns["level"]), amount)
    non_cash = "" if amount else first_value(row, columns["amount"]) or first_value(row, columns["level"])

    should_identity = should_use_identity_for_new_file(city_key, phone_prefix, phone_suffix, initial, bool(invoices))
    if should_identity:
        require_name = city_key not in seed.IDENTITY_PHONE_ONLY
        seed.add_shard_record(
            shards_map,
            region_code,
            period["period"],
            "identity",
            seed.identity_shard(phone_prefix, phone_suffix),
            [phone_prefix, phone_suffix, initial if require_name else "", level, amount, non_cash],
        )
        return {"records": 1, "identity_records": 1, "invoice_records": 0}

    if invoices:
        count = 0
        for invoice in invoices:
            seed.add_shard_record(
                shards_map,
                region_code,
                period["period"],
                "invoice",
                seed.invoice_shard(invoice),
                [invoice, level, amount, non_cash],
            )
            count += 1
        return {"records": count, "identity_records": 0, "invoice_records": count}

    return {"records": 0, "identity_records": 0, "invoice_records": 0}


def should_use_identity_for_new_file(city_key: str, phone_prefix: str, phone_suffix: str, initial: str, has_invoice: bool) -> bool:
    if city_key in seed.IDENTITY_PHONE_ONLY:
        return bool(phone_prefix and phone_suffix)
    if city_key in seed.IDENTITY_NAME_PHONE:
        return bool(phone_prefix and phone_suffix and initial)
    return False


def value_at(row: list[str], index: int) -> str:
    if index < 0 or index >= len(row):
        return ""
    return seed.normalize_cell(row[index])


def first_value(row: list[str], columns: list[int]) -> str:
    for index in columns:
        value = value_at(row, index)
        if value:
            return value
    return ""


def iter_excel_rows(file_path: Path):
    try:
        yield from seed.iter_sheet_rows(file_path)
        return
    except RuntimeError as exc:
        if file_path.suffix.lower() != ".xls":
            raise
        converted = convert_xls_to_xlsx_with_excel(file_path)
        if converted:
            yield from seed.iter_sheet_rows(converted)
            return
        rows = rows_from_html_or_text_xls(file_path)
        if rows:
            for row in rows:
                yield row
            return
        raise ImportErrorWithContext(
            "无法读取 .xls：本机缺少 xlrd，且未能用 Excel 自动转换。请把该文件另存为 .xlsx 后再放入新获取名单文件夹。",
            context={"filename": file_path.name, "detail": str(exc)},
        ) from exc


def convert_xls_to_xlsx_with_excel(file_path: Path) -> Path | None:
    if os.name != "nt" or file_path.suffix.lower() != ".xls":
        return None
    out_dir = TMP_DIR / "converted"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{file_path.stem}_{int(time.time() * 1000)}.xlsx"
    script = (
        "$ErrorActionPreference='Stop';"
        "$excel = New-Object -ComObject Excel.Application;"
        "$excel.Visible = $false;"
        "$excel.DisplayAlerts = $false;"
        "try {"
        "  $wb = $excel.Workbooks.Open($env:XLS_INPUT);"
        "  $wb.SaveAs($env:XLS_OUTPUT, 51);"
        "  $wb.Close($false);"
        "} finally {"
        "  if ($excel) { $excel.Quit() | Out-Null }"
        "}"
    )
    env = os.environ.copy()
    env["XLS_INPUT"] = str(file_path)
    env["XLS_OUTPUT"] = str(out_path)
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
            text=True,
            encoding="utf-8",
            errors="replace",
            capture_output=True,
            timeout=60,
            env=env,
        )
    except Exception:
        return None
    if result.returncode == 0 and out_path.exists():
        return out_path
    return None


class SimpleTableParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows: list[list[str]] = []
        self.current_row: list[str] | None = None
        self.current_cell: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag == "tr":
            self.current_row = []
        elif tag in ("td", "th") and self.current_row is not None:
            self.current_cell = []

    def handle_data(self, data):
        if self.current_cell is not None:
            self.current_cell.append(data)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in ("td", "th") and self.current_row is not None and self.current_cell is not None:
            self.current_row.append(seed.normalize_cell("".join(self.current_cell)))
            self.current_cell = None
        elif tag == "tr" and self.current_row is not None:
            if any(cell for cell in self.current_row):
                self.rows.append(self.current_row)
            self.current_row = None


def rows_from_html_or_text_xls(file_path: Path) -> list[list[str]]:
    raw = file_path.read_bytes()
    for encoding in ("utf-8-sig", "gb18030", "gbk"):
        try:
            text = raw.decode(encoding)
        except UnicodeDecodeError:
            continue
        lower = text[:2000].lower()
        if "<table" in lower or "<tr" in lower:
            parser = SimpleTableParser()
            parser.feed(text)
            return parser.rows
        if "\t" in text:
            return [[seed.normalize_cell(cell) for cell in line.split("\t")] for line in text.splitlines() if line.strip()]
        if "," in text[:2000]:
            return [[seed.normalize_cell(cell) for cell in line.split(",")] for line in text.splitlines() if line.strip()]
    return []


def import_to_cloud(parsed: ParsedExcel, config: dict) -> dict:
    period_result = invoke_admin_seed(config, {
        "setup_token": config["setup_token"],
        "init_schema": False,
        "import_seed": False,
        "import_scheduled_seed": False,
        "periods": [parsed.period],
    }, label=f"{parsed.city_name} period")

    docs_per_call = max(1, int(config.get("docs_per_call") or 5))
    sleep_seconds = max(0.0, float(config.get("sleep") or 0.1))
    shard_results = []
    for offset in range(0, len(parsed.shards), docs_per_call):
        batch = parsed.shards[offset: offset + docs_per_call]
        result = invoke_admin_seed(config, {
            "setup_token": config["setup_token"],
            "init_schema": False,
            "import_seed": False,
            "import_scheduled_seed": True,
            "scheduled_results_only": True,
            "scheduled_seed_offset": offset,
            "scheduled_seed_limit": len(batch),
            "scheduled_shards": batch,
        }, label=f"{parsed.city_name} shard {offset}")
        shard_results.append(result)
        if sleep_seconds:
            time.sleep(sleep_seconds)

    return {
        "period": compact_cloud_result(period_result),
        "shard_calls": len(shard_results),
        "shards": len(parsed.shards),
    }


def notify_subscribers(config: dict, parsed: ParsedExcel) -> dict:
    if config.get("send_subscription_after_import") is False:
        return {"skipped": True, "reason": "disabled"}
    task_token = (
        config.get("task_token")
        or config.get("internal_task_token")
        or config.get("send_draw_task_token")
        or ""
    )
    if not task_token or str(task_token).startswith("请填"):
        return {"skipped": True, "reason": "missing task_token"}
    payload = {
        "task_token": task_token,
        "region_code": parsed.period["region_code"],
        "region_name": parsed.city_name,
        "period": parsed.period["period"],
        "period_name": parsed.period["period_name"],
        "draw_date": parsed.period["draw_date"],
    }
    return invoke_cloud_function(
        config,
        config.get("send_draw_function_name") or "sendDrawNotifications",
        payload,
        label=f"{parsed.city_name} send subscribers",
    )


def invoke_admin_seed(config: dict, payload: dict, *, label: str) -> dict:
    return invoke_cloud_function(config, config.get("function_name") or "adminSeedDatabase", payload, label=label)


def invoke_cloud_function(config: dict, function_name: str, payload: dict, *, label: str) -> dict:
    npx = resolve_npx(config.get("npx", ""))
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    payload_path = TMP_DIR / f"payload_{int(time.time() * 1000)}_{hashlib.sha1(label.encode('utf-8')).hexdigest()[:8]}.json"
    payload_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    command = [
        npx,
        "-y",
        "--package",
        "@cloudbase/cli",
        "cloudbase",
        "-e",
        config["env_id"],
        "fn",
        "invoke",
        function_name,
        "-d",
        f"@{payload_path}",
        "--json",
    ]
    result = subprocess.run(
        command,
        cwd=str(PROJECT_ROOT),
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True,
    )
    if result.returncode != 0:
        raise ImportErrorWithContext(
            f"云函数调用失败：{result.stdout[-800:] or result.stderr[-800:]}",
            retryable=True,
            context={"stage": "cloud_function", "function": function_name, "label": label, "returncode": result.returncode},
        )
    return parse_cloudbase_output(result.stdout)


def parse_cloudbase_output(stdout: str) -> dict:
    text = (stdout or "").strip()
    if not text:
        return {}
    try:
        return json.loads(text)
    except Exception:
        match = re.search(r"(\{[\s\S]*\})", text)
        if match:
            try:
                return json.loads(match.group(1))
            except Exception:
                pass
    return {"raw_tail": text[-800:]}


def compact_cloud_result(result: dict) -> dict:
    if not isinstance(result, dict):
        return {}
    data = result.get("data") if isinstance(result.get("data"), dict) else {}
    return {
        "errcode": result.get("errcode") or result.get("code") or "",
        "periods": data.get("periods"),
        "scheduled_seed": data.get("scheduled_seed"),
    }


def resolve_npx(explicit: str) -> str:
    if explicit:
        path = Path(explicit)
        if path.exists():
            return str(path)
        raise ImportErrorWithContext(f"npx not found: {explicit}", retryable=False)
    candidates = [
        shutil.which("npx.cmd"),
        shutil.which("npx.exe"),
        shutil.which("npx"),
        r"C:\Program Files\nodejs\npx.cmd",
        r"C:\Program Files (x86)\nodejs\npx.cmd",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return str(candidate)
    raise ImportErrorWithContext("未找到 npx，请安装 Node.js 或在配置里填写 npx 路径。", retryable=False)


def notify_success(config: dict, parsed: ParsedExcel, import_result: dict, archive_path: Path, subscription_notify: dict | None = None, subscription_error: str = ""):
    subscription_notify = subscription_notify or {}
    if subscription_error:
        subscription_line = f"订阅推送：失败（{subscription_error[:120]}）"
    elif subscription_notify.get("skipped"):
        subscription_line = f"订阅推送：跳过（{subscription_notify.get('reason') or '未启用'}）"
    else:
        data = subscription_notify.get("data") if isinstance(subscription_notify.get("data"), dict) else {}
        subscription_line = f"订阅推送：发送 {data.get('sent', 0)}，失败 {data.get('failed', 0)}"
    text = "\n".join([
        "【新增中奖名单导入成功】",
        f"文件：{parsed.file_path.name}",
        f"城市：{parsed.city_name}",
        f"期次：{parsed.period['period_name']} ({parsed.period['period']})",
        f"开奖日期：{parsed.period['draw_date']}",
        f"查询方式：{parsed.period.get('query_method', 'invoice')}",
        f"记录数：{parsed.records}",
        f"结果分片：{len(parsed.shards)}",
        subscription_line,
        f"归档位置：{archive_path}",
    ])
    send_feishu(config, text)


def notify_failure(config: dict, file_path: Path, reason: str, context: dict, *, retryable: bool):
    text = "\n".join([
        "【新增中奖名单导入失败】",
        f"文件：{file_path.name}",
        f"是否会自动重试：{'是' if retryable else '否，修改Excel后才会重试'}",
        f"原因：{reason}",
        f"详情：{json.dumps(context, ensure_ascii=False)[:1200]}",
    ])
    try:
        send_feishu(config, text)
    except Exception as exc:
        print(f"[warn] feishu notify failed: {exc}", file=sys.stderr)


def send_feishu(config: dict, text: str):
    webhook = config.get("feishu_webhook_url") or ""
    if not webhook:
        return
    payload = {"msg_type": "text", "content": {"text": text}}
    secret = config.get("feishu_bot_secret") or ""
    if secret:
        timestamp = str(int(time.time()))
        payload["timestamp"] = timestamp
        payload["sign"] = base64.b64encode(
            hmac.new(f"{timestamp}\n{secret}".encode("utf-8"), b"", hashlib.sha256).digest()
        ).decode("utf-8")
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        webhook,
        data=data,
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = resp.read().decode("utf-8", errors="replace")
            if resp.status < 200 or resp.status >= 300:
                raise RuntimeError(f"FEISHU_HTTP_{resp.status}: {body}")
    except urllib.error.URLError as exc:
        raise RuntimeError(f"FEISHU_FAILED: {exc}") from exc


def discover_excel_files(inbox: Path) -> list[Path]:
    if not inbox.exists():
        inbox.mkdir(parents=True, exist_ok=True)
        return []
    files = []
    for item in sorted(inbox.iterdir(), key=lambda p: p.name):
        if not item.is_file():
            continue
        if item.name.startswith("~$"):
            continue
        if item.suffix.lower() not in EXCEL_SUFFIXES:
            continue
        files.append(item)
    return files


def move_to_archive(file_path: Path, archive_root: Path, city_key: str) -> Path:
    city_dir_name = seed.CITY_META[city_key][1].replace("市", "") if city_key != "太原市" else "太原市"
    target_dir = archive_root / city_dir_name
    target_dir.mkdir(parents=True, exist_ok=True)
    target = unique_path(target_dir / file_path.name)
    shutil.move(str(file_path), str(target))
    return target


def unique_path(path: Path) -> Path:
    if not path.exists():
        return path
    stamp = datetime.now().strftime("%Y%m%d%H%M%S")
    return path.with_name(f"{path.stem}_{stamp}{path.suffix}")


def failure_path(file_path: Path) -> Path:
    return file_path.with_name(f"{file_path.name}.fail.txt")


def file_signature(file_path: Path) -> str:
    stat = file_path.stat()
    return f"size={stat.st_size};mtime_ns={stat.st_mtime_ns}"


def write_failure(file_path: Path, fail_path: Path, error: str, context: dict, *, retryable: bool):
    payload = {
        "file": str(file_path),
        "signature": file_signature(file_path),
        "retryable": retryable,
        "error": error,
        "context": context,
        "created_at": now_china(),
    }
    lines = [
        f"signature: {payload['signature']}",
        f"retryable: {str(retryable).lower()}",
        f"created_at: {payload['created_at']}",
        f"error: {error}",
        "",
        json.dumps(payload, ensure_ascii=False, indent=2),
    ]
    fail_path.write_text("\n".join(lines), encoding="utf-8")


def read_failure(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        text = path.read_text(encoding="utf-8")
        signature_match = re.search(r"^signature:\s*(.+)$", text, re.M)
        retryable_match = re.search(r"^retryable:\s*(true|false)$", text, re.M)
        error_match = re.search(r"^error:\s*(.+)$", text, re.M)
        return {
            "signature": signature_match.group(1).strip() if signature_match else "",
            "retryable": retryable_match.group(1) == "true" if retryable_match else False,
            "error": error_match.group(1).strip() if error_match else "",
        }
    except Exception:
        return None


def load_config(path: Path) -> dict:
    config = {
        "env_id": "cloud1-d2gggk9jp33603fb8",
        "setup_token": "",
        "function_name": "adminSeedDatabase",
        "feishu_webhook_url": "",
        "feishu_bot_secret": "",
        "inbox_dir": str(DEFAULT_INBOX),
        "archive_root": str(DEFAULT_ARCHIVE_ROOT),
        "docs_per_call": 5,
        "sleep": 0.1,
        "send_subscription_after_import": True,
        "send_draw_function_name": "sendDrawNotifications",
        "task_token": "",
    }
    if path.exists():
        user_config = json.loads(path.read_text(encoding="utf-8"))
        config.update(user_config)
    return config


def write_config_template(path: Path):
    if path.exists():
        print(f"config already exists: {path}")
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    template = {
        "env_id": "cloud1-d2gggk9jp33603fb8",
        "setup_token": "请填你在 adminSeedDatabase 云函数环境变量里配置的 SETUP_TOKEN",
        "function_name": "adminSeedDatabase",
        "feishu_webhook_url": "请填飞书机器人 Webhook 地址；不填则不通知",
        "feishu_bot_secret": "如果飞书机器人开启签名校验，请填写密钥；未开启可留空",
        "inbox_dir": str(DEFAULT_INBOX),
        "archive_root": str(DEFAULT_ARCHIVE_ROOT),
        "docs_per_call": 5,
        "sleep": 0.1,
        "send_subscription_after_import": True,
        "send_draw_function_name": "sendDrawNotifications",
        "task_token": "请填 sendDrawNotifications 云函数环境变量 INTERNAL_TASK_TOKEN；不填则只导入不推送",
        "npx": "",
    }
    path.write_text(json.dumps(template, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"wrote config template: {path}")


def validate_cloud_config(config: dict):
    missing = []
    for key in ("env_id", "setup_token"):
        value = str(config.get(key) or "")
        if not value or value.startswith("请填"):
            missing.append(key)
    if missing:
        raise SystemExit(
            f"config missing required keys: {', '.join(missing)}. "
            f"Run with --init-config, then edit {DEFAULT_CONFIG}."
        )


class local_lock:
    def __enter__(self):
        TMP_DIR.mkdir(parents=True, exist_ok=True)
        try:
            fd = os.open(str(LOCK_FILE), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(f"pid={os.getpid()}\ncreated_at={now_china()}\n")
        except FileExistsError:
            try:
                age = time.time() - LOCK_FILE.stat().st_mtime
            except OSError:
                age = 0
            if age < 2 * 60 * 60:
                raise SystemExit(f"another import appears to be running: {LOCK_FILE}")
            LOCK_FILE.unlink(missing_ok=True)
            return self.__enter__()
        return self

    def __exit__(self, exc_type, exc, tb):
        try:
            LOCK_FILE.unlink()
        except FileNotFoundError:
            pass


def now_china() -> str:
    return datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")


if __name__ == "__main__":
    main()
