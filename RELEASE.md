# 发布清单（dsh-video-reader 0.1.0）

## 一、名字

```
dsh-video-reader   ✅ npm 上还没人用（2026-12-06 查过）
```

如果哪天被占，备选：`dsh-video-read`、`@<你的名字>/dsh-video-reader`。

## 二、发之前跑一遍

```bash
cd <项目目录>

# 1. 测试
python tests\test_textlib.py          # 应显示 OK (11 tests)

# 2. 打包并检查内容
pnpm pack --pack-destination %TEMP%\vrpack
tar -tzf %TEMP%\vrpack\dsh-video-reader-0.1.0.tgz

# 3. 确认没有个人痕迹（应无输出）
findstr /S /I /C:"<你的用户目录>" /C:"<项目目录>" /C:"sk-" /C:"SESSDATA" /C:"923569094" lib\*.js py\*.py README.md docs\*.md locale\*.json
```

## 三、发布

```bash
npm login                 # 首次需要
npm publish --access public
```

发完检查：

```bash
npm view dsh-video-reader version
```

## 四、发布说明（可直接贴到市场/GitHub）

**中文**

> **看视频：把画面和声音都读成文字**
>
> 有些视频的重点不在看，在读——视觉小说的对话框、推理游戏的满屏飞字、几小时的长录像。
> 这个插件把画面文字逐句 OCR、把声音转成台词，再整理成每集可查的索引。
>
> - `video_doctor`：缺什么、怎么装，一条条说清
> - `video_ocr`：整帧/底部两种模式，自带水印剥离与逐字显现合并
> - `video_asr`：本地 whisper，长音频自动分块，不会卡死在复读里
> - `video_index`：不调模型、不花钱的每集索引
>
> 支持本地文件，也支持直接给 B 站链接（可选 cookie，仅存本地）。
> 全部本地运行，不上传任何内容。

**English**

> **Read videos as text.** OCR the on-screen text, transcribe the audio, and index each episode — built for visual novels and flying-caption trials, and for long recordings you would rather read.
> Four tools, local-first, no API key needed for indexing. Accepts local files or a bilibili link (optional cookie, stored locally only).

## 五、发完之后

1. 在 DSH 里从市场装一遍（验证真实安装路径）
2. 跑 `video_doctor` + 一个短 B 站视频
3. 如果有人报依赖问题，优先看 `video_doctor` 的输出，不做猜测

## 六、还没做的（0.2 计划）

- 长视频进度回调（现在跑 40 分钟没有任何中间输出）
- `--ocr-max-width` 暴露成参数
- 视频号 / 分P 自动识别（现在要自己填 `page`）
