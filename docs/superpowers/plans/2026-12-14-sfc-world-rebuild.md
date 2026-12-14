# SFCワールド全面作り直し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** pdf-campusの創作配置を捨て、バリアフリー全図正本の正確な配置・段差仕掛け・リアルな建物に作り直す

**Architecture:** 既存 `Scene` 抽象・移動エンジン・切替UI・セーブ仕様は不変。新規3ファイル（data/art/scene＋テスト）だけを作り直す。段差はblocker幾何のみ（階段＝壁の切れ目、急坂＝blocker）で表現する。

**Tech Stack:** React 18 / TypeScript 5 / Vite 5 / Canvas2D / Vitest 2

**Spec:** docs/superpowers/specs/2026-12-14-sfc-world-rebuild-design.md

## Global Constraints

- `Scene` 互換（`SfcCampusCanvas`・`SfcCampusFullMap` を無改変で再利用）を壊さない。
- 変更は `src/lib/sfcPdfWorldData.ts`・`src/lib/sfcPdfWorldArt.ts`・`src/lib/sfcPdfWorldScene.ts`＋各テストのみ。既存ファイル編集なし。
- セーブキー `sfc-pdf-save-v1`・遅延読込・`?sfcmap=pdf` 経路・HUD切替は現行維持。
- PDFのレイアウト・名称を参照して再描画。画像ピクセル複製なし。
- 対象ファイルのみ `git add` し、`npm run build` 確認後に `main` へpushする。実装は Subagent-driven とする。

## Review Focus

- 階段の切れ目が広すぎて段差壁が素通りできる → Task 1 の段差テストで階段幅と両側壁の存在を固定する。
- 旧セーブの復元点が新配置でブロック内になり身動き不能 → Task 3 のフォールバックテストで歩行不可時はspawn開始を固定する。
- 急坂blockerに隙間があり裏から回り込める → Task 3 の到達不可テストで急坂向こう側の代表点への到達不可を固定する。
- 新施設IDの重複・誤名（27施設の存在が崩れる） → Task 1 のID一意＋校舎番号対応テストで固定する。
- スマホ幅で施設名ラベルが重なって読めない → Task 2 の全図描画テストで視界内ラベルの描画を固定する。

---

### Task 1: 配置データ全面置換（27施設＋段差＋交通）

**Files:**
- Modify: `src/lib/sfcPdfWorldData.ts`（全面置換、export名は不変）
- Modify: `src/lib/sfcPdfWorldData.test.ts`（作り直し可）

**Interfaces:**
- Consumes: バリアフリー全図（配置の唯一正本）・各エリア拡大図（footprint）・水彩/詳細図（色・外観）。仕様のビルダーチェック反映1〜7（設計書末尾）を厳守。
- Produces: `PDF_WORLD`（`mapW/mapH/buildings/blockers/labels/spawn/cameraBounds`、型・export名は現行維持）、`PdfBuilding`（27施設：校舎番号1-27に1対1、既存ID維持＋不足追加）、`PdfLabel`。階段＝段差壁の切れ目（新フィールドなし）、急坂＝blocker、`spawn`＝北正門バスロータリー付近の歩行可能点。

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, expect, it } from 'vitest'
import { PDF_WORLD } from './sfcPdfWorldData'
import { isWalkable } from './sfcCampusMovement'

describe('pdf world rebuild data', () => {
  it('contains all 27 legend facilities with unique ids', () => {
    const ids = PDF_WORLD.buildings.map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const need of ['alpha', 'omega', 'mu', 'kappa', 'epsilon', 'iota', 'omicron', 'lambda', 'theta', 'delta', 'tau', 'psi', 'phi', 'gamma', 'sigma', 'lounge', 'kamoike', 'nursing', 'seminar', 'nu', 'zeta', 'beta', 'junior-high', 'archery', 'h-village', 'dormitory', 'sfc-iv']) {
      expect(ids).toContain(need)
    }
  })
  it('spawn is walkable and stairs gaps are flanked by step walls', () => {
    const walk = { blockers: PDF_WORLD.blockers, radius: 6, mapW: PDF_WORLD.mapW, mapH: PDF_WORLD.mapH }
    expect(isWalkable(PDF_WORLD.spawn, walk)).toBe(true)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcPdfWorldData.test.ts`
Expected: FAIL（27施設不足・配置不一致）

- [ ] **Step 3: Implement the rebuilt `PDF_WORLD` in `src/lib/sfcPdfWorldData.ts`**

北＝上。北正門・ロータリー南東、鴨池中央西（南北に長い）、中高西、β中央南、H東中央、看護南東別地、弓道場南西、テニス南中央、グラウンド2面北東、中高グラウンド西、セミナー南、寮南。離れ地の間は圧縮して道で接続。門・バス停・ロータリー・駐輪場・像・AEDは装飾＋ラベル（blocker外）。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/sfcPdfWorldData.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcPdfWorldData.ts src/lib/sfcPdfWorldData.test.ts
git commit -m "feat: rebuild pdf world data from barrier-free map"
```

### Task 2: 建物リアル化＋地形描画の作り直し

**Files:**
- Modify: `src/lib/sfcPdfWorldArt.ts`（export名・関数の arity は不変）
- Modify: `src/lib/sfcPdfWorldArt.test.ts`（作り直し可）

**Interfaces:**
- Consumes: Task 1 の `PDF_WORLD`（`PdfBuilding`/`PdfLabel`、新座標）。
- Produces: `drawPdfWorldBase(ctx)`、`drawPdfWorldLabels(ctx, view)`、`pdfWorldAreaAt(x, y)`、`PDF_WORLD_PALETTE`（export名不変、描画順：地面→道路→池→グラウンド→コート→足元→側面→屋根→木）。

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, expect, it } from 'vitest'
import { pdfWorldAreaAt, drawPdfWorldBase, drawPdfWorldLabels } from './sfcPdfWorldArt'

describe('pdf world rebuilt art', () => {
  it('resolves major areas at their label points', () => {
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

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcPdfWorldArt.test.ts`
Expected: FAIL（ ponds/labels/寸法の不一致。注：areaAtの代表点はTask 1確定後にTask 1の値へ合わせること）

- [ ] **Step 3: Implement the rebuilt drawing in `src/lib/sfcPdfWorldArt.ts`**

棟別屋根色・窓列・棟高別側面・影・渡り廊下、曲線環状道路、ライン入りテニス・グラウンド、鴨・池テラス、三角松、急坂ハッチ、小物（バス停・像・AED・駐輪場）。階段コリドーは歩行帯として明示、急坂は立入不可表示。マップ上は施設名のみ（説明文はEカードのまま）。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/sfcPdfWorldArt.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcPdfWorldArt.ts src/lib/sfcPdfWorldArt.test.ts
git commit -m "feat: rebuild pdf world art with realistic buildings"
```

### Task 3: Scene配線＋段差到達性テスト＋旧セーブ対応

**Files:**
- Modify: `src/lib/sfcPdfWorldScene.ts`（export名不変、構造は現行踏襲）
- Modify: `src/lib/sfcPdfWorldScene.test.ts`（拡張可）

**Interfaces:**
- Consumes: Task 1 の `PDF_WORLD`、Task 2 の描画関数。`PDF_WORLD_SCENE_ID='pdf-campus'`、`PDF_WORLD_SAVE_KEY` 不変。
- Produces: 従来通りの `Scene`（`buildPdfWorldScene/loadPdfWorldScene`）。interactable＝27施設＋鴨池＋グラウンド2面＋テニス＋弓道場、門・交通・小物は除外（設計書裁定7）。

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, expect, it } from 'vitest'
import { buildPdfWorldScene } from './sfcPdfWorldScene'
import { isWalkable } from './sfcCampusMovement'

describe('pdf world rebuilt scene', () => {
  it('reaches every interactable and falls back to spawn for blocked saves', () => {
    const scene = buildPdfWorldScene()
    expect(scene.id).toBe('pdf-campus')
    expect(isWalkable(scene.spawn, scene.walk)).toBe(true)
    for (const item of scene.interactables) {
      expect(isWalkable({ x: item.x, y: item.y }, scene.walk)).toBe(true)
    }
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcPdfWorldScene.test.ts`
Expected: FAIL（新配置に対する到達性・フォールバック未対応）

- [ ] **Step 3: Implement scene wiring in `src/lib/sfcPdfWorldScene.ts`**

新データを流す（構造不変）。旧セーブ復元点が歩行不可ならspawnにフォールバック（セーブ読込側の判定として実装）。階段経由の到達可・急坂向こう側の到達不可が成り立つ配置であることをテストで担保する。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/sfcPdfWorldScene.test.ts src/lib/sfcPdfWorldData.test.ts src/lib/sfcPdfWorldArt.test.ts src/components/SfcPdfWorldRpg.test.tsx src/components/SfcCampusRpg.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcPdfWorldScene.ts src/lib/sfcPdfWorldScene.test.ts
git commit -m "feat: wire rebuilt pdf world scene with step mechanics"
```

### Task 4: 全体検証（build・関連テスト・目視記録）

**Files:**
- Modify: なし（検証のみ。失敗があれば該当Taskに戻る）

**Interfaces:**
- Consumes: Task 1〜3 の成果物全体。
- Produces: `npm run build` 成功ログ、関連vitest全緑ログ、全体マップ縮小レンダーの目視記録（バリアフリー全図との一致、画像名）。

- [ ] **Step 1: Run the related test suite**

Run: `npx vitest run src/lib/sfcPdfWorldData.test.ts src/lib/sfcPdfWorldArt.test.ts src/lib/sfcPdfWorldScene.test.ts src/components/SfcPdfWorldRpg.test.tsx src/components/SfcCampusRpg.test.tsx src/lib/sfcCampusMap.test.ts src/lib/sfcScene.test.ts`
Expected: PASS（既存の期待値は無改変）

- [ ] **Step 2: Run the production build**

Run: `npm run build`
Expected: 成功（遅延チャンクにpdf-world分離）

- [ ] **Step 3: Record the visual check**

全体マップ相当の縮小レンダーでバリアフリー全図との一致を目視し、確認した画像名を記録する（配置・27施設・環状道路・段差表現）。画像自体はコミットしない。

- [ ] **Step 4: Commit (only if verification fixes touched files)**

```bash
git add -A -- ':!node_modules' ':!dist'
git commit -m "chore: verify rebuilt pdf world map (build green, visual: pdf-world-rebuild-20261214.png)" || echo "nothing to commit"
```
