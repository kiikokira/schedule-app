// SFCキャンパス図を 300×210 のマス目に分類する純粋関数群。
// 地形（陸地・道路・池・グラウンド）はPDFのベクター図形から分類する。
// 建物は BUILDING_POLYGONS（Googleマップ＋公式案内図JPGからの転記）からのみ描く。
// ファイルは読まない。入力は readPagePolygons の polys と、その mediaBox 以外の値だけ。

export const COLS = 300;
export const ROWS = 210;

export const MARKER_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 14, 8, 9, 10, 15, 16, 18, 23, 27, 24, 25, 22, 21, 20];

export const MARKER_IDS = [
  'alpha', 'omega', 'mu', 'kappa', 'epsilon', 'iota', 'omicron', 'tau', 'psi', 'phi', 'gamma', 'lambda',
  'theta', 'delta', 'sigma-cafeteria', 'lounge', 'nursing', 'beta', 'h-village', 'junior-high', 'dormitory',
  'zeta', 'nu', 'seminar',
];

export const BUILDING_TABLE = [
  { id: 'alpha', ch: 'A', name: 'Α本館' },
  { id: 'omega', ch: 'W', name: 'Ω大講義室棟' },
  { id: 'mu', ch: 'M', name: 'Μメディアセンター' },
  { id: 'kappa', ch: 'K', name: 'κ館' },
  { id: 'epsilon', ch: 'E', name: 'ε館' },
  { id: 'iota', ch: 'I', name: 'ι館' },
  { id: 'omicron', ch: 'O', name: 'ο館' },
  { id: 'tau', ch: 'Y', name: 'τ大学院棟' },
  { id: 'psi', ch: 'P', name: 'Ψ棟（クラブハウス棟）' },
  { id: 'phi', ch: 'F', name: 'Φ棟（クラブハウス棟）' },
  { id: 'gamma', ch: 'G', name: 'Γ館（体育館）' },
  { id: 'lambda', ch: 'L', name: 'λ館' },
  { id: 'theta', ch: 'T', name: 'Θ大講義室棟' },
  { id: 'delta', ch: 'D', name: 'Δ棟' },
  { id: 'sigma-cafeteria', ch: 'S', name: 'Σ館（生協・食堂）' },
  { id: 'lounge', ch: 'U', name: '学生ラウンジ' },
  { id: 'nursing', ch: 'N', name: '看護医療学部校舎' },
  { id: 'beta', ch: 'B', name: 'βヴィレッジ' },
  { id: 'h-village', ch: 'H', name: 'Hヴィレッジ' },
  { id: 'junior-high', ch: 'C', name: '中等部・高等部' },
  { id: 'dormitory', ch: 'Q', name: '湘南藤沢国際学生寮' },
  { id: 'zeta', ch: 'Z', name: 'Ζゼータ棟（研究棟）' },
  { id: 'nu', ch: 'J', name: 'ν棟' },
  { id: 'seminar', ch: 'R', name: 'セミナーハウス' },
  { id: 'archery', ch: 'X', name: '弓道場' },
  { id: 'security', ch: 'V', name: '警備室' },
];

// 看護医療学部校舎の予約域。単一真実源：neighborhood.mjs の森除外と
// build-campus-grid.mjs の nursing 期待bbox はここから導出する。
export const NURSING_BOX = { col0: 254, col1: 294, row0: 160, row1: 190 };

// 建物フットプリントの正規化ポリゴン表。Googleマップ＋公式案内図JPGからの転記。
// points は box 内の正規化座標。Task 2が検証・再生成で使う。
// 中心10棟（epsilon/iota/omicron/kappa/mu/lounge/omega/theta/alpha/lambda）は
// 2026-12-13に52eeベクター投影（既存makeMap換算・box原点）＋52ee建物fill形状＋案内図JPG
// 全体確認で転記し直したもの。北東＋西8棟（tau/psi/phi/gamma/delta/sigma-cafeteria/
// junior-high/archery）および南東7棟（zeta/nu/seminar/beta/h-village/nursing/
// security）も同日・同手順で転記し直したもの（中高は南端row46のT1幾何を維持）。
// 682aはテキスト抽出不可・寸法平面図なしのためJPG代替
// （fallback。詳細は .superpowers/sdd/2026-12-13-sfc-campus-source-remake/task-3-report.md
// および task-4-report.md・task-5-report.md）。全27棟の転記完了（hospitalはT1で撤去し26棟）。
// dormitoryは682a詳細なし・52ee番号マーカーなしのため現行維持
// （DORM_RECTと同一。rect不変）。hospitalはT1(2026-12-13)で撤去。
export const BUILDING_POLYGONS = {
  'alpha': { box: { col: 120, row: 89, w: 17, h: 13 }, points: [[0.7606,0.2892],[0.5718,0.2362],[0.5835,0.1638],[0.1347,0.0392],[0.0365,0.6415],[0.4665,0.7585],[0.45,0.86],[0.8071,0.9608],[0.8941,0.2692],[0.7782,0.1792]] },
  'omega': { box: { col: 99, row: 85, w: 17, h: 11 }, points: [[0.9447,0.3609],[0.8671,0.3364],[0.8818,0.2291],[0.3159,0.0427],[0.1924,0.1391],[0.1824,0.2273],[0.2882,0.2636],[0.1941,0.3091],[0.0588,0.5],[0.0529,0.6364],[0.1118,0.8],[0.1941,0.8636],[0.2706,0.8636],[0.3176,0.8464],[0.3394,0.83],[0.3594,0.81],[0.3776,0.7855],[0.5947,0.8573],[0.5888,0.8973],[0.8594,0.9864]] },
  'mu': { box: { col: 110, row: 72, w: 14, h: 11 }, points: [[0.9014,0.4973],[0.9071,0.2545],[0.7336,0.1736],[0.1514,0.0164],[0.0236,0.7818],[0.06,0.7918],[0.6107,0.9409],[0.7871,0.8455],[0.8471,0.4836],[0.8721,0.49],[0.8857,0.5091]] },
  'kappa': { box: { col: 99, row: 54, w: 8, h: 8 }, points: [[0.8087,0.935],[0.0488,0.7725],[0.2125,0.0025],[0.9725,0.1638]] },
  'epsilon': { box: { col: 101, row: 44, w: 19, h: 20 }, points: [[0,0],[1,0],[1,0.45],[0.8421,0.45],[0.8421,1],[0.4737,1],[0.4737,0.45],[0,0.45]] },
  'iota': { box: { col: 120, row: 48, w: 21, h: 18 }, points: [[0.119,0.0556],[0.6667,0.0444],[0.9524,0.25],[0.8952,0.6111],[0.381,0.6278],[0.3571,1],[0.0238,1],[0.0762,0.5833]] },
  'omicron': { box: { col: 130, row: 60, w: 9, h: 9 }, points: [[0.7611,0.91],[0.0856,0.7656],[0.2311,0.0811],[0.9067,0.2256]] },
  'tau': { box: { col: 143, row: 32, w: 15, h: 12 }, points: [[0.7207,0.1183],[0.6587,0.1025],[0.5767,0.0892],[0.4793,0.08],[0.374,0.0758],[0.264,0.0783],[0.156,0.0875],[0.1873,0.3092],[0.0453,0.6092],[0.0567,0.6192],[0.068,0.6292],[0.08,0.6392],[0.0913,0.6492],[0.1033,0.6592],[0.1153,0.6683],[0.066,0.7767],[0.16,0.8],[0.1927,0.7283],[0.262,0.7767],[0.3293,0.8217],[0.3933,0.86],[0.452,0.8925],[0.504,0.9175],[0.546,0.935],[0.636,0.9492],[0.7227,0.9342],[0.8027,0.8925],[0.8713,0.8267],[0.9253,0.7408],[0.96,0.6358],[0.9713,0.5233],[0.9593,0.415],[0.926,0.315],[0.874,0.2292],[0.8047,0.1617]] },
  'psi': { box: { col: 171, row: 24, w: 6, h: 14 }, points: [[0.8683,0.1],[0.425,0.0593],[0.0017,0.9143],[0.4433,0.9543]] },
  'phi': { box: { col: 167, row: 39, w: 6, h: 14 }, points: [[0.57,0.9743],[0.1267,0.9343],[0.555,0.07],[0.9983,0.11]] },
  'gamma': { box: { col: 177, row: 61, w: 14, h: 18 }, points: [[0.7557,1],[0.0021,0.88],[0.2336,0.0306],[0.9879,0.1556]] },
  'lambda': { box: { col: 141, row: 58, w: 10, h: 18 }, points: [[0.26,0.0222],[0.99,0.0889],[0.85,0.4611],[0.785,0.6278],[0.785,0.9683],[0.046,0.8967],[0.177,0.5544],[0.24,0.3889]] },
  'theta': { box: { col: 124, row: 75, w: 25, h: 17 }, points: [[0.096,0.0118],[0.604,0.1176],[0.97,0.2312],[0.9464,0.3947],[0.86,0.9882],[0.56,0.9118],[0.504,0.7971],[0.42,0.6118],[0.348,0.6118],[0.024,0.5059],[0.07,0.1847]] },
  'delta': { box: { col: 104, row: 28, w: 31, h: 7 }, points: [[0.0645,0],[0.2258,0],[0.5161,0.1429],[0.5161,0.2857],[0.9677,0.2857],[0.9677,0.4286],[1,0.4286],[1,0.8571],[0.9677,0.8571],[0.9677,1],[0.7097,1],[0.7097,0.8571],[0,0.8571],[0,0.4286],[0.1935,0.4286],[0.1935,0.2857],[0.0645,0.2857]] },
  'sigma-cafeteria': { box: { col: 49, row: 22, w: 48, h: 31 }, points: [[0.0417,0],[0.1667,0],[0.25,0.0323],[0.25,0.0645],[0.3542,0.0645],[0.3542,0.0968],[0.4167,0.0968],[0.4167,0.129],[0.3958,0.129],[0.3958,0.2581],[0.3333,0.2581],[0.3333,0.2903],[0.3542,0.2903],[0.3542,0.3226],[0.375,0.3226],[0.375,0.4194],[0.3542,0.4194],[0.3542,0.5806],[0.3333,0.5806],[0.3333,0.6774],[0.9375,0.6774],[0.9375,0.7097],[1,0.7097],[1,0.9032],[0.7708,0.9032],[0.7708,0.9355],[0.75,0.9355],[0.75,0.9677],[0.7083,0.9677],[0.7083,1],[0.6875,1],[0.6875,0.8387],[0.2083,0.8387],[0.2083,0.8065],[0.2292,0.8065],[0.2292,0.6774],[0.25,0.6774],[0.25,0.5161],[0.125,0.5161],[0.125,0.4839],[0.0417,0.4839],[0.0417,0.4194],[0,0.4194],[0,0.3226],[0.0208,0.3226],[0.0208,0.1613],[0.0417,0.1613]] },
  'lounge': { box: { col: 98, row: 77, w: 7, h: 8 }, points: [[0.9471,0.4575],[0.8414,0.895],[0.6671,0.8625],[0.4671,0.8262],[0.4614,0.8513],[0.4643,0.855],[0.4671,0.8588],[0.47,0.8637],[0.4729,0.8688],[0.4743,0.8737],[0.4743,0.88],[0.4729,0.8912],[0.4671,0.9012],[0.46,0.91],[0.45,0.9162],[0.4386,0.9213],[0.4243,0.9225],[0.4114,0.9213],[0.4,0.9162],[0.39,0.91],[0.3829,0.9012],[0.3771,0.8912],[0.3757,0.88],[0.3771,0.8712],[0.38,0.8625],[0.3843,0.855],[0.39,0.8488],[0.3986,0.8438],[0.4071,0.84],[0.4129,0.8163],[0.0871,0.755],[0.2457,0.1037],[0.7457,0.1962],[0.6943,0.4113]] },
  // T5(2026-12-13): 52ee投影box[256,165,34,23]・33点fill単一輪郭（西首の窄みは
  // 52ee正本通りのため関節を許容）。小ring（8点）は大ring内側のため単一輪郭で包含。
  'nursing': { box: { col: 256, row: 165, w: 34, h: 23 }, points: [[0.8782,0.1165],[0.7103,0.3917],[0.5647,0.1978],[0.5912,0.1543],[0.4788,0.0043],[0.1929,0.4735],[0.2571,0.5587],[0.2488,0.57],[0.1547,0.5996],[0.1465,0.5435],[0.0138,0.5852],[0.0218,0.6413],[0.0232,0.6513],[0.0324,0.7152],[0.2682,0.6261],[0.2879,0.6],[0.3056,0.6235],[0.3329,0.66],[0.3153,0.6883],[0.4074,0.8109],[0.4247,0.7822],[0.4521,0.8183],[0.5447,0.9417],[0.5638,0.967],[0.9906,0.2661]] },
  // T5(2026-12-13): 52ee投影box[163,95,25,40]・7fillのunion＋最短橋渡しで単一輪郭化
  // （北 lobe 3fill・南 lobe 4fill。東帯はβ#6-β#5継目、西帯はβ#3-β#0継目）。
  'beta': { box: { col: 163, row: 95, w: 25, h: 40 }, points: [[0.2212,0.0193],[0.6736,0.1118],[0.9996,0.207],[0.9168,0.3178],[0.74,0.425],[0.7996,0.7145],[0.66,0.907],[0.6052,0.9828],[0.4484,0.9388],[0.1848,0.9515],[0.0392,0.9448],[0.036,0.7635],[0.046,0.6808],[0.2176,0.6888],[0.4028,0.606],[0.4316,0.5145],[0.48,0.425],[0.4644,0.2253],[0.1384,0.1303]] },
  // T5(2026-12-13): 52ee投影box[158,85,36,13]・4fillのunion＋最短橋渡しで単一輪郭化。
  // h#6（[692,474,735,530]・gammaマーカー最近傍）はgamma側のため除外。
  'h-village': { box: { col: 158, row: 85, w: 36, h: 13 }, points: [[0.1972,0.0008],[0.3197,0.1538],[0.3472,0.2308],[0.4039,0.1423],[0.645,0.3215],[0.7308,0.2715],[0.9722,0.4508],[0.9369,0.8146],[0.6958,0.6354],[0.61,0.6854],[0.2367,0.6477],[0.1775,0.9992],[0.1522,0.9669],[0.0342,0.8146],[0.0092,0.7823],[0.0683,0.4308],[0.1239,0.1],[0.1614,0.0092]] },
  'junior-high': { box: { col: 17, row: 12, w: 54, h: 35 }, points: [[0.7407,0],[0.7963,0],[0.8889,0.0286],[0.8889,0.0571],[0.963,0.0571],[0.963,0.0857],[1,0.0857],[1,0.1143],[0.9815,0.1143],[0.9815,0.2571],[0.963,0.2571],[0.963,0.3143],[0.4815,0.3143],[0.4815,0.3429],[0.4444,0.3429],[0.4444,0.3714],[0.4074,0.3714],[0.4074,0.4],[0.3704,0.4],[0.3704,0.4571],[0.4074,0.4571],[0.4074,0.6],[0.3889,0.6],[0.3889,0.6286],[0.3704,0.6286],[0.3704,0.6857],[0.463,0.6857],[0.463,0.7143],[0.537,0.7143],[0.537,0.7429],[0.6111,0.7429],[0.6111,0.7714],[0.5926,0.7714],[0.5926,0.8],[0.6296,0.8],[0.6296,0.8286],[0.6111,0.8286],[0.6111,0.8571],[0.5926,0.8571],[0.5926,1],[0,1],[0,0.8857],[0.0185,0.8857],[0.0185,0.7429],[0.037,0.7429],[0.037,0.6],[0.0556,0.6],[0.0556,0.5714],[0.0926,0.5714],[0.0926,0.5143],[0.2037,0.5143],[0.2037,0.4857],[0.2222,0.4857],[0.2222,0.4571],[0.3148,0.4571],[0.3148,0.4286],[0.3519,0.4286],[0.3519,0.4],[0.2593,0.4],[0.2593,0.3714],[0.2963,0.3714],[0.2963,0.3429],[0.3148,0.3429],[0.3148,0.3143],[0.3519,0.3143],[0.3519,0.2857],[0.3889,0.2857],[0.3889,0.2571],[0.4259,0.2571],[0.4259,0.2286],[0.463,0.2286],[0.463,0.2],[0.5,0.2],[0.5,0.1714],[0.537,0.1714],[0.537,0.1429],[0.5741,0.1429],[0.5741,0.1143],[0.6111,0.1143],[0.6111,0.0857],[0.6296,0.0857],[0.6296,0.0571],[0.7407,0.0571]] },
  // T5(2026-12-13): 682a詳細平面なし・52ee番号マーカーなしのため現行維持
  // （DORM_RECTと同一。rect不変）。
  'dormitory': { box: { col: 220, row: 175, w: 11, h: 10 }, points: [[0,0],[1,0],[1,1],[0,1]] },
  // T5(2026-12-13): 52ee投影box[57,113,12,11]・平行四辺形単一fillを忠実転記。
  'zeta': { box: { col: 57, row: 113, w: 12, h: 11 }, points: [[0.9742,0.4473],[0.3117,0.9164],[0.0817,0.53],[0.7433,0.06]] },
  // T5(2026-12-13): 52ee投影box[71,114,17,14]・3fillのunion＋最短橋渡しで単一輪郭化。
  'nu': { box: { col: 71, row: 114, w: 17, h: 14 }, points: [[0.7771,0.0357],[0.9853,0.1479],[0.8929,0.4007],[0.6471,0.4286],[0.4741,0.4429],[0.2941,0.5714],[0.3135,0.7543],[0.2394,0.9564],[0.0018,0.8279],[0.0759,0.6257],[0.1471,0.3571],[0.2659,0.33],[0.3582,0.0771],[0.5665,0.19]] },
  // T5(2026-12-13): 52ee投影box[82,118,22,29]・3fillのunion＋帯橋で単一輪郭化
  // （E-F東帯・F-G帯橋。D-E境界は8接触なしを別途確認）。
  'seminar': { box: { col: 82, row: 118, w: 22, h: 29 }, points: [[0.3405,0.0262],[0.4655,0.0686],[0.3805,0.2134],[0.3182,0.2759],[0.3668,0.4372],[0.4545,0.5172],[0.5727,0.6107],[0.5205,0.7024],[0.7655,0.7852],[0.6695,0.9483],[0.7641,0.9803],[0.86,0.8169],[0.935,0.8424],[0.9577,0.8038],[0.8568,0.77],[0.8727,0.7434],[0.726,0.6934],[0.74,0.6672],[0.3636,0.6379],[0.2045,0.569],[0.0345,0.4417],[0.0918,0.3441],[0.1591,0.2241],[0.2555,0.171],[0.2659,0.1531],[0.2814,0.1266]] },
  'archery': { box: { col: 7, row: 54, w: 4, h: 4 }, points: [[0.3425,0.5875],[0.22,0.5975],[0.2525,0.985],[0.625,0.9575],[0.595,0.5675],[0.4725,0.5775],[0.465,0.51],[0.76,0.485],[0.7325,0.135],[0.035,0.1925],[0.0625,0.5425],[0.3375,0.52]] },
  // T5(2026-12-13): 52ee投影box[151,159,4,6]・12点小形を忠実転記。
  // 第2候補（[585,188,600,201]・警備anchorから29）は帰属先なしとして除外。
  'security': { box: { col: 151, row: 159, w: 4, h: 6 }, points: [[0.725,0.8133],[0.995,0.68],[0.3825,0.13],[0.1125,0.265],[0.4925,0.605],[0.4425,0.6317],[0.37,0.5683],[0.07,0.7183],[0.285,0.9117],[0.5875,0.7617],[0.515,0.6983],[0.5675,0.6717]] },
};

export const ANCHORS = {
  南門: [149, 534],
  北門: [667, 150],
  大学グラウンド: [731, 591],
  中高グラウンド: [259, 470],
  テニスコート: [379, 298],
  鴨池: [405, 479],
  弓道場: [160, 546],
  警備室: [616, 212],
  駐車場: [638, 126],
  バス停: [712, 128],
  看護医療学部: [960, 113],
};

// T2(2026-12-13): P1-P3小物・双子グラウンドのエリアラベル目標（グリッド座標＋期待文字）。
// 解決は build-campus-grid.mjs が neighborhood 適用後のグリッドで行う
// （双子 `:`・プール `~` は neighborhood で描くため buildGrid 時には存在しない）。
// 像はラベル限定（障害物なし）。グラウンド倉庫は小規模のため省略（記録のみ）。
// 看護医療学部への道より南（rows ≥191）の新規作り込みなし。
export const PROP_LABEL_TARGETS = [
  { name: '多目的グラウンド', col: 214, row: 41, ch: ':' },
  { name: 'プール', col: 33, row: 54, ch: '~' },
  { name: '駐輪場', col: 193, row: 111, ch: ':' },
  { name: '第二駐輪場', col: 236, row: 178, ch: ':' },
  { name: 'バスロータリー', col: 195, row: 187, ch: ':' },
  { name: '福沢諭吉像', col: 152, row: 70, ch: '.' },
  { name: '北門バス停', col: 169, row: 178, ch: '=' },
  { name: '中高前バス停', col: 13, row: 48, ch: '=' },
];

export const islandPolygon = [
  [661, 128], [662, 152], [690, 160], [702, 156], [706, 139], [758, 121.3], [940, 122.7],
  [941.7, 163.3], [960, 170], [992.7, 205.3], [1022.7, 210.7], [1047.3, 185], [1066.7, 190],
  [1006.7, 130], [983.3, 102], [961.7, 105], [950, 92.7], [940, 98.3], [940, 104],
  [751.7, 103.3], [740, 106], [720, 114], [698.3, 121.7],
];

const GREEN = '150,205,161';
const MARKER_FILLS = ['0,0,0', '35,24,21'];
const BUILDING_FILLS = ['250,190,70', '255,221,186'];
const CELL_OF_FILL = {
  '150,205,161': '.',
  '125,129,140': '.',
  '255,248,176': ':',
  '90,200,255': '~',
  '255,255,255': '=',
  '222,224,225': '=',
  '219,220,220': '=',
  '186,226,248': '=',
  '165,218,239': '=',
};
const MIN_AREA = 2;
const MIN_BUILDING_CELLS = 3;
const MIN_ROAD_CELLS = 3;
const AREA_KINDS = {
  南門: '=',
  北門: '=',
  大学グラウンド: ':',
  中高グラウンド: ':',
  テニスコート: ':',
  鴨池: '~',
  弓道場: 'X',
  警備室: 'V',
  駐車場: null,
  バス停: '=',
  看護医療学部: '=',
};

const keyOf = (rgb) => rgb.join(',');

const polyBBox = (subs) => {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of subs) for (const [x, y] of s) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
};

const polyArea = (subs) => {
  let sum = 0;
  for (const s of subs) for (let i = 0; i < s.length; i++) {
    const [x1, y1] = s[i];
    const [x2, y2] = s[(i + 1) % s.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum / 2);
};

const polyCentroid = (subs) => {
  let total = 0;
  let cx = 0;
  let cy = 0;
  for (const s of subs) {
    let a = 0;
    let x = 0;
    let y = 0;
    for (let i = 0; i < s.length; i++) {
      const [x1, y1] = s[i];
      const [x2, y2] = s[(i + 1) % s.length];
      const f = x1 * y2 - x2 * y1;
      a += f;
      x += (x1 + x2) * f;
      y += (y1 + y2) * f;
    }
    total += a / 2;
    cx += x / 6;
    cy += y / 6;
  }
  if (Math.abs(total) < 1e-9) {
    const box = polyBBox(subs);
    return [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  }
  return [cx / total, cy / total];
};

const pointInSubs = (subs, x, y) => {
  let inside = false;
  for (const s of subs) for (let i = 0, j = s.length - 1; i < s.length; j = i++) {
    const [xi, yi] = s[i];
    const [xj, yj] = s[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

const boundsOf = (shapes) => {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const subs of shapes) {
    const b = polyBBox(subs);
    box[0] = Math.min(box[0], b[0]);
    box[1] = Math.min(box[1], b[1]);
    box[2] = Math.max(box[2], b[2]);
    box[3] = Math.max(box[3], b[3]);
  }
  return box;
};

const makeMap = (box) => {
  const W = box[2] - box[0];
  const H = box[3] - box[1];
  const s = Math.max(W / (COLS - 8), H / (ROWS - 8));
  const ox = (COLS - W / s) / 2;
  const oy = (ROWS - H / s) / 2;
  const clamp = (v, max) => Math.min(max, Math.max(0, v));
  const center = (c, r) => [box[0] + (c + 0.5 - ox) * s, box[3] - (r + 0.5 - oy) * s];
  const colOf = (x) => Math.floor((x - box[0]) / s + ox);
  const rowOf = (y) => Math.floor((box[3] - y) / s + oy);
  const cellsIn = (subs) => {
    const b = polyBBox(subs);
    const c0 = clamp(colOf(b[0]), COLS - 1);
    const c1 = clamp(colOf(b[2]), COLS - 1);
    const r0 = clamp(rowOf(b[3]), ROWS - 1);
    const r1 = clamp(rowOf(b[1]), ROWS - 1);
    const out = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const [x, y] = center(c, r);
      if (pointInSubs(subs, x, y)) out.push(r * COLS + c);
    }
    return out;
  };
  return { s, center, colOf, rowOf, cellsIn };
};

export function findMarkers(polys) {
  const markers = [];
  polys.forEach((p, index) => {
    if (!MARKER_FILLS.includes(keyOf(p.rgb))) return;
    const points = p.subs.reduce((n, s) => n + s.length, 0);
    if (points !== 25) return;
    const [x0, y0, x1, y1] = polyBBox(p.subs);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 6.5 || w > 7.7 || h < 6.5 || h > 7.7) return;
    markers.push({ index, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
  });
  return markers;
}

export function markerIds(markers) {
  if (markers.length !== MARKER_IDS.length) {
    throw new Error(`番号マーカーは ${MARKER_IDS.length} 個のはずですが ${markers.length} 個でした`);
  }
  return markers.map((_, k) => MARKER_IDS[k]);
}

const charOfId = (id) => BUILDING_TABLE.find((b) => b.id === id).ch;

// 表ポリゴン用のレイキャスト（偶数奇数規則）。pointInSubs と同じ定義。
const pointInTablePolygon = (poly, x, y) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

// テニスコート（コミット済みグリッド実測の核心 cols 66-89 rows 127-143 に
// テニス緩衝1マス分の余白を加えた範囲）。ここの `:` は建物にしない。
const isTennisCourt = (c, r) => c >= 64 && c <= 91 && r >= 125 && r <= 145;

// 建物を BUILDING_POLYGONS の表からのみ描く。Task 2が検証・再生成で使う。
// 地形（芝・グラウンド・舗装）の上には描くが、以下は上書きしない。
// 池・陸地外・既存建物・テニスコート。建物描画は最後に行う
// （buildGrid では地形の後・道路整形の前に呼び、道路網は建物を避けて繋がる）。
// Task 1 ruling 2026-12-13: global/C-only `=`-exclusion rejected (zeroed/split buildings);
// road preservation = geometry (C south retreat).
export function paintBuildingsFromPolygons(grid) {
  for (const { id } of BUILDING_TABLE) {
    const entry = BUILDING_POLYGONS[id];
    if (!entry) continue;
    const ch = charOfId(id);
    const poly = entry.points.map(([nx, ny]) => [
      entry.box.col + nx * entry.box.w,
      entry.box.row + ny * entry.box.h,
    ]);
    const c0 = Math.max(0, Math.floor(entry.box.col));
    const c1 = Math.min(COLS - 1, Math.ceil(entry.box.col + entry.box.w));
    const r0 = Math.max(0, Math.floor(entry.box.row));
    const r1 = Math.min(ROWS - 1, Math.ceil(entry.box.row + entry.box.h));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * COLS + c;
        const cur = grid[i];
        if (cur !== '.' && cur !== ':' && cur !== '=') continue;
        if (cur === ':' && isTennisCourt(c, r)) continue;
        if (!pointInTablePolygon(poly, c + 0.5, r + 0.5)) continue;
        grid[i] = ch;
      }
    }
  }
  return grid;
}

const BUILDING_CHARS = new Set(BUILDING_TABLE.map((b) => b.ch));
const isBuildingChar = (ch) => BUILDING_CHARS.has(ch);

// グリッドに実際に現れた建物だけを、BUILDING_TABLE の順で返す。
export function buildingsPresent(rows) {
  const present = new Set();
  for (const row of rows) for (const ch of row) if (isBuildingChar(ch)) present.add(ch);
  return BUILDING_TABLE.filter((b) => present.has(b.ch)).map(({ ch, id, name }) => ({ ch, id, name }));
}

function components(g) {
  const seen = new Uint8Array(g.length);
  const comps = [];
  for (let start = 0; start < g.length; start++) {
    if (seen[start] || !isBuildingChar(g[start])) continue;
    const ch = g[start];
    const stack = [start];
    const cells = [];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop();
      cells.push(i);
      const r = Math.floor(i / COLS);
      const c = i % COLS;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= ROWS || cc >= COLS) continue;
        const j = rr * COLS + cc;
        if (!seen[j] && g[j] === ch) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    comps.push({ ch, cells });
  }
  return comps;
}

function settleBuildings(g) {
  // 異字が 8 近傍で接しても建物を残す。密集部で小さい側を `=` に変えると欠けができるため、
  // 3 マス未満の小片だけを道路に戻す。
  let changed = true;
  while (changed) {
    changed = false;
    for (const comp of components(g)) {
      if (comp.cells.length < MIN_BUILDING_CELLS) {
        for (const i of comp.cells) g[i] = '=';
        changed = true;
      }
    }
  }
}

const forEachNeighbour8 = (i, fn) => {
  const r = Math.floor(i / COLS);
  const c = i % COLS;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const rr = r + dr;
    const cc = c + dc;
    if ((dr || dc) && rr >= 0 && cc >= 0 && rr < ROWS && cc < COLS) fn(rr * COLS + cc);
  }
};

function roadComponents(g) {
  const seen = new Uint8Array(g.length);
  const comps = [];
  for (let s = 0; s < g.length; s++) {
    if (seen[s] || g[s] !== '=') continue;
    const cells = [s];
    seen[s] = 1;
    for (let k = 0; k < cells.length; k++) {
      forEachNeighbour8(cells[k], (j) => {
        if (!seen[j] && g[j] === '=') {
          seen[j] = 1;
          cells.push(j);
        }
      });
    }
    comps.push(cells);
  }
  return comps;
}

function grassPathToNetwork(g, sources, network) {
  const parent = new Map();
  const queue = [];
  for (const s of sources) {
    parent.set(s, -1);
    queue.push(s);
  }
  const touches = (i) => {
    let hit = false;
    forEachNeighbour8(i, (j) => { if (network[j]) hit = true; });
    return hit;
  };
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    if (touches(i)) {
      const path = [];
      for (let cur = i; g[cur] === '.'; cur = parent.get(cur)) path.push(cur);
      return path;
    }
    const r = Math.floor(i / COLS);
    const c = i % COLS;
    for (const [rr, cc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
      if (rr < 0 || cc < 0 || rr >= ROWS || cc >= COLS) continue;
      const j = rr * COLS + cc;
      if (g[j] === '.' && !parent.has(j)) {
        parent.set(j, i);
        queue.push(j);
      }
    }
  }
  return null;
}

function connectRoads(g) {
  const comps = roadComponents(g).sort((a, b) => b.length - a.length);
  if (!comps.length) return;
  const network = new Uint8Array(g.length);
  for (const i of comps[0]) network[i] = 1;
  for (const comp of comps.slice(1)) {
    const path = comp.length >= MIN_ROAD_CELLS ? grassPathToNetwork(g, comp, network) : null;
    if (!path) {
      for (const i of comp) g[i] = '.';
      continue;
    }
    for (const i of comp) network[i] = 1;
    for (const i of path) {
      g[i] = '=';
      network[i] = 1;
    }
  }
}

// テニス `:` と Z/J/R の間に 1 マスの `.`/`=` 緩衝を確保する。建物は削らない。
// `:` 側の付け替えで緩衝を作る。buildGrid の最後に 1 回だけ走らせ、建物配置・道路整形の後に緩衝が潰れないようにする。
const TENNIS_BUFFER_BUILDINGS = new Set(['Z', 'J', 'R']);
function ensureTennisBuffer(g) {
  const edge = [];
  for (let i = 0; i < g.length; i++) {
    if (g[i] !== ':') continue;
    let near = false;
    forEachNeighbour8(i, (j) => { if (TENNIS_BUFFER_BUILDINGS.has(g[j])) near = true; });
    if (near) edge.push(i);
  }
  for (const i of edge) g[i] = '.';
}

// 道路は 1〜2 マス幅のままだと人が通れないため、元の道路に 8 近傍で接する芝・グラウンドを 1 回だけ道路にする。
// 建物に接するマスは対象外にする。建物の翼や隙間の `.`/`:` を道路化すると建物が欠けるため。
// 建物・池・外・森は対象外のまま。
function widenRoads(g) {
  const grow = [];
  for (let i = 0; i < g.length; i++) {
    if (g[i] !== '=') continue;
    forEachNeighbour8(i, (j) => { if (g[j] === '.' || g[j] === ':') grow.push(j); });
  }
  for (const j of new Set(grow)) {
    let nearBuilding = false;
    forEachNeighbour8(j, (k) => { if (isBuildingChar(g[k])) nearBuilding = true; });
    if (!nearBuilding) g[j] = '=';
  }
}

function nearestCell(map, g, point, pred) {
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < g.length; i++) {
    if (!pred(g[i])) continue;
    const [x, y] = map.center(i % COLS, Math.floor(i / COLS));
    const d = Math.hypot(x - point[0], y - point[1]);
    if (d < bestDist) { best = i; bestDist = d; }
  }
  if (best < 0) return null;
  return { col: best % COLS, row: Math.floor(best / COLS) };
}

export function buildGrid({ polys, markers, markerIds: ids, islandPolygon: island, anchors }) {
  const greens = polys.filter((p) => keyOf(p.rgb) === GREEN).map((p) => p.subs);
  const landShapes = island.length ? [...greens, [island]] : greens;
  const map = makeMap(boundsOf(landShapes));

  const land = new Uint8Array(COLS * ROWS);
  for (const subs of landShapes) for (const i of map.cellsIn(subs)) land[i] = 1;

  const paint = new Array(COLS * ROWS).fill(null);
  for (const p of polys) {
    const k = keyOf(p.rgb);
    // 建物色の図形は地形に描かない。建物は BUILDING_POLYGONS の表からのみ描く。
    if (BUILDING_FILLS.includes(k)) continue;
    if (!(k in CELL_OF_FILL)) continue;
    if (polyArea(p.subs) < MIN_AREA) continue;
    const ch = CELL_OF_FILL[k];
    for (const i of map.cellsIn(p.subs)) paint[i] = ch;
  }

  const g = new Array(COLS * ROWS);
  for (let i = 0; i < g.length; i++) {
    g[i] = land[i] ? (paint[i] ?? '.') : ' ';
  }
  paintBuildingsFromPolygons(g);
  settleBuildings(g);
  connectRoads(g);
  widenRoads(g);
  ensureTennisBuffer(g);

  const rowsOf = () => {
    const rows = [];
    for (let r = 0; r < ROWS; r++) rows.push(g.slice(r * COLS, (r + 1) * COLS).join(''));
    return rows;
  };
  const buildings = buildingsPresent(rowsOf());

  const isRoad = (ch) => ch === '=';
  const pondShapes = polys.filter((p) => keyOf(p.rgb) === '90,200,255' && polyArea(p.subs) >= MIN_AREA);
  let pondX = 0;
  let pondY = 0;
  let pondA = 0;
  for (const p of pondShapes) {
    const a = polyArea(p.subs);
    const [x, y] = polyCentroid(p.subs);
    pondX += x * a;
    pondY += y * a;
    pondA += a;
  }
  const pondCenter = pondA ? [pondX / pondA, pondY / pondA] : anchors.鴨池;
  const gate = anchors.南門;
  const honkan = markers[ids.indexOf('alpha')];
  const spawn = gate ? nearestCell(map, g, gate, isRoad) : null;
  const namiki = gate && honkan
    ? nearestCell(map, g, [gate[0] + (honkan.cx - gate[0]) / 3, gate[1] + (honkan.cy - gate[1]) / 3], isRoad)
    : null;
  const kamoike = pondCenter ? nearestCell(map, g, pondCenter, (ch) => ch === '~') : null;

  const areas = {};
  for (const [name, kind] of Object.entries(AREA_KINDS)) {
    const point = anchors[name];
    if (!point) continue;
    const pred = kind === null ? () => true : (ch) => ch === kind;
    areas[name] = nearestCell(map, g, point, pred);
  }
  areas.並木道 = namiki;

  return {
    rows: rowsOf(),
    buildings,
    cells: { namiki, kamoike, spawn, areas },
  };
}
