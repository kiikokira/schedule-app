# SFCキャンパス全体マップ再現 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 大学部分だけの屋外マップを、資料4枚（全体図＋各エリア図）を元にSFCキャンパス全体へ拡張し、建物を資料どおりの矩形・大きさで再現する。

**Architecture:** `build-campus-grid.mjs` の入力を全体平面図に差し替え、地形は色分類、建物は資料図上の座標ボックスから矩形に直接書き込む。生成されたグリッドから既存の layout/art/query/map がそのまま建物と当たり判定を導出する。

**Tech Stack:** React 18 + TypeScript + Canvas 2D + Vitest + `pngjs`（既存）。JPEG→PNG変換はブラウザcanvasで行い、新しい依存は追加しない。

**Spec:** `docs/superpowers/specs/2026-11-30-full-campus-recreation-design.md`

## Global Constraints

- 1マス=8単位。建物文字は1棟1文字。矩形以外のいびつな形を作らない。
- 図書館以外の建物の内部は作らない。EXPは `seasonStore` のみ、クエスト枠最大4件を維持。
- 新しいnpm依存は追加しない。一時ブリッジは完了後に削除し `vite.config.ts` を復元する。
- コミットは対象ファイルのみ。メッセージはファイルに書いて `git commit -F <file>`。
- 検証: `npx vitest run`、`npm run build`。完了後 `main` へプッシュ。

## Building IDs / letters (固定的決定)

| 文字 | id | 名前 | 屋根 |
|---|---|---|---|
| A | alpha | Α本館 | gray |
| W | omega | Ω大講義室棟 | red |
| M | mu | Μメディアセンター | blue |
| K | kappa | κ館 | gray |
| E | epsilon | ε館 | gray |
| I | iota | ι館 | gray |
| O | omicron | ο館 | gray |
| L | lambda | λ館 | brown |
| T | theta | Θ大講義室棟 | red |
| D | delta | Δ棟 | gray |
| Y | tau | τ大学院棟 | ochre |
| P | psi | Ψ棟（クラブハウス棟） | brown |
| F | phi | Φ棟（クラブハウス棟） | brown |
| G | gamma | Γ館（体育館） | red |
| S | sigma-cafeteria | Σ館（生協・食堂） | ochre |
| U | lounge | 学生ラウンジ | brown |
| N | nursing | 看護医療学部校舎 | ochre |
| V | innovation | SFCイノベーションビレッジ | blue |
| R | seminar | セミナーハウス | brown |
| J | nu | ν棟 | gray |
| Z | zeta | Ζゼータ棟（研究棟） | red |
| B | beta | βヴィレッジ | ochre |
| C | junior-high | 中等部・高等部 | ochre |
| Q | dormitory | 湘南藤沢国際学生寮 | gray |
| H | h-village | Hヴィレッジ | ochre |
| n | unnamed-* | （名前なしの建物） | gray |

池（番号17のガリバー池／鴨池）は建物ではなく `~` として扱う。
グラウンド・テニスコート・駐車場・門・バス停は建物にせず、地形色／ラベル／ホットスポットで表現する。

## Review Focus

- 南門付近のスポーンから全建物の入口へ到達できる（道が途切れない）。
- 建物内に草 `:`/`.` や道路 `=` が入らない（全bboxが建物文字で埋まる）。
- 資料に無い建物が消えていない（25棟＋未命名が存在する）。
- 図書館の移動ポータルと屋内シーンが壊れていない。
- 全体マップ表示で新しいエリアのラベルが重なって読めない状態にならない。

---

### Task 1: 全体図の取り込みとグリッド再生成

**Files:**
- Create: `artifacts/sfc-campus-source/full-campus.png`（`18828_` をブラウザcanvasでPNG化）
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `src/lib/sfcCampusGrid.ts`（生成物）
- Modify: `src/lib/sfcCampusGridQuery.ts`, `src/lib/sfcCampusLayout.ts`
- Test: `src/lib/sfcCampusGrid.test.ts`, `src/lib/sfcCampusGridQuery.test.ts`, `src/lib/sfcCampusLayout.test.ts`

**Interfaces:**
- Consumes: `artifacts/sfc-campus-source/スクリーンショット_30-11-2026_18828_.jpeg`（797×592）。
- Produces: 新しい `CAMPUS_GRID` / `CAMPUS_COLS` / `CAMPUS_ROWS` / 特別セル、25棟のグリッドビルディング。

- [ ] **Step 1: Convert the source JPEG to PNG**

ブラウザで `http://127.0.0.1:5199/artifacts/sfc-campus-source/スクリーンショット_30-11-2026_18828_.jpeg` を開き、
`<canvas>` に描画して `toDataURL('image/png')` を取得する。base64 を一時ブリッジの
`SAVE:<path>:<base64>` コマンドで `artifacts/sfc-campus-source/full-campus.png` に書き出す
（ブリッジにSAVEハンドラを追加する。完了後に削除する）。既存の `pngjs` で読めることを確認する。

- [ ] **Step 2: Write failing tests for the new grid**

```ts
// sfcCampusGrid.test.ts
it('covers the whole campus', () => {
  expect(CAMPUS_COLS).toBeGreaterThan(200)
  expect(CAMPUS_ROWS).toBeGreaterThan(150)
})

// sfcCampusGridQuery.test.ts
const NAMED = [
  'alpha','omega','mu','kappa','epsilon','iota','omicron','lambda','theta','delta','tau',
  'psi','phi','gamma','sigma-cafeteria','lounge','nursing','innovation','seminar','nu',
  'zeta','beta','junior-high','dormitory','h-village',
]
it('finds every campus building exactly once', () => {
  const ids = buildingsFromGrid().filter((b) => b.name !== null).map((b) => b.id)
  expect([...ids].sort()).toEqual([...NAMED].sort())
})
```

既存の `1480×1184` / `185×148` の決め打ちは、生成後の実寸法へ更新する（値は実装者が決める）。
`mapW`/`mapH` は `CAMPUS_COLS * 8` / `CAMPUS_ROWS * 8` を参照する書き方に変える。

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts`
Expected: FAIL（旧グリッドには新棟が無い）

- [ ] **Step 4: Extend the generator**

`scripts/build-campus-grid.mjs`:

- `SOURCE_PNG` を `full-campus.png` に変更。
- `CROP` を全体図のキャンパス領域（凡例と余白を除く）に設定。
- `COLS`/`ROWS` を拡大（目安250×180、画像の縦横比に合わせる）。
- `NAMED` を上記25棟に差し替え、`box` は `18956_`/`18828_` を見て source画像ピクセルで指定。
- 既存のオレンジ成分検出に加え、`box` の範囲を対応文字で直接塗る処理を追加する
  （彩色判定で建物が欠けてもボックスで埋まるようにする）。
- 道路・池・芝生の色判定と後処理（道路の穴埋め・広げ方・spawn道路保持）は既存ロジックを維持。
- `SPAWN_CELL` は南門付近の道路に置き、`findSpecialCells` で並木道・鴨池を再検出する。

`src/lib/sfcCampusGridQuery.ts`: `BUILDING_NAMES` に25棟の文字→id/nameを追加。
`src/lib/sfcCampusLayout.ts`: `ROOFS` に新規文字の屋根色を追加。

`src/lib/sfcCampusGrid.ts` の `rectifyBuildings` はそのまま維持する（矩形なら何もしない）。

- [ ] **Step 5: Regenerate and verify**

Run: `node scripts/build-campus-grid.mjs` → `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts`
Expected: 新25棟が一意に見つかり、全入口が歩行可能で、全建物bboxに草・道路が無い。

- [ ] **Step 6: Commit**

`feat: regenerate the campus grid from the full SFC campus map`

---

### Task 2: ホットスポット・ラベル・UIの更新

**Files:**
- Modify: `src/lib/sfcCampusMap.ts`
- Test: `src/components/SfcCampusFullMap.test.tsx`, `src/lib/sfcScene.test.ts`, `src/components/SfcCampusRpg.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `CAMPUS_LAYOUT.buildings`（25棟）と特別セル。
- Produces: 既存の `HOTSPOTS` / `AREA_LABELS` / `LABELS` / `nearestArea` API（型は不変）。

- [ ] **Step 1: Write the failing tests**

`src/lib/sfcScene.test.ts` に追加:

```ts
it('exposes info hotspots for the new campus areas', () => {
  const ids = HOTSPOTS.map((h) => h.id)
  for (const id of ['nursing', 'junior-high', 'beta-village', 'h-village', 'nu-building']) {
    expect(ids).toContain(id)
  }
})
```

`src/components/SfcCampusFullMap.test.tsx` は既存の `HOTSPOTS.length` を使うテストを維持し、
新規ホットスポットが全体マップに描画されることを確認する。

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcScene.test.ts src/components/SfcCampusFullMap.test.tsx`
Expected: FAIL（新ホットスポットが無い）

- [ ] **Step 3: Add hotspots and area labels**

`src/lib/sfcCampusMap.ts`:

- `HOTSPOTS` に新規エリアの `info` ホットスポットを追加:
  `delta`, `psi`, `phi`, `gamma`, `nursing`, `innovation`, `seminar`, `nu-building`,
  `zeta`, `beta-village`, `junior-high`, `dormitory`, `h-village`。
  各 `text` は資料の建物名と用途を短く書く。既存の `media-center`（図書館ポータル）は変更しない。
- `AREA_LABELS` に `大学グラウンド`, `多目的グラウンド`, `中高グラウンド`, `テニスコート`,
  `駐車場`, `南門`, `北門`, `バス停`, `ガリバー池`（既存の鴨池と別の場合）を追加。位置は資料図から決める。
- `LABELS` は既存どおり `CAMPUS_LAYOUT.buildings` から自動生成されるため変更不要。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/sfcScene.test.ts src/components/SfcCampusFullMap.test.tsx src/components/SfcCampusRpg.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

`feat: add hotspots and area labels for the full campus`

---

### Task 3: 全体検証・調整・プッシュ

**Files:**
- Modify（必要に応じて）: `src/lib/sfcCampusMap.ts` の `ZOOM`、 `src/components/SfcCampusCanvas.tsx` の `SPEED`

- [ ] **Step 1: Run the full test suite**

Run: `npx vitest run`
Expected: 全件PASS。決め打ち寸法・建物一覧・ホットスポット数の古い期待値が残っていれば更新する。

- [ ] **Step 2: Run the production build**

Run: `npm run build`
Expected: 成功。

- [ ] **Step 3: Browser check**

1. `?sfcdebug=1&sfcscene=campus` でRPGを開き、全体マップを表示。
2. 確認: 25棟が資料どおりの大きさ・位置で並ぶ。建物内に草が無い。
   看護医療・中高・ν・β/Hヴィレッジ・グラウンドが見える。キャラがHUDに隠れない。
3. スポーン（南門付近）から歩いて數棟へ到達できることを確認。
4. 必要なら `ZOOM`（初期値1.1）と `SPEED`（初期値110）を実機で調整し、テストを通す。

- [ ] **Step 4: Clean up and push**

一時ブリッジと `vite.config.ts` の変更を元に戻す。設計書・計画をコミットし、
`git push origin main` を実行する。
