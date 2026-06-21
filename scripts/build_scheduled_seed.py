from __future__ import annotations

import argparse
import calendar
import json
import re
import shutil
import sys
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE_ROOT = (
    Path.home()
    / "Desktop"
    / "微信小程序开发"
    / "定期中奖名单"
)

try:
    import openpyxl
except Exception as exc:  # pragma: no cover - script environment guard
    openpyxl = None
    OPENPYXL_ERROR = exc
else:
    OPENPYXL_ERROR = None

sys.path.insert(0, str((PROJECT_ROOT / "tools" / "pydeps").resolve()))
try:
    import xlrd
except Exception as exc:  # pragma: no cover - script environment guard
    xlrd = None
    XLRD_ERROR = exc
else:
    XLRD_ERROR = None


CITY_META = {
    "北京": ("110000", "北京市", "北京", "province", ""),
    "天津": ("120000", "天津市", "天津", "province", ""),
    "上海": ("310000", "上海市", "上海", "province", ""),
    "重庆": ("500000", "重庆市", "重庆", "province", ""),
    "大连": ("210200", "大连市", "大连", "planned_city", "210000"),
    "青岛": ("370200", "青岛市", "青岛", "planned_city", "370000"),
    "宁波": ("330200", "宁波市", "宁波", "planned_city", "330000"),
    "厦门": ("350200", "厦门市", "厦门", "planned_city", "350000"),
    "深圳": ("440300", "深圳市", "深圳", "planned_city", "440000"),
    "石家庄": ("130100", "石家庄市", "石家庄", "city", "130000"),
    "邯郸": ("130400", "邯郸市", "邯郸", "city", "130000"),
    "太原": ("140100", "太原市", "太原", "city", "140000"),
    "太原市": ("140100", "太原市", "太原", "city", "140000"),
    "呼和浩特": ("150100", "呼和浩特市", "呼和浩特", "city", "150000"),
    "沈阳": ("210100", "沈阳市", "沈阳", "city", "210000"),
    "长春": ("220100", "长春市", "长春", "city", "220000"),
    "大庆": ("230600", "大庆市", "大庆", "city", "230000"),
    "南京": ("320100", "南京市", "南京", "city", "320000"),
    "无锡": ("320200", "无锡市", "无锡", "city", "320000"),
    "苏州": ("320500", "苏州市", "苏州", "city", "320000"),
    "镇江": ("321100", "镇江市", "镇江", "city", "320000"),
    "宿迁": ("321300", "宿迁市", "宿迁", "city", "320000"),
    "湖州": ("330500", "湖州市", "湖州", "city", "330000"),
    "绍兴": ("330600", "绍兴市", "绍兴", "city", "330000"),
    "衢州": ("330800", "衢州市", "衢州", "city", "330000"),
    "合肥": ("340100", "合肥市", "合肥", "city", "340000"),
    "蚌埠": ("340300", "蚌埠市", "蚌埠", "city", "340000"),
    "黄山": ("341000", "黄山市", "黄山", "city", "340000"),
    "宿州": ("341300", "宿州市", "宿州", "city", "340000"),
    "福州": ("350100", "福州市", "福州", "city", "350000"),
    "泉州": ("350500", "泉州市", "泉州", "city", "350000"),
    "赣州": ("360700", "赣州市", "赣州", "city", "360000"),
    "济南": ("370100", "济南市", "济南", "city", "370000"),
    "烟台": ("370600", "烟台市", "烟台", "city", "370000"),
    "日照": ("371100", "日照市", "日照", "city", "370000"),
    "郑州": ("410100", "郑州市", "郑州", "city", "410000"),
    "开封": ("410200", "开封市", "开封", "city", "410000"),
    "武汉": ("420100", "武汉市", "武汉", "city", "420000"),
    "宜昌": ("420500", "宜昌市", "宜昌", "city", "420000"),
    "株洲": ("430200", "株洲市", "株洲", "city", "430000"),
    "湘潭": ("430300", "湘潭市", "湘潭", "city", "430000"),
    "广州": ("440100", "广州市", "广州", "city", "440000"),
    "东莞": ("441900", "东莞市", "东莞", "city", "440000"),
    "江门": ("440700", "江门市", "江门", "city", "440000"),
    "南宁": ("450100", "南宁市", "南宁", "city", "450000"),
    "海口": ("460100", "海口市", "海口", "city", "460000"),
    "成都": ("510100", "成都市", "成都", "city", "510000"),
    "泸州": ("510500", "泸州市", "泸州", "city", "510000"),
    "遵义": ("520300", "遵义市", "遵义", "city", "520000"),
    "昆明": ("530100", "昆明市", "昆明", "city", "530000"),
    "拉萨": ("540100", "拉萨市", "拉萨", "city", "540000"),
    "咸阳": ("610400", "咸阳市", "咸阳", "city", "610000"),
    "兰州": ("620100", "兰州市", "兰州", "city", "620000"),
    "西宁": ("630100", "西宁市", "西宁", "city", "630000"),
    "银川": ("640100", "银川市", "银川", "city", "640000"),
    "乌鲁木齐": ("650100", "乌鲁木齐市", "乌鲁木齐", "city", "650000"),
}

CITY_SLUG = {
    "太原市": "taiyuan",
    "太原": "taiyuan",
    "南宁": "nanning",
    "南京": "nanjing",
    "郑州": "zhengzhou",
    "赣州": "ganzhou",
    "呼和浩特": "hohhot",
    "福州": "fuzhou",
    "衢州": "quzhou",
    "咸阳": "xianyang",
    "济南": "jinan",
    "东莞": "dongguan",
    "武汉": "wuhan",
    "重庆": "chongqing",
    "绍兴": "shaoxing",
    "湖州": "huzhou",
    "湘潭": "xiangtan",
    "蚌埠": "bengbu",
    "海口": "haikou",
    "黄山": "huangshan",
    "厦门": "xiamen",
    "泉州": "quanzhou",
    "日照": "rizhao",
    "宿迁": "suqian",
    "开封": "kaifeng",
    "银川": "yinchuan",
    "镇江": "zhenjiang",
    "沈阳": "shenyang",
    "宿州": "suzhou_ah",
    "江门": "jiangmen",
    "青岛": "qingdao",
}

DRAW_MODE = {
    "郑州": "hybrid",
    "江门": "hybrid",
    "湘潭": "hybrid",
    "武汉": "hybrid",
    "东莞": "hybrid",
    "青岛": "hybrid",
    "昆明": "scheduled",
    "西宁": "hybrid",
    "乌鲁木齐": "scheduled",
}

IDENTITY_NAME_PHONE = {"郑州", "湖州", "沈阳", "江门", "湘潭", "衢州", "镇江"}
IDENTITY_PHONE_ONLY = {"青岛"}
INVOICE_ONLY = {
    "太原",
    "太原市",
    "南宁",
    "南京",
    "赣州",
    "福州",
    "呼和浩特",
    "东莞",
    "咸阳",
    "海口",
    "开封",
    "宿迁",
    "厦门",
    "蚌埠",
    "银川",
    "黄山",
    "宿州",
}

SKIP_FILE_KEYWORDS = ("未通过", "作废")

INVOICE_KEYS = (
    "发票号码",
    "发票号",
    "中奖发票号码",
    "中奖税票号码",
    "增值税发票编号",
    "中奖发票",
    "发票代码",
)
PHONE_KEYS = ("手机号", "手机号码", "联系电话", "联系方式", "购方手机", "中奖人手机号", "会员手机号码")
NAME_KEYS = ("姓名", "中奖人姓名", "会员名称", "购买方名称", "购方名称", "消费者姓名", "购买方")
PRIZE_LEVEL_KEYS = ("奖项名称", "中奖奖项名称", "中奖等级", "获奖等级", "奖项", "中奖情况", "中奖结果", "轮次", "拟中奖类型")
PRIZE_AMOUNT_KEYS = ("奖项金额", "中奖金额", "金额", "奖金", "补贴金额", "拟中奖金额", "中奖奖金或特色奖品")


PENDING_PERIODS = [
    ("太原", "第19期每周", "taiyuan-2026-week19", "2026-06-23", "第19期每周约 6 月 23 日"),
    ("太原", "第10期双周", "taiyuan-2026-biweek10", "2026-07-01", "第10期双周约 7 月 1 日"),
    ("南宁", "第18期", "nanning-2026-issue18", "2026-06-19", "第18期约 6 月 19 日"),
    ("南宁", "第19期", "nanning-2026-issue19", "2026-06-26", "第19期约 6 月 26 日"),
    ("南京", "第4期", "nanjing-2026-issue04", "2026-06-20", "第4期约 6 月 20 日"),
    ("济南", "第5期", "jinan-2026-issue05", "2026-07-12", "第5期约 7 月 12 日"),
    ("郑州", "第11期", "zhengzhou-2026-issue11", "2026-06-30", "第11期约 6 月 30 日"),
    ("东莞", "第5期", "dongguan-2026-issue05", "2026-06-30", "5 月数据约 6 月中下旬公布"),
    ("武汉", "第5期", "wuhan-2026-issue05", "2026-07-17", "第5期约 7 月 17 日"),
    ("湖州", "第19周", "huzhou-2026-week19", "2026-06-20", "第19周约 6 月 20 日"),
    ("湖州", "第20周", "huzhou-2026-week20", "2026-06-27", "第20周约 6 月 27 日"),
    ("湖州", "第21周", "huzhou-2026-week21", "2026-07-04", "第21周约 7 月 4 日"),
    ("湖州", "第22周", "huzhou-2026-week22", "2026-07-11", "第22周约 7 月 11 日"),
    ("绍兴", "第4期", "shaoxing-2026-issue04", "2026-06-12", "第4~8期待继续整理"),
    ("绍兴", "第5期", "shaoxing-2026-issue05", "2026-06-30", "第4~8期待继续整理"),
    ("绍兴", "第6期", "shaoxing-2026-issue06", "2026-07-15", "第4~8期待继续整理"),
    ("绍兴", "第7期", "shaoxing-2026-issue07", "2026-07-31", "第4~8期待继续整理"),
    ("绍兴", "第8期", "shaoxing-2026-issue08", "2026-08-10", "第4~8期待继续整理"),
    ("衢州", "7月期", "quzhou-2026-issue07", "2026-07-08", "7 月期待整理"),
    ("日照", "第5期", "rizhao-2026-issue05", "2026-07-12", "第5期约 7 月 10~12 日"),
    ("厦门", "第5期", "xiamen-2026-issue05", "2026-07-20", "第5期约 7 月"),
]


def normalize_cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def normalize_invoice(value) -> str:
    text = re.sub(r"[^0-9A-Za-z]", "", normalize_cell(value)).upper()
    if not (8 <= len(text) <= 24):
        return ""
    if re.fullmatch(r"0+", text):
        return ""
    if looks_like_date(text):
        return ""
    return text


def looks_like_date(value: str) -> bool:
    if not re.fullmatch(r"\d{8}", value):
        return False
    year = int(value[:4])
    month = int(value[4:6])
    day = int(value[6:8])
    return 2000 <= year <= 2099 and 1 <= month <= 12 and 1 <= day <= 31


def split_invoice_values(value: str) -> list[str]:
    parts = re.split(r"[,，、;；\s]+", normalize_cell(value))
    out = []
    for part in parts:
        invoice = normalize_invoice(part)
        if invoice:
            out.append(invoice)
    return out


def phone_fragments(value: str) -> tuple[str, str]:
    digits = re.sub(r"\D", "", normalize_cell(value))
    if len(digits) < 7:
        return "", ""
    return digits[:3], digits[-4:]


def name_initial(value: str) -> str:
    text = normalize_cell(value)
    text = re.sub(r"[（(].*?[）)]", "", text)
    for char in text:
        if char and char not in "*＊ ":
            return char
    return ""


def parse_amount(*values: str) -> float:
    for value in values:
        text = normalize_cell(value).replace(",", "")
        if not text:
            continue
        matches = re.findall(r"(?<!\d)(\d+(?:\.\d+)?)\s*(?:元|圆|块|现金|$)", text)
        if matches:
            try:
                return float(matches[0])
            except ValueError:
                pass
        if re.fullmatch(r"\d+(?:\.\d+)?", text):
            return float(text)
    return 0.0


def compact_level(value: str, amount: float) -> str:
    text = normalize_cell(value)
    if text:
        return text[:80]
    if amount:
        return f"{amount:g}元"
    return "中奖记录"


def iter_sheet_rows(path: Path):
    suffix = path.suffix.lower()
    if suffix == ".xlsx":
        if openpyxl is None:
            raise RuntimeError(f"openpyxl unavailable: {OPENPYXL_ERROR}")
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        ws = wb[wb.sheetnames[0]]
        try:
            for row in ws.iter_rows(values_only=True):
                yield [normalize_cell(cell) for cell in row]
        finally:
            wb.close()
    elif suffix == ".xls":
        if xlrd is None:
            raise RuntimeError(f"xlrd unavailable: {XLRD_ERROR}")
        book = xlrd.open_workbook(str(path), on_demand=True)
        sh = book.sheet_by_index(0)
        try:
            for r in range(sh.nrows):
                yield [normalize_cell(sh.cell_value(r, c)) for c in range(sh.ncols)]
        finally:
            book.release_resources()


def find_header(rows: list[list[str]]) -> tuple[int, list[str]] | tuple[None, None]:
    best_index = None
    best_headers = None
    best_score = -1
    all_keys = INVOICE_KEYS + PHONE_KEYS + NAME_KEYS + PRIZE_LEVEL_KEYS + PRIZE_AMOUNT_KEYS
    for index, row in enumerate(rows[:30]):
        headers = [normalize_cell(cell) for cell in row]
        joined = "|".join(headers)
        score = sum(1 for key in all_keys if key in joined)
        score += 5 if any(key in joined for key in INVOICE_KEYS) else 0
        if score > best_score:
            best_index = index
            best_headers = headers
            best_score = score
    if best_index is None or best_score <= 0:
        return None, None
    return best_index, best_headers


def header_matches(header: str, keys: tuple[str, ...]) -> bool:
    return any(key in header for key in keys)


def invoice_columns(headers: list[str]) -> list[int]:
    cols = []
    for idx, header in enumerate(headers):
        if header_matches(header, INVOICE_KEYS):
            cols.append(idx)
    return cols


def nearest_column(headers: list[str], center: int, keys: tuple[str, ...], max_distance: int = 6) -> int | None:
    candidates = []
    for idx, header in enumerate(headers):
        if not header_matches(header, keys):
            continue
        distance = abs(idx - center)
        if distance <= max_distance:
            candidates.append((distance, idx))
    if not candidates:
        return None
    candidates.sort()
    return candidates[0][1]


def value_at(row: list[str], index: int | None) -> str:
    if index is None or index < 0 or index >= len(row):
        return ""
    return normalize_cell(row[index])


def city_key_from_dir(name: str) -> str:
    if name in CITY_META:
        return name
    clean = name.replace("市", "")
    return clean if clean in CITY_META else name


def slugify_file_part(text: str) -> str:
    parts = []
    if "每周" in text:
        parts.append("week")
    if "双周" in text:
        parts.append("biweek")
    if "特色" in text:
        parts.append("special")
    if "幸运消费者" in text:
        parts.append("lucky")
    if "全城探索家" in text:
        parts.append("explorer")
    if "寻味" in text:
        parts.append("food")
    if "特别奖" in text:
        parts.append("specialprize")
    if "汽车" in text:
        parts.append("car")
    if "促消费特别奖" in text:
        parts.append("promo")
    if not parts:
        parts.append("regular")
    return "-".join(dict.fromkeys(parts))


def extract_date(text: str) -> str:
    match = re.search(r"(20\d{2})[-年./](\d{1,2})(?:[-月./](\d{1,2}))?", text)
    if not match:
        return "未知"
    year, month, day = match.group(1), match.group(2), match.group(3)
    if not day:
        return f"{year}-{int(month):02d}"
    return f"{year}-{int(month):02d}-{int(day):02d}"


def infer_invoice_range(city_key: str, text: str, draw_date: str, descriptor: str = "") -> tuple[str, str]:
    explicit = infer_range_from_text(text)
    if explicit:
        return explicit

    parsed = parse_draw_date(draw_date)
    if not parsed:
        return "未知", "未知"

    if is_weekly_period(city_key, descriptor, text):
        start = parsed - timedelta(days=6)
        return start.isoformat(), parsed.isoformat()

    if is_half_month_period(city_key, descriptor, text):
        return half_month_range(parsed)

    if len(draw_date) == 7:
        year, month = [int(part) for part in draw_date.split("-")]
        return previous_month_range(date(year, month, 1))

    return previous_month_range(parsed)


def infer_range_from_text(text: str) -> tuple[str, str] | None:
    compact = re.sub(r"\s+", "", text or "")
    if not compact:
        return None

    full = re.search(r"(20\d{2})[-年./](\d{1,2})[-月./](\d{1,2})日?[~至到—-]+(20\d{2})[-年./](\d{1,2})[-月./](\d{1,2})日?", compact)
    if full:
        start = make_date(full.group(1), full.group(2), full.group(3))
        end = make_date(full.group(4), full.group(5), full.group(6))
        if start and end:
            return start, end

    cross_month = re.search(r"(?:20\d{2}年)?(\d{1,2})月(\d{1,2})日?[~至到—-]+(\d{1,2})月(\d{1,2})日", compact)
    if cross_month:
        start = make_date("2026", cross_month.group(1), cross_month.group(2))
        end = make_date("2026", cross_month.group(3), cross_month.group(4))
        if start and end:
            return start, end

    same_month = re.search(r"(?:20\d{2}年)?(\d{1,2})月(\d{1,2})日?[~至到—-]+(\d{1,2})日", compact)
    if same_month:
        start = make_date("2026", same_month.group(1), same_month.group(2))
        end = make_date("2026", same_month.group(1), same_month.group(3))
        if start and end:
            return start, end

    month_data = re.search(r"(\d{1,2})月数据", compact)
    if month_data:
        return month_range(2026, int(month_data.group(1)))

    half = re.search(r"(\d{1,2})月(上半月|下半月)", compact)
    if half:
        year = 2026
        month = int(half.group(1))
        if half.group(2) == "上半月":
            return f"{year}-{month:02d}-01", f"{year}-{month:02d}-15"
        return f"{year}-{month:02d}-16", f"{year}-{month:02d}-{calendar.monthrange(year, month)[1]:02d}"

    return None


def make_date(year: str, month: str, day: str) -> str | None:
    try:
        return date(int(year), int(month), int(day)).isoformat()
    except ValueError:
        return None


def parse_draw_date(value: str) -> date | None:
    if not value or value == "未知":
        return None
    parts = value.split("-")
    try:
        if len(parts) == 2:
            return date(int(parts[0]), int(parts[1]), 1)
        if len(parts) == 3:
            return date(int(parts[0]), int(parts[1]), int(parts[2]))
    except ValueError:
        return None
    return None


def month_range(year: int, month: int) -> tuple[str, str]:
    last_day = calendar.monthrange(year, month)[1]
    return f"{year}-{month:02d}-01", f"{year}-{month:02d}-{last_day:02d}"


def previous_month_range(draw: date) -> tuple[str, str]:
    year = draw.year
    month = draw.month - 1
    if month == 0:
        year -= 1
        month = 12
    return month_range(year, month)


def half_month_range(draw: date) -> tuple[str, str]:
    if draw.day <= 10:
        year = draw.year
        month = draw.month - 1
        if month == 0:
            year -= 1
            month = 12
        last_day = calendar.monthrange(year, month)[1]
        return f"{year}-{month:02d}-16", f"{year}-{month:02d}-{last_day:02d}"
    if draw.day <= 20:
        return f"{draw.year}-{draw.month:02d}-01", f"{draw.year}-{draw.month:02d}-15"
    return f"{draw.year}-{draw.month:02d}-16", f"{draw.year}-{draw.month:02d}-{calendar.monthrange(draw.year, draw.month)[1]:02d}"


def is_weekly_period(city_key: str, descriptor: str, text: str) -> bool:
    joined = f"{descriptor} {text}"
    return city_key in {"南宁", "湖州"} or "week" in descriptor or "每周" in joined or re.search(r"第\s*\d+\s*周", joined)


def is_half_month_period(city_key: str, descriptor: str, text: str) -> bool:
    joined = f"{descriptor} {text}"
    return (
        city_key in {"郑州", "绍兴", "开封", "沈阳", "银川"}
        or "biweek" in descriptor
        or "双周" in joined
        or "半月" in joined
    )


def derive_period(city_key: str, filename: str) -> dict:
    slug = CITY_SLUG.get(city_key, city_key)
    date_text = extract_date(filename)
    issue = re.search(r"第\s*(\d+)\s*期", filename)
    week = re.search(r"第\s*(\d+)\s*周", filename)
    descriptor = slugify_file_part(filename)

    if city_key == "南京":
        descriptor = "regular"
    if city_key == "南宁" and "复核" in filename:
        descriptor = "regular"
    if city_key == "呼和浩特":
        descriptor = "regular"

    if week:
        index = int(week.group(1))
        period = f"{slug}-2026-week{index:02d}-{descriptor}"
        name = f"第{index}周"
    elif issue:
        index = int(issue.group(1))
        suffix = "" if descriptor == "regular" else f"-{descriptor}"
        period = f"{slug}-2026-issue{index:02d}{suffix}"
        name = f"第{index}期"
    elif date_text != "未知":
        normalized = date_text.replace("-", "")
        suffix = "" if descriptor == "regular" else f"-{descriptor}"
        period = f"{slug}-{normalized}{suffix}"
        name = date_text
        index = 0
    else:
        safe = re.sub(r"[^A-Za-z0-9]+", "-", filename).strip("-").lower()[:28] or "period"
        period = f"{slug}-{safe}"
        name = filename.rsplit(".", 1)[0][:40]
        index = 0
    invoice_date_from, invoice_date_to = infer_invoice_range(city_key, filename, date_text, descriptor)

    return {
        "period": period,
        "period_name": f"{name}{period_name_suffix(descriptor)}",
        "period_index": index if "index" in locals() else 0,
        "draw_date": date_text,
        "invoice_date_from": invoice_date_from,
        "invoice_date_to": invoice_date_to,
        "source_url": "",
    }


def period_name_suffix(descriptor: str) -> str:
    labels = {
        "week": "每周",
        "biweek": "双周",
        "special": "特色",
        "lucky": "幸运消费者",
        "explorer": "全城探索家",
        "food": "寻味",
        "specialprize": "特别奖",
        "car": "汽车专项",
        "promo": "促消费特别奖",
        "regular": "",
    }
    label = labels.get(descriptor, "")
    return f" {label}" if label else ""


def should_use_identity(city_key: str, period: dict, phone_prefix: str, phone_suffix: str, initial: str) -> tuple[bool, bool]:
    if city_key in IDENTITY_PHONE_ONLY:
        return bool(phone_prefix and phone_suffix), False
    if city_key not in IDENTITY_NAME_PHONE:
        return False, False
    if city_key == "衢州":
        # User classification: 衢州第1~5期仍按发票号码查询，仅第6期使用
        # 购方名称 + 手机号片段。当前整理文件中第6期对应 2026-06-08。
        return bool(period.get("draw_date") == "2026-06-08" and phone_prefix and phone_suffix and initial), True
    return bool(phone_prefix and phone_suffix and initial), True


def invoice_shard(invoice: str) -> str:
    return normalize_invoice(invoice)[-3:] or "UNK"


def identity_shard(prefix: str, suffix: str) -> str:
    return suffix[-3:] if suffix else "UNK"


def add_shard_record(shards: dict, region_code: str, period: str, match_type: str, shard_key: str, item: list):
    key = (region_code, period, match_type, shard_key)
    shards[key].append(item)


def parse_file(path: Path, city_key: str, shards: dict, periods: dict, report: dict):
    if any(keyword in path.name for keyword in SKIP_FILE_KEYWORDS):
        report["skipped_files"].append(str(path))
        return

    period = derive_period(city_key, path.name)
    code, region_name, *_ = CITY_META[city_key]
    period_key = (code, period["period"])
    period_doc = periods.setdefault(
        period_key,
        {
            "region_code": code,
            "region_name": region_name,
            "period": period["period"],
            "period_name": f"{region_name}{period['period_name']}",
            "period_year": 2026,
            "period_index": period["period_index"],
            "draw_date": period["draw_date"],
            "invoice_date_from": period["invoice_date_from"],
            "invoice_date_to": period["invoice_date_to"],
            "status": "imported",
            "result_count": 0,
            "identity_result_count": 0,
            "query_method": "invoice",
            "requires_phone_fragment": False,
            "requires_name_initial": False,
            "draw_mode": DRAW_MODE.get(city_key, "scheduled"),
            "source_url": "",
            "source_file": path.name,
            "import_batch_id": "scheduled-2026-06-20",
        },
    )

    iterator = iter_sheet_rows(path)
    prefix_rows = []
    for _ in range(35):
        try:
            prefix_rows.append(next(iterator))
        except StopIteration:
            break
    header_index, headers = find_header(prefix_rows)
    if headers is None:
        report["errors"].append({"file": str(path), "error": "未识别表头"})
        return
    prefix_text = "|".join("|".join(row) for row in prefix_rows[: header_index + 2])
    if ("未通过" in prefix_text or "作废" in prefix_text) and "奖金发放" not in prefix_text:
        report["skipped_files"].append(str(path))
        return

    inv_cols = invoice_columns(headers)
    if not inv_cols:
        report["errors"].append({"file": str(path), "error": "未识别发票号码列", "headers": headers[:12]})
        return

    data_rows = prefix_rows[header_index + 1 :]
    blank_streak = 0
    parsed_rows = 0

    for row in data_rows:
        blank_streak, parsed_rows = parse_row(
            row, headers, inv_cols, city_key, code, region_name, path.name, period_doc, shards, blank_streak, parsed_rows
        )

    for row in iterator:
        blank_streak, parsed_rows = parse_row(
            row, headers, inv_cols, city_key, code, region_name, path.name, period_doc, shards, blank_streak, parsed_rows
        )
        if blank_streak > 300:
            break

    report["files"].append({"city": city_key, "file": path.name, "records": parsed_rows})


def parse_row(
    row: list[str],
    headers: list[str],
    inv_cols: list[int],
    city_key: str,
    region_code: str,
    region_name: str,
    source_file: str,
    period_doc: dict,
    shards: dict,
    blank_streak: int,
    parsed_rows: int,
) -> tuple[int, int]:
    row_hits = 0
    for inv_col in inv_cols:
        invoices = split_invoice_values(value_at(row, inv_col))
        if not invoices:
            continue

        phone_col = nearest_column(headers, inv_col, PHONE_KEYS)
        name_col = nearest_column(headers, inv_col, NAME_KEYS)
        level_col = nearest_column(headers, inv_col, PRIZE_LEVEL_KEYS)
        amount_col = nearest_column(headers, inv_col, PRIZE_AMOUNT_KEYS)

        phone_prefix, phone_suffix = phone_fragments(value_at(row, phone_col))
        initial = name_initial(value_at(row, name_col))
        amount = parse_amount(value_at(row, amount_col), value_at(row, level_col), source_file)
        level = compact_level(value_at(row, level_col), amount)
        non_cash = "" if amount else value_at(row, amount_col) or value_at(row, level_col)
        use_identity, require_name = should_use_identity(city_key, period_doc, phone_prefix, phone_suffix, initial)

        if use_identity:
            period_doc["query_method"] = "identity"
            period_doc["requires_phone_fragment"] = True
            period_doc["requires_name_initial"] = require_name
            period_doc["identity_result_count"] += 1
            add_shard_record(
                shards,
                region_code,
                period_doc["period"],
                "identity",
                identity_shard(phone_prefix, phone_suffix),
                [phone_prefix, phone_suffix, initial if require_name else "", level, amount, non_cash],
            )
        else:
            for invoice in invoices:
                add_shard_record(
                    shards,
                    region_code,
                    period_doc["period"],
                    "invoice",
                    invoice_shard(invoice),
                    [invoice, level, amount, non_cash],
                )
                period_doc["result_count"] += 1
                row_hits += 1
                parsed_rows += 1
            continue

        # Identity-query periods count the winner once per source row. We still keep one invoice
        # number in result_count only for display statistics; the searchable key is the identity hash.
        period_doc["result_count"] += 1
        row_hits += 1
        parsed_rows += 1

    if row_hits:
        return 0, parsed_rows
    return blank_streak + 1, parsed_rows


def build_regions(cities: set[str]) -> list[dict]:
    rows = []
    now = "2026-06-20T00:00:00+08:00"
    for city in sorted(cities, key=lambda name: CITY_META[name][0]):
        code, region_name, short_name, level, parent_code = CITY_META[city]
        rows.append(
            {
                "_id": f"region_{code}",
                "region_code": code,
                "region_name": region_name,
                "short_name": short_name,
                "level": level,
                "parent_code": parent_code or None,
                "tax_authority_name": f"国家税务总局{region_name}税务局",
                "official_site_url": "",
                "search_keywords": ["有奖发票", "发票开奖", "中奖发票"],
                "sort_order": 1000 + len(rows),
                "is_mainland": True,
                "enabled": True,
                "created_at": now,
                "updated_at": now,
            }
        )
    return rows


def build_rules(cities: set[str], periods: dict) -> list[dict]:
    identity_by_code = defaultdict(lambda: [False, False])
    for period in periods.values():
        code = period["region_code"]
        if period.get("query_method") == "identity":
            identity_by_code[code][0] = True
            identity_by_code[code][1] = identity_by_code[code][1] or bool(period.get("requires_name_initial"))

    rows = []
    for city in sorted(cities, key=lambda name: CITY_META[name][0]):
        code, region_name, *_ = CITY_META[city]
        has_identity, requires_name = identity_by_code[code]
        rows.append(
            {
                "region_code": code,
                "region_name": region_name,
                "program_status": "active",
                "enabled": True,
                "draw_mode": DRAW_MODE.get(city, "scheduled"),
                "period_type": "custom",
                "draw_cycle": "按已整理期次展示",
                "period_rule": "未选择期次时默认使用最近整理期次；待开奖期次仅展示日期提醒。",
                "rule_summary": f"{region_name}已导入人工整理的有奖发票惠民活动期次与中奖名单，查询结果仅供参考。",
                "special_match_enabled": has_identity,
                "requires_phone_fragment": has_identity,
                "requires_name_initial": requires_name,
                "phone_prefix_length": 3,
                "phone_suffix_length": 4,
                "identity_fragment_usage_note": "仅填写手机号前三位、后四位和姓名首字，不填写完整手机号或完整姓名。",
                "claim_deadline_days": 60,
                "claim_method": "请以当地公开活动公告要求为准。",
                "claim_materials": [],
                "data_source_type": "manual",
                "auto_update_enabled": False,
                "program_name": "有奖发票惠民活动",
                "official_source_name": "各地公开活动公告人工整理",
                "official_source_url": "",
                "updated_at": "2026-06-20T00:00:00+08:00",
            }
        )
    return rows


def append_pending_periods(periods: dict, cities: set[str]):
    for city, name, period_id, draw_date, note in PENDING_PERIODS:
        if city not in CITY_META:
            continue
        cities.add(city)
        code, region_name, *_ = CITY_META[city]
        pending_identity = city in IDENTITY_NAME_PHONE and city != "衢州"
        invoice_date_from, invoice_date_to = infer_invoice_range(city, f"{name} {note}", draw_date, slugify_file_part(name))
        periods[(code, period_id)] = {
            "region_code": code,
            "region_name": region_name,
            "period": period_id,
            "period_name": f"{region_name}{name}",
            "period_year": 2026,
            "period_index": 0,
            "draw_date": draw_date,
            "invoice_date_from": invoice_date_from,
            "invoice_date_to": invoice_date_to,
            "status": "pending",
            "result_count": 0,
            "identity_result_count": 0,
            "query_method": "identity" if pending_identity else "invoice",
            "requires_phone_fragment": pending_identity,
            "requires_name_initial": pending_identity,
            "draw_mode": DRAW_MODE.get(city, "scheduled"),
            "source_url": "",
            "source_file": "有奖发票进度总览.txt",
            "status_note": note,
            "import_batch_id": "scheduled-2026-06-20",
        }


def period_sort_key(period: dict):
    draw = period.get("draw_date") or ""
    return (draw == "未知", draw, period.get("period", ""))


def shard_docs_from_map(shards: dict) -> list[list]:
    docs = []
    for (region_code, period, match_type, shard_key), items in sorted(shards.items()):
        docs.append([region_code, period, match_type, shard_key, items])
    return docs


def write_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def copy_seed_to_cloud(seed_name: str):
    src = PROJECT_ROOT / "seeds" / seed_name
    dst = PROJECT_ROOT / "cloudfunctions" / "adminSeedDatabase" / "seeds" / seed_name
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def write_chunked_shards(docs: list[list], chunk_size: int, copy_chunks_to_cloudfunction: bool = False):
    root_seed_dir = PROJECT_ROOT / "seeds" / "scheduled_result_shard_chunks"
    cloud_seed_dir = PROJECT_ROOT / "cloudfunctions" / "adminSeedDatabase" / "seeds" / "scheduled_result_shard_chunks"
    if root_seed_dir.exists():
        shutil.rmtree(root_seed_dir)
    root_seed_dir.mkdir(parents=True, exist_ok=True)
    if cloud_seed_dir.exists() and not copy_chunks_to_cloudfunction:
        shutil.rmtree(cloud_seed_dir)
    if copy_chunks_to_cloudfunction:
        cloud_seed_dir.mkdir(parents=True, exist_ok=True)

    chunks = []
    for index in range(0, len(docs), chunk_size):
        chunk = docs[index : index + chunk_size]
        name = f"chunk_{len(chunks):04d}.json"
        write_json(root_seed_dir / name, chunk)
        if copy_chunks_to_cloudfunction:
            shutil.copy2(root_seed_dir / name, cloud_seed_dir / name)
        chunks.append({"file": name, "offset": index, "count": len(chunk)})

    manifest = {
        "generated_at": "2026-06-20",
        "shard_strategy": "invoice:last3;identity:phone_suffix4:last3",
        "total": len(docs),
        "chunk_size": chunk_size,
        "chunks": chunks,
    }
    write_json(PROJECT_ROOT / "seeds" / "scheduled_result_shard_manifest.seed.json", manifest)
    copy_seed_to_cloud("scheduled_result_shard_manifest.seed.json")


def build_page_fallback(periods: dict, rules: list[dict]):
    rule_map = {item["region_code"]: item for item in rules}
    upcoming = []
    drawn_by_region = {}
    periods_by_region = defaultdict(list)
    today = date(2026, 6, 20).isoformat()

    for period in periods.values():
        item = {
            "region_code": period["region_code"],
            "region_name": period["region_name"],
            "short_name": period["region_name"].replace("市", ""),
            "draw_mode": period.get("draw_mode", "scheduled"),
            "draw_mode_text": "即时 + 定期" if period.get("draw_mode") == "hybrid" else "定期",
            "query_method": period.get("query_method", "invoice"),
            "requires_phone_fragment": bool(period.get("requires_phone_fragment")),
            "requires_name_initial": bool(period.get("requires_name_initial")),
            "phone_prefix_length": 3,
            "phone_suffix_length": 4,
            "period": period["period"],
            "period_name": period["period_name"],
            "date_from": period.get("invoice_date_from", "未知"),
            "date_to": period.get("invoice_date_to", "未知"),
            "draw_date": period.get("draw_date", "未知"),
            "date_range_text": f"{period.get('invoice_date_from', '未知')} 至 {period.get('invoice_date_to', '未知')}",
            "status": period.get("status", ""),
            "status_text": "已开奖" if period.get("status") == "imported" else "即将开奖",
            "result_count": period.get("result_count", 0),
        }
        periods_by_region[period["region_code"]].append(item)
        if period.get("status") == "pending":
            upcoming.append(item)
        elif period.get("status") == "imported":
            current = drawn_by_region.get(period["region_code"])
            if not current or (item["draw_date"] or "") > (current["draw_date"] or ""):
                drawn_by_region[period["region_code"]] = item

    for region_code, items in periods_by_region.items():
        items.sort(key=lambda x: x.get("draw_date") or "", reverse=True)

    payload = {
        "total_count": len({item["region_code"] for item in list(drawn_by_region.values()) + upcoming}),
        "upcoming_count": len(upcoming),
        "drawn_count": len(drawn_by_region),
        "remaining_period_count": len(upcoming),
        "drawn_period_count": sum(1 for p in periods.values() if p.get("status") == "imported"),
        "upcoming": sorted(upcoming, key=lambda x: x.get("draw_date") or today)[:80],
        "drawn": sorted(drawn_by_region.values(), key=lambda x: x.get("draw_date") or "", reverse=True)[:80],
    }
    local_periods = {code: items[:80] for code, items in periods_by_region.items()}
    js = (
        "const SCHEDULED_FALLBACK = "
        + json.dumps(payload, ensure_ascii=False, indent=2)
        + ";\n\nconst LOCAL_PERIODS_BY_REGION = "
        + json.dumps(local_periods, ensure_ascii=False, indent=2)
        + ";\n\nmodule.exports = { SCHEDULED_FALLBACK, LOCAL_PERIODS_BY_REGION };\n"
    )
    path = PROJECT_ROOT / "pages" / "index" / "scheduledData.generated.js"
    path.write_text(js, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE_ROOT)
    parser.add_argument("--chunk-size", type=int, default=50)
    parser.add_argument("--metadata-only", action="store_true")
    parser.add_argument("--copy-chunks-to-cloudfunction", action="store_true")
    args = parser.parse_args()

    source_root = args.source
    if not source_root.exists():
        raise SystemExit(f"source directory not found: {source_root}")

    cities: set[str] = set()
    periods: dict = {}
    shards: dict = defaultdict(list)
    report = {"files": [], "errors": [], "skipped_files": []}

    for city_dir in sorted([p for p in source_root.iterdir() if p.is_dir()], key=lambda p: p.name):
        city_key = city_key_from_dir(city_dir.name)
        if city_key not in CITY_META:
            continue
        files = [p for p in sorted(city_dir.iterdir(), key=lambda p: p.name) if p.suffix.lower() in (".xlsx", ".xls")]
        if not files:
            cities.add(city_key)
            continue
        cities.add(city_key)
        for file_path in files:
            parse_file(file_path, city_key, shards, periods, report)

    append_pending_periods(periods, cities)
    regions = build_regions(cities)
    rules = build_rules(cities, periods)
    period_list = sorted(periods.values(), key=period_sort_key, reverse=True)
    shard_docs = shard_docs_from_map(shards)

    write_json(PROJECT_ROOT / "seeds" / "scheduled_regions.seed.json", regions)
    write_json(PROJECT_ROOT / "seeds" / "scheduled_rules.seed.json", rules)
    write_json(PROJECT_ROOT / "seeds" / "scheduled_periods.seed.json", period_list)
    for seed_name in ("scheduled_regions.seed.json", "scheduled_rules.seed.json", "scheduled_periods.seed.json"):
        copy_seed_to_cloud(seed_name)

    if not args.metadata_only:
        write_chunked_shards(
            shard_docs,
            max(1, args.chunk_size),
            copy_chunks_to_cloudfunction=bool(args.copy_chunks_to_cloudfunction),
        )

    build_page_fallback(periods, rules)

    summary = {
        "cities": len(cities),
        "periods": len(period_list),
        "shard_docs": len(shard_docs),
        "records": sum(int(period.get("result_count", 0)) for period in period_list),
        "identity_records": sum(int(period.get("identity_result_count", 0)) for period in period_list),
        "files": len(report["files"]),
        "skipped_files": len(report["skipped_files"]),
        "errors": report["errors"],
    }
    write_json(PROJECT_ROOT / "seeds" / "scheduled_import_report.json", {"summary": summary, **report})
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
