// dsh-video-reader —— 把视频读成文字：画面 OCR + 声音转写 + 剧情索引
//
// 0.1：video_doctor（环境体检）+ video_ocr / video_asr / video_index 的工具骨架。
// 设计见 DESIGN.md：能力与规则分离，路径全部可配置、可自动探测。
import { execFile } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { biliCookie, findFfmpeg, findModelDir, findPython, loadConfig, outputDir, pythonEnv } from './config.js'
import { download, parseBv, playUrls, videoInfo } from './bili.js'

export const name = 'dsh-video-reader'
export const inject = ['tools']

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PY_DIR = path.join(HERE, '..', 'py')

function run(cmd, args, { timeout = 180000, env = {} } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, env: { ...process.env, ...env }, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err?.code ?? 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

function pyCheck(py, code, env = {}) {
  return run(py, ['-c', code], { timeout: 20000, env })
}

/**
 * 把 BV / 链接变成本地文件；已经下过就复用。
 * kind: 'video'（OCR 用）或 'audio'（ASR 用，体积小很多）
 */
async function resolveMedia(args, cfg, kind) {
  const fs = await import('node:fs')
  let file = String(args.file || '')
  if (file) return { file }
  const bv = parseBv(args.bv || '')
  if (!bv) return { error: '要么给 file（本地路径），要么给 bv（BV 号或视频链接）' }
  const ff = findFfmpeg(cfg)
  if (!ff.path) return { error: '下载 B 站视频需要 ffmpeg：先跑 video_doctor' }
  let info
  try {
    info = await videoInfo(bv, biliCookie(cfg))
  } catch (e) {
    return { error: `取视频信息失败：${String(e.message).slice(0, 200)}（没登录时部分视频拿不到，可在配置里填 biliCookie）` }
  }
  const pages = info.pages || []
  const page = Math.max(1, Math.min(pages.length, Number(args.page || 1)))
  const cid = pages[page - 1]?.cid
  if (!cid) return { error: '拿不到分P信息' }
  let urls
  try {
    urls = await playUrls(bv, cid, biliCookie(cfg), Number(args.quality || 360))
  } catch (e) {
    return { error: String(e.message).slice(0, 200) }
  }
  const stream = kind === 'audio' ? (urls.audio || urls.video) : (urls.video || urls.audio)
  if (!stream) return { error: '这个视频没有可下载的音视频流' }
  const dir = path.join(outputDir(cfg), 'tmp')
  try { fs.mkdirSync(dir, { recursive: true }) } catch {}
  const ext = kind === 'audio' ? '.m4a' : '.mp4'
  const out = path.join(dir, `${bv}-p${page}${ext}`)
  if (!fs.existsSync(out) || fs.statSync(out).size < 1024) {
    try {
      await download(stream.baseUrl, out, ff.path, biliCookie(cfg))
    } catch (e) {
      return { error: `下载失败：${String(e.message).slice(0, 200)}` }
    }
  }
  return { file: out, title: info.title }
}

export function apply(ctx, rawConfig = {}) {
  const getCfg = () => loadConfig(rawConfig)

  // ── video_doctor ─────────────────────────────────────────────────────────
  ctx.effect(() => ctx.tools.register({
    name: 'video_doctor',
    description: '检查看视频所需的环境（python / ffmpeg / OCR / 转写 / 模型 / 输出目录），返回每一项的状态、用到的路径，以及缺失时该改哪个配置项。装完或报错时先跑它。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          checks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                item: { type: 'string' },
                status: { type: 'string' },
                detail: { type: 'string' },
                fix: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.checks.map((c) => `${c.status === 'ok' ? '✓' : '✗'} ${c.item}：${c.detail}${c.fix ? ' → ' + c.fix : ''}`).join('\n') }],
    },
    async execute() {
      const cfg = getCfg()
      const checks = []
      const add = (item, ok, detail, fix) => checks.push({ item, status: ok ? 'ok' : 'missing', detail, fix: ok ? '' : fix })

      const py = findPython(cfg)
      add('python', !!py.path, py.path || '没找到', '在插件配置里填 pythonPath（指向 python.exe）')

      const ff = findFfmpeg(cfg)
      add('ffmpeg', !!ff.path, ff.path || '没找到', '装 ffmpeg 并放进 PATH，或配置 ffmpegPath')

      const model = findModelDir(cfg)
      add('模型目录', true, `${model.path}（${model.source}）`, '配置 modelDir')

      if (cfg.extraPythonPath) checks.push({ item: '额外 PYTHONPATH', status: 'ok', detail: cfg.extraPythonPath, fix: '' })
      const out = outputDir(cfg)
      let writable = false
      try {
        const fs = await import('node:fs')
        fs.writeFileSync(path.join(out, '.write-test'), 'ok')
        fs.unlinkSync(path.join(out, '.write-test'))
        writable = true
      } catch {}
      add('输出目录', writable, out, '配置 outputDir 到一个可写目录')

      if (py.path) {
        const mods = [
          ['rapidocr_onnxruntime', '画面 OCR'],
          ['faster_whisper', '声音转写'],
          ['soundfile', '读音频'],
          ['cv2', '读视频帧'],
        ]
        for (const [mod, label] of mods) {
          const r = await pyCheck(py.path, `import ${mod}`, pythonEnv(cfg))
          add(`${label}（${mod}）`, r.ok, r.ok ? '已安装' : String(r.stderr || '').split('\n').slice(-2).join(' ').slice(0, 160), `用同一个 python 执行：pip install ${mod === 'cv2' ? 'opencv-python' : mod}`)
        }
        const mdir = path.join(model.path, 'whisper-small')
        const r = await pyCheck(py.path, `import os;print(os.path.isdir(r"${mdir}"))`, pythonEnv(cfg))
        const has = r.stdout.trim().endsWith('True')
        add('whisper 模型', has, has ? mdir : `${mdir} 不存在`, '把 faster-whisper 的 small 模型放到 modelDir/whisper-small，或留空只做画面 OCR')
      }

      const ok = checks.every((c) => c.status === 'ok')
      return { ok, checks }
    },
  }), 'video-reader:doctor')

  // ── video_ocr ────────────────────────────────────────────────────────────
  ctx.effect(() => ctx.tools.register({
    name: 'video_ocr',
    description: '读视频「画面里的字」：把字幕、对话框、满屏飞字逐句 OCR 出来（视觉小说、文字游戏、证据卡）。支持 fullscreen（整帧）与 bottom（只读下方对话区）。输出带时间码的文本文件，返回路径与前几行。',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: '本地视频文件路径（和 bv 二选一）' },
        bv: { type: 'string', description: 'B站 BV 号或视频链接（和 file 二选一）' },
        page: { type: 'number', description: '分P 页码，默认 1' },
        quality: { type: 'number', description: 'B站下载清晰度，默认 360；越大越慢' },
        fullscreen: { type: 'boolean', description: 'true=整帧 OCR（满屏文字用）；默认只读下方 38%' },
        fps: { type: 'number', description: '采样帧率，默认 0.8；画面变化慢可降到 0.5' },
        start: { type: 'number', description: '从第几秒开始，默认 0' },
        end: { type: 'number', description: '到第几秒结束，0=整片' },
        watermark: { type: 'array', items: { type: 'string' }, description: '要抠掉的水印文字，可给多个' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, file: { type: 'string' }, lines: { type: 'number' }, preview: { type: 'string' }, message: { type: 'string' } } },
      render: (_a, v) => [{ type: 'text', text: v.ok ? `已写出 ${v.lines} 行：${v.file}\n\n${v.preview}` : String(v.message || '失败') }],
    },
    async execute(args) {
      const cfg = getCfg()
      const py = findPython(cfg)
      if (!py.path) return { ok: false, message: '没有 python：先跑 video_doctor 看该填什么' }
      const media = await resolveMedia(args, cfg, 'video')
      if (media.error) return { ok: false, message: media.error }
      const targetFile = media.file
      const script = path.join(PY_DIR, 'ocr.py')
      const out = outputDir(cfg)
      const argv = [script, '--file', String(targetFile), '--out-dir', out, '--fps', String(args.fps ?? 0.8)]
      if (args.fullscreen) argv.push('--fullscreen')
      if (args.start) argv.push('--start', String(args.start))
      if (args.end) argv.push('--end', String(args.end))
      for (const w of args.watermark || []) argv.push('--watermark', String(w))
      const ff = findFfmpeg(cfg)
      const r = await run(py.path, argv, { timeout: 3600000, env: { ...pythonEnv(cfg), FFMPEG: ff.path || '' } })
      const m = r.stdout.trim().split('\n')
      const okLine = m.find((x) => x.startsWith('RESULT '))
      if (!r.ok || !okLine) return { ok: false, message: (r.stderr || r.stdout || '执行失败').slice(-600) }
      const info = JSON.parse(okLine.slice(7))
      return { ok: true, file: info.file, lines: info.lines, preview: info.preview }
    },
  }), 'video-reader:ocr')

  // ── video_index ─────────────────────────────────────────────────────────
  // 不调用任何模型：把已有稿子压成「每集摘要卡」（谁、说了什么、开头结尾），
  // 需要真正的三句话总结时，让调用它的 agent 自己读卡片再写。
  ctx.effect(() => ctx.tools.register({
    name: 'video_index',
    description: '把 outputDir 里已转出的稿子（*.ocr.txt / *.asr.txt）整理成一份可查的索引：每集的开头、结尾、出现过的人名、均匀抽样的台词。不调用模型、不花钱；想看某集细节再用 video_ocr/video_asr 或直接读文件。',
    parameters: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: '稿子目录，默认用配置里的 outputDir' },
        query: { type: 'string', description: '只查包含这个词的集' },
        refresh: { type: 'boolean', description: 'true=重建索引文件' },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          episodes: { type: 'number' },
          indexFile: { type: 'string' },
          text: { type: 'string' },
        },
      },
      render: (_a, v) => [{ type: 'text', text: v.ok ? `索引 ${v.episodes} 集：${v.indexFile}\n\n${v.text}` : String(v.text || '失败') }],
    },
    async execute(args) {
      const fs = await import('node:fs')
      const cfg = getCfg()
      const dir = String(args.dir || outputDir(cfg))
      let files = []
      try { files = fs.readdirSync(dir).filter((f) => /\.(ocr|asr)\.txt$/.test(f)) } catch {
        return { ok: false, text: `目录读不到：${dir}` }
      }
      const parse = (p) => {
        const rows = []
        for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
          const m = line.match(/^(\d{2}):(\d{2})\s+(.*)$/)
          if (m) rows.push({ t: Number(m[1]) * 60 + Number(m[2]), text: m[3].trim() })
        }
        return rows
      }
      const entries = []
      for (const f of files) {
        const rows = parse(path.join(dir, f))
        if (!rows.length) continue
        const names = new Map()
        for (const r of rows) {
          const m = r.text.match(/^([\u4e00-\u9fff]{2,5})\s/)
          if (m) names.set(m[1], (names.get(m[1]) || 0) + 1)
        }
        const top = [...names.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, c]) => `${n}(${c})`)
        const pick = []
        const step = Math.max(1, Math.floor(rows.length / 12))
        for (let i = 0; i < rows.length; i += step) pick.push(rows[i])
        entries.push({
          file: f,
          lines: rows.length,
          first: rows[0],
          last: rows[rows.length - 1],
          names: top,
          samples: pick.slice(0, 12),
        })
      }
      const q = String(args.query || '').trim()
      const hit = q
        ? entries.filter((e) => e.file.includes(q) || e.names.some((n) => n.includes(q)) || e.samples.some((s) => s.text.includes(q)) || JSON.stringify(e).includes(q))
        : entries
      const mmss = (t) => `${Math.floor(t / 60).toString().padStart(2, '0')}:${(t % 60).toString().padStart(2, '0')}`
      const fmt = (e) => {
        const body = [
          `开头 ${mmss(e.first.t)}  ${e.first.text.slice(0, 60)}`,
          `结尾 ${mmss(e.last.t)}  ${e.last.text.slice(0, 60)}`,
          e.names.length ? `人名 ${e.names.join(' ')}` : '',
          '',
          ...e.samples.map((s) => `${mmss(s.t)}  ${s.text.slice(0, 70)}`),
        ].filter(Boolean)
        return `## ${e.file}（${e.lines} 行）\n` + body.join('\n')
      }
      const text = hit.map(fmt).join('\n\n')
      const indexFile = path.join(dir, 'index.md')
      if (args.refresh || !q) {
        fs.writeFileSync(indexFile, '# 看过的视频\n\n' + entries.map(fmt).join('\n\n') + '\n', 'utf8')
      }
      return { ok: true, episodes: hit.length, indexFile, text: text.slice(0, 4000) }
    },
  }), 'video-reader:index')

  // ── video_asr ────────────────────────────────────────────────────────────
  ctx.effect(() => ctx.tools.register({
    name: 'video_asr',
    description: '读视频「声音里的台词」：本地 whisper 转写，长音频自动分段，带时间码。有台词的剧集用这个；纯画面文字用 video_ocr。',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: '本地视频或音频文件路径（和 bv 二选一）' },
        bv: { type: 'string', description: 'B站 BV 号或视频链接（和 file 二选一）' },
        page: { type: 'number', description: '分P 页码，默认 1' },
        lang: { type: 'string', description: '语言代码，如 zh / ja；留空自动判断' },
        model: { type: 'string', enum: ['small', 'medium'], description: 'small 快，medium 慢但更稳（默认 small）' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, file: { type: 'string' }, lines: { type: 'number' }, preview: { type: 'string' }, message: { type: 'string' } } },
      render: (_a, v) => [{ type: 'text', text: v.ok ? `已写出 ${v.lines} 行：${v.file}\n\n${v.preview}` : String(v.message || '失败') }],
    },
    async execute(args) {
      const cfg = getCfg()
      const py = findPython(cfg)
      if (!py.path) return { ok: false, message: '没有 python：先跑 video_doctor' }
      const media = await resolveMedia(args, cfg, 'audio')
      if (media.error) return { ok: false, message: media.error }
      const targetFile = media.file
      const script = path.join(PY_DIR, 'asr.py')
      const out = outputDir(cfg)
      const ff = findFfmpeg(cfg)
      const argv = [script, '--file', String(targetFile), '--out-dir', out, '--model-dir', findModelDir(cfg).path]
      if (args.lang) argv.push('--lang', String(args.lang))
      if (args.model) argv.push('--model', String(args.model))
      const r = await run(py.path, argv, { timeout: 3600000, env: { ...pythonEnv(cfg), FFMPEG: ff.path || '' } })
      const okLine = r.stdout.trim().split('\n').find((x) => x.startsWith('RESULT '))
      if (!r.ok || !okLine) return { ok: false, message: (r.stderr || r.stdout || '执行失败').slice(-600) }
      const info = JSON.parse(okLine.slice(7))
      return { ok: true, file: info.file, lines: info.lines, preview: info.preview }
    },
  }), 'video-reader:asr')
}
