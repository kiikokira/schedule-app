// SFCキャンパス図（PDFのベクター図形）を 300×210 のマス目に分類する純粋関数群。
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
  { id: 'hospital', ch: '1', name: '湘南慶育病院' },
];

export const ANCHORS = {
  南門: [149, 534],
  北門: [667, 150],
  大学グラウンド: [731, 591],
  中高グラウンド: [259, 470],
  テニスコート: [379, 298],
  鴨池: [405, 479],
  弓道場: [160, 546],
  警備室: [616, 212],
  多目的グラウンド: [840, 630],
  駐車場: [638, 126],
  バス停: [712, 128],
  看護医療学部島: [960, 113],
};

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
const MARKER_MAX_DIST = 70;
const CLUSTER_GAP = 2;
const ARCHERY_SEED_MAX_DIST = 20;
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
  多目的グラウンド: '.',
  駐車場: null,
  バス停: '=',
  看護医療学部島: '=',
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

const distToEdges = (subs, x, y) => {
  let best = Infinity;
  for (const s of subs) for (let i = 0; i < s.length; i++) {
    const [ax, ay] = s[i];
    const [bx, by] = s[(i + 1) % s.length];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
  }
  return best;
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

const bboxGap = (a, b) => Math.hypot(
  Math.max(0, a[0] - b[2], b[0] - a[2]),
  Math.max(0, a[1] - b[3], b[1] - a[3]),
);

// 1 棟は道路で区切られた接する図形の集まりなので、外接矩形の間隔が CLUSTER_GAP 以下の図形を連結成分にまとめる
function clusterPieces(polys, indices) {
  const boxes = new Map(indices.map((i) => [i, polyBBox(polys[i].subs)]));
  const parent = new Map(indices.map((i) => [i, i]));
  const find = (i) => {
    while (parent.get(i) !== i) {
      parent.set(i, parent.get(parent.get(i)));
      i = parent.get(i);
    }
    return i;
  };
  for (let a = 0; a < indices.length; a++) {
    for (let b = a + 1; b < indices.length; b++) {
      const i = indices[a];
      const j = indices[b];
      if (bboxGap(boxes.get(i), boxes.get(j)) <= CLUSTER_GAP) parent.set(find(i), find(j));
    }
  }
  const groups = new Map();
  for (const i of indices) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(i);
  }
  return [...groups.values()];
}

function assignBuildings(polys, markers, ids, anchors) {
  const assigned = new Map();
  const candidates = [];
  polys.forEach((p, i) => {
    if (BUILDING_FILLS.includes(keyOf(p.rgb)) && polyArea(p.subs) >= MIN_AREA) candidates.push(i);
  });

  for (const [name, id] of [['弓道場', 'archery'], ['警備室', 'security']]) {
    const seed = anchors[name];
    if (!seed) continue;
    let best = -1;
    let bestArea = Infinity;
    for (const i of candidates) {
      if (pointInSubs(polys[i].subs, seed[0], seed[1])) {
        const a = polyArea(polys[i].subs);
        if (a < bestArea) { best = i; bestArea = a; }
      }
    }
    if (best < 0) {
      let bestDist = ARCHERY_SEED_MAX_DIST;
      for (const i of candidates) {
        const [gx, gy] = polyCentroid(polys[i].subs);
        const d = Math.hypot(gx - seed[0], gy - seed[1]);
        if (d <= bestDist) { best = i; bestDist = d; }
      }
    }
    if (best < 0) throw new Error(`${name}の建物の図形が見つかりません`);
    assigned.set(best, charOfId(id));
  }

  for (const group of clusterPieces(polys, candidates.filter((i) => !assigned.has(i)))) {
    // 接して並ぶ別々の建物は一つの塊になるため、マーカーを二つ以上含む塊は図形ごとに判定する
    const box = boundsOf(group.map((i) => polys[i].subs));
    const markersInside = markers.filter((m) => m.cx >= box[0] && m.cx <= box[2] && m.cy >= box[1] && m.cy <= box[3]).length;
    const units = markersInside > 1 ? group.map((i) => [i]) : [group];
    for (const unit of units) {
      let best = -1;
      let bestDist = Infinity;
      markers.forEach((m, k) => {
        for (const i of unit) {
          // 番号マーカーは建物の外に置かれることがあるため、距離は重心ではなく建物の辺までで測る
          const d = distToEdges(polys[i].subs, m.cx, m.cy);
          if (d < bestDist) { best = k; bestDist = d; }
        }
      });
      if (best >= 0 && bestDist <= MARKER_MAX_DIST) {
        for (const i of unit) assigned.set(i, charOfId(ids[best]));
      }
    }
  }
  return assigned;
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
  let changed = true;
  while (changed) {
    changed = false;
    for (const comp of components(g)) {
      if (comp.cells.length < MIN_BUILDING_CELLS) {
        for (const i of comp.cells) g[i] = '=';
        changed = true;
      }
    }
    const counts = new Map();
    for (const ch of g) if (isBuildingChar(ch)) counts.set(ch, (counts.get(ch) || 0) + 1);
    const victims = new Set();
    for (let i = 0; i < g.length; i++) {
      const a = g[i];
      if (!isBuildingChar(a)) continue;
      const r = Math.floor(i / COLS);
      const c = i % COLS;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= ROWS || cc >= COLS) continue;
        const j = rr * COLS + cc;
        const b = g[j];
        if (!isBuildingChar(b) || b === a) continue;
        victims.add(counts.get(a) <= counts.get(b) ? i : j);
      }
    }
    if (victims.size) {
      for (const i of victims) g[i] = '=';
      changed = true;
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

// 道路は 1〜2 マス幅のままだと人が通れないため、元の道路に 8 近傍で接する芝・グラウンドを 1 回だけ道路にする。建物・池・外・森は対象外。
function widenRoads(g) {
  const grow = [];
  for (let i = 0; i < g.length; i++) {
    if (g[i] !== '=') continue;
    forEachNeighbour8(i, (j) => { if (g[j] === '.' || g[j] === ':') grow.push(j); });
  }
  for (const j of grow) g[j] = '=';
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

  const buildingOf = assignBuildings(polys, markers, ids, anchors);
  const paint = new Array(COLS * ROWS).fill(null);
  const isBuildingIndex = (index) => BUILDING_FILLS.includes(keyOf(polys[index].rgb));
  const paintOrder = [...polys.keys()].sort((a, b) => Number(isBuildingIndex(a)) - Number(isBuildingIndex(b)));
  for (const index of paintOrder) {
    const p = polys[index];
    const k = keyOf(p.rgb);
    const isBuilding = isBuildingIndex(index);
    if (!isBuilding && !(k in CELL_OF_FILL)) continue;
    if (polyArea(p.subs) < MIN_AREA) continue;
    const ch = isBuilding ? (buildingOf.get(index) ?? '=') : CELL_OF_FILL[k];
    for (const i of map.cellsIn(p.subs)) paint[i] = ch;
  }

  const g = new Array(COLS * ROWS);
  for (let i = 0; i < g.length; i++) {
    g[i] = land[i] ? (paint[i] ?? '.') : ' ';
  }
  settleBuildings(g);
  connectRoads(g);
  widenRoads(g);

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
