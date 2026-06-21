import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOWNLOAD_DIR = ROOT.parent / "有奖发票中奖名单下载"
PYDEPS = ROOT / "tools" / "pydeps"
if PYDEPS.exists():
    sys.path.insert(0, str(PYDEPS))

import openpyxl
import xlrd

NOW = "2026-06-18T13:30:00+08:00"

CONFIGS = [
    {
        "contains": "hohhot_issue1_呼和浩特市有奖发票（第一期）集中抽奖一等奖",
        "region_code": "150100",
        "region_name": "呼和浩特市",
        "period": "hohhot-2026-issue1",
        "period_name": "呼和浩特市有奖发票第一期集中抽奖",
        "draw_date": "2026-03-01",
        "prize_level": "一等奖",
    },
    {
        "contains": "hohhot_issue1_呼和浩特市有奖发票（第一期）集中抽奖二等奖",
        "region_code": "150100",
        "region_name": "呼和浩特市",
        "period": "hohhot-2026-issue1",
        "period_name": "呼和浩特市有奖发票第一期集中抽奖",
        "draw_date": "2026-03-01",
        "prize_level": "二等奖",
    },
    {
        "contains": "hohhot_issue1_呼和浩特市有奖发票（第一期）集中抽奖三等奖",
        "region_code": "150100",
        "region_name": "呼和浩特市",
        "period": "hohhot-2026-issue1",
        "period_name": "呼和浩特市有奖发票第一期集中抽奖",
        "draw_date": "2026-03-01",
        "prize_level": "三等奖",
    },
    {
        "contains": "hohhot_issue2_",
        "region_code": "150100",
        "region_name": "呼和浩特市",
        "period": "hohhot-2026-issue2",
        "period_name": "呼和浩特市有奖发票第二期集中开奖",
        "draw_date": "2026-06-05",
    },
    {
        "contains": "xiamen_issue1",
        "region_code": "350200",
        "region_name": "厦门市",
        "period": "xiamen-2026-issue1",
        "period_name": "厦门市有奖发票第一期定期开奖",
        "draw_date": "2026-03-18",
    },
    {
        "contains": "东莞_三月份定期大奖中奖名单",
        "region_code": "441900",
        "region_name": "东莞市",
        "period": "dongguan-2026-03",
        "period_name": "东莞市2026年3月份定期大奖",
        "draw_date": "2026-03-11",
    },
    {
        "contains": "福州市有奖发票活动定期抽奖（第一期）中奖名单",
        "region_code": "350100",
        "region_name": "福州市",
        "period": "fuzhou-2026-issue1",
        "period_name": "福州市有奖发票活动定期抽奖第一期",
        "draw_date": "2026-03-21",
    },
    {
        "contains": "赣州市有奖发票“幸运消费者”大奖中奖公示名单",
        "region_code": "360700",
        "region_name": "赣州市",
        "period": "ganzhou-2026-issue1",
        "period_name": "赣州市有奖发票第一期幸运消费者大奖",
        "draw_date": "2026-03-22",
        "prize_level": "幸运消费者大奖",
    },
    {
        "contains": "衢州__衢州有奖发票第一期定期开奖中奖名单",
        "region_code": "330800",
        "region_name": "衢州市",
        "period": "quzhou-2026-issue1",
        "period_name": "衢州市有奖发票第一期定期开奖",
        "draw_date": "2026-03-06",
    },
    {
        "contains": "太原市2月10日有奖发票活动中奖名单",
        "region_code": "140100",
        "region_name": "太原市",
        "period": "taiyuan-2026-02-10",
        "period_name": "太原市2月10日有奖发票即时活动",
        "draw_date": "2026-02-10",
        "draw_mode": "instant",
    },
    {
        "contains": "太原市有奖发票活动第四期双周定期开奖中奖名单公示",
        "region_code": "140100",
        "region_name": "太原市",
        "period": "taiyuan-2026-issue4",
        "period_name": "太原市有奖发票活动第四期双周定期开奖",
        "draw_date": "2026-03-26",
    },
    {
        "contains": "湘潭__",
        "region_code": "430300",
        "region_name": "湘潭市",
        "period": "xiangtan-2026-04-10",
        "period_name": "湘潭市有奖发票二次抽奖中奖名单",
        "draw_date": "2026-04-10",
    },
    {
        "contains": "附件1.2026年“乐购南宁·票享好运”南宁市有奖发票试点活动第五期奖金发放信息表",
        "region_code": "450100",
        "region_name": "南宁市",
        "period": "nanning-2026-issue5",
        "period_name": "南宁市有奖发票试点活动第五期",
        "draw_date": "2026-03-13",
    },
]

SKIP_NAME_PARTS = ["未通过", "作废"]


def main():
    if not DOWNLOAD_DIR.exists():
        raise SystemExit(f"missing download dir: {DOWNLOAD_DIR}")

    items = []
    skipped_files = []
    for file in sorted(DOWNLOAD_DIR.iterdir()):
        if file.suffix.lower() not in (".xlsx", ".xls"):
            continue
        if any(part in file.name for part in SKIP_NAME_PARTS):
            skipped_files.append(file.name)
            continue
        config = find_config(file.name)
        if not config:
            skipped_files.append(file.name)
            continue
        rows = read_sheet_rows(file)
        parsed = parse_rows(rows, file.name, config)
        items.extend(parsed)
        print(f"{file.name}: {len(parsed)}")

    items = dedupe_items(items)
    periods = build_periods(items)
    write_json(ROOT / "seeds" / "additional_winning_items.seed.json", items)
    write_json(ROOT / "seeds" / "additional_periods.seed.json", periods)
    write_json(ROOT / "cloudfunctions" / "adminSeedDatabase" / "seeds" / "additional_periods.seed.json", periods)
    write_chunked_winning_items(
        ROOT / "cloudfunctions" / "adminSeedDatabase" / "seeds",
        items,
        chunk_size=1000,
    )

    print(json.dumps({
        "items": len(items),
        "periods": len(periods),
        "skipped_files": skipped_files,
    }, ensure_ascii=False, indent=2))


def find_config(name):
    for config in CONFIGS:
        if config["contains"] in name:
            return config
    return None


def read_sheet_rows(file):
    rows = []
    if file.suffix.lower() == ".xlsx":
        wb = openpyxl.load_workbook(file, read_only=True, data_only=True)
        try:
            for ws in wb.worksheets:
                for row in ws.iter_rows(values_only=True):
                    values = [clean_cell(v) for v in row]
                    if any(values):
                        rows.append(values)
        finally:
            wb.close()
        return rows

    book = xlrd.open_workbook(str(file))
    for si in range(book.nsheets):
        sh = book.sheet_by_index(si)
        for i in range(sh.nrows):
            values = [clean_cell(sh.cell_value(i, j)) for j in range(sh.ncols)]
            if any(values):
                rows.append(values)
    return rows


def clean_cell(value):
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def parse_rows(rows, filename, config):
    out = []
    for row in rows:
        joined = " ".join(row)
        if is_header_or_title(joined):
            continue
        invoice = extract_invoice_number(row)
        if not invoice:
            continue
        level = extract_level(row) or config.get("prize_level") or "中奖"
        amount = extract_amount(row)
        non_cash = ""
        if amount is None:
            amount = 0
            non_cash = f"{level}，金额详见公告"
        out.append({
            "region_code": config["region_code"],
            "region_name": config["region_name"],
            "period": config["period"],
            "invoice_code": "",
            "invoice_number": invoice,
            "prize_level": level,
            "prize_amount": amount,
            "non_cash_prize": non_cash,
            "draw_mode": config.get("draw_mode", "scheduled"),
            "program_status": "active",
            "published_source": filename,
            "import_batch_id": f"additional_{config['period']}",
            "review_status": "approved",
            "is_full_match": True,
            "match_fields": ["invoice_number_hash"],
        })
    return out


def is_header_or_title(text):
    if not text:
        return True
    header_words = ["发票号码", "发票编号", "中奖等级", "中奖情况", "中奖名单", "序号", "附件"]
    if any(word in text for word in header_words) and not re.search(r"\d{8,24}", text):
        return True
    return False


def extract_invoice_number(row):
    candidates = []
    for cell in row:
        for token in re.findall(r"\d{8,24}", cell):
            if len(token) <= 6:
                continue
            if len(token) in (15, 18) and looks_like_identity(token):
                continue
            if len(token) == 11 and looks_like_phone(token):
                continue
            if len(token) < 8:
                continue
            score = len(token)
            if len(token) >= 18:
                score += 20
            candidates.append((score, token))
    if not candidates:
        return ""
    candidates.sort(reverse=True)
    return candidates[0][1]


def looks_like_identity(token):
    return len(token) == 18 and token[:2] in {"11", "12", "13", "14", "15", "21", "22", "23", "31", "32", "33", "34", "35", "36", "37", "41", "42", "43", "44", "45", "46", "50", "51", "52", "53", "54", "61", "62", "63", "64", "65"}


def looks_like_phone(token):
    return len(token) == 11 and token.startswith("1")


def extract_level(row):
    text = " ".join(row)
    for pattern in [r"特等奖", r"一等奖", r"二等奖", r"三等奖", r"四等奖", r"五等奖", r"\d+(?:\.\d+)?元奖项", r"\d+(?:\.\d+)?元[^ ]*补贴"]:
        m = re.search(pattern, text)
        if m:
            return m.group(0)
    m = re.search(r"([一二三四五六七八九十]+等奖|幸运消费者大奖|中奖)", text)
    return m.group(1) if m else ""


def extract_amount(row):
    text = " ".join(row)
    money_matches = re.findall(r"(?<!\d)(\d+(?:\.\d+)?)\s*元", text)
    if money_matches:
        return round(float(money_matches[-1]), 2)
    tagged_matches = re.findall(r"(?:现金|红包|补贴|奖项)[-:：]?\s*(\d+(?:\.\d+)?)", text)
    if tagged_matches:
        return round(float(tagged_matches[-1]), 2)
    numeric_cells = []
    for index, cell in enumerate(row):
        raw = cell.replace(",", "")
        if re.fullmatch(r"\d+(?:\.\d+)?", raw):
            if index == 0 and len(row) > 1:
                continue
            if re.fullmatch(r"\d{8,24}", raw):
                continue
            value = float(raw)
            if value >= 10 and len(raw) <= 8:
                numeric_cells.append(value)
    if numeric_cells:
        return round(numeric_cells[-1], 2)
    return None


def dedupe_items(items):
    seen = set()
    out = []
    for item in items:
        key = (item["region_code"], item["period"], item["invoice_number"])
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def build_periods(items):
    grouped = {}
    config_by_period = {c["period"]: c for c in CONFIGS}
    for item in items:
        key = (item["region_code"], item["period"])
        grouped[key] = grouped.get(key, 0) + 1
    periods = []
    for (region_code, period), count in sorted(grouped.items()):
        config = config_by_period[period]
        periods.append({
            "region_code": region_code,
            "period": period,
            "period_name": config["period_name"],
            "period_year": 2026,
            "period_index": period_index(period),
            "period_half": "",
            "draw_date": config["draw_date"],
            "invoice_date_from": "unknown",
            "invoice_date_to": "unknown",
            "status": "imported",
            "result_count": count,
            "import_batch_id": f"additional_{period}",
            "source_url": "",
            "deleted": False,
            "updated_at": NOW,
        })
    return periods


def period_index(period):
    m = re.search(r"issue(\d+)", period)
    if m:
        return int(m.group(1))
    m = re.search(r"-(\d{2})(?:-|$)", period)
    if m:
        return int(m.group(1))
    return 0


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        if path.name == "additional_winning_items.seed.json":
            json.dump(pack_winning_items(data), f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def pack_winning_items(items):
    return [[
        item.get("region_code", ""),
        item.get("region_name", ""),
        item.get("period", ""),
        item.get("invoice_number", ""),
        item.get("prize_level", ""),
        item.get("prize_amount", 0),
        item.get("non_cash_prize", ""),
        item.get("draw_mode", "scheduled"),
        item.get("published_source", ""),
        item.get("import_batch_id", ""),
    ] for item in items]


def write_chunked_winning_items(seed_dir, items, chunk_size):
    seed_dir.mkdir(parents=True, exist_ok=True)
    old_single_file = seed_dir / "additional_winning_items.seed.json"
    if old_single_file.exists():
        old_single_file.unlink()

    chunk_dir = seed_dir / "additional_winning_chunks"
    if chunk_dir.exists():
        for old in chunk_dir.glob("*.json"):
            old.unlink()
    else:
        chunk_dir.mkdir(parents=True, exist_ok=True)

    packed = pack_winning_items(items)
    chunks = []
    for index in range(0, len(packed), chunk_size):
        chunk_index = index // chunk_size
        name = f"chunk_{chunk_index:04d}.json"
        chunk = packed[index:index + chunk_size]
        write_compact_json(chunk_dir / name, chunk)
        chunks.append({
            "file": name,
            "offset": index,
            "count": len(chunk),
        })

    write_json(seed_dir / "additional_winning_manifest.seed.json", {
        "total": len(packed),
        "chunk_size": chunk_size,
        "chunks": chunks,
    })


def write_compact_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")


if __name__ == "__main__":
    main()
