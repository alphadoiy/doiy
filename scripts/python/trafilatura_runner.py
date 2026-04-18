#!/usr/bin/env python3
import json
import sys

import trafilatura


def emit(payload: dict) -> None:
    print(json.dumps(payload, ensure_ascii=False))


def main() -> int:
    if len(sys.argv) < 2:
        emit({"ok": False, "error": "MISSING_URL"})
        return 2

    url = sys.argv[1].strip()
    if not url:
        emit({"ok": False, "error": "MISSING_URL"})
        return 2

    try:
        downloaded = trafilatura.fetch_url(url)
        if not downloaded:
            emit({"ok": False, "error": "ERR_WEB_FALLBACK_PARSE_FAILED", "message": "fetch_url returned empty"})
            return 1

        markdown = trafilatura.extract(
            downloaded,
            output_format="markdown",
            include_links=True,
            include_images=False,
            include_formatting=True,
            favor_recall=True,
            deduplicate=True,
        )

        if not markdown or not markdown.strip():
            emit({"ok": False, "error": "ERR_WEB_CONTENT_EMPTY"})
            return 3

        emit({
            "ok": True,
            "url": url,
            "markdown": markdown.strip(),
            "parser": "trafilatura",
        })
        return 0
    except Exception as exc:
        emit({"ok": False, "error": "ERR_WEB_FALLBACK_PARSE_FAILED", "message": str(exc)})
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

