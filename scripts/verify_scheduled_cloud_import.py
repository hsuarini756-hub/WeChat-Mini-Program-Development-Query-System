from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
TMP_DIR = PROJECT_ROOT / ".tmp_scheduled_import"
REPORT_PATH = PROJECT_ROOT / "seeds" / "scheduled_import_report.json"


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def parse_args():
    parser = argparse.ArgumentParser(description="Verify scheduled lottery cloud import through CloudBase CLI.")
    parser.add_argument("--env-id", required=True, help="CloudBase environment ID.")
    parser.add_argument("--setup-token", required=True, help="SETUP_TOKEN configured on adminHealthCheck/adminSeedDatabase.")
    parser.add_argument("--cloudbase-bin", default="cloudbase", help="CloudBase CLI command name.")
    return parser.parse_args()


def invoke_cloud_function(args, name: str, payload: dict):
    payload_path = TMP_DIR / f"verify_{name}.json"
    write_json(payload_path, payload)
    command = [
        "npx",
        "-y",
        "--package",
        "@cloudbase/cli",
        args.cloudbase_bin,
        "-e",
        args.env_id,
        "fn",
        "invoke",
        name,
        "-d",
        f"@{payload_path}",
        "--json",
    ]
    result = subprocess.run(command, cwd=str(PROJECT_ROOT), text=True, capture_output=True)
    if result.returncode != 0:
        if result.stdout.strip():
            print(result.stdout.strip())
        if result.stderr.strip():
            print(result.stderr.strip())
        raise SystemExit(f"Cloud function {name} invocation failed. Please confirm CloudBase CLI login and env id.")
    return extract_json(result.stdout)


def extract_json(text: str):
    raw = (text or "").strip()
    if not raw:
        raise SystemExit("CloudBase CLI returned empty output.")
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        pass
    start = raw.find("{")
    end = raw.rfind("}")
    if start < 0 or end <= start:
        raise SystemExit(f"Cannot parse CloudBase CLI JSON output:\n{raw[-1200:]}")
    try:
        return json.loads(raw[start : end + 1])
    except json.JSONDecodeError as exc:
        raise SystemExit(f"Cannot parse CloudBase CLI JSON output: {exc}\n{raw[-1200:]}")


def require(condition: bool, message: str, failures: list[str]):
    if condition:
        print(f"OK  {message}")
    else:
        print(f"FAIL {message}")
        failures.append(message)


def period_map(payload):
    items = ((payload or {}).get("data") or {}).get("list") or []
    return {item.get("period"): item for item in items}


def verify_period_modes(args, failures: list[str]):
    zhengzhou = period_map(invoke_cloud_function(args, "getRegionPeriods", {"region_code": "410100"}))
    require(
        bool(zhengzhou) and all(item.get("query_method") == "identity" for item in zhengzhou.values()),
        "Zhengzhou periods use phone fragment + name initial query",
        failures,
    )

    qingdao = period_map(invoke_cloud_function(args, "getRegionPeriods", {"region_code": "370200"}))
    require(
        bool(qingdao)
        and all(item.get("query_method") == "identity" for item in qingdao.values())
        and all(item.get("requires_name_initial") is False for item in qingdao.values()),
        "Qingdao periods use phone fragment query without name initial",
        failures,
    )

    quzhou = period_map(invoke_cloud_function(args, "getRegionPeriods", {"region_code": "330800"}))
    quzhou_issue6 = quzhou.get("quzhou-20260608")
    require(
        bool(quzhou_issue6)
        and quzhou_issue6.get("query_method") == "identity"
        and quzhou_issue6.get("requires_name_initial") is True,
        "Quzhou 2026-06-08 uses phone fragment + name initial query",
        failures,
    )
    require(
        bool(quzhou)
        and all(item.get("query_method") == "invoice" for key, item in quzhou.items() if key != "quzhou-20260608"),
        "Other Quzhou periods remain invoice-number query",
        failures,
    )

    nanning = period_map(invoke_cloud_function(args, "getRegionPeriods", {"region_code": "450100"}))
    require(
        bool(nanning) and all(item.get("query_method") == "invoice" for item in nanning.values()),
        "Nanning periods remain invoice-number query",
        failures,
    )


def main():
    args = parse_args()
    report = read_json(REPORT_PATH)
    expected = report["summary"]
    failures: list[str] = []

    health = invoke_cloud_function(
        args,
        "adminHealthCheck",
        {
            "setup_token": args.setup_token,
            "scheduled_required": True,
        },
    )
    health_data = health.get("data") or {}
    counts = health_data.get("counts") or {}
    checks = health_data.get("checks") or {}

    require(health.get("errcode") == "OK", "adminHealthCheck returns OK with scheduled_required=true", failures)
    require(counts.get("lottery_periods", 0) >= expected["periods"], f"cloud lottery_periods >= {expected['periods']}", failures)
    require(counts.get("lottery_result_shards", 0) >= expected["shard_docs"], f"cloud lottery_result_shards >= {expected['shard_docs']}", failures)
    require(checks.get("scheduled_period_count_ok") is True, "scheduled period count check is true", failures)
    require(checks.get("scheduled_shard_count_ok") is True, "scheduled shard count check is true", failures)

    scheduled = invoke_cloud_function(args, "getScheduledCities", {"limit": 30})
    scheduled_data = scheduled.get("data") or {}
    require(scheduled.get("errcode") == "OK", "getScheduledCities returns OK", failures)
    require(scheduled_data.get("total_count", 0) >= 31, "scheduled city block covers organized cities", failures)
    require(scheduled_data.get("remaining_period_count", 0) >= 21, "upcoming block includes progress overview periods", failures)
    require(scheduled_data.get("drawn_period_count", 0) >= 118, "drawn block includes imported periods", failures)
    require(bool(scheduled_data.get("upcoming")), "upcoming city list is not empty", failures)
    require(bool(scheduled_data.get("drawn")), "drawn city list is not empty", failures)

    verify_period_modes(args, failures)

    if failures:
        print("\nVerification failed:")
        for item in failures:
            print(f"- {item}")
        hints = health_data.get("deploy_hints") or []
        if hints:
            print("\nCloud health hints:")
            for hint in hints:
                print(f"- {hint}")
        raise SystemExit(1)

    print("\nScheduled cloud import verification passed.")


if __name__ == "__main__":
    main()
