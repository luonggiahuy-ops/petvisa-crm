#!/usr/bin/env python3
"""Sinh web/v44-dark.css (chế độ tối) từ toàn bộ CSS sáng của app.

Cách làm: đọc lần lượt các file CSS theo thứ tự trong index.html, lấy mọi khai báo
có màu (color, background, border, box-shadow, outline, fill, stroke, biến --x …),
đổi từng màu sang bản tối rồi ghi lại dưới tiền tố html[data-theme="dark"].
Giữ nguyên thứ tự + @media, nên luật nào thắng ở chế độ sáng cũng thắng ở chế độ tối.

Chạy lại mỗi khi sửa CSS:  python3 scripts/gen-dark.py
"""
import colorsys, re, sys, pathlib
import tinycss2

ROOT = pathlib.Path(__file__).resolve().parent.parent / "web"
OUT = ROOT / "v44-dark.css"
PFX = 'html[data-theme="dark"]'

COLOR_PROPS = re.compile(r"^(color|background(-color|-image)?|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration-color|column-rule-color|--.*)$")
HEX = re.compile(r"#([0-9a-fA-F]{3,8})\b")
RGB = re.compile(r"rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?))?\s*\)")
NAMED = {"white": (255, 255, 255), "black": (0, 0, 0)}

# nền tối hơi ấm, hợp tông cam của app
BG_DARK = (0.075, 0.30)   # (độ sáng nền thấp nhất, bão hoà tối đa)

def to_dark(r, g, b, ctx):
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    if ctx == "shadow":
        return (0, 0, 0)
    if ctx == "fg" and l > 0.9:
        return (r, g, b)        # chữ trắng ở chế độ sáng luôn nằm trên nền màu → giữ trắng
    if s < 0.06:
        h, s = 0.075, 0.22      # xám / trắng trung tính → ám ấm nhẹ cho hợp tông
    accent = s > 0.45 and 0.28 < l < 0.68
    if accent:
        # màu nhấn (cam, đỏ, xanh…): giữ sắc, sáng hơn một chút để đọc được trên nền tối
        l2 = min(0.72, max(l, 0.58)) if ctx == "fg" else min(l, 0.5)
        s2 = min(s, 0.85)
    else:
        if l >= 0.5:            # nền / viền sáng → tối
            l2 = BG_DARK[0] + (1 - l) * 0.55
            s2 = min(s, BG_DARK[1]) if s > 0.05 else s
        else:                   # chữ đậm → sáng
            l2 = 0.93 - l * 0.55
            s2 = min(s, 0.35)
        if ctx == "fg" and l2 < 0.6:
            l2 = 0.6 + (l2 * 0.3)
    r2, g2, b2 = colorsys.hls_to_rgb(h, l2, s2)
    return (round(r2 * 255), round(g2 * 255), round(b2 * 255))

def ctx_of(prop):
    p = prop.lower()
    if p in ("box-shadow", "text-shadow"):
        return "shadow"
    if p in ("color", "fill", "stroke", "caret-color", "text-decoration-color"):
        return "fg"
    if p.startswith("--"):
        n = p
        if any(k in n for k in ("ink", "heading", "muted", "text", "fg")):
            return "fg"
        if "shadow" in n:
            return "shadow"
        return "bg"
    return "bg"

def fmt(rgb, a=None):
    if a is None:
        return "#%02x%02x%02x" % rgb
    return "rgba(%d, %d, %d, %s)" % (*rgb, a)

def map_value(val, ctx):
    changed = False
    def hx(m):
        nonlocal changed
        h = m.group(1)
        if len(h) in (3, 4):
            h = "".join(c * 2 for c in h)
        if len(h) not in (6, 8):
            return m.group(0)
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        a = None
        if len(h) == 8:
            a = round(int(h[6:8], 16) / 255, 3)
        changed = True
        out = to_dark(r, g, b, ctx)
        if ctx == "shadow" and a is not None:
            a = min(1, a * 2.2)
        return fmt(out, a)
    def rg(m):
        nonlocal changed
        r, g, b = (float(m.group(i)) for i in (1, 2, 3))
        a = m.group(4)
        changed = True
        out = to_dark(int(r), int(g), int(b), ctx)
        if a is not None:
            av = float(a[:-1]) / 100 if a.endswith("%") else float(a)
            if ctx == "shadow":
                av = min(1, av * 2.2)
            elif (r + g + b) / 3 > 200 and av >= 0.5:
                av = max(av, 0.92)   # thẻ "kính trắng" → thẻ tối gần đặc
            return fmt(out, round(av, 3))
        return fmt(out)
    v = HEX.sub(hx, val)
    v = RGB.sub(rg, v)
    def nm(m):
        nonlocal changed
        changed = True
        return fmt(to_dark(*NAMED[m.group(1).lower()], ctx))
    v = re.sub(r"(?<![-\w#])(white|black)(?![-\w])", nm, v, flags=re.I)
    return v if changed else None

def prefix_selector(sel):
    out = []
    for part in sel.split(","):
        p = part.strip()
        if not p:
            continue
        if p in (":root", "html"):
            out.append(PFX)
        elif p.startswith("html"):
            out.append(PFX + p[4:])
        elif p.startswith(":root"):
            out.append(PFX + p[5:])
        elif p.startswith("body") or p.startswith("*") or p[0] in ".#[:" or p[0].isalpha():
            out.append(PFX + " " + p)
        else:
            out.append(PFX + " " + p)
    return ", ".join(out)

def process(rules, depth=0):
    chunks = []
    for r in rules:
        if r.type == "qualified-rule":
            sel = tinycss2.serialize(r.prelude).strip()
            if "@" in sel or not sel:
                continue
            decls = tinycss2.parse_declaration_list(r.content, skip_whitespace=True, skip_comments=True)
            outd = []
            for d in decls:
                if d.type != "declaration":
                    continue
                if not COLOR_PROPS.match(d.lower_name):
                    continue
                val = tinycss2.serialize(d.value).strip()
                if "url(" in val:
                    continue
                nv = map_value(val, ctx_of(d.lower_name))
                if nv is None:
                    # không có màu cụ thể (transparent, none, var(--x)…) vẫn ghi lại để giữ đúng thứ tự ưu tiên
                    if d.lower_name.startswith("--"):
                        continue
                    nv = val
                outd.append(f"{d.name}: {nv}{' !important' if d.important else ''}")
            if outd:
                chunks.append(f"{prefix_selector(sel)} {{ {'; '.join(outd)}; }}")
        elif r.type == "at-rule" and r.lower_at_keyword in ("media", "supports") and r.content is not None:
            inner = process(tinycss2.parse_rule_list(r.content, skip_whitespace=True, skip_comments=True), depth + 1)
            if inner:
                chunks.append(f"@{r.at_keyword} {tinycss2.serialize(r.prelude).strip()} {{\n{inner}\n}}")
    return "\n".join(chunks)

def main():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    files = [f for f in re.findall(r'href="/([^"]+\.css)"', html) if f not in ("v44-dark.css", "v44-dark-fix.css")]
    parts = ["/* TỰ SINH bởi scripts/gen-dark.py — không sửa tay; sửa trong v44-dark-fix.css */",
             f'{PFX} {{ color-scheme: dark; }}']
    for f in files:
        src = (ROOT / f).read_text(encoding="utf-8")
        rules = tinycss2.parse_stylesheet(src, skip_whitespace=True, skip_comments=True)
        body = process(rules)
        if body:
            parts.append(f"/* ---- {f} ---- */\n{body}")
    OUT.write_text("\n".join(parts) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT.parent)}: {OUT.stat().st_size // 1024} KB from {len(files)} files")

if __name__ == "__main__":
    main()
