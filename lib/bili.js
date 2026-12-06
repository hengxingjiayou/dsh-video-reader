// B 站取媒体（2026-12-06）
// 只用 Node 自带 fetch，不引第三方库。
// cookie 从配置读；没有 cookie 时只能取到低清与部分视频。
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const REFERER = 'https://www.bilibili.com/'

function headers(cookie) {
  const h = { 'user-agent': UA, referer: REFERER }
  if (cookie) h.cookie = cookie
  return h
}

async function apiJson(url, cookie) {
  const r = await fetch(url, { headers: headers(cookie) })
  return r.json()
}

/** 从 BV 号取视频信息（标题、分P、cid） */
export async function videoInfo(bv, cookie) {
  const j = await apiJson(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bv)}`, cookie)
  if (j.code !== 0) throw new Error(`取视频信息失败：${j.code} ${j.message}`)
  return j.data
}

/** 取播放地址（video+audio），按清晰度挑 */
export async function playUrls(bv, cid, cookie, quality = 360) {
  const j = await apiJson(`https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bv)}&cid=${cid}&fnval=16`, cookie)
  if (j.code !== 0) throw new Error(`取播放地址失败：${j.code} ${j.message}`)
  const dash = j.data?.dash
  if (!dash) throw new Error('这个视频没有 dash 流（可能是番剧/付费内容）')
  const vids = (dash.video || []).slice()
  const rank = (v) => [Math.abs((v.height || 0) - quality), -(v.height || 0)]
  vids.sort((a, b) => {
    const ra = rank(a), rb = rank(b)
    return ra[0] - rb[0] || ra[1] - rb[1]
  })
  const auds = (dash.audio || []).slice().sort((a, b) => b.bandwidth - a.bandwidth)
  return { video: vids[0] || null, audio: auds[0] || null, title: j.data?.accept_description?.join('/') }
}

/** 用 ffmpeg 下载媒体流到文件 */
export async function download(url, outFile, ffmpeg, cookie, { timeoutMs = 1800000 } = {}) {
  const { execFile } = await import('node:child_process')
  const extra = ['-headers', `Referer: ${REFERER}\r\nUser-Agent: ${UA}\r\n` + (cookie ? `Cookie: ${cookie}\r\n` : ''), '-i', url, '-c', 'copy', '-y', outFile]
  await new Promise((resolve, reject) => {
    execFile(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...extra], { timeout: timeoutMs, windowsHide: true }, (err) => {
      if (err) reject(new Error(String(err.message).slice(0, 300)))
      else resolve(null)
    })
  })
  return outFile
}

/** 解析 BV 号（支持直接贴链接） */
export function parseBv(input) {
  const s = String(input || '').trim()
  const m = s.match(/BV[0-9A-Za-z]{10,}/)
  return m ? m[0] : ''
}
