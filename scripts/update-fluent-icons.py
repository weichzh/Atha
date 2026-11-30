#!/usr/bin/env python3
"""Refresh the approved Microsoft SVG subset, or check its offline projections."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import urlopen
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "reader/assets/fluent-icons.json"
TEMPLATE = ROOT / "reader/atha-reader.html"
WARNING_SVG = ROOT / "reader/assets/fluent-warning.svg"
STATIC_PREFERENCES = ROOT / "reader/web/preferences.mjs"
REVISION = "9e9a1766ae48f4a138fed896b25a59a5f6619230"
UPSTREAM = f"https://raw.githubusercontent.com/microsoft/fluentui-system-icons/{REVISION}"
NS = "{http://www.w3.org/2000/svg}"

# Use the 20 px optical design where available; nearby wrappers retain their existing dimensions.
ICONS = {
    "add": "add",
    "arrow-down": "arrow_down",
    "arrow-download": "arrow_download",
    "arrow-left": "arrow_left",
    "arrow-maximize": "arrow_maximize",
    "arrow-minimize": "arrow_minimize",
    "arrow-reply": "arrow_reply",
    "arrow-reset": "arrow_reset",
    "arrow-right": "arrow_right",
    "arrow-sort": "arrow_sort",
    "arrow-up": "arrow_up",
    "arrow-up-right": "arrow_up_right",
    "arrow-upload": "arrow_upload",
    "battery-0": "battery_0",
    "book": "book",
    "book-open": "book_open",
    "bookmark": "bookmark",
    "bookmark-filled": "bookmark",
    "checkmark": "checkmark",
    "checkmark-circle": "checkmark_circle",
    "checkmark-square": "checkmark_square",
    "chevron-down": "chevron_down",
    "chevron-left": "chevron_left",
    "chevron-right": "chevron_right",
    "chevron-up": "chevron_up",
    "circle": "circle",
    "circle-filled": "circle",
    "code": "code",
    "comment": "comment",
    "comment-add": "comment_add",
    "dark-theme": "dark_theme",
    "delete": "delete",
    "desktop": "desktop",
    "dismiss": "dismiss",
    "edit": "edit",
    "error-circle": "error_circle",
    "folder": "folder",
    "folder-arrow-right": "folder_arrow_right",
    "gauge": "gauge",
    "grid": "grid",
    "heart": "heart",
    "heart-filled": "heart",
    "highlight": "highlight",
    "history": "history",
    "image": "image",
    "layout-column-two": "layout_column_two",
    "layout-row-two": "layout_row_two",
    "library": "library",
    "library-filled": "library",
    "lightbulb": "lightbulb",
    "link": "link",
    "list": "list",
    "more-horizontal": "more_horizontal",
    "palette": "color",
    "save": "save",
    "search": "search",
    "settings": "settings",
    "settings-filled": "settings",
    "slide-settings": "slide_settings",
    "sparkle": "sparkle",
    "sparkle-filled": "sparkle",
    "storage": "database",
    "tag": "tag",
    "text-bold": "text_bold",
    "text-bullet-list": "text_bullet_list",
    "text-bullet-list-tree": "text_bullet_list_tree",
    "text-font": "text_font",
    "text-header-2": "text_header_2",
    "text-italic": "text_italic",
    "text-quote": "text_quote",
    "weather-moon": "weather_moon",
    "weather-sunny": "weather_sunny",
    "warning": "warning",
    "copy": "copy",
    "translate": "translate",
    "book-letter": "book_letter",
}


def download_icon(item):
    key, asset = item
    weight = "filled" if key.endswith("-filled") else "regular"
    folder = " ".join(part.capitalize() for part in asset.split("_"))
    for size in (20, 24, 16):
        source = f"assets/{folder}/SVG/ic_fluent_{asset}_{size}_{weight}.svg"
        try:
            with urlopen(f"{UPSTREAM}/{quote(source)}", timeout=18) as response:
                root = ElementTree.fromstring(response.read())
        except HTTPError as error:
            if error.code == 404:
                continue
            raise
        if root.tag != f"{NS}svg" or root.attrib["viewBox"] != f"0 0 {size} {size}":
            raise ValueError(f"Unexpected SVG bounds: {source}")
        paths = []
        for path in root:
            if path.tag != f"{NS}path" or set(path.attrib) - {"d", "fill", "fill-rule", "clip-rule"}:
                raise ValueError(f"Unexpected SVG structure: {source}")
            if not re.fullmatch(r"[Mm][0-9 .,+aAcChHlLmMqQsStTvVzZeE-]+", path.attrib["d"]):
                raise ValueError(f"Unexpected SVG path data: {source}")
            if any(path.get(rule) not in (None, "evenodd", "nonzero") for rule in ("fill-rule", "clip-rule")):
                raise ValueError(f"Unexpected SVG fill rule: {source}")
            paths.append({attr: path.attrib[attr] for attr in ("d", "fill-rule", "clip-rule") if attr in path.attrib})
        if not paths:
            raise ValueError(f"Missing SVG paths: {source}")
        return key, {"source": source, "size": size, "paths": paths}
    raise ValueError(f"Fluent asset missing: {key} ({asset}, {weight})")


def serialize_icons(icons):
    entries = ",\n".join(f"    {json.dumps(key)}: {json.dumps(data)}" for key, data in sorted(icons.items()))
    return '{\n  "revision": "' + REVISION + '",\n  "icons": {\n' + entries + "\n  }\n}\n"


def shapes(icon):
    return "".join(
        "<path " + " ".join(f'{key}="{value}"' for key, value in path.items()) + "/>"
        for path in icon["paths"]
    )


def replace_block(text, leading, trailing, inner):
    before, mark, rest = text.partition(leading)
    _, closing, after = rest.partition(trailing)
    if not mark or not closing:
        raise ValueError(f"Missing projection markers: {leading}")
    return before + leading + inner + trailing + after


def projections(icons):
    template = TEMPLATE.read_text()
    begin, end = "<!-- fluent-icons:start -->", "<!-- fluent-icons:end -->"
    usages = template + STATIC_PREFERENCES.read_text()
    names = sorted(set(re.findall(r'"#atha-fluent-([a-z\d-]+)"', usages)))
    if not names:
        raise ValueError("Legacy reader uses no Fluent symbols")
    symbols = "\n".join(
        f'      <symbol id="atha-fluent-{name}" viewBox="0 0 {icons[name]["size"]} {icons[name]["size"]}" fill="currentColor">'
        f'{shapes(icons[name])}</symbol>' for name in names
    )
    svg = '\n    <svg width="0" height="0" aria-hidden="true" class="fluent-icon-sprite">\n'
    yield TEMPLATE, replace_block(template, begin, end, svg + symbols + "\n    </svg>\n    ")

    warning = icons["warning"]
    yield WARNING_SVG, (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {warning["size"]} {warning["size"]}">'
        f"{shapes(warning)}</svg>\n"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--refresh", action="store_true", help="Read SVGs from the pinned upstream GitHub revision")
    mode.add_argument("--sync", action="store_true", help="Regenerate the static reader from the local catalog")
    mode.add_argument("--check", action="store_true", help="Verify committed projections without network access")
    args = parser.parse_args()
    if args.refresh:
        with ThreadPoolExecutor(max_workers=12) as pool:
            icons = dict(pool.map(download_icon, sorted(ICONS.items())))
    else:
        catalog = json.loads(CATALOG.read_text())
        icons = catalog["icons"]
        if catalog["revision"] != REVISION or icons.keys() != ICONS.keys():
            raise SystemExit("Fluent catalog differs from the pinned source inventory; run --refresh")
    for path, content in [(CATALOG, serialize_icons(icons)), *projections(icons)]:
        if path.exists() and path.read_text() == content:
            continue
        if args.check:
            raise SystemExit(f"Stale Fluent projection: {path.relative_to(ROOT)}")
        path.write_text(content)
    print(f"Fluent catalog: {len(icons)} entries; static reader and warning synchronized")


if __name__ == "__main__":
    main()
