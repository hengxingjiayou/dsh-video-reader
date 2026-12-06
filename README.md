# dsh-video-reader

看视频：把画面文字 OCR、声音转写、整理成每集索引（DSH 插件）

Turn a video into text you can read: **on-screen text OCR**, **audio transcription**, and a **per-episode index** — all local.

Made for the kind of video where the story lives in text boxes or flying captions (visual novels, Danganronpa-style trials), and for long episodes where you would rather read a script than watch.

> 一开始是为我家那条鱼做的：她要陪我看几十集的推理游戏录像，靠音频听不完，靠截图看不过来。后来发现这东西对谁都适用，就整理成一个插件。

## Tools

| Tool | What it does |
| --- | --- |
| `video_doctor` | Checks python / ffmpeg / OCR / whisper / models / output dir. Every failure comes with the exact fix. |
| `video_ocr` | Reads on-screen text. `fullscreen` for whole-frame text, default reads the bottom 38% (dialogue area). Watershort strip, progressive-reveal merge, fragment joining. |
| `video_asr` | Transcribes speech locally with faster-whisper. Long audio is decoded in 8-minute chunks so one loop cannot eat the rest. Simplified Chinese output. |
| `video_index` | Builds a free, model-less index of everything already transcribed: first/last lines, character names, evenly sampled quotes. |

`video_ocr` and `video_asr` accept either a local `file` or a bilibili `bv` (number or link); B站 media is downloaded on demand and cached.

## Requirements

- Python 3.10+ (DSH's bundled runtime works)
- ffmpeg on PATH (or set `ffmpegPath`)
- `pip install rapidocr_onnxruntime opencv-python` for OCR
- `pip install faster-whisper soundfile opencc-python-reimplemented` for ASR
- A faster-whisper model under `<modelDir>/whisper-small` (or `whisper-medium`)

`video_doctor` tells you exactly which of these is missing and which setting to change.

## Configuration

Edit `~/.dsh/video-reader.json` (created on first use):

```json
{
  "pythonPath": "",
  "ffmpegPath": "",
  "extraPythonPath": "",
  "modelDir": "",
  "outputDir": "~/.dsh/transcripts",
  "biliCookie": "",
  "biliCookieFile": ""
}
```

- `extraPythonPath`: extra `PYTHONPATH` for the python subprocess, e.g. when the packages live in a venv or a custom directory.
- `biliCookie` / `biliCookieFile`: only needed for higher-quality or login-only videos. Accepts a cookie string, or a JSON file with `sessdata` / `bili_jct` / `buvid3`. **Stored locally only; never logged.**
- `outputDir`: where transcripts and the index are written.

## Notes and limits

- Videos are downloaded only when you ask for that specific `bv`; nothing is prefetched or cached beyond the one file in `outputDir/tmp`.
- OCR speed is roughly 1–2 minutes of CPU per 1 minute of video at low quality; higher `quality` costs more time for little accuracy gain.
- This tool only processes content you have the right to access. It ships no media and no credentials.

## License

MIT.