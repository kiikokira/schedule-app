# SFCキャンパスRPG 建物・HUD・視野の修正 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建物を整形シルエットで描き、ドアを実壁に付け、樹木の重なりをなくし、HUD実高ぶんカメラを退避させ、視野を広げ、屋内キャラを小さくする。

**Architecture:** 建物データ層（`buildingsFromGrid`）に行ごとの左右スパン（footprint）を持たせ、屋根・壁・窓・扉をそのスパンだけで塗る。樹木は樹冠円が建物セルに触れたら配置しない。HUD高さは `ResizeObserver` で計測してCanvasのカメラclampへ渡す。ズームと屋内スプライト倍率は定数・関数で一元管理する。

**Tech Stack:** React 18 + TypeScript + Canvas 2D + Vitest。

**Spec:** `docs/superpowers/specs/2026-11-30-campus-rpg-visual-fix-design.md`

## Global Constraints

- 1マス = 8単位（`CAMPUS_CELL` / `INTERIOR_CELL`）。座標系は変えない。
- 図書館以外の建物の内部を作らない。Eで何も表示しない既存挙動を維持する。
- EXPは `seasonStore` のみが原資。クエスト枠最大4件など既存挙動を変えない。
- 既存テストを通したまま、新規テストを足す。
- コミットは変更した対象ファイルのみ `git add` する。無関係なファイルを含めない。
- コミットメッセージは引用符事故を避けるため、メッセージをファイルに書いて `git commit -F <file>` で行う。
- テスト: `npx vitest run <file>`、全体: `npx vitest run`、ビルド: `npm run build`。

## Review Focus

- 建物の南壁沿いを歩いてドアの前を通る → 壁・扉と重ならず、入口に入れる。
- マップ上端付近にいるとき、HUDが高い（屋内フロア名あり） → キャラがHUDの下に隠れない。
- 建物の隣に立つ樹木 → 全体マップで樹冠が屋根に乗らない。
- フロア全体が画面に収まる屋内 → マップがHUDの下に潜らず、残り領域の中央に置かれる。
- スマホ幅の狭い画面 → カメラが負値やNaNにならず、マップ端で止まる。

---

### Task 1: 建物フットプリント（行スパン）をデータ層に追加

**Files:**
- Modify: `src/lib/sfcCampusGridQuery.ts`
- Modify: `src/lib/sfcCampusLayout.ts`
- Test: `src/lib/sfcCampusGridQuery.test.ts`

**Interfaces:**
- Consumes: 既存の `CAMPUS_GRID` / `BUILDING_CHARS` / `buildingsFromGrid()`。
- Produces:
  ```ts
  export type GridRowSpan = { row: number; col0: number; col1: number }
  // GridBuilding に追加
  rows: GridRowSpan[]
  // CampusBuilding に追加（GridRowSpan を re-export または import）
  rows: GridRowSpan[]
  ```
  `rows` は行番号昇順、各要素はその行でその建物文字が存在する最小列 `col0` と最大列 `col1`。

- [ ] **Step 1: Write the failing test**

`src/lib/sfcCampusGridQuery.test.ts` に追加:

```ts
import { CAMPUS_CELL } from './sfcCampusGrid'

describe('building footprints', () => {
  it('gives every building contiguous row spans in ascending order', () => {
    for (const b of buildingsFromGrid()) {
      expect(b.rows.length).toBeGreaterThan(0)
      expect(b.rows[0].row).toBe(b.r0)
      expect(b.rows[b.rows.length - 1].row).toBe(b.r1)
      for (let i = 1; i < b.rows.length; i += 1) {
        expect(b.rows[i].row).toBe(b.rows[i - 1].row + 1)
      }
      for (const span of b.rows) {
        expect(span.col0).toBeGreaterThanOrEqual(b.c0)
        expect(span.col1).toBeLessThanOrEqual(b.c1)
        expect(span.col0).toBeLessThanOrEqual(span.col1)
      }
    }
  })

  it('matches the layout bbox exactly', () => {
    for (const b of buildingsFromGrid()) {
      const minCol = Math.min(...b.rows.map((r) => r.col0))
      const maxCol = Math.max(...b.rows.map((r) => r.col1))
      expect(minCol).toBe(b.c0)
      expect(maxCol).toBe(b.c1)
      expect(b.rows.length).toBe(b.r1 - b.r0 + 1)
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcCampusGridQuery.test.ts`
Expected: FAIL（`rows` が undefined、または比較で失敗）

- [ ] **Step 3: Implement row spans in `buildingsFromGrid`**

`src/lib/sfcCampusGridQuery.ts`:

- `GridRowSpan` を export する。
- `GridBuilding` に `rows: GridRowSpan[]` を追加。
- flood fill 中に `const spanByRow = new Map<number, { col0: number; col1: number }>()` を作り、pop したセルごとに `col0 = min(col0, cc)`, `col1 = max(col1, cc)` を更新する。
- `out.push({ ..., rows: [...spanByRow.entries()].sort((a, b) => a[0] - b[0]).map(([row, s]) => ({ row, col0: s.col0, col1: s.col1 })) })`。

`src/lib/sfcCampusLayout.ts`:

- `import type { GridRowSpan } from './sfcCampusGridQuery'` を追加。
- `CampusBuilding` に `rows: GridRowSpan[]` を追加。
- `buildingsFromGrid().map(...)` に `rows: g.rows` を追加。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/sfcCampusGridQuery.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcCampusGridQuery.ts src/lib/sfcCampusLayout.ts src/lib/sfcCampusGridQuery.test.ts
git commit -F <commit-message-file>
```

メッセージ: `feat: 建物グリッドに行スパン(footprint)を追加`

---

### Task 2: 建物描画をフットプリント充填へ、ドアを実壁へ

**Files:**
- Modify: `src/lib/sfcCampusArt.ts`
- Test: `src/lib/sfcCampusArt.test.ts`

**Interfaces:**
- Consumes: Task 1 の `CampusBuilding.rows`。
- Produces: `export function footprintRects(b: CampusBuilding, x: number, y: number, w: number, h: number): Array<{ x: number; y: number; w: number; h: number }>` — 指定矩形と建物の行スパンの交差を返す。`drawBuildingBody` はこれで塗る。`drawEntrance` はフットプリントの南端を使う。

- [ ] **Step 1: Write the failing tests**

`src/lib/sfcCampusArt.test.ts` に追加:

```ts
import { footprintRects } from './sfcCampusArt'

describe('footprintRects', () => {
  it('fills every cell between the left and right edge on each row', () => {
    for (const b of CAMPUS_LAYOUT.buildings) {
      const rects = footprintRects(b, b.x, b.y, b.w, b.h)
      for (const span of b.rows) {
        const y0 = span.row * 8
        const y1 = y0 + 8
        const x0 = span.col0 * 8
        const x1 = (span.col1 + 1) * 8
        const covered = rects
          .filter((r) => r.y <= y0 && r.y + r.h >= y1)
          .sort((a, c) => a.x - c.x)
        let cursor = x0
        for (const r of covered) {
          if (r.x > cursor) break
          cursor = Math.max(cursor, r.x + r.w)
        }
        expect(cursor).toBeGreaterThanOrEqual(x1)
      }
    }
  })
})

describe('entrances', () => {
  it('draws every door on the southernmost footprint row that reaches the entrance column', () => {
    const ctx = recorder()
    drawCampusBase(ctx)
    const doors = ctx.__ops.filter((op) => op[0] === 'fillRect' && op[1] === '#3a2f28')
    expect(doors.length).toBe(CAMPUS_LAYOUT.buildings.length)
    for (const b of CAMPUS_LAYOUT.buildings) {
      const col = Math.floor(b.entrance.x / 8)
      const rows = b.rows.filter((r) => r.col0 <= col && col <= r.col1)
      expect(rows.length).toBeGreaterThan(0)
      const bottom = (Math.max(...rows.map((r) => r.row)) + 1) * 8
      const match = doors.find((op) => {
        const x = op[2] as number
        const y = op[3] as number
        const w = op[4] as number
        const h = op[5] as number
        return x <= b.entrance.x && b.entrance.x <= x + w && y + h <= bottom + 1 && y + h >= bottom - 4
      })
      expect(match).toBeDefined()
    }
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusArt.test.ts`
Expected: FAIL（`footprintRects` 未定義 / ドア位置が合わない）

- [ ] **Step 3: Implement `footprintRects`, replace `fillIn`, fix `drawEntrance`**

`src/lib/sfcCampusArt.ts`:

- `fillIn` を削除し、次を追加:

```ts
export function footprintRects(
  b: CampusBuilding,
  x: number,
  y: number,
  w: number,
  h: number,
): Array<{ x: number; y: number; w: number; h: number }> {
  const out: Array<{ x: number; y: number; w: number; h: number }> = []
  for (const span of b.rows) {
    const x0 = Math.max(x, span.col0 * CAMPUS_CELL)
    const x1 = Math.min(x + w, (span.col1 + 1) * CAMPUS_CELL)
    const y0 = Math.max(y, span.row * CAMPUS_CELL)
    const y1 = Math.min(y + h, (span.row + 1) * CAMPUS_CELL)
    if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
  }
  return out
}
```

- `drawBuildingBody` 内の `const fill = ...` を次に置換:

```ts
const fill = (fx: number, fy: number, fw: number, fh: number): void => {
  for (const r of footprintRects(b, fx, fy, fw, fh)) ctx.fillRect(r.x, r.y, r.w, r.h)
}
```

- 屋上設備の `if (cellAtPoint(ux + 5, uy + 4) !== ch) continue` は `ch` 依存なので、`b.rows` で判定する形に置換（`ch` 変数は不要になる）:

```ts
const inside = b.rows.some((s) => {
  const cx = Math.floor((ux + 5) / CAMPUS_CELL)
  const cy = Math.floor((uy + 4) / CAMPUS_CELL)
  return s.row === cy && s.col0 <= cx && cx <= s.col1
})
if (!inside) continue
```

- `buildingChar` が不要になれば削除する（`nearBlocker` は `isBuildingChar` を使うので残す）。

- `drawEntrance` を書き換える:

```ts
function drawEntrance(ctx: Ctx, b: CampusBuilding): void {
  const color = roofColor(b.roof)
  const col = Math.floor(b.entrance.x / CAMPUS_CELL)
  const spans = b.rows.filter((s) => s.col0 <= col && col <= s.col1)
  const doorRow = spans.length > 0
    ? Math.max(...spans.map((s) => s.row))
    : Math.floor((b.y + b.h - 1) / CAMPUS_CELL)
  const doorBottom = (doorRow + 1) * CAMPUS_CELL
  const wallH = Math.max(8, doorBottom - (b.y + roofHeight(b)))
  const doorH = Math.max(10, Math.round(wallH * 0.6))
  const doorY = doorBottom - doorH - 2
  const doorX = b.entrance.x - 7
  ctx.save()
  ctx.globalAlpha = 1
  ctx.fillStyle = CAMPUS_PALETTE.wallShadow
  ctx.fillRect(doorX - 2, doorY - 2, 18, doorH + 4)
  ctx.fillStyle = '#3a2f28'
  ctx.fillRect(doorX, doorY, 14, doorH + 2)
  ctx.fillStyle = CAMPUS_PALETTE.roofOchre
  ctx.fillRect(doorX + 11, doorY + 3, 1, 2)
  ctx.fillStyle = color
  ctx.fillRect(b.entrance.x - 15, doorBottom, 30, 4)
  ctx.globalAlpha = 0.5
  ctx.fillStyle = CAMPUS_PALETTE.shadow
  ctx.fillRect(b.entrance.x - 15, doorBottom + 4, 30, 2)
  ctx.globalAlpha = 1
  ctx.fillStyle = CAMPUS_PALETTE.stoneLight
  ctx.fillRect(b.entrance.x - 5, doorBottom + 2, 2, 3)
  ctx.fillRect(b.entrance.x + 3, doorBottom + 2, 2, 3)
  ctx.restore()
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/sfcCampusArt.test.ts`
Expected: PASS（既存の窓・花・決定性テストも含む）

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcCampusArt.ts src/lib/sfcCampusArt.test.ts
git commit -F <commit-message-file>
```

メッセージ: `fix: 建物をフットプリントで塗りドアを実壁に合わせる`

---

### Task 3: 樹木・装飾を建物フットプリントから離す

**Files:**
- Modify: `src/lib/sfcCampusArt.ts`
- Test: `src/lib/sfcCampusArt.test.ts`

**Interfaces:**
- Consumes: `CAMPUS_LAYOUT.buildings[].rows`、`cellAt`、`isBuildingChar`。
- Produces: `canopyHitsBuilding(x: number, y: number, r: number): boolean`（`placeTrees` 内で使用）。`roadsideGrass()` は建物に隣接するマスを除外する。

- [ ] **Step 1: Write the failing test**

`src/lib/sfcCampusArt.test.ts` の `describe('placeTrees')` に追加:

```ts
it('keeps every canopy clear of every building footprint', () => {
  const rects = CAMPUS_LAYOUT.buildings.flatMap((b) =>
    b.rows.map((s) => ({
      x0: s.col0 * 8,
      x1: (s.col1 + 1) * 8,
      y0: s.row * 8,
      y1: (s.row + 1) * 8,
    })),
  )
  for (const t of placeTrees()) {
    const rad = t.r * 1.2
    for (const r of rects) {
      const nx = Math.max(r.x0, Math.min(t.x, r.x1))
      const ny = Math.max(r.y0, Math.min(t.y, r.y1))
      expect(Math.hypot(nx - t.x, ny - t.y)).toBeGreaterThanOrEqual(rad)
    }
  }
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcCampusArt.test.ts -t "canopy clear"`
Expected: FAIL（樹冠が建物に触れる木が存在する）

- [ ] **Step 3: Implement canopy clearance and prop clearance**

`src/lib/sfcCampusArt.ts` に追加:

```ts
// 樹冠の円が建物のマスに触れるか。中心セルだけでなく円の外接矩形内の全セルを見る。
function canopyHitsBuilding(x: number, y: number, r: number): boolean {
  const rad = r * 1.2
  const c0 = Math.floor((x - rad) / CAMPUS_CELL)
  const c1 = Math.floor((x + rad) / CAMPUS_CELL)
  const r0 = Math.floor((y - rad) / CAMPUS_CELL)
  const r1 = Math.floor((y + rad) / CAMPUS_CELL)
  for (let row = r0; row <= r1; row += 1) {
    for (let col = c0; col <= c1; col += 1) {
      if (!isBuildingChar(cellAt(col, row))) continue
      const nx = Math.max(col * CAMPUS_CELL, Math.min(x, (col + 1) * CAMPUS_CELL))
      const ny = Math.max(row * CAMPUS_CELL, Math.min(y, (row + 1) * CAMPUS_CELL))
      if (Math.hypot(nx - x, ny - y) < rad) return true
    }
  }
  return false
}
```

`placeTrees()` の `const cherry = ...` の直後に `if (canopyHitsBuilding(x, y, r)) continue` を追加する。

`roadsideGrass()` の `if (cellAt(col, row) !== '.') continue` の後に、建物に隣接するマスを除外する判定を追加:

```ts
let nearBuilding = false
for (let dr = -1; dr <= 1 && !nearBuilding; dr += 1) {
  for (let dc = -1; dc <= 1 && !nearBuilding; dc += 1) {
    if (isBuildingChar(cellAt(col + dc, row + dr))) nearBuilding = true
  }
}
if (nearBuilding) continue
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/sfcCampusArt.test.ts`
Expected: PASS。`places at least 100 trees` も通ること（通らない場合は `rad = r * 1.1` に下げず、まず木の総数と採用条件を確認する）。

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcCampusArt.ts src/lib/sfcCampusArt.test.ts
git commit -F <commit-message-file>
```

メッセージ: `fix: 樹木と装飾が建物に重ならないようにする`

---

### Task 4: HUD実高の計測とカメラ退避

**Files:**
- Modify: `src/components/SfcCampusRpg.tsx`
- Modify: `src/components/SfcCampusCanvas.tsx`
- Modify: `src/lib/sfcCampusMovement.ts`
- Test: `src/lib/sfcCampusMovement.test.ts`

**Interfaces:**
- Consumes: `clampCamera(center, view, map, zoom, topInset)`。
- Produces:
  - `SfcCampusCanvas` の props に `hudHeight?: number`（CSS px、省略時 96）。
  - `export function hudInset(hudPx: number, zoom: number): number` — `(hudPx + 12) / zoom`（`zoom <= 0` は 1 扱い）。
  - `clampCamera` はマップが表示領域より小さい軸でも `topInset` を考慮し、`y = map.h / 2 - topInset / 2`（`topInset === 0` の既存結果は不変）。

- [ ] **Step 1: Write the failing tests**

`src/lib/sfcCampusMovement.test.ts` の import に `hudInset` を追加し、`describe('clampCamera')` に追加:

```ts
it('centers a small map inside the area below the HUD inset', () => {
  expect(clampCamera({ x: 0, y: 0 }, { w: 1000, h: 1000 }, { w: 400, h: 300 }, 2, 100)).toEqual({
    x: 200,
    y: 100,
  })
})

it('keeps the player below the HUD on a narrow phone-sized view', () => {
  const p = clampCamera({ x: 0, y: 0 }, { w: 320, h: 480 }, { w: 1480, h: 1184 }, 1.1, 100)
  expect(p.x).toBeCloseTo(320 / (2 * 1.1))
  expect(Number.isFinite(p.y)).toBe(true)
})
```

新規 `describe('hudInset')`:

```ts
it('converts measured HUD pixels into map units with breathing room', () => {
  expect(hudInset(126, 1.3)).toBeCloseTo((126 + 12) / 1.3)
  expect(hudInset(84, 1.1)).toBeCloseTo((84 + 12) / 1.1)
  expect(hudInset(126, 0)).toBe(138)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcCampusMovement.test.ts -t "below the HUD"`
Expected: FAIL（`y` が 150 のまま）

- [ ] **Step 3: Implement inset-aware centering and HUD measurement**

`src/lib/sfcCampusMovement.ts` の `clampCamera`:

```ts
const y = map.h <= halfH * 2
  ? map.h / 2 - inset / 2
  : Math.max(halfH + inset, Math.min(map.h - halfH, center.y))
```

同じファイルに追加:

```ts
// 計測したHUDの高さ(CSS px)をマップ単位の上余白へ変換する。
export function hudInset(hudPx: number, zoom: number): number {
  return (hudPx + 12) / (zoom > 0 ? zoom : 1)
}
```

`src/components/SfcCampusCanvas.tsx`:

- `Props` に `hudHeight?: number` を追加。
- 分割代入に `hudHeight = 96` を追加。
- `clampCamera` の import に `hudInset` を追加。
- `const hudInset = 110 / scene.zoom` を `const inset = hudInset(hudHeightRef.current, scene.zoom)` に変更し、`clampCamera(..., inset)` を2箇所で使う。
- `const hudHeightRef = useRef(hudHeight)` と `hudHeightRef.current = hudHeight` をコンポーネント本体に置く（ゲームループの `useEffect` 依存を増やさないため）。

`src/components/SfcCampusRpg.tsx`:

- HUD コンテナ（`position:'absolute', top:0, ... zIndex:10` の div）に `ref={hudRef}` を付ける。
- 追加:

```tsx
const hudRef = useRef<HTMLDivElement | null>(null)
const [hudHeight, setHudHeight] = useState(96)
useEffect(() => {
  const el = hudRef.current
  if (!el) return
  const update = (): void => {
    const h = el.getBoundingClientRect().height
    if (h > 0) setHudHeight(h)
  }
  update()
  if (typeof ResizeObserver === 'undefined') return
  const ro = new ResizeObserver(update)
  ro.observe(el)
  return () => ro.disconnect()
}, [])
```

- `<SfcCampusCanvas ... hudHeight={hudHeight} />` を渡す。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/sfcCampusMovement.test.ts`
Expected: PASS（既存の2ケースも通る）

- [ ] **Step 5: Commit**

```bash
git add src/components/SfcCampusRpg.tsx src/components/SfcCampusCanvas.tsx src/lib/sfcCampusMovement.ts src/lib/sfcCampusMovement.test.ts
git commit -F <commit-message-file>
```

メッセージ: `fix: HUDの実高を測ってキャラが隠れないようカメラを退避`

---

### Task 5: ズーム拡大と屋内スプライト縮小

**Files:**
- Modify: `src/lib/sfcCampusMap.ts`
- Modify: `src/lib/sfcScene.ts`
- Modify: `src/components/SfcCampusCanvas.tsx`
- Test: `src/lib/sfcScene.test.ts`（無ければ新規）

**Interfaces:**
- Consumes: `SceneId`、`scene.isIndoor`、`scene.id`。
- Produces: `export function indoorSpriteScale(id: SceneId): number` — `mu-b1` は `0.5`、その他の屋内は `0.58`。

- [ ] **Step 1: Write the failing test**

`src/lib/sfcScene.test.ts` を新規作成（既存があれば追記）:

```ts
import { describe, it, expect } from 'vitest'
import { getScene, indoorSpriteScale } from './sfcScene'
import { ZOOM } from './sfcCampusMap'

describe('scene scale and zoom', () => {
  it('makes the basement student smaller than upper floors and both smaller than 1', () => {
    expect(indoorSpriteScale('mu-b1')).toBe(0.5)
    for (const id of ['mu-1f', 'mu-2f', 'mu-3f'] as const) {
      const s = indoorSpriteScale(id)
      expect(s).toBeGreaterThan(indoorSpriteScale('mu-b1'))
      expect(s).toBeLessThan(1)
    }
  })

  it('widens the outdoor view', () => {
    expect(ZOOM).toBeLessThanOrEqual(1.1)
    expect(getScene('mu-1f').zoom).toBeLessThanOrEqual(1.3)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcScene.test.ts`
Expected: FAIL（`indoorSpriteScale` 未定義）

- [ ] **Step 3: Implement zoom and scale**

- `src/lib/sfcCampusMap.ts`: `export const ZOOM = 1.1`
- `src/lib/sfcScene.ts`: `const INTERIOR_ZOOM = 1.3`、追加:

```ts
export function indoorSpriteScale(id: SceneId): number {
  return id === 'mu-b1' ? 0.5 : 0.58
}
```

- `src/components/SfcCampusCanvas.tsx`: `import { indoorSpriteScale, ... } from '../lib/sfcScene'`（既存importに追加）し、`scene.isIndoor ? 0.75 : 1` を `scene.isIndoor ? indoorSpriteScale(scene.id) : 1` に変更。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/sfcScene.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcCampusMap.ts src/lib/sfcScene.ts src/components/SfcCampusCanvas.tsx src/lib/sfcScene.test.ts
git commit -F <commit-message-file>
```

メッセージ: `feat: 視野を広げ屋内キャラを家具より小さくする`

---

### Task 6: 全体検証（テスト・ビルド・ブラウザ）とプッシュ

**Files:**
- なし（検証のみ）

**Interfaces:**
- Consumes: Task 1〜5 の成果。
- Produces: `main` へプッシュ済みの状態。

- [ ] **Step 1: Run the full test suite**

Run: `npx vitest run`
Expected: 全件 PASS（1405件前後 + 新規）

- [ ] **Step 2: Run the production build**

Run: `npm run build`
Expected: 成功（`tsc -b` と `vite build` がエラーなし）

- [ ] **Step 3: Verify in the browser (outdoor)**

1. `npm run dev -- --port 5199 --host 127.0.0.1`
2. `http://127.0.0.1:5199/?sfcdebug=1&sfcscene=campus&x=700&y=640` を開き、`[data-testid="mypage-open"]` → `[data-testid="mypage-ranking"]` → `[data-testid="rpg-tab"]` の順に押す。
3. スクリーンショットで確認:
   - Μメディアセンター周辺の建物に地面の緑が透けていない。
   - ドア・庇・階段が壁の南端に付いている。
   - `[data-testid="sfc-map-button"]` で全体マップを開き、建物に樹冠が乗っていない。
   - キャラがHUDの下に隠れていない。

- [ ] **Step 4: Verify in the browser (indoor)**

1. `http://127.0.0.1:5199/?sfcdebug=1&sfcscene=mu-1f` を開き、同じ手順でRPGに入る。
2. スクリーンショットで確認:
   - 1F全体が見渡せ、キャラが机・棚より小さい。
   - キャラがHUD（フロア名・部屋名）に隠れていない。
3. `?sfcscene=mu-b1` でも同じく確認する。

- [ ] **Step 5: Commit and push**

```bash
git add docs/superpowers/specs/2026-11-30-campus-rpg-visual-fix-design.md docs/superpowers/plans/2026-11-30-campus-rpg-visual-fix.md
git commit -F <commit-message-file>
git push origin main
```

メッセージ: `docs: 建物・HUD・視野修正の設計書と計画を追加`
（コードのコミットは Task 1〜5 で済んでいる。未コミットがあれば対象ファイルのみ追加する。）
