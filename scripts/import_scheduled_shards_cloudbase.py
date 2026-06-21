from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MANIFEST = PROJECT_ROOT / "seeds" / "scheduled_result_shard_manifest.seed.json"
DEFAULT_CHUNK_DIR = PROJECT_ROOT / "seeds" / "scheduled_result_shard_chunks"
TMP_DIR = PROJECT_ROOT / ".tmp_scheduled_import"


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def parse_args():
    parser = argparse.ArgumentParser(description="Import scheduled lottery result shards through CloudBase CLI.")
    parser.add_argument("--env-id", required=True, help="CloudBase environment ID.")
    parser.add_argument("--setup-token", required=True, help="SETUP_TOKEN configured on adminSeedDatabase.")
    parser.add_argument("--function-name", default="adminSeedDatabase", help="Target cloud function name.")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--chunk-dir", type=Path, default=DEFAULT_CHUNK_DIR)
    parser.add_argument("--start-offset", type=int, default=0, help="Resume from manifest offset.")
    parser.add_argument("--end-offset", type=int, default=0, help="Stop before this manifest offset; 0 means no upper bound.")
    parser.add_argument("--max-docs", type=int, default=0, help="Import at most N shard docs from start-offset; 0 means no limit.")
    parser.add_argument("--max-chunks", type=int, default=0, help="Import at most N chunks; 0 means all remaining.")
    parser.add_argument("--docs-per-call", type=int, default=5, help="Shard docs per cloud function invocation. Use 1 if the cloud function still times out.")
    parser.add_argument("--sleep", type=float, default=0.2, help="Seconds to wait between calls.")
    parser.add_argument("--npx", default="", help="Path to npx.cmd. Auto-detected when omitted.")
    parser.add_argument("--quiet", action="store_true", help="Suppress successful CloudBase response bodies.")
    parser.add_argument("--progress-every", type=int, default=50, help="Print one progress line every N successful calls when --quiet is used.")
    parser.add_argument("--dry-run", action="store_true", help="Only print planned calls.")
    return parser.parse_args()


def main():
    args = parse_args()
    if not args.manifest.exists():
        raise SystemExit(f"manifest not found: {args.manifest}")
    if not args.chunk_dir.exists():
        raise SystemExit(f"chunk dir not found: {args.chunk_dir}")

    manifest = read_json(args.manifest)
    chunks = manifest.get("chunks") or []
    total = int(manifest.get("total") or 0)
    docs_per_call = max(1, int(args.docs_per_call or 1))
    end_offset = compute_end_offset(args, total)
    selected = [
        chunk for chunk in chunks
        if int(chunk.get("offset") or 0) + int(chunk.get("count") or 0) > args.start_offset
        and int(chunk.get("offset") or 0) < end_offset
    ]
    if args.max_chunks > 0:
        selected = selected[: args.max_chunks]

    print(f"total shard docs: {total}")
    print(f"selected chunks: {len(selected)}")
    print(f"start offset: {args.start_offset}")
    print(f"end offset: {end_offset}")
    print(f"docs per call: {docs_per_call}")
    args.npx = resolve_npx(args.npx)
    print(f"npx command: {args.npx}")
    if args.dry_run:
        shown = 0
        total_calls = 0
        for chunk in selected:
            for absolute_offset, batch in chunk_batches(args, chunk, docs_per_call, end_offset):
                total_calls += 1
                if shown < 10:
                    print(f"DRY {chunk['file']} offset={absolute_offset} count={len(batch)}")
                    shown += 1
        if total_calls > shown:
            print(f"... {total_calls - shown} more calls")
        return

    total_calls = count_calls(selected, args.start_offset, end_offset, docs_per_call)
    call_index = 0
    for chunk in selected:
        for absolute_offset, batch in chunk_batches(args, chunk, docs_per_call, end_offset):
            call_index += 1
            invoke_batch(args, chunk, absolute_offset, batch, call_index, total_calls)

    print("done")


def compute_end_offset(args, total: int) -> int:
    start_offset = max(0, int(args.start_offset or 0))
    end_offset = int(args.end_offset or 0)
    if args.max_docs and int(args.max_docs) > 0:
        max_end = start_offset + int(args.max_docs)
        end_offset = min(end_offset, max_end) if end_offset > 0 else max_end
    if end_offset <= 0:
        end_offset = total
    return max(start_offset, min(total, end_offset))


def count_calls(chunks, start_offset: int, end_offset: int, docs_per_call: int) -> int:
    total_calls = 0
    for chunk in chunks:
        chunk_offset = int(chunk.get("offset") or 0)
        chunk_count = int(chunk.get("count") or 0)
        chunk_end = min(chunk_offset + chunk_count, end_offset)
        start_index = max(0, int(start_offset or 0) - chunk_offset)
        remaining = max(0, chunk_end - chunk_offset - start_index)
        if remaining:
            total_calls += (remaining + docs_per_call - 1) // docs_per_call
    return total_calls


def invoke_batch(args, chunk, absolute_offset: int, batch, call_index: int, total_calls: int):
    payload = build_payload(args.setup_token, batch, absolute_offset)
    payload_path = TMP_DIR / f"payload_{absolute_offset:06d}_{chunk['file']}"
    write_json(payload_path, payload)
    command = [
        args.npx,
        "-y",
        "--package",
        "@cloudbase/cli",
        "cloudbase",
        "-e",
        args.env_id,
        "fn",
        "invoke",
        args.function_name,
        "-d",
        f"@{payload_path}",
        "--json",
    ]
    progress_line = f"[{call_index}/{total_calls}] offset={absolute_offset} count={len(batch)} file={chunk['file']}"
    if should_print_progress(args, call_index, total_calls):
        print(progress_line)
    result = subprocess.run(
        command,
        cwd=str(PROJECT_ROOT),
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True
    )
    if result.returncode == 0 and args.quiet:
        pass
    elif result.stdout:
        print(result.stdout.strip()[-1200:])
    if result.returncode != 0:
        if args.quiet:
            print(progress_line, file=sys.stderr)
            if result.stdout:
                print(result.stdout.strip()[-1200:], file=sys.stderr)
        if result.stderr:
            print(result.stderr.strip(), file=sys.stderr)
        print_known_cloudbase_hint((result.stdout or "") + "\n" + (result.stderr or ""))
        print(f"FAILED at offset {absolute_offset}. Re-run with --start-offset {absolute_offset}.", file=sys.stderr)
        if len(batch) > 1:
            print("If this was a timeout, re-run with --docs-per-call 1.", file=sys.stderr)
        raise SystemExit(result.returncode)
    if args.sleep > 0:
        time.sleep(args.sleep)


def should_print_progress(args, call_index: int, total_calls: int) -> bool:
    if not args.quiet:
        return True
    progress_every = max(1, int(args.progress_every or 50))
    return call_index == 1 or call_index == total_calls or call_index % progress_every == 0


def resolve_npx(explicit: str) -> str:
    if explicit:
        path = Path(explicit)
        if path.exists():
            return str(path)
        raise SystemExit(f"npx not found: {explicit}")

    candidates = [
        shutil.which("npx.cmd"),
        shutil.which("npx.exe"),
        shutil.which("npx"),
        r"C:\Program Files\nodejs\npx.cmd",
        r"C:\Program Files (x86)\nodejs\npx.cmd",
        str(Path.home() / ".cache" / "codex-runtimes" / "codex-primary-runtime" / "dependencies" / "node" / "bin" / "npx.cmd"),
        str(Path.home() / ".cache" / "codex-runtimes" / "codex-primary-runtime" / "dependencies" / "node" / "bin" / "npx"),
    ]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return str(candidate)

    path_value = os.environ.get("PATH", "")
    raise SystemExit(
        "npx not found. Install Node.js or pass --npx \"C:\\Program Files\\nodejs\\npx.cmd\". "
        f"Current PATH: {path_value}"
    )


def print_known_cloudbase_hint(output: str):
    if "ResourceNotFound.Namespace" in output or "未找到指定的Namespace" in output:
        print(
            "\nCloudBase hint: The env ID is probably wrong, or cloud functions have not been deployed "
            "to that cloud environment. Use the Cloud Development environment ID, not the mini-program "
            "AppID or a Tencent account number. Then make sure adminSeedDatabase exists in that env.\n",
            file=sys.stderr
        )


def chunk_batches(args, chunk, docs_per_call: int, end_offset: int):
    chunk_path = args.chunk_dir / chunk["file"]
    if not chunk_path.exists():
        raise SystemExit(f"chunk file not found: {chunk_path}")

    packed = read_json(chunk_path)
    chunk_offset = int(chunk.get("offset") or 0)
    start_index = max(0, int(args.start_offset or 0) - chunk_offset)
    stop_index = min(len(packed), max(0, end_offset - chunk_offset))
    for index in range(start_index, stop_index, docs_per_call):
        batch = packed[index : min(index + docs_per_call, stop_index)]
        if batch:
            yield chunk_offset + index, batch


def build_payload(setup_token: str, shards, absolute_offset: int):
    return {
        "setup_token": setup_token,
        "init_schema": False,
        "import_seed": False,
        "import_scheduled_seed": True,
        "scheduled_results_only": True,
        "scheduled_seed_offset": absolute_offset,
        "scheduled_seed_limit": len(shards),
        "scheduled_shards": shards,
    }


if __name__ == "__main__":
    main()
