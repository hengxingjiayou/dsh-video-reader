// 路径与配置（2026-12-02）
// 原则：能自动找到的不问用户；找不到时报错里直接说改哪个字段。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const HOME = process.env.USERPROFILE || os.homedir()

export const DEFAULTS = {
  pythonPath: '',
  ffmpegPath: '',
  modelDir: '',
  outputDir: path.join(HOME, '.dsh', 'transcripts'),
  extraPythonPath: '',
  biliCookie: '',
  biliCookieFile: '',
  hotwordsFile: '',
  biliCookie: '',
}

/** 用户可以直接改这个文件，不用动插件代码。 */
export const USER_CONFIG_FILE = path.join(HOME, '.dsh', 'video-reader.json')

function readUserConfig() {
  try { return JSON.parse(fs.readFileSync(USER_CONFIG_FILE, 'utf8').replace(/^\uFEFF/, '')) } catch { return {} }
}

export function loadConfig(config = {}) {
  return { ...DEFAULTS, ...readUserConfig(), ...(config || {}) }
}

function exists(p) {
  try { return fs.existsSync(p) } catch { return false }
}

/**
 * B 站 cookie：优先用配置里的字符串；否则从 cookie 文件读
 * （支持 credentials.json 这种 {sessdata,bili_jct,buvid3} 结构，也支持纯 "SESSDATA=...; bili_jct=..."）。
 */
export function biliCookie(cfg = {}) {
  if (cfg.biliCookie) return String(cfg.biliCookie).trim()
  if (!cfg.biliCookieFile) return ''
  try {
    const raw = fs.readFileSync(cfg.biliCookieFile, 'utf8')
    const j = JSON.parse(raw.replace(/^\uFEFF/, ''))
    const parts = []
    if (j.sessdata) parts.push(`SESSDATA=${j.sessdata}`)
    if (j.bili_jct) parts.push(`bili_jct=${j.bili_jct}`)
    if (j.buvid3) parts.push(`buvid3=${j.buvid3}`)
    if (parts.length) return parts.join('; ')
    return String(raw).trim()
  } catch {
    return ''
  }
}

/** 给 python 子进程用的环境：固定 UTF-8，并把 extraPythonPath 拼进 PYTHONPATH。 */
export function pythonEnv(cfg = {}) {
  const parts = []
  if (cfg.extraPythonPath) parts.push(cfg.extraPythonPath)
  if (process.env.PYTHONPATH) parts.push(process.env.PYTHONPATH)
  return {
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    PYTHONPATH: parts.join(';'),
  }
}

function which(bin) {
  const dirs = String(process.env.PATH || '').split(';').filter(Boolean)
  const exts = ['', '.exe', '.cmd', '.bat']
  for (const d of dirs) {
    for (const e of exts) {
      const p = path.join(d, bin + e)
      if (exists(p)) return p
    }
  }
  return ''
}

/** DSH 自带的 python（和运行时同目录），优先用它，省得用户另装。 */
export function findPython(cfg) {
  if (cfg.pythonPath && exists(cfg.pythonPath)) return { path: cfg.pythonPath, source: '配置' }
  const bundled = path.join(HOME, '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe')
  if (exists(bundled)) return { path: bundled, source: 'DSH 运行时自带' }
  const onPath = which('python') || which('python3')
  if (onPath) return { path: onPath, source: 'PATH' }
  return { path: '', source: '缺失' }
}

export function findFfmpeg(cfg) {
  if (cfg.ffmpegPath && exists(cfg.ffmpegPath)) return { path: cfg.ffmpegPath, source: '配置' }
  const onPath = which('ffmpeg')
  if (onPath) return { path: onPath, source: 'PATH' }
  const local = path.join(HOME, '.dsh', 'bin', 'ffmpeg.exe')
  if (exists(local)) return { path: local, source: '~/.dsh/bin' }
  return { path: '', source: '缺失' }
}

export function findModelDir(cfg) {
  if (cfg.modelDir && exists(cfg.modelDir)) return { path: cfg.modelDir, source: '配置' }
  const pluginData = path.join(HOME, '.dsh', 'video-reader', 'models')
  if (exists(pluginData)) return { path: pluginData, source: '插件数据目录' }
  return { path: pluginData, source: '待创建' }
}

export function outputDir(cfg) {
  const d = cfg.outputDir || DEFAULTS.outputDir
  try { fs.mkdirSync(d, { recursive: true }) } catch {}
  return d
}

export { HOME }
