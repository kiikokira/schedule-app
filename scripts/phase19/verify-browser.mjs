// Phase 19: 本番ビルドのブラウザ検証（ヘッドレスMicrosoft Edge + CDP）。
// 73実在建物すべて（デスクトップ全ループ＋モバイル縦全ループ）、7非建物マーカー、
// 代表パネル（全3ビューポート）、AI生成参考画像の完全不在、
// 20棟の権利者許可採用写真（31ファイル）＋既存8棟ローカル写真、15棟の施設群ローカル写真、
// 19棟の写真なし正直表示、11棟の施設群リンクのみ（公式施設ページ等のアンカーなし）、
// ギャラリー切替（複数写真建物）、B048エラーフォールバック、仮レコード非表示・スキップ記録非表示、
// 簡潔パネル（概要等のみ・階数なし・アンカー0）、レイアウト・スクリーンショットを検証する。
// 実行: node scripts/phase19/verify-browser.mjs
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const LOCALAPPDATA = process.env.LOCALAPPDATA ?? path.join(ROOT, '.tmp')
const RUN_DIR = path.join(LOCALAPPDATA, 'SfcMapAutomation', 'runs', 'phase19-authorized-photo-display-final')
const OUT = path.join(RUN_DIR, 'screenshots')
const LOG_DIR = path.join(RUN_DIR, 'logs')
const WORK = path.join(process.env.TEMP ?? LOCALAPPDATA, 'opencode', 'phase19-browser')
const MASTER_PATH = path.join(ROOT, 'src', 'lib', 'sfcBuildingMaster.json')
const MASTER_RAW = fs.readFileSync(MASTER_PATH)
const MASTER = JSON.parse(MASTER_RAW.toString('utf8'))
const MASTER_SHA = crypto.createHash('sha256').update(MASTER_RAW).digest('hex')
const MASTER_BY_ID = new Map(MASTER.buildings.map((b) => [b.buildingId, b]))
const EDGE_CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]
const EDGE = EDGE_CANDIDATES.find((p) => fs.existsSync(p)) ?? EDGE_CANDIDATES[0]
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(LOG_DIR, { recursive: true })
fs.mkdirSync(WORK, { recursive: true })
fs.writeFileSync(path.join(LOG_DIR, 'browser.log'), '')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const EXPECTED_MASTER_SHA = 'fd2f64c9b4ca1f2d9dbc9b98099bdb921fbf87f89a763c2d2737e59c8a778e3d'
const EXPECTED_AUTHORIZED_IDS = [
  'B016', 'B030', 'B034', 'B040', 'B043', 'B045', 'B049', 'B059', 'B064', 'B066',
  'B067', 'B068', 'B070', 'B071', 'B072', 'B074', 'B075', 'B076', 'B077', 'B080',
]
const EXPECTED_EXISTING_LOCAL_IDS = ['B008', 'B013', 'B033', 'B039', 'B041', 'B044', 'B048', 'B057']
const EXPECTED_LOCAL_IDS = [...EXPECTED_EXISTING_LOCAL_IDS, ...EXPECTED_AUTHORIZED_IDS].sort()
const EXPECTED_GROUP_LOCAL_IDS = ['B001', 'B002', 'B003', 'B005', 'B011', 'B012', 'B014', 'B015', 'B018', 'B020', 'B021', 'B022', 'B023', 'B026', 'B036']
const EXPECTED_GROUP_LINK_IDS = ['B007', 'B009', 'B017', 'B042', 'B047', 'B052', 'B061', 'B063', 'B065', 'B069', 'B073']
const EXPECTED_NO_PHOTO_IDS = ['B004', 'B006', 'B010', 'B019', 'B024', 'B025', 'B027', 'B028', 'B029', 'B031', 'B032', 'B035', 'B037', 'B038', 'B051', 'B054', 'B062', 'B078', 'B079']
const EXPECTED_NONBUILDING_IDS = ['B046', 'B050', 'B053', 'B055', 'B056', 'B058', 'B060']
const PERMISSION_LICENSE = '権利者許可済み（ユーザー申告・2026-12-23）'
const PERMISSION_EVIDENCE = 'ユーザーが2026-12-23に権利者から利用許可を取得したと申告'
const PERMISSION_STATUS = 'permission_granted_user_asserted'
const AI_TEXT_TOKENS = ['AI生成参考画像', '実写真ではありません', 'ai_generated_reference']
const LEGACY_TOKENS = ['referenceImage', 'ai_generated_reference', 'AI生成参考画像', '実写真ではありません', 'phase15/', 'panel-reference-image', 'data-ai-generated']
const LEGACY_SELECTORS = ['[data-testid="sfc-final25d-panel-reference-image"]', '[data-testid="sfc-final25d-panel-reference-img"]', '[data-ai-generated]', '[data-image-type="ai_generated_reference"]']
const FORBIDDEN_PANEL_TOKENS = [
  '出典', '公式ページで写真を見る', '公式ページで施設群写真を見る', '写真の出典ページを見る',
  '公式写真ページ', '出典情報', '出典リンク', '写真の出典・著作者・ライセンス',
  '公式ページで写真を確認可能', '写真なし（公開資料を調査済み）',
  '施設群写真のみ（個別建物の写真は未確認）', '未確定（位置・候補ラベル・正式名称未確認）',
  '確度:', '階数:',
]
const CONCISE_PANEL_LABELS = ['概要', '名称候補', '種別', '用途', '所属', '設備']
const PHOTO_CATEGORY_LABELS = {
  individual_exterior: '外観',
  individual_interior: '内装',
  facility_group_photo: '施設群写真',
  shared_facility_photo: '共用施設写真',
  campus_overview_photo: 'キャンパス全景',
}
const H_VILLAGE_IDS = ['B047', 'B049', 'B052', 'B061', 'B063']
const REQUIRED_LABELS = ['概要']
const REP_IDS = [
  'B008', 'B013', 'B033', 'B039', 'B041', 'B044', 'B048', 'B057',
  'B004', 'B012', 'B073', 'B042', 'B066', 'B016', 'B046', 'B047', 'B049', 'B052', 'B061', 'B063',
  'B030', 'B034', 'B040', 'B043', 'B064', 'B068', 'B071', 'B076', 'B080',
]

const isConfirmedPhoto = (p) => p?.targetConfidence !== 'provisional'
const isNonBuildingEntry = (b) => b.entityCategory === 'non_building_marker'
const expectedPhotoMode = (b) => {
  if (isNonBuildingEntry(b)) return 'non_building'
  const url = b.photo?.url
  if (url && (b.individualPhotos ?? []).some((p) => p.adopted && p.url === url)) return 'local_image'
  if (url && (b.groupPhotos ?? []).some((p) => p.adopted && p.url === url)) return 'group_local_image'
  if ((b.individualPhotos ?? []).some(isConfirmedPhoto)) return 'official_photo_link'
  if ((b.groupPhotos ?? []).some(isConfirmedPhoto)) return 'group_photo_link'
  return 'no_photo'
}
const adoptedIndividual = (entry) => (entry.individualPhotos ?? []).filter((p) => p.adopted && p.url)
const adoptedGroup = (entry) => (entry.groupPhotos ?? []).filter((p) => p.adopted && p.url)
const ACTUAL = MASTER.buildings.filter((b) => !isNonBuildingEntry(b))
const NONBUILDING = MASTER.buildings.filter((b) => isNonBuildingEntry(b))
const ACTUAL_IDS = ACTUAL.map((b) => b.buildingId).sort()
const NONBUILDING_IDS = NONBUILDING.map((b) => b.buildingId).sort()
const MODE_IDS = {}
for (const b of MASTER.buildings) {
  const m = expectedPhotoMode(b)
  if (!MODE_IDS[m]) MODE_IDS[m] = []
  MODE_IDS[m].push(b.buildingId)
}
for (const k of Object.keys(MODE_IDS)) MODE_IDS[k].sort()
const LOCAL_IDS = MODE_IDS.local_image ?? []
const GROUP_LOCAL_IDS = MODE_IDS.group_local_image ?? []
const OFFICIAL_LINK_IDS = MODE_IDS.official_photo_link ?? []
const GROUP_LINK_IDS = MODE_IDS.group_photo_link ?? []
const LINK_ONLY_IDS = [...OFFICIAL_LINK_IDS, ...GROUP_LINK_IDS].sort()
const NO_PHOTO_IDS = MODE_IDS.no_photo ?? []
const INDIVIDUAL_LOCAL_FILES = [...new Set(ACTUAL.flatMap((b) => (expectedPhotoMode(b) === 'local_image' ? adoptedIndividual(b).map((p) => p.url) : [])))].sort()
const GROUP_LOCAL_FILES = [...new Set(ACTUAL.flatMap((b) => (expectedPhotoMode(b) === 'group_local_image' ? adoptedGroup(b).map((p) => p.url) : [])))].sort()
const CAMPUS_FILES = (MASTER.meta.campusPhotos ?? []).filter((p) => p.adopted && p.url).map((p) => p.url).sort()
const ALL_LOCAL_FILES = [...new Set([...INDIVIDUAL_LOCAL_FILES, ...GROUP_LOCAL_FILES, ...CAMPUS_FILES])].sort()
const AUTHORIZED_FILES = INDIVIDUAL_LOCAL_FILES.filter((u) => u.includes('/official-'))
const MULTI_PHOTO_LOCAL_IDS = LOCAL_IDS.filter((id) => adoptedIndividual(MASTER_BY_ID.get(id)).length > 1)
const MULTI_PHOTO_GROUP_IDS = GROUP_LOCAL_IDS.filter((id) => adoptedGroup(MASTER_BY_ID.get(id)).length > 1)
const B016_PROVISIONAL_TITLE = '学生食堂（Σ館・施設設備ページ）'
const B071_SKIPPED_TITLE = 'DFF-W(Digital Fabrication Factory - Wood)とは、未来創造塾の敷地に立っている、木工に特化したファブ施設です。'
const B080_SKIPPED_TITLE = '看護医療学部（円形写真・説明「徒歩圏内に看護医療学部のキャンパスがあり…」）'

const failures = []
function check(cond, label) {
  if (!cond) failures.push(label)
  return !!cond
}

// ---- WebP寸法（ディスク実体） ----
function webpSize(file) {
  const b = fs.readFileSync(file)
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null
  const chunk = b.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
  if (chunk === 'VP8 ') {
    return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  return null
}
const diskDims = new Map()
for (const u of ALL_LOCAL_FILES) {
  const p = path.join(ROOT, 'public', u)
  diskDims.set(u, fs.existsSync(p) ? webpSize(p) : null)
}

// ---- preflight ----
const preflightFailures = []
function preCheck(cond, label) {
  if (!cond) { preflightFailures.push(label); failures.push('preflight:' + label) }
}
preCheck(MASTER_SHA === EXPECTED_MASTER_SHA, `masterSha ${MASTER_SHA}`)
preCheck(MASTER.meta.phase === 'Phase 19' && MASTER.meta.version === '9.0', `meta phase/version ${MASTER.meta.phase}/${MASTER.meta.version}`)
preCheck(MASTER.buildings.length === 80, `80 entities (${MASTER.buildings.length})`)
preCheck(ACTUAL.length === 73, `73 actual (${ACTUAL.length})`)
preCheck(NONBUILDING.length === 7 && NONBUILDING_IDS.join(',') === EXPECTED_NONBUILDING_IDS.join(','), `non-building ids ${NONBUILDING_IDS.join(',')}`)
preCheck(LOCAL_IDS.length === 28 && LOCAL_IDS.join(',') === EXPECTED_LOCAL_IDS.join(','), `28 local ids (${LOCAL_IDS.length}) ${LOCAL_IDS.join(',')}`)
preCheck(EXPECTED_AUTHORIZED_IDS.every((id) => LOCAL_IDS.includes(id)), 'all 20 authorized ids are local_image')
preCheck(EXPECTED_EXISTING_LOCAL_IDS.every((id) => LOCAL_IDS.includes(id)), 'all 8 existing local ids remain local_image')
preCheck(GROUP_LOCAL_IDS.join(',') === EXPECTED_GROUP_LOCAL_IDS.join(','), `15 group-local ids ${GROUP_LOCAL_IDS.join(',')}`)
preCheck(GROUP_LINK_IDS.join(',') === EXPECTED_GROUP_LINK_IDS.join(','), `11 group_photo_link ids ${GROUP_LINK_IDS.join(',')}`)
preCheck(OFFICIAL_LINK_IDS.length === 0, `0 official_photo_link (${OFFICIAL_LINK_IDS.length})`)
preCheck(NO_PHOTO_IDS.join(',') === EXPECTED_NO_PHOTO_IDS.join(','), `19 no-photo ids ${NO_PHOTO_IDS.join(',')}`)
preCheck(INDIVIDUAL_LOCAL_FILES.length === 47, `47 individual local files (${INDIVIDUAL_LOCAL_FILES.length})`)
preCheck(AUTHORIZED_FILES.length === 31, `31 authorized official files (${AUTHORIZED_FILES.length})`)
preCheck(GROUP_LOCAL_FILES.length === 3, `3 group local files (${GROUP_LOCAL_FILES.length})`)
preCheck(CAMPUS_FILES.length === 2, `2 campus files (${CAMPUS_FILES.length})`)
preCheck(ALL_LOCAL_FILES.length === 52, `52 unique local files (${ALL_LOCAL_FILES.length})`)
preCheck(['local_image', 'group_local_image', 'official_photo_link', 'group_photo_link', 'no_photo', 'non_building'].map((m) => (MODE_IDS[m] ?? []).length).join('/') === '28/15/0/11/19/7', `mode counts ${['local_image', 'group_local_image', 'official_photo_link', 'group_photo_link', 'no_photo', 'non_building'].map((m) => (MODE_IDS[m] ?? []).length).join('/')}`)
preCheck(!MASTER_RAW.toString('utf8').includes('"referenceImage"') && !MASTER_RAW.toString('utf8').includes('"phase15Summary"'), 'master has no referenceImage/phase15Summary')
preCheck(AI_TEXT_TOKENS.every((t) => !MASTER_RAW.toString('utf8').includes(t)), 'master has no AI tokens')
preCheck(ALL_LOCAL_FILES.every((u) => fs.existsSync(path.join(ROOT, 'public', u))), `all ${ALL_LOCAL_FILES.length} local files exist`)
preCheck(MASTER_RAW.toString('utf8').includes(PERMISSION_STATUS) && MASTER_RAW.toString('utf8').includes(PERMISSION_EVIDENCE) && MASTER_RAW.toString('utf8').includes(PERMISSION_LICENSE), 'master permission fields present')
preCheck(MASTER_RAW.toString('utf8').includes('user_asserted_not_independently_verified'), 'master permission verification limitation recorded')
preCheck(!fs.existsSync(path.join(ROOT, 'public', 'images', 'sfc-buildings', 'phase15')) && !fs.existsSync(path.join(ROOT, 'scripts', 'phase15')), 'phase15 dirs absent')
preCheck(!fs.existsSync(path.join(ROOT, 'public', 'images', 'sfc-buildings', 'student-lounge-steps.webp')) && fs.existsSync(path.join(ROOT, 'public', 'images', 'sfc-buildings', 'delta-west-steps.webp')), 'old path absent/new path exists')
preCheck(MASTER_BY_ID.get('B008')?.photo?.url === '/images/sfc-buildings/delta-west-steps.webp' && MASTER_BY_ID.get('B044')?.photo?.url === '/images/sfc-buildings/student-lounge-terrace.webp', 'B008/B044 master photo URLs')
preCheck(JSON.stringify(MASTER_BY_ID.get('B044')).includes('student-lounge-steps') === false && JSON.stringify(MASTER_BY_ID.get('B044')).includes('2874191668') === false, 'B044 has no old path/Flickr id')
preCheck(JSON.stringify(MASTER_BY_ID.get('B008')).includes('学生ラウンジ') === false, 'B008 has no 学生ラウンジ')
preCheck(ALL_LOCAL_FILES.every((u) => diskDims.get(u) && diskDims.get(u).width > 0 && diskDims.get(u).height > 0), 'all local WebP dims parsed')
preCheck(MULTI_PHOTO_LOCAL_IDS.length === 12 && ['B030', 'B034', 'B040', 'B043', 'B049', 'B064', 'B066', 'B068', 'B080', 'B013', 'B039', 'B048'].every((id) => MULTI_PHOTO_LOCAL_IDS.includes(id)), `12 multi-photo local buildings (${MULTI_PHOTO_LOCAL_IDS.join(',')})`)

// ---- browser / CDP state ----
const VIEWPORTS = [
  { key: 'desktop-1440x900', label: 'desktop', width: 1440, height: 900, dsf: 1, mobile: false },
  { key: 'mobile-portrait-390x844', label: 'mobile-portrait', width: 390, height: 844, dsf: 2, mobile: true },
  { key: 'mobile-landscape-844x390', label: 'mobile-landscape', width: 844, height: 390, dsf: 2, mobile: true },
]

let server = null
let edge = null
let ws = null
let nextId = 100
let APP_PORT = 4300
let DEBUG_PORT = 9420
let PROFILE = ''
let APP = ''
const pending = new Map()
const pageErrors = []
const consoleErrors = []
const consoleAll = []
const httpErrors = []
const screenshots = []
const checkpoints = []
const screenshotMeta = []
let aiAuditChecks = 0
const aiAuditViolations = []

function killTree(proc) {
  if (!proc || !proc.pid) return
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {
    try { proc.kill() } catch {}
  }
}
function portListening(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port })
    let done = false
    const finish = (v) => { if (done) return; done = true; try { sock.destroy() } catch {}; resolve(v) }
    sock.setTimeout(700)
    sock.once('connect', () => finish(true))
    sock.once('timeout', () => finish(false))
    sock.once('error', () => finish(false))
  })
}
function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.once('error', () => resolve(false))
    srv.once('listening', () => srv.close(() => resolve(true)))
    srv.listen(port, '127.0.0.1')
  })
}
async function findFreePort(start, end) {
  for (let p = start; p <= end; p += 1) if (await portFree(p)) return p
  throw new Error(`no free port in ${start}-${end}`)
}
async function cleanup() {
  try { if (ws) ws.close() } catch {}
  try { killTree(edge) } catch {}
  try { killTree(server) } catch {}
  edge = null; server = null; ws = null
  await sleep(900)
  if (PROFILE) { try { fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }) } catch {} }
}
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    const timer = setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error('CDP timeout: ' + method)) }
    }, 30000)
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v) },
      reject: (e) => { clearTimeout(timer); reject(e) },
    })
    ws.send(JSON.stringify({ id, method, params }))
  })
}
const plog = (m) => {
  checkpoints.push(new Date().toISOString() + ' ' + m)
  try { fs.appendFileSync(path.join(LOG_DIR, 'browser.log'), new Date().toISOString() + ' ' + m + '\n') } catch {}
}
async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + JSON.stringify(r.exceptionDetails.exception?.description ?? ''))
  return r.result?.value
}
async function waitFor(expression, timeout = 20000, label = expression) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try { if (await evalJs(expression)) return true } catch {}
    await sleep(80)
  }
  throw new Error('timeout waiting for ' + label)
}
async function setViewport(width, height, dsf, mobile) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dsf, mobile, screenWidth: width, screenHeight: height })
  await send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile, maxTouchPoints: mobile ? 5 : 1 })
  await sleep(250)
}
async function screenshot(name, note = '') {
  await evalJs(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`).catch(() => {})
  await sleep(180)
  const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
  const file = path.join(OUT, name)
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
  screenshots.push(file)
  screenshotMeta.push({ file: path.relative(RUN_DIR, file).replaceAll('\\', '/'), bytes: fs.statSync(file).size, note })
  return file
}
async function openMap() {
  await waitFor(`!!document.querySelector('[data-testid="ranking-open"]')`, 30000, 'home ranking button')
  await evalJs(`document.querySelector('[data-testid="ranking-open"]').click(); true`)
  await waitFor(`!!document.querySelector('[data-testid="rpg-tab"]')`, 15000, 'rpg tab')
  await evalJs(`document.querySelector('[data-testid="rpg-tab"]').click(); true`)
  await waitFor(`!!document.querySelector('[data-testid="sfc-final25d-candidate-label-toggle"]')`, 30000, 'final25D map loaded')
  await waitFor(`!document.querySelector('[data-testid="sfc-final25d-loading"]')`, 10000, 'map loading gone')
  await sleep(450)
}
async function clickTestId(testid) {
  const ok = await evalJs(`(() => { const b=document.querySelector('[data-testid=${JSON.stringify(testid)}]'); if(!b) return false; b.click(); return true; })()`)
  if (!ok) throw new Error('missing clickable ' + testid)
}
async function closePanel() {
  const had = await evalJs(`!!document.querySelector('[data-testid="sfc-final25d-panel"]')`)
  if (!had) return
  await clickTestId('sfc-final25d-panel-close')
  await waitFor(`!document.querySelector('[data-testid="sfc-final25d-panel"]')`, 5000, 'panel closed')
  await sleep(50)
}
async function openList() {
  const isOpen = await evalJs(`!!document.querySelector('[data-testid="sfc-final25d-building-list"]')`)
  if (!isOpen) await clickTestId('sfc-final25d-list-toggle')
  await waitFor(`!!document.querySelector('[data-testid="sfc-final25d-building-list"]') && !!document.querySelector('[data-testid="sfc-final25d-building-search"]')`, 6000, 'list open')
  await sleep(60)
}
async function closeList() {
  const isOpen = await evalJs(`!!document.querySelector('[data-testid="sfc-final25d-building-list"]')`)
  if (!isOpen) return
  await clickTestId('sfc-final25d-list-close')
  await waitFor(`!document.querySelector('[data-testid="sfc-final25d-building-list"]')`, 5000, 'list closed')
  await sleep(40)
}
async function setSearchValue(value) {
  await evalJs(`(() => {
    const el = document.querySelector('[data-testid="sfc-final25d-building-search"]');
    if (!el) throw new Error('search input missing');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return el.value;
  })()`)
  await sleep(120)
}

async function selectViaList(bid) {
  await openList()
  await setSearchValue('')
  const item = await evalJs(`(() => {
    const b = document.querySelector('[data-testid="sfc-final25d-building-item-${bid}"]');
    if (!b) return null;
    return {
      id: ${JSON.stringify(bid)},
      displayName: (b.querySelector(':scope > span > span')?.textContent ?? '').trim(),
      status: b.getAttribute('data-status'),
      entityCategory: b.getAttribute('data-entity-category'),
    };
  })()`)
  if (!item) throw new Error('list item missing: ' + bid)
  await evalJs(`document.querySelector('[data-testid="sfc-final25d-building-item-${bid}"]').click(); true`)
  await waitFor(`(() => {
    const p = document.querySelector('[data-testid="sfc-final25d-panel"]');
    const t = document.querySelector('[data-testid="sfc-final25d-panel-title"]');
    const m = document.querySelector('[data-testid="sfc-final25d-map-area"]');
    return !!p && !!t && t.textContent === ${JSON.stringify(item.displayName)} && m?.getAttribute('data-label-density') === 'detail';
  })()`, 8000, 'panel for ' + bid)
  await sleep(100)
  return item
}

const GET_PANEL_JS = `(() => {
  const p = document.querySelector('[data-testid="sfc-final25d-panel"]');
  if (!p) return null;
  const rectOf = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const lines = [...p.querySelectorAll('[data-testid="sfc-final25d-panel-lines"] li')].map((li) => {
    const spans = [...li.querySelectorAll(':scope > span')];
    return { label: (spans[0]?.textContent ?? '').trim(), text: (li.textContent ?? '').trim(), scope: li.getAttribute('data-field-scope') };
  });
  const lineMap = Object.fromEntries(lines.map((l) => [l.label, l]));
  const closeBtn = p.querySelector('[data-testid="sfc-final25d-panel-close"]');
  const photoEl = p.querySelector('[data-testid="sfc-final25d-panel-photo"]');
  const realImg = p.querySelector('[data-testid="sfc-final25d-panel-photo-img"]');
  const imgInfo = (img) => img ? {
    src: img.getAttribute('src'), alt: img.getAttribute('alt'), loading: img.getAttribute('loading'), decoding: img.getAttribute('decoding'),
    complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, rect: rectOf(img),
  } : null;
  const imgCount = p.querySelectorAll('img').length;
  const allImgs = [...p.querySelectorAll('img')].map((img) => ({
    testid: img.closest('[data-testid]')?.getAttribute('data-testid') ?? null,
    src: img.getAttribute('src'), complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, rect: rectOf(img),
  }));
  const metaEl = p.querySelector('[data-testid="sfc-final25d-panel-photo-meta"]');
  const panelText = p.innerText ?? p.textContent ?? '';
  const bodyText = document.body.innerText ?? '';
  const panelHtml = p.innerHTML ?? '';
  const aiTokens = ['AI生成参考画像', '実写真ではありません', 'ai_generated_reference'];
  const legacyTokens = ${JSON.stringify(LEGACY_TOKENS)};
  return {
    title: p.querySelector('[data-testid="sfc-final25d-panel-title"]')?.textContent?.trim() ?? null,
    statusLabel: p.querySelector('[data-testid="sfc-final25d-panel-title"]')?.parentElement?.parentElement?.querySelector(':scope > div > div')?.textContent?.trim() ?? null,
    lines, lineMap, labels: lines.map((l) => l.label),
    innerText: panelText, innerHtml: panelHtml,
    rect: rectOf(p), scrollOk: p.scrollWidth <= p.clientWidth + 1, scrollWidth: p.scrollWidth, clientWidth: p.clientWidth,
    docScrollOk: document.documentElement.scrollWidth <= window.innerWidth + 1,
    viewportWidth: window.innerWidth,
    closeButton: rectOf(closeBtn),
    imgCount, allImgs,
    panelAnchorCount: p.querySelectorAll('a').length,
    panelAnchors: [...p.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href'), text: (a.textContent ?? '').trim() })),
    hasSourcesPanel: !!p.querySelector('[data-testid="sfc-final25d-panel-sources"]'),
    hasLegacyRef: !!p.querySelector('[data-testid="sfc-final25d-panel-reference-image"], [data-testid="sfc-final25d-panel-reference-img"], [data-ai-generated], [data-image-type="ai_generated_reference"]'),
    refElCount: p.querySelectorAll('[data-testid="sfc-final25d-panel-reference-image"], [data-testid="sfc-final25d-panel-reference-img"]').length,
    bodyRefElements: document.querySelectorAll('[data-testid="sfc-final25d-panel-reference-image"], [data-testid="sfc-final25d-panel-reference-img"]').length,
    panelAiAttrCount: p.querySelectorAll('[data-ai-generated], [data-image-type="ai_generated_reference"]').length,
    bodyAiAttrCount: document.querySelectorAll('[data-ai-generated], [data-image-type="ai_generated_reference"]').length,
    panelAiTextHits: aiTokens.filter((t) => panelText.includes(t)),
    bodyAiTextHits: aiTokens.filter((t) => bodyText.includes(t)),
    bodyHasLegacySummary: bodyText.includes('AI生成参考画像') || bodyText.includes('実写真ではありません'),
    legacyHits: legacyTokens.filter((t) => panelText.includes(t) || panelHtml.includes(t)),
    panelInnerHasLegacyAttr: /data-ai-generated|ai_generated_reference/.test(panelHtml),
    photo: photoEl ? {
      exists: true, imageType: photoEl.getAttribute('data-image-type'), state: photoEl.getAttribute('data-photo-state'),
      mode: photoEl.getAttribute('data-photo-mode'), text: (photoEl.textContent ?? '').trim(),
      outerHtml: photoEl.outerHTML,
      hasImg: !!realImg, img: imgInfo(realImg),
      pageImgCount: photoEl.querySelectorAll('img').length,
      caption: p.querySelector('[data-testid="sfc-final25d-panel-photo-caption"]')?.textContent?.trim() ?? null,
      category: p.querySelector('[data-testid="sfc-final25d-panel-photo-category"]')?.textContent?.trim() ?? null,
      groupCaption: p.querySelector('[data-testid="sfc-final25d-panel-photo-group-caption"]')?.textContent?.trim() ?? null,
      meta: metaEl?.textContent?.trim() ?? null,
      metaAnchors: metaEl ? [...metaEl.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href'), text: (a.textContent ?? '').trim() })) : [],
      galleryCount: p.querySelectorAll('[data-testid^="sfc-final25d-panel-photo-thumb-"]').length,
      thumbButtons: [...p.querySelectorAll('[data-testid^="sfc-final25d-panel-photo-thumb-"]')].map((b) => ({
        testid: b.getAttribute('data-testid'), label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'),
        w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height,
      })),
      linkItems: photoEl ? [...photoEl.querySelectorAll('[data-testid^="sfc-final25d-panel-photo-link"], [data-testid="sfc-final25d-panel-photo-official-links"], [data-testid="sfc-final25d-panel-photo-links"]')].map((el) => ({ testid: el.getAttribute('data-testid'), text: (el.textContent ?? '').trim() })) : [],
      photoAnchors: photoEl ? [...photoEl.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href'), text: (a.textContent ?? '').trim() })) : [],
      fallbackLink: (() => { const a = p.querySelector('[data-testid="sfc-final25d-panel-photo-link"]'); return a ? { href: a.getAttribute('href'), text: (a.textContent ?? '').trim() } : null; })(),
    } : null,
  };
})()`

async function getPanelState() {
  return evalJs(GET_PANEL_JS)
}

function waitLoadedExpr(entry) {
  const mode = expectedPhotoMode(entry)
  const hasReal = mode === 'local_image' || mode === 'group_local_image'
  if (!hasReal) return `!!document.querySelector('[data-testid="sfc-final25d-panel"]')`
  return `(() => {
    const ph=document.querySelector('[data-testid="sfc-final25d-panel-photo"]');
    const i=document.querySelector('[data-testid="sfc-final25d-panel-photo-img"]');
    const imgs=[...document.querySelectorAll('[data-testid="sfc-final25d-panel"] img')];
    return !!ph && ph.getAttribute('data-photo-state')==='loaded' && !!i && i.complete && i.naturalWidth>0 && imgs.every((im)=>im.complete && im.naturalWidth>0);
  })()`
}

async function waitPanelLoaded(entry, timeout = 10000) {
  try {
    await waitFor(waitLoadedExpr(entry), timeout, `panel images ${entry.buildingId}`)
    return true
  } catch { return false }
}

function coreValidate(bid, panel, item, vp) {
  const fails = []
  const asserts = []
  const ck = (cond, msg) => { asserts.push({ name: msg, ok: !!cond }); if (!cond) fails.push(bid + ':' + msg); return !!cond }
  const entry = MASTER_BY_ID.get(bid)
  if (!entry) return { fails: [bid + ':masterMissing'], asserts, observed: null }
  const mode = expectedPhotoMode(entry)
  const isLocal = mode === 'local_image'
  const isGroupLocal = mode === 'group_local_image'
  const isLinkOnly = mode === 'official_photo_link' || mode === 'group_photo_link'
  const isNoPhoto = mode === 'no_photo'
  const isNonBuilding = isNonBuildingEntry(entry)
  const vpKey = vp.key
  const vpLabel = vp.label
  const minW = vpKey === 'desktop-1440x900' ? 150 : 110
  ck(panel.title === entry.displayName, `title matches master (${panel.title})`)
  ck(item.displayName === entry.displayName, 'list display name matches master')
  ck(item.status === entry.confirmationStatus, 'list status matches master')
  ck(item.entityCategory === entry.entityCategory, 'list category matches master')
  ck(panel.closeButton && panel.closeButton.width >= 44 && panel.closeButton.height >= 44, 'close button >=44px')
  ck(panel.scrollOk, `panel no horizontal overflow (${panel.scrollWidth}/${panel.clientWidth})`)
  ck(panel.docScrollOk, `document no horizontal overflow (${panel.viewportWidth})`)
  ck(!/B\d{3}/.test(panel.innerText), 'no B### in panel text')
  ck(!panel.innerText.includes('名称確認中'), 'no 名称確認中')

  // Phase17/18/19 concise panel invariants
  ck(panel.panelAnchorCount === 0 && panel.panelAnchors.length === 0, `zero panel anchors (${panel.panelAnchorCount})`)
  ck(panel.hasSourcesPanel === false, 'no panel-sources block')
  ck(panel.labels.every((l) => CONCISE_PANEL_LABELS.includes(l)), `field labels concise only (${panel.labels.join(',')})`)
  ck(panel.labels.includes('概要'), '概要 field present')
  ck(!panel.labels.includes('階数'), 'no 階数 field label')
  ck(!panel.innerText.includes('階数:') && !panel.labels.some((l) => l.includes('階数')), 'no 階数: field line')
  ck(panel.labels.length <= 6, `field count <=6 (${panel.labels.length})`)
  ck(REQUIRED_LABELS.every((l) => panel.labels.includes(l)), 'required labels present')
  const forbiddenHits = FORBIDDEN_PANEL_TOKENS.filter((t) => panel.innerText.includes(t) || panel.innerHtml.includes(t))
  ck(forbiddenHits.length === 0, `no forbidden tokens/出典 in panel text or html (${forbiddenHits.join(',')})`)
  ck(!panel.innerText.includes('出典') && !panel.innerHtml.includes('出典'), 'no 出典 in panel text/innerHTML')
  ck(panel.photo && panel.photo.photoAnchors.length === 0 && panel.panelAnchorCount === 0, 'zero photo anchors')
  ck(panel.hasLegacyRef === false && panel.legacyHits.length === 0 && panel.panelInnerHasLegacyAttr === false, `no legacy AI artifacts (${panel.legacyHits.join(',')})`)

  // AI生成参考画像の完全不在（パネル・document body・DOM属性）
  const aiAbsent =
    panel.refElCount === 0 &&
    panel.bodyRefElements === 0 &&
    panel.panelAiAttrCount === 0 &&
    panel.bodyAiAttrCount === 0 &&
    panel.panelAiTextHits.length === 0 &&
    panel.bodyAiTextHits.length === 0 &&
    panel.bodyHasLegacySummary === false &&
    panel.panelInnerHasLegacyAttr === false &&
    panel.photo?.imageType !== 'ai_generated_reference'
  ck(aiAbsent, `AI absence (panel/body/testids/attrs) refs=${panel.refElCount}/${panel.bodyRefElements} attrs=${panel.panelAiAttrCount}/${panel.bodyAiAttrCount} text=${panel.panelAiTextHits.concat(panel.bodyAiTextHits).join(',')}`)
  aiAuditChecks += 1
  if (!aiAbsent) aiAuditViolations.push({ buildingId: bid, viewport: vpLabel, panelAiTextHits: panel.panelAiTextHits, bodyAiTextHits: panel.bodyAiTextHits, refs: panel.refElCount + panel.bodyRefElements, attrs: panel.panelAiAttrCount + panel.bodyAiAttrCount })

  // 読み込まれたimgに壊れた画像がないこと
  ck(panel.allImgs.every((im) => im.complete && im.naturalWidth > 0), `no broken images (${panel.allImgs.filter((im) => !(im.complete && im.naturalWidth > 0)).map((im) => im.src).join(',')})`)
  ck(panel.photo?.fallbackLink === null, 'no error fallback/source link element')

  let primaryBox = null
  let primaryNatural = null
  let primaryAspect = null

  if (isNonBuilding) {
    ck(panel.photo && panel.photo.mode === 'non_building' && panel.photo.state === 'excluded', 'non-building photo mode excluded')
    ck(panel.photo && panel.photo.imageType === 'non_building', 'non-building photo imageType non_building')
    ck((panel.photo?.text ?? '') === '写真対象外', `non-building text 写真対象外 (${panel.photo?.text})`)
    ck(panel.photo && !panel.photo.hasImg && panel.imgCount === 0, `non-building no image (imgs=${panel.imgCount})`)
    ck(panel.photo && panel.photo.linkItems.length === 0, 'non-building no photo links')
    ck((panel.lineMap['種別']?.text ?? '').includes('非建物マーカー（写真対象外）'), 'non-building 種別 line')
  } else {
    ck(!!panel.photo, 'photo block present')
    if (isLocal || isGroupLocal) {
      const recs = isLocal ? adoptedIndividual(entry) : adoptedGroup(entry)
      const primaryRec = recs.find((p) => p.adopted && p.url === entry.photo.url) ?? recs[0]
      ck(panel.photo.mode === mode, `photo mode ${mode} (${panel.photo.mode})`)
      ck(panel.photo.imageType === (isLocal ? 'verified_building_photo' : 'group_photo'), `data-image-type ${isLocal ? 'verified_building_photo' : 'group_photo'} (${panel.photo.imageType})`)
      ck(panel.photo.state === 'loaded', `photo state loaded (${panel.photo.state})`)
      ck(panel.photo.hasImg, 'photo img present')
      if (panel.photo.img) {
        ck(panel.photo.img.src === entry.photo.url, `img src matches master (${panel.photo.img.src})`)
        ck(panel.photo.img.complete && panel.photo.img.naturalWidth > 0, 'img loaded')
        ck(panel.photo.img.loading === 'lazy' && panel.photo.img.decoding === 'async', 'img lazy+async')
        ck((panel.photo.img.alt ?? '').includes(entry.displayName), `img alt includes displayName (${panel.photo.img.alt})`)
        primaryBox = panel.photo.img.rect ? { width: Math.round(panel.photo.img.rect.width), height: Math.round(panel.photo.img.rect.height) } : null
        primaryNatural = { width: panel.photo.img.naturalWidth, height: panel.photo.img.naturalHeight }
        primaryAspect = panel.photo.img.naturalWidth / panel.photo.img.naturalHeight
        const expectedDims = diskDims.get(entry.photo.url)
        ck(!!expectedDims && primaryNatural.width === expectedDims.width && primaryNatural.height === expectedDims.height, `natural dims match disk ${expectedDims?.width}x${expectedDims?.height} (${primaryNatural.width}x${primaryNatural.height})`)
        ck(panel.photo.img.rect && panel.photo.img.rect.width >= minW, `displayed width >=${minW} (${Math.round(panel.photo.img.rect?.width ?? 0)})`)
        ck(panel.photo.img.rect && panel.photo.img.rect.height >= 80, `displayed height >=80 (${Math.round(panel.photo.img.rect?.height ?? 0)})`)
        ck(panel.photo.img.rect && panel.rect && panel.photo.img.rect.left >= panel.rect.left - 1 && panel.photo.img.rect.right <= panel.rect.right + 1, 'img inside panel horizontally')
        ck(panel.photo.img.rect && panel.photo.img.rect.height <= 151, `displayed height <=150 maxHeight (${Math.round(panel.photo.img.rect?.height ?? 0)})`)
      }
      ck(panel.photo.galleryCount === (recs.length > 1 ? recs.length : 0), `gallery thumbs ${recs.length > 1 ? recs.length : 0} (${panel.photo.galleryCount})`)
      if (recs.length > 1) {
        ck(panel.photo.thumbButtons.length === recs.length && panel.photo.thumbButtons.every((b) => b.w >= 44 && b.h >= 44), `thumbs >=44px (${panel.photo.thumbButtons.map((b) => `${Math.round(b.w)}x${Math.round(b.h)}`).join(',')})`)
        ck(panel.photo.thumbButtons[0]?.pressed === 'true' && panel.photo.thumbButtons.slice(1).every((b) => b.pressed === 'false'), 'initial thumb pressed state')
        ck(panel.photo.thumbButtons.every((b, i) => (b.label ?? '').includes(`${i + 1}枚目`) && (b.label ?? '').includes(recs[i].title)), 'thumb aria-labels match records')
      }
      ck((panel.photo.caption ?? '').includes(primaryRec.title), `caption includes primary title (${panel.photo.caption})`)
      if (recs.length > 1) ck((panel.photo.caption ?? '').includes(`1/${recs.length}`), `caption includes 1/${recs.length} (${panel.photo.caption})`)
      const expectedCategoryLabel = PHOTO_CATEGORY_LABELS[primaryRec.category] ?? primaryRec.category
      ck(panel.photo.category === expectedCategoryLabel, `category label ${expectedCategoryLabel} (${panel.photo.category})`)
      ck((panel.photo.meta ?? '').includes(primaryRec.attribution ?? '\u0000'), `meta includes attribution (${panel.photo.meta})`)
      ck((panel.photo.meta ?? '').includes(primaryRec.license ?? '\u0000'), `meta includes license (${primaryRec.license})`)
      ck((panel.photo.meta ?? '').includes(primaryRec.attribution ?? '') || (panel.photo.meta ?? '').includes(primaryRec.author ?? '\u0000'), `meta includes author/attribution (${panel.photo.meta})`)
      ck((panel.photo.metaAnchors ?? []).length === 0, 'meta zero anchors')
      ck(!(panel.photo.meta ?? '').includes('出典') && !(panel.photo.meta ?? '').includes('All rights reserved') && !(panel.photo.meta ?? '').includes('再利用条件未確認'), `meta no 出典/legacy license (${panel.photo.meta})`)
      if (isLocal) {
        ck(primaryRec.permissionStatus === (EXPECTED_AUTHORIZED_IDS.includes(bid) ? PERMISSION_STATUS : undefined), `permissionStatus on adopted record (${primaryRec.permissionStatus})`)
        if (EXPECTED_AUTHORIZED_IDS.includes(bid)) {
          ck((panel.photo.meta ?? '').includes(PERMISSION_LICENSE) && (panel.photo.meta ?? '').includes('ユーザー申告'), `meta shows permission wording (${panel.photo.meta})`)
        }
      }
      if (isGroupLocal) {
        ck((panel.photo.groupCaption ?? '') === '施設群写真（個別建物の写真ではありません）', 'group-local caption explicit')
        ck((panel.photo.img?.alt ?? '').includes('施設群写真'), 'group-local alt includes 施設群写真')
      } else {
        ck(panel.photo.groupCaption === null, 'local individual no group caption')
      }
    } else if (isLinkOnly) {
      ck(panel.photo.mode === mode, `link-only mode ${mode} (${panel.photo.mode})`)
      ck(panel.photo.imageType === mode, `link-only data-image-type ${mode} (${panel.photo.imageType})`)
      ck(panel.photo.state === (mode === 'group_photo_link' ? 'group-only' : 'official-link'), `link-only state (${panel.photo.state})`)
      ck(panel.photo && !panel.photo.hasImg && panel.imgCount === 0, `link-only no img (imgs=${panel.imgCount})`)
      ck(panel.photo.linkItems.length === 0 && panel.photo.photoAnchors.length === 0, `link-only zero links/anchors (${panel.photo.linkItems.length}/${panel.photo.photoAnchors.length})`)
      ck(panel.photo.meta === null, `link-only no attribution meta (${panel.photo.meta})`)
      ck(panel.photo.caption === null && panel.photo.thumbButtons.length === 0, 'link-only no caption/thumbs')
      ck((panel.photo.text ?? '') === (mode === 'group_photo_link' ? '施設群写真のみ' : '写真あり（外部）'), `link-only honest status text (${panel.photo.text})`)
      ck(!(panel.photo.text ?? '').includes('AI生成'), 'link-only text no AI')
      if (mode === 'group_photo_link') ck(!(panel.photo.text ?? '').includes('公式'), 'group link text no 公式 anchor wording')
    } else if (isNoPhoto) {
      ck(panel.photo.mode === 'no_photo', `no-photo mode (${panel.photo.mode})`)
      ck(panel.photo.imageType === 'none', `no-photo imageType none (${panel.photo.imageType})`)
      ck(panel.photo.state === 'no-photo', `no-photo state (${panel.photo.state})`)
      ck(panel.photo && !panel.photo.hasImg && panel.imgCount === 0, `no-photo zero img (imgs=${panel.imgCount})`)
      ck(panel.photo.linkItems.length === 0 && panel.photo.photoAnchors.length === 0, `no-photo no links (${panel.photo.linkItems.length})`)
      ck((panel.photo.text ?? '') === '写真なし', `no-photo honest text (${panel.photo.text})`)
      ck(panel.photo.meta === null, 'no-photo no attribution meta')
      ck(panel.photo.caption === null && panel.photo.thumbButtons.length === 0, 'no-photo no caption/thumbs')
    } else {
      ck(false, `unhandled photo mode ${mode}`)
    }
  }

  const observed = {
    viewport: vpLabel,
    photoMode: panel.photo?.mode ?? null,
    photoState: panel.photo?.state ?? null,
    photoImageType: panel.photo?.imageType ?? null,
    realPhotoPresent: panel.photo?.hasImg ?? false,
    realPhotoPath: panel.photo?.hasImg ? panel.photo.img?.src ?? null : null,
    primaryDisplayedBox: primaryBox,
    primaryNaturalSize: primaryNatural,
    primaryAspect: primaryAspect,
    photoTitleCaption: panel.photo?.caption ?? null,
    photoMeta: panel.photo?.meta ?? null,
    galleryThumbCount: panel.photo?.galleryCount ?? 0,
    photoLinkCount: panel.photo?.linkItems.length ?? 0,
    photoLinks: panel.photo?.linkItems ?? [],
    panelAnchorCount: panel.panelAnchorCount,
    labels: panel.labels,
    fields: panel.lines.map((l) => `${l.label}: ${l.text.slice(l.label.length + 1).trim()}`.slice(0, 200)),
    aiAbsence: {
      refElementCount: panel.refElCount,
      bodyRefElementCount: panel.bodyRefElements,
      aiAttrCount: panel.panelAiAttrCount + panel.bodyAiAttrCount,
      panelAiTextHits: panel.panelAiTextHits,
      bodyAiTextHits: panel.bodyAiTextHits,
    },
    metadataLine: panel.photo?.meta ?? null,
    panelRect: panel.rect,
    scrollOk: panel.scrollOk,
    docScrollOk: panel.docScrollOk,
    imgCount: panel.imgCount,
    assertionsCount: asserts.length,
  }
  return { fails, asserts, observed, panel }
}

async function scrollTargetIntoView() {
  await evalJs(`(() => { const el = document.querySelector('[data-testid="sfc-final25d-panel-photo"]'); if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return true; })()`)
  await sleep(120)
}

const runtime = {
  phase: 'Phase 19',
  masterSha256: MASTER_SHA,
  environment: { browser: 'Microsoft Edge headless (CDP)', edgePath: EDGE, mode: 'PC viewport emulation only; real device not tested', node: process.version, os: process.platform },
  preflight: {
    ok: preflightFailures.length === 0,
    failures: preflightFailures,
    counts: {
      total: MASTER.buildings.length, actual: ACTUAL.length, nonBuilding: NONBUILDING.length,
      localIndividualBuildings: LOCAL_IDS.length, authorizedLocalBuildings: EXPECTED_AUTHORIZED_IDS.length,
      localIndividualFiles: INDIVIDUAL_LOCAL_FILES.length, authorizedOfficialFiles: AUTHORIZED_FILES.length,
      groupLocalBuildings: GROUP_LOCAL_IDS.length, groupLocalFiles: GROUP_LOCAL_FILES.length,
      campusFiles: CAMPUS_FILES.length, totalLocalFiles: ALL_LOCAL_FILES.length,
      groupLinkOnlyBuildings: GROUP_LINK_IDS.length, officialLinkOnlyBuildings: OFFICIAL_LINK_IDS.length,
      noPhotoBuildings: NO_PHOTO_IDS.length, multiPhotoLocalBuildings: MULTI_PHOTO_LOCAL_IDS.length,
      modeCounts: Object.fromEntries(Object.entries(MODE_IDS).map(([k, v]) => [k, v.length])),
    },
  },
  viewports: {},
  nonBuildingChecks: [],
  loops: { desktop: {}, mobilePortrait: {} },
  runtimeErrors: null,
  aiAbsenceSummary: null,
  screenshots: [],
  screenshotMeta: [],
  failures: [],
  checkpoints: [],
}
const detailedChecks = {}
const coverageExtra = {}
let nonBuildingChecks = []

const isBenignHttp = (e) => {
  const u = e.url ?? ''
  return u.includes('/favicon.ico') || (e.type === 'loadingFailed' && /ERR_ABORTED/.test(e.errorText ?? ''))
}
function errorSnapshot() {
  return {
    pageErrors: pageErrors.length,
    consoleErrors: consoleErrors.length,
    httpErrors: httpErrors.filter((e) => !isBenignHttp(e)).length,
    httpErrorsRaw: httpErrors.length,
    consoleAll: consoleAll.length,
  }
}

async function clickThumbAndWait(vpKey, recs, index) {
  await clickTestId(`sfc-final25d-panel-photo-thumb-${index}`)
  await waitFor(`(() => {
    const ph=document.querySelector('[data-testid="sfc-final25d-panel-photo"]');
    const i=document.querySelector('[data-testid="sfc-final25d-panel-photo-img"]');
    const imgs=[...document.querySelectorAll('[data-testid="sfc-final25d-panel"] img')];
    return !!ph && ph.getAttribute('data-photo-state')==='loaded' && !!i && i.getAttribute('src')===${JSON.stringify(recs[index].url)} && i.complete && i.naturalWidth>0 && imgs.every((im)=>im.complete && im.naturalWidth>0);
  })()`, 8000, `${vpKey} gallery thumb ${index}`).catch(() => {})
  await sleep(80)
}

// 複数写真ギャラリーの全サムネイルを選択・読み込み検証（選択→戻す）
async function verifyGallery(vp, bid, entry, recs, opts = {}) {
  const vpKey = vp.key
  const vpLabel = vp.label
  const isDesktop = vpKey === 'desktop-1440x900'
  const isGroupMode = expectedPhotoMode(entry) === 'group_local_image'
  const out = { shots: [], indicesChecked: [] }
  const ex = []
  // 先頭は初期表示のまま検証（選択済みサムネイルの再クリックはしない）。
  const first = await getPanelState()
  const firstImg = first.photo?.img
  const firstExp = diskDims.get(recs[0].url)
  const firstOk = first.photo?.mode === expectedPhotoMode(entry) && first.photo?.state === 'loaded' && firstImg?.src === recs[0].url && firstImg?.complete && firstImg?.naturalWidth === firstExp?.width && firstImg?.naturalHeight === firstExp?.height &&
    (first.photo?.caption ?? '').includes(recs[0].title) && (first.photo?.caption ?? '').includes(`1/${recs.length}`) &&
    (first.photo?.meta ?? '').includes(recs[0].attribution ?? '\u0000') && (first.photo?.meta ?? '').includes(recs[0].license ?? '\u0000') &&
    !(first.photo?.meta ?? '').includes('出典') && !(first.photo?.meta ?? '').includes('All rights reserved') &&
    first.photo?.thumbButtons?.[0]?.pressed === 'true' && first.photo.thumbButtons.slice(1).every((b) => b.pressed === 'false') &&
    first.photo?.thumbButtons?.[0]?.label?.includes(recs[0].title) &&
    (first.photo?.photoAnchors?.length ?? 0) === 0 && first.panelAnchorCount === 0 &&
    (isGroupMode ? (first.photo?.groupCaption ?? '') === '施設群写真（個別建物の写真ではありません）' : first.photo?.groupCaption === null) &&
    firstImg?.rect && firstImg.rect.width >= 80 && firstImg.rect.height >= 80
  if (recs[0].permissionStatus === PERMISSION_STATUS || EXPECTED_AUTHORIZED_IDS.includes(bid)) {
    if (!isGroupMode) ex.push({ name: `${bid} gallery[0] permission wording`, ok: (first.photo?.meta ?? '').includes(PERMISSION_LICENSE) && (first.photo?.meta ?? '').includes('ユーザー申告') })
  }
  ex.push({ name: `${bid} gallery[0] selects/loads ${recs[0].url} (${firstImg?.src}, ${firstImg?.naturalWidth}x${firstImg?.naturalHeight})`, ok: !!firstOk })
  out.indicesChecked.push(0)
  for (let i = 1; i < recs.length; i += 1) {
    await clickThumbAndWait(vpKey, recs, i)
    const st = await getPanelState()
    const img = st.photo?.img
    const expDims = diskDims.get(recs[i].url)
    const ok = st.photo?.mode === expectedPhotoMode(entry) && st.photo?.state === 'loaded' && img?.src === recs[i].url && img?.complete && img?.naturalWidth === expDims?.width && img?.naturalHeight === expDims?.height &&
      (st.photo?.caption ?? '').includes(recs[i].title) && (st.photo?.caption ?? '').includes(`${i + 1}/${recs.length}`) &&
      (st.photo?.meta ?? '').includes(recs[i].attribution ?? '\u0000') && (st.photo?.meta ?? '').includes(recs[i].license ?? '\u0000') &&
      !(st.photo?.meta ?? '').includes('出典') && !(st.photo?.meta ?? '').includes('All rights reserved') &&
      st.photo?.thumbButtons?.[i]?.pressed === 'true' && st.photo.thumbButtons.filter((b, j) => j !== i).every((b) => b.pressed === 'false') &&
      st.photo?.thumbButtons?.[i]?.label?.includes(recs[i].title) &&
      (st.photo?.photoAnchors?.length ?? 0) === 0 && st.panelAnchorCount === 0 &&
      (isGroupMode ? (st.photo?.groupCaption ?? '') === '施設群写真（個別建物の写真ではありません）' : st.photo?.groupCaption === null) &&
      img?.rect && img.rect.width >= 80 && img.rect.height >= 80
    if (!isGroupMode && (recs[i].permissionStatus === PERMISSION_STATUS || EXPECTED_AUTHORIZED_IDS.includes(bid))) {
      ex.push({ name: `${bid} gallery[${i}] permission wording`, ok: (st.photo?.meta ?? '').includes(PERMISSION_LICENSE) && (st.photo?.meta ?? '').includes('ユーザー申告') })
    }
    ex.push({ name: `${bid} gallery[${i}] selects/loads ${recs[i].url} (${img?.src}, ${img?.naturalWidth}x${img?.naturalHeight})`, ok: !!ok })
    out.indicesChecked.push(i)
    if (isDesktop && opts.shots) {
      const shotName = `desktop-1440x900-panel-${bid}-gallery-${i + 1}.png`
      out.shots.push(await screenshot(shotName, `${bid} ギャラリー${i + 1}/${recs.length} ${recs[i].title}`))
    }
  }
  // 先頭に戻す（別インデックスからの切替なので再読込される）
  if (recs.length > 1) {
    await clickThumbAndWait(vpKey, recs, 0)
    const back = await getPanelState()
    ex.push({ name: `${bid} gallery returns to first photo`, ok: back.photo?.img?.src === recs[0].url && (back.photo?.caption ?? '').includes(`1/${recs.length}`) && back.photo?.thumbButtons?.[0]?.pressed === 'true' })
  }
  return { ex, out }
}

async function runDetailedRep(vp, bid) {
  const vpKey = vp.key
  const vpLabel = vp.label
  const entry = MASTER_BY_ID.get(bid)
  const item = await selectViaList(bid)
  if (!isNonBuildingEntry(entry) && ['local_image', 'group_local_image'].includes(expectedPhotoMode(entry))) await waitPanelLoaded(entry, 10000)
  else await sleep(150)
  const panel = await getPanelState()
  const core = coreValidate(bid, panel, item, vp)
  const extra = []
  const ex = (cond, msg) => { extra.push({ name: msg, ok: !!cond }); if (!cond) core.fails.push(`${vpKey}:${bid}:${msg}`) }
  const isDesktop = vpKey === 'desktop-1440x900'
  const mode = expectedPhotoMode(entry)

  if (['local_image', 'group_local_image'].includes(mode)) {
    const recs = mode === 'local_image' ? adoptedIndividual(entry) : adoptedGroup(entry)
    const primaryRec = recs.find((p) => p.adopted && p.url === entry.photo.url) ?? recs[0]
    if (recs.length > 1) {
      const g = await verifyGallery(vp, bid, entry, recs, { shots: isDesktop && ['B030', 'B034', 'B040', 'B043', 'B049', 'B064', 'B066', 'B068', 'B080', 'B013', 'B048'].includes(bid) })
      for (const x of g.ex) ex(x.ok, `[gallery] ${x.name}`)
      if (g.out.shots.length > 0) detailedChecks[`${vpKey}:${bid}:galleryShots`] = g.out.shots
    }
    if (bid === 'B076') {
      ex(panel.photo?.img?.src === '/images/sfc-buildings/official-B076-1.webp', 'B076 extracted PDF image src')
      ex(panel.photo?.img?.naturalWidth === 796 && panel.photo?.img?.naturalHeight === 552, `B076 extracted image 796x552 (${panel.photo?.img?.naturalWidth}x${panel.photo?.img?.naturalHeight})`)
      ex((panel.photo?.caption ?? '').includes('セミナーゲストハウス'), `B076 caption extracted photo (${panel.photo?.caption})`)
      ex((panel.photo?.meta ?? '').includes('慶應義塾大学') && (panel.photo?.meta ?? '').includes(PERMISSION_LICENSE), `B076 permission meta (${panel.photo?.meta})`)
      ex(!(panel.photo?.meta ?? '').includes('All rights reserved') && !panel.innerText.includes('出典'), 'B076 no legacy license/出典')
    }
  }

  if (bid === 'B048') {
    const recs = adoptedIndividual(entry)
    ex(panel.photo?.galleryCount === 5, `B048 gallery 5 thumbs (${panel.photo?.galleryCount})`)
    ex(panel.photo?.img?.src === '/images/sfc-buildings/omega-east.webp', 'B048 initial omega-east')
    ex(panel.photo?.img?.loading === 'lazy' && panel.photo?.img?.decoding === 'async', 'B048 lazy+async')
    ex((panel.photo?.caption ?? '').includes('1/5'), 'B048 caption 1/5')
    ex(panel.photo?.thumbButtons.every((b) => b.w >= 44 && b.h >= 44), 'B048 thumbs >=44px')
    await clickThumbAndWait(vpKey, recs, 2)
    const hall = await getPanelState()
    ex(hall.photo?.img?.src === '/images/sfc-buildings/omega-hall.webp', 'B048 thumb3 omega-hall')
    ex((hall.photo?.caption ?? '').includes('3/5') && (hall.photo?.caption ?? '').includes('大講義室'), `B048 hall caption 3/5 (${hall.photo?.caption})`)
    ex((hall.photo?.meta ?? '').includes('Douglas Perkins') && (hall.photo?.meta ?? '').includes('CC BY 4.0'), 'B048 hall meta')
    ex((hall.photo?.metaAnchors ?? []).length === 0 && hall.photo?.photoAnchors.length === 0, 'B048 hall zero meta anchors')
    ex(hall.photo?.thumbButtons?.[2]?.pressed === 'true' && hall.photo?.thumbButtons?.[0]?.pressed === 'false', 'B048 aria-pressed follows selection')
    let galleryShot = null
    if (isDesktop) galleryShot = await screenshot('desktop-1440x900-panel-B048-omega-hall.png', 'B048 サムネイル3枚目 Ω館大講義室 選択')
    await clickThumbAndWait(vpKey, recs, 0)
    const back = await getPanelState()
    ex(back.photo?.img?.src === '/images/sfc-buildings/omega-east.webp' && (back.photo?.caption ?? '').includes('1/5'), 'B048 thumb1 returns omega-east 1/5')
    ex((back.photo?.meta ?? '').includes('KK 2535') && (back.photo?.meta ?? '').includes('CC BY-SA 3.0'), 'B048 omega-east meta')
    ex((back.photo?.meta ?? '').includes('Wikimedia Commons'), 'B048 omega-east attribution')
    // error fallback（Phase19: フォールバックリンクなし・画像なし・正直メッセージ）
    await evalJs(`(() => { const i=document.querySelector('[data-testid="sfc-final25d-panel-photo-img"]'); if (!i) return false; i.dispatchEvent(new Event('error', { bubbles: true })); return true; })()`)
    await waitFor(`document.querySelector('[data-testid="sfc-final25d-panel-photo"]')?.getAttribute('data-photo-state') === 'error'`, 4000, `${vpKey} B048 fallback state`).catch(() => {})
    const fb = await getPanelState()
    ex(fb.photo?.state === 'error', `B048 fallback state error (${fb.photo?.state})`)
    ex((fb.photo?.text ?? '') === '画像を読み込めませんでした', `B048 fallback text (${fb.photo?.text})`)
    ex(fb.photo && !fb.photo.hasImg && fb.photo.pageImgCount === 0 && fb.imgCount === 0, 'B048 fallback hides broken img')
    ex(fb.photo?.fallbackLink === null && fb.photo?.linkItems.length === 0 && fb.panelAnchorCount === 0, 'B048 fallback no link/anchors')
    ex(fb.refElCount === 0 && fb.panelAiAttrCount === 0 && fb.panelAiTextHits.length === 0 && fb.legacyHits.length === 0, 'B048 fallback no AI')
    let fallbackShot = null
    if (isDesktop) fallbackShot = await screenshot('desktop-1440x900-panel-B048-photo-fallback.png', 'B048 画像読み込み失敗時のフォールバック表示')
    detailedChecks[`${vpKey}:B048`] = { ...(detailedChecks[`${vpKey}:B048`] ?? {}), galleryShot, fallbackShot, state: fb.photo?.state, fallbackLink: fb.photo?.fallbackLink ?? null }
    // reload cleanly so the representative panel screenshot shows the loaded real photo
    await closePanel()
    const item2 = await selectViaList(bid)
    await waitPanelLoaded(entry, 8000)
    const reloaded = await getPanelState()
    ex(reloaded.photo?.state === 'loaded' && reloaded.photo?.img?.complete && reloaded.photo.img.naturalWidth > 0 && reloaded.photo?.img?.src === '/images/sfc-buildings/omega-east.webp', 'B048 reopens cleanly loaded')
    return { item: item2, panel: reloaded, core: { ...core, extra }, extra }
  }

  if (bid === 'B013') {
    const recs = adoptedIndividual(entry)
    ex(panel.photo?.galleryCount === 4, `B013 gallery 4 thumbs (${panel.photo?.galleryCount})`)
    ex(panel.photo?.img?.src === recs[0].url, 'B013 initial tau-curved-facade')
    ex((panel.photo?.caption ?? '').includes('1/4'), 'B013 caption 1/4')
    await clickThumbAndWait(vpKey, recs, 2)
    const sel = await getPanelState()
    ex(sel.photo?.img?.src === recs[2].url, 'B013 thumb3 tau-atrium-lounge')
    ex((sel.photo?.caption ?? '').includes('3/4') && (sel.photo?.caption ?? '').includes(recs[2].title), `B013 thumb3 caption 3/4 (${sel.photo?.caption})`)
    ex((sel.photo?.meta ?? '').includes('Olivier Thereaux') && (sel.photo?.meta ?? '').includes('CC BY 3.0'), 'B013 thumb3 meta')
    let galleryShot = null
    if (isDesktop) galleryShot = await screenshot('desktop-1440x900-panel-B013-thumb3.png', 'B013 サムネイル3枚目 τ館アトリウム・ラウンジ 選択')
    await clickThumbAndWait(vpKey, recs, 0)
    const back = await getPanelState()
    ex(back.photo?.img?.src === recs[0].url && (back.photo?.caption ?? '').includes('1/4'), 'B013 thumb1 returns first')
    detailedChecks[`${vpKey}:B013`] = { ...(detailedChecks[`${vpKey}:B013`] ?? {}), galleryShot }
  }

  if (bid === 'B039') {
    const recs = adoptedIndividual(entry)
    ex(panel.photo?.galleryCount === 2, `B039 gallery 2 thumbs (${panel.photo?.galleryCount})`)
    ex(panel.photo?.img?.src === recs[0].url, 'B039 initial gamma-gymnasium-front')
    ex((panel.photo?.caption ?? '').includes('1/2'), 'B039 caption 1/2')
    await clickThumbAndWait(vpKey, recs, 1)
    const sel = await getPanelState()
    ex(sel.photo?.img?.src === recs[1].url, 'B039 thumb2 gamma-gymnasium-side')
    ex((sel.photo?.caption ?? '').includes('2/2') && (sel.photo?.caption ?? '').includes(recs[1].title), 'B039 thumb2 caption 2/2')
    ex((sel.photo?.meta ?? '').includes('Jeremy Hall') && (sel.photo?.meta ?? '').includes('CC BY 2.0'), 'B039 thumb2 meta')
    await clickThumbAndWait(vpKey, recs, 0)
    const back = await getPanelState()
    ex(back.photo?.img?.src === recs[0].url && (back.photo?.caption ?? '').includes('1/2'), 'B039 thumb1 returns first')
  }

  if (['B008', 'B041', 'B044', 'B057', 'B033'].includes(bid)) {
    const recs = adoptedIndividual(entry)
    ex(recs.length === 1, `${bid} single adopted individual photo (${recs.length})`)
    ex(panel.photo?.galleryCount === 0, `${bid} single photo no thumbs (${panel.photo?.galleryCount})`)
    ex(panel.photo?.img?.src === recs[0].url, `${bid} img src ${recs[0].url}`)
    ex((panel.photo?.caption ?? '').includes(recs[0].title), `${bid} caption title`)
    ex((panel.photo?.meta ?? '').includes(recs[0].attribution) && (panel.photo?.meta ?? '').includes(recs[0].license), `${bid} meta attribution/license`)
    ex((panel.photo?.meta ?? '').includes(recs[0].author) || recs[0].attribution.includes(recs[0].author), `${bid} meta author`)
  }

  if (bid === 'B008') {
    ex(panel.title === 'Δ館（西棟）', `B008 title Δ館（西棟） (${panel.title})`)
    ex(panel.photo?.mode === 'local_image' && panel.photo?.imageType === 'verified_building_photo', 'B008 mode/imageType')
    ex(panel.photo?.img?.src === '/images/sfc-buildings/delta-west-steps.webp', `B008 delta-west-steps img (${panel.photo?.img?.src})`)
    ex(!(panel.photo?.text ?? '').includes('学生ラウンジ') && !panel.innerText.includes('学生ラウンジ'), 'B008 no 学生ラウンジ in panel')
    ex(!panel.innerText.includes('student-lounge-steps') && !(panel.photo?.outerHtml ?? '').includes('student-lounge-steps'), 'B008 no old path')
    ex((panel.photo?.caption ?? '').includes('Δ館（西棟） 外観') && (panel.photo?.caption ?? '').includes('大階段'), `B008 caption (${panel.photo?.caption})`)
    ex((panel.photo?.meta ?? '').includes('Jeremy Hall') && (panel.photo?.meta ?? '').includes('CC BY 2.0'), 'B008 meta Jeremy Hall/CC BY 2.0')
  }

  if (bid === 'B044') {
    ex(panel.title === '学生ラウンジ', `B044 title 学生ラウンジ (${panel.title})`)
    ex(panel.photo?.mode === 'local_image' && panel.photo?.imageType === 'verified_building_photo', 'B044 mode/imageType')
    ex(panel.photo?.img?.src === '/images/sfc-buildings/student-lounge-terrace.webp', `B044 terrace img (${panel.photo?.img?.src})`)
    ex(!panel.innerText.includes('student-lounge-steps') && !(panel.photo?.outerHtml ?? '').includes('student-lounge-steps'), 'B044 old path absent from panel')
    ex(!panel.innerText.includes('2874191668') && !(panel.photo?.outerHtml ?? '').includes('2874191668'), 'B044 old Flickr id absent from panel')
    ex(!panel.innerText.includes('Δ館'), 'B044 no Δ館 text')
    ex((panel.photo?.caption ?? '').includes('学生ラウンジ 外観') && (panel.photo?.caption ?? '').includes('サブウェイ') && (panel.photo?.caption ?? '').includes('屋上'), `B044 caption terrace (${panel.photo?.caption})`)
    ex(!(panel.photo?.text ?? '').includes('階段'), 'B044 no 階段 text in photo block')
    ex((panel.photo?.meta ?? '').includes('Jeremy Hall') && (panel.photo?.meta ?? '').includes('CC BY 2.0'), 'B044 meta Jeremy Hall/CC BY 2.0')
  }

  if (bid === 'B041') {
    ex(panel.photo?.img?.src === '/images/sfc-buildings/mu-media-center.webp', 'B041 mu-media-center img')
    ex((panel.photo?.caption ?? '').includes('Μ館（メディアセンター）外観'), `B041 caption (${panel.photo?.caption})`)
    ex((panel.photo?.meta ?? '').includes('Jeremy Hall') && (panel.photo?.meta ?? '').includes('CC BY 2.0'), 'B041 meta Jeremy Hall/CC BY 2.0')
  }

  if (bid === 'B057') {
    ex(panel.photo?.img?.src === '/images/sfc-buildings/alpha-main-stairs.webp', 'B057 alpha-main-stairs img')
    ex((panel.photo?.caption ?? '').includes('α館（本館）正面大階段と校舎外観'), `B057 caption (${panel.photo?.caption})`)
    ex((panel.photo?.meta ?? '').includes('Jeremy Hall') && (panel.photo?.meta ?? '').includes('CC BY 2.0'), 'B057 meta Jeremy Hall/CC BY 2.0')
  }

  if (bid === 'B042') {
    ex(panel.photo?.mode === 'group_photo_link', 'B042 mode group_photo_link')
    ex(panel.photo?.state === 'group-only', `B042 state group-only (${panel.photo?.state})`)
    ex(panel.photo && !panel.photo.hasImg && panel.imgCount === 0, 'B042 no real img')
    ex(panel.photo?.linkItems.length === 0 && panel.photo?.photoAnchors.length === 0 && panel.panelAnchorCount === 0, 'B042 no links/anchors')
    ex((panel.photo?.text ?? '') === '施設群写真のみ', `B042 honest group text (${panel.photo?.text})`)
    ex(!(panel.photo?.text ?? '').includes('AI生成') && panel.photo?.meta === null, 'B042 no AI/meta')
  }

  if (bid === 'B066') {
    ex(panel.photo?.mode === 'local_image', 'B066 mode local_image')
    ex(panel.photo?.state === 'loaded' && panel.photo?.img?.src === '/images/sfc-buildings/official-B066-1.webp', 'B066 first local img')
    ex(panel.photo?.galleryCount === 2, `B066 gallery 2 (${panel.photo?.galleryCount})`)
    ex(!panel.innerText.includes('DFF-M') && !panel.innerText.includes('fabcampus') && !panel.innerText.includes('金工に特化'), 'B066 provisional DFF-M/PDF hidden')
    ex((panel.photo?.meta ?? '').includes('坂倉建築研究所') && (panel.photo?.meta ?? '').includes(PERMISSION_LICENSE), `B066 permission meta (${panel.photo?.meta})`)
    ex(!(panel.photo?.meta ?? '').includes('All rights reserved') && !(panel.photo?.meta ?? '').includes('再利用条件未確認') && !panel.innerText.includes('出典'), 'B066 no legacy license/出典')
  }

  if (bid === 'B016') {
    ex(panel.photo?.mode === 'local_image', 'B016 mode local_image')
    ex(panel.photo?.state === 'loaded' && panel.photo?.img?.src === '/images/sfc-buildings/official-B016-1.webp', 'B016 local lounge img')
    ex(panel.photo?.galleryCount === 0, 'B016 single photo no gallery')
    ex(!panel.innerText.includes(B016_PROVISIONAL_TITLE) && !panel.innerText.includes('学生食堂（Σ館・施設設備ページ）'), 'B016 provisional cafeteria hidden')
    ex((panel.photo?.caption ?? '').includes('鴨池ラウンジ'), `B016 caption 鴨池ラウンジ (${panel.photo?.caption})`)
    ex((panel.photo?.meta ?? '').includes('慶應義塾大学公式サイト') && (panel.photo?.meta ?? '').includes(PERMISSION_LICENSE), `B016 meta permission (${panel.photo?.meta})`)
    ex(!panel.innerText.includes('写真あり（外部）'), 'B016 no 写真あり（外部）')
  }

  if (bid === 'B071') {
    ex(panel.photo?.mode === 'local_image' && panel.photo?.img?.src === '/images/sfc-buildings/official-B071-1.webp', 'B071 local beta-b1 img')
    ex(!panel.innerText.includes('Digital Fabrication Factory - Wood') && !panel.innerText.includes('木工に特化') && !panel.innerText.includes('未来創造塾の敷地') && !panel.innerText.includes('fabcampus') && !panel.innerText.includes('fab_campus_guidebook') && !panel.innerText.includes('DFF-W(Digital Fabrication Factory - Wood)'), 'B071 skipped PDF record not shown/leaked')
  }

  if (bid === 'B080') {
    ex(panel.photo?.mode === 'local_image', 'B080 mode local_image')
    ex(panel.photo?.galleryCount === 2, `B080 gallery 2 (${panel.photo?.galleryCount})`)
    ex(panel.photo?.img?.src === '/images/sfc-buildings/official-B080-1.webp', 'B080 first img')
    ex(!panel.innerText.includes('看護医療学部（円形写真') && !panel.innerText.includes('2c7b064014aa9d54') && !panel.innerText.includes('円形写真'), 'B080 skipped PDF record not shown/leaked')
    ex((panel.photo?.meta ?? '').includes('慶應義塾大学公式サイト'), `B080 first meta normalized (${panel.photo?.meta})`)
  }

  if (bid === 'B012') {
    ex(item.status === 'provisional', 'B012 provisional list badge')
    ex((panel.statusLabel ?? '').includes('未確定'), `B012 status 未確定 (${panel.statusLabel})`)
    ex((panel.lineMap['名称確認状態']?.text ?? '') === '' && !panel.innerText.includes('名称確認状態'), 'B012 no legacy 名称確認状態 field')
    ex(panel.photo?.mode === 'group_local_image' && panel.photo?.state === 'loaded', 'B012 group local loaded')
    ex(panel.photo?.imageType === 'group_photo', 'B012 group_photo type')
    ex((panel.photo?.groupCaption ?? '') === '施設群写真（個別建物の写真ではありません）', 'B012 group caption')
    ex(panel.photo?.linkItems.length === 0 && panel.photo?.photoAnchors.length === 0, 'B012 no link items')
    ex((panel.photo?.img?.alt ?? '').includes('施設群写真'), 'B012 group alt')
    ex(panel.photo?.img?.src === '/images/sfc-buildings/junior-high-entrance.webp', 'B012 group real image')
    ex(panel.refElCount === 0 && panel.panelAiAttrCount === 0 && panel.panelAiTextHits.length === 0, 'B012 no reference/AI block')
  }

  if (bid === 'B073') {
    ex(panel.photo?.mode === 'group_photo_link' && panel.photo?.state === 'group-only', 'B073 group_photo_link group-only')
    ex(panel.photo && !panel.photo.hasImg && panel.imgCount === 0, 'B073 no real img')
    ex(panel.photo?.linkItems.length === 0 && panel.photo?.photoAnchors.length === 0, 'B073 no links')
    ex((panel.photo?.meta ?? '').includes('個別写真') === false && panel.photo?.meta === null, 'B073 no individual meta')
    ex(panel.refElCount === 0 && panel.panelAiAttrCount === 0 && panel.panelAiTextHits.length === 0, 'B073 no reference/AI block')
  }

  if (bid === 'B004') {
    ex(panel.photo?.mode === 'no_photo', `B004 mode no_photo (${panel.photo?.mode})`)
    ex(panel.photo?.state === 'no-photo' && panel.photo?.imageType === 'none', 'B004 state no-photo/type none')
    ex(panel.photo && !panel.photo.hasImg && panel.imgCount === 0, 'B004 zero image')
    ex((panel.photo?.text ?? '') === '写真なし', `B004 honest fallback text (${panel.photo?.text})`)
    ex(panel.photo?.meta === null && panel.photo?.linkItems.length === 0 && panel.photo?.fallbackLink === null, 'B004 no meta/links')
    ex(panel.refElCount === 0 && panel.panelAiAttrCount === 0 && panel.panelAiTextHits.length === 0, 'B004 no reference/AI block')
  }

  if (bid === 'B046') {
    ex(item.status === 'unconfirmed', 'B046 unconfirmed badge')
    ex(item.entityCategory === 'non_building_marker', 'B046 list non_building_marker')
    ex((panel.lineMap['種別']?.text ?? '').includes('非建物マーカー（写真対象外）'), 'B046 種別 field')
    ex(panel.labels.length === 2 && panel.labels.includes('概要'), `B046 exactly 概要/種別 (${panel.labels.join(',')})`)
    ex(panel.photo?.state === 'excluded' && panel.photo?.text === '写真対象外', 'B046 photo excluded')
  }

  if (H_VILLAGE_IDS.includes(bid)) {
    ex(!panel.innerText.includes('トップページスライダー') && !panel.innerText.includes('Hヴィレッジ外観（トップページスライダー写真）'), `${bid} H-village grp-03 hidden from panel text`)
    ex(!panel.innerText.includes('Hヴィレッジ') || bid === 'B049' ? true : !panel.innerText.includes('Hヴィレッジ'), `${bid} H-village group text hidden`)
    if (bid === 'B049') {
      ex(panel.photo?.mode === 'local_image' && panel.photo?.galleryCount === 3, 'B049 local 3-photo gallery')
      ex(panel.photo?.img?.src === '/images/sfc-buildings/official-B049-1.webp', 'B049 first authorized photo')
      ex((panel.photo?.caption ?? '').includes('ソルト・ハウス 食堂'), 'B049 first caption')
      ex((panel.photo?.meta ?? '').includes('慶應義塾大学公式サイト') && (panel.photo?.meta ?? '').includes(PERMISSION_LICENSE), 'B049 permission meta')
    } else {
      ex(panel.photo?.mode === 'group_photo_link' && panel.photo?.state === 'group-only', `${bid} group link only state`)
      ex(panel.photo?.linkItems.length === 0 && panel.photo?.photoAnchors.length === 0, `${bid} no anchors`)
      ex((panel.photo?.text ?? '') === '施設群写真のみ', `${bid} honest group text`)
    }
    ex(panel.refElCount === 0 && panel.panelAiAttrCount === 0 && panel.panelAiTextHits.length === 0, `${bid} no reference/AI block`)
  }

  return { item, panel, core: { ...core, extra }, extra }
}

async function main() {
  APP_PORT = await findFreePort(4300, 4340)
  DEBUG_PORT = await findFreePort(9420, 9460)
  APP = `http://127.0.0.1:${APP_PORT}/`
  PROFILE = path.join(process.env.TEMP ?? LOCALAPPDATA, 'opencode', `edge-phase19-profile-${Date.now()}`)
  runtime.url = APP
  runtime.appPort = APP_PORT
  runtime.debugPort = DEBUG_PORT

  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(APP_PORT), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
  let serverLog = ''
  server.stdout.on('data', (d) => { serverLog += String(d) })
  server.stderr.on('data', (d) => { serverLog += String(d) })
  {
    const deadline = Date.now() + 30000
    let up = false
    while (Date.now() < deadline) {
      if (await portListening(APP_PORT)) { up = true; break }
      await sleep(250)
    }
    if (!up) throw new Error('preview server did not start: ' + serverLog)
  }
  plog(`preview server up on ${APP_PORT}`)

  edge = spawn(EDGE, [
    '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${PROFILE}`,
    '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })
  let wsUrl = null
  {
    const deadline = Date.now() + 30000
    while (Date.now() < deadline && !wsUrl) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()
        const page = list.find((t) => t.type === 'page')
        if (page?.webSocketDebuggerUrl) wsUrl = page.webSocketDebuggerUrl
      } catch {}
      if (!wsUrl) await sleep(250)
    }
    if (!wsUrl) throw new Error('Edge CDP endpoint not found')
  }
  ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', (ev) => {
    let msg
    try { msg = JSON.parse(ev.data) } catch { return }
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) p.reject(new Error(msg.error.message ?? JSON.stringify(msg.error)))
      else p.resolve(msg.result ?? {})
      return
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params?.exceptionDetails
      pageErrors.push({ text: d?.text ?? '', description: d?.exception?.description ?? '' })
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const type = msg.params?.type ?? ''
      const args = (msg.params?.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ')
      consoleAll.push({ type, args: args.slice(0, 300) })
      if (type === 'error') consoleErrors.push({ type, args: args.slice(0, 300) })
    } else if (msg.method === 'Network.loadingFailed') {
      httpErrors.push({ type: 'loadingFailed', errorText: msg.params?.errorText ?? '', requestId: msg.params?.requestId ?? '' })
    } else if (msg.method === 'Network.responseReceived') {
      const st = msg.params?.response?.status ?? 0
      if (st >= 400) httpErrors.push({ type: 'http', status: st, url: msg.params?.response?.url ?? '' })
    }
  })
  for (const m of ['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable']) {
    try { await send(m, {}) } catch {}
  }

  const perViewportErrors = {}

  for (const vp of VIEWPORTS) {
    const vpKey = vp.key
    const vpLabel = vp.label
    plog(`viewport ${vpKey} start`)
    const errStart = errorSnapshot()
    const vinfo = {
      viewport: `${vp.width}x${vp.height}`, width: vp.width, height: vp.height, mobile: vp.mobile,
      overview: null, reps: {}, loops: null,
    }
    runtime.viewports[vpKey] = vinfo
    await setViewport(vp.width, vp.height, vp.dsf, vp.mobile)
    await send('Page.navigate', { url: APP })
    await openMap()

    // overview
    const initState = await evalJs(`(() => {
      const q=(s)=>document.querySelector(s);
      const canvas=q('[data-testid="sfc-final25d-canvas"]');
      let canvasNonEmpty=false;
      try{ canvasNonEmpty=!!canvas && canvas.width>0 && canvas.height>0 && canvas.toDataURL('image/png').length>5000; }catch{}
      const bodyText=document.body.innerText ?? '';
      return {
        title: q('[data-testid="sfc-final25d-title"]')?.textContent?.trim() ?? null,
        density: q('[data-testid="sfc-final25d-map-area"]')?.getAttribute('data-label-density') ?? null,
        candidatePressed: q('[data-testid="sfc-final25d-candidate-label-toggle"]')?.getAttribute('aria-pressed') ?? null,
        equipmentPressed: q('[data-testid="sfc-final25d-equipment-toggle"]')?.getAttribute('aria-pressed') ?? null,
        canvasNonEmpty,
        bodyNoNamePending: !bodyText.includes('名称確認中'),
        bodyAiHits: ['AI生成参考画像','実写真ではありません','ai_generated_reference'].filter((t)=>bodyText.includes(t)),
        bodyAiElements: document.querySelectorAll('[data-testid="sfc-final25d-panel-reference-image"], [data-testid="sfc-final25d-panel-reference-img"], [data-ai-generated], [data-image-type="ai_generated_reference"]').length,
      };
    })()`)
    check(initState.title === 'SFC 2.5Dマップ', `${vpKey} title`)
    check(initState.density === 'overview', `${vpKey} density overview`)
    check(initState.canvasNonEmpty, `${vpKey} canvas non-empty`)
    check(initState.candidatePressed === 'false' && initState.equipmentPressed === 'false', `${vpKey} toggles initially OFF`)
    check(initState.bodyNoNamePending, `${vpKey} no 名称確認中 overview`)
    check(initState.bodyAiHits.length === 0 && initState.bodyAiElements === 0, `${vpKey} overview AI absence (${initState.bodyAiHits.join(',')}/${initState.bodyAiElements})`)
    const overviewShot = await screenshot(`${vpKey}-overview.png`, '2.5Dマップ初期表示')
    vinfo.overview = { ...initState, screenshot: overviewShot }

    // list 80 count check
    await openList()
    const listInfo = await evalJs(`(() => {
      const items=[...document.querySelectorAll('[data-testid^="sfc-final25d-building-item-"]')];
      return {
        count: items.length,
        countText: document.querySelector('[data-testid="sfc-final25d-building-count"]')?.textContent?.trim() ?? null,
        noNamePending: !items.some((b)=>(b.innerText||'').includes('名称確認中')),
        noB: !items.some((b)=>/B\\d{3}/.test(b.innerText||'')),
        uniqueNames: new Set(items.map((b)=>(b.querySelector(':scope > span > span')?.textContent ?? '').trim())).size,
      };
    })()`)
    vinfo.listInfo = listInfo
    check(listInfo.count === 80, `${vpKey} list 80 items (${listInfo.count})`)
    check((listInfo.countText ?? '').includes('80'), `${vpKey} list count text 80`)
    check(listInfo.noNamePending && listInfo.noB, `${vpKey} list no 名称確認中/B###`)
    check(listInfo.uniqueNames === 80, `${vpKey} list 80 unique display names`)
    await closeList()

    // Detailed representative panels
    for (const bid of REP_IDS) {
      plog(`rep ${vpKey} ${bid}`)
      const entry = MASTER_BY_ID.get(bid)
      try {
        const r = await runDetailedRep(vp, bid)
        const panel = await getPanelState()
        for (const f of r.core.fails) check(false, `${vpKey} ${f}`)
        check(r.core.asserts.every((a) => a.ok), `${vpKey} ${bid} core assertions`)
        if (vp.mobile) {
          await scrollTargetIntoView()
          const shot = await screenshot(`${vpKey}-panel-${bid}.png`, `${bid} ${entry.displayName} パネル`)
          vinfo.reps[bid] = { screenshot: shot, core: r.core, extra: r.extra }
        } else {
          vinfo.reps[bid] = { core: r.core, extra: r.extra }
        }
        if (!coverageExtra[bid]) coverageExtra[bid] = {}
        coverageExtra[bid][vpLabel] = { core: r.core, extra: r.extra, screenshot: vinfo.reps[bid].screenshot ?? null }
      } catch (e) {
        check(false, `${vpKey} ${bid} detailed rep error: ${String(e.message ?? e).slice(0, 200)}`)
        try { await closePanel() } catch {}
      }
      try { await closePanel() } catch {}
      try { await closeList() } catch {}
    }

    // Full actual-building loop on desktop and mobile portrait
    if (vpKey === 'desktop-1440x900' || vpKey === 'mobile-portrait-390x844') {
      const loopKey = vpKey === 'desktop-1440x900' ? 'desktop' : 'mobilePortrait'
      plog(`full 73 loop start ${vpKey}`)
      const loopRecords = {}
      let opened = 0
      for (let idx = 0; idx < ACTUAL_IDS.length; idx += 1) {
        const bid = ACTUAL_IDS[idx]
        const entry = MASTER_BY_ID.get(bid)
        if ((idx + 1) % 10 === 0) plog(`loop ${vpKey} ${idx + 1}/73 (${bid})`)
        try {
          const item = await selectViaList(bid)
          const loaded = await waitPanelLoaded(entry, 10000)
          const panel = await getPanelState()
          const core = coreValidate(bid, panel, item, vp)
          if (!loaded) core.fails.push(`${bid}:image load timeout`)
          let shot = null
          if (loopKey === 'desktop') {
            await scrollTargetIntoView()
            shot = await screenshot(`desktop-1440x900-panel-${bid}.png`, `${bid} ${entry.displayName} パネル`)
          }
          loopRecords[bid] = {
            buildingId: bid, buildingName: entry.displayName, title: panel.title, status: item.status, entityCategory: entry.entityCategory,
            expectedPhotoMode: expectedPhotoMode(entry), loaded, screenshot: shot ? path.relative(RUN_DIR, shot).replaceAll('\\', '/') : null,
            observed: core.observed, assertions: core.asserts, failures: core.fails, ok: core.fails.length === 0,
          }
          opened += 1
          if (core.fails.length > 0) failures.push(...core.fails.map((f) => `${vpKey} loop ${f}`))
        } catch (e) {
          loopRecords[bid] = { buildingId: bid, buildingName: entry.displayName, ok: false, failures: [String(e.message ?? e).slice(0, 200)], observed: null }
          failures.push(`${vpKey} loop ${bid} error: ${String(e.message ?? e).slice(0, 160)}`)
          try { await closePanel() } catch {}
          try { await closeList() } catch {}
          continue
        }
        try { await closePanel() } catch {}
      }
      runtime.loops[loopKey] = { viewport: vpKey, expected: ACTUAL_IDS.length, opened, records: loopRecords }
      vinfo.loops = { expected: ACTUAL_IDS.length, opened, okCount: Object.values(loopRecords).filter((r) => r.ok).length, failures: failures.filter((f) => f.startsWith(vpKey + ' loop ')).length }
      check(opened === 73, `${vpKey} full loop opened 73 (${opened})`)
      const modeTally = {}
      for (const r of Object.values(loopRecords)) modeTally[r.expectedPhotoMode] = (modeTally[r.expectedPhotoMode] ?? 0) + 1
      vinfo.loops.modeTally = modeTally
      check(modeTally.local_image === 28 && modeTally.group_local_image === 15 && (modeTally.official_photo_link ?? 0) === 0 && modeTally.group_photo_link === 11 && modeTally.no_photo === 19, `${vpKey} loop mode tally 28/15/0/11/19 (${JSON.stringify(modeTally)})`)
    }

    // 7 non-building markers on desktop only
    if (vpKey === 'desktop-1440x900') {
      plog('non-building loop start')
      for (const bid of NONBUILDING_IDS) {
        const entry = MASTER_BY_ID.get(bid)
        try {
          const item = await selectViaList(bid)
          await sleep(100)
          const panel = await getPanelState()
          const core = coreValidate(bid, panel, item, vp)
          let shot = null
          if (core.fails.length === 0) {
            shot = await screenshot(`desktop-1440x900-panel-${bid}.png`, `${bid} ${entry.displayName} 非建物マーカー`)
          }
          const rec = {
            buildingId: bid, buildingName: entry.displayName, title: panel.title, status: item.status, entityCategory: entry.entityCategory,
            screenshot: shot ? path.relative(RUN_DIR, shot).replaceAll('\\', '/') : null, observed: core.observed, assertions: core.asserts, failures: core.fails, ok: core.fails.length === 0,
          }
          nonBuildingChecks.push(rec)
          if (core.fails.length > 0) failures.push(...core.fails.map((f) => `${vpKey} nonbuilding ${f}`))
        } catch (e) {
          nonBuildingChecks.push({ buildingId: bid, buildingName: entry.displayName, ok: false, failures: [String(e.message ?? e).slice(0, 200)] })
          failures.push(`${vpKey} nonbuilding ${bid} error: ${String(e.message ?? e).slice(0, 160)}`)
          try { await closePanel() } catch {}
          try { await closeList() } catch {}
          continue
        }
        try { await closePanel() } catch {}
      }
      runtime.nonBuildingChecks = nonBuildingChecks
      check(nonBuildingChecks.length === 7 && nonBuildingChecks.every((r) => r.ok), 'desktop 7 non-building markers excluded/no image')
    }

    const errEnd = errorSnapshot()
    perViewportErrors[vpKey] = { start: errStart, end: errEnd, pageErrors: errEnd.pageErrors - errStart.pageErrors, consoleErrors: errEnd.consoleErrors - errStart.consoleErrors, httpErrors: errEnd.httpErrors - errStart.httpErrors }
    plog(`viewport ${vpKey} done`)
  }

  // Runtime errors
  const benignHttp = httpErrors.filter(isBenignHttp)
  const filteredHttp = httpErrors.filter((e) => !isBenignHttp(e))
  const filteredConsole = consoleErrors.filter((c) => !/favicon|Content Security Policy/i.test(c.args))
  runtime.runtimeErrors = {
    pageErrors, consoleErrors, consoleAllCount: consoleAll.length,
    consoleErrorsFiltered: filteredConsole, httpErrors: filteredHttp, benignHttp,
    perViewport: perViewportErrors,
  }
  check(pageErrors.length === 0, `no page errors (${pageErrors.length})`)
  check(filteredConsole.length === 0, `no console errors (${filteredConsole.length})`)
  check(filteredHttp.length === 0, `no unexpected HTTP errors (${filteredHttp.length})`)
  for (const vp of VIEWPORTS) {
    const e = perViewportErrors[vp.key]
    check(e && e.pageErrors === 0 && e.consoleErrors === 0 && e.httpErrors === 0, `${vp.key} runtime errors 0 (${JSON.stringify(e)})`)
  }

  // coverage-level cross checks
  for (const loopKey of ['desktop', 'mobilePortrait']) {
    const recs = runtime.loops[loopKey]?.records ?? {}
    check(Object.keys(recs).length === 73, `${loopKey} coverage entries 73 (${Object.keys(recs).length})`)
    check(ACTUAL_IDS.every((id) => recs[id]?.ok === true), `${loopKey} all 73 buildings ok`)
    check(ACTUAL_IDS.every((id) => {
      const a = recs[id]?.assertions ?? []
      const aiAssert = a.find((x) => x.name.startsWith('AI absence'))
      return aiAssert?.ok === true
    }), `${loopKey} all 73 AI absence assertion ok`)
  }
  const desktopRecs = runtime.loops.desktop?.records ?? {}
  const mobileRecs = runtime.loops.mobilePortrait?.records ?? {}
  check(LOCAL_IDS.every((id) => desktopRecs[id]?.observed?.realPhotoPresent === true && desktopRecs[id]?.observed?.photoImageType === 'verified_building_photo' && desktopRecs[id]?.observed?.photoState === 'loaded'), 'desktop 28 local photos verified type loaded')
  check(LOCAL_IDS.every((id) => mobileRecs[id]?.observed?.realPhotoPresent === true && mobileRecs[id]?.observed?.photoImageType === 'verified_building_photo' && mobileRecs[id]?.observed?.photoState === 'loaded'), 'mobile portrait 28 local photos verified type loaded')
  check(GROUP_LOCAL_IDS.every((id) => desktopRecs[id]?.observed?.realPhotoPresent === true && desktopRecs[id]?.observed?.photoImageType === 'group_photo'), 'desktop 15 group-local show group photo')
  check(GROUP_LOCAL_IDS.every((id) => mobileRecs[id]?.observed?.realPhotoPresent === true && mobileRecs[id]?.observed?.photoImageType === 'group_photo'), 'mobile portrait 15 group-local show group photo')
  check(LINK_ONLY_IDS.every((id) => desktopRecs[id]?.observed?.realPhotoPresent === false && desktopRecs[id]?.observed?.photoMode === 'group_photo_link' && desktopRecs[id]?.observed?.photoState === 'group-only' && desktopRecs[id]?.observed?.photoLinkCount === 0), 'desktop 11 group link-only no img no anchors')
  check(LINK_ONLY_IDS.every((id) => mobileRecs[id]?.observed?.realPhotoPresent === false && mobileRecs[id]?.observed?.photoMode === 'group_photo_link' && mobileRecs[id]?.observed?.photoState === 'group-only' && mobileRecs[id]?.observed?.photoLinkCount === 0), 'mobile portrait 11 group link-only no img no anchors')
  check(NO_PHOTO_IDS.every((id) => desktopRecs[id]?.observed?.realPhotoPresent === false && desktopRecs[id]?.observed?.imgCount === 0 && desktopRecs[id]?.observed?.photoState === 'no-photo'), 'desktop 19 no-photo zero img honest state')
  check(NO_PHOTO_IDS.every((id) => mobileRecs[id]?.observed?.realPhotoPresent === false && mobileRecs[id]?.observed?.imgCount === 0 && mobileRecs[id]?.observed?.photoState === 'no-photo'), 'mobile portrait 19 no-photo zero img honest state')
  check(REP_IDS.every((id) => VIEWPORTS.every((vp) => detailedChecks[`${vp.key}:${id}`] || coverageExtra[id]?.[vp.label]?.core?.fails?.length === 0)), 'representative panels validated across all 3 viewports')
  check(ACTUAL_IDS.every((id) => desktopRecs[id]?.observed?.panelAnchorCount === 0 && mobileRecs[id]?.observed?.panelAnchorCount === 0), 'all 73 panels zero anchors desktop+mobile')
  check(MULTI_PHOTO_LOCAL_IDS.every((id) => desktopRecs[id]?.observed?.galleryThumbCount === (adoptedIndividual(MASTER_BY_ID.get(id)).length > 1 ? adoptedIndividual(MASTER_BY_ID.get(id)).length : 0)), 'all multi-photo local galleries present')
  check(aiAuditViolations.length === 0, `AI audit violations 0 (${aiAuditViolations.length})`)

  // ---- write outputs ----
  runtime.failures = failures
  runtime.checkpoints = checkpoints
  runtime.screenshots = screenshots
  runtime.screenshotMeta = screenshotMeta
  runtime.aiAbsenceSummary = {
    panelsChecked: aiAuditChecks,
    violations: aiAuditViolations,
    forbiddenStrings: AI_TEXT_TOKENS,
    forbiddenSelectors: LEGACY_SELECTORS,
    allPanelsAiFree: aiAuditViolations.length === 0,
  }
  runtime.executedAt = runtime.executedAt ?? new Date().toISOString()
  runtime.completedAt = new Date().toISOString()
  runtime.ok = failures.length === 0
  runtime.summary = {
    viewportCount: VIEWPORTS.length,
    desktopLoopOpened: runtime.loops.desktop.opened,
    desktopLoopOk: Object.values(desktopRecs).filter((r) => r.ok).length,
    mobilePortraitLoopOpened: runtime.loops.mobilePortrait.opened,
    mobilePortraitLoopOk: Object.values(mobileRecs).filter((r) => r.ok).length,
    representativePanelsPerViewport: REP_IDS.length,
    representativeIds: REP_IDS,
    nonBuildingMarkersChecked: nonBuildingChecks.length,
    localIndividualBuildingsVerified: LOCAL_IDS.length,
    authorizedLocalBuildingsVerified: EXPECTED_AUTHORIZED_IDS.length,
    groupLocalBuildingsVerified: GROUP_LOCAL_IDS.length,
    groupLinkOnlyBuildingsVerified: GROUP_LINK_IDS.length,
    noPhotoBuildingsVerified: NO_PHOTO_IDS.length,
    multiPhotoLocalBuildingsVerified: MULTI_PHOTO_LOCAL_IDS.length,
    aiPanelsChecked: aiAuditChecks,
    aiAuditViolations: aiAuditViolations.length,
    screenshots: screenshots.length,
    runtimeErrorsPerViewport: Object.fromEntries(Object.entries(perViewportErrors).map(([k, v]) => [k, { pageErrors: v.pageErrors, consoleErrors: v.consoleErrors, httpErrors: v.httpErrors }])),
    totalRuntimeErrors: pageErrors.length + filteredConsole.length + filteredHttp.length,
    failures: failures.length,
    ok: failures.length === 0,
  }
  fs.writeFileSync(path.join(RUN_DIR, 'photo-runtime-checks-phase19.json'), JSON.stringify(runtime, null, 2) + '\n')

  const statusOf = (mode) => mode === 'local_image' ? 'verified_local_photo' : mode === 'group_local_image' ? 'group_local_only' : mode === 'no_photo' ? 'no_photo' : 'link_only'
  const expectedTypeOf = (entry, mode) => mode === 'local_image' ? 'verified_building_photo' : mode === 'group_local_image' ? 'group_photo' : mode === 'official_photo_link' ? 'official_photo_link' : mode === 'group_photo_link' ? 'group_photo_link' : 'none'
  const buildings = ACTUAL_IDS.map((bid) => {
    const entry = MASTER_BY_ID.get(bid)
    const mode = expectedPhotoMode(entry)
    const d = desktopRecs[bid]
    const m = mobileRecs[bid]
    const allFails = [...(d?.failures ?? ['desktop missing']), ...(m?.failures ?? ['mobile missing'])]
    const allAssertions = [
      ...(d?.assertions ?? []).map((a) => ({ viewport: 'desktop-1440x900', ...a })),
      ...(m?.assertions ?? []).map((a) => ({ viewport: 'mobile-portrait-390x844', ...a })),
    ]
    return {
      buildingId: bid,
      buildingName: entry.displayName,
      imageStatus: statusOf(mode),
      expectedPhotoMode: mode,
      expectedImageType: expectedTypeOf(entry, mode),
      expectedPath: entry.photo?.url ?? null,
      desktop: d ?? null,
      mobilePortrait: m ?? null,
      representativeMobileLandscape: coverageExtra[bid]?.['mobile-landscape'] ? { observed: coverageExtra[bid]['mobile-landscape'].core.observed, assertions: coverageExtra[bid]['mobile-landscape'].core.asserts, failures: coverageExtra[bid]['mobile-landscape'].core.fails, screenshot: coverageExtra[bid]['mobile-landscape'].screenshot ?? null } : null,
      detailChecks: coverageExtra[bid] ?? null,
      observedImageType: d?.observed?.photoImageType ?? null,
      observedState: d?.observed?.photoState ?? null,
      observedDimensions: d?.observed?.primaryDisplayedBox ?? null,
      observedNaturalSize: d?.observed?.primaryNaturalSize ?? null,
      screenshot: d?.screenshot ?? null,
      mobileScreenshot: coverageExtra[bid]?.['mobile-portrait']?.screenshot ?? null,
      landscapeScreenshot: coverageExtra[bid]?.['mobile-landscape']?.screenshot ?? null,
      assertions: allAssertions,
      failures: allFails,
      ok: allFails.length === 0,
    }
  })
  const coverage = {
    meta: {
      phase: 'Phase 19',
      generatedAt: new Date().toISOString(),
      masterSha256: MASTER_SHA,
      scope: 'All 73 actual building panels verified on desktop-1440x900 (full loop, screenshots) and mobile-portrait-390x844 (full loop). Representative panels (29) across desktop/mobile-portrait/mobile-landscape. 7 non-building markers checked on desktop. AI absence, zero anchors, forbidden tokens and concise field invariants checked for every panel/body. All 20 authorized buildings (31 images) and existing local/group/no-photo/group-link modes verified; multi-photo galleries selected/loaded in reps.',
      viewports: VIEWPORTS.map((v) => ({ key: v.key, width: v.width, height: v.height })),
      screenshotDirectory: path.relative(RUN_DIR, OUT).replaceAll('\\', '/'),
    },
    summary: {
      buildings: buildings.length,
      ok: buildings.filter((b) => b.ok).length,
      failed: buildings.filter((b) => !b.ok).length,
      localIndividualBuildings: LOCAL_IDS.length,
      authorizedLocalBuildings: EXPECTED_AUTHORIZED_IDS.length,
      groupLocalBuildings: GROUP_LOCAL_IDS.length,
      groupLinkOnlyBuildings: GROUP_LINK_IDS.length,
      noPhotoBuildings: NO_PHOTO_IDS.length,
      multiPhotoLocalBuildings: MULTI_PHOTO_LOCAL_IDS.length,
      nonBuildingMarkersExcluded: nonBuildingChecks.filter((r) => r.ok).length,
      screenshots: screenshots.length,
      runtimeErrors: pageErrors.length + filteredConsole.length + filteredHttp.length,
      aiPanelsChecked: aiAuditChecks,
      aiAuditViolations: aiAuditViolations.length,
      failures,
    },
    buildings,
    nonBuildingChecks,
  }
  fs.writeFileSync(path.join(RUN_DIR, 'photo-display-coverage-phase19.json'), JSON.stringify(coverage, null, 2) + '\n')
  plog(`verify-browser complete failures=${failures.length} screenshots=${screenshots.length}`)
  console.log(JSON.stringify({ ok: failures.length === 0, failures: failures.slice(0, 30), failureCount: failures.length, summary: runtime.summary, outputs: ['photo-runtime-checks-phase19.json', 'photo-display-coverage-phase19.json', 'screenshots/'] }, null, 2))
  if (failures.length > 0) process.exitCode = 1
}

try {
  await main()
} catch (e) {
  failures.push('fatal: ' + String(e?.stack ?? e))
  try { runtime.failures = failures; runtime.completedAt = new Date().toISOString(); runtime.summary = { ok: false, failures: failures.length } } catch {}
  try { fs.writeFileSync(path.join(RUN_DIR, 'photo-runtime-checks-phase19.json'), JSON.stringify(runtime, null, 2) + '\n') } catch {}
  console.error(String(e?.stack ?? e))
  process.exitCode = 1
} finally {
  await cleanup()
}
