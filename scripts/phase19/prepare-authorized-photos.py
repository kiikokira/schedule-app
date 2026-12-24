#!/usr/bin/env python3
"""Phase 19 Task 1: prepare authorized external photos as local WebP assets.

Permission basis (user assertion, 2026-12-23):
  Source building master records were link-only because reuse terms were
  unconfirmed.  The user stated that permission from the rights holders was
  obtained ("権利者から許可をもらったのですべて実装して"), so the confirmed
  individual link-only records of the 20 `official_photo_link` buildings are
  downloaded, converted to <=800px RGB WebP and recorded with
  `permissionStatus: "permission_granted_user_asserted"`.
  This script does NOT claim any Creative Commons license.

Deterministic (stdlib + Pillow only):
  - Re-running against the same source master and cached/fresh downloads
    produces byte-identical WebP files and manifest.
  - Raw downloads are cached under %TEMP%/phase19-authorized-photos-cache
    (optional, use --refresh to ignore the cache).
  - Existing local images are never overwritten or modified.
  - After Task 2 has rebuilt the live master, pass the saved Phase16 baseline
    copy via --baseline (pinned SHA) to regenerate the same manifest.
  - Display attribution is normalized to avoid the banned token 出典
    (e.g. 慶應義塾大学ほか出典元 -> 慶應義塾大学); originalAttribution is kept
    as provenance only.

Scope of writes:
  - public/images/sfc-buildings/official-<buildingId>-<n>.webp (new files)
  - scripts/phase19/phase19-official-photo-sources.json
  - temp cache files
No master JSON / UI / tests / ATTRIBUTION changes are made here.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import ssl
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zlib
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

GENERATED_AT = "2026-12-23"
PHASE = "Phase 19"
GENERATOR_REL = "scripts/phase19/prepare-authorized-photos.py"
MASTER_REL = "src/lib/sfcBuildingMaster.json"
IMAGE_DIR_REL = "public/images/sfc-buildings"
MANIFEST_REL = "scripts/phase19/phase19-official-photo-sources.json"

EXPECTED_MASTER_SHA = "89ba86a3270ed4efc1db6e888b83ccc9735f5c3d34f98688eddb477a06864c90"
EXPECTED_TARGET_BUILDINGS = 20
EXPECTED_DIRECT_RECORDS = 30
EXPECTED_PDF_ONLY_RECORDS = 3  # B071, B076, B080
EXPECTED_EXISTING_LOCAL_WEBP = 21

MAX_DIMENSION = 800
WEBP_QUALITY = 82
WEBP_METHOD = 6
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "GIF"}

BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
IMAGE_ACCEPT = "image/webp,image/jpeg,image/png,image/gif,image/*;q=0.8,*/*;q=0.5"
PDF_ACCEPT = "application/pdf,application/octet-stream;q=0.8,*/*;q=0.5"

PERMISSION_STATUS = "permission_granted_user_asserted"
PERMISSION_EVIDENCE = "ユーザーが2026-12-23に権利者から利用許可を取得したと申告"
PERMISSION_VERIFICATION = "user_asserted_not_independently_verified"
LICENSE_TEXT = "権利者許可済み（ユーザー申告・2026-12-23）"
PERMISSION_DECLARATION = "ユーザーが2026-12-23に権利者から利用許可を取得したと申告"
POLICY = (
    "ユーザー申告の権利者許可に基づき、公式・第三者リンク写真をローカルWebP化して表示する。"
    "CCライセンス等の虚偽記載はしない。"
)

# B076: ART LET 64 p.1 (official PDF).  Pinned hashes make the derivation
# reproducible and prove that the verified photo is the adopted image.
B076_RECORD_ID = "p13-B076-ind-01"
B076_PDF_URL = "https://www.art-c.keio.ac.jp/site/assets/files/10985/artlet64.pdf"
B076_PDF_SHA = "6385cdeb2efdeee2b90a2c6ae1141bf84f5d867fc5068cd247723e36cea58011"
B076_PDF_PAGE_OBJECT = 5
B076_PDF_CONTENT_OBJECT = 14
B076_PDF_TOP_OBJECT = 25   # Im0 (top photo: Mita campus tour)
B076_PDF_BOTTOM_OBJECT = 26  # Im1 (bottom photo: Seminar Guesthouse)
B076_EMBEDDED_SHA = "a07b914516b88c2ef8fbce9d3ff98c646e5d128b6bd172b7e41ae419a37f45e2"
B076_EMBEDDED_BYTES = 140953
B076_EMBEDDED_SIZE = (796, 552)
B076_DERIVATION = "extracted from official PDF page/article by user-asserted permission"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def ssl_context() -> ssl.SSLContext:
    """Prefer a local CA bundle; fall back to unverified context like phase16."""
    candidates = [
        os.environ.get("SSL_CERT_FILE"),
        r"C:\Program Files\Git\mingw64\etc\ssl\cert.pem",
        r"C:\Program Files\Git\usr\ssl\certs\ca-bundle.crt",
        "/etc/ssl/certs/ca-certificates.crt",
    ]
    for cand in candidates:
        if cand and Path(cand).is_file():
            try:
                return ssl.create_default_context(cafile=cand)
            except Exception:  # noqa: BLE001
                pass
    return ssl._create_unverified_context()  # noqa: SLS001


SSL_CONTEXT = ssl_context()


def cache_root() -> Path:
    return Path(tempfile.gettempdir()) / "phase19-authorized-photos-cache"


def cache_key(url: str) -> str:
    return hashlib.sha256(url.encode("utf-8")).hexdigest()[:32]


def load_cache(url: str, kind: str) -> dict | None:
    root = cache_root()
    key = cache_key(url)
    meta_path = root / f"{key}.json"
    body_path = root / f"{key}.bin"
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        body = body_path.read_bytes()
    except (OSError, ValueError):
        return None
    if meta.get("url") != url or meta.get("kind") != kind:
        return None
    if sha256_bytes(body) != meta.get("sha256") or len(body) != meta.get("bytes"):
        return None
    return {
        "ok": True,
        "data": body,
        "status": meta["status"],
        "finalUrl": meta["finalUrl"],
        "contentType": meta["contentType"],
        "attempt": meta["attempt"],
        "refererUsed": meta["refererUsed"],
        "fromCache": True,
        "sha256": meta["sha256"],
    }


def save_cache(url: str, kind: str, result: dict) -> None:
    root = cache_root()
    root.mkdir(parents=True, exist_ok=True)
    key = cache_key(url)
    body = result["data"]
    meta = {
        "url": url,
        "kind": kind,
        "status": result["status"],
        "finalUrl": result["finalUrl"],
        "contentType": result["contentType"],
        "attempt": result["attempt"],
        "refererUsed": result["refererUsed"],
        "bytes": len(body),
        "sha256": sha256_bytes(body),
    }
    (root / f"{key}.bin").write_bytes(body)
    (root / f"{key}.json").write_bytes(
        (json.dumps(meta, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    )


def validate_image_bytes(data: bytes) -> tuple[str, int, int]:
    try:
        with Image.open(io.BytesIO(data)) as im:
            fmt = im.format
            size = im.size
            im.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError(f"not a valid image: {exc}") from exc
    if fmt not in ALLOWED_FORMATS:
        raise ValueError(f"unsupported image format: {fmt}")
    return fmt, size[0], size[1]


def attempt_headers(kind: str, page_url: str | None) -> list[tuple[dict[str, str], bool]]:
    accept = PDF_ACCEPT if kind == "pdf" else IMAGE_ACCEPT
    base = {
        "User-Agent": BROWSER_UA,
        "Accept": accept,
        "Accept-Language": "ja,en;q=0.9",
        "Accept-Encoding": "identity",
    }
    first = dict(base)
    second = dict(base)
    if page_url:
        second["Referer"] = page_url
    third = dict(base)
    third["Accept"] = "*/*"
    if page_url:
        third["Referer"] = page_url
    third["Cache-Control"] = "no-cache"
    return [(first, False), (second, bool(page_url)), (third, bool(page_url))]


def download(
    url: str,
    kind: str,
    page_url: str | None,
    *,
    refresh: bool,
    timeout: int = 60,
) -> dict:
    """Download with cache, redirects, 3 header strategies and retries.

    Returns dict with ok=True + data/status/finalUrl/contentType/attempt/
    refererUsed, or ok=False + attempts list.
    """
    if not refresh:
        cached = load_cache(url, kind)
        if cached is not None:
            return cached

    attempts_log: list[dict] = []
    strategies = attempt_headers(kind, page_url)
    for attempt_no, (headers, referer_used) in enumerate(strategies, start=1):
        for retry_no in range(1, 3):  # two network tries per header strategy
            try:
                req = urllib.request.Request(url, headers=headers, method="GET")
                with urllib.request.urlopen(req, timeout=timeout, context=SSL_CONTEXT) as resp:
                    status = getattr(resp, "status", None) or resp.getcode()
                    final_url = resp.geturl()
                    content_type = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                    data = resp.read()
                if status != 200:
                    raise ValueError(f"unexpected HTTP status {status}")
                if kind == "image":
                    fmt, w, h = validate_image_bytes(data)
                    info = {"format": fmt, "sourceWidth": w, "sourceHeight": h}
                else:
                    if not data.startswith(b"%PDF-"):
                        raise ValueError("response is not a PDF")
                    info = {"format": "PDF"}
                result = {
                    "ok": True,
                    "data": data,
                    "status": int(status),
                    "finalUrl": final_url,
                    "contentType": content_type or f"image/{(info.get('format') or 'pdf').lower()}",
                    "attempt": attempt_no,
                    "refererUsed": referer_used,
                    "fromCache": False,
                    "sha256": sha256_bytes(data),
                    **info,
                }
                save_cache(url, kind, result)
                return result
            except Exception as exc:  # noqa: BLE001 - recorded in manifest/report
                detail = f"{type(exc).__name__}: {exc}"
                attempts_log.append(
                    {"attempt": attempt_no, "retry": retry_no, "refererUsed": referer_used, "error": detail[:300]}
                )
                if retry_no < 2:
                    time.sleep(0.5)
    return {"ok": False, "attempts": attempts_log, "status": None, "finalUrl": url, "contentType": None}


def normalize_attribution(original: str | None) -> str:
    text = (original or "").strip()
    # Strip link-only policy parentheticals/suffixes; keep author/source credits.
    for suffix in (
        " / リンクのみ（ローカル複製なし）",
        "（写真はリンク先で閲覧）",
        "（写真はリンク先で閲覧）",
        "（写真はリンク先で閲覧）",
    ):
        text = text.replace(suffix, "")
    text = re.sub(r"（写真はリンク先で閲覧）\s*$", "", text)
    text = re.sub(r"\s*/\s*リンクのみ（ローカル複製なし）\s*$", "", text)
    # Display credit must not contain the banned word 出典 (original is retained separately).
    text = text.replace("慶應義塾大学ほか出典元", "慶應義塾大学")
    return text.strip()


def is_http_url(value: object) -> bool:
    return isinstance(value, str) and bool(re.match(r"^https?://", value))


def photo_mode_of(building: dict) -> str:
    """Mirror src/lib/sfcFinal25DData.ts photoModeOf()."""
    if building.get("entityCategory") == "non_building_marker":
        return "non_building"
    photo = building.get("photo") or {}
    purl = photo.get("url")
    individual = building.get("individualPhotos") or []
    group = building.get("groupPhotos") or []
    if purl and any(p.get("adopted") and p.get("url") == purl for p in individual):
        return "local_image"
    if purl and any(p.get("adopted") and p.get("url") == purl for p in group):
        return "group_local_image"
    if any(p.get("targetConfidence") != "provisional" for p in individual):
        return "official_photo_link"
    if any(p.get("targetConfidence") != "provisional" for p in group):
        return "group_photo_link"
    return "no_photo"


def convert_to_webp(data: bytes) -> dict:
    """Convert source image bytes to RGB WebP, max 800px, Lanczos, q82, no upscale."""
    with Image.open(io.BytesIO(data)) as src:
        src.seek(0)
        fmt = src.format
        source_mode = src.mode
        src.load()
        if fmt not in ALLOWED_FORMATS:
            raise ValueError(f"unsupported image format: {fmt}")
        if src.mode in ("RGBA", "LA") or (src.mode == "P" and "transparency" in src.info):
            rgba = src.convert("RGBA")
            canvas = Image.new("RGB", rgba.size, (255, 255, 255))
            canvas.paste(rgba, mask=rgba.split()[3])
            rgb = canvas
        elif src.mode == "RGB":
            rgb = src.copy()
        else:
            rgb = src.convert("RGB")

    source_w, source_h = rgb.size
    resized = False
    if max(source_w, source_h) > MAX_DIMENSION:
        resized = True
        if source_w >= source_h:
            new_w = MAX_DIMENSION
            new_h = max(1, round(source_h * MAX_DIMENSION / source_w))
        else:
            new_h = MAX_DIMENSION
            new_w = max(1, round(source_w * MAX_DIMENSION / source_h))
        rgb = rgb.resize((new_w, new_h), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    rgb.save(out, format="WEBP", quality=WEBP_QUALITY, method=WEBP_METHOD)
    webp = out.getvalue()
    return {
        "webp": webp,
        "width": rgb.width,
        "height": rgb.height,
        "sourceFormat": fmt,
        "sourceMode": source_mode,
        "sourceWidth": source_w,
        "sourceHeight": source_h,
        "resized": resized,
    }


def encode_l_image_inverted_to_webp(data: bytes) -> dict:
    """Decode the pinned B076 embedded image (DeviceN Black, inverted L) as positive RGB."""
    with Image.open(io.BytesIO(data)) as src:
        src.load()
        if src.mode != "L":
            raise ValueError(f"unexpected B076 embedded image mode: {src.mode}")
        if src.size != B076_EMBEDDED_SIZE:
            raise ValueError(f"unexpected B076 embedded image size: {src.size}")
        rgb = ImageOps.invert(src).convert("RGB")
    # 796x552 is already <=800, so no resize (no upscaling, no downscaling needed).
    out = io.BytesIO()
    rgb.save(out, format="WEBP", quality=WEBP_QUALITY, method=WEBP_METHOD)
    webp = out.getvalue()
    return {
        "webp": webp,
        "width": rgb.width,
        "height": rgb.height,
        "sourceFormat": "JPEG",
        "sourceMode": "L(DeviceN Black, Adobe inverted; inverted to positive)",
        "sourceWidth": rgb.width,
        "sourceHeight": rgb.height,
        "resized": False,
    }


# ---------- minimal PDF object helpers for verified B076 extraction ----------

def pdf_object(pdf: bytes, obj_num: int) -> bytes | None:
    m = re.search(
        rb"(?:^|[\r\n])" + str(obj_num).encode() + rb" 0 obj\r?\n?(.*?)\r?\n?endobj",
        pdf,
        re.S,
    )
    return m.group(1) if m else None


def pdf_stream_data(obj: bytes) -> bytes | None:
    idx = obj.find(b"stream")
    if idx < 0:
        return None
    head = obj[:idx]
    m = re.search(rb"/Length\s+(\d+)", head)
    raw = None
    if m:
        length = int(m.group(1))
        start = idx + len(b"stream")
        if obj[start : start + 2] == b"\r\n":
            start += 2
        elif obj[start : start + 1] in (b"\r", b"\n"):
            start += 1
        raw = obj[start : start + length]
    if raw is None:
        raw = obj[idx + 6 : obj.rfind(b"endstream")].strip(b"\r\n")
    if b"/FlateDecode" in head:
        return zlib.decompress(raw)
    return raw


def try_extract_b076(pdf_result: dict, record: dict) -> tuple[bytes | None, dict]:
    base = {
        "attempted": True,
        "extracted": False,
        "method": "PDF embedded DCTDecode image extraction (object 26 0 obj = Im1, bottom photo on ART LET 64 p.1)",
        "sourcePdfUrl": B076_PDF_URL,
        "page": 1,
        "pdfObject": "26 0 obj",
        "derivation": B076_DERIVATION,
        "captionInPdf": record.get("title"),
    }
    if not pdf_result.get("ok"):
        base["reason"] = "PDF download failed; no verified extraction possible"
        base["downloadAttempts"] = pdf_result.get("attempts", [])
        return None, base
    pdf = pdf_result["data"]
    pdf_sha = sha256_bytes(pdf)
    base["sourcePdfSha256"] = pdf_sha
    base["sourcePdfBytes"] = len(pdf)
    base["sourcePdfStatus"] = pdf_result.get("status")
    if pdf_sha != B076_PDF_SHA:
        base["reason"] = "official PDF SHA-256 differs from the visually verified version; not adopted"
        return None, base
    page_obj = pdf_object(pdf, B076_PDF_PAGE_OBJECT)
    content_obj = pdf_object(pdf, B076_PDF_CONTENT_OBJECT)
    if not page_obj or not content_obj:
        base["reason"] = "could not locate page/content objects in PDF"
        return None, base
    if f"/Im1 {B076_PDF_BOTTOM_OBJECT} 0 R".encode() not in page_obj:
        base["reason"] = "PDF page no longer maps bottom image Im1 to object 26"
        return None, base
    if f"/Im0 {B076_PDF_TOP_OBJECT} 0 R".encode() not in page_obj:
        base["reason"] = "PDF page no longer maps top image Im0 to object 25"
        return None, base
    try:
        content_text = (pdf_stream_data(content_obj) or b"").decode("latin1")
    except Exception as exc:  # noqa: BLE001
        base["reason"] = f"could not decode PDF content stream: {exc}"
        return None, base
    m0 = re.search(r"([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+cm\s+/Im0 Do", content_text)
    m1 = re.search(r"([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+cm\s+/Im1 Do", content_text)
    if not m0 or not m1 or float(m1.group(6)) >= float(m0.group(6)):
        base["reason"] = "PDF image placement changed (Im1 is not the bottom photo)"
        return None, base
    base["placement"] = {
        "topImage": {"object": "25 0 obj", "resource": "Im0", "y": float(m0.group(6))},
        "bottomImage": {"object": "26 0 obj", "resource": "Im1", "y": float(m1.group(6))},
    }
    obj26 = pdf_object(pdf, B076_PDF_BOTTOM_OBJECT)
    embedded = pdf_stream_data(obj26) if obj26 else None
    if not embedded or not embedded.startswith(b"\xff\xd8\xff") or not embedded.endswith(b"\xff\xd9"):
        base["reason"] = "embedded JPEG stream (object 26) could not be extracted"
        return None, base
    embedded_sha = sha256_bytes(embedded)
    base["embeddedImageSha256"] = embedded_sha
    base["embeddedImageBytes"] = len(embedded)
    if embedded_sha != B076_EMBEDDED_SHA or len(embedded) != B076_EMBEDDED_BYTES:
        base["reason"] = "embedded image SHA-256/size differs from the visually verified photo; not adopted"
        return None, base
    try:
        converted = encode_l_image_inverted_to_webp(embedded)
    except Exception as exc:  # noqa: BLE001
        base["reason"] = f"embedded image conversion failed: {exc}"
        return None, base
    base["extracted"] = True
    base["embeddedImageDimensions"] = f"{B076_EMBEDDED_SIZE[0]}x{B076_EMBEDDED_SIZE[1]}"
    base["colorTransform"] = (
        "DeviceN[/Black] single-channel JPEG (Adobe inverted L) decoded and inverted to positive RGB as rendered in the official PDF"
    )
    base["verification"] = (
        "ART LET 64 p.1 was rendered from the official PDF: the bottom photo (Im1, object 26) is directly captioned "
        "「下：慶應義塾大学湘南藤沢キャンパスのセミナーゲストハウス ©慶應義塾大学アート・センター／撮影：新良太」; "
        "the image shows a low two-story concrete/wood-panel building with a glazed corner facing a lawn and woods, "
        "consistent with the master overview (Seminar Guest House, 2-story reinforced concrete, Maki and Associates). "
        "The PDF SHA-256, page mapping, placement and embedded JPEG SHA-256 are pinned so the verified bytes are reproducible."
    )
    base["reason"] = "verified: caption in the same official PDF page identifies the bottom photo as セミナーゲストハウス"
    return converted, base


def manifest_bytes(manifest: dict) -> bytes:
    return (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="ignore temp download cache and refetch everything")
    parser.add_argument(
        "--baseline",
        help="Phase16 baseline master JSON path (defaults to src/lib/sfcBuildingMaster.json; "
        "the baseline file is read-only and must match the pinned Phase16 SHA)",
    )
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[2]
    master_path = root / MASTER_REL
    source_master_path = Path(args.baseline).resolve() if args.baseline else master_path
    image_dir = root / IMAGE_DIR_REL
    manifest_path = root / MANIFEST_REL
    if not source_master_path.is_file():
        raise SystemExit(f"source baseline master not found: {source_master_path}")

    live_master_bytes_before = master_path.read_bytes() if master_path.is_file() else None
    master_bytes = source_master_path.read_bytes()
    master_sha = sha256_bytes(master_bytes)
    if master_sha != EXPECTED_MASTER_SHA:
        raise SystemExit(
            "source master SHA-256 mismatch: expected Phase16 baseline "
            f"{EXPECTED_MASTER_SHA}, got {master_sha}. This prep script targets the "
            "Phase16 v8.0 master only; pass --baseline <Phase16 baseline copy> when the "
            "live master has already been rebuilt by Task 2."
        )
    master = json.loads(master_bytes.decode("utf-8"))
    master_meta = master.get("meta", {})

    # Snapshot pre-existing non-Phase19 local images to guarantee they stay untouched.
    existing_before = {
        p.name: sha256_file(p)
        for p in sorted(image_dir.glob("*.webp"))
        if not p.name.startswith("official-")
    }
    if len(existing_before) != EXPECTED_EXISTING_LOCAL_WEBP:
        raise SystemExit(
            f"expected {EXPECTED_EXISTING_LOCAL_WEBP} pre-existing local WebP images, found {len(existing_before)}"
        )

    target_buildings = [
        b for b in master["buildings"] if photo_mode_of(b) == "official_photo_link"
    ]
    target_buildings.sort(key=lambda b: b["buildingId"])
    if len(target_buildings) != EXPECTED_TARGET_BUILDINGS:
        raise SystemExit(
            f"expected {EXPECTED_TARGET_BUILDINGS} official_photo_link buildings, found {len(target_buildings)}"
        )

    direct: list[tuple[dict, dict]] = []
    pdf_only: list[tuple[dict, dict]] = []
    provisional_excluded: list[dict] = []
    for b in target_buildings:
        for r in b.get("individualPhotos") or []:
            if r.get("targetConfidence") == "provisional":
                if r.get("linkOnly") is True:
                    provisional_excluded.append(
                        {
                            "buildingId": b["buildingId"],
                            "recordId": r.get("id"),
                            "title": r.get("title"),
                            "reason": "provisional (not confirmed target); left untouched",
                        }
                    )
                continue
            if r.get("linkOnly") is not True:
                continue
            if is_http_url(r.get("originalUrl")):
                direct.append((b, r))
            else:
                pdf_only.append((b, r))

    if len(direct) != EXPECTED_DIRECT_RECORDS:
        raise SystemExit(f"expected {EXPECTED_DIRECT_RECORDS} direct records, found {len(direct)}")
    if len(pdf_only) != EXPECTED_PDF_ONLY_RECORDS:
        raise SystemExit(f"expected {EXPECTED_PDF_ONLY_RECORDS} PDF/no-URL records, found {len(pdf_only)}")

    photos: list[dict] = []
    skipped: list[dict] = []
    failures: list[dict] = []
    building_photo_ids: dict[str, list[str]] = {b["buildingId"]: [] for b in target_buildings}
    building_skipped_ids: dict[str, list[str]] = {b["buildingId"]: [] for b in target_buildings}
    building_direct_counts: dict[str, int] = {b["buildingId"]: 0 for b in target_buildings}

    def common_photo_fields(building: dict, record: dict, image_id: str, index: int) -> dict:
        filename = f"{image_id}.webp"
        normalized_attribution = normalize_attribution(record.get("attribution"))
        if not normalized_attribution or "出典" in normalized_attribution:
            raise SystemExit(
                f"normalized attribution invalid for {building.get('buildingId')}/{record.get('id')}: "
                f"{normalized_attribution!r} (must be non-empty and must not contain 出典)"
            )
        return {
            "imageId": image_id,
            "buildingId": building["buildingId"],
            "buildingName": building["displayName"],
            "recordId": record["id"],
            "category": record.get("category"),
            "title": record.get("title"),
            "path": f"/images/sfc-buildings/{filename}",
            "absolutePath": (image_dir / filename).as_posix(),
            "file": filename,
            "originalUrl": record.get("originalUrl"),
            "sourcePageUrl": record.get("pageUrl"),
            "sourceUrl": record.get("sourceUrl"),
            "originalAuthor": record.get("author"),
            "originalLicense": record.get("license"),
            "originalAttribution": record.get("attribution"),
            "attribution": normalized_attribution,
            "license": LICENSE_TEXT,
            "permissionStatus": PERMISSION_STATUS,
            "permissionEvidence": PERMISSION_EVIDENCE,
            "permissionVerification": PERMISSION_VERIFICATION,
            "imageType": "official_authorized_photo",
            "recordOrder": index,
        }

    def write_new_webp(filename: str, webp: bytes) -> None:
        target = image_dir / filename
        if target.exists():
            if target.read_bytes() == webp:
                return
            raise SystemExit(
                f"refusing to overwrite existing file with different content: {target}"
            )
        image_dir.mkdir(parents=True, exist_ok=True)
        target.write_bytes(webp)

    def validate_written_webp(filename: str, expected_w: int, expected_h: int) -> tuple[int, int, int, str]:
        target = image_dir / filename
        data = target.read_bytes()
        with Image.open(io.BytesIO(data)) as im:
            im.load()
            if im.format != "WEBP":
                raise SystemExit(f"{filename}: written file is not WEBP ({im.format})")
            if im.mode != "RGB":
                raise SystemExit(f"{filename}: written file is not RGB ({im.mode})")
            if im.size != (expected_w, expected_h):
                raise SystemExit(f"{filename}: size mismatch {im.size} != {(expected_w, expected_h)}")
            if max(im.size) > MAX_DIMENSION:
                raise SystemExit(f"{filename}: exceeds {MAX_DIMENSION}px: {im.size}")
        return expected_w, expected_h, len(data), sha256_bytes(data)

    # ---- direct image records, in master building order then record order ----
    for b in target_buildings:
        bid = b["buildingId"]
        idx = 0
        for r in b.get("individualPhotos") or []:
            if r.get("targetConfidence") == "provisional" or r.get("linkOnly") is not True:
                continue
            if not is_http_url(r.get("originalUrl")):
                continue
            idx += 1
            image_id = f"official-{bid}-{idx}"
            filename = f"{image_id}.webp"
            page_url = r.get("pageUrl") or r.get("sourceUrl")
            result = download(r["originalUrl"], "image", page_url, refresh=args.refresh)
            if not result.get("ok"):
                failures.append(
                    {
                        "buildingId": bid,
                        "recordId": r["id"],
                        "imageId": image_id,
                        "originalUrl": r.get("originalUrl"),
                        "pageUrl": page_url,
                        "attempts": result.get("attempts", []),
                    }
                )
                continue
            try:
                converted = convert_to_webp(result["data"])
                write_new_webp(filename, converted["webp"])
                w, h, nbytes, digest = validate_written_webp(
                    filename, converted["width"], converted["height"]
                )
            except Exception as exc:  # noqa: BLE001
                failures.append(
                    {
                        "buildingId": bid,
                        "recordId": r["id"],
                        "imageId": image_id,
                        "originalUrl": r.get("originalUrl"),
                        "pageUrl": page_url,
                        "conversionError": f"{type(exc).__name__}: {exc}",
                    }
                )
                continue
            entry = common_photo_fields(b, r, image_id, idx)
            entry.update(
                {
                    "width": w,
                    "height": h,
                    "bytes": nbytes,
                    "sha256": digest,
                    "originalWidth": converted["sourceWidth"],
                    "originalHeight": converted["sourceHeight"],
                    "originalFormat": converted["sourceFormat"],
                    "resized": converted["resized"],
                    "finalUrl": result["finalUrl"],
                    "downloadStatus": result["status"],
                    "httpContentType": result["contentType"],
                    "downloadAttempt": result["attempt"],
                    "refererUsed": result["refererUsed"],
                    "originalBytes": len(result["data"]),
                    "originalSha256": sha256_bytes(result["data"]),
                    "notes": "公式・第三者リンク写真をユーザー申告の権利者許可に基づき800px以内RGB WebPへ変換（改変あり）。",
                }
            )
            photos.append(entry)
            building_photo_ids[bid].append(image_id)
            building_direct_counts[bid] += 1

    # ---- B076 verified PDF extraction ----
    extraction: dict[str, dict] = {}
    b076_pdf_pairs = [(b, r) for b, r in pdf_only if r.get("id") == B076_RECORD_ID]
    if len(b076_pdf_pairs) == 1:
        b076_building, b076_record = b076_pdf_pairs[0]
        pdf_result = download(B076_PDF_URL, "pdf", b076_building.get("officialUrl"), refresh=args.refresh)
        converted_b076, extraction_info = try_extract_b076(pdf_result, b076_record)
        extraction["B076"] = extraction_info
        if converted_b076 is not None:
            image_id = "official-B076-1"
            filename = f"{image_id}.webp"
            try:
                write_new_webp(filename, converted_b076["webp"])
                w, h, nbytes, digest = validate_written_webp(
                    filename, converted_b076["width"], converted_b076["height"]
                )
                entry = common_photo_fields(b076_building, b076_record, image_id, 1)
                entry.update(
                    {
                        "width": w,
                        "height": h,
                        "bytes": nbytes,
                        "sha256": digest,
                        "originalWidth": converted_b076["sourceWidth"],
                        "originalHeight": converted_b076["sourceHeight"],
                        "originalFormat": converted_b076["sourceFormat"],
                        "resized": False,
                        "finalUrl": B076_PDF_URL,
                        "downloadStatus": pdf_result["status"],
                        "httpContentType": pdf_result["contentType"],
                        "downloadAttempt": pdf_result["attempt"],
                        "refererUsed": pdf_result["refererUsed"],
                        "originalBytes": B076_EMBEDDED_BYTES,
                        "originalSha256": B076_EMBEDDED_SHA,
                        "derivation": B076_DERIVATION,
                        "notes": (
                            "公式PDF ART LET 64 p.1 の下端写真（Im1 / 26 0 obj）を抽出・反転補正してRGB WebP化。"
                            "PDF内キャプション「下：慶應義塾大学湘南藤沢キャンパスのセミナーゲストハウス」で本人特定、"
                            "PDFページを描画して目視確認済み。ユーザー申告の権利者許可に基づく。"
                        ),
                    }
                )
                photos.append(entry)
                building_photo_ids["B076"].append(image_id)
            except Exception as exc:  # noqa: BLE001
                extraction["B076"]["extracted"] = False
                extraction["B076"]["reason"] = f"writing B076 WebP failed: {type(exc).__name__}: {exc}"
    else:
        extraction["B076"] = {
            "attempted": False,
            "extracted": False,
            "method": "PDF embedded DCTDecode image extraction",
            "sourcePdfUrl": B076_PDF_URL,
            "reason": "B076 record p13-B076-ind-01 not found in target selection",
        }

    b076_extracted = bool(extraction["B076"].get("extracted"))

    # Re-sort photos by building ID (B076 sits between B075 and B077) and index order.
    photos.sort(key=lambda p: (p["buildingId"], int(p["imageId"].rsplit("-", 1)[1])))

    # ---- skipped confirmed PDF-only/no-URL records ----
    for b, r in sorted(pdf_only, key=lambda pair: (pair[0]["buildingId"], pair[1]["id"])):
        if r.get("id") == B076_RECORD_ID and b076_extracted:
            continue
        reason = "PDF-only/no direct image URL"
        if r.get("id") == B076_RECORD_ID:
            reason = "PDF-only/no direct image URL; B076 extraction not adopted"
        entry = {
            "buildingId": b["buildingId"],
            "buildingName": b["displayName"],
            "recordId": r["id"],
            "category": r.get("category"),
            "title": r.get("title"),
            "pageUrl": r.get("pageUrl"),
            "originalUrl": None,
            "reason": reason,
            "originalAuthor": r.get("author"),
            "originalLicense": r.get("license"),
            "originalAttribution": r.get("attribution"),
        }
        skipped.append(entry)
        building_skipped_ids[b["buildingId"]].append(r["id"])

    # ---- buildings summary (20 entries) ----
    buildings_out: dict[str, dict] = {}
    for b in target_buildings:
        bid = b["buildingId"]
        ids = building_photo_ids[bid]
        buildings_out[bid] = {
            "buildingId": bid,
            "buildingName": b["displayName"],
            "officialName": b["officialName"],
            "prePhase19PhotoMode": "official_photo_link",
            "directTargetRecordCount": building_direct_counts[bid],
            "skippedRecordIds": building_skipped_ids[bid],
            "photos": ids,
            "count": len(ids),
            "expectedNewMode": "local_image" if ids else "official_photo_link",
        }

    # ---- post-run integrity checks ----
    existing_after = {
        p.name: sha256_file(p)
        for p in sorted(image_dir.glob("*.webp"))
        if not p.name.startswith("official-")
    }
    if existing_after != existing_before:
        raise SystemExit("pre-existing local images changed during run; aborting")
    if sha256_file(source_master_path) != EXPECTED_MASTER_SHA:
        raise SystemExit("Phase16 baseline master changed during run; aborting")
    if live_master_bytes_before is not None and master_path.read_bytes() != live_master_bytes_before:
        raise SystemExit("live master JSON changed during run; aborting")

    permission_counts = {
        "permissionStatus": PERMISSION_STATUS,
        "permissionEvidence": PERMISSION_EVIDENCE,
        "permissionVerification": PERMISSION_VERIFICATION,
        "adoptedPhotos": len(photos),
        "verifiedWithoutSignature": True,
    }
    manifest = {
        "meta": {
            "phase": PHASE,
            "generatedAt": GENERATED_AT,
            "generator": GENERATOR_REL,
            "sourceMasterPath": MASTER_REL,
            "sourceMasterSha256": EXPECTED_MASTER_SHA,
            "sourceMasterPhase": master_meta.get("phase"),
            "sourceMasterVersion": master_meta.get("version"),
            "permissionDeclaration": PERMISSION_DECLARATION,
            "permissionStatus": PERMISSION_STATUS,
            "permissionVerification": PERMISSION_VERIFICATION,
            "policy": POLICY,
            "expectedTargetBuildings": EXPECTED_TARGET_BUILDINGS,
            "expectedDirectRecords": EXPECTED_DIRECT_RECORDS,
            "targetBuildingsFound": len(target_buildings),
            "directRecordsFound": len(direct),
            "pdfOnlyRecordsFound": len(pdf_only),
            "downloadedDirectRecords": sum(1 for p in photos if not p.get("derivation")),
            "extractedPdfRecords": sum(1 for p in photos if p.get("derivation")),
            "failedDownloads": len(failures),
            "skippedRecords": len(skipped),
            "totalPhotos": len(photos),
            "b076Extracted": b076_extracted,
            "conversion": {
                "format": "WEBP",
                "colorMode": "RGB",
                "maxDimension": MAX_DIMENSION,
                "quality": WEBP_QUALITY,
                "method": WEBP_METHOD,
                "resampling": "LANCZOS",
                "noUpscale": True,
                "resizeIsModification": True,
            },
            "download": {
                "userAgent": BROWSER_UA,
                "expectedHttpStatus": 200,
                "followRedirects": True,
                "retryWithSourcePageReferer": True,
                "cachePolicy": "temp cache optional; --refresh refetches; fresh-cache rerun byte-identical",
            },
            "existingLocalImagesUntouched": len(existing_before),
            "provisionalRecordsExcluded": provisional_excluded,
            "permissionSummary": permission_counts,
        },
        "photos": photos,
        "skipped": skipped,
        "failures": failures,
        "buildings": buildings_out,
        "extraction": extraction,
    }

    out_bytes = manifest_bytes(manifest)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    if manifest_path.exists() and manifest_path.read_bytes() != out_bytes:
        # Deterministic reruns should match byte-for-byte; still write updated manifest.
        manifest_path.write_bytes(out_bytes)
    else:
        manifest_path.write_bytes(out_bytes)

    print(
        json.dumps(
            {
                "photos": len(photos),
                "directDownloaded": manifest["meta"]["downloadedDirectRecords"],
                "pdfExtracted": manifest["meta"]["extractedPdfRecords"],
                "failed": len(failures),
                "skipped": len(skipped),
                "buildings": len(buildings_out),
                "b076": {"attempted": True, "extracted": b076_extracted},
                "manifestSha256": sha256_bytes(out_bytes),
            },
            ensure_ascii=False,
        )
    )
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
