// SFC 2.5Dマップ上部のキャンパス写真ギャラリー用データ。
// 12枚は設計書 `docs/superpowers/specs/2026-12-30-sfc-campus-gallery-design.md` の順序・タイトルに一致。
// 画像実体は `public/images/sfc-campus/` に生成し、`MANIFEST.md` に元ファイルと寸法を記録している。

export const SFC_CAMPUS_GALLERY_INTERVAL_MS = 6000
export const SFC_CAMPUS_GALLERY_TRANSITION_MS = 650

export type SfcCampusPhoto = {
  id: string
  src: string
  srcSet: string
  width: number
  height: number
  title: string
  alt: string
  objectPosition?: string
}

/**
 * GitHub Pages のサブパス配信（`<repo>/`、Vite base `./`）でも画像が404にならないよう、
 * `public/images/sfc-campus/` 配下のファイル名を配信ベース（`import.meta.env.BASE_URL`）相対URLへ解決する。
 * 例: `'./'` → `'./images/sfc-campus/...'`、`'/'` → `'/images/sfc-campus/...'`。
 * 末尾スラッシュのないベース（`'/schedule-app'`）も補正する。
 */
export function resolveGalleryImageUrl(
  fileName: string,
  baseUrl: string | undefined = import.meta.env.BASE_URL,
): string {
  const base = baseUrl && baseUrl.length > 0 ? baseUrl : '/'
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  return `${normalizedBase}images/sfc-campus/${fileName.replace(/^\/+/, '')}`
}

function galleryImageUrl(fileName: string): string {
  return resolveGalleryImageUrl(fileName, import.meta.env.BASE_URL)
}

export const SFC_CAMPUS_GALLERY: readonly SfcCampusPhoto[] = [
  {
    id: '01-kamoike-circular-building',
    src: galleryImageUrl('01-kamoike-circular-building-large.webp'),
    srcSet: `${galleryImageUrl('01-kamoike-circular-building-640.webp')} 640w, ${galleryImageUrl('01-kamoike-circular-building-large.webp')} 1280w`,
    width: 1280,
    height: 669,
    title: '鴨池と円形校舎',
    alt: '池の水面と芝生の向こうに円形校舎が建つ昼のキャンパス',
  },
  {
    id: '02-fresh-green-kamoike-circular-building',
    src: galleryImageUrl('02-fresh-green-kamoike-circular-building-large.webp'),
    srcSet: `${galleryImageUrl('02-fresh-green-kamoike-circular-building-640.webp')} 640w, ${galleryImageUrl('02-fresh-green-kamoike-circular-building-large.webp')} 1280w`,
    width: 1280,
    height: 720,
    title: '新緑と鴨池、そして円形校舎',
    alt: '新緑に包まれた池と円形校舎',
  },
  {
    id: '03-sakura-slope-blue-sky',
    src: galleryImageUrl('03-sakura-slope-blue-sky-large.webp'),
    srcSet: `${galleryImageUrl('03-sakura-slope-blue-sky-640.webp')} 640w, ${galleryImageUrl('03-sakura-slope-blue-sky-large.webp')} 1147w`,
    width: 1147,
    height: 860,
    title: '桜並木と青空のキャンパス',
    alt: '満開の桜並木が続く坂道と青空',
  },
  {
    id: '04-green-campus-road',
    src: galleryImageUrl('04-green-campus-road-large.webp'),
    srcSet: `${galleryImageUrl('04-green-campus-road-640.webp')} 640w, ${galleryImageUrl('04-green-campus-road-large.webp')} 1280w`,
    width: 1280,
    height: 480,
    title: '青空と緑のキャンパスロード',
    alt: '青空の下、並木と白い校舎が連なるキャンパスロード',
  },
  {
    id: '05-campus-aerial-day',
    src: galleryImageUrl('05-campus-aerial-day-large.webp'),
    srcSet: `${galleryImageUrl('05-campus-aerial-day-640.webp')} 640w, ${galleryImageUrl('05-campus-aerial-day-large.webp')} 1280w`,
    width: 1280,
    height: 720,
    title: '緑豊かなキャンパス全景',
    alt: '緑に囲まれたキャンパスを空から見下ろした全景',
  },
  {
    id: '06-autumn-kamoike-aerial',
    src: galleryImageUrl('06-autumn-kamoike-aerial-large.webp'),
    srcSet: `${galleryImageUrl('06-autumn-kamoike-aerial-640.webp')} 640w, ${galleryImageUrl('06-autumn-kamoike-aerial-large.webp')} 1280w`,
    width: 1280,
    height: 720,
    title: '秋の鴨池とキャンパス全景',
    alt: '秋の色に染まる池とキャンパスを空から見下ろした全景',
  },
  {
    id: '07-autumn-sunset-aerial',
    src: galleryImageUrl('07-autumn-sunset-aerial-large.webp'),
    srcSet: `${galleryImageUrl('07-autumn-sunset-aerial-640.webp')} 640w, ${galleryImageUrl('07-autumn-sunset-aerial-large.webp')} 1280w`,
    width: 1280,
    height: 720,
    title: '夕景に染まる秋のキャンパス',
    alt: '夕日が差し込む空撮のキャンパスと紅葉',
  },
  {
    id: '08-autumn-shuttle-bus',
    src: galleryImageUrl('08-autumn-shuttle-bus-large.webp'),
    srcSet: `${galleryImageUrl('08-autumn-shuttle-bus-640.webp')} 640w, ${galleryImageUrl('08-autumn-shuttle-bus-large.webp')} 724w`,
    width: 724,
    height: 483,
    title: '紅葉の中を走るシャトルバス',
    alt: '紅葉の並木道を走るシャトルバス',
  },
  {
    id: '09-madder-sky-campus',
    src: galleryImageUrl('09-madder-sky-campus-large.webp'),
    srcSet: `${galleryImageUrl('09-madder-sky-campus-640.webp')} 640w, ${galleryImageUrl('09-madder-sky-campus-large.webp')} 1147w`,
    width: 1147,
    height: 860,
    title: '茜色の空に染まるキャンパス',
    alt: '茜色の夕空の下に広がる芝生と校舎',
  },
  {
    id: '10-campus-lights-dusk',
    src: galleryImageUrl('10-campus-lights-dusk-large.webp'),
    srcSet: `${galleryImageUrl('10-campus-lights-dusk-640.webp')} 640w, ${galleryImageUrl('10-campus-lights-dusk-large.webp')} 1280w`,
    width: 1280,
    height: 854,
    title: '夕闇に浮かぶ灯りのキャンパス',
    alt: '夕闇の中、校舎の窓に明かりが灯るキャンパス',
  },
  {
    id: '11-fireworks-night-sky',
    src: galleryImageUrl('11-fireworks-night-sky-large.webp'),
    srcSet: `${galleryImageUrl('11-fireworks-night-sky-640.webp')} 640w, ${galleryImageUrl('11-fireworks-night-sky-large.webp')} 1280w`,
    width: 1280,
    height: 853,
    title: '夜空に輝く花火とキャンパス',
    alt: '夜空に花火が打ち上がるキャンパスと校舎',
  },
  {
    id: '12-snow-kamoike-circular-building',
    src: galleryImageUrl('12-snow-kamoike-circular-building-large.webp'),
    srcSet: `${galleryImageUrl('12-snow-kamoike-circular-building-640.webp')} 640w`,
    width: 640,
    height: 480,
    title: '雪化粧の鴨池と円形校舎',
    alt: '雪に覆われた池と円形校舎',
  },
]

function normalizeIndex(index: number, total: number): number {
  const safeTotal = Math.floor(total)
  if (!Number.isFinite(safeTotal) || safeTotal <= 0) return 0
  const safeIndex = Number.isFinite(index) ? Math.trunc(index) : 0
  return ((safeIndex % safeTotal) + safeTotal) % safeTotal
}

export function nextGalleryIndex(index: number, total: number): number {
  const safeTotal = Math.floor(total)
  if (!Number.isFinite(safeTotal) || safeTotal <= 0) return 0
  return (normalizeIndex(index, safeTotal) + 1) % safeTotal
}

export function prevGalleryIndex(index: number, total: number): number {
  const safeTotal = Math.floor(total)
  if (!Number.isFinite(safeTotal) || safeTotal <= 0) return 0
  return (normalizeIndex(index, safeTotal) - 1 + safeTotal) % safeTotal
}

/**
 * Fisher–Yates 法で写真配列をシャッフルした新しい配列を返す。
 * 入力配列は変更しない。`random` はテスト用に注入可能。
 */
export function shuffleGalleryPhotos<T>(
  photos: readonly T[],
  random: () => number = Math.random,
): T[] {
  const result = [...photos]
  for (let i = result.length - 1; i >= 1; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const tmp = result[i]
    result[i] = result[j]
    result[j] = tmp
  }
  return result
}
