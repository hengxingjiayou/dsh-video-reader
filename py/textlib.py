"""画面文字清洗与合并的纯函数（方便单测，不依赖 opencv/OCR 模型）

2026-12-06 从 ocr.py 抽出来。回归用例见 tests/test_textlib.py。
"""
import difflib
import re


def strip_ascii_head(t):
    """去掉行首反复出现的英文水印词（SunaookamiRukari 之类），便于比较两帧。"""
    t = (t or "").strip()
    while True:
        m = re.match(r"^[A-Za-z0-9_.\-:]{4,}\s+", t)
        if not m:
            break
        t = t[m.end():]
    return t.strip()


def clean_text(t):
    """去掉界面噪声：尾部的 Auto、行首 ABCD 字母标记。"""
    t = (t or "").replace(" Auto", "").replace(" AUTO", "").strip()
    while len(t) > 1 and t[0] in "ABCD" and t[1] in " 　":
        t = t[2:].strip()
    return t


def same_line(prev, cur, prev_sec=None, cur_sec=None):
    """判断两帧是不是同一句：返回 'replace'（用 cur 替 prev）、'skip' 或 None。

    逐字显现时，后一帧是前一帧的延长；水印前缀每帧都不同，所以先剥掉再比。
    """
    a, b = strip_ascii_head(prev), strip_ascii_head(cur)
    if not a or not b:
        return None
    if a == b:
        return "skip"
    ratio = difflib.SequenceMatcher(None, a, b).ratio()
    # 先处理"变短"：cur 是 prev 的前缀/子串 → 只是还没写完，跳过
    if a.startswith(b) or b in a:
        return "skip"
    # 再处理"变长"：cur 以 prev 开头或包含 prev → 用更长的那句替换
    if b.startswith(a) or a in b or (len(b) > len(a) and ratio > 0.72):
        return "replace"
    if len(a) > len(b) and ratio > 0.72:
        return "skip"
    if ratio > 0.9:
        return "skip"
    return None


def merge_fragments(rows):
    """只接'明显没说完'的句子：上一句以逗号/顿号/冒号结尾，且下一句不像新说话人。"""
    out = []
    for sec, t in rows:
        t = (t or "").strip()
        if not t:
            continue
        if out:
            psec, pt = out[-1]
            gap = sec - psec
            cont = pt.endswith(("，", "、", "："))
            speaker = re.match(r"^[\u4e00-\u9fff]{2,5}(?:\s|$)", t)
            label = t.startswith(("图鉴", "证物", "规则", "记录", "人物"))
            dup = t[:6] and t[:6] in pt
            if gap <= 6 and cont and not speaker and not label and not dup and len(t) >= 4:
                out[-1] = (psec, pt + t)
                continue
        out.append((sec, t))
    return out
