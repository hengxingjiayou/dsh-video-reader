"""video_asr：把视频里的声音转成台词

    python asr.py --file video.mp4 --out-dir DIR [--lang zh] [--model small|medium]
                  [--model-dir DIR] [--hotwords FILE]

要点：
  · 每 8 分钟切一块各自解码（整段解码一旦卡进复读，后面的音频会被吃掉）
  · condition_on_previous_text=False（避免自我复读）
  · 过滤静音段的幻觉 + 连续重复合并
  · 模型缺了会明确告诉你放哪

最后一行固定输出：RESULT {"file":"...","lines":123,"preview":"..."}
依赖：faster-whisper、soundfile
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

FFMPEG = os.environ.get("FFMPEG") or "ffmpeg"
CHUNK_SEC = 8 * 60


def to_wav(src, tmpdir):
    os.makedirs(tmpdir, exist_ok=True)
    wav = os.path.join(tmpdir, os.path.splitext(os.path.basename(src))[0] + "_16k.wav")
    subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-i", src,
                    "-ar", "16000", "-ac", "1", "-y", wav], check=True, timeout=3600)
    return wav


def load_hotwords(p, lang):
    if not p or not os.path.exists(p):
        return None
    try:
        j = json.load(open(p, encoding="utf-8"))
    except Exception:
        return None
    if isinstance(j, list):
        words = j
    elif isinstance(j, dict):
        words = list(j.get(lang or "", []) or []) or [w for v in j.values() if isinstance(v, list) for w in v]
    else:
        return None
    words = [str(w).strip() for w in words if str(w).strip()]
    return (" " + " ".join(words) + " ") if words else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--lang", default="")
    ap.add_argument("--model", default="small", choices=["small", "medium"])
    ap.add_argument("--model-dir", default="")
    ap.add_argument("--hotwords", default="")
    args = ap.parse_args()

    import soundfile as sf
    from faster_whisper import WhisperModel

    # 繁转简：whisper 对中文有时会输出繁体，这里统一成简体（装不上就跳过）
    try:
        from opencc import OpenCC
        _cc = OpenCC("t2s")
    except Exception:
        _cc = None

    def to_simp(t):
        if _cc and (not args.lang or args.lang == "zh"):
            try:
                return _cc.convert(t)
            except Exception:
                return t
        return t

    t0 = time.time()
    mdir = os.path.join(args.model_dir, f"whisper-{args.model}") if args.model_dir else ""
    if not mdir or not os.path.isdir(mdir):
        print(f"找不到模型目录：{mdir or '(未配置)'}\n"
              f"  把 faster-whisper 的 {args.model} 模型放到 <modelDir>/whisper-{args.model}/",
              file=sys.stderr)
        return 2

    wav = to_wav(args.file, os.path.join(args.out_dir, "tmp"))
    d, sr = sf.read(wav, dtype="float32")
    total_sec = len(d) / sr
    model = WhisperModel(mdir, device="cpu", compute_type="int8")
    hot = load_hotwords(args.hotwords, args.lang)
    opts = dict(
        language=args.lang or None,
        beam_size=5,
        vad_filter=True,
        condition_on_previous_text=False,
        compression_ratio_threshold=2.0,
        log_prob_threshold=-1.0,
        no_speech_threshold=0.6,
        temperature=[0.0, 0.2, 0.4],
        hallucination_silence_threshold=2.0,
        language_detection_threshold=0.8,
        language_detection_segments=3,
    )
    if hot:
        opts["hotwords"] = hot

    def decode(part):
        segs, _ = model.transcribe(part, **opts)
        out = []
        for s in segs:
            t = to_simp(" ".join((s.text or "").split()))
            if not t:
                continue
            core = t.strip("。，、…！？ 　")
            if len(core) >= 8 and len(set(core)) <= 2:
                continue
            nsp = getattr(s, "no_speech_prob", 0) or 0
            if nsp > 0.85 and len(core) <= 4:
                continue
            out.append((round(s.start, 1), t))
        return out

    rows = []
    if total_sec > CHUNK_SEC * 1.2:
        off = 0.0
        while off < total_sec - 1.0:
            a = int(off * sr)
            b = min(len(d), int((off + CHUNK_SEC) * sr))
            print(f"[chunk] {off/60:.1f}-{min(total_sec, off+CHUNK_SEC)/60:.1f} 分钟", file=sys.stderr)
            for st, t in decode(d[a:b]):
                rows.append((st + off, t))
            off += CHUNK_SEC
    else:
        rows = decode(d)

    # 连续重复最多留两条（同一句被切帧重复识别时）
    dedup = []
    for sec, t in rows:
        if dedup and dedup[-1][1] == t and dedup[-1][2] >= 2:
            dedup[-1][2] += 1
            continue
        if dedup and dedup[-1][1] == t:
            dedup[-1][2] += 1
        else:
            dedup.append([sec, t, 1])
    rows = [(it[0], it[1]) for it in dedup]

    os.makedirs(args.out_dir, exist_ok=True)
    tag = os.path.splitext(os.path.basename(args.file))[0][:60] or "video"
    out_path = os.path.join(args.out_dir, f"{tag}.asr.txt")
    with open(out_path, "w", encoding="utf-8") as f:
        for sec, t in rows:
            m, s = divmod(int(sec), 60)
            f.write(f"{m:02d}:{s:02d}  {t}\n")

    preview = "\n".join(f"{int(s)//60:02d}:{int(s)%60:02d}  {t[:40]}" for s, t in rows[:8])
    print(f"（{total_sec/60:.1f} 分钟，{len(rows)} 句，用了 {time.time()-t0:.0f} 秒；存到 {out_path}）", file=sys.stderr)
    print("RESULT " + json.dumps({"file": out_path, "lines": len(rows), "preview": preview}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
