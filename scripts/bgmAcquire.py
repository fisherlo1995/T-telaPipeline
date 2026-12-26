#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 BGM 素材獲取與授權留痕（bgmAcquire.py；繁體中文註釋）

用途：
- 把已確認授權的 BGM／音效（直接音訊 URL，或本機檔）下載／複製到 <T-009>\\bgm\\，
  用 ffprobe 驗證音訊，並寫入 bgmProvenance.json（來源站、頁面 URL、授權、授權頁、作者、下載日期、sha256、時長）。
- 授權規則見 references/bgmSources.md：商用只接受 CC0／CC-BY／Pixabay License／Mixkit Free License（僅線上）／已購授權／原創合成。
- 不繞過登入或付費牆；需登入的站點（耳聆網、YouTube Audio Library 等）先用瀏覽器操作取得直接音訊 URL，再用本腳本下載。

用法：
  py -3 ...\\bgmAcquire.py --url "https://cdn.pixabay.com/audio/xxx.mp3" --outDir "<branch>\\T-009\\bgm" `
      --title "Warm Morning Piano" --author "作者" --site "Pixabay Music" `
      --license "Pixabay Content License（可商用、免署名）" --licenseUrl "https://pixabay.com/service/license-summary/" `
      --pageUrl "https://pixabay.com/music/..." --forSegment SEG-02
  py -3 ...\\bgmAcquire.py --file "D:\\music\\a.mp3" --outDir ... --site "seed-music" --license "AI 原創生成" --title "..."
"""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

MAX_BYTES = 300 * 1024 * 1024
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) T9-bgmAcquire/1.0"


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def safe_filename(name: str) -> str:
    name = re.sub(r"[\\/:*?\"<>|\r\n]+", "_", name).strip(" ._")
    return name[:90] or "bgm"


def ext_from(url: str, content_type: str, fallback: str = ".mp3") -> str:
    path = urllib.parse.urlparse(url).path.lower()
    for ext in (".mp3", ".wav", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".flac", ".wma"):
        if path.endswith(ext):
            return ext
    ct = (content_type or "").split(";")[0].strip().lower()
    mapping = {
        "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/aac": ".aac",
        "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/ogg": ".ogg", "audio/opus": ".opus", "audio/flac": ".flac", "audio/x-flac": ".flac",
    }
    if ct in mapping:
        return mapping[ct]
    guessed = mimetypes.guess_extension(ct) if ct else None
    return guessed or fallback


def ffprobe_audio(path: Path) -> dict[str, Any]:
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    if res.returncode != 0:
        raise RuntimeError(f"ffprobe 無法解析音訊：{res.stderr[-300:]}")
    data = json.loads(res.stdout or "{}")
    audio = next((s for s in (data.get("streams") or []) if s.get("codec_type") == "audio"), None)
    if not audio:
        raise RuntimeError("檔案中沒有音訊串流（可能下載到 HTML 網頁或非音訊檔）")
    fmt = data.get("format") or {}
    try:
        duration = float(fmt.get("duration") or audio.get("duration") or 0.0)
    except (TypeError, ValueError):
        duration = 0.0
    return {
        "codec": audio.get("codec_name"),
        "sampleRate": int(audio.get("sample_rate") or 0),
        "channels": int(audio.get("channels") or 0),
        "durationSec": round(duration, 3),
        "bitRate": int(fmt.get("bit_rate") or 0),
    }


def download(url: str, dest_dir: Path, base_name: str, proxy_url: str | None = None, referer: str = "") -> tuple[Path, str]:
    """下載直接音訊 URL；proxy_url 為空時直連，非空時走指定 SOCKS5／HTTP 代理。"""
    headers = {"User-Agent": UA, "Accept": "audio/mpeg,audio/*;q=0.9,*/*;q=0.8"}
    if referer:
        headers["Referer"] = referer
    request = urllib.request.Request(url, headers=headers)
    opener = urllib.request.build_opener()
    if proxy_url:
        import hkProxy  # 同目錄；僅在需要代理時載入
        opener = hkProxy.build_opener_for_proxy(proxy_url)
    try:
        response = opener.open(request, timeout=90)
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise RuntimeError(f"下載被拒絕（HTTP {exc.code}）：此站點可能封鎖代理／需瀏覽器手動下載 — {url}") from exc
        raise RuntimeError(f"下載失敗（HTTP {exc.code}）：{url}") from exc
    with response:
        content_type = response.headers.get("Content-Type") or ""
        if "text/html" in content_type.lower() or "application/xml" in content_type.lower():
            raise RuntimeError("URL 回傳 HTML／XML 而非音訊檔：請改傳直接音訊 URL（mp3／wav／m4a／ogg／flac）")
        ext = ext_from(url, content_type)
        target = dest_dir / f"{safe_filename(base_name)}{ext}"
        total = 0
        with open(target, "wb") as fh:
            while True:
                chunk = response.read(256 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_BYTES:
                    fh.close()
                    target.unlink(missing_ok=True)
                    raise RuntimeError("檔案超過 300MB 上限，已中止下載")
                fh.write(chunk)
    if total == 0:
        target.unlink(missing_ok=True)
        raise RuntimeError("下載到的檔案為空")
    return target, content_type


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 BGM 素材下載＋授權 provenance 留痕")
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("--url", help="直接音訊 URL（http/https）")
    src.add_argument("--file", type=Path, help="本機音訊檔案（複製到 outDir）")
    parser.add_argument("--outDir", type=Path, required=True, help="輸出目錄（通常是 <T-009>\\bgm）")
    parser.add_argument("--provenance", type=Path, help="provenance 檔（預設 <outDir 父目錄>\\bgmProvenance.json）")
    parser.add_argument("--name", default="", help="輸出檔名（不含副檔名；預設由 title 或 URL 檔名推導）")
    parser.add_argument("--title", default="", help="曲名／素材名")
    parser.add_argument("--author", default="", help="作者／來源帳號")
    parser.add_argument("--site", default="", help="來源站名（Pixabay Music／Mixkit／耳聆網／seed-music…）")
    parser.add_argument("--license", required=True, help="授權名稱與商用結論（必填；例：Pixabay Content License（可商用、免署名））")
    parser.add_argument("--licenseUrl", default="", help="授權條款頁 URL")
    parser.add_argument("--pageUrl", default="", help="素材條目頁 URL")
    parser.add_argument("--forSegment", default="", help="要綁定的段落 ID（如 SEG-02；可選）")
    parser.add_argument("--note", default="", help="備註（署名格式、下載日期限制等）")
    parser.add_argument("--network", choices=["direct", "hk"], default="direct", help="下載網路：direct 直連（國內庫預設）；hk 經香港伺服器 SOCKS5 代理（海外庫必須用）")
    parser.add_argument("--referer", default="", help="可選 Referer（部分 CDN 需要來源頁）")
    args = parser.parse_args()

    out_dir = args.outDir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    prov_path = args.provenance.resolve() if args.provenance else out_dir.parent / "bgmProvenance.json"
    if not args.license.strip():
        raise RuntimeError("--license 不可為空：請先依 references/bgmSources.md 確認授權")

    if args.url:
        base = args.name or args.title or Path(urllib.parse.urlparse(args.url).path).stem or "bgm"
        proxy_url = None
        if args.network == "hk":
            import hkProxy
            proxy_url = hkProxy.ensure_tunnel()
        target, content_type = download(args.url, out_dir, base, proxy_url=proxy_url, referer=args.referer)
        source_url = args.url
        acquired_via = "download"
    else:
        src_path = args.file.resolve()
        if not src_path.exists():
            raise RuntimeError(f"找不到本機檔案：{src_path}")
        base = args.name or args.title or src_path.stem
        target = out_dir / f"{safe_filename(base)}{src_path.suffix.lower() or '.mp3'}"
        if src_path.resolve() != target.resolve():
            shutil.copy2(src_path, target)
        content_type = mimetypes.guess_type(src_path.name)[0] or ""
        source_url = ""
        acquired_via = "local-copy"

    try:
        info = ffprobe_audio(target)
    except Exception:
        target.unlink(missing_ok=True)
        raise

    digest = sha256_file(target)
    record = {
        "title": args.title or target.stem,
        "author": args.author,
        "site": args.site,
        "license": args.license,
        "licenseUrl": args.licenseUrl,
        "pageUrl": args.pageUrl,
        "sourceUrl": source_url,
        "acquiredVia": acquired_via,
        "network": args.network,
        "localFile": str(target),
        "fileName": target.name,
        "bytes": target.stat().st_size,
        "contentType": content_type,
        "sha256": digest,
        "audio": info,
        "forSegment": args.forSegment,
        "note": args.note,
        "downloadDate": datetime.now().isoformat(timespec="seconds"),
    }
    doc: dict[str, Any] = {"skill": "T-telaPipeline（T-009）", "generator": "bgmAcquire.py", "records": []}
    if prov_path.exists():
        try:
            old = json.loads(prov_path.read_text(encoding="utf-8-sig"))
            if isinstance(old, dict) and isinstance(old.get("records"), list):
                doc = old
        except Exception:
            pass
    doc["records"] = [r for r in doc.get("records", []) if r.get("sha256") != digest]
    doc["records"].append(record)
    doc["updatedAt"] = datetime.now().isoformat(timespec="seconds")
    prov_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")

    print(json.dumps({
        "ok": True,
        "localFile": str(target),
        "durationSec": info["durationSec"],
        "codec": info["codec"],
        "sampleRate": info["sampleRate"],
        "channels": info["channels"],
        "bytes": record["bytes"],
        "sha256": digest,
        "license": record["license"],
        "provenance": str(prov_path),
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)