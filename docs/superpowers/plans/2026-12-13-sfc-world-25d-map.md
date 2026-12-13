# SFCワールド風2.5Dマップ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2PDF組み合わせ完全模写のワールド風2.5D・歩ける別マップ `pdf-campus` を現行温存で追加する

**Architecture:** 既存 `Scene` 抽象に新規屋外Sceneを追加し、`SfcCampusCanvas`＋`SfcCampusFullMap` を無改変で再利用する。描画のみ2.5D（屋根＋側面＋影・三角松・鴨池）で、歩行判定は足元矩形のまま分離する。GSI前例どおり `SCENES` 登録なし・遅延読込・別セーブキーとする。

**Tech Stack:** React 18 / TypeScript 5 / Vite 5 / Canvas2D / Vitest 2

**Spec:** docs/superpowers/specs/2026-12-13-sfc-illustrated-separate-design.md

## Global Constraints

- `Scene` 互換（`SfcCampusCanvas`・`SfcCampusFullMap` を無改変で再利用）を壊さない。
- 新規ファイルのみ。既存編集は `SfcCampusRpg` の `?sfcmap=pdf` 分岐＋HUD切替の最小配線に限る。
- セーブキーは legacy・GSI と分離する（`sfc-pdf-save-v1`）。`SAVE_THROTTLE_MS=2000`＋`pagehide` flushを踏襲する。
- 遅延読み込み（`React.lazy`＋`import()`）でlegacyバンドルを増やさない。
- PDFのレイアウト・名称を参照して再描画する。画像ピクセルの複製はしない。
- 対象ファイルのみ `git add` し、`npm run build` 確認後に `main` へpushする。実装は Subagent-driven とする。

## Review Focus

- 側面の見た目と足元判定のずれで、壁の裏にめり込んで見える → Task 3 の到達性テストで足元矩形のみを通行可能と固定する。
- 日英の長い施設名がスマホ幅ではみ出す → Task 2 の全図描画テストで視界内ラベルの描画を固定する。
- スポーン直下がブロックで身動きが取れない → Task 1 のスポーンテストで `isWalkable` を固定する。
- 新セーブキーが legacy/GSI と混ざって前回位置が他マップに飛ぶ → Task 3 のキー分離テストで別キー読み書きを固定する。
- オフラインで遅延読込が失敗したまま画面が固まる → Task 4 の失敗時テストでエラー＋リトライ＋GSI復帰を固定する。

---

### Task 1: ワールドデータ（配置・足元・ラベル・スポーン）

**Files:**
- Create: `src/lib/sfcPdfWorldData.ts`
- Test: `src/lib/sfcPdfWorldData.test.ts`

**Interfaces:**
- Consumes: なし（2PDFの目視転記が入力）。
- Produces: `PDF_WORLD = { mapW: number; mapH: number; buildings: PdfBuilding[]; blockers: RectBlocker[]; labels: PdfLabel[]; spawn: Point; cameraBounds: { minX: number; maxX: number; minY: number; maxY: number } }`、型 `PdfBuilding = { id: string; nameJa: string; nameEn: string; x: number; y: number; w: number; h: number; kind: 'hall' | 'gym' | 'house' | 'pond' | 'ground' | 'court' | 'gate' | 'office' | 'dorm' | 'station' }`、`PdfLabel = { text: string; x: number; y: number; kind: 'building' | 'area' }`。`src/lib/sfcCampusMovement.ts` の `RectBlocker`・`Point` を再利用する。

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest'
import { PDF_WORLD } from './sfcPdfWorldData'
import { isWalkable } from './sfcCampusMovement'

describe('pdf world data', () => {
  it('contains the combined 2PDF facilities with unique ids', () => {
    const ids = PDF_WORLD.buildings.map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const need of ['alpha', 'omega', 'mu', 'gamma', 'beta', 'h-village', 'nursing', 'dormitory', 'kamoike', 'tennis', 'north-gate', 'archery']) {
      expect(ids).toContain(need)
    }
  })
  it('spawn is walkable against the footprint blockers', () => {
    expect(isWalkable(PDF_WORLD.spawn, { blockers: PDF_WORLD.blockers, radius: 6, mapW: PDF_WORLD.mapW, mapH: PDF_WORLD.mapH })).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcPdfWorldData.test.ts`
Expected: FAIL with "Failed to resolve import" / "PDF_WORLD is not defined"

- [ ] **Step 3: Implement `PDF_WORLD` in `src/lib/sfcPdfWorldData.ts`**

水彩全体図を全体配置の正本、詳細構内案内図を中央棟形状の正本として目視転記する。`mapW=2400, mapH=1680` 固定。建物足元のみを `blockers`（rect）に入れ、側面・影は入れない。門・バス停・駐輪場・像・AEDは buildings（decor）＋labels に入れ blockers に入れない。`spawn` は北門バスロータリー付近の歩行可能点にする。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/sfcPdfWorldData.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcPdfWorldData.ts src/lib/sfcPdfWorldData.test.ts
git commit -m "feat: add pdf world data for separate map"
```

### Task 2: ワールド風2.5D描画（屋根＋側面＋影・並木・池）

**Files:**
- Create: `src/lib/sfcPdfWorldArt.ts`
- Test: `src/lib/sfcPdfWorldArt.test.ts`

**Interfaces:**
- Consumes: Task 1 の `PDF_WORLD`（`PdfBuilding`, `PdfLabel` の型と値）。
- Produces: `drawPdfWorldBase(ctx: CanvasRenderingContext2D): void`、`drawPdfWorldLabels(ctx: CanvasRenderingContext2D, view: { x: number; y: number; w: number; h: number }): void`、`pdfWorldAreaAt(x: number, y: number): string`、`PDF_WORLD_PALETTE`。描画順は 地面→道路→池→グラウンド→コート→建物足元→建物側面→屋根→木 の順に固定する。

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest'
import { pdfWorldAreaAt, drawPdfWorldBase, drawPdfWorldLabels } from './sfcPdfWorldArt'

describe('pdf world art', () => {
  it('resolves the pond area at its label point', () => {
    expect(pdfWorldAreaAt(560, 900)).toContain('鴨池')
  })
  it('draw functions do not throw on a canvas context', () => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 1680
    const ctx = canvas.getContext('2d')!
    expect(() => drawPdfWorldBase(ctx)).not.toThrow()
    expect(() => drawPdfWorldLabels(ctx, { x: 0, y: 0, w: 2400, h: 1680 })).not.toThrow()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcPdfWorldArt.test.ts`
Expected: FAIL with "Failed to resolve import"

- [ ] **Step 3: Implement `drawPdfWorldBase/drawPdfWorldLabels/pdfWorldAreaAt` in `src/lib/sfcPdfWorldArt.ts`**

`CAMPUS_PALETTE` の流儀（文字・画像・グラデーション不使用）を踏襲する。側面高さは `10px` 固定で足元矩形の南側に描き、判定に含めない。木は三角松を等間隔に描く。長い日英ラベルは視界内のみ描き、最大幅で省略する。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/sfcPdfWorldArt.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcPdfWorldArt.ts src/lib/sfcPdfWorldArt.test.ts
git commit -m "feat: add pdf world 2.5d art"
```

### Task 3: Scene化＋別セーブキー（遅延読込・到達性）

**Files:**
- Create: `src/lib/sfcPdfWorldScene.ts`
- Create: `src/lib/sfcPdfWorldSave.ts`
- Test: `src/lib/sfcPdfWorldScene.test.ts`

**Interfaces:**
- Consumes: Task 1 の `PDF_WORLD`、Task 2 の描画関数、`src/lib/sfcScene.ts` の `Scene`・`SceneId`、`src/lib/sfcCampusMovement.ts` の `isWalkable`。
- Produces: `PDF_WORLD_SCENE_ID = 'pdf-campus' as SceneId`、`buildPdfWorldScene(): Scene`、`loadPdfWorldScene(): Promise<Scene>`（データ部の `import()` 遅延用）、`PDF_WORLD_SAVE_KEY = 'sfc-pdf-save-v1'`、`loadPdfWorldSave/savePdfWorldSave/clearPdfWorldSave`。施設説明文は E後のカード用に `descriptionJa` として保持する。

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest'
import { buildPdfWorldScene, PDF_WORLD_SCENE_ID } from './sfcPdfWorldScene'
import { PDF_WORLD_SAVE_KEY } from './sfcPdfWorldSave'
import { isWalkable } from './sfcCampusMovement'

describe('pdf world scene', () => {
  it('builds a walkable outdoor scene with a separated save key', () => {
    const scene = buildPdfWorldScene()
    expect(scene.id).toBe(PDF_WORLD_SCENE_ID)
    expect(scene.isIndoor).toBe(false)
    expect(PDF_WORLD_SAVE_KEY).not.toBe('sfc-gsi-save-v1')
    expect(isWalkable(scene.spawn, scene.walk)).toBe(true)
    for (const item of scene.interactables) {
      expect(isWalkable({ x: item.x, y: item.y }, scene.walk)).toBe(true)
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcPdfWorldScene.test.ts`
Expected: FAIL with "Failed to resolve import"

- [ ] **Step 3: Implement `buildPdfWorldScene/loadPdfWorldScene` in `src/lib/sfcPdfWorldScene.ts` and save helpers in `src/lib/sfcPdfWorldSave.ts`**

GSI前例（`sfcGsiScene.ts`・`sfcGsiSave.ts`）を複製する。`interactables` は建物＋主要エリアのみ（門・バス停・駐輪場・像・AEDは除く）。`labels` はキャンパスのみ。`areaAt` は Task 2 の `pdfWorldAreaAt` を使う。`visitedIds` のみ新キーで分離し、学習 slots は使い回す。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/sfcPdfWorldScene.test.ts src/lib/sfcPdfWorldData.test.ts src/lib/sfcPdfWorldArt.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcPdfWorldScene.ts src/lib/sfcPdfWorldSave.ts src/lib/sfcPdfWorldScene.test.ts
git commit -m "feat: add pdf world scene and separated save"
```

### Task 4: RPG画面＋切替UI（既存温存・失敗時 UX）

**Files:**
- Create: `src/components/SfcPdfWorldRpg.tsx`
- Modify: `src/components/SfcCampusRpg.tsx`（`?sfcmap=pdf` 分岐＋HUD切替ボタンの最小配線のみ）
- Test: `src/components/SfcPdfWorldRpg.test.tsx`

**Interfaces:**
- Consumes: Task 3 の `loadPdfWorldScene`・save helpers、Task 2 の描画経由の `Scene`、`src/components/SfcCampusCanvas.tsx` の `Props`（`scene/startAt/padRef/paused/hudHeight/onNearbyChange/onAction/onAreaChange/onPlayerMove/onCancel`）、`src/components/SfcCampusFullMap.tsx` の `Props`（`scene/playerX/playerY/onClose`）、`src/lib/sfcCampusQuests.ts` の `questPanelState/questSummary/visibleSlots`。
- Produces: 既定GSIを変えない `?sfcmap=pdf` 表示と「案内ワールド／GSI／以前の地図」のHUD切替。読込失敗時はエラー＋リトライ＋GSI復帰ボタンを出す。

- [ ] **Step 1: Write the failing tests**

```tsx
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import SfcPdfWorldRpg from './SfcPdfWorldRpg'

describe('pdf world rpg', () => {
  it('shows loading then the world HUD controls', async () => {
    render(<SfcPdfWorldRpg level={1} title="一年" expInLevel={0} todayPages={0} totalPages={0} slots={[]} onOpenToday={() => {}} onOpenBook={() => {}} />)
    expect(await screen.findByTestId('sfc-pdf-loading')).toBeInTheDocument()
  })
  it('shows error with retry and a back-to-GSI button when loading fails', async () => {
    vi.mock('../lib/sfcPdfWorldScene', async (importOriginal) => {
      const mod = await importOriginal<typeof import('../lib/sfcPdfWorldScene')>()
      return { ...mod, loadPdfWorldScene: () => Promise.reject(new Error('offline')) }
    })
    render(<SfcPdfWorldRpg level={1} title="一年" expInLevel={0} todayPages={0} totalPages={0} slots={[]} onOpenToday={() => {}} onOpenBook={() => {}} />)
    expect(await screen.findByTestId('sfc-pdf-error')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-pdf-retry')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-pdf-back-gsi')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/SfcPdfWorldRpg.test.tsx`
Expected: FAIL with "Failed to resolve import"

- [ ] **Step 3: Implement `SfcPdfWorldRpg` and the minimal `SfcCampusRpg` wiring**

`SfcGsiRpg.tsx` を複製し、scene読込・D-pad・Eボタン・クエストパネル・全体マップ・`pagehide` flushをそのまま使う。施設の長い説明文は E後の説明カードに出す。`SfcCampusRpg` 側は `sfcmap` 取得部の分岐追加とHUD切替ボタンのみとし、legacy/GSI の描画・保存・文言は変えない。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/SfcPdfWorldRpg.test.tsx src/lib/sfcPdfWorldScene.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/SfcPdfWorldRpg.tsx src/components/SfcPdfWorldRpg.test.tsx src/components/SfcCampusRpg.tsx
git commit -m "feat: add pdf world rpg and map switch"
```

### Task 5: 全体検証（build・関連テスト・目視記録）

**Files:**
- Modify: なし（検証のみ。失敗があれば該当Taskに戻る）

**Interfaces:**
- Consumes: Task 1〜4 の成果物全体。
- Produces: `npm run build` 成功ログ、関連vitest全緑ログ、全体マップ縮小レンダーの目視記録（画像名）。

- [ ] **Step 1: Run the related test suite**

Run: `npx vitest run src/lib/sfcPdfWorldData.test.ts src/lib/sfcPdfWorldArt.test.ts src/lib/sfcPdfWorldScene.test.ts src/components/SfcPdfWorldRpg.test.tsx src/lib/sfcCampusMap.test.ts src/lib/sfcScene.test.ts`
Expected: PASS（既存の期待値は無改変）

- [ ] **Step 2: Run the production build**

Run: `npm run build`
Expected: 成功（legacyバンドル肥大なし・遅延チャンクにpdf-worldが分離されること）

- [ ] **Step 3: Record the visual check**

全体マップ相当の縮小レンダーで2PDFとの一致を目視し、確認した画像名をこのTaskのコミットメッセージ末尾に記録する。例: `visual: pdf-world-overview-20261213.png`。画像自体はコミットしない。

- [ ] **Step 4: Commit (only if verification fixes touched files)**

```bash
git add -A -- ':!node_modules' ':!dist'
git commit -m "chore: verify pdf world map (build green, visual: pdf-world-overview-20261213.png)" || echo "nothing to commit"
```
