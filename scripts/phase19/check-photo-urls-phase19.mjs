// Phase 19: マスターレコードの全HTTP(S) URL（写真画像・元画像・出典ページ・公式ページ・キャンパス写真）の生存確認。
// Phase 16 check-photo-urls-phase16.mjs を Phase 19 用に更新（run dir / master SHA / output / kinds 維持）。
// 実行: node scripts/phase19/check-photo-urls-phase19.mjs
// HEAD→GET(Range)フォールバック、リトライ・バックオフ、429/5xx再試行、403/406ブラウザUA再試行に対応。
// live.staticflickr.com は通常のブラウザと同じ User-Agent + Referer (https://www.flickr.com/) を付与する。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const RUN_DIR = path.join(
  process.env.LOCALAPPDATA ?? path.join(ROOT, '.tmp'),
  'SfcMapAutomation',
  'runs',
  'phase19-authorized-photo-display-final',
)
const MASTER_PATH = path.join(ROOT, 'src', 'lib', 'sfcBuildingMaster.json')
const masterRaw = fs.readFileSync(MASTER_PATH)
const master = JSON.parse(masterRaw.toString('utf8'))
const masterSha256 = crypto.createHash('sha256').update(masterRaw).digest('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function collectMasterUrls(m) {
  const urlMap = new Map()
  const add = (url, kind, buildingId) => {
    if (!url || !/^https?:\/\//.test(url)) return
    if (!urlMap.has(url)) urlMap.set(url, { url, kinds: new Set(), buildings: new Set() })
    const item = urlMap.get(url)
    item.kinds.add(kind)
    if (buildingId) item.buildings.add(buildingId)
  }
  for (const b of m.buildings) {
    for (const p of [...(b.individualPhotos ?? []), ...(b.groupPhotos ?? [])]) {
      add(p.originalUrl, 'image', b.buildingId)
      add(p.pageUrl, 'page', b.buildingId)
      add(p.sourceUrl, 'source', b.buildingId)
      if (p.adopted) add(p.originalUrl, 'adoptedOriginal', b.buildingId)
    }
    add(b.officialPhotoPageUrl, 'officialPage', b.buildingId)
    add(b.photo?.sourceUrl, 'photoSummarySource', b.buildingId)
  }
  for (const p of m.meta.campusPhotos ?? []) {
    add(p.originalUrl, 'image', null)
    add(p.pageUrl, 'page', null)
    add(p.sourceUrl, 'source', null)
    if (p.adopted) add(p.originalUrl, 'adoptedOriginal', null)
  }
  return urlMap
}

const urlMap = collectMasterUrls(master)
const urls = [...urlMap.values()].sort((a, b) => a.url.localeCompare(b.url))

// 独立カバレッジ監査: マスターを再走査して同じ対象フィールドの URL 集合を別実装で集め、取りこぼしがないことを表明する。
const independent = new Set()
const addIndependent = (u) => { if (typeof u === 'string' && /^https?:\/\//.test(u)) independent.add(u) }
for (const b of master.buildings) {
  const records = [...(b.individualPhotos ?? []), ...(b.groupPhotos ?? [])]
  for (const p of records) {
    for (const key of ['originalUrl', 'pageUrl', 'sourceUrl']) addIndependent(p[key])
    if (p.adopted === true) addIndependent(p.originalUrl)
  }
  addIndependent(b.officialPhotoPageUrl)
  if (b.photo) addIndependent(b.photo.sourceUrl)
}
for (const p of master.meta.campusPhotos ?? []) {
  for (const key of ['originalUrl', 'pageUrl', 'sourceUrl']) addIndependent(p[key])
  if (p.adopted === true) addIndependent(p.originalUrl)
}
const collectedSet = new Set(urls.map((u) => u.url))
const missingFromCheck = [...independent].filter((u) => !collectedSet.has(u)).sort()
const extraInCheck = [...collectedSet].filter((u) => !independent.has(u)).sort()
const coversAllMasterUrls = missingFromCheck.length === 0 && extraInCheck.length === 0 && urls.length === independent.size

// Wikimedia系は説明的なUser-Agent（連絡先URL付き）を要求するため、プロジェクトURLを含むUAを使う（Phase16実績のUAは429化したため更新）。
const UA = 'SfcMapPhase19PhotoAudit/1.0 (https://github.com/kiikokira/schedule-app; photo-url-audit)'
const FALLBACK_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'

function isFlickrStatic(url) {
  try {
    return new URL(url).hostname === 'live.staticflickr.com'
  } catch {
    return false
  }
}
function browserHeaders(url) {
  const headers = { 'User-Agent': FALLBACK_UA, Accept: '*/*' }
  if (isFlickrStatic(url)) {
    // Flickrの静的画像CDNはブラウザからの参照元ヘッダを要求する場合がある（正当なブラウザヘッダのみ）。
    headers.Referer = 'https://www.flickr.com/'
    headers.Accept = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'
  }
  return headers
}

async function request(url, method, signal, extraHeaders = {}) {
  const base = isFlickrStatic(url) ? browserHeaders(url) : { 'User-Agent': UA, Accept: '*/*' }
  return fetch(url, {
    method,
    redirect: 'follow',
    signal,
    headers: { ...base, ...extraHeaders },
  })
}

async function checkOne(url) {
  let last = { url, ok: false }
  let totalAttempts = 0
  const flickrStatic = isFlickrStatic(url)
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    totalAttempts = attempt
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 25000)
    try {
      let method = 'HEAD'
      let res = await request(url, 'HEAD', controller.signal)
      if (!res.ok && res.status !== 206) {
        try { await res.body?.cancel?.() } catch {}
        method = 'GET'
        res = await request(url, 'GET', controller.signal, { Range: 'bytes=0-2047' })
        if (res.status === 416) {
          res = await request(url, 'GET', controller.signal)
        }
      }
      // 403/406は通常のブラウザヘッダ（Flickr静的画像はReferer含む）で再試行
      if ((res.status === 403 || res.status === 406) && method === 'GET') {
        const r2 = await fetch(url, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: { ...browserHeaders(url), Range: 'bytes=0-2047' },
        })
        if (r2.ok || r2.status === 206) res = r2
      }
      last = {
        url,
        method,
        status: res.status,
        ok: res.ok || res.status === 206,
        finalUrl: res.url,
        contentType: res.headers.get('content-type'),
        contentLength: res.headers.get('content-length'),
        attempts: totalAttempts,
        usedBrowserHeaders: flickrStatic && (res.status < 400),
      }
      try { await res.body?.cancel?.() } catch {}
      if ([429, 500, 502, 503, 504].includes(res.status) && attempt < 4) {
        const retryAfter = Number(res.headers.get('retry-after'))
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 8000) : 1500 * attempt)
        continue
      }
      return last
    } catch (e) {
      last = { url, ok: false, error: String(e?.message ?? e), attempts: totalAttempts }
      if (attempt < 4) await sleep(1000 * attempt)
    } finally {
      clearTimeout(timer)
    }
  }
  return last
}

const results = []
let i = 0
for (const item of urls) {
  i += 1
  const result = await checkOne(item.url)
  results.push({
    ...result,
    kinds: [...item.kinds].sort(),
    buildings: [...item.buildings].sort(),
  })
  if (i % 20 === 0) console.log(`checked ${i}/${urls.length}`)
  await sleep(60)
}
const ok = results.filter((r) => r.ok).length
const failed = results.filter((r) => !r.ok)
fs.mkdirSync(RUN_DIR, { recursive: true })
const outPath = path.join(RUN_DIR, 'photo-url-check-phase19.json')
fs.writeFileSync(
  outPath,
  JSON.stringify({
    phase: 'Phase 19',
    checkedAt: new Date().toISOString(),
    masterSha256,
    total: results.length,
    ok,
    failed: failed.length,
    coversAllMasterUrls,
    masterUrlCoverage: {
      collected: urls.length,
      independent: independent.size,
      missingFromCheck,
      extraInCheck,
    },
    headersMode: 'HEAD first, GET Range fallback (416 retries without Range; 403/406 retried with browser UA; live.staticflickr.com uses browser UA + Referer https://www.flickr.com/)',
    results,
    failedUrls: failed,
  }, null, 2) + '\n',
)
console.log(JSON.stringify({
  outPath,
  total: results.length,
  ok,
  failed: failed.length,
  masterSha256,
  coversAllMasterUrls,
  failedUrls: failed.map((f) => ({ url: f.url, status: f.status, error: f.error, attempts: f.attempts })),
}, null, 2))
if (failed.length > 0 || results.length === 0 || !coversAllMasterUrls) process.exitCode = 1
