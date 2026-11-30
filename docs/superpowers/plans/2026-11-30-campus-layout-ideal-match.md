# SFCキャンパス レイアウト理想図合わせ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 理想のキャンパス案内図に合わせて、楕円の環状道路・建物配置・建物外形を作り直す。

**Architecture:** `build-campus-grid.mjs` を、画像の色判定ではなく明示的な座標定義（建物矩形・道路パス・池・グラウンド）でグリッドを生成する方式に変更する。生成結果は既存の `buildingsFromGrid` → `CAMPUS_LAYOUT` → 描画／当たり判定／UI のパイプラインがそのまま使う。

**Tech Stack:** React 18 + TypeScript + Canvas 2D + Vitest。画像処理依存は追加しない。

**Spec:** `docs/superpowers/specs/2026-11-30-campus-layout-ideal-match-design.md`

## Global Constraints

- 资料4点（`artifacts/sfc-campus-source/` の PDF3点＋`S__39493634.jpg`）は削除・上書きしない。
- 1マス=8単位。建物は矩形または矩形の組み合わせで、内部に草・道路を入れない。
- 道路は3マス幅以上を確保する（当たり判定半径6）。
- 図書館以外の内部、EXP原資（`seasonStore`）、クエスト枠4件は変更しない。
- コミットは対象ファイルのみ。完了後 `main` へプッシュ。

## Review Focus

- 楕円道路上の複数地点（東西南北）が歩行可能であること。
- 看護医療（18）が大学群から離れた島にあり、かつ道路で到達できること。
- 建物のbbox内に草・道路・池が入らないこと。
- スポーン（南門付近）から全建物の入口へ到達できること。
- 池・グラウンド・門のラベルが新しい位置でも重ならないこと。

---

### Task 1: 理想図ベースのグリッド生成

**Files:**
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `src/lib/sfcCampusGrid.ts`（生成物）
- Test: `src/lib/sfcCampusGrid.test.ts`, `src/lib/sfcCampusGridQuery.test.ts`

**Interfaces:**
- Produces: `CAMPUS_GRID` / `CAMPUS_COLS` / `CAMPUS_ROWS` / `CAMPUS_NAMIKI_CELL` / `CAMPUS_KAMOIKE_CELL` / `CAMPUS_SPAWN_CELL`（既存API不変）。

- [ ] **Step 1: Write the failing tests**

`src/lib/sfcCampusGrid.test.ts` に追加:

```ts
import { CAMPUS_GRID, CAMPUS_COLS, CAMPUS_ROWS, CAMPUS_SPAWN_CELL } from './sfcCampusGrid'
import { cellAt, cellAtPoint, buildingsFromGrid } from './sfcCampusGridQuery'
import { isWalkable, nearestWalkable } from './sfcCampusMovement'

describe('ideal campus layout', () => {
  it('has an elliptical ring road around the university block', () => {
    const cx = Math.floor(CAMPUS_COLS / 2)
    const cy = Math.floor(CAMPUS_ROWS / 2)
    const rx = Math.floor(CAMPUS_COLS * 0.32)
    const ry = Math.floor(CAMPUS_ROWS * 0.30)
    const samples = [
      { x: cx + rx, y: cy }, { x: cx - rx, y: cy },
      { x: cx, y: cy + ry }, { x: cx, y: cy - ry },
    ]
    for (const p of samples) expect(cellAt(p.x, p.y)).toBe('=')
  })
  it('keeps nursing on a separate island', () => {
    const nursing = buildingsFromGrid().find((b) => b.id === 'nursing')!
    const others = buildingsFromGrid().filter((b) => b.id !== 'nursing')
    const gap = Math.min(...others.map((b) =>
      Math.hypot((b.c0 + b.c1) / 2 - (nursing.c0 + nursing.c1) / 2,
        (b.r0 + b.r1) / 2 - (nursing.r0 + nursing.r1) / 2)))
    expect(gap).toBeGreaterThan(25)
  })
})
```

既存の寸法・建物一覧テストは、生成後の値へ更新する。

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts`
Expected: FAIL（楕円道路が無い／看護医療が離れていない）

- [ ] **Step 3: Rewrite the generator with explicit layout data**

`scripts/build-campus-grid.mjs`:

- 画像読込をやめ、`COLS=240`, `ROWS=160` のグリッドを `.` で初期化する（値は理想図の縦横比で調整可）。
- 建物定義: 25棟を `{ ch, id, name, rect: [c0,r0,c1,r1] }` で保持する。位置は理想図の相対配置に合わせる:
  大学核心は中央、中高は北西、池は大学群の西、ν/Ζ/セミナー/Vは南西、
  β/H/寮は東〜南東、Δ/τ/Ψ/Φ/Γとグラウンドは北〜北東、
  **看護医療（18）は東の離れた島（大学群から25セル以上離す）**、
  イノベーションビレッジ（19）はさらに南東の小さな島。
- 建物外形は矩形または複数矩形の和で表現する（L字なども矩形の組み合わせ）。
- 道路: 大学群を囲む楕円を `for (angle)` で3マス幅に描画。南門（北西）・北門（南側）・
  西側門から楕円へ接続路を描画。看護医療の島へは南門付近から分岐した道路を引く。
  さらに各建物の南側に3マス幅の入口用道路を確保する。
- 池（17）は大学群の西に楕円の `~` を置く。グラウンド・テニスコートは `:` の砂地で表現。
- 外枠6セルを `#`、その内側を `:` にする。
- スポーンは南門付近の3マス幅道路上に置く。並木道・鴨池の特別セルは新配置から求める。

- [ ] **Step 4: Regenerate and verify**

Run: `node scripts/build-campus-grid.mjs` → `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts`
Expected: 全テストPASS。全入口が歩行可能で、スポーンから到達可能。

- [ ] **Step 5: Commit**

`feat: rebuild the campus grid from the ideal campus illustration`

---

### Task 2: ホットスポット・ラベルの位置追従

**Files:**
- Modify: `src/lib/sfcCampusMap.ts`
- Test: `src/lib/sfcCampusMap.test.ts`, `src/lib/sfcScene.test.ts`

**Interfaces:**
- Consumes: Task 1 の建物入口・特別セル。
- Produces: 既存の `HOTSPOTS` / `AREA_LABELS` / `LABELS` API（不変）。

- [ ] **Step 1: Write/adjust the failing tests**

`src/lib/sfcCampusMap.test.ts` の門・グラウンド・池のラベル位置を、新しい配置 expect に更新する
（南門が北西、北門が南側にあることを検証）。

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusMap.test.ts`
Expected: FAIL

- [ ] **Step 3: Update positions**

`src/lib/sfcCampusMap.ts`:

- 新規建物ホットスポットは `entranceOf(id)` のまま（入口座標が変われば自動追従）。
- `AREA_LABELS` の大学グラウンド・多目的グラウンド・中高グラウンド・テニスコート・
  駐車場・南門・北門・バス停を、理想図の相対位置のセル座標へ更新。
- `CAMPUS_NAMIKI_CELL` は並木道（楕円道路の西側）に合わせる。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/sfcCampusMap.test.ts src/lib/sfcScene.test.ts src/components/SfcCampusFullMap.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

`fix: follow the ideal campus layout in hotspots and labels`

---

### Task 3: 全体検証・ブラウザ確認・プッシュ

- [ ] **Step 1:** `npx vitest run` → 全件PASS
- [ ] **Step 2:** `npm run build` → 成功
- [ ] **Step 3:** ブラウザで全体マップを開き、理想図と見比べる。
  楕円道路、離れた看護医療の島、中高／池／β／H／グラウンドの位置を確認する。
  必要なら建物座標・道路半径を微調整してテストを通す。
- [ ] **Step 4:** 一時ブリッジを削除し `vite.config.ts` を復元。設計書・計画をコミットし `git push origin main`。
