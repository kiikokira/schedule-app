# SFCキャンパスRPG 建物形状・屋内通路の修正 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建物を長方形に正規化して内部の草・はみ出しを消し、屋内の狭い通路を広げ、屋内ズームを少し狭める。

**Architecture:** `CAMPUS_GRID` を読込時に正規化し、各建物連結成分を最大内接矩形だけに残す。これにより描画・当たり判定・入口が同じ矩形を共有する。屋内は家具間隔とプレイヤー半径で通路幅を確保する。

**Tech Stack:** React 18 + TypeScript + Canvas 2D + Vitest。

**Spec:** `docs/superpowers/specs/2026-11-30-campus-rpg-geometry-fix-design.md`

## Global Constraints

- 1マス=8単位。道路・池・崖は変更しない（建物成分のみ正規化）。
- 図書館以外の内部、EXP原資（`seasonStore`）、クエスト枠4件は変更しない。
- 既存テストを通したまま新規テストを足す。コミットは対象ファイルのみ。
- コミットメッセージはファイルに書いて `git commit -F <file>`。
- 検証: `npx vitest run`、`npm run build`。完了後に `main` へプッシュ。

## Review Focus

- 建物矩形の南端に入口があり、入口が歩行可能であること（入口が矩形外に出ない）。
- 正規化で道路が塞がらず、全入口へ到達できること。
- 1タイル幅だったKIC机間が実際に2タイル以上になること。
- 屋内ズーム変更後もキャラがHUDに隠れないこと。

---

### Task 1: 建物グリッドを最大内接矩形へ正規化

**Files:**
- Modify: `src/lib/sfcCampusGrid.ts`（生成されたリテラルは `RAW_CAMPUS_GRID` に改名し、正規化結果を `CAMPUS_GRID` として export）
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Produces: 既存の `CAMPUS_GRID` の型・寸法は不変。建物文字成分は長方形のみになる。

- [ ] **Step 1: Write the failing test**

```ts
import { CAMPUS_GRID, CAMPUS_COLS, CAMPUS_CELL } from './sfcCampusGrid'
import { buildingsFromGrid, cellAt } from './sfcCampusGridQuery'

describe('rectified buildings', () => {
  it('contains no grass or road inside any building bbox', () => {
    for (const b of buildingsFromGrid()) {
      for (let r = b.r0; r <= b.r1; r += 1) {
        for (let c = b.c0; c <= b.c1; c += 1) {
          expect(['=', '.', '~', '#']).not.toContain(cellAt(c, r))
        }
      }
    }
  })
  it('draws each building as one filled rectangle per row', () => {
    for (const b of buildingsFromGrid()) {
      expect(b.rows.length).toBe(b.r1 - b.r0 + 1)
      for (const span of b.rows) expect(span.col0).toBe(b.c0)
      for (const span of b.rows) expect(span.col1).toBe(b.c1)
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（bbox内に草/道路が残るため）

- [ ] **Step 3: Implement `rectifyBuildings`**

`src/lib/sfcCampusGrid.ts`:

- リテラルを `const RAW_CAMPUS_GRID: readonly string[] = [...]` に改名。
- 建物文字集合（S,K,E,I,O,L,M,U,T,W,Y,A,n）と次を追加:

```ts
function rectifyBuildings(raw: readonly string[]): string[] {
  const grid = raw.map((row) => row.split(''))
  const seen = raw.map((row) => row.split('').map(() => false))
  for (let r = 0; r < CAMPUS_ROWS; r += 1) {
    for (let c = 0; c < CAMPUS_COLS; c += 1) {
      const ch = grid[r][c]
      if (seen[r][c] || !BUILDING_CHARS.has(ch)) continue
      const stack: Array<[number, number]> = [[c, r]]
      seen[r][c] = true
      const cells: Array<[number, number]> = []
      while (stack.length) {
        const [cc, rr] = stack.pop()!
        cells.push([cc, rr])
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nc = cc + dc
          const nr = rr + dr
          if (nc < 0 || nr < 0 || nc >= CAMPUS_COLS || nr >= CAMPUS_ROWS) continue
          if (seen[nr][nc] || grid[nr][nc] !== ch) continue
          seen[nr][nc] = true
          stack.push([nc, nr])
        }
      }
      const rect = largestRect(cells)
      for (const [cc, rr] of cells) {
        if (cc < rect.c0 || cc > rect.c1 || rr < rect.r0 || rr > rect.r1) grid[rr][cc] = '.'
      }
    }
  }
  return grid.map((row) => row.join(''))
}
```

`largestRect(cells)` は行ごとの高さヒストグラム + 最大長方形アルゴリズムで
`{ c0, c1, r0, r1 }` を返す（Component 内の建物セルだけを高さ1として扱う）。

- `export const CAMPUS_GRID: readonly string[] = rectifyBuildings(RAW_CAMPUS_GRID)` を追加。

- [ ] **Step 4: Run tests and verify**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusArt.test.ts src/lib/sfcCampusLayout.test.ts`
Expected: PASS（全入口が歩行可能・到達可能な既存テストも通る）

- [ ] **Step 5: Commit**

`fix: rectify campus buildings into clean rectangles`

---

### Task 2: 屋内の狭い通路を広げる

**Files:**
- Modify: `src/lib/sfcInterior.ts`
- Modify: `src/lib/sfcLibraryFloors.ts`
- Test: `src/lib/sfcLibraryFloors.test.ts`

**Interfaces:**
- `INTERIOR_PLAYER_RADIUS`: `4 → 3`。
- `mu-1f` の KIC 机列を `deskRow(42, 22, 2, 4)` → `deskRow(42, 22, 2, 5)`。
- `mu-1f` のクリエイティブの机を `x:53 → x:54`、椅子 `x:54 → x:55`。

- [ ] **Step 1: Write the failing test**

```ts
describe('indoor passages', () => {
  it('uses a radius small enough for two-tile corridors', () => {
    expect(INTERIOR_PLAYER_RADIUS).toBe(3)
  })
  it('leaves at least two free tiles between the KIC desks', () => {
    const floor = LIBRARY_FLOORS['mu-1f']
    const free = (c: number, r: number): boolean => floor.walkable[r * floor.cols + c] === 1
    // 机の間の列は2タイル以上空く
    expect(free(45, 22)).toBe(true)
    expect(free(46, 22)).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcLibraryFloors.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement**

- `src/lib/sfcInterior.ts`: `export const INTERIOR_PLAYER_RADIUS = 3`
- `src/lib/sfcLibraryFloors.ts`: 上記3箇所を変更。

- [ ] **Step 4: Run tests and verify**

Run: `npx vitest run src/lib/sfcLibraryFloors.test.ts src/lib/sfcScene.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

`fix: widen indoor passages and soften the player radius`

---

### Task 3: 屋内ズームを少し狭める

**Files:**
- Modify: `src/lib/sfcScene.ts`
- Modify: `src/lib/sfcScene.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
it('narrows the indoor view slightly', () => {
  expect(getScene('mu-1f').zoom).toBeCloseTo(1.45)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcScene.test.ts`
Expected: FAIL（1.3）

- [ ] **Step 3: Implement**

- `const INTERIOR_ZOOM = 1.45`
- 既存の `expect(s.zoom).toBeLessThanOrEqual(1.3)` を `toBeCloseTo(1.45)` に更新。

- [ ] **Step 4: Run tests and verify**

Run: `npx vitest run src/lib/sfcScene.test.ts src/components/SfcCampusCanvas.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

`fix: narrow the indoor view slightly`

---

### Task 4: 全体検証とプッシュ

- [ ] **Step 1:** `npx vitest run` → 全件PASS
- [ ] **Step 2:** `npm run build` → 成功
- [ ] **Step 3:** ブラウザで屋外全体マップと1Fを確認（草/はみ出しなし、KICの通路を通れる、キャラがHUD下）
- [ ] **Step 4:** 設計書・計画・一時ブリッジの戻しをコミットし、`git push origin main`
