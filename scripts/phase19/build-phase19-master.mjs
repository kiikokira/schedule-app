// Phase 19 Task 2: ユーザー申告の権利者許可（2026-12-23）に基づき、
// Task 1 で準備した公式・第三者写真31点を建物マスターの個別写真レコードへ統合する。
// - 入力: src/lib/sfcBuildingMaster.json（Phase 16 基準）/ scripts/phase19/phase19-official-photo-sources.json
// - 出力: src/lib/sfcBuildingMaster.json / runs/phase19-authorized-photo-display-final/ の master・catalog。
// - 地図 JSON・GSI 地図・既存ローカル画像・Task 1 の WebP は書き換えない。
// 実行: node scripts/phase19/build-phase19-master.mjs
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const LOCALAPPDATA = process.env.LOCALAPPDATA ?? path.join(ROOT, '.tmp')
const RUN_DIR = path.join(LOCALAPPDATA, 'SfcMapAutomation', 'runs', 'phase19-authorized-photo-display-final')
const BASELINE_COPY_PATH = path.join(RUN_DIR, 'baseline-master-phase16.json')
const MASTER_PATH = path.join(ROOT, 'src', 'lib', 'sfcBuildingMaster.json')
const MANIFEST_PATH = path.join(ROOT, 'scripts', 'phase19', 'phase19-official-photo-sources.json')
const IMAGE_DIR = path.join(ROOT, 'public', 'images', 'sfc-buildings')
const MAP_PATH = path.join(ROOT, 'public', 'maps', 'sfc-final-2.5d.json')
const GSI_MAP_PATH = path.join(ROOT, 'public', 'maps', 'sfc_gsi_tiled.json')
const ATTRIBUTION_PATH = path.join(IMAGE_DIR, 'ATTRIBUTION.md')

const PHASE19_DATE = '2026-12-23'
const EXPECTED_BASELINE_SHA = '89ba86a3270ed4efc1db6e888b83ccc9735f5c3d34f98688eddb477a06864c90'
const EXPECTED_MANIFEST_SHA = 'da9519cfc3c678e297166a6d8520bdfe7b78223e1275abd6ec783cc7ce9cd466'
const EXPECTED_MAP_SHA = 'de95903acbe8eadce97765b793f6b0530d2a24765a563ceadad5413b7ce4fb26'
const EXPECTED_GSI_MAP_SHA = 'cda8a1c3a44b5f76d0580d89c084b86a7526f30e89a20f8d23224fe9d8a5f2cb'

const PERMISSION_DECLARATION = 'ユーザーが2026-12-23に権利者から利用許可を取得したと申告'
const PERMISSION_STATUS = 'permission_granted_user_asserted'
const PERMISSION_VERIFICATION = 'user_asserted_not_independently_verified'
const PERMISSION_LICENSE = '権利者許可済み（ユーザー申告・2026-12-23）'
const PERMISSION_NOTE =
  '2026-12-23 ユーザーが権利者から利用許可を取得したと申告（権利者許可・ユーザー申告）。ローカルWebP採用。'
const PHOTO_STATUS_AUTHORIZED = '写真あり（権利者許可採用）'
const PHASE19_SOURCE_NAME_PREFIX = 'Phase 19 権利者許可（ユーザー申告）: '
const PHASE19_SOURCE_USED_FOR = '写真（権利者許可・ユーザー申告・ローカルWebP採用）'

const EXPECTED_TARGET_BUILDINGS = 20
const EXPECTED_PHOTOS = 31
const EXPECTED_SKIPPED = 2
const EXPECTED_B076_IMAGE_SHA = '472900ddf452ac7eb8274e7f6c7af721ecf5487e4c95e95a18433d0118caa66f'

// Phase 16 時点の既存ローカル WebP 21点（上書き禁止・内容は変更しない）。
const PREEXISTING_LOCAL_FILES = [
  'alpha-main-stairs.webp',
  'campus-aerial.webp',
  'campus-panorama.webp',
  'delta-west-steps.webp',
  'epsilon-entrance.webp',
  'gamma-gymnasium-front.webp',
  'gamma-gymnasium-side.webp',
  'junior-high-entrance.webp',
  'junior-high-rainbow.webp',
  'mu-media-center.webp',
  'omega-east.webp',
  'omega-entrance-sign.webp',
  'omega-hall.webp',
  'omega-night.webp',
  'omega-west.webp',
  'omicron.webp',
  'student-lounge-terrace.webp',
  'tau-atrium-lounge.webp',
  'tau-curved-facade.webp',
  'tau-glass-corner.webp',
  'tau-window-room.webp',
]

const FORBIDDEN_OUTPUT_TOKENS = [
  ['reference', 'Image'].join(''),
  ['ai_generated', '_reference'].join(''),
  ['AI生成', '参考画像'].join(''),
  ['実写真', 'ではありません'].join(''),
  ['phase15', '/'].join(''),
  'panel-reference-image',
  ['phase15', 'Summary'].join(''),
]
const LINK_ONLY_FIELD_TOKENS = ['リンクのみ', 'リンク先', 'ローカル複製なし', '公式ページで写真を確認可能', '写真はリンク先', '出典']

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const clone = (v) => JSON.parse(JSON.stringify(v))
const textJson = (v) => JSON.stringify(v, null, 2) + '\n'
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sameStringMap = (a, b) => {
  const ak = Object.keys(a ?? {}).sort()
  const bk = Object.keys(b ?? {}).sort()
  if (!sameJson(ak, bk)) return false
  return ak.every((k) => a[k] === b[k])
}

const errors = []
const fail = (msg) => {
  errors.push(msg)
  console.error(`ERROR: ${msg}`)
}

function readWebpDims(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('not a WEBP file')
  }
  let off = 12
  while (off + 8 <= buf.length) {
    const fourcc = buf.toString('ascii', off, off + 4)
    const size = buf.readUInt32LE(off + 4)
    const dataOff = off + 8
    if (fourcc === 'VP8X') {
      if (dataOff + 10 > buf.length) throw new Error('truncated VP8X')
      const width = 1 + (buf[dataOff + 4] | (buf[dataOff + 5] << 8) | (buf[dataOff + 6] << 16))
      const height = 1 + (buf[dataOff + 7] | (buf[dataOff + 8] << 8) | (buf[dataOff + 9] << 16))
      return { width, height }
    }
    if (fourcc === 'VP8 ') {
      if (dataOff + 10 > buf.length) throw new Error('truncated VP8')
      if (buf[dataOff + 3] === 0x9d && buf[dataOff + 4] === 0x01 && buf[dataOff + 5] === 0x2a) {
        const width = buf.readUInt16LE(dataOff + 6) & 0x3fff
        const height = buf.readUInt16LE(dataOff + 8) & 0x3fff
        return { width, height }
      }
    }
    if (fourcc === 'VP8L') {
      if (dataOff + 5 > buf.length) throw new Error('truncated VP8L')
      const bits = buf[dataOff + 1] | (buf[dataOff + 2] << 8) | (buf[dataOff + 3] << 16) | (buf[dataOff + 4] << 24)
      const width = (bits & 0x3fff) + 1
      const height = ((bits >> 14) & 0x3fff) + 1
      return { width, height }
    }
    off = dataOff + size + (size % 2)
  }
  throw new Error('unsupported WEBP layout')
}

// ===== 1. 地図・GSI の不変性確認 =====
if (sha256(fs.readFileSync(MAP_PATH)) !== EXPECTED_MAP_SHA) fail('source map SHA changed')
if (sha256(fs.readFileSync(GSI_MAP_PATH)) !== EXPECTED_GSI_MAP_SHA) fail('GSI map SHA changed')

// ===== 2. Phase 16 基準マスターの読込（再実行時は保存済み基準コピーを使用） =====
fs.mkdirSync(RUN_DIR, { recursive: true })
let baselineBuf = null
let baselineSource = null
let needWriteBaselineCopy = false
{
  const currentBuf = fs.readFileSync(MASTER_PATH)
  const currentSha = sha256(currentBuf)
  const savedExists = fs.existsSync(BASELINE_COPY_PATH)
  if (savedExists) {
    const savedBuf = fs.readFileSync(BASELINE_COPY_PATH)
    if (sha256(savedBuf) !== EXPECTED_BASELINE_SHA) {
      fail('saved Phase 16 baseline copy SHA mismatch')
    }
  }
  if (currentSha === EXPECTED_BASELINE_SHA) {
    baselineBuf = currentBuf
    baselineSource = 'src/lib/sfcBuildingMaster.json (Phase 16 baseline)'
    needWriteBaselineCopy = !savedExists
  } else if (savedExists) {
    baselineBuf = fs.readFileSync(BASELINE_COPY_PATH)
    baselineSource = 'runs/phase19-authorized-photo-display-final/baseline-master-phase16.json'
  } else {
    fail(
      `Phase 16 baseline master SHA mismatch: ${currentSha} (expected ${EXPECTED_BASELINE_SHA}); ` +
        're-run requires saved baseline copy or Phase 16 master',
    )
  }
}

let baseline = null
if (baselineBuf) {
  try {
    baseline = JSON.parse(baselineBuf.toString('utf8'))
  } catch {
    fail('baseline master is not valid JSON')
  }
}
if (baseline) {
  if (baseline.meta?.phase !== 'Phase 16') fail(`baseline meta.phase is not Phase 16: ${baseline.meta?.phase}`)
  if (baseline.meta?.version !== '8.0') fail(`baseline meta.version is not 8.0: ${baseline.meta?.version}`)
  if (!Array.isArray(baseline.buildings) || baseline.buildings.length !== 80) {
    fail(`baseline buildings length is not 80: ${baseline.buildings?.length}`)
  }
  if (!Array.isArray(baseline.facilities)) fail('baseline facilities missing')
  if (sha256(fs.readFileSync(MAP_PATH)) !== baseline.meta?.sourceMapSha256) fail('baseline sourceMapSha256 mismatch')
  if (baseline.meta?.productionMapModified !== false) fail('baseline productionMapModified must be false')
}

// ===== 3. Task 1 マニフェスト・画像・既存ファイルの検証 =====
if (!fs.existsSync(MANIFEST_PATH)) fail('Task 1 manifest missing')
const manifestBuf = fs.existsSync(MANIFEST_PATH) ? fs.readFileSync(MANIFEST_PATH) : Buffer.alloc(0)
if (sha256(manifestBuf) !== EXPECTED_MANIFEST_SHA) {
  fail(`Task 1 manifest SHA mismatch: ${sha256(manifestBuf)}`)
}
let manifest = null
try {
  manifest = JSON.parse(manifestBuf.toString('utf8'))
} catch {
  fail('Task 1 manifest is not valid JSON')
}

const manifestPhotos = Array.isArray(manifest?.photos) ? manifest.photos : []
const manifestSkipped = Array.isArray(manifest?.skipped) ? manifest.skipped : []
if (manifest) {
  if (manifest.meta?.phase !== 'Phase 19') fail(`manifest meta.phase unexpected: ${manifest.meta?.phase}`)
  if (manifest.meta?.generatedAt !== PHASE19_DATE) fail('manifest generatedAt unexpected')
  if (manifest.meta?.sourceMasterSha256 !== EXPECTED_BASELINE_SHA) fail('manifest sourceMasterSha256 mismatch')
  if (manifest.meta?.permissionDeclaration !== PERMISSION_DECLARATION) fail('manifest permissionDeclaration mismatch')
  if (manifest.meta?.permissionStatus !== PERMISSION_STATUS) fail('manifest permissionStatus mismatch')
  if (manifest.meta?.permissionVerification !== PERMISSION_VERIFICATION) fail('manifest permissionVerification mismatch')
  if (!String(manifest.meta?.policy ?? '').includes('ユーザー申告の権利者許可')) fail('manifest policy missing')
  if (manifest.meta?.totalPhotos !== manifestPhotos.length) fail('manifest meta.totalPhotos mismatch')
  if (manifest.meta?.expectedTargetBuildings !== EXPECTED_TARGET_BUILDINGS) fail('manifest expectedTargetBuildings mismatch')
  if (manifest.meta?.targetBuildingsFound !== EXPECTED_TARGET_BUILDINGS) fail('manifest targetBuildingsFound mismatch')
  if (manifest.meta?.extractedPdfRecords !== 1 || manifest.meta?.downloadedDirectRecords !== 30) {
    fail('manifest download/extraction counts mismatch')
  }
  if (manifest.meta?.failedDownloads !== 0 || (manifest.failures ?? []).length !== 0) fail('manifest failures not empty')
  if (manifest.meta?.skippedRecords !== manifestSkipped.length) fail('manifest skippedRecords count mismatch')
  if (manifest.meta?.b076Extracted !== true) fail('manifest b076Extracted not true')
  if (manifest.meta?.existingLocalImagesUntouched !== PREEXISTING_LOCAL_FILES.length) {
    fail('manifest existingLocalImagesUntouched mismatch')
  }
  if (manifest.extraction?.B076?.extracted !== true) fail('manifest B076 extraction missing/not extracted')
  if (manifest.extraction?.B076?.sourcePdfSha256 !== '6385cdeb2efdeee2b90a2c6ae1141bf84f5d867fc5068cd247723e36cea58011') {
    fail('manifest B076 PDF SHA mismatch')
  }
}
if (manifestPhotos.length !== EXPECTED_PHOTOS) {
  fail(`manifest photos length expected ${EXPECTED_PHOTOS}, got ${manifestPhotos.length}`)
}
if (manifestSkipped.length !== EXPECTED_SKIPPED) {
  fail(`manifest skipped length expected ${EXPECTED_SKIPPED}, got ${manifestSkipped.length}`)
}

const baselineById = new Map((baseline?.buildings ?? []).map((entry) => [entry.buildingId, entry]))
const targetRecordMap = new Map() // buildingId -> Map(recordId -> photo)
const seenImageIds = new Set()
const seenFiles = new Set()
const seenRecordKeys = new Set()
const manifestFiles = []
for (const photo of manifestPhotos) {
  const label = `${photo.buildingId}/${photo.recordId}/${photo.imageId}`
  if (!/^official-B\d{3}-\d+\.webp$/.test(String(photo.file ?? ''))) fail(`unexpected photo file name: ${label}`)
  if (photo.imageId !== String(photo.file ?? '').replace(/\.webp$/, '')) fail(`imageId/file mismatch: ${label}`)
  if (photo.path !== `/images/sfc-buildings/${photo.file}`) fail(`photo path mismatch: ${label}`)
  if (seenImageIds.has(photo.imageId)) fail(`duplicate imageId: ${photo.imageId}`)
  if (seenFiles.has(photo.file)) fail(`duplicate file: ${photo.file}`)
  seenImageIds.add(photo.imageId)
  seenFiles.add(photo.file)
  manifestFiles.push(photo.file)
  if (PREEXISTING_LOCAL_FILES.includes(photo.file)) fail(`photo file collides with pre-existing file: ${photo.file}`)

  const recordKey = `${photo.buildingId}|${photo.recordId}`
  if (seenRecordKeys.has(recordKey)) fail(`duplicate target record: ${recordKey}`)
  seenRecordKeys.add(recordKey)

  // Permission / normalized attribution fields required on every manifest entry.
  if (photo.permissionStatus !== PERMISSION_STATUS) fail(`manifest permissionStatus mismatch: ${label}`)
  if (photo.permissionEvidence !== PERMISSION_DECLARATION) fail(`manifest permissionEvidence mismatch: ${label}`)
  if (photo.permissionVerification !== PERMISSION_VERIFICATION) fail(`manifest permissionVerification mismatch: ${label}`)
  if (photo.license !== PERMISSION_LICENSE) fail(`manifest license mismatch: ${label}`)
  if (typeof photo.attribution !== 'string' || photo.attribution.length === 0) fail(`manifest attribution missing: ${label}`)
  for (const token of LINK_ONLY_FIELD_TOKENS) {
    if (String(photo.attribution ?? '').includes(token)) fail(`manifest active attribution has forbidden token (${token}): ${label}`)
  }
  if (!String(photo.imageId).startsWith(`official-${photo.buildingId}-`)) {
    fail(`imageId building prefix mismatch: ${label}`)
  }
  if (photo.imageId !== `official-${photo.buildingId}-${photo.recordOrder}`) fail(`imageId/recordOrder mismatch: ${label}`)
  if (typeof photo.notes !== 'string' || photo.notes.length === 0) fail(`manifest notes missing: ${label}`)
  if (photo.category !== 'individual_exterior' && photo.category !== 'individual_interior') {
    fail(`manifest category unexpected: ${label}`)
  }
  if (!Number.isInteger(photo.recordOrder) || photo.recordOrder < 1) fail(`manifest recordOrder invalid: ${label}`)
  if (photo.derivation !== undefined && photo.derivation !== 'extracted from official PDF page/article by user-asserted permission') {
    fail(`manifest derivation unexpected: ${label}`)
  }
  if (photo.buildingId === 'B076') {
    if (photo.sha256 !== EXPECTED_B076_IMAGE_SHA) fail('manifest B076 image SHA unexpected')
    if (photo.derivation === undefined) fail('manifest B076 derivation missing')
  } else if (photo.derivation !== undefined) {
    fail(`non-B076 derivation unexpected: ${label}`)
  }

  // File integrity: WEBP, hash, bytes, dimensions (max 800px).
  const absPath = path.join(IMAGE_DIR, photo.file)
  if (!fs.existsSync(absPath)) {
    fail(`photo file missing: ${absPath}`)
    continue
  }
  const buf = fs.readFileSync(absPath)
  const actualSha = sha256(buf)
  if (actualSha !== photo.sha256) fail(`photo SHA mismatch: ${label}`)
  if (buf.byteLength !== photo.bytes) fail(`photo bytes mismatch: ${label}`)
  try {
    const dims = readWebpDims(buf)
    if (dims.width !== photo.width || dims.height !== photo.height) {
      fail(`photo dimensions mismatch: ${label} (${dims.width}x${dims.height})`)
    }
    if (dims.width > 800 || dims.height > 800) fail(`photo exceeds 800px: ${label} (${dims.width}x${dims.height})`)
  } catch (e) {
    fail(`photo dimension read failed: ${label}: ${e instanceof Error ? e.message : String(e)}`)
  }

  // Baseline target record must be a confirmed link-only individual record matching the manifest.
  const building = baselineById.get(photo.buildingId)
  if (!building) {
    fail(`baseline building missing: ${photo.buildingId}`)
    continue
  }
  if (building.confirmationStatus !== 'confirmed') fail(`target building not confirmed: ${photo.buildingId}`)
  const record = building.individualPhotos?.find((p) => p.id === photo.recordId)
  if (!record) {
    fail(`baseline target record missing: ${label}`)
    continue
  }
  if (record.category !== photo.category) fail(`baseline record category mismatch: ${label}`)
  if (record.title !== photo.title) fail(`baseline record title mismatch: ${label}`)
  if (record.originalUrl !== photo.originalUrl) fail(`baseline record originalUrl mismatch: ${label}`)
  if (record.pageUrl !== photo.sourcePageUrl) fail(`baseline record pageUrl mismatch: ${label}`)
  if (record.sourceUrl !== photo.sourceUrl) fail(`baseline record sourceUrl mismatch: ${label}`)
  if (record.author !== photo.originalAuthor) fail(`baseline record author mismatch: ${label}`)
  if (record.license !== photo.originalLicense) fail(`baseline record license mismatch: ${label}`)
  if (record.attribution !== photo.originalAttribution) fail(`baseline record attribution mismatch: ${label}`)
  if (record.linkOnly !== true || record.adopted !== false || record.rehosted !== false || record.url !== null) {
    fail(`baseline target record is not link-only: ${label}`)
  }
  if (record.targetConfidence !== 'confirmed') fail(`baseline target record not confirmed: ${label}`)
  if (Object.prototype.hasOwnProperty.call(record, 'permissionStatus')) {
    fail(`baseline target record already has permissionStatus: ${label}`)
  }
  if (!/^https:\/\//.test(String(record.sourceUrl ?? '')) || !/^https:\/\//.test(String(record.pageUrl ?? ''))) {
    fail(`baseline target record source URLs not https: ${label}`)
  }
  if (!String(record.notes ?? '').length) fail(`baseline target record notes missing: ${label}`)

  if (!targetRecordMap.has(photo.buildingId)) targetRecordMap.set(photo.buildingId, new Map())
  targetRecordMap.get(photo.buildingId).set(photo.recordId, photo)
}
const targetBuildingIds = [...targetRecordMap.keys()].sort()
if (targetBuildingIds.length !== EXPECTED_TARGET_BUILDINGS) {
  fail(`target building count expected ${EXPECTED_TARGET_BUILDINGS}, got ${targetBuildingIds.length}`)
}
for (const [buildingId, records] of targetRecordMap) {
  const ordered = [...records.values()].sort((a, b) => a.recordOrder - b.recordOrder)
  if (!sameJson(ordered.map((p) => p.recordOrder), ordered.map((_, i) => i + 1))) {
    fail(`recordOrder not contiguous from 1 for ${buildingId}`)
  }
}

// Manifest building summaries must agree with photos / skipped.
if (manifest) {
  const manifestBuildingKeys = Object.keys(manifest.buildings ?? {}).sort()
  if (!sameJson(manifestBuildingKeys, targetBuildingIds)) {
    fail(`manifest buildings keys do not match target buildings: ${manifestBuildingKeys.join(',')}`)
  }
  for (const buildingId of targetBuildingIds) {
    const info = manifest.buildings?.[buildingId]
    if (!info) continue
    const photos = [...targetRecordMap.get(buildingId).values()].sort((a, b) => a.recordOrder - b.recordOrder)
    const expectedIds = photos.map((p) => p.imageId)
    if (!sameJson(info.photos, expectedIds)) fail(`manifest buildings.${buildingId}.photos mismatch`)
    if (info.count !== expectedIds.length) fail(`manifest buildings.${buildingId}.count mismatch`)
    if (info.prePhase19PhotoMode !== 'official_photo_link') fail(`manifest prePhase19PhotoMode mismatch: ${buildingId}`)
    if (info.expectedNewMode !== 'local_image') fail(`manifest expectedNewMode mismatch: ${buildingId}`)
    const skippedForBuilding = manifestSkipped.filter((s) => s.buildingId === buildingId).map((s) => s.recordId)
    if (!sameJson(info.skippedRecordIds ?? [], skippedForBuilding)) {
      fail(`manifest buildings.${buildingId}.skippedRecordIds mismatch`)
    }
  }
}

// Skipped records: confirmed baseline link-only targets left untouched.
const skippedKeys = new Set()
for (const skipped of manifestSkipped) {
  const key = `${skipped.buildingId}|${skipped.recordId}`
  if (skippedKeys.has(key)) fail(`duplicate skipped record: ${key}`)
  skippedKeys.add(key)
  if (targetRecordMap.get(skipped.buildingId)?.has(skipped.recordId)) {
    fail(`skipped record also appears in photos: ${key}`)
  }
  const building = baselineById.get(skipped.buildingId)
  const record = building?.individualPhotos?.find((p) => p.id === skipped.recordId)
  if (!building || !record) {
    fail(`skipped baseline record missing: ${key}`)
    continue
  }
  if (record.linkOnly !== true || record.adopted !== false || record.url !== null) {
    fail(`skipped record is not link-only in baseline: ${key}`)
  }
  if (record.targetConfidence !== 'confirmed') fail(`skipped record not confirmed: ${key}`)
  if (record.category !== skipped.category) fail(`skipped record category mismatch: ${key}`)
  if (record.title !== skipped.title) fail(`skipped record title mismatch: ${key}`)
  if (record.pageUrl !== skipped.pageUrl) fail(`skipped record pageUrl mismatch: ${key}`)
  if (record.originalUrl !== skipped.originalUrl) fail(`skipped record originalUrl mismatch: ${key}`)
  if (record.author !== skipped.originalAuthor) fail(`skipped record author mismatch: ${key}`)
  if (record.license !== skipped.originalLicense) fail(`skipped record license mismatch: ${key}`)
  if (record.attribution !== skipped.originalAttribution) fail(`skipped record attribution mismatch: ${key}`)
  if (skipped.reason !== 'PDF-only/no direct image URL') fail(`skipped reason unexpected: ${key}`)
}
if (!sameJson([...skippedKeys].sort(), ['B071|p13-B071-ind-01', 'B080|p13-B080-ind-02'])) {
  fail(`skipped records unexpected: ${[...skippedKeys].sort().join(',')}`)
}

// All baseline official_photo_link buildings must be covered by the manifest target set.
const isNonBuildingEntry = (entry) => entry.entityCategory === 'non_building_marker'
const photoModeOfEntry = (entry) => {
  if (isNonBuildingEntry(entry)) return 'non_building'
  if (entry.photo.url && entry.individualPhotos.some((p) => p.adopted && p.url === entry.photo.url)) return 'local_image'
  if (entry.photo.url && entry.groupPhotos.some((p) => p.adopted && p.url === entry.photo.url)) return 'group_local_image'
  if (entry.individualPhotos.some((p) => p.targetConfidence !== 'provisional')) return 'official_photo_link'
  if (entry.groupPhotos.some((p) => p.targetConfidence !== 'provisional')) return 'group_photo_link'
  return 'no_photo'
}
if (baseline) {
  const baselineOfficialLinkIds = baseline.buildings
    .filter((entry) => photoModeOfEntry(entry) === 'official_photo_link')
    .map((entry) => entry.buildingId)
    .sort()
  if (!sameJson(baselineOfficialLinkIds, targetBuildingIds)) {
    fail(`target buildings do not equal baseline official_photo_link buildings`)
  }
}

// Disk image set: exactly 21 pre-existing + manifest files, no extras.
const webpFilesOnDisk = fs
  .readdirSync(IMAGE_DIR, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.webp'))
  .map((entry) => entry.name)
  .sort()
const expectedDiskFiles = [...PREEXISTING_LOCAL_FILES, ...manifestFiles].sort()
if (!sameJson(webpFilesOnDisk, expectedDiskFiles)) {
  const missing = expectedDiskFiles.filter((f) => !webpFilesOnDisk.includes(f))
  const extra = webpFilesOnDisk.filter((f) => !expectedDiskFiles.includes(f))
  fail(`local WebP file set mismatch: missing=[${missing.join(',')}] extra=[${extra.join(',')}]`)
}
for (const file of PREEXISTING_LOCAL_FILES) {
  if (!fs.existsSync(path.join(IMAGE_DIR, file))) fail(`pre-existing local file missing: ${file}`)
}
const officialOnDisk = webpFilesOnDisk.filter((f) => f.startsWith('official-'))
if (!sameJson(officialOnDisk, [...manifestFiles].sort())) fail('official-*.webp files on disk do not match manifest')

// ===== 4. Phase 19 マスター生成 =====
const master = clone(baseline)
const byId = new Map(master.buildings.map((entry) => [entry.buildingId, entry]))
const targetRecordLookup = new Map() // `${bid}|${id}` -> photo
for (const photo of manifestPhotos) targetRecordLookup.set(`${photo.buildingId}|${photo.recordId}`, photo)

function buildAdoptedRecord(baseRecord, photo) {
  const segments = [baseRecord.notes?.trim(), PERMISSION_NOTE, photo.notes?.trim()]
  if (photo.derivation) segments.push(`抽出: ${photo.derivation}`)
  return {
    ...baseRecord,
    url: photo.path,
    license: photo.license,
    licenseUrl: null,
    attribution: photo.attribution,
    checkedAt: PHASE19_DATE,
    adopted: true,
    rehosted: true,
    linkOnly: false,
    targetBuildingId: baseRecord.targetBuildingId ?? photo.buildingId,
    permissionStatus: photo.permissionStatus,
    notes: segments.filter(Boolean).join(' '),
  }
}

function reliabilityOf(sourceUrl) {
  try {
    const host = new URL(sourceUrl).hostname
    return host === 'keio.ac.jp' || host.endsWith('.keio.ac.jp') ? 'primary' : 'secondary'
  } catch {
    return 'secondary'
  }
}

for (const buildingId of targetBuildingIds) {
  const entry = byId.get(buildingId)
  const baseEntry = baselineById.get(buildingId)
  const photoMap = targetRecordMap.get(buildingId)
  for (let i = 0; i < entry.individualPhotos.length; i += 1) {
    const baseRecord = baseEntry.individualPhotos[i]
    const photo = photoMap.get(baseRecord.id)
    if (!photo) continue
    entry.individualPhotos[i] = buildAdoptedRecord(baseRecord, photo)
  }
  const adoptedRecords = entry.individualPhotos.filter((p) => p.adopted && p.url)
  if (adoptedRecords.length !== photoMap.size) {
    fail(`adopted individual record count mismatch for ${buildingId}: ${adoptedRecords.length} vs ${photoMap.size}`)
  }
  const first = adoptedRecords[0]
  const license = first.license
  entry.photo = {
    url: first.url,
    status: PHOTO_STATUS_AUTHORIZED,
    sourceUrl: first.sourceUrl ?? first.pageUrl ?? null,
    checkedAt: PHASE19_DATE,
    category: first.category,
    license,
    author: first.author,
    attribution: first.attribution,
    adoptedCount: adoptedRecords.length,
    officialPagePhotoUrl: baseEntry.photo.officialPagePhotoUrl ?? null,
  }
  entry.imageLicense = license
  entry.imageAuthor = first.author
  entry.imageAttribution = first.attribution
  entry.panelData.individualPhotoCount = adoptedRecords.length

  const sourceName = `${PHASE19_SOURCE_NAME_PREFIX}${entry.displayName}`
  const sourceUrl = first.sourceUrl ?? first.pageUrl
  if (!sourceUrl) fail(`source URL missing for phase19 source record: ${buildingId}`)
  if (entry.sources.some((s) => s.name === sourceName)) fail(`phase19 source name already exists: ${buildingId}`)
  if (entry.sourceRecords.some((s) => s.key === `phase19-photo-${buildingId}` || s.name === sourceName)) {
    fail(`phase19 sourceRecord already exists: ${buildingId}`)
  }
  entry.sources.push({
    name: sourceName,
    url: sourceUrl,
    checkedAt: PHASE19_DATE,
    usedFor: PHASE19_SOURCE_USED_FOR,
  })
  entry.sourceRecords.push({
    key: `phase19-photo-${buildingId}`,
    name: sourceName,
    url: sourceUrl,
    checkedAt: PHASE19_DATE,
    usedFor: PHASE19_SOURCE_USED_FOR,
    reliability: reliabilityOf(sourceUrl),
  })
}

// ===== 5. Photo mode / counts 再計算 =====
const PHOTO_MODES = ['local_image', 'group_local_image', 'official_photo_link', 'group_photo_link', 'no_photo', 'non_building']
const actualBuildings = master.buildings.filter((entry) => !isNonBuildingEntry(entry))
const photoModeCounts = Object.fromEntries(PHOTO_MODES.map((mode) => [mode, 0]))
for (const entry of master.buildings) {
  const mode = photoModeOfEntry(entry)
  photoModeCounts[mode] = (photoModeCounts[mode] ?? 0) + 1
}
const adoptedEntryPhotos = master.buildings.flatMap((entry) =>
  [...entry.individualPhotos, ...entry.groupPhotos].filter((p) => p.adopted),
)
const campusPhotos = master.meta.campusPhotos ?? []
const allEntryPhotos = master.buildings.flatMap((entry) => [...entry.individualPhotos, ...entry.groupPhotos])
const adoptedUrls = new Set([
  ...campusPhotos.filter((p) => p.adopted).map((p) => p.url),
  ...adoptedEntryPhotos.map((p) => p.url),
])
const individualLocalUrls = new Set(
  master.buildings.flatMap((entry) =>
    entry.individualPhotos.filter((p) => p.adopted && p.url).map((p) => p.url),
  ),
)
const groupLocalUrls = new Set(
  master.buildings.flatMap((entry) => entry.groupPhotos.filter((p) => p.adopted && p.url).map((p) => p.url)),
)
const campusLocalUrls = new Set(campusPhotos.filter((p) => p.adopted && p.url).map((p) => p.url))
const localWebpFiles = webpFilesOnDisk
const officialLinkPhotos = allEntryPhotos.filter((p) => p.linkOnly && !p.adopted)
const isOfficialPage = (p) =>
  p.linkOnly === true &&
  p.adopted === false &&
  typeof p.pageUrl === 'string' &&
  /^https:\/\//.test(p.pageUrl) &&
  !p.pageUrl.includes('commons.wikimedia.org')
const isCommonsPage = (p) => typeof p.pageUrl === 'string' && p.pageUrl.includes('commons.wikimedia.org')
const count = (fn) => actualBuildings.filter(fn).length

const photoCounts = {
  photosAdded: 0,
  licensedPhotosAdopted: 0,
  newAdoptedPhotoRecords: manifestPhotos.length,
  newOfficialLinkRecords: 0,
  adoptedUniqueImagesTotal: adoptedUrls.size,
  adoptedPhotoRecords: adoptedEntryPhotos.length + campusPhotos.filter((p) => p.adopted).length,
  localImageFiles: localWebpFiles.length,
  buildingsWithIndividualLocalPhoto: count((entry) => entry.individualPhotos.some((p) => p.adopted)),
  buildingsWithGroupLocalPhoto: count((entry) => entry.groupPhotos.some((p) => p.adopted)),
  buildingsWithLocalPhoto: count((entry) => [...entry.individualPhotos, ...entry.groupPhotos].some((p) => p.adopted)),
  buildingsWithOfficialPhotoLink: count(
    (entry) => entry.individualPhotos.some(isOfficialPage) || entry.groupPhotos.some(isOfficialPage),
  ),
  buildingsWithCommonsPhotoPage: count(
    (entry) => entry.individualPhotos.some(isCommonsPage) || entry.groupPhotos.some(isCommonsPage),
  ),
  buildingsWithAnyPhotoPage: count((entry) => Boolean(entry.officialPhotoPageUrl)),
  buildingsWithIndividualPhotoOrLink: count((entry) => entry.individualPhotos.length > 0),
  buildingsWithGroupPhotoOnly: count((entry) => entry.individualPhotos.length === 0 && entry.groupPhotos.length > 0),
  buildingsWithAnyPhotoRecord: count((entry) => entry.individualPhotos.length > 0 || entry.groupPhotos.length > 0),
  buildingsWithoutPhoto: count(
    (entry) => !isNonBuildingEntry(entry) && entry.individualPhotos.length === 0 && entry.groupPhotos.length === 0,
  ),
  nonBuildingPhotoExcluded: master.buildings.filter(isNonBuildingEntry).length,
  buildingsWithoutPhotoIncludingNonBuilding: master.buildings.filter(
    (entry) => entry.individualPhotos.length === 0 && entry.groupPhotos.length === 0,
  ).length,
  officialPhotoLinkCount: officialLinkPhotos.length,
  officialPhotoRecordCount: allEntryPhotos.filter((p) => !p.adopted).length,
}

const EXPECTED_PHOTO_COUNTS = {
  adoptedUniqueImagesTotal: 52,
  adoptedPhotoRecords: 78,
  localImageFiles: 52,
  buildingsWithIndividualLocalPhoto: 28,
  buildingsWithGroupLocalPhoto: 15,
  buildingsWithLocalPhoto: 43,
  buildingsWithOfficialPhotoLink: 43,
  buildingsWithCommonsPhotoPage: 2,
  buildingsWithAnyPhotoPage: 54,
  buildingsWithIndividualPhotoOrLink: 35,
  buildingsWithGroupPhotoOnly: 19,
  buildingsWithAnyPhotoRecord: 54,
  buildingsWithoutPhoto: 19,
  nonBuildingPhotoExcluded: 7,
  buildingsWithoutPhotoIncludingNonBuilding: 26,
  officialPhotoLinkCount: 146,
  officialPhotoRecordCount: 146,
}
const EXPECTED_PHOTO_MODE_COUNTS = {
  local_image: 28,
  group_local_image: 15,
  official_photo_link: 0,
  group_photo_link: 11,
  no_photo: 19,
  non_building: 7,
}

const meta = master.meta
meta.phase = 'Phase 19'
meta.version = '9.0'
meta.generatedAt = PHASE19_DATE
meta.auditDate = PHASE19_DATE
meta.productionMapModified = false
const counts = clone(baseline.meta.counts)
Object.assign(counts, photoCounts, { photoModeCounts })
meta.counts = counts
meta.photoSummary = {
  ...photoCounts,
  photoModeCounts,
}
const skippedRecordsSummary = manifestSkipped.map((s) => ({
  buildingId: s.buildingId,
  buildingName: s.buildingName,
  recordId: s.recordId,
  category: s.category,
  title: s.title,
  pageUrl: s.pageUrl,
  originalUrl: s.originalUrl,
  reason: s.reason,
}))
meta.phase19Summary = {
  auditDate: PHASE19_DATE,
  sourceMasterPhase16Sha256: EXPECTED_BASELINE_SHA,
  task1SourcesPath: 'scripts/phase19/phase19-official-photo-sources.json',
  task1SourcesSha256: EXPECTED_MANIFEST_SHA,
  sourceMapSha256: EXPECTED_MAP_SHA,
  gsiMapSha256: EXPECTED_GSI_MAP_SHA,
  productionMapModified: false,
  permissionDeclaration: PERMISSION_DECLARATION,
  permissionStatus: PERMISSION_STATUS,
  permissionVerification: PERMISSION_VERIFICATION,
  license: PERMISSION_LICENSE,
  policy: manifest.meta.policy,
  authorizedBuildingsAdopted: [...targetBuildingIds],
  authorizedImageFiles: manifestPhotos.length,
  authorizedAdoptedEntryRecords: manifestPhotos.length,
  skippedRecords: skippedRecordsSummary,
  b076Extraction: clone(manifest.extraction.B076),
  localImageFilesTotal: photoCounts.localImageFiles,
  localIndividualImageFiles: individualLocalUrls.size,
  buildingsWithLocalIndividualPhoto: photoCounts.buildingsWithIndividualLocalPhoto,
  buildingsWithGroupLocalPhoto: photoCounts.buildingsWithGroupLocalPhoto,
  buildingsWithAnyLocalPhoto: photoCounts.buildingsWithLocalPhoto,
  buildingsWithoutLocalIndividualPhoto: actualBuildings.length - photoCounts.buildingsWithIndividualLocalPhoto,
  buildingsWithoutAnyLocalPhoto: actualBuildings.length - photoCounts.buildingsWithLocalPhoto,
  nonBuildingMarkers: photoCounts.nonBuildingPhotoExcluded,
  buildingsWithoutPhoto: photoCounts.buildingsWithoutPhoto,
  adoptedPhotoRecords: photoCounts.adoptedPhotoRecords,
  adoptedUniqueImagesTotal: photoCounts.adoptedUniqueImagesTotal,
  officialPhotoLinkCount: photoCounts.officialPhotoLinkCount,
  existingLocalImagesRetained: PREEXISTING_LOCAL_FILES.length,
  photoModeCounts: clone(photoModeCounts),
}

// ===== 6. Phase 19 検証 =====
// 6-a: 件数・順序・ID・facilities 不変
if (master.buildings.length !== 80) fail(`master buildings length is not 80: ${master.buildings.length}`)
if (!sameJson(master.buildings.map((e) => e.buildingId), baseline.buildings.map((e) => e.buildingId))) {
  fail('master building order changed from baseline')
}
if (!sameJson(master.facilities, baseline.facilities)) fail('facilities changed from baseline')

// 6-b: 基準エントリとの差分（対象20棟以外は完全一致）
const ALLOWED_MODIFIED_KEYS = new Set([
  'photo',
  'individualPhotos',
  'imageLicense',
  'imageAuthor',
  'imageAttribution',
  'sources',
  'sourceRecords',
  'panelData',
])
for (const baseEntry of baseline.buildings) {
  const entry = byId.get(baseEntry.buildingId)
  if (!entry) {
    fail(`master missing baseline entry: ${baseEntry.buildingId}`)
    continue
  }
  if (!targetBuildingIds.includes(baseEntry.buildingId)) {
    if (!sameJson(entry, baseEntry)) fail(`non-target entry changed: ${baseEntry.buildingId}`)
    if (JSON.stringify(entry).includes('"permissionStatus"')) fail(`non-target entry has permissionStatus: ${baseEntry.buildingId}`)
    continue
  }
  for (const key of new Set([...Object.keys(baseEntry), ...Object.keys(entry)])) {
    if (ALLOWED_MODIFIED_KEYS.has(key)) continue
    if (!sameJson(entry[key], baseEntry[key])) {
      fail(`unexpected field changed for ${baseEntry.buildingId}: ${key}`)
    }
  }
  // groupPhotos unchanged
  if (!sameJson(entry.groupPhotos, baseEntry.groupPhotos)) {
    fail(`groupPhotos changed for ${baseEntry.buildingId}`)
  }
  // individualPhotos: converted targets exact; all other records unchanged.
  if (entry.individualPhotos.length !== baseEntry.individualPhotos.length) {
    fail(`individualPhotos length changed for ${baseEntry.buildingId}`)
  }
  for (let i = 0; i < baseEntry.individualPhotos.length; i += 1) {
    const baseRecord = baseEntry.individualPhotos[i]
    const current = entry.individualPhotos[i]
    const photo = targetRecordLookup.get(`${baseEntry.buildingId}|${baseRecord.id}`)
    if (photo) {
      const expected = buildAdoptedRecord(baseRecord, photo)
      if (!sameJson(current, expected)) fail(`converted record mismatch: ${baseEntry.buildingId}/${baseRecord.id}`)
    } else if (!sameJson(current, baseRecord)) {
      fail(`non-target individual record changed for ${baseEntry.buildingId}/${baseRecord.id}`)
    }
  }
  // panelData unchanged except individualPhotoCount
  const basePanel = clone(baseEntry.panelData)
  const curPanel = clone(entry.panelData)
  delete basePanel.individualPhotoCount
  delete curPanel.individualPhotoCount
  if (!sameJson(basePanel, curPanel)) fail(`panelData fields changed for ${baseEntry.buildingId}`)
  const adoptedCount = entry.individualPhotos.filter((p) => p.adopted && p.url).length
  if (entry.panelData.individualPhotoCount !== adoptedCount) {
    fail(`panelData.individualPhotoCount mismatch for ${baseEntry.buildingId}`)
  }
  if (entry.photo.adoptedCount !== adoptedCount) fail(`photo.adoptedCount mismatch for ${baseEntry.buildingId}`)
  // sources/sourceRecords: baseline prefix preserved + one appended each
  if (entry.sources.length !== baseEntry.sources.length + 1) fail(`sources length mismatch for ${baseEntry.buildingId}`)
  if (!sameJson(entry.sources.slice(0, baseEntry.sources.length), baseEntry.sources)) {
    fail(`sources baseline entries changed for ${baseEntry.buildingId}`)
  }
  if (entry.sourceRecords.length !== baseEntry.sourceRecords.length + 1) {
    fail(`sourceRecords length mismatch for ${baseEntry.buildingId}`)
  }
  if (!sameJson(entry.sourceRecords.slice(0, baseEntry.sourceRecords.length), baseEntry.sourceRecords)) {
    fail(`sourceRecords baseline entries changed for ${baseEntry.buildingId}`)
  }
  const addedSource = entry.sources[baseEntry.sources.length]
  const addedRecord = entry.sourceRecords[baseEntry.sourceRecords.length]
  if (!addedSource || !addedRecord) continue
  if (addedRecord.key !== `phase19-photo-${baseEntry.buildingId}`) fail(`phase19 source key mismatch: ${baseEntry.buildingId}`)
  if (addedSource.name !== addedRecord.name || addedSource.url !== addedRecord.url) {
    fail(`phase19 source/sourceRecord mismatch: ${baseEntry.buildingId}`)
  }
  if (!String(addedSource.name).startsWith(PHASE19_SOURCE_NAME_PREFIX)) fail(`phase19 source name prefix mismatch: ${baseEntry.buildingId}`)
  if (addedSource.checkedAt !== PHASE19_DATE || addedRecord.checkedAt !== PHASE19_DATE) {
    fail(`phase19 source checkedAt mismatch: ${baseEntry.buildingId}`)
  }
  if (addedSource.usedFor !== PHASE19_SOURCE_USED_FOR || addedRecord.usedFor !== PHASE19_SOURCE_USED_FOR) {
    fail(`phase19 source usedFor mismatch: ${baseEntry.buildingId}`)
  }
  if (!['primary', 'secondary'].includes(addedRecord.reliability)) fail(`phase19 source reliability invalid: ${baseEntry.buildingId}`)
  // names consistency
  const sourceNames = [...new Set(entry.sources.map((s) => s.name))].sort()
  const recordNames = [...new Set(entry.sourceRecords.map((s) => s.name))].sort()
  if (!sameJson(sourceNames, recordNames)) fail(`sources/sourceRecords names mismatch for ${baseEntry.buildingId}`)
}

// 6-c: target records & building state validation
for (const [buildingId, records] of targetRecordMap) {
  const entry = byId.get(buildingId)
  const baseEntry = baselineById.get(buildingId)
  for (const [recordId, photo] of records) {
    const baseRecord = baseEntry.individualPhotos.find((p) => p.id === recordId)
    const record = entry.individualPhotos.find((p) => p.id === recordId)
    if (!record) {
      fail(`converted record missing: ${buildingId}/${recordId}`)
      continue
    }
    if (record.url !== photo.path) fail(`record url mismatch: ${buildingId}/${recordId}`)
    if (record.adopted !== true || record.rehosted !== true || record.linkOnly !== false) {
      fail(`record adoption flags invalid: ${buildingId}/${recordId}`)
    }
    if (record.license !== PERMISSION_LICENSE) fail(`record license mismatch: ${buildingId}/${recordId}`)
    if (record.licenseUrl !== null) fail(`record licenseUrl not null: ${buildingId}/${recordId}`)
    if (record.attribution !== photo.attribution) fail(`record attribution mismatch: ${buildingId}/${recordId}`)
    if (record.checkedAt !== PHASE19_DATE) fail(`record checkedAt mismatch: ${buildingId}/${recordId}`)
    if (record.permissionStatus !== PERMISSION_STATUS) fail(`record permissionStatus mismatch: ${buildingId}/${recordId}`)
    if (record.targetBuildingId !== buildingId) fail(`record targetBuildingId mismatch: ${buildingId}/${recordId}`)
    if (record.targetConfidence !== baseRecord.targetConfidence) fail(`record targetConfidence changed: ${buildingId}/${recordId}`)
    if (record.identificationConfidence !== baseRecord.identificationConfidence) {
      fail(`record identificationConfidence changed: ${buildingId}/${recordId}`)
    }
    for (const key of ['id', 'category', 'originalUrl', 'pageUrl', 'sourceUrl', 'title', 'author']) {
      if (!sameJson(record[key], baseRecord[key])) fail(`record ${key} changed: ${buildingId}/${recordId}`)
    }
    if (!String(record.notes).includes(PERMISSION_NOTE)) fail(`record notes missing permission note: ${buildingId}/${recordId}`)
    if (!String(record.notes).includes(photo.notes)) fail(`record notes missing manifest note: ${buildingId}/${recordId}`)
    if (photo.derivation && !String(record.notes).includes(photo.derivation)) {
      fail(`record notes missing derivation: ${buildingId}/${recordId}`)
    }
    for (const token of LINK_ONLY_FIELD_TOKENS) {
      for (const field of ['license', 'attribution', 'url']) {
        if (String(record[field] ?? '').includes(token)) {
          fail(`record active field has link-only wording (${field}:${token}): ${buildingId}/${recordId}`)
        }
      }
    }
    const file = record.url.replace(/^\/images\/sfc-buildings\//, '')
    if (!manifestFiles.includes(file) || !fs.existsSync(path.join(IMAGE_DIR, file))) {
      fail(`record local file missing: ${buildingId}/${recordId} ${record.url}`)
    }
  }
  const firstAdopted = entry.individualPhotos.find((p) => p.adopted && p.url)
  const adoptedCount = entry.individualPhotos.filter((p) => p.adopted && p.url).length
  if (!firstAdopted) {
    fail(`target building has no adopted record: ${buildingId}`)
    continue
  }
  if (!sameJson(entry.photo, {
    url: firstAdopted.url,
    status: PHOTO_STATUS_AUTHORIZED,
    sourceUrl: firstAdopted.sourceUrl ?? firstAdopted.pageUrl ?? null,
    checkedAt: PHASE19_DATE,
    category: firstAdopted.category,
    license: PERMISSION_LICENSE,
    author: firstAdopted.author,
    attribution: firstAdopted.attribution,
    adoptedCount,
    officialPagePhotoUrl: baseEntry.photo.officialPagePhotoUrl ?? null,
  })) fail(`photo summary mismatch: ${buildingId}`)
  if (entry.imageLicense !== PERMISSION_LICENSE) fail(`imageLicense mismatch: ${buildingId}`)
  if (entry.imageAuthor !== firstAdopted.author) fail(`imageAuthor mismatch: ${buildingId}`)
  if (entry.imageAttribution !== firstAdopted.attribution) fail(`imageAttribution mismatch: ${buildingId}`)
  if (entry.officialPhotoPageUrl !== baseEntry.officialPhotoPageUrl) fail(`officialPhotoPageUrl changed: ${buildingId}`)
  if (entry.photo.officialPagePhotoUrl !== baseEntry.photo.officialPagePhotoUrl) fail(`photo.officialPagePhotoUrl changed: ${buildingId}`)
  if (photoModeOfEntry(entry) !== 'local_image') fail(`target building mode is not local_image: ${buildingId}`)
  for (const token of LINK_ONLY_FIELD_TOKENS) {
    for (const field of ['status', 'license', 'attribution']) {
      if (String(entry.photo[field] ?? '').includes(token)) fail(`photo summary has link-only wording: ${buildingId} ${field}`)
    }
  }
}

// 6-d: skipped / provisional / group records untouched and not adopted
for (const skipped of manifestSkipped) {
  const baseRecord = baselineById.get(skipped.buildingId).individualPhotos.find((p) => p.id === skipped.recordId)
  const record = byId.get(skipped.buildingId).individualPhotos.find((p) => p.id === skipped.recordId)
  if (!sameJson(record, baseRecord)) fail(`skipped record changed: ${skipped.buildingId}/${skipped.recordId}`)
  if (!record || record.linkOnly !== true || record.adopted !== false || record.url !== null) {
    fail(`skipped record state invalid: ${skipped.buildingId}/${skipped.recordId}`)
  }
  if (Object.prototype.hasOwnProperty.call(record, 'permissionStatus')) {
    fail(`skipped record has permissionStatus: ${skipped.buildingId}/${skipped.recordId}`)
  }
}
for (const [buildingId, recordId] of [['B016', 'amenities-sfc-cafeteria'], ['B066', 'p13-B066-ind-01']]) {
  const baseRecord = baselineById.get(buildingId).individualPhotos.find((p) => p.id === recordId)
  const record = byId.get(buildingId).individualPhotos.find((p) => p.id === recordId)
  if (!sameJson(record, baseRecord)) fail(`provisional record changed: ${buildingId}/${recordId}`)
  if (!record || record.linkOnly !== true || record.adopted !== false || record.url !== null) {
    fail(`provisional record state invalid: ${buildingId}/${recordId}`)
  }
}
for (const entry of master.buildings) {
  for (const groupRecord of entry.groupPhotos) {
    const baseRecord = baselineById.get(entry.buildingId).groupPhotos.find((p) => p.id === groupRecord.id)
    if (!sameJson(groupRecord, baseRecord)) fail(`group record changed: ${entry.buildingId}/${groupRecord.id}`)
    if (Object.prototype.hasOwnProperty.call(groupRecord, 'permissionStatus')) {
      fail(`group record has permissionStatus: ${entry.buildingId}/${groupRecord.id}`)
    }
  }
}

// 6-e: adopted record permission accounting / active credit wording
const allAdoptedAuthorized = []
for (const entry of master.buildings) {
  for (const record of entry.individualPhotos) {
    if (record.adopted) {
      for (const field of ['license', 'attribution']) {
        for (const token of LINK_ONLY_FIELD_TOKENS) {
          if (String(record[field] ?? '').includes(token)) {
            fail(`adopted record active ${field} has forbidden token (${token}): ${entry.buildingId}/${record.id}`)
          }
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(record, 'permissionStatus')) {
      allAdoptedAuthorized.push(`${entry.buildingId}|${record.id}`)
      if (record.permissionStatus !== PERMISSION_STATUS) fail(`unexpected permissionStatus value: ${entry.buildingId}/${record.id}`)
      if (record.license !== PERMISSION_LICENSE) fail(`permission record license mismatch: ${entry.buildingId}/${record.id}`)
      if (record.adopted !== true || record.rehosted !== true || record.linkOnly !== false) {
        fail(`permission record adoption flags invalid: ${entry.buildingId}/${record.id}`)
      }
    } else if (record.adopted === true && record.license === PERMISSION_LICENSE) {
      fail(`adopted record missing permissionStatus: ${entry.buildingId}/${record.id}`)
    }
  }
  for (const record of entry.groupPhotos) {
    if (record.adopted) {
      for (const field of ['license', 'attribution']) {
        for (const token of LINK_ONLY_FIELD_TOKENS) {
          if (String(record[field] ?? '').includes(token)) {
            fail(`adopted group record active ${field} has forbidden token (${token}): ${entry.buildingId}/${record.id}`)
          }
        }
      }
    }
    if (record.adopted === true && record.license === PERMISSION_LICENSE) {
      fail(`group record has permission license: ${entry.buildingId}/${record.id}`)
    }
  }
  if (photoModeOfEntry(entry) === 'local_image' || photoModeOfEntry(entry) === 'group_local_image') {
    for (const field of ['attribution', 'license']) {
      for (const token of LINK_ONLY_FIELD_TOKENS) {
        if (String(entry.photo[field] ?? '').includes(token)) {
          fail(`local photo summary active ${field} has forbidden token (${token}): ${entry.buildingId}`)
        }
      }
    }
    for (const field of ['imageAttribution', 'imageLicense']) {
      for (const token of LINK_ONLY_FIELD_TOKENS) {
        if (String(entry[field] ?? '').includes(token)) {
          fail(`local image metadata active ${field} has forbidden token (${token}): ${entry.buildingId}`)
        }
      }
    }
  }
}
const expectedAuthorizedRecordKeys = manifestPhotos.map((p) => `${p.buildingId}|${p.recordId}`).sort()
if (!sameJson([...allAdoptedAuthorized].sort(), expectedAuthorizedRecordKeys)) {
  fail('permissionStatus record set does not equal manifest target records')
}

// 6-f: メタデータ差分・件数検証
const baselineMetaKeys = Object.keys(baseline.meta)
const expectedMetaKeys = [...baselineMetaKeys, 'phase19Summary']
if (!sameJson(Object.keys(meta), expectedMetaKeys)) fail(`meta keys mismatch: ${Object.keys(meta).join(',')}`)
if (meta.phase !== 'Phase 19' || meta.version !== '9.0') fail('meta phase/version update missing')
if (meta.generatedAt !== PHASE19_DATE || meta.auditDate !== PHASE19_DATE) fail('meta date update missing')
if (meta.productionMapModified !== false) fail('meta productionMapModified must be false')
for (const key of baselineMetaKeys) {
  if (['phase', 'version', 'generatedAt', 'auditDate', 'productionMapModified', 'counts', 'photoSummary'].includes(key)) continue
  if (!sameJson(meta[key], baseline.meta[key])) fail(`baseline meta field changed: ${key}`)
}
for (const [key, expected] of Object.entries(EXPECTED_PHOTO_COUNTS)) {
  if (photoCounts[key] !== expected) fail(`photo count ${key} expected ${expected}, got ${photoCounts[key]}`)
  if (meta.counts[key] !== expected) fail(`meta.counts.${key} expected ${expected}, got ${meta.counts[key]}`)
  if (meta.photoSummary[key] !== expected) fail(`meta.photoSummary.${key} expected ${expected}, got ${meta.photoSummary[key]}`)
}
if (counts.confirmed !== 51 || counts.provisional !== 22 || counts.unconfirmed !== 7 || counts.buildingsTotal !== 80) {
  fail('structural confirmation counts changed')
}
if (counts.labelsAssigned !== 80 || counts.panelsEnabled !== 80 || counts.positions !== 80 || counts.uniqueDisplayNames !== 80) {
  fail('structural label counts changed')
}
if (counts.nonBuildingMarkers !== 7 || counts.confirmedNewInPhase11 !== 36) fail('structural counts changed')
if (!sameStringMap(photoModeCounts, EXPECTED_PHOTO_MODE_COUNTS)) {
  fail(`photoModeCounts mismatch: ${JSON.stringify(photoModeCounts)}`)
}
if (!sameStringMap(meta.counts.photoModeCounts, EXPECTED_PHOTO_MODE_COUNTS)) fail('meta.counts.photoModeCounts mismatch')
if (!sameStringMap(meta.photoSummary.photoModeCounts, EXPECTED_PHOTO_MODE_COUNTS)) fail('meta.photoSummary.photoModeCounts mismatch')
if (!sameJson(meta.phase19Summary.authorizedBuildingsAdopted, targetBuildingIds)) fail('phase19 summary buildings mismatch')
if (meta.phase19Summary.authorizedImageFiles !== manifestPhotos.length) fail('phase19 summary image count mismatch')
if (meta.phase19Summary.skippedRecords.length !== manifestSkipped.length) fail('phase19 summary skipped count mismatch')
if (meta.phase19Summary.localImageFilesTotal !== 52) fail('phase19 summary localImageFilesTotal mismatch')
if (meta.phase19Summary.localIndividualImageFiles !== 47) fail('phase19 summary localIndividualImageFiles mismatch')
if (meta.phase19Summary.buildingsWithLocalIndividualPhoto !== 28) fail('phase19 summary buildingsWithLocalIndividualPhoto mismatch')
if (meta.phase19Summary.buildingsWithAnyLocalPhoto !== 43) fail('phase19 summary buildingsWithAnyLocalPhoto mismatch')
if (meta.phase19Summary.buildingsWithoutLocalIndividualPhoto !== 45) fail('phase19 summary buildingsWithoutLocalIndividualPhoto mismatch')
if (meta.phase19Summary.b076Extraction?.extracted !== true) fail('phase19 summary b076Extraction mismatch')
if (individualLocalUrls.size !== 47) fail(`individual local URL count expected 47, got ${individualLocalUrls.size}`)
if (groupLocalUrls.size !== 3) fail(`group local URL count expected 3, got ${groupLocalUrls.size}`)
if (campusLocalUrls.size !== 2) fail(`campus local URL count expected 2, got ${campusLocalUrls.size}`)
if (adoptedUrls.size !== 52) fail(`unique adopted local URLs expected 52, got ${adoptedUrls.size}`)

// 6-g: local file references exist and match disk; no stale/overflow files
const referencedLocalFiles = new Set()
for (const record of [...allEntryPhotos, ...campusPhotos]) {
  if (typeof record.url !== 'string') continue
  if (!record.url.startsWith('/images/sfc-buildings/')) fail(`unexpected local image URL: ${record.url}`)
  const file = record.url.replace('/images/sfc-buildings/', '')
  referencedLocalFiles.add(file)
  if (!localWebpFiles.includes(file)) fail(`referenced local image missing on disk: ${record.url}`)
}
if (!sameJson([...referencedLocalFiles].sort(), localWebpFiles)) {
  fail('referenced local image set does not equal disk WebP set')
}
for (const [buildingId, records] of targetRecordMap) {
  for (const photo of records.values()) {
    if (!referencedLocalFiles.has(photo.file)) fail(`target file not referenced in master: ${buildingId}/${photo.file}`)
  }
}
const masterText = textJson(master)
for (const token of FORBIDDEN_OUTPUT_TOKENS) {
  if (masterText.includes(token)) fail(`master contains forbidden token: ${token}`)
}

// 6-h: カタログ生成・検証
const catalog = {
  meta: {
    phase: 'Phase 19',
    generatedAt: PHASE19_DATE,
    auditDate: PHASE19_DATE,
    sourceMasterPath: 'src/lib/sfcBuildingMaster.json',
    sourceMasterSha256: sha256(Buffer.from(masterText, 'utf8')),
    sourceMasterPhase16Sha256: EXPECTED_BASELINE_SHA,
    task1SourcesPath: 'scripts/phase19/phase19-official-photo-sources.json',
    task1SourcesSha256: EXPECTED_MANIFEST_SHA,
    counts: clone(meta.counts),
    campusPhotos: clone(meta.campusPhotos),
    photoPolicy: clone(meta.photoPolicy),
    photoSummary: clone(meta.photoSummary),
    phase14Summary: clone(meta.phase14Summary),
    phase16Summary: clone(meta.phase16Summary),
    phase19Summary: clone(meta.phase19Summary),
    permissionSummary: {
      permissionDeclaration: PERMISSION_DECLARATION,
      permissionStatus: PERMISSION_STATUS,
      permissionVerification: PERMISSION_VERIFICATION,
      license: PERMISSION_LICENSE,
      authorizedBuildings: [...targetBuildingIds],
      authorizedImageFiles: manifestPhotos.length,
      skippedRecords: manifestSkipped.length,
      note: '権利者許可はユーザー申告（2026-12-23）に基づき、独立検証は行っていない。CCライセンス等は主張しない。',
    },
    note:
      '写真カタログはPhase19マスター（building-master-phase19.json / src/lib/sfcBuildingMaster.jsonと同一内容）の写真レコードから生成した。AI生成画像・手続き型画像は含まない。',
  },
  buildings: master.buildings.map((entry) => {
    const records = [...entry.individualPhotos, ...entry.groupPhotos]
    const linkRecords = records.filter((p) => p.linkOnly)
    return {
      buildingId: entry.buildingId,
      displayName: entry.displayName,
      confirmationStatus: entry.confirmationStatus,
      entityCategory: entry.entityCategory,
      facilityGroupId: entry.facilityGroupId,
      nonBuildingMarker: isNonBuildingEntry(entry),
      photoMode: photoModeOfEntry(entry),
      photo: clone(entry.photo),
      individualPhotoCount: entry.individualPhotos.length,
      adoptedIndividualPhotoCount: entry.individualPhotos.filter((p) => p.adopted && p.url).length,
      groupPhotoCount: entry.groupPhotos.length,
      adoptedLocalRecords: records.filter((p) => p.adopted).length,
      officialLinkOnlyRecords: linkRecords.length,
      confirmedIndividualRecords: entry.individualPhotos.filter((p) => p.targetConfidence !== 'provisional').length,
      confirmedGroupRecords: entry.groupPhotos.filter((p) => p.targetConfidence !== 'provisional').length,
      localPhotos: records
        .filter((p) => p.adopted && p.url)
        .map((p) => ({
          id: p.id,
          url: p.url,
          title: p.title,
          category: p.category,
          scope: entry.individualPhotos.includes(p) ? 'individual' : 'group',
          author: p.author,
          license: p.license,
          attribution: p.attribution,
          sourceUrl: p.sourceUrl,
          pageUrl: p.pageUrl,
          originalUrl: p.originalUrl,
          permissionStatus: p.permissionStatus ?? null,
        })),
      photoLinks: linkRecords
        .filter((p) => p.targetConfidence !== 'provisional')
        .map((p) => ({
          id: p.id,
          title: p.title,
          category: p.category,
          scope: entry.individualPhotos.includes(p) ? 'individual' : 'group',
          pageUrl: p.pageUrl,
          sourceUrl: p.sourceUrl,
          originalUrl: p.originalUrl,
          license: p.license,
          targetConfidence: p.targetConfidence,
        })),
      locals: {
        individual: entry.individualPhotos.filter((p) => p.adopted && p.url).map((p) => p.url),
        group: entry.groupPhotos.filter((p) => p.adopted && p.url).map((p) => p.url),
      },
      groups: entry.groupPhotos.map((p) => ({
        id: p.id,
        category: p.category,
        title: p.title,
        url: p.url,
        adopted: p.adopted,
        linkOnly: p.linkOnly,
      })),
      links: linkRecords.map((p) => ({
        id: p.id,
        scope: entry.individualPhotos.includes(p) ? 'individual' : 'group',
        pageUrl: p.pageUrl,
        title: p.title,
      })),
    }
  }),
}
if (catalog.buildings.length !== 80) fail(`catalog buildings length is not 80: ${catalog.buildings.length}`)
const catalogModeTally = Object.fromEntries(PHOTO_MODES.map((mode) => [mode, 0]))
for (const row of catalog.buildings) catalogModeTally[row.photoMode] = (catalogModeTally[row.photoMode] ?? 0) + 1
if (!sameStringMap(catalogModeTally, EXPECTED_PHOTO_MODE_COUNTS)) {
  fail(`catalog photoMode tally mismatch: ${JSON.stringify(catalogModeTally)}`)
}
const catalogAuthorizedRows = catalog.buildings.filter((row) =>
  row.localPhotos.some((p) => p.permissionStatus === PERMISSION_STATUS),
)
if (catalogAuthorizedRows.length !== 20) fail(`catalog authorized building rows expected 20, got ${catalogAuthorizedRows.length}`)
const catalogAuthorizedPhotos = catalog.buildings.flatMap((row) =>
  row.localPhotos.filter((p) => p.permissionStatus === PERMISSION_STATUS),
)
if (catalogAuthorizedPhotos.length !== 31) {
  fail(`catalog authorized local photos expected 31, got ${catalogAuthorizedPhotos.length}`)
}
for (const photo of catalogAuthorizedPhotos) {
  if (photo.license !== PERMISSION_LICENSE) fail(`catalog authorized photo license mismatch: ${photo.id}`)
  if (!photo.url.startsWith('/images/sfc-buildings/official-')) fail(`catalog authorized photo url unexpected: ${photo.id}`)
}
for (const skipped of manifestSkipped) {
  const row = catalog.buildings.find((r) => r.buildingId === skipped.buildingId)
  if (!row?.photoLinks.some((l) => l.id === skipped.recordId)) {
    fail(`catalog missing skipped link record: ${skipped.buildingId}/${skipped.recordId}`)
  }
  if (row?.localPhotos.some((p) => p.title === skipped.title && p.url?.includes(skipped.buildingId))) {
    fail(`catalog skipped record appears adopted: ${skipped.buildingId}/${skipped.recordId}`)
  }
}
const catalogText = textJson(catalog)
for (const token of FORBIDDEN_OUTPUT_TOKENS) {
  if (catalogText.includes(token)) fail(`catalog contains forbidden token: ${token}`)
}
if (!catalogText.includes(PERMISSION_STATUS) || !catalogText.includes(PERMISSION_VERIFICATION)) {
  fail('catalog missing permission fields')
}

// ATTRIBUTION.md validation (edited manually before generator run).
if (!fs.existsSync(ATTRIBUTION_PATH)) fail('ATTRIBUTION.md missing')
const attributionText = fs.existsSync(ATTRIBUTION_PATH) ? fs.readFileSync(ATTRIBUTION_PATH, 'utf8') : ''
for (const token of FORBIDDEN_OUTPUT_TOKENS) {
  if (attributionText.includes(token)) fail(`ATTRIBUTION.md contains forbidden token: ${token}`)
}
for (const file of localWebpFiles) {
  if (!attributionText.includes(`\`${file}\``)) fail(`ATTRIBUTION.md missing file row: ${file}`)
}
const requiredAttributionSnippets = [
  'Phase 19',
  '52点',
  '47点',
  '31点',
  '21点',
  '16点',
  PERMISSION_DECLARATION,
  PERMISSION_STATUS,
  PERMISSION_VERIFICATION,
  PERMISSION_LICENSE,
  PHASE19_DATE,
  'p13-B071-ind-01',
  'p13-B080-ind-02',
  '抽出',
  'artlet64.pdf',
]
for (const snippet of requiredAttributionSnippets) {
  if (!attributionText.includes(snippet)) fail(`ATTRIBUTION.md missing required snippet: ${snippet}`)
}
for (const photo of manifestPhotos) {
  if (!attributionText.includes(photo.title)) fail(`ATTRIBUTION.md missing photo title: ${photo.file}`)
  if (!attributionText.includes(photo.originalAuthor)) fail(`ATTRIBUTION.md missing photo author: ${photo.file}`)
  if (!attributionText.includes(photo.sourcePageUrl)) fail(`ATTRIBUTION.md missing source page URL: ${photo.file}`)
}

if (errors.length > 0) {
  console.error(`Phase 19 master generation failed with ${errors.length} error(s)`)
  process.exit(1)
}

// ===== 7. 出力（マスター・基準コピー・カタログ） =====
const masterSha = sha256(Buffer.from(masterText, 'utf8'))
const catalogSha = sha256(Buffer.from(catalogText, 'utf8'))
if (needWriteBaselineCopy) {
  if (sha256(baselineBuf) !== EXPECTED_BASELINE_SHA) fail('baseline copy write SHA mismatch')
  fs.writeFileSync(BASELINE_COPY_PATH, baselineBuf)
}
fs.writeFileSync(path.join(RUN_DIR, 'building-master-phase19.json'), masterText)
fs.writeFileSync(path.join(RUN_DIR, 'building-photo-catalog-phase19.json'), catalogText)
fs.writeFileSync(MASTER_PATH, masterText)

// 書き込み後の不変性再確認（地図ファイル・基準コピー・画像は書き換えない）
if (sha256(fs.readFileSync(MAP_PATH)) !== EXPECTED_MAP_SHA) fail('source map SHA changed during run')
if (sha256(fs.readFileSync(GSI_MAP_PATH)) !== EXPECTED_GSI_MAP_SHA) fail('GSI map SHA changed during run')
if (sha256(fs.readFileSync(BASELINE_COPY_PATH)) !== EXPECTED_BASELINE_SHA) fail('baseline copy SHA changed')
if (sha256(fs.readFileSync(MASTER_PATH)) !== masterSha) fail('written master SHA mismatch')
if (sha256(fs.readFileSync(path.join(RUN_DIR, 'building-master-phase19.json'))) !== masterSha) fail('run dir master SHA mismatch')
if (sha256(fs.readFileSync(path.join(RUN_DIR, 'building-photo-catalog-phase19.json'))) !== catalogSha) {
  fail('written catalog SHA mismatch')
}
const postWebpFiles = fs
  .readdirSync(IMAGE_DIR, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.webp'))
  .map((entry) => entry.name)
  .sort()
if (!sameJson(postWebpFiles, expectedDiskFiles)) fail('local WebP file set changed during run')
for (const photo of manifestPhotos) {
  const buf = fs.readFileSync(path.join(IMAGE_DIR, photo.file))
  if (sha256(buf) !== photo.sha256) fail(`photo file changed during run: ${photo.file}`)
}
if (errors.length > 0) {
  console.error(`Phase 19 post-write verification failed with ${errors.length} error(s)`)
  process.exit(1)
}

console.log(
  JSON.stringify(
    {
      ok: true,
      baselineSource,
      baselineCopy: BASELINE_COPY_PATH,
      masterPath: 'src/lib/sfcBuildingMaster.json',
      masterSha256: masterSha,
      catalogPath: path.join(RUN_DIR, 'building-photo-catalog-phase19.json'),
      catalogSha256: catalogSha,
      counts: {
        buildingsTotal: master.buildings.length,
        localImageFiles: localWebpFiles.length,
        localIndividualImageFiles: individualLocalUrls.size,
        buildingsWithIndividualLocalPhoto: photoCounts.buildingsWithIndividualLocalPhoto,
        buildingsWithGroupLocalPhoto: photoCounts.buildingsWithGroupLocalPhoto,
        buildingsWithLocalPhoto: photoCounts.buildingsWithLocalPhoto,
        adoptedUniqueImagesTotal: photoCounts.adoptedUniqueImagesTotal,
        adoptedPhotoRecords: photoCounts.adoptedPhotoRecords,
        buildingsWithOfficialPhotoLink: photoCounts.buildingsWithOfficialPhotoLink,
        officialPhotoLinkCount: photoCounts.officialPhotoLinkCount,
        photoModeCounts,
      },
      authorizedBuildingsAdopted: targetBuildingIds,
      authorizedImageFiles: manifestPhotos.length,
      skippedRecords: skippedRecordsSummary.map((s) => `${s.buildingId}|${s.recordId}`),
      runDir: RUN_DIR,
    },
    null,
    2,
  ),
)
