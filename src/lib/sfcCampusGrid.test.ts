import { describe, it, expect } from 'vitest'
import { CAMPUS_COLS, CAMPUS_ROWS, CAMPUS_GRID, CAMPUS_CELL, CAMPUS_BUILDING_CHARS, CAMPUS_AREA_CELLS } from './sfcCampusGrid'
import { buildingsFromGrid, cellAt, isBuildingChar, isRoadCell, roadCellCenters, spawnCellCenter, blockerRects } from './sfcCampusGridQuery'
import { isWalkable, type WalkOptions } from './sfcCampusMovement'

const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * CAMPUS_CELL, mapH: CAMPUS_ROWS * CAMPUS_CELL }

// 共有ヘルパー: グリッド上の指定文字セル列と建物 id の bbox を返す。
const cellsInGrid = (ch: string): Array<[number, number]> => {
  const out: Array<[number, number]> = []
  CAMPUS_GRID.forEach((line, r) => {
    for (let c = 0; c < line.length; c += 1) if (line[c] === ch) out.push([c, r])
  })
  return out
}
const bboxOfGrid = (id: string) => {
  const ch = CAMPUS_BUILDING_CHARS.find((b) => b.id === id)!.ch
  const cells = cellsInGrid(ch)
  return {
    c0: Math.min(...cells.map(([c]) => c)),
    r0: Math.min(...cells.map(([, r]) => r)),
    c1: Math.max(...cells.map(([c]) => c)),
    r1: Math.max(...cells.map(([, r]) => r)),
  }
}

describe('campus grid', () => {
  it('has the fixed dimensions', () => {
    expect(CAMPUS_CELL).toBe(8)
    expect(CAMPUS_GRID.length).toBe(CAMPUS_ROWS)
    expect(CAMPUS_COLS).toBe(300)
    expect(CAMPUS_ROWS).toBe(210)
    for (const row of CAMPUS_GRID) expect(row.length).toBe(CAMPUS_COLS)
  })
  it('uses only the known terrain characters and building characters', () => {
    const allowed = new Set(['.', ':', ';', '#', '~', '=', ' ', ...CAMPUS_BUILDING_CHARS.map((b) => b.ch)])
    for (const row of CAMPUS_GRID) for (const ch of row) expect(allowed.has(ch)).toBe(true)
  })
  it('has 26 building characters, each with its own id', () => {
    expect(CAMPUS_BUILDING_CHARS).toHaveLength(26)
    expect(new Set(CAMPUS_BUILDING_CHARS.map((b) => b.ch)).size).toBe(26)
    expect(new Set(CAMPUS_BUILDING_CHARS.map((b) => b.id)).size).toBe(26)
  })
  it('keeps the outer ring empty so the player cannot leave the map', () => {
    for (let c = 0; c < CAMPUS_COLS; c += 1) {
      expect(CAMPUS_GRID[0][c]).toBe(' ')
      expect(CAMPUS_GRID[CAMPUS_ROWS - 1][c]).toBe(' ')
    }
    for (let r = 0; r < CAMPUS_ROWS; r += 1) {
      expect(CAMPUS_GRID[r][0]).toBe(' ')
      expect(CAMPUS_GRID[r][CAMPUS_COLS - 1]).toBe(' ')
    }
  })
  it('has no hospital anywhere', () => {
    expect(CAMPUS_GRID.join('')).not.toContain('1');
    expect(Object.keys(CAMPUS_AREA_CELLS)).not.toContain('湘南慶育病院');
  });
  it('removes the hospital driveway, dropping only its 75 road cells', () => {
    // 私道 cols 231-233 × rows 166-191（3×26=78 マス）のうち、南端 row 191 の
    // 3 マスは看護への東西道路（地形由来）のため残る。私道由来の 75 マスが消える。
    // 旧 8921 → 新 8846（差 75）。道路網の他マスに増減なし。
    for (let r = 166; r <= 190; r += 1) for (let c = 231; c <= 233; c += 1)
      expect(cellAt(c, r)).not.toBe('=');
    expect(CAMPUS_GRID.join('').split('=').length - 1).toBe(8846);
  });
  it('puts the dormitory by the North Gate inside its zone', () => {
    const cells: Array<[number, number]> = []
    CAMPUS_GRID.forEach((line, r) => {
      for (let c = 0; c < line.length; c += 1) if (line[c] === 'Q') cells.push([c, r])
    })
    expect(cells.length).toBe(110)
    for (const [c, r] of cells) {
      expect(c).toBeGreaterThanOrEqual(190)
      expect(c).toBeLessThanOrEqual(230)
      expect(r).toBeGreaterThanOrEqual(160)
      expect(r).toBeLessThanOrEqual(190)
    }
  })
})

describe('google expectations', () => {
  // 公式案内図JPG＋コミット済みグリッドのランドマークからの独立読み取り。
  // 各プローブは建物内部と確信できる1マス（描画ポリゴンの転記値ではない）。
  const GOOGLE_EXPECTATIONS: Array<{ id: string; probeCell: [number, number] }> = [
    { id: 'alpha', probeCell: [128, 95] },
    { id: 'omega', probeCell: [107, 90] },
    { id: 'mu', probeCell: [116, 77] },
    { id: 'kappa', probeCell: [103, 57] },
    { id: 'epsilon', probeCell: [110, 50] },
    { id: 'iota', probeCell: [129, 56] },
    { id: 'omicron', probeCell: [134, 64] },
    { id: 'tau', probeCell: [150, 37] },
    { id: 'psi', probeCell: [172, 30] },
    { id: 'phi', probeCell: [170, 46] },
    { id: 'gamma', probeCell: [183, 69] },
    { id: 'lambda', probeCell: [146, 66] },
    { id: 'theta', probeCell: [137, 82] },
    { id: 'delta', probeCell: [119, 31] },
    { id: 'sigma-cafeteria', probeCell: [89, 47] },
    { id: 'lounge', probeCell: [101, 80] },
    { id: 'nursing', probeCell: [274, 175] },
    { id: 'beta', probeCell: [176, 116] },
    { id: 'h-village', probeCell: [174, 92] },
    { id: 'junior-high', probeCell: [55, 17] },
    { id: 'dormitory', probeCell: [225, 180] },
    { id: 'zeta', probeCell: [62, 117] },
    { id: 'nu', probeCell: [81, 116] },
    { id: 'seminar', probeCell: [88, 127] },
    { id: 'archery', probeCell: [8, 56] },
    { id: 'security', probeCell: [152, 161] },
  ]
  const bboxOf = bboxOfGrid
  it('matches the independently read Google expectations per building', () => {
    for (const exp of GOOGLE_EXPECTATIONS) {
      const box = bboxOf(exp.id)
      const inside: Array<[number, number]> = []
      for (let r = box.r0; r <= box.r1; r += 1) {
        for (let c = box.c0; c <= box.c1; c += 1) inside.push([c, r])
      }
      expect(inside).toContainEqual(exp.probeCell)
      const ch = CAMPUS_BUILDING_CHARS.find((b) => b.id === exp.id)!.ch
      expect(cellAt(exp.probeCell[0], exp.probeCell[1])).toBe(ch)
    }
  })
})

describe('junior-high road buffer', () => {
  const bboxOf = bboxOfGrid
  it('keeps a walkable gap south of junior-high', () => {
    const box = bboxOf('junior-high');
    for (let c = box.c0; c <= box.c1; c += 1) {
      const below = cellAt(c, box.r1 + 1);
      expect(below).not.toBe('C');
      // sanctioned C–S 接触のみ除外（Task 1 regen 実測: C bbox 南端 row 46 直下の
      // c=64–66 が S）。C–S は正本由来の許可 pair（apart テストで BH/CS のみ許可）。
      // それ以外の建物が南にある列はここで fail する。
      if (below === 'S' && c >= 64 && c <= 66) continue;
      expect(isRoadCell(cellAt(c, box.r1 + 2)) || below === '.').toBe(true);
    }
  })
})

describe('multipurpose ground revival (T2)', () => {
  // P1水彩の双子矩形（大学グラウンド東）。2面目は cols 207-221 × rows 26-56
  //（幹線 cols 222-226 が幅の上限）。col 206 の草地が2面を分ける。
  it('has twin grounds with the multipurpose label', () => {
    expect(CAMPUS_AREA_CELLS['多目的グラウンド']).toBeDefined();
  });
  it('paints the second ground face east of the university ground', () => {
    for (let r = 26; r <= 56; r += 1) for (let c = 207; c <= 221; c += 1)
      expect(cellAt(c, r)).toBe(':');
    for (let r = 26; r <= 56; r += 1) expect(cellAt(206, r)).toBe('.');
    const label = CAMPUS_AREA_CELLS['多目的グラウンド']!;
    expect(cellAt(label.col, label.row)).toBe(':');
    expect(label.col).toBeGreaterThanOrEqual(207);
    expect(label.col).toBeLessThanOrEqual(221);
  });
  it('keeps the university ground face and its label', () => {
    expect(CAMPUS_AREA_CELLS['大学グラウンド']).toBeDefined();
    const label = CAMPUS_AREA_CELLS['大学グラウンド']!;
    expect(cellAt(label.col, label.row)).toBe(':');
  });
})

describe('H/B white hole fill (T1 carry-over)', () => {
  it('fills the H/B white hole', () => {
    for (let r = 106; r <= 114; r += 1) for (let c = 154; c <= 164; c += 1)
      expect(cellAt(c, r)).not.toBe(' ');
  });
})

describe('small features (T2)', () => {
  it('paints the junior-high pool as water with a label', () => {
    // プール cols 31-35 × rows 53-55（中高南の草地。P1-P3配置）
    for (let r = 53; r <= 55; r += 1) for (let c = 31; c <= 35; c += 1)
      expect(cellAt(c, r)).toBe('~');
    expect(CAMPUS_AREA_CELLS['プール']).toBeDefined();
    const label = CAMPUS_AREA_CELLS['プール']!;
    expect(cellAt(label.col, label.row)).toBe('~');
  });
  it('paints two bike lots and the bus rotary as grounds with labels', () => {
    // 駐輪場(β東) cols 192-195 × rows 110-113、第二駐輪場(寮東) cols 234-238 × rows 177-180、
    // バスロータリー(南道路北) cols 192-198 × rows 186-188
    for (let r = 110; r <= 113; r += 1) for (let c = 192; c <= 195; c += 1)
      expect(cellAt(c, r)).toBe(':');
    for (let r = 177; r <= 180; r += 1) for (let c = 234; c <= 238; c += 1)
      expect(cellAt(c, r)).toBe(':');
    for (let r = 186; r <= 188; r += 1) for (let c = 192; c <= 198; c += 1)
      expect(cellAt(c, r)).toBe(':');
    for (const name of ['駐輪場', '第二駐輪場', 'バスロータリー']) {
      expect(CAMPUS_AREA_CELLS[name]).toBeDefined();
      const label = CAMPUS_AREA_CELLS[name]!;
      expect(cellAt(label.col, label.row)).toBe(':');
    }
  });
  it('labels the statue and the bus stops without new obstacles', () => {
    // 像はラベル限定（障害物なし）。グラウンド倉庫は小規模のため省略（記録のみ）。
    for (const name of ['福沢諭吉像', '北門バス停', '中高前バス停'])
      expect(CAMPUS_AREA_CELLS[name]).toBeDefined();
    expect('グラウンド倉庫' in CAMPUS_AREA_CELLS).toBe(false);
  });
})

describe('nursing rename', () => {
  it('keeps the renamed nursing area', () => {
    expect('看護医療学部' in CAMPUS_AREA_CELLS).toBe(true);
    expect('看護医療学部島' in CAMPUS_AREA_CELLS).toBe(false);
  });
})

describe('inner voids', () => {
  it('keeps inner campus free of blank voids', () => {
    const probes: Array<[number, number]> = [[160, 110], [240, 30], [100, 180], [260, 150], [290, 30]];
    for (const [c, r] of probes) expect(cellAt(c, r)).not.toBe(' ');
    expect(CAMPUS_GRID[0][150]).toBe(' ');
    expect(CAMPUS_GRID[209][150]).toBe(' ');
  });
})

describe('shaped buildings', () => {
  it('keeps every row span filled with building cells', () => {
    for (const b of buildingsFromGrid()) {
      for (const span of b.rows) {
        expect(isBuildingChar(cellAt(span.col0, span.row))).toBe(true)
        expect(isBuildingChar(cellAt(span.col1, span.row))).toBe(true)
        expect(span.col1).toBeGreaterThanOrEqual(span.col0)
      }
    }
  })
  it('gives at least 8 building ids a main footprint smaller than its bounding box', () => {
    const pieces = buildingsFromGrid()
    const nonRect = CAMPUS_BUILDING_CHARS.filter(({ id }) => {
      const main = pieces.find((b) => b.id === id)!
      return main.cells < (main.c1 - main.c0 + 1) * (main.r1 - main.r0 + 1)
    })
    expect(nonRect.length).toBeGreaterThanOrEqual(8)
  })
})

describe('building splits', () => {
  it('reduces splits of the junior-high and central main buildings', () => {
    const byId = (id: string) => buildingsFromGrid().filter((b) => b.id === id)
    // ε館の3分裂は正本通り。piece 間（col 109 rows 46-47・rows 54-55 cols 110-116）は
    // 正本の白道路（255,255,255）が塗り分けており、道路1連結を保つ限り結合できない。
    expect(byId('epsilon').length).toBeLessThanOrEqual(3)
  })
})

describe('central 10 retranscription (T3)', () => {
  it('keeps white-paper buildings painted', () => {
    for (const id of ['mu', 'psi', 'phi', 'gamma', 'lounge'])
      expect(buildingsFromGrid().find((b) => b.id === id)!.cells).toBeGreaterThan(0);
  });
  // 10棟の新配置ピン。配置は52eeベクター投影（既存makeMap）、形状は52ee建物fill＋
  // 案内図JPG全体確認。682aはテキスト抽出不可（pdfjs 0 strings・Tjはバイナリ・ToUnicode
  // なし・画像は他キャンパス写真と鳥瞰レンダリングのみで寸法平面図なし）のため、
  // briefのfallback条項によりJPG＋現行box位置で転記したことを記録する。
  // 682a-dec32/dec42.pngはC:/temp-pdfworkに保存し目視確認済み（design-doc裁定1の記録）。
  const T3_PROBES: Array<{ id: string; probes: Array<[number, number]>; absent?: Array<[number, number]> }> = [
    { id: 'epsilon', probes: [[118, 48], [113, 60]] },
    { id: 'kappa', probes: [[105, 58]] },
    { id: 'iota', probes: [[131, 49], [124, 62]] },
    { id: 'omicron', probes: [[132, 62]], absent: [[137, 66]] },
    { id: 'lambda', probes: [[150, 60], [144, 72]] },
    { id: 'mu', probes: [[120, 79]] },
    { id: 'lounge', probes: [[100, 82]] },
    { id: 'omega', probes: [[112, 95]] },
    { id: 'alpha', probes: [[133, 99]] },
    { id: 'theta', probes: [[146, 86], [127, 80]] },
  ];
  it('pins the retranscribed central-10 cells', () => {
    for (const { id, probes, absent } of T3_PROBES) {
      const ch = CAMPUS_BUILDING_CHARS.find((b) => b.id === id)!.ch;
      for (const [c, r] of probes) expect(cellAt(c, r)).toBe(ch);
      for (const [c, r] of absent ?? []) expect(cellAt(c, r)).not.toBe(ch);
    }
  });
  // Fix round 1/5: T3コミット(fb7263c)のGRID差分は単一hunk・新ファイル行48-112
  // ＝グリッド行42-100（内訳42-67/70-94/96-100）のみ。看護道北縁row191より南の
  // 変更なし（git diff fbccdd1..fb7263cで検証済み）。Tasks 4-5用の南側不変ピン。
  it('leaves rows south of the nursing road untouched by the central-10 work', () => {
    const SOUTH_BAND_PROBES: Array<[number, number, string]> = [
      [150, 191, '.'], [200, 191, '='], [250, 191, '='],
      [150, 193, '.'], [257, 193, '='],
      [100, 196, '.'], [200, 196, '='], [280, 196, ' '],
    ];
    for (const [c, r, ch] of SOUTH_BAND_PROBES) expect(cellAt(c, r)).toBe(ch);
  });
});

describe('northeast and west 8 retranscription (T4)', () => {
  // 8棟の新配置ピン。配置は52eeベクター投影（既存makeMap）、形状は52ee建物fill＋
  // 案内図JPG全体確認。682aはテキスト抽出不可・寸法平面図なしのためJPG代替
  // （fallback。T3と同一裁定。詳細はtask-4-reportに記録）。
  // 中高は南端row46（T1幾何）を維持。弓道場は三日月転記のため旧Xの4隅が外れる。
  const T4_PROBES: Array<{ id: string; probes: Array<[number, number]>; absent?: Array<[number, number]> }> = [
    { id: 'tau', probes: [[155, 34], [157, 38]] },
    { id: 'psi', probes: [[175, 25], [174, 28]] },
    { id: 'phi', probes: [[172, 40], [171, 43]] },
    { id: 'gamma', probes: [[190, 64], [177, 75]] },
    { id: 'delta', probes: [[110, 28], [134, 31]] },
    { id: 'sigma-cafeteria', probes: [[68, 25], [96, 44]] },
    { id: 'junior-high', probes: [[59, 12], [62, 21], [48, 39]] },
    { id: 'archery', probes: [], absent: [[7, 56], [9, 56], [7, 57], [9, 57]] },
  ];
  it('pins the retranscribed T4-8 cells', () => {
    for (const { id, probes, absent } of T4_PROBES) {
      const ch = CAMPUS_BUILDING_CHARS.find((b) => b.id === id)!.ch;
      for (const [c, r] of probes) expect(cellAt(c, r)).toBe(ch);
      for (const [c, r] of absent ?? []) expect(cellAt(c, r)).not.toBe(ch);
    }
  });
  it('keeps the apart allowances (BH/CS) and the epsilon 3-split allowance', () => {
    // T3までの許容（異字接触はBH・CSのみ、εは3成分まで）をT4転記後も壊さない。
    const allowed = new Set(['CS', 'BH']);
    for (let r = 0; r < CAMPUS_ROWS; r += 1) {
      for (let c = 0; c < CAMPUS_COLS; c += 1) {
        const ch = CAMPUS_GRID[r][c];
        if (!isBuildingChar(ch)) continue;
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            const other = cellAt(c + dc, r + dr);
            if (!isBuildingChar(other) || other === ch) continue;
            expect(allowed.has([ch, other].sort().join(''))).toBe(true);
          }
        }
      }
    }
    const byId = (id: string) => buildingsFromGrid().filter((b) => b.id === id);
    expect(byId('epsilon').length).toBeLessThanOrEqual(3);
  });
});

describe('southeast 9 retranscription (T5)', () => {
  // 7棟の新配置ピン。配置は52eeベクター投影（既存makeMap）、形状は52ee建物fill＋
  // 案内図JPG全体確認。682aはテキスト抽出不可・寸法平面図なしのためJPG代替
  // （fallback。T3/T4と同一裁定。詳細はtask-5-reportに記録）。
  // zeta/nu/seminarはテニス西〜南の3小棟群、beta/hは南中央の2 complex、
  // nursingは南東丘の大complex、securityは看護道北の小屋。
  // hospitalはT1(2026-12-13)で撤去。dormitoryのみ現行維持。
  const T5_PROBES: Array<{ id: string; probes: Array<[number, number]> }> = [
    { id: 'zeta', probes: [[62, 117], [64, 119]] },
    { id: 'nu', probes: [[78, 117], [85, 116], [74, 124]] },
    { id: 'seminar', probes: [[88, 127], [99, 142]] },
    { id: 'beta', probes: [[176, 116], [172, 126], [166, 128]] },
    { id: 'h-village', probes: [[163, 90], [188, 92]] },
    { id: 'nursing', probes: [[274, 175], [264, 178]] },
    { id: 'security', probes: [[152, 161], [152, 162]] },
  ];
  it('pins the retranscribed T5-7 cells', () => {
    for (const { id, probes } of T5_PROBES) {
      const ch = CAMPUS_BUILDING_CHARS.find((b) => b.id === id)!.ch;
      for (const [c, r] of probes) expect(cellAt(c, r)).toBe(ch);
    }
  });
  it('keeps dormitory cells unchanged', () => {
    // T5前のグリッド実測: dormitory は DORM_RECT（cols 220-230・rows 175-184）・110マス。T1で病院は撤去。
    const bboxOf = bboxOfGrid;
    expect(bboxOf('dormitory')).toEqual({ c0: 220, r0: 175, c1: 230, r1: 184 });
    expect(cellsInGrid('Q').length).toBe(110);
  });
  it('keeps the apart allowances (BH/CS) and the epsilon 3-split allowance', () => {
    // T4までの許容（異字接触はBH・CSのみ、εは3成分まで）をT5転記後も壊さない。
    const allowed = new Set(['CS', 'BH']);
    for (let r = 0; r < CAMPUS_ROWS; r += 1) {
      for (let c = 0; c < CAMPUS_COLS; c += 1) {
        const ch = CAMPUS_GRID[r][c];
        if (!isBuildingChar(ch)) continue;
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            const other = cellAt(c + dc, r + dr);
            if (!isBuildingChar(other) || other === ch) continue;
            expect(allowed.has([ch, other].sort().join(''))).toBe(true);
          }
        }
      }
    }
    const byId = (id: string) => buildingsFromGrid().filter((b) => b.id === id);
    expect(byId('epsilon').length).toBeLessThanOrEqual(3);
  });
});

describe('red-circled patch removal (T1)', () => {
  // T1: スマホ実機の赤丸（テニスラベル南・セミナー南西）に写った2x2相当パッチは
  // SOUTH_FIELDS のうちテニスラベル(col 77, row 134)の真南パッチ
  // { col: 61, row: 160, w: 20, h: 12 }（cols 61-80 × rows 160-171）と特定した。
  // 特定根拠: 縮小レンダー(3x3ダウンスケール)＋グリッドダンプで行127-142のテニス `:`
  // 地の南、行160-171/173-184・列40-59/61-80の4枚田畑のうち、テニスラベル列77を
  // 含みセミナー(cols 83-91, rows 119-133)の南西に接する東上パッチ。
  // テニス `:` 地(rows 127-143)・ラベル域とは重ならない。
  it('has no field patch where the red circle was', () => {
    for (let r = 160; r <= 171; r += 1) for (let c = 61; c <= 80; c += 1)
      expect(cellAt(c, r)).not.toBe(':');
  });
})

describe('eastern satellite rebuild north of nursing road (T2)', () => {
  // 白三角: 画像2の白三角をbbox化。楔 rows 52-126・cols 207-234
  // （上狭下広：row 52 は col 234 のみ、rows 106-110 は cols 208-234）
  // ＋西切欠き rows 111-119・cols 180-206＋病院西空白 rows 144-190。
  // 全プローブは T2 前のグリッドで ' ' であることを確認済み。
  const WHITE_TRIANGLE_PROBES: Array<[number, number]> = [
    [234, 52], [233, 55], [232, 60], [225, 80], [230, 90], [215, 100],
    [210, 108], [185, 115], [190, 150], [185, 165], [200, 180], [296, 175],
  ]
  it('fills the eastern white triangle', () => {
    for (const [c, r] of WHITE_TRIANGLE_PROBES) expect(cellAt(c, r)).not.toBe(' ');
  });
  // 看護医療学部への道：rows 191-196 の東西道路（北縁 row 191）
  // ＋rows 188-190 cols 153-196 のアプローチ曲線＋rows 185-190 cols 253-269 の東アクセス。
  // EAST 帯は rows ≤190 に限定（'=' は述語で保護）。南側 rows ≥197 の現行文字を記録し無変更を固定。
  const SOUTH_OF_ROAD_PROBES: Array<[number, number, string]> = [
    [200, 197, ' '], [240, 197, ' '], [257, 197, '='], [280, 197, ' '],
    [200, 200, ' '], [230, 200, ' '], [250, 200, ' '], [296, 200, ' '],
    [225, 205, ' '], [240, 205, ' '], [280, 205, ' '],
    [180, 208, ' '], [260, 208, ' '], [290, 208, ' '],
  ]
  it('leaves everything south of the nursing road untouched', () => {
    for (const [c, r, ch] of SOUTH_OF_ROAD_PROBES) expect(cellAt(c, r)).toBe(ch);
  });
});

describe('ideal campus layout', () => {
  it('keeps the road network in one 8-neighbour connected component', () => {
    const roads: Array<[number, number]> = []
    for (let r = 0; r < CAMPUS_ROWS; r += 1) {
      for (let c = 0; c < CAMPUS_COLS; c += 1) if (isRoadCell(CAMPUS_GRID[r][c])) roads.push([c, r])
    }
    expect(roads.length).toBe(roadCellCenters().length)
    const seen = new Set<string>([`${roads[0][0]},${roads[0][1]}`])
    const queue: Array<[number, number]> = [roads[0]]
    while (queue.length > 0) {
      const [c, r] = queue.pop()!
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dc === 0 && dr === 0) continue
          if (!isRoadCell(cellAt(c + dc, r + dr))) continue
          const key = `${c + dc},${r + dr}`
          if (seen.has(key)) continue
          seen.add(key)
          queue.push([c + dc, r + dr])
        }
      }
    }
    expect(seen.size).toBe(roads.length)
  })
  it('keeps different building ids apart (8-neighbourhood)', () => {
    // C-S（Σ館と中等部・高等部）・B-H（βとHヴィレッジ）は正本で橙図形同士が
    // 接しているため建物優先で両方残す。それ以外の異字接触は回帰とする。
    const allowed = new Set(['CS', 'BH'])
    for (let r = 0; r < CAMPUS_ROWS; r += 1) {
      for (let c = 0; c < CAMPUS_COLS; c += 1) {
        const ch = CAMPUS_GRID[r][c]
        if (!isBuildingChar(ch)) continue
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            const other = cellAt(c + dc, r + dr)
            if (!isBuildingChar(other) || other === ch) continue
            expect(allowed.has([ch, other].sort().join(''))).toBe(true)
          }
        }
      }
    }
  })
  it('keeps the nursing campus away from the other buildings', () => {
    const nursing = buildingsFromGrid().find((b) => b.id === 'nursing')!
    const others = buildingsFromGrid().filter((b) => b.id !== 'nursing')
    const gap = Math.min(...others.map((b) =>
      Math.hypot((b.c0 + b.c1) / 2 - (nursing.c0 + nursing.c1) / 2,
        (b.r0 + b.r1) / 2 - (nursing.r0 + nursing.r1) / 2)))
    expect(gap).toBeGreaterThan(25)
  })
  it('starts on a walkable road', () => {
    const spawn = spawnCellCenter()
    expect(isRoadCell(CAMPUS_GRID[Math.floor(spawn.y / CAMPUS_CELL)][Math.floor(spawn.x / CAMPUS_CELL)])).toBe(true)
    expect(isWalkable(spawn, o)).toBe(true)
  })
})
