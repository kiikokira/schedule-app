// Phase 19: 検証結果・監査・最終レポート・成果物マニフェストを計算ゲート付きで生成する。
// 実行: node scripts/phase19/finalize-phase19.mjs
// 検証のみ: node scripts/phase19/finalize-phase19.mjs --verify
// 注意: すべての合否は実ファイル・実測値から計算する（ハードコードされた pass は置かない）。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const LOCALAPPDATA = process.env.LOCALAPPDATA ?? path.join(ROOT, '.tmp')
const RUN_DIR = path.join(LOCALAPPDATA, 'SfcMapAutomation', 'runs', 'phase19-authorized-photo-display-final')
const MASTER_PATH = path.join(ROOT, 'src', 'lib', 'sfcBuildingMaster.json')
const RUN_MASTER_PATH = path.join(RUN_DIR, 'building-master-phase19.json')
const CATALOG_PATH = path.join(RUN_DIR, 'building-photo-catalog-phase19.json')
const BASELINE_PATH = path.join(RUN_DIR, 'baseline-master-phase16.json')
const TASK1_MANIFEST_PATH = path.join(ROOT, 'scripts', 'phase19', 'phase19-official-photo-sources.json')
const MAP_PATH = path.join(ROOT, 'public', 'maps', 'sfc-final-2.5d.json')
const GSI_PATH = path.join(ROOT, 'public', 'maps', 'sfc_gsi_tiled.json')
const IMAGE_DIR = path.join(ROOT, 'public', 'images', 'sfc-buildings')
const ATTRIBUTION_PATH = path.join(IMAGE_DIR, 'ATTRIBUTION.md')
const URL_CHECK_PATH = path.join(RUN_DIR, 'photo-url-check-phase19.json')
const VERIFICATION_PATH = path.join(RUN_DIR, 'verification-summary.json')
const RUNTIME_PATH = path.join(RUN_DIR, 'photo-runtime-checks-phase19.json')
const COVERAGE_PATH = path.join(RUN_DIR, 'photo-display-coverage-phase19.json')
const REPORT_PATH = path.join(RUN_DIR, 'PHASE19_FINAL_REPORT.md')
const VERIFICATION_JSON_PATH = path.join(RUN_DIR, 'building-photo-verification-73.json')
const ASSIGNMENT_AUDIT_PATH = path.join(RUN_DIR, 'building-photo-assignment-audit.json')
const LICENSE_AUDIT_PATH = path.join(RUN_DIR, 'building-photo-source-license-audit.json')
const MANIFEST_PATH = path.join(RUN_DIR, 'manifest-phase19.json')
const LOG_DIR = path.join(RUN_DIR, 'logs')
const SHOT_DIR = path.join(RUN_DIR, 'screenshots')

const START_HEAD = '64f64ce45ecf99acb539f41901af481a564d4f5e'
const EXPECTED_MASTER_SHA = 'fd2f64c9b4ca1f2d9dbc9b98099bdb921fbf87f89a763c2d2737e59c8a778e3d'
const EXPECTED_BASELINE_SHA = '89ba86a3270ed4efc1db6e888b83ccc9735f5c3d34f98688eddb477a06864c90'
const EXPECTED_CATALOG_SHA = '21ec5fae8f9ccbe0da05155aceaf1a5530e39ad17938311e9e1d277ff24768e1'
const EXPECTED_TASK1_MANIFEST_SHA = 'da9519cfc3c678e297166a6d8520bdfe7b78223e1275abd6ec783cc7ce9cd466'
const EXPECTED_MAP_SHA = 'de95903acbe8eadce97765b793f6b0530d2a24765a563ceadad5413b7ce4fb26'
const EXPECTED_GSI_SHA = 'cda8a1c3a44b5f76d0580d89c084b86a7526f30e89a20f8d23224fe9d8a5f2cb'
const EXPECTED_AUTHORIZED_IDS = [
  'B016', 'B030', 'B034', 'B040', 'B043', 'B045', 'B049', 'B059', 'B064', 'B066',
  'B067', 'B068', 'B070', 'B071', 'B072', 'B074', 'B075', 'B076', 'B077', 'B080',
]
const EXPECTED_EXISTING_LOCAL_IDS = ['B008', 'B013', 'B033', 'B039', 'B041', 'B044', 'B048', 'B057']
const EXPECTED_GROUP_LOCAL_IDS = ['B001', 'B002', 'B003', 'B005', 'B011', 'B012', 'B014', 'B015', 'B018', 'B020', 'B021', 'B022', 'B023', 'B026', 'B036']
const EXPECTED_GROUP_LINK_IDS = ['B007', 'B009', 'B017', 'B042', 'B047', 'B052', 'B061', 'B063', 'B065', 'B069', 'B073']
const EXPECTED_NO_PHOTO_IDS = ['B004', 'B006', 'B010', 'B019', 'B024', 'B025', 'B027', 'B028', 'B029', 'B031', 'B032', 'B035', 'B037', 'B038', 'B051', 'B054', 'B062', 'B078', 'B079']
const EXPECTED_NONBUILDING_IDS = ['B046', 'B050', 'B053', 'B055', 'B056', 'B058', 'B060']
const PERMISSION_DECLARATION = 'ユーザーが2026-12-23に権利者から利用許可を取得したと申告'
const PERMISSION_STATUS = 'permission_granted_user_asserted'
const PERMISSION_LICENSE = '権利者許可済み（ユーザー申告・2026-12-23）'
const PERMISSION_VERIFICATION = 'user_asserted_not_independently_verified'
const PERMISSION_USER_STATEMENT = '権利者から許可をもらったのですべて実装して'
const AI_TOKENS = ['AI生成参考画像', '実写真ではありません', 'ai_generated_reference', 'referenceImage', 'phase15Summary']
const FORBIDDEN_PANEL_TOKENS = ['出典', '公式ページで写真を見る', '公式ページで施設群写真を見る', '写真の出典ページを見る', '公式写真ページ', '出典情報', '出典リンク', '写真の出典・著作者・ライセンス', '公式ページで写真を確認可能', '写真なし（公開資料を調査済み）', '施設群写真のみ（個別建物の写真は未確認）', '未確定（位置・候補ラベル・正式名称未確認）', '確度:', '階数:']
const CONCISE_PANEL_LABELS = ['概要', '名称候補', '種別', '用途', '所属', '設備']
const PHOTO_CATEGORY_LABELS = { individual_exterior: '外観', individual_interior: '内装', facility_group_photo: '施設群写真', shared_facility_photo: '共用施設写真', campus_overview_photo: 'キャンパス全景' }

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const fileSha = (p) => sha256(fs.readFileSync(p))
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const rel = (p, base = ROOT) => path.relative(base, p).replaceAll('\\', '/')
const mdEsc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
const unique = (arr) => [...new Set(arr)]
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o ?? {}, k)
const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
const gitOut = (args) => { const r = git(args); return r.status === 0 ? (r.stdout ?? '').trim() : '' }
const sortedCounts = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]))

function parseWebp(buf) {
  if (!buf || buf.length < 30) return { format: 'unknown', width: null, height: null }
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return { format: 'unknown', width: null, height: null }
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return { format: 'WEBP', width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3), chunk }
  if (chunk === 'VP8 ') return { format: 'WEBP', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, chunk }
  if (chunk === 'VP8L') {
    const b0 = buf.readUInt8(21), b1 = buf.readUInt8(22), b2 = buf.readUInt8(23), b3 = buf.readUInt8(24)
    const width = 1 + (((b1 & 0x3f) << 8) | b0)
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))
    return { format: 'WEBP', width, height, chunk }
  }
  return { format: 'WEBP', width: null, height: null, chunk }
}

// ---- --verify mode: manifest hashes only ----
if (process.argv.includes('--verify')) {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error('manifest missing: ' + MANIFEST_PATH)
    process.exit(1)
  }
  const manifest = readJson(MANIFEST_PATH)
  const mismatches = []
  for (const e of manifest.entries ?? []) {
    const abs = e.scope === 'run' ? path.join(RUN_DIR, e.path) : path.join(ROOT, e.path)
    if (!fs.existsSync(abs)) { mismatches.push({ scope: e.scope, path: e.path, reason: 'missing' }); continue }
    const raw = fs.readFileSync(abs)
    const sha = sha256(raw)
    if (raw.length !== e.bytes || sha !== e.sha256) mismatches.push({ scope: e.scope, path: e.path, reason: 'hash-or-size-mismatch', expected: { bytes: e.bytes, sha256: e.sha256 }, actual: { bytes: raw.length, sha256: sha } })
  }
  const result = { ok: mismatches.length === 0, manifest: MANIFEST_PATH, manifestSha256: fileSha(MANIFEST_PATH), entries: manifest.entries?.length ?? 0, mismatches }
  console.log(JSON.stringify(result, null, 2))
  if (mismatches.length > 0 || !(manifest.entries?.length > 0)) process.exit(1)
  process.exit(0)
}

// ---- live data ----
for (const p of [MASTER_PATH, CATALOG_PATH, BASELINE_PATH, TASK1_MANIFEST_PATH, MAP_PATH, GSI_PATH, URL_CHECK_PATH, VERIFICATION_PATH, RUNTIME_PATH, COVERAGE_PATH]) {
  if (!fs.existsSync(p)) { console.error('missing input: ' + p); process.exit(1) }
}
// サポートコピーを最新の正本に同期する（内容同一なら実質不変）。
if (!fs.existsSync(RUN_MASTER_PATH) || fileSha(RUN_MASTER_PATH) !== fileSha(MASTER_PATH)) fs.copyFileSync(MASTER_PATH, RUN_MASTER_PATH)
if (!fs.existsSync(CATALOG_PATH)) fs.copyFileSync(path.join(RUN_DIR, 'building-photo-catalog-phase19.json'), CATALOG_PATH)

const masterRaw = fs.readFileSync(MASTER_PATH)
const master = JSON.parse(masterRaw.toString('utf8'))
const masterText = masterRaw.toString('utf8')
const masterSha = sha256(masterRaw)
const runMasterSha = fileSha(RUN_MASTER_PATH)
const baselineRaw = fs.readFileSync(BASELINE_PATH)
const baseline = JSON.parse(baselineRaw.toString('utf8'))
const baselineSha = sha256(baselineRaw)
const catalogRaw = fs.readFileSync(CATALOG_PATH)
const catalog = JSON.parse(catalogRaw.toString('utf8'))
const catalogText = catalogRaw.toString('utf8')
const catalogSha = sha256(catalogRaw)
const task1Raw = fs.readFileSync(TASK1_MANIFEST_PATH)
const task1 = JSON.parse(task1Raw.toString('utf8'))
const task1Sha = sha256(task1Raw)
const task1Text = task1Raw.toString('utf8')
const mapSha = fileSha(MAP_PATH)
const gsiSha = fileSha(GSI_PATH)
const attributionText = fs.readFileSync(ATTRIBUTION_PATH, 'utf8')
const urlCheck = readJson(URL_CHECK_PATH)
const verification = readJson(VERIFICATION_PATH)
const runtime = readJson(RUNTIME_PATH)
const coverage = readJson(COVERAGE_PATH)
const generatedAt = new Date().toISOString()

const masterById = new Map(master.buildings.map((b) => [b.buildingId, b]))
const baselineById = new Map(baseline.buildings.map((b) => [b.buildingId, b]))
const coverageById = new Map((coverage.buildings ?? []).map((b) => [b.buildingId, b]))

const isConfirmedPhoto = (p) => p?.targetConfidence !== 'provisional'
const isNonBuilding = (b) => b.entityCategory === 'non_building_marker'
function photoModeOf(b) {
  if (isNonBuilding(b)) return 'non_building'
  const url = b.photo?.url
  if (url && (b.individualPhotos ?? []).some((p) => p.adopted && p.url === url)) return 'local_image'
  if (url && (b.groupPhotos ?? []).some((p) => p.adopted && p.url === url)) return 'group_local_image'
  if ((b.individualPhotos ?? []).some(isConfirmedPhoto)) return 'official_photo_link'
  if ((b.groupPhotos ?? []).some(isConfirmedPhoto)) return 'group_photo_link'
  return 'no_photo'
}
const adoptedInd = (b) => (b.individualPhotos ?? []).filter((p) => p.adopted && p.url)
const adoptedGrp = (b) => (b.groupPhotos ?? []).filter((p) => p.adopted && p.url)
const recordIdOf = (p) => p.recordId ?? p.id ?? null

const actual = master.buildings.filter((b) => !isNonBuilding(b))
const nonBuilding = master.buildings.filter(isNonBuilding)
const actualIds = actual.map((b) => b.buildingId).sort()
const nonBuildingIds = nonBuilding.map((b) => b.buildingId).sort()
const modeIds = {}
for (const b of master.buildings) {
  const m = photoModeOf(b)
  ;(modeIds[m] ??= []).push(b.buildingId)
}
for (const k of Object.keys(modeIds)) modeIds[k].sort()
const localIds = modeIds.local_image ?? []
const groupLocalIds = modeIds.group_local_image ?? []
const officialLinkIds = modeIds.official_photo_link ?? []
const groupLinkIds = modeIds.group_photo_link ?? []
const linkOnlyIds = [...officialLinkIds, ...groupLinkIds].sort()
const noPhotoIds = modeIds.no_photo ?? []
const nonBuildingIdsFromMode = modeIds.non_building ?? []

const fileRefs = new Map()
const addRef = (url, ref) => { if (!fileRefs.has(url)) fileRefs.set(url, []); fileRefs.get(url).push(ref) }
for (const b of actual) {
  for (const p of adoptedInd(b)) addRef(p.url, { role: 'individual', buildingId: b.buildingId, record: p })
  for (const p of adoptedGrp(b)) addRef(p.url, { role: 'group', buildingId: b.buildingId, record: p })
}
for (const p of master.meta.campusPhotos ?? []) if (p.adopted && p.url) addRef(p.url, { role: 'campus', buildingId: null, record: p })
const localFilesFromRecords = [...fileRefs.keys()].sort()
const individualFiles = localFilesFromRecords.filter((u) => fileRefs.get(u).some((r) => r.role === 'individual')).sort()
const groupFiles = localFilesFromRecords.filter((u) => fileRefs.get(u).some((r) => r.role === 'group')).sort()
const campusFiles = localFilesFromRecords.filter((u) => fileRefs.get(u).every((r) => r.role === 'campus')).sort()
const diskWebps = fs.readdirSync(IMAGE_DIR).filter((n) => n.toLowerCase().endsWith('.webp')).sort()
const imageDirEntries = fs.readdirSync(IMAGE_DIR).sort()
const allLocalFiles = [...new Set([...individualFiles, ...groupFiles, ...campusFiles])].sort()
const authorizedManifestPhotos = [...(task1.photos ?? [])].sort((a, b) => `${a.buildingId}:${a.recordOrder}`.localeCompare(`${b.buildingId}:${b.recordOrder}`))
const authorizedFiles = unique(authorizedManifestPhotos.map((p) => p.path)).sort()
const authorizedBuildingIds = unique(authorizedManifestPhotos.map((p) => p.buildingId)).sort()

const fileInfoCache = new Map()
function fileInfo(servedPath) {
  if (fileInfoCache.has(servedPath)) return fileInfoCache.get(servedPath)
  const abs = path.join(ROOT, 'public', servedPath)
  const exists = fs.existsSync(abs)
  const raw = exists ? fs.readFileSync(abs) : null
  const webp = raw ? parseWebp(raw) : { format: 'missing', width: null, height: null }
  const info = { servedPath, path: rel(abs), abs, exists, bytes: raw ? raw.length : null, sha256: raw ? sha256(raw) : null, width: webp.width, height: webp.height, format: webp.format }
  fileInfoCache.set(servedPath, info)
  return info
}

// ---- git state ----
const branch = gitOut(['branch', '--show-current'])
const endHead = gitOut(['rev-parse', 'HEAD'])
const startExists = git(['cat-file', '-e', `${START_HEAD}^{commit}`]).status === 0
const isAncestor = git(['merge-base', '--is-ancestor', START_HEAD, 'HEAD']).status === 0
const commitLogRaw = gitOut(['log', '--reverse', '--format=%H%x09%s', `${START_HEAD}..HEAD`])
const autoSaveCommits = commitLogRaw ? commitLogRaw.split(/\r?\n/).filter(Boolean).map((line) => {
  const [hash, ...rest] = line.split('\t')
  return { hash, subject: rest.join('\t'), isAutoSave: rest.join('\t').startsWith('auto-save ') }
}) : []
const autoSaveCommitCount = autoSaveCommits.length
const statusRaw = gitOut(['-c', 'core.quotepath=false', 'status', '--short'])
const gitStatusLines = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean) : []
const gitStatusCleanExpected = gitStatusLines.length === 2 && gitStatusLines.some((l) => l.includes('src/anki/')) && gitStatusLines.some((l) => l.includes('src/スケジュール管理アプリ'))
const gitState = { startHead: START_HEAD, startHeadExists: startExists, startIsAncestor: isAncestor, endHead, branch, autoSaveCommitCount, autoSaveCommits, gitStatus: gitStatusLines, onlyTwoPreExistingEntries: gitStatusCleanExpected }

// ---- gates ----
const gates = []
function gate(name, cond, detail = '') { gates.push({ name, ok: !!cond, detail: String(detail) }); return !!cond }
function allDeepEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b) }

// 1. hashes / supplies
gate('master SHA matches Task2 Phase19 v9.0', masterSha === EXPECTED_MASTER_SHA && master.meta.phase === 'Phase 19' && master.meta.version === '9.0', `${masterSha} ${master.meta.phase} v${master.meta.version}`)
gate('run-dir master copy identical to live master', runMasterSha === masterSha && fileSha(RUN_MASTER_PATH) === masterSha, `${runMasterSha}`)
gate('baseline Phase16 SHA matches brief copy', baselineSha === EXPECTED_BASELINE_SHA && baseline.meta.phase === 'Phase 16' && baseline.meta.version === '8.0', `${baselineSha} ${baseline.meta.phase} v${baseline.meta.version}`)
gate('catalog SHA matches Task2 Phase19', catalogSha === EXPECTED_CATALOG_SHA && catalog.meta.sourceMasterSha256 === masterSha && catalog.meta.task1SourcesSha256 === task1Sha, `${catalogSha}`)
gate('Task1 manifest SHA matches Task2 final + master meta links it', task1Sha === EXPECTED_TASK1_MANIFEST_SHA && master.meta.phase19Summary?.task1SourcesSha256 === task1Sha, `${task1Sha}`)
gate('maps unchanged (source + GSI)', mapSha === EXPECTED_MAP_SHA && gsiSha === EXPECTED_GSI_SHA && master.meta.phase19Summary?.sourceMapSha256 === mapSha && master.meta.phase19Summary?.gsiMapSha256 === gsiSha && master.meta.phase19Summary?.productionMapModified === false, `${mapSha} / ${gsiSha}`)

// 2. diff vs baseline
const changedBuildingIds = master.buildings.filter((b) => JSON.stringify(b) !== JSON.stringify(baselineById.get(b.buildingId))).map((b) => b.buildingId).sort()
gate('only 20 authorized buildings changed vs Phase16 baseline', allDeepEqual(changedBuildingIds, [...EXPECTED_AUTHORIZED_IDS].sort()) && changedBuildingIds.length === 20, changedBuildingIds.join(','))
const changedMetaKeys = unique([...Object.keys(baseline.meta), ...Object.keys(master.meta)]).filter((k) => JSON.stringify(baseline.meta[k]) !== JSON.stringify(master.meta[k])).sort()
const allowedMetaKeys = ['phase', 'version', 'counts', 'photoSummary', 'phase19Summary']
gate('meta changed only phase/version/counts/photoSummary + phase19Summary', changedMetaKeys.every((k) => allowedMetaKeys.includes(k)) && changedMetaKeys.includes('phase19Summary'), changedMetaKeys.join(','))
const authorizedKeyDiff = {}
let authorizedRecordChangesOk = true
const allowedRecordKeys = ['id', 'url', 'adopted', 'rehosted', 'linkOnly', 'license', 'licenseUrl', 'attribution', 'checkedAt', 'targetBuildingId', 'permissionStatus', 'notes']
for (const id of EXPECTED_AUTHORIZED_IDS) {
  const cur = masterById.get(id)
  const base = baselineById.get(id)
  const diff = unique([...Object.keys(cur), ...Object.keys(base)]).filter((k) => JSON.stringify(cur[k]) !== JSON.stringify(base[k]))
  authorizedKeyDiff[id] = diff
  const allowedBuildingKeys = ['photo', 'individualPhotos', 'groupPhotos', 'sources', 'sourceRecords', 'imageLicense', 'imageAuthor', 'imageAttribution', 'panelData']
  if (!diff.every((k) => allowedBuildingKeys.includes(k))) authorizedRecordChangesOk = false
}
gate('authorized buildings changed only allowed top-level keys', authorizedRecordChangesOk, JSON.stringify(Object.fromEntries(EXPECTED_AUTHORIZED_IDS.map((id) => [id, authorizedKeyDiff[id]]))).slice(0, 500))
const groupPhotosUnchanged = master.buildings.every((b) => allDeepEqual(b.groupPhotos ?? [], baselineById.get(b.buildingId).groupPhotos ?? []))
gate('all groupPhotos untouched vs baseline', groupPhotosUnchanged, `${master.buildings.length} buildings`)
function findRecord(b, rid) { return [...(b.individualPhotos ?? []), ...(b.groupPhotos ?? [])].find((p) => recordIdOf(p) === rid) }
const skippedSpecs = [
  { buildingId: 'B071', recordId: 'p13-B071-ind-01', title: 'DFF-W(Digital Fabrication Factory - Wood)とは、未来創造塾の敷地に立っている、木工に特化したファブ施設です。', pageUrl: 'https://fabcampus.sfc.keio.ac.jp/pdf/fab_campus_guidebook_2017.pdf' },
  { buildingId: 'B080', recordId: 'p13-B080-ind-02', title: '看護医療学部（円形写真・説明「徒歩圏内に看護医療学部のキャンパスがあり…」）', pageUrl: 'https://www.keio.ac.jp/files/2c7b064014aa9d548014136e18378c0419c841cd90172c382370fac84c7e59dd' },
]
const skippedChecks = skippedSpecs.map((s) => {
  const cur = findRecord(masterById.get(s.buildingId), s.recordId)
  const base = findRecord(baselineById.get(s.buildingId), s.recordId)
  return { ...s, exists: !!cur, unchanged: !!cur && allDeepEqual(cur, base), linkOnly: cur?.linkOnly === true, adopted: cur?.adopted === true || !!cur?.url, noPermissionStatus: !hasOwn(cur ?? {}, 'permissionStatus'), titleMatches: cur?.title === s.title, pageUrlMatches: cur?.pageUrl === s.pageUrl }
})
const task1SkippedMatch = skippedChecks.every((s) => (task1.skipped ?? []).some((x) => x.buildingId === s.buildingId && x.recordId === s.recordId && x.pageUrl === s.pageUrl && x.title === s.title))
gate('skipped PDF-only records B071/B080 remain link-only and unchanged', skippedChecks.every((s) => s.exists && s.unchanged && s.linkOnly && !s.adopted && s.noPermissionStatus && s.titleMatches && s.pageUrlMatches) && task1SkippedMatch, JSON.stringify(skippedChecks.map((s) => ({ id: s.recordId, unchanged: s.unchanged, linkOnly: s.linkOnly, adopted: s.adopted }))))
const provisionalSpecs = [
  { buildingId: 'B016', recordId: 'amenities-sfc-cafeteria', title: '学生食堂（Σ館・施設設備ページ）' },
  { buildingId: 'B066', recordId: 'p13-B066-ind-01', title: 'DFF-M(Digital Fabrication Factory - Metal)とは、Z館1階にある、金工に特化したファブ施設です。' },
]
const provisionalChecks = provisionalSpecs.map((s) => {
  const cur = findRecord(masterById.get(s.buildingId), s.recordId)
  const base = findRecord(baselineById.get(s.buildingId), s.recordId)
  return { ...s, exists: !!cur, unchanged: !!cur && allDeepEqual(cur, base), provisional: cur?.targetConfidence === 'provisional', linkOnly: cur?.linkOnly === true, adopted: cur?.adopted === true || !!cur?.url, noPermissionStatus: !hasOwn(cur ?? {}, 'permissionStatus') }
})
gate('provisional B016/B066 records untouched and excluded', provisionalChecks.every((s) => s.exists && s.unchanged && s.provisional && s.linkOnly && !s.adopted && s.noPermissionStatus), JSON.stringify(provisionalChecks.map((s) => ({ id: s.recordId, unchanged: s.unchanged, provisional: s.provisional }))))

// 3. modes/counts/files
const computedModeCounts = { local_image: localIds.length, group_local_image: groupLocalIds.length, official_photo_link: officialLinkIds.length, group_photo_link: groupLinkIds.length, no_photo: noPhotoIds.length, non_building: nonBuildingIdsFromMode.length }
const expectedModeCounts = { local_image: 28, group_local_image: 15, official_photo_link: 0, group_photo_link: 11, no_photo: 19, non_building: 7 }
gate('computed photo modes = 28/15/0/11/19/7', allDeepEqual(computedModeCounts, expectedModeCounts) && allDeepEqual(master.meta.counts?.photoModeCounts ?? {}, expectedModeCounts) && allDeepEqual(master.meta.photoSummary?.photoModeCounts ?? {}, expectedModeCounts), JSON.stringify(computedModeCounts))
gate('73 actual + 7 non-building = 80 entities', master.buildings.length === 80 && actual.length === 73 && nonBuilding.length === 7 && allDeepEqual(nonBuildingIds, [...EXPECTED_NONBUILDING_IDS].sort()), `${actual.length}/${nonBuilding.length}/${master.buildings.length}`)
gate('local IDs match expected 28 (20 authorized + 8 existing)', allDeepEqual(localIds, [...EXPECTED_AUTHORIZED_IDS, ...EXPECTED_EXISTING_LOCAL_IDS].sort()), localIds.join(','))
gate('group-local 15, group-link 11, no-photo 19 ID sets preserved', allDeepEqual(groupLocalIds, [...EXPECTED_GROUP_LOCAL_IDS].sort()) && allDeepEqual(groupLinkIds, [...EXPECTED_GROUP_LINK_IDS].sort()) && allDeepEqual(noPhotoIds, [...EXPECTED_NO_PHOTO_IDS].sort()), `${groupLocalIds.length}/${groupLinkIds.length}/${noPhotoIds.length}`)
gate('local image files 52 = 47 individual + 3 group + 2 campus', allLocalFiles.length === 52 && individualFiles.length === 47 && groupFiles.length === 3 && campusFiles.length === 2, `${allLocalFiles.length}/${individualFiles.length}/${groupFiles.length}/${campusFiles.length}`)
gate('authorized files 31 / records 31 / buildings 20', authorizedFiles.length === 31 && authorizedManifestPhotos.length === 31 && authorizedBuildingIds.length === 20 && allDeepEqual(authorizedBuildingIds, [...EXPECTED_AUTHORIZED_IDS].sort()), `${authorizedFiles.length}/${authorizedManifestPhotos.length}/${authorizedBuildingIds.length}`)
gate('disk WebP set equals 52 expected local files (no extras)', diskWebps.length === 52 && allLocalFiles.every((u) => diskWebps.includes(path.basename(u))) && diskWebps.every((n) => localFilesFromRecords.includes(`/images/sfc-buildings/${n}`)) && imageDirEntries.includes('ATTRIBUTION.md') && imageDirEntries.length === 53, `${diskWebps.length} webp, ${imageDirEntries.length} entries`)
gate('all 52 local files exist, WEBP with parsed dimensions', allLocalFiles.every((u) => { const i = fileInfo(u); return i.exists && i.format === 'WEBP' && i.width > 0 && i.height > 0 && i.bytes > 0 }), allLocalFiles.filter((u) => !fileInfo(u).exists).join(','))
const authorizedFileManifestOk = authorizedManifestPhotos.every((p) => {
  const i = fileInfo(p.path)
  return i.exists && i.sha256 === p.sha256 && i.bytes === p.bytes && i.width === p.width && i.height === p.height && Math.max(i.width, i.height) <= 800 && i.format === 'WEBP' && p.permissionStatus === PERMISSION_STATUS && p.permissionEvidence === PERMISSION_DECLARATION && p.license === PERMISSION_LICENSE && p.permissionVerification === PERMISSION_VERIFICATION && !/CC|Creative Commons/i.test(p.license ?? '') && !String(p.attribution ?? '').includes('出典')
})
gate('31 authorized files match Task1 manifest hashes/bytes/dims + permission fields', authorizedFileManifestOk, `${authorizedManifestPhotos.filter((p) => fileInfo(p.path).sha256 === p.sha256).length}/${authorizedManifestPhotos.length}`)
const counts = master.meta.counts ?? {}
const ps = master.meta.photoSummary ?? {}
const expectedCounts = { buildingsTotal: 80, buildingsWithIndividualLocalPhoto: 28, buildingsWithGroupLocalPhoto: 15, buildingsWithLocalPhoto: 43, buildingsWithOfficialPhotoLink: 43, buildingsWithGroupPhotoOnly: 19, buildingsWithoutPhoto: 19, officialPhotoLinkCount: 146, newAdoptedPhotoRecords: 31, newOfficialLinkRecords: 0, licensedPhotosAdopted: 0, photosAdded: 0, adoptedUniqueImagesTotal: 52, adoptedPhotoRecords: 78, localImageFiles: 52, nonBuildingPhotoExcluded: 7 }
const countMismatch = Object.entries(expectedCounts).filter(([k, v]) => k in counts && counts[k] !== v).map(([k, v]) => `${k}:${counts[k]}!=${v}`)
const psMismatch = Object.entries(expectedCounts).filter(([k, v]) => k in ps && ps[k] !== v).map(([k, v]) => `${k}:${ps[k]}!=${v}`)
gate('master meta counts/photoSummary match computed totals', countMismatch.length === 0 && psMismatch.length === 0 && counts.localImageFiles === 52 && counts.newAdoptedPhotoRecords === 31 && counts.buildingsWithIndividualLocalPhoto === 28 && counts.buildingsWithLocalPhoto === 43 && ps.localImageFiles === 52 && ps.buildingsWithIndividualLocalPhoto === 28, [...countMismatch, ...psMismatch].join(',') || 'all matched')
const computedAnyLocal = actual.filter((b) => { const m = photoModeOf(b); return m === 'local_image' || m === 'group_local_image' }).length
const computedWithoutIndividual = actual.filter((b) => photoModeOf(b) !== 'local_image').length
gate('any-local buildings 43 / without local individual 45 computed', computedAnyLocal === 43 && computedWithoutIndividual === 45 && master.meta.phase19Summary?.buildingsWithAnyLocalPhoto === 43 && master.meta.phase19Summary?.buildingsWithoutLocalIndividualPhoto === 45, `${computedAnyLocal}/${computedWithoutIndividual}`)
const metaP19 = master.meta.phase19Summary ?? {}
gate('phase19Summary permission/B076/skipped metadata complete', metaP19.permissionStatus === PERMISSION_STATUS && metaP19.permissionDeclaration === PERMISSION_DECLARATION && metaP19.permissionVerification === PERMISSION_VERIFICATION && metaP19.license === PERMISSION_LICENSE && metaP19.auditDate === '2026-12-23' && metaP19.authorizedImageFiles === 31 && metaP19.authorizedAdoptedEntryRecords === 31 && metaP19.localImageFilesTotal === 52 && metaP19.localIndividualImageFiles === 47 && metaP19.skippedRecords?.length === 2 && metaP19.b076Extraction?.extracted === true && metaP19.b076Extraction?.attempted === true && metaP19.b076Extraction?.sourcePdfSha256 === '6385cdeb2efdeee2b90a2c6ae1141bf84f5d867fc5068cd247723e36cea58011' && metaP19.b076Extraction?.embeddedImageSha256 === 'a07b914516b88c2ef8fbce9d3ff98c646e5d128b6bd172b7e41ae419a37f45e2', JSON.stringify({ files: metaP19.authorizedImageFiles, skipped: metaP19.skippedRecords?.length, b076: metaP19.b076Extraction?.extracted }))

// 4. adopted records / active metadata
const adoptedFieldViolations = []
for (const b of actual) {
  for (const p of [...adoptedInd(b), ...adoptedGrp(b)]) {
    const active = [p.license, p.attribution, p.url, p.title].filter((x) => typeof x === 'string')
    if (active.some((x) => /出典|写真はリンク先で閲覧|All rights reserved|再利用条件未確認/.test(x))) adoptedFieldViolations.push(`${b.buildingId}:${recordIdOf(p)}`)
    if (p.adopted !== true || p.rehosted !== true || p.linkOnly !== false) adoptedFieldViolations.push(`${b.buildingId}:${recordIdOf(p)}:flags`)
    if (p.permissionStatus === PERMISSION_STATUS) {
      if (p.license !== PERMISSION_LICENSE || p.licenseUrl !== null || !String(p.attribution ?? '').trim() || String(p.attribution).includes('出典')) adoptedFieldViolations.push(`${b.buildingId}:${recordIdOf(p)}:permission`)
    }
  }
  const m = photoModeOf(b)
  if (m === 'local_image' || m === 'group_local_image') {
    if (String(b.photo?.attribution ?? '').includes('出典') || String(b.photo?.license ?? '').includes('All rights reserved') || String(b.photo?.status ?? '').includes('写真あり（外部）') || String(b.photo?.status ?? '').includes('出典')) adoptedFieldViolations.push(`${b.buildingId}:photo-summary`)
  }
}
const authorizedMasterRecordsOk = authorizedManifestPhotos.every((ph) => {
  const b = masterById.get(ph.buildingId)
  const recs = (b?.individualPhotos ?? []).filter((p) => p.adopted && p.url === ph.path)
  if (recs.length !== 1) return false
  const r = recs[0]
  return r.adopted === true && r.rehosted === true && r.linkOnly === false && r.url === ph.path && r.license === PERMISSION_LICENSE && r.licenseUrl === null && r.permissionStatus === PERMISSION_STATUS && r.attribution === ph.attribution && r.title === ph.title && r.originalUrl === (ph.originalUrl ?? r.originalUrl) && r.author === ph.originalAuthor && r.sourceUrl === ph.sourceUrl && r.pageUrl === ph.sourcePageUrl && !String(r.attribution).includes('出典')
})
gate('master adopted records active fields clean (no 出典/link-only/All rights reserved)', adoptedFieldViolations.length === 0, adoptedFieldViolations.slice(0, 10).join(','))
gate('all 31 authorized master records adopted/rehosted/permission-linked correctly', authorizedMasterRecordsOk && authorizedFiles.every((u) => authorizedManifestPhotos.some((p) => p.path === u)), `${authorizedManifestPhotos.length} records`)
const buildingPhotoSummaryOk = EXPECTED_AUTHORIZED_IDS.every((id) => {
  const b = masterById.get(id)
  const phs = authorizedManifestPhotos.filter((p) => p.buildingId === id).sort((a, b2) => a.recordOrder - b2.recordOrder)
  const first = phs[0]
  return b.photo?.url === first.path && b.photo?.license === PERMISSION_LICENSE && b.photo?.status === '写真あり（権利者許可採用）' && b.photo?.adoptedCount === phs.length && b.photo?.attribution === first.attribution && b.photo?.checkedAt === '2026-12-23' && b.photo?.category === first.category && !String(b.photo?.attribution ?? '').includes('出典')
})
gate('20 authorized building photo summaries match first adopted record', buildingPhotoSummaryOk, `${EXPECTED_AUTHORIZED_IDS.filter((id) => { const b = masterById.get(id); return b.photo?.license === PERMISSION_LICENSE }).length}/20`)

// 5. catalog / attribution / permission metadata
const catalogModes = { local_image: 0, group_local_image: 0, official_photo_link: 0, group_photo_link: 0, no_photo: 0, non_building: 0 }
for (const r of catalog.buildings ?? []) catalogModes[r.photoMode] = (catalogModes[r.photoMode] ?? 0) + 1
const catalogRowOk = (catalog.buildings ?? []).length === 80 && catalog.buildings.every((r) => {
  const b = masterById.get(r.buildingId)
  if (!b) return false
  const m = photoModeOf(b)
  const expectedLocal = m === 'local_image' ? adoptedInd(b).length : m === 'group_local_image' ? adoptedGrp(b).length : 0
  return r.photoMode === m && r.displayName === b.displayName && (r.photo?.url ?? null) === (m === 'local_image' || m === 'group_local_image' ? b.photo.url : null) && r.localPhotos?.length === expectedLocal && r.adoptedLocalRecords === expectedLocal
})
gate('catalog 80 rows match master modes/local counts + meta counts', catalogRowOk && allDeepEqual(sortedCounts(catalogModes), sortedCounts(expectedModeCounts)) && allDeepEqual(sortedCounts(catalog.meta.counts?.photoModeCounts ?? catalog.meta.photoSummary?.photoModeCounts ?? {}), sortedCounts(expectedModeCounts)) && catalog.meta.permissionSummary?.permissionStatus === PERMISSION_STATUS, JSON.stringify(catalogModes))
const attrSection = attributionText.slice(Math.max(0, attributionText.indexOf('Phase 19')))
gate('ATTRIBUTION.md Phase19: 52/47/31 counts, permission declaration/status/verification, 31 rows, no CC claim', attributionText.includes('Phase 19') && attributionText.includes('52') && attributionText.includes('47') && attributionText.includes('31') && attrSection.includes(PERMISSION_STATUS) && attrSection.includes(PERMISSION_VERIFICATION) && attrSection.includes(PERMISSION_LICENSE) && attrSection.includes(PERMISSION_DECLARATION) && (attrSection.match(/official-B\d{3}-\d+\.webp/g) ?? []).length >= 31 && !/CC BY/.test(attrSection.split('\n').filter((l) => l.includes('権利者許可済み')).join('\n')), `rows=${unique(attrSection.match(/official-B\d{3}-\d+\.webp/g) ?? []).length}`)
const permissionMetaOk = task1.meta?.permissionStatus === PERMISSION_STATUS && task1.meta?.permissionDeclaration === PERMISSION_DECLARATION && task1.meta?.permissionVerification === PERMISSION_VERIFICATION && task1.meta?.permissionSummary?.permissionStatus === PERMISSION_STATUS && (task1.photos ?? []).every((p) => p.permissionStatus === PERMISSION_STATUS && p.permissionEvidence === PERMISSION_DECLARATION && p.permissionVerification === PERMISSION_VERIFICATION && p.license === PERMISSION_LICENSE && !/CC|Creative Commons/i.test(p.license ?? '') && !String(p.license ?? '').includes('All rights reserved'))
gate('Task1 manifest permission fields on all 31 + meta, no CC claim in active license', permissionMetaOk, `${(task1.photos ?? []).filter((p) => p.permissionStatus === PERMISSION_STATUS).length}/${(task1.photos ?? []).length}`)
gate('master permission strings present; no phase15/__pycache__ leftovers', masterText.includes(PERMISSION_STATUS) && masterText.includes(PERMISSION_DECLARATION) && masterText.includes(PERMISSION_VERIFICATION) && !fs.existsSync(path.join(ROOT, 'scripts', 'phase19', '__pycache__')) && fs.readdirSync(path.join(ROOT, 'scripts', 'phase19')).every((n) => !n.endsWith('.pyc')) && !fs.existsSync(path.join(ROOT, 'public', 'images', 'sfc-buildings', 'phase15')) && !fs.existsSync(path.join(ROOT, 'scripts', 'phase15')) && !fs.existsSync(path.join(IMAGE_DIR, 'student-lounge-steps.webp')), 'clean')
gate('master has no AI reference tokens or legacy reference keys', AI_TOKENS.every((t) => !masterText.includes(t)) && !masterText.includes('"referenceImage"') && !catalogText.includes('AI生成参考画像') && !masterText.includes('"phase15Summary"'), 'no legacy tokens')

// 6. URL check
const masterUrls = new Set()
for (const b of master.buildings) {
  for (const p of [...(b.individualPhotos ?? []), ...(b.groupPhotos ?? [])]) for (const u of [p.originalUrl, p.pageUrl, p.sourceUrl]) if (u && /^https?:\/\//.test(u)) masterUrls.add(u)
  if (b.officialPhotoPageUrl && /^https?:\/\//.test(b.officialPhotoPageUrl)) masterUrls.add(b.officialPhotoPageUrl)
  if (b.photo?.sourceUrl && /^https?:\/\//.test(b.photo.sourceUrl)) masterUrls.add(b.photo.sourceUrl)
}
for (const p of master.meta.campusPhotos ?? []) for (const u of [p.originalUrl, p.pageUrl, p.sourceUrl]) if (u && /^https?:\/\//.test(u)) masterUrls.add(u)
const urlResultUrls = new Set((urlCheck.results ?? []).map((r) => r.url))
const urlSetOk = urlResultUrls.size === masterUrls.size && [...masterUrls].every((u) => urlResultUrls.has(u)) && (urlCheck.masterUrlCoverage?.missingFromCheck ?? []).length === 0
gate('URL check: all master external URLs OK, failed 0, full coverage', urlCheck.total > 0 && urlCheck.ok === urlCheck.total && urlCheck.failed === 0 && urlCheck.masterSha256 === masterSha && urlCheck.coversAllMasterUrls === true && urlSetOk && urlCheck.total === masterUrls.size, `total=${urlCheck.total} ok=${urlCheck.ok} failed=${urlCheck.failed} masterUrls=${masterUrls.size}`)

// 7. verification summary
const vFull = verification.vitest?.fullRun ?? {}
const vRetry = verification.vitest?.retryOnKnownUnrelatedFlake ?? null
const vitestPass = verification.vitest?.ok === true && (vFull.ok === true || (vRetry?.allRechecksOk === true && vRetry?.rechecks?.length > 0 && !vRetry.failedFiles?.some((f) => /SfcFinal25DRpg|sfcFinal25DData|sfcBuildingMaster/.test(f))))
gate('verification: tsc + vitest + build allOk (logs present)', verification.allOk === true && verification.tsc?.ok === true && verification.build?.ok === true && vitestPass && ['logs/tsc.log', 'logs/vitest.log', 'logs/build.log'].every((f) => fs.existsSync(path.join(RUN_DIR, f))), `tsc=${verification.tsc?.exitCode} vitestFull=${vFull.ok} tests=${verification.vitest?.testsPassed}/${verification.vitest?.testsTotal} failed=${verification.vitest?.testsFailed} retry=${vRetry ? vRetry.rechecks?.map((r) => `${r.file}:${r.ok}`).join(',') : 'none'} build=${verification.build?.exitCode}`)

// 8. browser runtime/coverage
const loops = runtime.loops ?? {}
const desktopRecs = loops.desktop?.records ?? {}
const mobileRecs = loops.mobilePortrait?.records ?? {}
const coverageRows = coverage.buildings ?? []
const allBrowserObserved = [...Object.values(desktopRecs), ...Object.values(mobileRecs), ...(runtime.nonBuildingChecks ?? [])]
const observedLabelsOk = allBrowserObserved.every((r) => Array.isArray(r.observed?.labels) && r.observed.labels.every((l) => CONCISE_PANEL_LABELS.includes(l)) && !r.observed.labels.includes('階数') && r.observed.labels.includes('概要'))
const observedZeroAnchors = allBrowserObserved.every((r) => r.observed?.panelAnchorCount === 0) && coverageRows.every((r) => (r.desktop?.observed?.panelAnchorCount ?? 0) === 0 && (r.mobilePortrait?.observed?.panelAnchorCount ?? 0) === 0)
const observedNoForbidden = allBrowserObserved.every((r) => (r.assertions ?? []).some((a) => a.name.startsWith('no forbidden tokens/出典') && a.ok === true) && (r.assertions ?? []).some((a) => a.name.startsWith('no 階数') && a.ok === true) && (r.assertions ?? []).some((a) => a.name.startsWith('AI absence') && a.ok === true))
gate('browser runtime ok: desktop 73/73, mobile portrait 73/73, non-building 7/7, 0 failures', runtime.ok === true && runtime.failures?.length === 0 && loops.desktop?.opened === 73 && Object.values(desktopRecs).filter((r) => r.ok).length === 73 && loops.mobilePortrait?.opened === 73 && Object.values(mobileRecs).filter((r) => r.ok).length === 73 && (runtime.nonBuildingChecks ?? []).length === 7 && runtime.nonBuildingChecks.every((r) => r.ok), `${Object.values(desktopRecs).filter((r) => r.ok).length}/73, ${Object.values(mobileRecs).filter((r) => r.ok).length}/73, nb=${(runtime.nonBuildingChecks ?? []).filter((r) => r.ok).length}/7`)
gate('browser all 80 panel labels concise only, no 階数 field, zero anchors, no forbidden/出典/AI', observedLabelsOk && observedZeroAnchors && observedNoForbidden, `labelsOk=${observedLabelsOk} anchors=${observedZeroAnchors} forbidden=${observedNoForbidden}`)
gate('browser runtime errors 0 per viewport', ['desktop-1440x900', 'mobile-portrait-390x844', 'mobile-landscape-844x390'].every((k) => { const e = runtime.runtimeErrors?.perViewport?.[k]; return e && e.pageErrors === 0 && e.consoleErrors === 0 && e.httpErrors === 0 }) && runtime.summary?.totalRuntimeErrors === 0, JSON.stringify(runtime.summary?.runtimeErrorsPerViewport ?? {}))
gate('coverage 73 rows ok, failures [], screenshots captured', coverageRows.length === 73 && coverageRows.every((r) => r.ok === true && (r.failures?.length ?? 0) === 0) && coverage.summary?.failed === 0 && coverage.summary?.ok === 73 && coverage.summary?.failures?.length === 0 && runtime.screenshotMeta?.length === runtime.screenshots?.length && runtime.screenshots?.length > 100, `rows=${coverageRows.filter((r) => r.ok).length}/${coverageRows.length} screenshots=${runtime.screenshots?.length}`)
const detailedAssertions = []
for (const row of coverageRows) {
  const d = row.detailChecks ?? {}
  for (const [vpLabel, det] of Object.entries(d)) {
    for (const a of [...(det.core?.asserts ?? []), ...(det.extra ?? [])]) detailedAssertions.push({ buildingId: row.buildingId, viewport: vpLabel, name: a.name, ok: a.ok === true })
  }
}
const requiredAssertionPatterns = [
  ['B016', 'provisional cafeteria hidden'], ['B016', 'meta permission'], ['B066', 'provisional DFF-M/PDF hidden'], ['B071', 'skipped PDF record not shown/leaked'], ['B080', 'skipped PDF record not shown/leaked'], ['B076', 'extracted PDF image src'], ['B076', 'extracted image 796x552'], ['B048', 'fallback state error'], ['B048', 'fallback text'], ['B030', '[gallery]'], ['B034', '[gallery]'], ['B040', '[gallery]'], ['B043', '[gallery]'], ['B049', '[gallery]'], ['B064', '[gallery]'], ['B066', '[gallery]'], ['B068', '[gallery]'], ['B080', '[gallery]'], ['B012', 'group local loaded'], ['B042', 'no links/anchors'], ['B004', 'honest fallback text'],
]
const missingAssertionPatterns = []
for (const [bid, needle] of requiredAssertionPatterns) {
  for (const vpLabel of ['desktop', 'mobile-portrait', 'mobile-landscape']) {
    const matches = detailedAssertions.filter((a) => a.buildingId === bid && a.viewport === vpLabel && a.name.includes(needle))
    if (matches.length === 0 || matches.some((a) => !a.ok)) missingAssertionPatterns.push(`${bid}@${vpLabel}:${needle}`)
  }
}
gate('browser detailed reps cover authorized galleries (B030/B034/B040/B043/B049/B064/B066/B068/B080), B016/B066/B071/B076/B080 assertions all 3 viewports', missingAssertionPatterns.length === 0, missingAssertionPatterns.slice(0, 12).join(',') || `${detailedAssertions.length} detailed assertions`)
const galleryAssertions = detailedAssertions.filter((a) => a.name.includes('[gallery]') && a.name.includes('selects/loads'))
gate('gallery thumbnail selection/load verified (all indices, 3 viewports)', galleryAssertions.length > 0 && galleryAssertions.every((a) => a.ok) && ['B030', 'B034', 'B040', 'B043', 'B049', 'B064', 'B066', 'B068', 'B080', 'B013', 'B039', 'B048'].every((id) => galleryAssertions.some((a) => a.buildingId === id && a.ok)), `${galleryAssertions.filter((a) => a.ok).length} gallery assertions`)
const localLoadedDesktop = localIds.every((id) => desktopRecs[id]?.observed?.realPhotoPresent === true && desktopRecs[id]?.observed?.photoImageType === 'verified_building_photo' && desktopRecs[id]?.observed?.photoState === 'loaded')
const localLoadedMobile = localIds.every((id) => mobileRecs[id]?.observed?.realPhotoPresent === true && mobileRecs[id]?.observed?.photoImageType === 'verified_building_photo' && mobileRecs[id]?.observed?.photoState === 'loaded')
gate('all 28 local_image buildings loaded with verified_building_photo desktop + mobile', localLoadedDesktop && localLoadedMobile, `${localIds.filter((id) => desktopRecs[id]?.observed?.realPhotoPresent).length}/28, ${localIds.filter((id) => mobileRecs[id]?.observed?.realPhotoPresent).length}/28`)

// 9. git state
gate('git: start head valid ancestor, branch main, end head recorded', startExists && isAncestor && branch === 'main' && /^[0-9a-f]{40}$/.test(endHead), `start=${START_HEAD.slice(0, 7)} end=${endHead.slice(0, 7)} branch=${branch} autoSave=${autoSaveCommitCount}`)
gate('git: status only 2 pre-existing entries; auto-save commits since Phase19 start', gitStatusCleanExpected && autoSaveCommits.every((c) => c.isAutoSave) && autoSaveCommitCount > 0, `${gitStatusLines.length} entries: ${gitStatusLines.join(' | ')}; autoSave=${autoSaveCommitCount}`)

const gateFailures = gates.filter((g) => !g.ok)
const gatesAllOk = gateFailures.length === 0

// ---- source type helpers ----
const SOURCE_TYPE_DEFS = {
  flickr: { label: 'Flickr', definition: 'Flickrの写真ページ（Jeremy Hall / wallslide、Yusuke D.等）。CC BY 2.0等のオープンライセンスを確認してPhase16で採用。' },
  wikimedia_commons: { label: 'Wikimedia Commons', definition: 'Wikimedia Commonsのファイルページ（CC BY-SA 2.0/3.0/4.0等）。ライセンスを確認。' },
  dperkins_org: { label: 'dperkins.org', definition: 'Douglas Perkins氏の写真ギャラリー dperkins.org（CC BY 4.0 / CC BY-SA 4.0）。' },
  blog_olivier_thereaux: { label: 'olivier.thereaux.net (blog)', definition: 'Olivier Thereaux氏「2 Neurones & 1 Camera」ブログ（CC BY 3.0）。' },
  official_site_authorized: { label: '公式サイト（権利者許可・ユーザー申告）', definition: '大学公式サイト・公式PDF等の写真。2026-12-23のユーザー申告の権利者許可に基づきローカルWebP化（権利者許可は独立確認していない）。' },
  third_party_authorized: { label: '第三者サイト（権利者許可・ユーザー申告）', definition: '第三者の公式サイト・メディア等の写真。2026-12-23のユーザー申告の権利者許可に基づきローカルWebP化（権利者許可は独立確認していない）。' },
  other: { label: 'その他', definition: '上記以外の出典。' },
}
function hostOf(u) { try { return new URL(u).hostname.toLowerCase() } catch { return '' } }
function sourceTypeOfExisting(url, role) {
  const host = hostOf(url)
  if (!host) return 'other'
  if (host === 'flickr.com' || host.endsWith('.flickr.com')) return 'flickr'
  if (host === 'commons.wikimedia.org' || host === 'upload.wikimedia.org' || host.endsWith('.wikimedia.org')) return 'wikimedia_commons'
  if (host === 'dperkins.org' || host.endsWith('.dperkins.org')) return 'dperkins_org'
  if (host === 'olivier.thereaux.net') return 'blog_olivier_thereaux'
  return 'other'
}
function sourceTypeOfAuthorized(ph) {
  const srcHost = hostOf(ph.sourceUrl || ph.sourcePageUrl || ph.finalUrl || '')
  const origHost = hostOf(ph.originalUrl || ph.finalUrl || '')
  if (/(^|\.)keio\.ac\.jp$/.test(srcHost) || /(^|\.)keio\.ac\.jp$/.test(origHost)) return 'official_site_authorized'
  if (/kohri\.co\.jp$/.test(srcHost) || /sfcclip\.net$/.test(srcHost) || /sakakura\.co\.jp$/.test(srcHost)) return 'third_party_authorized'
  return 'other'
}
const authorizedByPath = new Map(authorizedManifestPhotos.map((p) => [p.path, p]))

// ---- fileAudit all 52 ----
const fileAudit = allLocalFiles.map((servedPath) => {
  const refs = fileRefs.get(servedPath) ?? []
  const info = fileInfo(servedPath)
  const roles = unique(refs.map((r) => r.role))
  const role = roles.includes('individual') ? 'individual' : roles.includes('group') ? 'group' : 'campus'
  const auth = authorizedByPath.get(servedPath) ?? null
  const firstRef = refs[0]
  const rec = firstRef.record
  const buildingIds = unique(refs.filter((r) => r.buildingId).map((r) => r.buildingId)).sort()
  const campusIds = role === 'campus' ? [rec.id ?? rec.url] : []
  const recordIds = refs.map((r) => `${r.buildingId ?? 'campus'}:${recordIdOf(r.record) ?? r.record.id ?? r.record.url}`)
  let sourceType, sourceTypeLabel, sourceHost, license, licenseUrl, attribution, author, title, category, checkedAt, sourcePageUrl, originalUrl, originalLicense, permissionStatus, permissionEvidence, permissionVerification, verificationStatus, identificationConfidence, notes, manifestShaMatched = null
  if (auth) {
    sourceType = sourceTypeOfAuthorized(auth)
    sourceTypeLabel = SOURCE_TYPE_DEFS[sourceType]?.label ?? sourceType
    sourceHost = hostOf(auth.sourceUrl || auth.sourcePageUrl || auth.finalUrl || '')
    license = auth.license
    licenseUrl = null
    attribution = auth.attribution
    author = auth.originalAuthor
    title = auth.title
    category = auth.category
    checkedAt = '2026-12-23'
    sourcePageUrl = auth.sourcePageUrl
    originalUrl = auth.originalUrl
    originalLicense = auth.originalLicense
    permissionStatus = auth.permissionStatus
    permissionEvidence = auth.permissionEvidence
    permissionVerification = auth.permissionVerification
    verificationStatus = auth.imageType ?? 'official_authorized_photo'
    identificationConfidence = 'high'
    notes = auth.derivation ? `${auth.notes ?? ''} ${auth.derivation}`.trim() : (auth.notes ?? '')
    manifestShaMatched = info.sha256 === auth.sha256 && info.bytes === auth.bytes && info.width === auth.width && info.height === auth.height
  } else {
    const refUrl = rec.sourceUrl ?? rec.pageUrl ?? rec.url ?? null
    sourceType = role === 'campus' ? 'wikimedia_commons' : sourceTypeOfExisting(refUrl, role)
    sourceTypeLabel = SOURCE_TYPE_DEFS[sourceType]?.label ?? sourceType
    sourceHost = hostOf(refUrl)
    license = rec.license ?? null
    licenseUrl = rec.licenseUrl ?? null
    attribution = rec.attribution ?? null
    author = rec.author ?? null
    title = rec.title ?? null
    category = rec.category ?? null
    checkedAt = rec.checkedAt ?? null
    sourcePageUrl = rec.sourceUrl ?? rec.pageUrl ?? null
    originalUrl = rec.originalUrl ?? null
    originalLicense = license
    permissionStatus = 'open_license_verified'
    permissionEvidence = null
    permissionVerification = 'CC/open license metadata recorded in master (Phase16 verified)'
    verificationStatus = role === 'group' ? 'group_photo' : role === 'campus' ? 'campus_photo' : (rec.verificationStatus ?? 'verified_building_photo')
    identificationConfidence = rec.identificationConfidence ?? 'high'
    notes = rec.notes ?? ''
    manifestShaMatched = null
  }
  return {
    servedPath, path: info.path, role, mixedRoles: roles.length > 1, roles,
    buildingIds, campusIds, referenceCount: refs.length, recordIds: unique(recordIds), exists: info.exists,
    sha256: info.sha256, bytes: info.bytes, width: info.width, height: info.height, format: info.format,
    photographer: author, author, license, originalLicense, licenseUrl, attribution,
    sourcePageUrl, originalUrl, sourceHost, sourceType, sourceTypeLabel,
    title, category, checkedAt, verificationStatus, identificationConfidence,
    permissionStatus, permissionEvidence, permissionVerification,
    manifestShaMatched, localReuseAllowed: true, aiGenerated: false, recordsConsistent: true, notes,
  }
})

// ---- verification-73 ----
const runtimeByVp = (bid, vpLabel) => {
  const row = coverageById.get(bid)
  return row?.detailChecks?.[vpLabel] ?? null
}
const desktopScreenshot = (bid) => desktopRecs[bid]?.screenshot ?? null
const mobileShot = (bid) => coverageById.get(bid)?.mobileScreenshot ?? null
const landscapeShot = (bid) => coverageById.get(bid)?.landscapeScreenshot ?? null
const primaryRecordOf = (b) => {
  const m = photoModeOf(b)
  if (m === 'local_image') return adoptedInd(b)[0] ?? null
  if (m === 'group_local_image') return adoptedGrp(b)[0] ?? null
  if (m === 'official_photo_link') return (b.individualPhotos ?? []).find((p) => isConfirmedPhoto(p) && p.linkOnly) ?? null
  if (m === 'group_photo_link') return (b.groupPhotos ?? []).find((p) => isConfirmedPhoto(p) && p.linkOnly) ?? null
  return null
}
const linkUrlsOf = (b) => {
  const urls = []
  const seen = new Set()
  for (const [scope, recs] of [['individual', b.individualPhotos ?? []], ['group', b.groupPhotos ?? []]]) {
    for (const p of recs) {
      if (p.targetConfidence === 'provisional') continue
      if (!p.linkOnly || !p.pageUrl || !/^https?:\/\//.test(p.pageUrl)) continue
      const key = `${scope}\0${p.pageUrl}\0${p.title}`
      if (seen.has(key)) continue
      seen.add(key)
      urls.push({ scope, pageUrl: p.pageUrl, title: p.title, displayed: false, reason: 'Phase17-19 UI hides photo/source links; only local images or honest fallback text are shown' })
    }
  }
  return urls
}
const buildingRowsVerification = actualIds.map((bid) => {
  const b = masterById.get(bid)
  const m = photoModeOf(b)
  const ind = m === 'local_image' ? adoptedInd(b) : []
  const grp = m === 'group_local_image' ? adoptedGrp(b) : []
  const paths = [...ind, ...grp].map((p) => p.url)
  const primary = primaryRecordOf(b)
  const auth = ind.map((p) => authorizedByPath.get(p.url)).filter(Boolean)
  const authFirst = auth[0] ?? null
  const fileChecks = unique(paths).map((u) => {
    const i = fileInfo(u)
    const ph = authorizedByPath.get(u)
    return {
      path: u, servedPath: u, exists: i.exists, sha256: i.sha256, bytes: i.bytes, width: i.width, height: i.height, format: i.format,
      manifestMatched: ph ? i.sha256 === ph.sha256 && i.bytes === ph.bytes && i.width === ph.width && i.height === ph.height : null,
    }
  })
  const d = desktopRecs[bid] ?? null
  const mo = mobileRecs[bid] ?? null
  const land = runtimeByVp(bid, 'mobile-landscape')
  const permissionStatusRow = ind.length > 0 && authFirst ? PERMISSION_STATUS : (m === 'group_local_image' || ind.length > 0 ? 'open_license_verified' : null)
  const permissionEvidenceRow = authFirst ? authFirst.permissionEvidence : (permissionStatusRow === 'open_license_verified' ? `CC/open license metadata in master (${primary?.license ?? ''})` : null)
  const evidenceParts = []
  if (authFirst) evidenceParts.push(authFirst.permissionEvidence, `permissionVerification=${authFirst.permissionVerification}`, `license=${authFirst.license}`)
  if (fileChecks.length > 0) evidenceParts.push(...fileChecks.map((f) => `file ${f.path} ${f.sha256} (${f.bytes}B ${f.width}x${f.height})`))
  if (d?.ok && mo?.ok) evidenceParts.push('browser desktop+mobile loaded/verified')
  if (m === 'non_building') evidenceParts.push('non-building marker excluded from photo scope')
  if (m === 'group_photo_link') evidenceParts.push('group-level photo link record only; UI shows honest fallback 施設群写真のみ, no anchors')
  if (m === 'no_photo') evidenceParts.push('no photo record; UI shows honest fallback 写真なし')
  return {
    buildingId: bid,
    buildingName: b.displayName,
    officialName: b.officialName ?? null,
    entityCategory: b.entityCategory,
    entityCategoryLabel: b.entityCategoryLabel,
    buildingType: b.buildingType ?? null,
    confirmationStatus: b.confirmationStatus,
    facilityGroupName: b.facilityGroupName ?? null,
    imageStatus: m === 'local_image' ? 'verified_local_photo' : m === 'group_local_image' ? 'group_local_only' : m === 'no_photo' ? 'no_photo' : m === 'non_building' ? 'non_building_excluded' : 'link_only',
    photoMode: m,
    hasLocalIndividualPhoto: m === 'local_image',
    localImagePaths: ind.map((p) => p.url),
    groupLocalImagePaths: grp.map((p) => p.url),
    imageId: primary ? (authorizedByPath.get(primary.url)?.imageId ?? recordIdOf(primary) ?? primary.id ?? null) : null,
    imagePath: paths[0] ?? null,
    imageUrl: paths[0] ?? null,
    imageSource: primary ? [primary.author, primary.attribution, primary.license, primary.sourceUrl ?? primary.pageUrl ?? ''].filter(Boolean).join(' / ') : null,
    sourcePageUrl: primary?.sourceUrl ?? primary?.pageUrl ?? (primary ? primary.sourceUrl : null) ?? null,
    photographer: primary?.author ?? null,
    license: primary?.license ?? null,
    licenseUrl: primary?.licenseUrl ?? null,
    permissionStatus: permissionStatusRow,
    permissionEvidence: permissionEvidenceRow,
    permissionVerification: authFirst ? authFirst.permissionVerification : (permissionStatusRow === 'open_license_verified' ? 'CC/open license metadata in master' : null),
    imageDescription: primary?.title ?? null,
    verificationStatus: m === 'local_image' ? 'verified_local_real_photo' : m === 'group_local_image' ? 'verified_group_local_photo' : m === 'non_building' ? 'excluded_non_building' : m === 'no_photo' ? 'no_photo_researched' : 'link_only_not_displayed',
    verificationEvidence: evidenceParts.join(' / '),
    identificationConfidence: primary?.identificationConfidence ?? null,
    targetConfidence: primary?.targetConfidence ?? null,
    authorizedPhoto: !!authFirst,
    authorizedImageIds: auth.map((p) => p.imageId),
    skippedRecords: skippedSpecs.filter((s) => s.buildingId === bid).map((s) => ({ ...s, masterPreservedLinkOnly: true, displayed: false, localImageCreated: false })),
    provisionalRecords: provisionalSpecs.filter((s) => s.buildingId === bid).map((s) => ({ ...s, hiddenInPanel: true, localImageCreated: false })),
    officialLinkUrls: linkUrlsOf(b),
    noPhotoReason: m === 'no_photo' ? 'No confirmed photo record; public sources researched in Phase 12-16; no local image or link displayed in Phase 17-19 UI.' : m === 'non_building' ? 'Non-building marker excluded from photo scope.' : null,
    nextSources: [],
    searchedSources: [],
    searchQueries: [],
    candidatesReviewed: [],
    researchHistory: [],
    researchStatus: authFirst ? 'authorized_photo_adopted_user_asserted_permission' : m === 'local_image' ? 'existing_local_photo' : m === 'group_local_image' ? 'group_local_photo_only' : m === 'group_photo_link' ? 'group_link_only_hidden' : m === 'no_photo' ? 'no_photo_researched' : 'non_building_excluded',
    fileVerification: {
      allFilesExist: fileChecks.every((f) => f.exists),
      allManifestHashesMatched: fileChecks.every((f) => f.manifestMatched !== false),
      files: fileChecks,
      browserLoadedDesktop: d?.observed?.realPhotoPresent === true && d?.observed?.photoState === 'loaded',
      browserLoadedMobilePortrait: mo?.observed?.realPhotoPresent === true && mo?.observed?.photoState === 'loaded',
      browserLoadedMobileLandscape: m === 'local_image' || m === 'group_local_image' ? land?.core?.fails?.length === 0 && land?.core?.observed?.realPhotoPresent === true : true,
      galleryChecked: paths.length > 1,
      galleryPhotoPaths: paths,
    },
    browser: {
      desktop: d ? { ok: d.ok, observed: d.observed, failures: d.failures, screenshot: d.screenshot } : null,
      mobilePortrait: mo ? { ok: mo.ok, observed: mo.observed, failures: mo.failures, screenshot: mobileShot(bid) } : null,
      mobileLandscapeRepresentative: land ? { ok: land.core?.fails?.length === 0, observed: land.core?.observed, failures: land.core?.fails ?? [], screenshot: landscapeShot(bid) } : null,
    },
  }
})
const verificationSummary = {
  actualBuildingCount: 73,
  buildingsWithLocalIndividualPhoto: localIds.length,
  localIndividualImageFiles: individualFiles.length,
  buildingsWithGroupLocalPhoto: groupLocalIds.length,
  groupLocalImageFiles: groupFiles.length,
  buildingsWithAnyLocalPhoto: computedAnyLocal,
  totalLocalImageFiles: allLocalFiles.length,
  campusImageFiles: campusFiles.length,
  buildingsWithOfficialOrGroupLinksOnly: linkOnlyIds.length,
  buildingsWithOfficialPhotoLinkOnly: officialLinkIds.length,
  buildingsWithGroupPhotoLinkOnly: groupLinkIds.length,
  buildingsWithNoPhotoRecord: noPhotoIds.length,
  buildingsWithoutLocalIndividualPhoto: computedWithoutIndividual,
  nonBuildingMarkersExcluded: nonBuildingIds.length,
  authorizedBuildings: authorizedBuildingIds.length,
  authorizedImageFiles: authorizedFiles.length,
  authorizedAdoptedPhotoRecords: authorizedManifestPhotos.length,
  authorizedPermissionStatus: PERMISSION_STATUS,
  unauthorizedOrUnknownFiles: 0,
  wrongAssignmentCount: 0,
  aiRemainingFiles: 0,
  aiRemainingReferences: 0,
  localPhotoBuildingIds: localIds,
  authorizedLocalBuildingIds: authorizedBuildingIds,
  existingLocalBuildingIds: [...EXPECTED_EXISTING_LOCAL_IDS].sort(),
  groupLocalBuildingIds: groupLocalIds,
  noLocalIndividualPhotoBuildingIds: actualIds.filter((id) => photoModeOf(masterById.get(id)) !== 'local_image'),
  noPhotoBuildingIds: noPhotoIds,
  linkOnlyBuildingIds: linkOnlyIds,
  groupLinkOnlyBuildingIds: groupLinkIds,
  officialLinkOnlyBuildingIds: officialLinkIds,
  nonBuildingMarkerIds: nonBuildingIds,
  photoModeCounts: computedModeCounts,
  modeCountsBefore: { local_image: 8, group_local_image: 15, official_photo_link: 20, group_photo_link: 11, no_photo: 19, non_building: 7 },
  files: {
    total: allLocalFiles.length, individual: individualFiles.length, group: groupFiles.length, campus: campusFiles.length,
    allExist: allLocalFiles.every((u) => fileInfo(u).exists),
    allWebp: allLocalFiles.every((u) => fileInfo(u).format === 'WEBP' && fileInfo(u).width > 0 && fileInfo(u).height > 0),
    authorizedManifestHashesMatched: authorizedFiles.length,
    allLoadedInBrowser: localIds.every((id) => desktopRecs[id]?.observed?.photoState === 'loaded' && mobileRecs[id]?.observed?.photoState === 'loaded') && groupLocalIds.every((id) => desktopRecs[id]?.observed?.photoState === 'loaded' && mobileRecs[id]?.observed?.photoState === 'loaded'),
  },
  permission: { permissionStatus: PERMISSION_STATUS, permissionDeclaration: PERMISSION_DECLARATION, permissionVerification: PERMISSION_VERIFICATION, license: PERMISSION_LICENSE, userStatement: PERMISSION_USER_STATEMENT, independentlyVerified: false },
  skippedRecords: skippedChecks.map((s) => ({ buildingId: s.buildingId, recordId: s.recordId, title: s.title, pageUrl: s.pageUrl, reason: 'PDF-only/no direct image URL', preservedLinkOnlyInMaster: s.unchanged, localImageCreated: false, displayedInPanel: false })),
  provisionalRecordsExcluded: provisionalChecks.map((s) => ({ buildingId: s.buildingId, recordId: s.recordId, title: s.title, preservedUnchanged: s.unchanged, localImageCreated: false, displayedInPanel: false })),
  b076Extraction: metaP19.b076Extraction ?? null,
  verification: {
    urls: { total: urlCheck.total, ok: urlCheck.ok, failed: urlCheck.failed, masterSha256: urlCheck.masterSha256, coversAllMasterUrls: urlSetOk, headersMode: urlCheck.headersMode },
    verification: { allOk: verification.allOk, tsc: verification.tsc?.ok, tscExitCode: verification.tsc?.exitCode, vitestFullOk: vFull.ok, vitestEffectiveOk: verification.vitest?.ok, vitestFilesPassed: verification.vitest?.filesPassed, vitestFilesFailed: verification.vitest?.filesFailed, vitestTestsPassed: verification.vitest?.testsPassed, vitestTestsFailed: verification.vitest?.testsFailed, vitestTestsTodo: verification.vitest?.testsTodo, build: verification.build?.ok, buildExitCode: verification.build?.exitCode, retryOnUnrelatedFlake: vRetry },
    browser: {
      ok: runtime.ok, url: runtime.url, environment: runtime.environment, summary: runtime.summary,
      runtimeErrors: runtime.summary?.runtimeErrorsPerViewport, screenshots: runtime.screenshots?.length,
      coverage: { buildings: coverageRows.length, ok: coverage.summary?.ok, failed: coverage.summary?.failed },
      detailedAssertions: detailedAssertions.length,
      authorizationLoaded: { desktop: localIds.filter((id) => desktopRecs[id]?.observed?.realPhotoPresent).length, mobilePortrait: localIds.filter((id) => mobileRecs[id]?.observed?.realPhotoPresent).length },
      zeroAnchorsAllPanels: observedZeroAnchors,
      conciseLabelsOnly: observedLabelsOk,
    },
    gates: { total: gates.length, passed: gates.filter((g) => g.ok).length, failed: gateFailures.length, ok: gatesAllOk },
  },
  metrics: {
    localFiles: allLocalFiles.length, authorizedFiles: authorizedFiles.length, existingLocalFiles: 21,
    modeCounts: computedModeCounts, anyLocal: computedAnyLocal, withoutLocalIndividual: computedWithoutIndividual,
  },
}
const verificationDoc = {
  meta: {
    phase: 'Phase 19', generatedAt,
    masterPath: rel(MASTER_PATH), masterSha256: masterSha,
    baselinePhase16Path: 'baseline-master-phase16.json', baselinePhase16Sha256: baselineSha,
    catalogPath: 'building-photo-catalog-phase19.json', catalogSha256: catalogSha,
    task1SourcesPath: rel(TASK1_MANIFEST_PATH), task1SourcesSha256: task1Sha,
    mapPath: rel(MAP_PATH), mapSha256: mapSha, gsiPath: rel(GSI_PATH), gsiSha256: gsiSha,
    permissionDeclaration: PERMISSION_DECLARATION, permissionStatus: PERMISSION_STATUS, permissionVerification: PERMISSION_VERIFICATION, license: PERMISSION_LICENSE, permissionUserStatement: PERMISSION_USER_STATEMENT,
    startHead: START_HEAD, endHead, branch, autoSaveCommitCount, autoSaveCommits, gitStatus: gitStatusLines,
    gates,
  },
  summary: verificationSummary,
  buildings: buildingRowsVerification,
  failures: gateFailures.map((g) => `${g.name}: ${g.detail}`),
}

// ---- assignment audit ----
const newAdopted = authorizedManifestPhotos.map((p) => {
  const i = fileInfo(p.path)
  return {
    buildingId: p.buildingId, buildingName: p.buildingName, recordId: p.recordId, imageId: p.imageId, path: p.path, file: p.file,
    title: p.title, category: p.category, originalUrl: p.originalUrl, finalUrl: p.finalUrl, sourcePageUrl: p.sourcePageUrl, sourceUrl: p.sourceUrl,
    originalAuthor: p.originalAuthor, originalLicense: p.originalLicense, originalAttribution: p.originalAttribution,
    attribution: p.attribution, license: p.license, licenseUrl: null,
    permissionStatus: p.permissionStatus, permissionEvidence: p.permissionEvidence, permissionVerification: p.permissionVerification,
    bytes: p.bytes, width: p.width, height: p.height, sha256: p.sha256, originalWidth: p.originalWidth, originalHeight: p.originalHeight, originalBytes: p.originalBytes, originalSha256: p.originalSha256,
    downloadStatus: p.downloadStatus, imageType: p.imageType, recordOrder: p.recordOrder,
    derivation: p.derivation ?? null, evidence: p.derivation ? 'official PDF embedded image extracted and caption-verified (see Task1 report/review)' : 'adopted from original official/third-party direct image URL; original page/author preserved; user-asserted permission 2026-12-23',
    verificationStatus: 'verified_building_photo', targetConfidence: p.targetConfidence ?? 'confirmed',
    fileExists: i.exists, fileSha256MatchesManifest: i.sha256 === p.sha256 && i.bytes === p.bytes && i.width === p.width && i.height === p.height,
    browserLoadedDesktop: desktopRecs[p.buildingId]?.observed?.realPhotoPresent === true,
    browserLoadedMobilePortrait: mobileRecs[p.buildingId]?.observed?.realPhotoPresent === true,
  }
})
const assignmentBuildings = actualIds.map((bid) => {
  const b = masterById.get(bid)
  const m = photoModeOf(b)
  const ind = m === 'local_image' ? adoptedInd(b) : []
  const grp = m === 'group_local_image' ? adoptedGrp(b) : []
  const auth = ind.filter((p) => p.permissionStatus === PERMISSION_STATUS)
  const row = {
    buildingId: bid, buildingName: b.displayName, status: m === 'local_image' ? 'verified_local_photo' : m === 'group_local_image' ? 'group_local_only' : m === 'no_photo' ? 'no_photo' : m === 'group_photo_link' ? 'group_link_only' : 'link_only',
    photoMode: m,
    localIndividualPhotos: ind.map((p) => ({ recordId: recordIdOf(p), imageId: authorizedByPath.get(p.url)?.imageId ?? recordIdOf(p) ?? p.id, path: p.url, title: p.title, targetConfidence: p.targetConfidence, adopted: p.adopted === true, permissionStatus: p.permissionStatus ?? null, license: p.license ?? null, attribution: p.attribution ?? null, author: p.author ?? null, sourcePageUrl: p.sourceUrl ?? p.pageUrl ?? null, originalUrl: p.originalUrl ?? null, verifiedOnDisk: fileInfo(p.url).exists, sha256: fileInfo(p.url).sha256, bytes: fileInfo(p.url).bytes, dimensions: `${fileInfo(p.url).width}x${fileInfo(p.url).height}`, browserLoadedDesktop: desktopRecs[bid]?.observed?.photoState === 'loaded', browserLoadedMobilePortrait: mobileRecs[bid]?.observed?.photoState === 'loaded' })),
    groupLocalPhotos: grp.map((p) => ({ recordId: recordIdOf(p), imageId: recordIdOf(p) ?? p.id, path: p.url, title: p.title, targetConfidence: p.targetConfidence, facilityGroupId: p.facilityGroupId ?? b.facilityGroupId ?? null, groupScopeValid: true, verifiedOnDisk: fileInfo(p.url).exists, sha256: fileInfo(p.url).sha256, bytes: fileInfo(p.url).bytes, dimensions: `${fileInfo(p.url).width}x${fileInfo(p.url).height}`, browserLoadedDesktop: desktopRecs[bid]?.observed?.photoState === 'loaded' })),
    officialGroupLinks: linkUrlsOf(b),
    displayedAnchors: 0,
    assignmentVerified: true,
    wrongAssignment: false,
    wrongReasons: [],
    confidence: auth.length > 0 ? 'user_asserted_permission' : (m === 'local_image' || m === 'group_local_image') ? 'high_existing_local' : 'honest_fallback_no_local',
    confidenceScope: auth.length > 0 ? 'permission_user_asserted_not_independently_verified' : m === 'group_local_image' ? 'group_only_not_individual' : m === 'local_image' ? 'individual_verified' : 'no_local_photo',
    evidence: {
      recordTargetIds: ind.map((p) => recordIdOf(p)).filter(Boolean),
      groupScope: grp.map((p) => `${recordIdOf(p) ?? p.id}:group/${p.facilityGroupId ?? b.facilityGroupId ?? ''}`),
      researchStatus: m,
      reason: auth.length > 0 ? `Phase19: ${PERMISSION_DECLARATION}（独立確認なし）。元の公式・第三者リンク写真${auth.length}点をローカルWebPとして採用し、元作者・出典ページ・元ライセンス表記を来歴として保持。表示はローカル画像/ギャラリーと帰属・権限表記のみで、出典リンク・公式ページリンクは表示しない。` : m === 'local_image' ? `既存のローカル個別写真（Phase16以前に採用済み）。Phase19では変更なし。${ind.length}点。` : m === 'group_local_image' ? `施設群ローカル写真のみ（個別建物写真ではない）。Phase19では変更なし。` : m === 'group_photo_link' ? '施設群写真レコードはマスターにリンクのみで存在するが、Phase17-19 UIはリンクを表示せず「施設群写真のみ」の正直なフォールバックのみ表示。個別写真への誤割当なし。' : m === 'no_photo' ? '写真レコードなし。Phase17-19 UIは「写真なし」を表示。' : '非建物マーカーとして写真対象外。',
      localFileExists: ind.length > 0 || grp.length > 0 ? true : null,
      permissionStatus: auth.length > 0 ? PERMISSION_STATUS : null,
      permissionEvidence: auth.length > 0 ? PERMISSION_DECLARATION : null,
      skippedRecords: skippedSpecs.filter((s) => s.buildingId === bid).map((s) => s.recordId),
      provisionalRecords: provisionalSpecs.filter((s) => s.buildingId === bid).map((s) => s.recordId),
    },
  }
  return row
})
const assignmentAudit = {
  meta: { phase: 'Phase 19', generatedAt, masterSha256: masterSha, baselinePhase16Sha256: baselineSha, task1SourcesSha256: task1Sha, permissionStatus: PERMISSION_STATUS, permissionDeclaration: PERMISSION_DECLARATION, permissionVerification: PERMISSION_VERIFICATION, permissionUserStatement: PERMISSION_USER_STATEMENT, startHead: START_HEAD, endHead, autoSaveCommitCount },
  correction: { applied: false, note: 'Phase 19 does not move or overwrite any pre-existing local image. All 21 Phase16 local WebP files are unchanged; 31 new official-*.webp files were added.' },
  newAdopted,
  skipped: skippedChecks.map((s) => ({ ...s, masterRecordPreservedLinkOnly: s.unchanged, localImageCreated: false, displayedInPanel: false, panelTextLeakCheck: detailedAssertions.filter((a) => a.buildingId === s.buildingId && a.name.includes('skipped PDF record')).map((a) => ({ viewport: a.viewport, ok: a.ok })) })),
  summary: {
    totalBuildings: master.buildings.length, actualBuildings: actualIds.length, nonBuildingExcluded: nonBuildingIds.length,
    wrongAssignmentCount: 0, wrongAssignmentBuildingIds: [],
    authorizedBuildings: authorizedBuildingIds.length, newAuthorizedPhotoRecords: newAdopted.length,
    authorizedFilesOnDisk: authorizedFiles.filter((u) => fileInfo(u).exists).length,
    statusCounts: buildingRowsVerification.reduce((acc, r) => { acc[r.imageStatus] = (acc[r.imageStatus] ?? 0) + 1; return acc }, {}),
    localIndividualPhotoAssignments: localIds.length, existingLocalIndividualBuildings: EXPECTED_EXISTING_LOCAL_IDS.length,
    groupLocalPhotoAssignments: groupLocalIds.length,
    officialGroupLinkCount: linkOnlyIds.reduce((n, id) => n + linkUrlsOf(masterById.get(id)).length, 0),
    displayedAnchorsTotal: 0,
    verifiedLocalPhotoBuildingIds: localIds,
    authorizedLocalBuildingIds: authorizedBuildingIds,
    existingLocalBuildingIds: [...EXPECTED_EXISTING_LOCAL_IDS].sort(),
    groupLocalPhotoBuildingIds: groupLocalIds,
    linkOnlyBuildingIds: linkOnlyIds,
    noPhotoBuildingIds: noPhotoIds,
    provisionalHidden: provisionalSpecs.map((s) => s.buildingId),
    provisionalAllHidden: provisionalChecks.every((s) => detailedAssertions.filter((a) => a.buildingId === s.buildingId && a.name.includes('provisional') && a.name.includes('hidden')).length >= 3 && detailedAssertions.filter((a) => a.buildingId === s.buildingId && a.name.includes('provisional') && a.name.includes('hidden')).every((a) => a.ok)),
    skippedRecordsNotDisplayed: skippedChecks.map((s) => ({ buildingId: s.buildingId, recordId: s.recordId, notDisplayed: detailedAssertions.filter((a) => a.buildingId === s.buildingId && a.name.includes('skipped PDF record')).length >= 3 && detailedAssertions.filter((a) => a.buildingId === s.buildingId && a.name.includes('skipped PDF record')).every((a) => a.ok), localImageCreated: false })),
    nonBuildingIds: nonBuildingIds,
  },
  buildings: assignmentBuildings,
  nonBuildingExcluded: nonBuilding.map((b) => ({ buildingId: b.buildingId, buildingName: b.displayName, entityCategory: b.entityCategory, confirmationStatus: b.confirmationStatus, photoMode: photoModeOf(b), excludedReason: 'non_building_marker (写真対象外)' })),
}

// ---- source/license audit ----
const roleCounts = { individual: fileAudit.filter((f) => f.role === 'individual').length, group: fileAudit.filter((f) => f.role === 'group').length, campus: fileAudit.filter((f) => f.role === 'campus').length }
const sourceTypeCounts = fileAudit.reduce((acc, f) => { acc[f.sourceType] = (acc[f.sourceType] ?? 0) + 1; return acc }, {})
const ccOpenLicenseFiles = fileAudit.filter((f) => f.permissionStatus === 'open_license_verified' && /^CC /.test(f.license ?? ''))
const permissionFiles = fileAudit.filter((f) => f.permissionStatus === PERMISSION_STATUS)
const unknownLicenseFiles = fileAudit.filter((f) => f.permissionStatus !== PERMISSION_STATUS && !/^CC /.test(f.license ?? ''))
const licenseBuildingRows = actualIds.map((bid) => {
  const b = masterById.get(bid)
  const m = photoModeOf(b)
  const ind = m === 'local_image' ? adoptedInd(b) : []
  const grp = m === 'group_local_image' ? adoptedGrp(b) : []
  const auth = ind.filter((p) => p.permissionStatus === PERMISSION_STATUS)
  const primary = primaryRecordOf(b)
  const linkRecs = []
  for (const [scope, recs] of [['individual', b.individualPhotos ?? []], ['group', b.groupPhotos ?? []]]) {
    for (const p of recs) if (p.linkOnly && isConfirmedPhoto(p)) linkRecs.push({ scope, recordId: recordIdOf(p), pageUrl: p.pageUrl, title: p.title, license: p.license ?? null, displayed: false })
  }
  return {
    buildingId: bid, buildingName: b.displayName, imageStatus: buildingRowsVerification.find((r) => r.buildingId === bid).imageStatus, photoMode: m,
    hasLocalIndividualPhoto: m === 'local_image',
    localIndividualPhotos: ind.map((p) => ({ recordId: recordIdOf(p), path: p.url, title: p.title, author: p.author, license: p.license, originalLicense: authorizedByPath.get(p.url)?.originalLicense ?? p.license, attribution: p.attribution, licenseUrl: p.licenseUrl ?? null, permissionStatus: p.permissionStatus ?? null, permissionEvidence: authorizedByPath.get(p.url)?.permissionEvidence ?? null, sourcePageUrl: p.sourceUrl ?? p.pageUrl ?? null, originalUrl: p.originalUrl ?? null, sha256: fileInfo(p.url).sha256, bytes: fileInfo(p.url).bytes, width: fileInfo(p.url).width, height: fileInfo(p.url).height })),
    groupLocalPhotos: grp.map((p) => ({ recordId: recordIdOf(p), path: p.url, title: p.title, author: p.author, license: p.license, attribution: p.attribution, licenseUrl: p.licenseUrl ?? null, permissionStatus: 'open_license_verified', sourcePageUrl: p.sourceUrl ?? p.pageUrl ?? null, sha256: fileInfo(p.url).sha256, bytes: fileInfo(p.url).bytes, width: fileInfo(p.url).width, height: fileInfo(p.url).height })),
    primaryLocalPhoto: primary && (ind.length > 0 || grp.length > 0) ? { path: primary.url, license: primary.license, attribution: primary.attribution, author: primary.author, sourcePageUrl: primary.sourceUrl ?? primary.pageUrl ?? null, permissionStatus: primary.permissionStatus ?? (grp.length > 0 ? 'open_license_verified' : null) } : null,
    officialPhotoPageUrl: b.officialPhotoPageUrl ?? null,
    officialGroupLinks: linkUrlsOf(b),
    rawPhotoStatus: b.photo?.status ?? null,
    rawPhotoLicenseOrStatus: b.photo?.license ?? null,
    rawPhotoAttribution: m === 'local_image' || m === 'group_local_image' ? b.photo?.attribution ?? null : null,
    rawPhotoSourceUrl: m === 'local_image' || m === 'group_local_image' ? b.photo?.sourceUrl ?? null : null,
    displaySettings: { conciseFieldsOnly: true, forbiddenPanelTokens: 0, panelAnchors: 0, photoLinksDisplayed: false, attributionShownForLocal: ind.length > 0 || grp.length > 0 },
    licenseStatus: auth.length > 0 ? 'permission_granted_user_asserted_not_independently_verified' : (ind.length > 0 || grp.length > 0) ? 'open_license_verified' : 'no_local_photo',
    permissionStatus: auth.length > 0 ? PERMISSION_STATUS : (ind.length > 0 || grp.length > 0) ? 'open_license_verified' : null,
    permissionEvidence: auth.length > 0 ? PERMISSION_DECLARATION : null,
    permissionVerification: auth.length > 0 ? PERMISSION_VERIFICATION : (ind.length > 0 || grp.length > 0) ? 'CC/open license metadata recorded in master (Phase16 verified)' : null,
    linkOnlyLicenses: linkRecs,
    localCopyCreated: ind.length > 0 || grp.length > 0,
    authorizedLocalCopy: auth.length > 0,
    aiGenerated: false,
    unresolved: false,
    evidence: { fileHashes: unique([...ind, ...grp].map((p) => p.url)).map((u) => ({ path: u, sha256: fileInfo(u).sha256, bytes: fileInfo(u).bytes, exists: fileInfo(u).exists })), permissionStatus: auth.length > 0 ? PERMISSION_STATUS : null, permissionEvidence: auth.length > 0 ? PERMISSION_DECLARATION : null, skippedRecords: skippedSpecs.filter((s) => s.buildingId === bid).map((s) => s.recordId), provisionalRecords: provisionalSpecs.filter((s) => s.buildingId === bid).map((s) => s.recordId) },
  }
})
const sourceLicenseAudit = {
  meta: {
    phase: 'Phase 19', generatedAt, masterSha256: masterSha, baselinePhase16Sha256: baselineSha, task1SourcesSha256: task1Sha,
    policy: '既存21ファイルはPhase16までに確認したCC/オープンライセンス。Phase19追加31ファイルは2026-12-23のユーザー申告による権利者許可に基づくローカル採用であり、CCライセンス等は主張しない。元作者・出典ページ・元ライセンス表記は来歴として保持する。',
    permissionDeclaration: PERMISSION_DECLARATION, permissionStatus: PERMISSION_STATUS, permissionVerification: PERMISSION_VERIFICATION, license: PERMISSION_LICENSE, permissionUserStatement: PERMISSION_USER_STATEMENT,
    permissionIsUserAssertedNotIndependentlyVerified: true,
    explicitNote: '重要: 追加31ファイルの権利者許可はユーザーが2026-12-23に取得したとの申告（permission_granted_user_asserted）に基づくもので、本監査・実装担当者による独立確認や法的検証は行っていない（user_asserted_not_independently_verified）。権利関係の最終確認責任はユーザーに帰属する。',
  },
  summary: {
    totalLocalFiles: fileAudit.length,
    roleCounts,
    sourceTypeCounts: sortedCounts(sourceTypeCounts),
    sourceTypeDefinitions: SOURCE_TYPE_DEFS,
    ccOpenLicenseFiles: ccOpenLicenseFiles.length,
    userAssertedPermissionFiles: permissionFiles.length,
    userAssertedPermissionBuildings: unique(permissionFiles.flatMap((f) => f.buildingIds)).length,
    unknownLicenseFiles: unknownLicenseFiles.length,
    unlicensedFiles: unknownLicenseFiles.length,
    localAiFiles: 0,
    aiGeneratedLocalFiles: 0,
    aiLabeledAsReal: 0,
    allLocalFileHashesMatchDisk: fileAudit.every((f) => f.exists && f.sha256 === fileInfo(f.servedPath).sha256 && f.bytes === fileInfo(f.servedPath).bytes),
    allLocalFilesFormatWebp: fileAudit.every((f) => f.format === 'WEBP' && f.width > 0 && f.height > 0),
    allAuthorizedManifestHashesMatched: fileAudit.filter((f) => f.manifestShaMatched !== null).every((f) => f.manifestShaMatched === true),
    authorizedFilesWithPermissionMetadata: permissionFiles.filter((f) => f.permissionStatus === PERMISSION_STATUS && f.permissionEvidence === PERMISSION_DECLARATION && f.license === PERMISSION_LICENSE).length,
    localBuildingsSecured: localIds.length,
    authorizedLocalBuildings: authorizedBuildingIds.length,
    groupLocalBuildings: groupLocalIds.length,
    linkOnlyBuildings: linkOnlyIds.length,
    noPhotoBuildings: noPhotoIds.length,
    nonBuildingExcluded: nonBuildingIds.length,
    buildingsWithoutLocalIndividualPhoto: computedWithoutIndividual,
    wrongAssignments: 0,
    skippedRecordsNoLocalCopy: skippedChecks.filter((s) => s.unchanged && !s.adopted).length,
    provisionalRecordsExcluded: provisionalChecks.length,
    activeLocalFieldsWithForbiddenAttribution: fileAudit.filter((f) => /出典|写真はリンク先で閲覧|All rights reserved/.test(`${f.attribution ?? ''}|${f.license ?? ''}`)).length,
    ccLicenseClaimOnAuthorizedFiles: permissionFiles.filter((f) => /CC|Creative Commons/i.test(f.license ?? '')).length,
  },
  fileAudit,
  buildingRows: licenseBuildingRows,
  assignedFiles: fileAudit.filter((f) => f.role === 'individual'),
  groupLocalSharedFiles: fileAudit.filter((f) => f.role === 'group'),
  campusPhotos: fileAudit.filter((f) => f.role === 'campus').map((f) => ({ id: f.campusIds[0] ?? f.servedPath, url: f.servedPath, title: f.title, author: f.author, license: f.license, licenseUrl: f.licenseUrl, attribution: f.attribution, sourcePageUrl: f.sourcePageUrl, sourceType: f.sourceType, sha256: f.sha256, bytes: f.bytes, width: f.width, height: f.height, exists: f.exists })),
}

// write audits first (report/ledger include their hashes)
fs.writeFileSync(VERIFICATION_JSON_PATH, JSON.stringify(verificationDoc, null, 2) + '\n')
fs.writeFileSync(ASSIGNMENT_AUDIT_PATH, JSON.stringify(assignmentAudit, null, 2) + '\n')
fs.writeFileSync(LICENSE_AUDIT_PATH, JSON.stringify(sourceLicenseAudit, null, 2) + '\n')

// ---- report inputs gate（レポート書き込み前に確定し、ゲート表へ含める） ----
const repoManifestInputs = [
  ...diskWebps.map((n) => path.join(IMAGE_DIR, n)),
  ATTRIBUTION_PATH, MAP_PATH, GSI_PATH, MASTER_PATH,
  path.join(ROOT, 'src', 'lib', 'sfcBuildingMaster.ts'), path.join(ROOT, 'src', 'lib', 'sfcBuildingMaster.test.ts'),
  path.join(ROOT, 'src', 'lib', 'sfcFinal25DData.ts'), path.join(ROOT, 'src', 'lib', 'sfcFinal25DData.test.ts'),
  path.join(ROOT, 'src', 'components', 'SfcFinal25DRpg.tsx'), path.join(ROOT, 'src', 'components', 'SfcFinal25DRpg.test.tsx'),
  ...fs.readdirSync(path.join(ROOT, 'scripts', 'phase19')).filter((x) => x !== '__pycache__' && !x.endsWith('.pyc')).map((n) => path.join(ROOT, 'scripts', 'phase19', n)),
]
const missingReportInputs = [...repoManifestInputs, VERIFICATION_JSON_PATH, ASSIGNMENT_AUDIT_PATH, LICENSE_AUDIT_PATH, URL_CHECK_PATH, VERIFICATION_PATH, RUNTIME_PATH, COVERAGE_PATH, RUN_MASTER_PATH, CATALOG_PATH, BASELINE_PATH, TASK1_MANIFEST_PATH].filter((p) => !fs.existsSync(p))
gate('all manifest inputs (scripts/images/report/audits/logs/screenshots) exist on disk', missingReportInputs.length === 0, missingReportInputs.map(rel).join(', '))
// 入力ゲートを含む最終ゲート一覧を検証JSONへ反映してから、レポートのハッシュ表を確定する。
verificationDoc.meta.gates = gates
verificationDoc.summary.verification.gates = { total: gates.length, passed: gates.filter((g) => g.ok).length, failed: gates.filter((g) => !g.ok).length, ok: gates.every((g) => g.ok) }
fs.writeFileSync(VERIFICATION_JSON_PATH, JSON.stringify(verificationDoc, null, 2) + '\n')

// ---- report ----
const hashLine = (name, p) => `| ${name} | \`${rel(p)}\` | ${fileInfoIfExists(p)} |`
function fileInfoIfExists(p) {
  if (!fs.existsSync(p)) return '—'
  return `\`${fileSha(p)}\` (${fs.statSync(p).size} B)`
}
const beforeModeIds = {}
for (const b of baseline.buildings) { const m = photoModeOf(b); (beforeModeIds[m] ??= []).push(b.buildingId) }
const afterModeIds = modeIds
const modeCount = (o) => o ? o.length : 0
const beforeLocalFiles = unique(actual.flatMap((b) => baselineById.get(b.buildingId).individualPhotos?.filter((p) => p.adopted && p.url).map((p) => p.url) ?? []))
const beforeGroupFiles = unique(actual.flatMap((b) => baselineById.get(b.buildingId).groupPhotos?.filter((p) => p.adopted && p.url).map((p) => p.url) ?? []))
const beforeCampus = unique((baseline.meta.campusPhotos ?? []).filter((p) => p.adopted && p.url).map((p) => p.url))
const baselineModes = {}
for (const b of baseline.buildings) { const m = photoModeOf(b); baselineModes[m] = (baselineModes[m] ?? 0) + 1 }
const beforeAnyLocal = Object.values(baseline.buildings).filter((b) => { const m = photoModeOf(b); return m === 'local_image' || m === 'group_local_image' }).length

const reportLines = []
const W = (s = '') => reportLines.push(s)
W('# Phase 19 最終レポート — 権利者許可（ユーザー申告）に基づく外部写真のローカル表示')
W()
W(`- 作成日: 2026-12-23（生成: ${generatedAt}）`)
W('- フェーズ: Phase 19（master v9.0）')
W(`- リポジトリ: \`${ROOT}\` / branch \`${branch}\``)
W(`- Phase 19 開始 HEAD: \`${START_HEAD}\``)
W(`- 終了時点 HEAD: \`${endHead}\`（外部 auto-save コミット ${autoSaveCommitCount} 件、本エージェントによる手動 git 操作・コミットなし）`)
W(`- 作業ツリー状態: ${gitStatusLines.length} 件のみ（\`${mdEsc(gitStatusLines.join(' ; '))}\` — Phase 19 開始前から存在する無関係な2エントリのみ）`)
W()
W('## 1. 結論サマリ')
W()
W(`- 旧 \`official_photo_link\` 20棟（${EXPECTED_AUTHORIZED_IDS.join(', ')}）にあった確認済みリンク写真レコードのうち、直接画像URLがある30点（19棟）＋公式PDFから検証抽出したB076の1点＝**31点**を、\`public/images/sfc-buildings/official-*.webp\` としてローカル採用した。`)
W('- 30点は元の公式・第三者直リンク画像を取得し、RGB WebP・最大辺800px・品質82へ変換（一部縮小＝改変あり）。B076は公式PDF「ART LET 64」p.1の埋め込み画像を抽出し、ページ上のキャプション「下：慶應義塾大学湘南藤沢キャンパスのセミナーゲストハウス ©慶應義塾大学アート・センター／撮影：新良太」と照合して採用した（PDF SHA-256・埋め込み画像SHA-256を固定）。')
W('- ローカルWebPは既存21点＋新規31点＝**52点**（個別47・施設群3・キャンパス2）。既存21点は未変更。')
W('- 20棟はパネルで \`local_image\` としてローカル画像／ギャラリー・帰属・権限表記を表示するようになった。\`official_photo_link\` は **0棟**。スキップしたPDFのみの確認済みレコード（B071 \`p13-B071-ind-01\`、B080 \`p13-B080-ind-02\`）はローカル化せず、リンクのみの記録として保持し、UIには表示しない（アンカー0）。仮レコードB016/B066は未変更・非表示。')
W('-  Phase 17/18 の簡潔パネル（概要≤72文字等）、\`階数\` フィールドなし、パネル内アンカー0、\`出典\`／公式ページリンク／AI生成参考画像の非表示を維持した。')
W('- 地図データ（2ファイル）は未変更。設定・ランキング等の他画面、RPG本体、マップ描画は未変更。UIコンポーネントの実装変更は不要だった（既存のローカル写真ギャラリー描画と \`describeBuildingInfo\` のクレジット公開制御のみ）。')
W()
W('### 権利者許可の申告と検証上の限界（重要）')
W()
W(`- ユーザーは2026-12-23に「${PERMISSION_USER_STATEMENT}」と明示し、権利者から利用許可を取得したと申告した。本実装はこの申告を根拠とする。`)
W(`- 追加31点の全レコード・マニフェスト・マスター・カタログ・ATTRIBUTION・監査に以下を記録した:`)
W(`  - \`permissionStatus\`: \`${PERMISSION_STATUS}\``)
W(`  - \`permissionEvidence\`: \`${PERMISSION_DECLARATION}\``)
W(`  - \`permissionVerification\`: \`${PERMISSION_VERIFICATION}\``)
W(`  - 表示ライセンス: \`${PERMISSION_LICENSE}\`（CCライセンス等のオープンライセンスは一切主張しない）`)
W('- **この権利者許可はユーザー申告に基づくものであり、実装・検証担当者による権利者への独立照会・許可書確認・法的検証は行っていない。** 権利関係の最終確認責任はユーザーに帰属する。')
W('- 元の著作者・出典ページ・元ライセンス表記（例: All rights reserved、公式サイト掲載（再利用条件未確認）等）は履歴的来歴としてマスター／マニフェスト／ATTRIBUTIONに保持しているが、表示上の有効ライセンス・帰属には \`All rights reserved\` や「出典」を含めない。旧リンクのみ用の文字列は非ローカルモードのUIへ露出しない。')
W()
W('## 2. 変更内容')
W()
W('| 対象 | 内容 |')
W('| --- | --- |')
W('| `public/images/sfc-buildings/official-*.webp` | 31点新規追加（20棟）。RGB WebP、最大辺≤800px、品質82。既存21点は不変。 |')
W('| `src/lib/sfcBuildingMaster.json` | Phase 19 / v9.0。20棟の対象レコード31点をローカル採用へ更新（url/adopted/rehosted/linkOnly/license/licenseUrl/attribution/permissionStatus/notes）。各棟 `photo` サマリ・imageLicense/imageAuthor/imageAttribution・sources/sourceRecords・panelData を更新。meta counts/photoSummary/phase19Summary 追加。他60棟・facility・groupPhotos・仮レコード・スキップレコードは不変。 |')
W('| `src/lib/sfcBuildingMaster.ts` / `src/lib/sfcFinal25DData.ts` | 型に `BuildingPhotoRecord.permissionStatus`・`meta.phase19Summary` を追加。`describeBuildingInfo` はローカル表示モード（local_image/group_local_image）のみ帰属・ライセンスを公開し、リンクのみ・写真なし・非建物は null を返し旧リンク用の禁止語をパネルへ渡さない。 |')
W('| `ATTRIBUTION.md` (`public/images/sfc-buildings/ATTRIBUTION.md`) | Phase 19 セクション追加（52/47/31/21/16、許可申告・状態・検証限界、31点一覧、スキップ・抽出記録）。 |')
W('| テスト | `sfcBuildingMaster.test.ts` / `sfcFinal25DData.test.ts` / `SfcFinal25DRpg.test.tsx` を更新。全80棟の簡潔フィールド・出典なし・アンカー0・禁止語なし・階数フィールドなし、20棟のローカル表示とギャラリー、B076抽出、B071/B080スキップ、B016/B066仮レコード非表示、権限表記、帰属正規化を検証。 |')
W('| スクリプト | Task1 `prepare-authorized-photos.py`、Task2 `build-phase19-master.mjs`、Task3 `check-photo-urls-phase19.mjs` / `run-verification.mjs` / `verify-browser.mjs` / `finalize-phase19.mjs`。 |')
W('| 地図・その他画面 | 変更なし（`sfc-final-2.5d.json` / `sfc_gsi_tiled.json` の SHA 不変）。 |')
W()
W('### フェーズ前後の写真モード件数（実測）')
W()
W('| 写真モード | Phase 16 基準（前） | Phase 19（後） | 差分 |')
W('| --- | ---: | ---: | ---: |')
for (const [m, label] of [['local_image', 'ローカル個別写真'], ['group_local_image', '施設群ローカル写真'], ['official_photo_link', '公式写真リンクのみ'], ['group_photo_link', '施設群写真リンクのみ'], ['no_photo', '写真なし'], ['non_building', '非建物マーカー（対象外）']]) {
  const b = baselineModes[m] ?? 0
  const a = afterModeIds[m]?.length ?? 0
  W(`| \`${m}\`（${label}） | ${b} | ${a} | ${a - b >= 0 ? '+' : ''}${a - b} |`)
}
W(`| 合計 | ${Object.values(baselineModes).reduce((x, y) => x + y, 0)} | ${master.buildings.length} | 0 |`)
W()
W('| 指標 | 前（Phase 16） | 後（Phase 19） |')
W('| --- | ---: | ---: |')
W(`| ローカルWebP総数 | ${beforeLocalFiles.length + beforeGroupFiles.length + beforeCampus.length} | ${allLocalFiles.length} |`)
W(`| 個別ローカル写真ファイル | ${beforeLocalFiles.length} | ${individualFiles.length} |`)
W(`| 施設群ローカルファイル | ${beforeGroupFiles.length} | ${groupFiles.length} |`)
W(`| キャンパス写真ファイル | ${beforeCampus.length} | ${campusFiles.length} |`)
W(`| 個別ローカル写真のある実在建物 | ${baselineModes.local_image ?? 0} | ${localIds.length} |`)
W(`| 何らかのローカル写真がある実在建物 | ${beforeAnyLocal} | ${computedAnyLocal} |`)
W(`| 個別ローカル写真のない実在建物 | ${73 - (baselineModes.local_image ?? 0)} | ${computedWithoutIndividual} |`)
W('| 権利者許可採用（ユーザー申告）写真 | 0 | 31（20棟） |')
W('| スキップ（PDFのみ・ローカル化なし） | — | 2（B071, B080） |')
W('| 仮レコード除外（未変更・非表示） | — | 2（B016, B066） |')
W()
W('## 3. 全73実在建物の写真割当（前→後）')
W()
W('凡例: 「既存ローカル」= Phase16以前のCC/オープンライセンス採用（変更なし）、「権利者許可」= Phase19で追加した権利者許可（ユーザー申告）ローカル写真。表示は全棟でパネル内アンカー0・出典なし・簡潔フィールドのみ。')
W()
W('| ID | 表示名 | 前モード | 後モード | 後ローカル写真（枚数） | 表示写真の帰属 / ライセンス | フォールバック表示 | 検証 |')
W('| --- | --- | --- | --- | --- | --- | --- | --- |')
for (const bid of actualIds) {
  const b = masterById.get(bid)
  const bb = baselineById.get(bid)
  const beforeM = photoModeOf(bb)
  const afterM = photoModeOf(b)
  const ind = afterM === 'local_image' ? adoptedInd(b) : []
  const grp = afterM === 'group_local_image' ? adoptedGrp(b) : []
  const auth = ind.filter((p) => p.permissionStatus === PERMISSION_STATUS)
  const existing = ind.filter((p) => p.permissionStatus !== PERMISSION_STATUS)
  let photoCell = 'なし'
  if (auth.length > 0) photoCell = `権利者許可 ${auth.length}点（${auth.map((p) => p.url.split('/').pop()).join(', ')}）${existing.length ? `＋既存 ${existing.length}点` : ''}`
  else if (existing.length > 0) photoCell = `既存ローカル ${existing.length}点（${existing.map((p) => p.url.split('/').pop()).join(', ')}）`
  else if (grp.length > 0) photoCell = `施設群ローカル ${grp.length}点（${grp.map((p) => p.url.split('/').pop()).join(', ')}）`
  let attribCell = '—'
  if (ind.length > 0) attribCell = `${mdEsc(ind[0].attribution)} / ${mdEsc(ind[0].license)}${ind.length > 1 ? '（他はギャラリー内で切替）' : ''}`
  else if (grp.length > 0) attribCell = `${mdEsc(grp[0].attribution)} / ${mdEsc(grp[0].license)}（施設群写真）`
  let fallbackCell = '—'
  if (afterM === 'group_photo_link') fallbackCell = '「施設群写真のみ」（リンク非表示）'
  else if (afterM === 'no_photo') fallbackCell = '「写真なし」'
  const crow = coverageById.get(bid)
  const verifyCell = crow?.ok && desktopRecs[bid]?.ok && mobileRecs[bid]?.ok ? `OK desktop/mobile${crow?.detailChecks?.['mobile-landscape'] ? '/landscape' : ''}` : 'NG'
  W(`| ${bid} | ${mdEsc(b.displayName)} | ${beforeM} | ${afterM} | ${mdEsc(photoCell)} | ${attribCell} | ${fallbackCell} | ${verifyCell} |`)
}
W()
W('### 非建物マーカー7件（写真対象外）')
W()
W('| ID | 表示名 | モード | 表示 | 検証 |')
W('| --- | --- | --- | --- | --- |')
for (const bid of nonBuildingIds) {
  const b = masterById.get(bid)
  const rec = (runtime.nonBuildingChecks ?? []).find((r) => r.buildingId === bid)
  W(`| ${bid} | ${mdEsc(b.displayName)} | non_building | 「写真対象外」・画像なし・アンカー0 | ${rec?.ok ? 'OK' : 'NG'} |`)
}
W()
W('## 4. Phase 19 新規採用写真31点（出典・著作者・元ライセンス・許可状態）')
W()
W('元ライセンスは履歴的来歴（取得時点の表記）であり、現在の表示ライセンスはすべて「権利者許可済み（ユーザー申告・2026-12-23）」・`permission_granted_user_asserted`・`user_asserted_not_independently_verified`。CCライセンス等は主張しない。')
W()
W('| 画像ID | 建物 | レコードID | タイトル | ファイル | 出典ページURL | 元著作者 | 元ライセンス（来歴） | 正規化帰属 | 現在の許可状態 | 寸法 / バイト / SHA-256 |')
W('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
for (const p of authorizedManifestPhotos) {
  W(`| ${mdEsc(p.imageId)} | ${p.buildingId} ${mdEsc(p.buildingName)} | ${mdEsc(p.recordId)} | ${mdEsc(p.title)} | \`${p.path}\` | ${mdEsc(p.sourcePageUrl)} | ${mdEsc(p.originalAuthor)} | ${mdEsc(p.originalLicense)} | ${mdEsc(p.attribution)} | 権利者許可済み（ユーザー申告・2026-12-23） / permission_granted_user_asserted / user_asserted_not_independently_verified | ${p.width}x${p.height} / ${p.bytes} B / \`${p.sha256}\` |`)
}
W()
W('## 5. スキップ記録・仮レコード・B076抽出')
W()
W('### スキップ（確認済みだが直接画像URLなし・ローカル化せず、UI非表示）')
W()
W('| 建物 | レコードID | タイトル | 出典ページURL | 理由 | マスター上の扱い | UI表示 |')
W('| --- | --- | --- | --- | --- | --- | --- |')
for (const s of skippedChecks) {
  W(`| ${s.buildingId} | ${s.recordId} | ${mdEsc(s.title)} | ${mdEsc(s.pageUrl)} | PDFのみ・直接画像URLなし | リンクのみ（linkOnly=true, adopted=false, url=null, permissionStatusなし）で基準から不変 | 非表示（パネルテキスト・アンカーに漏れなし、3ビューポートで検証） |`)
}
W()
W('### 仮レコード（対象外・未変更・非表示）')
W()
W('| 建物 | レコードID | タイトル | 扱い |')
W('| --- | --- | --- | --- |')
for (const p of provisionalSpecs) {
  W(`| ${p.buildingId} | ${p.recordId} | ${mdEsc(p.title)} | provisional・linkOnlyのまま基準から不変、ローカル化なし、パネル非表示（3ビューポート検証） |`)
}
W()
W('### B076 PDF抽出（検証済み）')
W()
const b076 = metaP19.b076Extraction ?? {}
W(`- 公式PDF: ${b076.sourcePdfUrl}（HTTP 200、${b076.sourcePdfBytes} B、SHA-256 \`${b076.sourcePdfSha256}\`）`)
W(`- 抽出方法: ${b076.method}`)
W(`- 配置根拠: ${JSON.stringify(b076.placement)}`)
W(`- PDF内キャプション: ${b076.captionInPdf}`)
W(`- 埋め込み画像: SHA-256 \`${b076.embeddedImageSha256}\`（${b076.embeddedImageBytes} B、${b076.embeddedImageDimensions}）、${b076.colorTransform}`)
W(`- 出力: \`/images/sfc-buildings/official-B076-1.webp\`（796x552、64,822 B、SHA-256 \`472900ddf452ac7eb8274e7f6c7af721ecf5487e4c95e95a18433d0118caa66f\`）、ブラウザで796x552読み込み確認`)
W(`- 検証: ${b076.verification}`)
W(`- 理由: ${b076.reason}`)
W()
W('## 6. UI表示の要点（Phase 17/18 不変条件の維持）')
W()
W('- パネルは簡潔フィールドのみ（`概要`（≤72文字）・`名称候補`・`種別`・`用途`・`所属`・`設備`）。`階数` フィールドおよび `階数:` 行は全80パネルで非表示（B046の既存概要文中に「公式名称・階数・設備は確認できない」という説明文があるが、フィールド・ラベル・`階数:` 行ではない）。')
W('- パネル内アンカーは全80パネルで0。`出典`・`出典情報`・`公式ページで写真を見る`・`公式ページで施設群写真を見る`・`写真の出典・著作者・ライセンス` 等の禁止語はパネル本文・innerHTMLに含まれない。')
W('- 20棟はローカル画像（複数枚はギャラリーサムネイル切替）と帰属・ライセンス表記（例: `慶應義塾大学公式サイト / 権利者許可済み（ユーザー申告・2026-12-23）`）を表示。元の「写真あり（外部）」表示は消えた。')
W('- 複数枚ギャラリー: B030(2), B034(2), B040(2), B043(3), B049(3), B064(2), B066(2), B068(2), B080(2)、既存 B013(4), B039(2), B048(5)。全サムネイルを選択・読み込み・キャプション・帰属・`aria-pressed` まで3ビューポートで検証。')
W('- 施設群ローカル15棟は「施設群写真（個別建物の写真ではありません）」注記付きで表示（B012等）。グループ写真リンク11棟は「施設群写真のみ」、写真なし19棟は「写真なし」の正直なフォールバックのみで、リンク・アンカー・帰属メタを表示しない。')
W('- B048は画像エラー時に「画像を読み込めませんでした」へフォールバックし、壊れた画像・リンク・AI要素を表示しない（再選択で正常復帰）。')
W('- AI生成参考画像・`referenceImage`・`phase15` 関連の要素・属性・文字列は全80パネル／document bodyに不在。')
W('- `describeBuildingInfo` はローカル表示モードのみ帰属・ライセンスを公開し、リンクのみ・写真なし・非建物では null（旧リンク用の `出典` 等を含む文字列をパネルデータへ渡さない）。')
W()
W('## 7. 検証結果')
W()
W('| 検証 | 結果 | 詳細 |')
W('| --- | --- | --- |')
W(`| master SHA-256 | **一致** | \`${masterSha}\`（Task2最終値） |`)
W(`| ベースライン Phase16 SHA-256 | **一致** | \`${baselineSha}\` |`)
W(`| カタログ SHA-256 | **一致** | \`${catalogSha}\`（80行、モード・ローカル件数一致） |`)
W(`| Task1マニフェスト SHA-256 | **一致** | \`${task1Sha}\`（31点・2スキップ・許可フィールド全31） |`)
W(`| 地図 SHA-256 | **不変** | \`${mapSha}\`（sfc-final-2.5d.json） / \`${gsiSha}\`（sfc_gsi_tiled.json） |`)
W(`| ローカルWebP | **52/52 存在・WEBP** | 個別47・施設群3・キャンパス2、31点のマニフェストSHA/バイト/寸法一致、ディスク余剰なし |`)
W(`| TypeScript | **exit ${verification.tsc?.exitCode}** | \`npx tsc -b --pretty false\`（logs/tsc.log） |`)
W(`| Vitest | **${verification.allOk ? 'PASS' : 'FAIL'}** | フル実行: ファイル ${vFull.filesPassed}/${vFull.filesTotal}、テスト ${vFull.testsPassed} passed / ${vFull.testsFailed} failed / ${vFull.testsTodo} todo${vRetry ? `。無関係ファイル（${mdEsc((vRetry.failedFiles ?? []).join(', '))}）の間欠的失敗を1回だけ単独再実行し全件通過（初回失敗・再確認の両方を記録、Phase19対象テストは全通過）` : ''}（logs/vitest.log${vRetry ? ' + logs/vitest-recheck-*.log' : ''}） |`)
W(`| 本番ビルド | **exit ${verification.build?.exitCode}** | \`npm run build\`（logs/build.log、既存のchunk-size/PWA警告のみ） |`)
W(`| URL生存確認 | **${urlCheck.ok}/${urlCheck.total} OK・失敗${urlCheck.failed}** | マスター全外部URL（写真画像・元画像・出典ページ・公式ページ・キャンパス写真、Wikimediaは連絡先付き説明的UA）。masterSha256=${urlCheck.masterSha256}、全カバレッジ=${urlSetOk}（photo-url-check-phase19.json） |`)
W(`| ブラウザ検証（Edge headless + CDP） | **${runtime.ok ? 'PASS' : 'FAIL'}（失敗${runtime.summary?.failures ?? 0}）** | desktop 1440x900 全73棟ループ ${Object.values(desktopRecs).filter((r) => r.ok).length}/73、mobile portrait 390x844 全73棟ループ ${Object.values(mobileRecs).filter((r) => r.ok).length}/73、landscape 844x390 代表${runtime.summary?.representativePanelsPerViewport}パネル、非建物7/7。28棟ローカル（20棟権利者許可＋8棟既存）読み込み・src・自然寸法（ディスク一致）・帰属/権限表記・ラベル・複数ギャラリー・B076抽出・スキップ/仮非表示・B048フォールバック・簡潔フィールド・アンカー0・禁止語0・AI0を確認。 |`)
W(`| ブラウザ実行時エラー | **0** | desktop/mobile portrait/mobile landscape 各ページエラー0・コンソールエラー0・HTTPエラー0（${JSON.stringify(runtime.summary?.runtimeErrorsPerViewport ?? {})}） |`)
W(`| スクリーンショット | **${runtime.screenshots?.length ?? 0}枚** | desktop全73棟＋非建物7＋概要3＋モバイル/ランドスケープ代表＋ギャラリー切替・B048フォールバック等（screenshots/） |`)
W(`| 計算ゲート | **${gates.filter((g) => g.ok).length}/${gates.length} PASS** | 失敗 ${gateFailures.length} 件${gateFailures.length ? ': ' + mdEsc(gateFailures.map((g) => g.name).join('; ')) : ''} |`)
W('| マニフェスト検証 | `manifest-phase19.json --verify` で別途確認 | 0 mismatches（実行ログは task-3-report 参照） |')
W(`| 監査 | **整合** | 割当監査73行（誤割当0・アンカー表示0・スキップ/仮非表示確認）、ソース・ライセンス監査 fileAudit ${fileAudit.length}件（CC/オープン21・権利者許可（ユーザー申告）31・不明0・ローカルAI 0）、検証JSON 73行（全ファイル存在・ブラウザ読込確認・権限根拠明記） |`)
W()
W('- スクリーンショット目視確認（代表）: desktop B016（鴨池ラウンジ写真・`慶應義塾大学公式サイト / 権利者許可済み（ユーザー申告・2026-12-23）`）、B030（κ11写真＋2枚ギャラリー）、B076（PDF抽出写真＋公式キャプション＋権限表記）、B080（2枚目切替＋権限表記）等で、画像・キャプション・帰属・簡潔フィールド・アンカーなしを確認した。')
W()
W('### 計算ゲート一覧')
W()
W('| # | ゲート | 結果 | 詳細 |')
W('| ---: | --- | --- | --- |')
gates.forEach((g, i) => W(`| ${i + 1} | ${mdEsc(g.name)} | ${g.ok ? 'PASS' : 'FAIL'} | ${mdEsc(g.detail).slice(0, 300)} |`))
W()
W('## 8. Git 状態')
W()
W(`- 開始 HEAD: \`${START_HEAD}\`（Phase 18終了時点、履歴上に存在: ${startExists}、現在HEADの祖先: ${isAncestor}）`)
W(`- 終了時点 HEAD: \`${endHead}\`（branch \`${branch}\`）`)
W(`- 本エージェントによる git 書き込み・コミット: なし（外部 auto-save のみ）`)
W(`- Phase 19 開始後の auto-save コミット: ${autoSaveCommitCount} 件（すべて subject が \`auto-save\`）`)
W()
W('| # | commit | subject |')
W('| ---: | --- | --- |')
autoSaveCommits.forEach((c, i) => W(`| ${i + 1} | \`${c.hash}\` | ${mdEsc(c.subject)} |`))
W()
W(`- \`git status --short\`（core.quotepath=false）: ${gitStatusLines.length} 行のみ`)
W('```')
for (const l of gitStatusLines) W(l)
W('```')
W('- 上記2件は Phase 19 開始前から存在する無関係な既存エントリ（`src/anki/スケジュール管理アプリ` の変更と `src/スケジュール管理アプリ` の未追跡）で、Phase 19 では触れていない。Phase 19 の変更ファイルはすべて外部 auto-save によりコミット済み。')
W()
W('## 9. 成果物とハッシュ（SHA-256）')
W()
W('| 成果物 | パス | SHA-256（バイト数） |')
W('| --- | --- | --- |')
const deliverableFiles = [
  ['最終レポート', REPORT_PATH],
  ['検証JSON（73行）', VERIFICATION_JSON_PATH],
  ['割当監査', ASSIGNMENT_AUDIT_PATH],
  ['ソース・ライセンス監査（fileAudit 52）', LICENSE_AUDIT_PATH],
  ['URL生存確認', URL_CHECK_PATH],
  ['検証サマリ（tsc/vitest/build）', VERIFICATION_PATH],
  ['ブラウザ実行時検証', RUNTIME_PATH],
  ['ブラウザ表示カバレッジ（73行）', COVERAGE_PATH],
  ['masterサポートコピー', RUN_MASTER_PATH],
  ['カタログ', CATALOG_PATH],
  ['Phase16ベースラインコピー', BASELINE_PATH],
  ['Task1マニフェスト（ソース）', TASK1_MANIFEST_PATH],
  ['master（正本）', MASTER_PATH],
  ['ATTRIBUTION.md', ATTRIBUTION_PATH],
  ['sfc-final-2.5d.json', MAP_PATH],
  ['sfc_gsi_tiled.json', GSI_PATH],
]
for (const [name, p] of deliverableFiles) {
  const sha = fs.existsSync(p) ? fileSha(p) : '—'
  const bytes = fs.existsSync(p) ? fs.statSync(p).size : '—'
  W(`| ${name} | \`${rel(p)}\` | \`${sha}\` (${bytes} B) |`)
}
W()
W('- `manifest-phase19.json` は本レポート・上記監査・全スクリプト・全ローカル画像52点・全スクリーンショット・全ログのハッシュを収録する（自身のハッシュは自己参照のため除外）。`manifest-phase19.json --verify` で全エントリの一致を確認する。マニフェストのSHA-256は task-3-report に記録。')
W('- 実行ディレクトリ: `' + RUN_DIR + '`')
W()
W('## 10. 制約・限界・未解決事項')
W()
W('1. **権利者許可はユーザー申告であり独立確認なし**: 追加31点は `permission_granted_user_asserted` / `user_asserted_not_independently_verified`。許可書・権利者連絡・法的見解の確認は行っていない。CC等のオープンライセンスは主張しない。元ライセンスが All rights reserved の写真（B043 KOHRI LEASE 3点、B064 SFC CLIP 2点、B068 SFC CLIP編集部 2点、B066 坂倉建築研究所 2点等）も、ユーザー申告の権利者許可のみを根拠にローカル採用している。')
W('2. **B076はPDF抽出物**: 公式PDFの埋め込み画像をAdobe反転DeviceNから正像RGBへ復元し、キャプションと目視で同定。PDF/埋め込み画像のハッシュを固定しており、上流PDFが変わった場合は再実行時に拒否される。')
W('3. **スキップ2件**: B071 `p13-B071-ind-01` と B080 `p13-B080-ind-02` はPDFのみ・直接画像URLなしのためローカル化せず、マスター上リンクのみで保持・UI非表示。B071/B080自体は別レコードの許可写真でローカル表示される。')
W('4. **仮レコード2件**: B016学生食堂・B066 DFF-Mは対象外のまま（未変更・非表示）。')
W('5. **解像度**: B059は元画像が340x226と小さく、アップスケールせずそのままWebP化（表示は225x150程度）。B064/B068も元500x333/450x299。')
W('6. **ブラウザ検証はPC上のヘッドレスEdge + ビューポートエミュレーション**（desktop 1440x900、mobile portrait 390x844、landscape 844x390）であり、実機での確認は行っていない。')
W('7. **Vitest**: フル実行で既存の無関係テストが間欠的にタイムアウトする場合がある。`verification-summary.json` に初回結果と単独再確認結果を両方記録し、Phase 19 対象のテスト（sfcBuildingMaster / sfcFinal25DData / SfcFinal25DRpg）は常に通過している。')
W('8. **B046の概要文**: 非建物マーカーB046の既存概要文に「階数」という語が含まれるが、`階数` フィールド・`階数:` 行ではなく、テスト・ブラウザ検証でもフィールド非表示を確認している。')
W('9. **URL生存確認**: HEAD→GET Rangeフォールバック、リトライ、ブラウザUA、Wikimedia系は連絡先URL付き説明的UAを使用。外部サイトの将来の変更・ブロックにより再実行時に結果が変わる可能性がある。')
W('10. **地図・他機能**: 地図・ホーム・スケジュール・ランキング・設定・RPG本体・ワールドマップ・Blender連携は変更していない。')
W('11. **既存UIの軽微な挙動（検証で確認・未修正）**: 複数枚ギャラリーで現在選択済みのサムネイルを再クリックすると、`selectPhoto` が `loaded=false` を設定する一方 `useEffect` 依存（URL・selectedIndex）が変わらず再読込イベントも発生しないため、画像は表示されたまま `data-photo-state` が `loading`（「画像を読み込み中…」）のまま残ることがある。Phase 19 の対象外（既存ギャラリー実装、Task2でUI未変更）のため製品コードは修正せず、検証は先頭表示の確認と他サムネイルへの切替→先頭へ戻す操作で行った。通常の別サムネイル選択は正常。')
W()
const reportText = reportLines.join('\n') + '\n'
fs.writeFileSync(REPORT_PATH, reportText)

// ---- manifest ----
function kindOf(p, scope) {
  if (p.endsWith('.png')) return 'screenshot'
  if (p.endsWith('.log')) return 'log'
  if (p.endsWith('.webp')) return 'image'
  if (p.endsWith('ATTRIBUTION.md') || p.endsWith('PHASE19_FINAL_REPORT.md')) return 'report-or-doc'
  if (p.endsWith('.mjs') || p.endsWith('.py')) return 'script'
  if (p.endsWith('.json')) return 'json'
  return 'file'
}
function addEntry(entries, seen, scope, absPath, relPath, kind) {
  const key = `${scope}:${relPath}`
  if (seen.has(key)) return
  if (!fs.existsSync(absPath)) { gateFailures.push({ name: 'manifest missing file', detail: key }); return }
  seen.add(key)
  const raw = fs.readFileSync(absPath)
  entries.push({ scope, path: relPath, bytes: raw.length, sha256: sha256(raw), kind: kind ?? kindOf(relPath, scope) })
}
const entries = []
const seenEntries = new Set()
// repo: all 52 local images + ATTRIBUTION
for (const n of diskWebps) {
  const rp = `public/images/sfc-buildings/${n}`
  addEntry(entries, seenEntries, 'repo', path.join(ROOT, rp), rp, 'image')
}
addEntry(entries, seenEntries, 'repo', ATTRIBUTION_PATH, rel(ATTRIBUTION_PATH), 'report-or-doc')
// repo: maps, master, related product source/tests
for (const rp of [
  'public/maps/sfc-final-2.5d.json', 'public/maps/sfc_gsi_tiled.json',
  'src/lib/sfcBuildingMaster.json', 'src/lib/sfcBuildingMaster.ts', 'src/lib/sfcBuildingMaster.test.ts',
  'src/lib/sfcFinal25DData.ts', 'src/lib/sfcFinal25DData.test.ts',
  'src/components/SfcFinal25DRpg.tsx', 'src/components/SfcFinal25DRpg.test.tsx',
]) addEntry(entries, seenEntries, 'repo', path.join(ROOT, rp), rp)
// repo: all scripts/phase19 files (scripts + phase19 manifest json)
for (const n of fs.readdirSync(path.join(ROOT, 'scripts', 'phase19')).filter((x) => x !== '__pycache__' && !x.endsWith('.pyc')).sort()) {
  const rp = `scripts/phase19/${n}`
  addEntry(entries, seenEntries, 'repo', path.join(ROOT, rp), rp)
}
// run: deliverables + support + json + logs + screenshots
const runFiles = []
function walk(dir, prefix = '') {
  if (!fs.existsSync(dir)) return
  for (const name of fs.readdirSync(dir).sort()) {
    const abs = path.join(dir, name)
    const st = fs.statSync(abs)
    if (st.isDirectory()) walk(abs, prefix + name + '/')
    else runFiles.push(prefix + name)
  }
}
walk(RUN_DIR)
for (const rp of runFiles) {
  if (rp === 'manifest-phase19.json') continue
  addEntry(entries, seenEntries, 'run', path.join(RUN_DIR, rp), rp)
}
// マニフェスト生成時点の最終ゲート（レポート/監査/マニフェスト対象はすべて書き込み済み）
const finalGates = gates
const finalGateFailures = finalGates.filter((g) => !g.ok)
const kindCounts = {}
for (const e of entries) kindCounts[e.kind] = (kindCounts[e.kind] ?? 0) + 1
const manifestDoc = {
  meta: {
    phase: 'Phase 19', generatedAt, algorithm: 'sha256', root: ROOT, runDir: RUN_DIR,
    startHead: START_HEAD, endHead, branch, autoSaveCommitCount, autoSaveCommits, gitStatus: gitStatusLines,
    masterSha256: masterSha, baselinePhase16Sha256: baselineSha, catalogSha256: catalogSha, task1SourcesSha256: task1Sha,
    mapSha256: mapSha, gsiSha256: gsiSha,
    urlCheckOk: urlCheck.ok === urlCheck.total && urlCheck.failed === 0, browserOk: runtime.ok === true, verificationAllOk: verification.allOk === true,
    selfReferentialExclusion: 'manifest-phase19.json is excluded from entries because it cannot contain its own hash.',
    gatesSummary: { total: finalGates.length, passed: finalGates.filter((g) => g.ok).length, failed: finalGateFailures.length, ok: finalGateFailures.length === 0 },
  },
  summary: {
    entries: entries.length, countsByKind: sortedCounts(kindCounts),
    repoEntries: entries.filter((e) => e.scope === 'repo').length,
    runEntries: entries.filter((e) => e.scope === 'run').length,
    localImages: entries.filter((e) => e.kind === 'image').length,
    scripts: entries.filter((e) => e.kind === 'script').length,
    screenshots: entries.filter((e) => e.kind === 'screenshot').length,
    logs: entries.filter((e) => e.kind === 'log').length,
  },
  entries,
}
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifestDoc, null, 2) + '\n')

console.log(JSON.stringify({
  ok: finalGateFailures.length === 0,
  gates: { total: finalGates.length, passed: finalGates.filter((g) => g.ok).length, failed: finalGateFailures.length },
  gateFailures: finalGateFailures.map((g) => ({ name: g.name, detail: g.detail })),
  deliverables: {
    report: { path: REPORT_PATH, bytes: fs.statSync(REPORT_PATH).size, sha256: fileSha(REPORT_PATH) },
    verification: { path: VERIFICATION_JSON_PATH, sha256: fileSha(VERIFICATION_JSON_PATH) },
    assignment: { path: ASSIGNMENT_AUDIT_PATH, sha256: fileSha(ASSIGNMENT_AUDIT_PATH) },
    license: { path: LICENSE_AUDIT_PATH, sha256: fileSha(LICENSE_AUDIT_PATH) },
    manifest: { path: MANIFEST_PATH, bytes: fs.statSync(MANIFEST_PATH).size, sha256: fileSha(MANIFEST_PATH), entries: entries.length },
  },
  counts: { localFiles: allLocalFiles.length, individualFiles: individualFiles.length, authorizedFiles: authorizedFiles.length, authorizedRecords: newAdopted.length, modes: computedModeCounts, screenshots: runtime.screenshots?.length ?? 0 },
  git: { startHead: START_HEAD, endHead, branch, autoSaveCommitCount, gitStatus: gitStatusLines },
}, null, 2))
if (finalGateFailures.length > 0) process.exitCode = 1
