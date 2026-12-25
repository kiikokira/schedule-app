# SFCマップ写真拡大＋横向きパネルアニメーション Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建物写真をパネル幅いっぱいに縦横比を保って大きく表示し、横向きの建物パネルにスライドイン／閉じる時のスライドアウトアニメーションを追加する。

**Architecture:** 写真は `BuildingPanelPhoto` のメイン画像スタイル変更のみ（共用コンポーネントのため両向きに効く）。パネルアニメーションは `SfcFinal25DRpg` 内の state（入場/退場）＋CSS transition（translateX）で実現し、ランドスケープモバイルの右側パネルに限定する。

**Tech Stack:** React + TypeScript（inline styles）、Vitest/jsdom。

**Spec:** docs/superpowers/specs/2026-12-25-sfc-map-photo-panel-animation-design.md

## Global Constraints
- `npm run build` 成功後にコミット。対象ファイルのみコミット。pushはコントローラが origin/main へ cherry-pick し Deploy 成功まで確認する（前回までの手順踏襲）。
- 写真は切り抜き・引き伸ばしをしない（`objectFit: 'contain'` 相当／幅100%＋height auto で縦横比維持）。最大高さ 300px。
- アニメーションはランドスケープモバイル（`isLandscapeMobile`）の右側パネルのみ。縦向きボトムシートとデスクトップパネルは無変更。
- `prefers-reduced-motion` 時はアニメーションなし（即時表示・即時退場）。
- 既存の削除UI（トグル/±/Dpad/HUD/キャラ/全体表示ボタン）は再追加しない。

## Review Focus
- 閉じるアニメーション中に別の建物がタップされた場合、退場タイマーが新しい選択を消してしまわないこと（Task 2でテスト）。
- パネルが開いた直後（入場途中）に「閉じる」を押しても固まらずに閉じること（Task 2）。
- 縦長写真（高さが上限300pxを超えるもの）が画面の大半を覆わないこと（Task 1、maxHeight制約）。
- reduced-motion 環境でタイマー待ちが発生せず即時動作すること（Task 2）。
- 横向き↔縦向きの回転でパネル種別が切り替わってもアニメーション状態が残留しないこと（Task 2）。

---

### Task 1: 写真をパネル幅いっぱいに大きく表示

**Files:**
- Modify: `src/components/SfcFinal25DRpg.tsx`（`BuildingPanelPhoto` のメイン画像スタイル、現行 `maxWidth:'100%', maxHeight:150, objectFit:'contain'`）
- Test: `src/components/SfcFinal25DRpg.test.tsx`

**Interfaces:**
- Consumes: 既存の `BuildingPanelPhoto`（`info.photoGallery` / `current.url` から画像URLを取得済み）。変更は表示スタイルのみ。
- Produces: メイン画像の style が `width:'100%'`, `height:'auto'`, `maxWidth:'100%'`, `maxHeight:300`, `objectFit:'contain'`, `margin:'0 auto'`, `display:'block'` であること（テストがこの形を前提にする）。

- [ ] **Step 1: Write the failing test**

既存の写真テスト（`sfc-final25d-panel-photo-img` を検証する箇所）に、メイン画像の style に `width: 100%` かつ `maxHeight: 300px` が含まれ、`objectFit: contain` のままであることを assert するケースを追加する。

- [ ] **Step 2: Run test to verify it fails**

`npx vitest run src/components/SfcFinal25DRpg.test.tsx` — 新アサーションが現行スタイル（maxHeight 150）で失敗することを確認。

- [ ] **Step 3: Implement**

`BuildingPanelPhoto` のメイン `<img>` の style を Produces 欄の形に変更する。サムネイル・キャプションは無変更。

- [ ] **Step 4: Run tests**

対象スイートがパスすることを確認。続けてフルテストとビルド（Step 5 と合わせて実施可）。

- [ ] **Step 5: Commit**

`git add src/components/SfcFinal25DRpg.tsx src/components/SfcFinal25DRpg.test.tsx`、メッセージ: `feat(sfc-map): 建物写真をパネル幅いっぱいに大きく表示`（auto-save の場合はそのコミットで可。無関係な dirty ファイルは含めない）。

### Task 2: 横向きパネルのスライドイン／スライドアウトアニメーション

**Files:**
- Modify: `src/components/SfcFinal25DRpg.tsx`（`panelStyle` のランドスケープ分岐、閉じるボタン処理、選択状態の保持）
- Test: `src/components/SfcFinal25DRpg.test.tsx`

**Interfaces:**
- Consumes: Task 1 完了後のコンポーネント。既存の `isLandscapeMobile`、`selectedBid`、`setSelectedBid`、パネルの `data-testid="sfc-final25d-panel"` と「閉じる」ボタン（`sfc-final25d-panel-close`）。
- Produces: ランドスケープモバイル時のパネルに `transition: transform 260ms ease-out` が付き、入場直後は `translateX(calc(100% + 24px))` から `translateX(0)` へ遷移する／閉じる押下時は `translateX(calc(100% + 24px))` へ遷移してから（250〜300ms後）選択解除される。縦向き・デスクトップでは transform なし（現状どおり）。

- [ ] **Step 1: Write the failing tests**

1. 横向きviewportで建物を選択 → パネルに transition と入場後の `translateX(0)` が付くこと。
2. 横向きで「閉じる」を押す → 直ちには消えず退場transformが付き、260ms相当のタイマー後にパネルが消えること（fake timers 使用）。
3. 退場中に別建物を選択 → 新しいパネルが残り、古いタイマーで消えないこと。
4. 縦向きでは transform が付かないこと（既存ボトムシートテストと整合）。

- [ ] **Step 2: Run tests to verify they fail**

`npx vitest run src/components/SfcFinal25DRpg.test.tsx` — 新アサーションが現行（アニメーション無し）で失敗することを確認。

- [ ] **Step 3: Implement**

設計書の Design 節どおり: 入場は選択変更時に退場状態をリセットし次フレームで表示状態にする。退場は閉じる押下で表示状態を落とし、タイマーで `setSelectedBid(null)` する（タイマーは ref で管理し、選択変更・向き変更・アンマウント時にキャンセル）。`prefers-reduced-motion` の場合は遷移時間を0とし退場タイマーも即時（既存の即時クローズと同等）にする。入場中（表示状態になる前）に閉じられた場合も、タイマーで確実に閉じること。

- [ ] **Step 4: Run tests**

対象スイート＋フルテスト＋ `npm run build` が成功することを確認。

- [ ] **Step 5: Commit**

`git add src/components/SfcFinal25DRpg.tsx src/components/SfcFinal25DRpg.test.tsx`、メッセージ: `feat(sfc-map): 横向きパネルにスライドイン/アウトアニメーションを追加`（auto-save の場合はそのコミットで可）。

## 完了条件
- 全テストとビルド成功。コントローラが cherry-pick push し Deploy 成功、配信サイトで写真拡大と横向きアニメーションを実描画確認する。
