# dsh-video-reader 设计（2026-12-02）

把「看视频」做成一个可分享的 DSH 插件：**画面 OCR + 声音转写 + 剧情索引**。
不包含任何属于我自己的数据；用户装完只需填少量配置。

参考了 SurfCore 的两点：**能力与规则分离**、**能力清单声明**。不照搬它的四层适配器。

---

## 一、能力（只描述"能做什么"，不规定"怎么用"）

| 工具 | 输入 | 输出 | 依赖 |
|---|---|---|---|
| `video_doctor` | 无 | 环境体检报告 + 修复建议 | 无 |
| `video_ocr` | 视频文件 / B站 BV | 逐句画面文字（可全屏可底部） | python + rapidocr + ffmpeg |
| `video_asr` | 视频文件 / B站 BV | 逐句台词（分块/热词/缓存） | python + faster-whisper |
| `video_index` | 已有稿子 | 每集三句话索引 | 本插件用 DSH 模型，无需 key |

## 二、规则（放文档和人设，不写死在代码里）

- 长视频默认底部 38%；满屏飞字用 `fullscreen`
- 1080 只用于短片段（整片太慢）
- 没有登录态时只支持本地文件
- 不缓存视频流、不做预取

## 三、依赖与路径（用户自己的位置）

所有路径都可配置，默认按顺序探测：

| 配置 | 默认探测 |
|---|---|
| `pythonPath` | DSH 运行时 python → PATH python |
| `ffmpegPath` | PATH → `~/.dsh/bin` |
| `modelDir` | 插件数据目录 → 用户指定 |
| `outputDir` | `~/.dsh/transcripts` |
| `hotwordsFile` | 可选 |
| `biliCookie` | 可选，只存本地，日志不打印 |

`video_doctor` 的输出必须写清：**用的是哪个路径、要改哪个配置项**。

## 四、目录

```
dsh-video-reader/
├─ package.json          dsh.bundle.patch
├─ cordis.patch.yml      注册插件
├─ lib/index.js          注册 4 个工具 + 配置
├─ lib/config.js         路径探测与配置
├─ py/ocr.py, asr.py, index.py
├─ tests/                回归用例（见下）
└─ README.md
```

## 五、回归测试（发版门槛）

```
tests/clips/     4 段 10–20 秒样例（视觉小说 / 满屏字 / 纯音乐 / 分P）
tests/cases.json 每段期望命中句
tests/run.py     跑一遍，报 PASS/FAIL + 耗时
```

已知必须覆盖的用例（来自真实 bug）：

1. 逐字显现的句子不能被截断（「连她亲手分给你们的东西，她都记不得了」）
2. 水印不能混进正文
3. 纯音乐段不能编台词
4. 分P 只转指定页

## 六、合规

- 不内嵌任何视频内容
- 只有用户主动给的链接才会下载，看完即弃
- 沿用请求频控（间隔 + 熔断）
- README 写清「仅处理你有权访问的内容」

## 七、版本节奏

```
0.1  骨架 + doctor + 本地文件 OCR/ASR      （今晚）
0.2  B站下载 + 剧情索引                    （下一晚）
0.3  回归测试 + 去个人化 + README          （发布前）
```
