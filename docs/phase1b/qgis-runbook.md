# qgis_process 呼び出し方式（フルパス・ dry-run 用メモ）

> 実データ処理はGML取得後に行う。現段階では `--version` と `list` の読み取り確認のみ許可。
> PATH未登録のためフルパスで呼ぶ。

- 実行ファイル： `C:\Program Files\QGIS 3.44.16\bin\qgis_process-qgis-ltr.bat`
- 実体： `C:\Program Files\QGIS 3.44.16\apps\qgis-ltr\bin\qgis_process.exe`
- バージョン確認： `"<bat>" --version`
- アルゴリズム一覧： `"<bat>" list`
- 再投影（取得後）： `"<bat>" run native:reprojectlayer -- INPUT=<in> TARGET_CRS=EPSG:6677 OUTPUT=<out>`
  - EPSG:6677（平面直角IX系）は候補。実ファイルのsrsName・作成日・仕様書（第5.3版3.1）を照合して確定すること
  - GeoJSONの座標順は [easting, northing]（RFC 7946）想定。変換後に既知点（SFC付近は概算で東⇔西が負の数万m、北⇔南が負の数万m）で符号・桁を確認すること
- 切り出し（取得後）： `"<bat>" run native:clip -- INPUT=<in> OVERLAY=<bbox> OUTPUT=<out>`
  - OVERLAYはポリゴンレイヤ。bbox座標値だけでは指定できないため、矩形ポリゴンを別途用意すること
- ジオメトリ修正（取得後）： `"<bat>" run native:fixgeometries -- INPUT=<in> OUTPUT=<out>`
- 注意：
  - JGD2011⇔JGD2024間の水平 datum 変換は行わない（水平は同一）。
  - 地理→平面直角IX系への変換は1回のみ。
  - 原本GMLは変更せず、出力は別ファイルにする。
  - ラスタライズ後の row 0 は北端（TiledのY-down・既存グリッドと同一）。origin は南西の最小角。
