# SFC 2.5Dマップ キャンパス写真ギャラリー 実装計画

> 実装は Subagent-driven（fresh implementer → task review → 最終全体レビュー）。各タスクは別の implementer に依頼し、コントローラーがレビューする。設計書: `docs/superpowers/specs/2026-12-30-sfc-campus-gallery-design.md`。

## 事前条件

- 作業ディレクトリ: `C:\anki\スケジュール管理アプリ`、ブランチ `main`。
- 無関係な未コミット変更（削除画像、`artifacts/3d/...`、`public/rpg/newworld.glb` 等）には触れない。`git reset/clean/stash/checkout` 禁止。`git add` は今回の対象ファイルのみ。
- 元画像 `artifacts/sfc-campus-source/` は読み取り専用として扱い、上書き・削除しない。
- コミット・プッシュはコントローラーが行う（implementer はコミットしない）。

## Task 1: 画像アセットの準備とデータ定義

**対象ファイル**
- 追加: `public/images/sfc-campus/*.webp`（12枚×2サイズ）、`public/images/sfc-campus/MANIFEST.md`
- 追加: `src/lib/sfcCampusGallery.ts`
- 追加: `src/lib/sfcCampusGallery.test.ts`

**手順**
1. Python (Pillow) で `artifacts/sfc-campus-source/` の12枚を読み込み、`ImageOps.exif_transpose` 後に RGB へ変換し、以下を出力する。元画像は変更しない。
   - `-640.webp`: 幅を最大640pxに縮小（アスペクト維持、拡大しない）
   - `-large.webp`: 幅を最大1280pxに縮小（アスペクト維持、拡大しない）
   - WebP quality=82, method=6。小さい元画像（724×483, 640×480）は拡大しない。
   - ファイル名・元ファイル・タイトル・順番は設計書の表のとおり。例: `01-kamoike-circular-building-640.webp`, `01-kamoike-circular-building-large.webp`。
2. `MANIFEST.md` に元ファイル名・出力ファイル名・タイトル・寸法・容量を記録する。
3. `src/lib/sfcCampusGallery.ts` を追加する:
   - `export const SFC_CAMPUS_GALLERY_INTERVAL_MS = 6000`
   - `export const SFC_CAMPUS_GALLERY_TRANSITION_MS = 650`
   - `export type SfcCampusPhoto = { id: string; src: string; srcSet: string; width: number; height: number; title: string; alt: string; objectPosition?: string }`
   - `export const SFC_CAMPUS_GALLERY: readonly SfcCampusPhoto[]`（設計書の12枚順。`src` は `/images/sfc-campus/...-large.webp`、`srcSet` は `...-640.webp 640w, ...-large.webp {largeWidth}w`。幅640の画像は1エントリでもよい）
   - `export function nextGalleryIndex(index: number, total: number): number` と `prevGalleryIndex`（循環、total<=0 は0、負数・範囲外も安全に正規化）
4. `src/lib/sfcCampusGallery.test.ts` で、12件であること、ID重複なし、タイトル非空、src/srcSetが `/images/sfc-campus/` を指すこと、次/前インデックスの循環（11→0, 0→11, 範囲外）をテストする。`public/images/sfc-campus/` の実ファイルが存在し、srcSetの各幅が width と整合することも `fs` で確認する。

**検証**
- `npx vitest run src/lib/sfcCampusGallery.test.ts` 成功
- 出力WebPをPillowで再オープンし、寸法・形式・容量を確認（合計容量も報告）

## Task 2: ギャラリーコンポーネント実装とマップ統合

**対象ファイル**
- 追加: `src/components/SfcCampusGallery.tsx`
- 追加: `src/components/SfcCampusGallery.css`
- 追加: `src/components/SfcCampusGallery.test.tsx`
- 変更: `src/components/SfcFinal25DRpg.tsx`（importと `<SfcCampusGallery />` を `</header>` 直後・`sfc-final25d-map-area` の直前に追加するのみ）
- 変更: `src/components/SfcFinal25DRpg.test.tsx`（統合テスト1件追加）

**コンポーネント要件**
- named export `SfcCampusGallery`。props は `{ photos?: readonly SfcCampusPhoto[]; intervalMs?: number }`（既定は `SFC_CAMPUS_GALLERY` と `SFC_CAMPUS_GALLERY_INTERVAL_MS`。テストで短縮可能）。
- ルート: `data-testid="sfc-campus-gallery"`, `role="region"`, `aria-roledescription="carousel"`, `aria-label="SFCキャンパス写真ギャラリー"`, `tabIndex={0}`。
- 状態: reducer で `{ index, previous, fadeSeq }`。移動時は `previous = 旧index`, `fadeSeq++`。`SFC_CAMPUS_GALLERY_TRANSITION_MS + 50ms` 後に `previous` をクリア（タイマーは effect で管理しアンマウント時クリア）。
- 現在レイヤー: `data-testid="sfc-campus-gallery-slide"` と `data-photo-id`、`img` は `data-testid="sfc-campus-gallery-image"`、`src`, `srcSet`, `sizes="100vw"`, `width`, `height`, `alt`, `loading="eager"`, `decoding="async"`, 1枚目は `fetchPriority="high"`、`draggable={false}`。`fadeSeq > 0 && !reducedMotion` のときフェードインクラス。onError で失敗表示（「写真を読み込めませんでした」）に切り替え、レイヤーは崩さない。読み込み完了まではプレースホルダー背景。
- 前レイヤー: `previous !== null && !reducedMotion` のときだけ、`aria-hidden="true"` と `alt=""` で下に描画（フェードアウトは不要、上に現在レイヤーが重なればよい）。
- 次の写真の先読み: index 変更 effect で `new Image()` に `srcSet`/`sizes`/`src` を設定（`typeof Image === 'undefined'` はスキップ）。
- コントロール:
  - `data-testid="sfc-campus-gallery-prev"` / `next`（`aria-label="前の写真"` / `"次の写真"`、半透明円形、44px以上）
  - ドット: `data-testid="sfc-campus-gallery-dot-{i}"`、`aria-label="{i+1}枚目: {title}を表示"`、`aria-current={i===index ? 'true' : undefined}`、12個
  - カウンター: `data-testid="sfc-campus-gallery-counter"`、`01 / 12` 形式（2桁ゼロ埋め）
  - タイトル: `data-testid="sfc-campus-gallery-title"`、現在写真の `title`
  - 一時停止/再生: `data-testid="sfc-campus-gallery-toggle"`、`aria-label` は停止中「自動切り替えを再生」／再生中「自動切り替えを一時停止」、`aria-pressed={paused}`。初期 `paused` は `prefers-reduced-motion: reduce` なら true。`matchMedia` の変更リスナーで reduce になったら paused=true。`matchMedia` が無い環境でも落ちない。
- 自動切り替え: `paused || hovered || focused || touching || reducedMotion || documentHidden || photos.length < 2` のいずれかで停止。それ以外は `setTimeout(intervalMs)` で `nextGalleryIndex` へ進む。effect の依存に index を含め、手動操作・再生・ホバー解除などで6秒タイマーがリセットされるようにする。
- ポインター/タッチ: `onMouseEnter/onMouseLeave` で hovered、ルートの `onFocus`/`onBlur`（`relatedTarget` が内部なら focused 維持）で focused、`onTouchStart/onTouchEnd/onTouchCancel` で touching とスワイプ判定（`changedTouches[0]`、`|dx| >= 40 && |dx| > |dy|`、dx<0 で次、dx>0 で前）。タッチ中も矢印・ドット・ボタンの click は動く。
- キーボード: ルート `onKeyDown` で ArrowLeft→前、ArrowRight→次、Home→0、End→最後（`preventDefault`）。入力要素内は無視。
- `document.visibilitychange` で hidden を管理。
- CSS: `SfcCampusGallery.css` にレイアウト・グラデーション・円形ボタン・ドット・フェードイン `@keyframes`・`prefers-reduced-motion`・高さの `clamp`・`max-height: 500px` と `min-width: 900px` のメディアクエリを定義。ネイビー `#1e2a5a` / ゴールド `#eab308` / 白を基調。画像は `object-fit: cover`、`user-select: none`。ステージは固定高さでレイアウトシフトなし。

**テスト（TDD: 先に書いて失敗を確認 → 実装 → 成功）**
`src/components/SfcCampusGallery.test.tsx`:
1. 初期表示: 01 / 12、タイトル、1枚目画像の src/srcSet、alt、ドット12個と `aria-current`。
2. 次/前ボタン: 2枚目→…→12枚目→1枚目、1枚目から前で12枚目。
3. 6秒自動切り替え（fake timers、`intervalMs` 既定6000）: 5999msで変わらず、6000msで2枚目。12枚目の次は1枚目。手動で次へ進めた後、6秒後にさらに進む。
4. 一時停止/再生: 停止中は時間経過で変わらず、再生で再開。`aria-label`/`aria-pressed` が切り替わる。
5. ドット直接移動、ArrowLeft/ArrowRight/Home/End。
6. ホバー中・フォーカス中は進まず、解除後に進む。タッチ中は進まず、touchendで再開。
7. スワイプ: 左スワイプで次、右スワイプで前、縦スワイプや40px未満では動かない。
8. `prefers-reduced-motion: reduce` をモックしたとき初期 paused で自動再生せず、再生ボタンで手動再開できる。
9. 画像読み込み失敗: errorイベント後に「写真を読み込めませんでした」が表示され、矢印・ドット・自動切り替えは動き続ける。
10. 12枚すべてのタイトルとデータが順に表示される。

`src/components/SfcFinal25DRpg.test.tsx` に追加:
- マップ画面をレンダリングすると `sfc-campus-gallery` が存在し、`sfc-final25d-map-area` より前にあり、ギャラリー内に現在写真のタイトルと `01 / 12` が表示される。既存のマップ操作・一覧・コンパスはそのまま動く（既存テストで担保）。

**検証**
- `npx vitest run src/components/SfcCampusGallery.test.tsx src/components/SfcFinal25DRpg.test.tsx src/lib/sfcCampusGallery.test.ts` 成功
- `npm run build` 成功

## Task 3: 目視・統合検証（コントローラー）

1. devサーバーで PC幅（1280×800）とスマートフォン幅（390×844、Chrome headless `--window-size`）のスクリーンショットを取得し、ギャラリーが上部に表示され、マップを覆わず、建物・ラベル・コンパスが表示されることを確認する。
2. スクリーンショットで確認した内容と未検証事項（実機Safari/Chromeなど）を最終報告に明記する。
3. 全テスト `npm test -- --reporter=dot` と `npm run build` を実行して成功を確認する。
4. 最終全体レビュー（fresh reviewer）を実施し、指摘対応後に `main` へ push し GitHub Actions 成功を確認する。

## 完了条件

- 設計書の受け入れ条件をすべて満たす。
- 対象ファイルのみコミットし、無関係な未コミット変更を含めない。
- 最終報告に、選定12枚のファイル名・元解像度・出力容量・配置先、変更ファイル、自動切り替え仕様、スマホ検証結果、ビルド結果、既存機能への影響、未解決問題、スクリーンショットを記載する。
