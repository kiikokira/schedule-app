# SFC 2.5Dマップ見やすさ改善（赤枠UI削除・横潰れ修正・横向き全体表示）

## Global Constraints
- 対象は SFC 2.5Dマップ画面のみ。`public/maps/sfc-final-2.5d.json`・投影パラメータ（meta.projection.params）は変更しない。
- ヘッダー（タイトル/一覧/全体表示）、方位コンパス、建物一覧・検索、施設情報パネルは残す（赤枠外）。
- 赤枠UIは全削除: 設備・案内記号トグル+説明、候補名を表示トグル+説明（左上）、拡大/縮小ボタン（右上）、十字ボタンDpad+経路案内ステータス（左下）、プレイヤーHUD全体（位置/スポーン/中心へ等、右下）。
- 設備・候補名は初期OFFのまま内部固定（UIからは切替不可）。プレイヤーはスポーン描画・PCキーボード移動・Enter/Eは従来どおり（モバイル入館ボタンはHUD削除に伴い消える。代わりに何も追加しない）。
- 横潰れ修正はカメラ/描画層のみ（焼き込み済み形状・JSONは不変）。均一スケール前提の既定を、水平方向のみ補正率で伸ばす方式に変える。
- `npm run build` 成功後にコミット。コミットは対象ファイルのみ。pushはコントローラが最後に main へ行う（AGENTS.md恒常指示）。

## Task 1: 赤枠UIの全削除（SfcFinal25DRpg.tsx）
- 削除対象（レンダリング）: `sfc-final25d-navigation-status`、`sfc-final25d-controls`（設備/候補トグルと注記）、`sfc-final25d-zoom-controls`（+/-）、`sfc-dpad` の描画（SfcFinal25DRpg内でのみ）、`sfc-final25d-player-hud` 全体（中心へ/入館/退出ボタン含む）。
- 残す: ヘッダー、コンパス、canvas、選択パネル、一覧、loading/error、館内モード時オーバーレイ自体は維持（ただしDpad/HUDが無いため館内は従来の館内マップ表示のみ）。
- 不要になった import/定数/状態（equipmentOn/showCandidateLabels の state、`isShortViewport`/`compactControls` のみで使う箇所、SfcDpad, NAVIGATION_ROUTING_ENABLED, MAP_OVERLAY_BTN, SPAWN_STATUS_TEXT, hudActionButtonStyle 等）は、参照が無くなったものから整理する。`refreshLabels` 依存配列やラベル生成（候補OFF固定）は壊さない。
- canvas の aria-label から十字ボタン言及を外す。
- テスト: `SfcFinal25DRpg.test.tsx` で削除UIの存在を前提にしたテストは「存在しないこと」または削除に置き換える。HUD/トグル/Dpad/zoom/経路ステータスに依存したアサーションを一掃し、ヘッダー・一覧・パネル・fit 等の残存機能テストは維持する。全テスト通過。

## Task 2: 横潰れ補正＋スマホ横向きで全体表示
### 横潰れ補正（sfcFinal25DProjection.ts / sfcFinal25DView.ts）
- 原因: 焼き込み投影では world北軸が画面+X方向に約1.58/world単位、world東軸は約1.98/world単位で、建物フットプリントが縦長＝横に潰れて見える。
- `FINAL25D_HORIZONTAL_COMPENSATION` を sfcFinal25DProjection.ts に定義する（値の根拠: production params から東軸長/北軸長の比。テストで params から導出した比と一致することを検証する）。
- `mapToCanvas` の x に補正率を掛け、`canvasToMap` で割る。`computeFitScale` は有効幅 `mapW*補正率` で計算。`clampCamera` の halfW、`panCamera` の x、`zoomCameraAt` の x 逆算も補正率で割る。
- View の `render()` でキャッシュ描画と遮蔽建物再描画の `ctx.scale(cam.scale, cam.scale)` を `ctx.scale(cam.scale*補正率, cam.scale)` にする。ピンチ処理の cx 逆算も補正率で割る。
- Art の選択ハイライト・PlayerArt は既に `mapToCanvas` 経由なので無変更で追随するはず。ラベル配置も `mapToCanvas` 経由。
- invalidate 厳禁: `drawFinal25DBase` のキャッシュ描画（論理座標）は変更しない（表示時のみ伸ばす）。

### 横向き全体表示（sfcFinal25DView.ts）
- 初期表示時、viewport が横長（width>height）の場合はプレイヤー自動フォーカス（intro 2.2倍ズーム）を行わず、全体fitのままにする（followPlayer=false、controlsReady）。
- 縦→横へリサイズで横長になった場合も、全体fitに戻す（fitMode=true 相当。intro中なら打ち切る）。横→縦では従来動作（fit中は再fit、zoom中は追随/クランプ維持）。
- これにより横向きでは中等部・高等部側から看護医療学部棟側まで map 全範囲（fitCamera の対象）が収まる。

### テスト
- Projection: 補正率が production params の軸長比と一致、fit で四隅が画面内に収まる（横長viewport含む）、zoomアンカー固定・panクランプ・round-trip が補正下でも成立、横長fitで全体が収まること。
- View: 横長viewportで初期カメラがfit（scale≈fitScale）であること、縦→横リサイズでfitに戻ること。既存の縦向き既定テストは不変で通ること。
- Component テストで影響が出たアサーションは補正後の座標系に合わせて更新する（直すのはアサーションの期待値・前提のみで、機能は削らない）。

## 完了条件
- 対象テスト（SfcFinal25DRpg, sfcFinal25DView, sfcFinal25DProjection, sfcFinal25DArt, sfcFinal25DPlayerArt）と `npm run build` が成功。
- 変更は対象ファイルのみコミットし、main へ push する。
