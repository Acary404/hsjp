#!/usr/bin/env python3
"""Incremental static site deployer for Huawei Cloud OBS.

Compares local MD5 hashes against remote OBS ETags, uploads only changed or
missing whitelisted site files with tailored Content-Type and Cache-Control
headers, and removes stale remote objects outside the whitelist.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import sys
from typing import Dict, List, Tuple

from obs import ObsClient, PutObjectHeader, SetObjectMetadataHeader


ROOT_HTML_FILES = (
    "index.html",
    "ryyffl.html",
    "Ebook.html",
    "settings.html",
)
ASSETS_DIR_NAME = "assets"
IGNORED_FILENAMES = {".ds_store", "thumbs.db"}

CONTENT_TYPES: Dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".png": "image/png",
    ".ttf": "font/ttf",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}

HTML_CACHE_CONTROL = "no-cache, must-revalidate"
ASSET_CACHE_CONTROL = "public, max-age=2592000"


@dataclass(frozen=True)
class LocalAsset:
    key: str
    path: Path
    md5_hex: str
    content_type: str
    cache_control: str


def compute_md5_hex(file_path: Path) -> str:
    digest = hashlib.md5()
    with file_path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest().lower()


def resolve_headers(key: str) -> Tuple[str, str]:
    suffix = Path(key).suffix.lower()
    content_type = CONTENT_TYPES.get(suffix, "application/octet-stream")
    cache_control = HTML_CACHE_CONTROL if suffix == ".html" else ASSET_CACHE_CONTROL
    return content_type, cache_control


def collect_local_files(repo_root: Path) -> Dict[str, LocalAsset]:
    assets: Dict[str, LocalAsset] = {}

    for name in ROOT_HTML_FILES:
        file_path = repo_root / name
        if not file_path.is_file():
            raise FileNotFoundError(f"Required root page missing: {file_path}")
        content_type, cache_control = resolve_headers(name)
        assets[name] = LocalAsset(
            key=name,
            path=file_path,
            md5_hex=compute_md5_hex(file_path),
            content_type=content_type,
            cache_control=cache_control,
        )

    assets_dir = repo_root / ASSETS_DIR_NAME
    if not assets_dir.is_dir():
        raise FileNotFoundError(f"Required assets directory missing: {assets_dir}")

    for file_path in sorted(assets_dir.rglob("*")):
        if not file_path.is_file():
            continue
        if file_path.name.lower() in IGNORED_FILENAMES:
            continue
        key = file_path.relative_to(repo_root).as_posix()
        content_type, cache_control = resolve_headers(key)
        assets[key] = LocalAsset(
            key=key,
            path=file_path,
            md5_hex=compute_md5_hex(file_path),
            content_type=content_type,
            cache_control=cache_control,
        )

    return assets


def list_remote_objects(client: ObsClient, bucket: str) -> Dict[str, str]:
    remote: Dict[str, str] = {}
    marker = None

    while True:
        resp = client.listObjects(bucket, marker=marker, max_keys=1000)
        if resp.status >= 300:
            raise RuntimeError(
                f"listObjects failed: status={resp.status}, code={resp.errorCode}, msg={resp.errorMessage}"
            )
        body = resp.body
        for obj in getattr(body, "contents", None) or []:
            etag = (getattr(obj, "etag", "") or "").strip('"').lower()
            remote[obj.key] = etag
        if not getattr(body, "is_truncated", False):
            break
        marker = getattr(body, "next_marker", None)
        if not marker:
            contents = getattr(body, "contents", None) or []
            if not contents:
                break
            marker = contents[-1].key

    return remote


def upload_one(client: ObsClient, bucket: str, item: LocalAsset) -> None:
    put_headers = PutObjectHeader(contentType=item.content_type)
    resp = client.putFile(
        bucket,
        item.key,
        str(item.path),
        headers=put_headers,
        extensionHeaders={"Cache-Control": item.cache_control},
    )
    if resp.status >= 300:
        raise RuntimeError(
            f"putFile {item.key} failed: status={resp.status}, code={resp.errorCode}, msg={resp.errorMessage}"
        )

    # Ensure Cache-Control & Content-Type are persisted via SetObjectMetadata as well.
    meta_headers = SetObjectMetadataHeader(
        removeUnset=False,
        cacheControl=item.cache_control,
        contentType=item.content_type,
    )
    meta_resp = client.setObjectMetadata(bucket, item.key, headers=meta_headers)
    if meta_resp.status >= 300:
        raise RuntimeError(
            f"setObjectMetadata {item.key} failed: status={meta_resp.status}, code={meta_resp.errorCode}, msg={meta_resp.errorMessage}"
        )


def delete_stale_objects(client: ObsClient, bucket: str, keys: List[str]) -> int:
    deleted = 0
    for start in range(0, len(keys), 1000):
        batch = keys[start : start + 1000]
        payload = {
            "quiet": False,
            "objects": [{"key": key} for key in batch],
        }
        resp = client.deleteObjects(bucket, payload)
        if resp.status >= 300:
            raise RuntimeError(
                f"deleteObjects failed: status={resp.status}, code={resp.errorCode}, msg={resp.errorMessage}"
            )
        errors = getattr(resp.body, "errors", None) or []
        if errors:
            details = "; ".join(f"{e.key}: {e.code} {e.message}" for e in errors)
            raise RuntimeError(f"deleteObjects reported errors: {details}")
        deleted += len(batch)
    return deleted


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Deploy HSJP static files to Huawei Cloud OBS.")
    parser.add_argument("--dry-run", action="store_true", help="Show planned operations without modifying OBS.")
    parser.add_argument("--force", action="store_true", help="Upload all whitelisted files regardless of ETag match.")
    parser.add_argument("--workers", type=int, default=8, help="Number of concurrent upload workers (default: 8).")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    ak = os.environ.get("HUAWEICLOUD_OBS_AK", "").strip()
    sk = os.environ.get("HUAWEICLOUD_OBS_SK", "").strip()
    bucket = os.environ.get("OBS_BUCKET", "acary-web-hsjp").strip()
    endpoint = os.environ.get("OBS_ENDPOINT", "obs.ap-southeast-1.myhuaweicloud.com").strip()

    if not ak or not sk:
        print("Error: HUAWEICLOUD_OBS_AK and HUAWEICLOUD_OBS_SK environment variables are required.", file=sys.stderr)
        return 2

    server = endpoint if endpoint.startswith("http") else f"https://{endpoint}"
    repo_root = Path(__file__).resolve().parents[2]
    local_assets = collect_local_files(repo_root)

    client = ObsClient(access_key_id=ak, secret_access_key=sk, server=server)
    try:
        remote_objects = list_remote_objects(client, bucket)

        to_create: List[LocalAsset] = []
        to_update: List[LocalAsset] = []
        skipped: List[str] = []

        for key, item in local_assets.items():
            remote_etag = remote_objects.get(key)
            if remote_etag is None:
                to_create.append(item)
            elif args.force or remote_etag != item.md5_hex:
                to_update.append(item)
            else:
                skipped.append(key)

        stale_keys = sorted(key for key in remote_objects if key not in local_assets)

        print(
            f"Plan for bucket '{bucket}' ({server}): "
            f"create={len(to_create)}, update={len(to_update)}, skip={len(skipped)}, delete={len(stale_keys)}, "
            f"dry_run={args.dry_run}, force={args.force}"
        )

        if args.dry_run:
            for item in to_create:
                print(f"[DRY-RUN CREATE] {item.key} ({item.content_type}; {item.cache_control})")
            for item in to_update:
                print(f"[DRY-RUN UPDATE] {item.key} ({item.content_type}; {item.cache_control})")
            for key in stale_keys:
                print(f"[DRY-RUN DELETE] {key}")
            print(f"Summary (dry-run): Uploaded=0, Updated=0, Skipped={len(skipped)}, Deleted=0, Failed=0")
            return 0

        upload_tasks: List[Tuple[str, LocalAsset]] = [("create", item) for item in to_create] + [
            ("update", item) for item in to_update
        ]
        uploaded_count = 0
        updated_count = 0
        failures: List[str] = []

        if upload_tasks:
            workers = max(1, min(args.workers, len(upload_tasks)))
            with ThreadPoolExecutor(max_workers=workers) as pool:
                future_map = {
                    pool.submit(upload_one, client, bucket, item): (action, item)
                    for action, item in upload_tasks
                }
                for future in as_completed(future_map):
                    action, item = future_map[future]
                    try:
                        future.result()
                        if action == "create":
                            uploaded_count += 1
                            print(f"[CREATED] {item.key}")
                        else:
                            updated_count += 1
                            print(f"[UPDATED] {item.key}")
                    except Exception as exc:  # noqa: BLE001
                        failures.append(f"{item.key}: {exc}")
                        print(f"[FAILED] {item.key}: {exc}", file=sys.stderr)

        deleted_count = 0
        if stale_keys and not failures:
            try:
                deleted_count = delete_stale_objects(client, bucket, stale_keys)
                for key in stale_keys:
                    print(f"[DELETED] {key}")
            except Exception as exc:  # noqa: BLE001
                failures.append(f"deleteObjects: {exc}")
                print(f"[FAILED] deleteObjects: {exc}", file=sys.stderr)
        elif stale_keys and failures:
            print("Skipping stale object deletion due to upload failures.", file=sys.stderr)

        print(
            f"Summary: Uploaded={uploaded_count}, Updated={updated_count}, "
            f"Skipped={len(skipped)}, Deleted={deleted_count}, Failed={len(failures)}"
        )
        return 1 if failures else 0
    finally:
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
