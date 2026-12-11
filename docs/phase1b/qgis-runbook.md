# qgis_process 呼び出し方式（フルパス・ dry-run 用メモ）

> 実データ処理はGML取得後に行う。現段階では `--version` と `list` の読み取り確認のみ許可。
> PATH未登録のためフルパスで呼ぶ。

- 実行ファイル： `C:\Program Files\QGIS 3.44.16\bin\qgis_process-qgis-ltr.bat`
- 実体： `C:\Program Files\QGIS 3.44.16\apps\qgis-ltr\bin\qgis_process.exe`
- バージョン確認： `"<bat>" --version`
- アルゴリズム一覧： `"<bat>" list`
- 再投影（取得後）： `"<bat>" run native:reprojectlayer -- INPUT=<in> TARGET_CRS=EPSG:6677 OUTPUT=<out>`
- 切り出し（取得後）： `"<bat>" run native:clip -- INPUT=<in> OVERLAY=<bbox> OUTPUT=<out>`
- ジオメトリ修正（取得後）： `"<bat>" run native:fixgeometries -- INPUT=<in> OUTPUT=<out>`
- 注意：
  - JGD2011⇔JGD2024間の水平 datum 変換は行わない（水平は同一）。
  - 地理→平面直角IX系への変換は1回のみ。
  - 原本GMLは変更せず、出力は別ファイルにする。
