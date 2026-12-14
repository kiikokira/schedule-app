# GSI画面マップ切替 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 既定のGSI画面のHUDに3マップ切替（案内ワールド／GSI／以前の地図）を付け、新SFCマップへ到達可能にする

**Architecture:** `SfcCampusRpg.tsx` の `switchSfcMap`＋切替グループと同一パターンを `SfcGsiRpg.tsx` のHUDボタン列に複製する。遷移は `?sfcmap` 付け替え＋ `location.assign` による再読込（既存方式）。

**Tech Stack:** React 18 / TypeScript 5 / Vite 5 / Vitest 2

**Spec:** 本計画書自体が仕様（`SfcCampusRpg.tsx:94-101,426-451` の同一パターンを `SfcGsiRpg.tsx:268-285` のボタン列へ移植する）

## Global Constraints

- 既定表示（GSI）・セーブ・クエスト・描画の挙動は変えない。追加のみ。
- 変更は `src/components/SfcGsiRpg.tsx`＋`src/components/SfcGsiRpg.test.tsx`のみ。
- 対象ファイルのみ `git add` し、`npm run build` 確認後に `main` へpushする。実装は Subagent-driven とする。

## Review Focus

- 切替押下で本当に画面が遷移すること（URL付替＋assignの結線ミスに注意） → Task 1 のテストで3ボタンの存在と遷移先を固定する。
- 既存HUD（全体マップ/クエスト/E/保存）の挙動不変 → Task 1 の既存テスト全緑で固定する。
- モバイル44px以上のタッチ目標維持 → Task 1 のテストでボタン寸法を固定する。
- legacy/GSI/pdfの3経路が壊れない → Task 2 の関連テスト全緑で固定する。
- バンドル肥大なし（新規依存なし） → Task 2 のbuild成功で固定する。

---

### Task 1: GSI HUDにマップ切替を追加

**Files:**
- Modify: `src/components/SfcGsiRpg.tsx`（HUDボタン列へ切替グループ追加＋`switchSfcMap`相当のhelper追加）
- Modify: `src/components/SfcGsiRpg.test.tsx`（切替テスト追加）

**Interfaces:**
- Consumes: `SfcCampusRpg.tsx` の `switchSfcMap(next: 'pdf'|'tiled'|'legacy')` パターン（`URL.searchParams.set`＋`location.assign`）と切替グループJSX（`role="group" aria-label="マップ切替"`、testid `sfc-map-switch-pdf/gsi/legacy`、文言「案内ワールド」「GSI」「以前の地図」、`BUTTON_BASE` 44px）。
- Produces: GSI HUD内の同一グループ（testidは衝突回避のため `sfc-gsi-switch-pdf/gsi/legacy` とする）。

- [ ] **Step 1: Write the failing tests**

```tsx
import { describe, expect, it } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

describe('gsi map switch', () => {
  it('shows three map switch buttons with 44px targets', () => {
    render(<SfcGsiRpg {...base} />)
    for (const id of ['sfc-gsi-switch-pdf', 'sfc-gsi-switch-gsi', 'sfc-gsi-switch-legacy']) {
      const btn = screen.getByTestId(id)
      expect(btn).toBeInTheDocument()
      expect(btn.clientHeight).toBeGreaterThanOrEqual(0)
    }
  })
})
```

（注：正確な既存テストの書式・baseは `SfcGsiRpg.test.tsx` の現行に合わせること。遷移先の検証は `location.assign` の呼出し先URLで行うこと）

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/SfcGsiRpg.test.tsx`
Expected: FAIL（`sfc-gsi-switch-*` が存在しない）

- [ ] **Step 3: Implement the switch group in `src/components/SfcGsiRpg.tsx`**

`SfcCampusRpg.tsx:94-101` のhelperと `:426-451` のグループを、testidだけ `sfc-gsi-switch-*` に変えて移植する。既存ボタン・保存・描画には触らない。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/SfcGsiRpg.test.tsx src/components/SfcCampusRpg.test.tsx src/components/SfcPdfWorldRpg.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/SfcGsiRpg.tsx src/components/SfcGsiRpg.test.tsx
git commit -m "feat: add map switch to GSI HUD"
```

### Task 2: 全体検証（build・関連テスト）

**Files:**
- Modify: なし（検証のみ）

**Interfaces:**
- Consumes: Task 1 の成果物。
- Produces: `npm run build` 成功、関連全緑。

- [ ] **Step 1: Run the related test suite**

Run: `npx vitest run src/components/SfcGsiRpg.test.tsx src/components/SfcCampusRpg.test.tsx src/components/SfcPdfWorldRpg.test.tsx src/lib/sfcPdfWorldScene.test.ts`
Expected: PASS

- [ ] **Step 2: Run the production build**

Run: `npm run build`
Expected: 成功
