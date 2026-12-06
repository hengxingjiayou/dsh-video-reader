"""video_ocr：把视频画面里的字读出来（视觉小说 / 满屏文字 / 证据卡）

    python ocr.py --file video.mp4 --out-dir DIR [--fullscreen] [--fps 0.8]
                  [--start 0] [--end 0] [--watermark 文字 ...] [--ocr-max-width 1280]

最后一行固定输出：RESULT {"file":"...","lines":123,"preview":"..."}
依赖：opencv-python、rapidocr_onnxruntime
"""
import argparse
import difflib
import json
import os
import re
import sys
import time

import cv2
from rapidocr_onnxruntime import RapidOCR


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textlib import clean_text, merge_fragments, same_line, strip_ascii_head  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--fullscreen", action="store_true")
    ap.add_argument("--fps", type=float, default=0.8)
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--end", type=float, default=0.0)
    ap.add_argument("--watermark", action="append", default=[])
    ap.add_argument("--ocr-max-width", type=int, default=1280)
    ap.add_argument("--region", default="")
    args = ap.parse_args()

    t0 = time.time()
    cap = cv2.VideoCapture(args.file)
    if not cap.isOpened():
        print("打不开视频", file=sys.stderr)
        return 2
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
    dur = total / fps if fps else 0

    region = args.region or ("0,0,1,1" if args.fullscreen else "0,0.62,1,0.38")
    vals = [float(x) for x in region.split(",")]
    if all(v <= 1.0 for v in vals):
        x, y, rw, rh = int(vals[0] * w), int(vals[1] * h), int(vals[2] * w), int(vals[3] * h)
    else:
        x, y, rw, rh = [int(v) for v in vals]

    print(f"[info] {w}x{h} {dur/60:.1f} 分钟 · {args.fps}fps · 区域 {x},{y},{rw},{rh}", file=sys.stderr)

    if args.start:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(args.start * fps))
    step = max(1, int(round(fps / max(0.05, args.fps))))
    ocr = RapidOCR()
    rows, last, prev_small = [], "", None
    idx = 0
    seen = {}

    while True:
        ok, frame = cap.read()
        if not ok:
            break
        tsec = cap.get(cv2.CAP_PROP_POS_FRAMES) / fps
        if args.end and tsec > args.end:
            break
        if idx % step:
            idx += 1
            continue
        idx += 1
        crop = frame[y:y + rh, x:x + rw]
        if crop.size == 0:
            continue
        if crop.shape[1] > args.ocr_max_width:
            s = args.ocr_max_width / crop.shape[1]
            crop = cv2.resize(crop, (args.ocr_max_width, max(1, int(crop.shape[0] * s))), interpolation=cv2.INTER_AREA)

        small = cv2.resize(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY), (96, 32))
        if prev_small is not None and float(cv2.absdiff(small, prev_small).mean()) < 0.25:
            prev_small = small
            continue
        prev_small = small

        res, _ = ocr(crop)
        if not res:
            continue
        text = clean_text(" ".join(r[1] for r in res if r[1]))
        text = " ".join(text.split())
        if len(text) < 2:
            continue

        decision = same_line(last, text)
        if decision == "replace":
            rows[-1] = (rows[-1][0], text)
            last = text
            continue
        if decision == "skip":
            continue
        last = text
        rows.append((tsec, text))
        for ln in text.split():
            if re.fullmatch(r"[A-Za-z0-9_.\-]{3,24}", ln):
                seen[ln] = seen.get(ln, 0) + 1

    cap.release()
    rows = merge_fragments(rows)

    if rows:
        freq = sorted([(c, w_) for w_, c in seen.items() if c >= 6], reverse=True)[:20]
        wm = [w_ for _, w_ in freq if len(w_) >= 6]
        manual = [w_ for w_ in args.watermark if w_.strip()]
        short_freq = {}
        for sec, t in rows:
            if len(t) <= 8:
                short_freq[t] = short_freq.get(t, 0) + 1
        auto_short = {k for k, v in short_freq.items() if v >= 8 and len(k) <= 8}
        tail = {}
        for sec, t in rows:
            if len(t) > 10:
                for k in (t[-6:], t[-4:]):
                    tail[k] = tail.get(k, 0) + 1
        auto_tail = {k for k, v in tail.items() if v >= max(10, len(rows) * 0.12) and len(k) >= 3}

        cleaned = []
        for sec, t in rows:
            t = strip_ascii_head(t) if re.match(r"^[A-Za-z]", t) else t
            for w_ in wm:
                if w_ in t:
                    t = re.sub(re.escape(w_) + r"[A-Za-z0-9_]*", "", t)
            for w_ in manual:
                t = t.replace(w_, "")
            if t.strip() in auto_short:
                t = ""
            for k in sorted(auto_tail, key=len, reverse=True):
                if t.endswith(k) and len(t) - len(k) >= 6:
                    t = t[: -len(k)]
            t = " ".join(t.split())
            if len(re.findall(r"[\u4e00-\u9fff]", t)) >= 2 or (not t.isascii() and len(t) >= 6):
                cleaned.append((sec, t))
        rows = cleaned

    os.makedirs(args.out_dir, exist_ok=True)
    tag = os.path.splitext(os.path.basename(args.file))[0][:60] or "video"
    out_path = os.path.join(args.out_dir, f"{tag}.ocr.txt")
    with open(out_path, "w", encoding="utf-8") as f:
        for sec, t in rows:
            m, s = divmod(int(sec), 60)
            f.write(f"{m:02d}:{s:02d}  {t}\n")

    preview = "\n".join(f"{int(s)//60:02d}:{int(s)%60:02d}  {t[:40]}" for s, t in rows[:8])
    print(f"（{dur/60:.1f} 分钟，{len(rows)} 行，用了 {time.time()-t0:.0f} 秒；存到 {out_path}）", file=sys.stderr)
    print("RESULT " + json.dumps({"file": out_path, "lines": len(rows), "preview": preview}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
