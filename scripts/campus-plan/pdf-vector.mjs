import { readFileSync } from 'node:fs'
import { constants, inflateSync } from 'node:zlib'

const DELIM = /[\s/[\]()<>{}%]/
const MAX_FORM_DEPTH = 8
const EMPTY_STREAM = { dict: '', data: '' }

export function readPagePolygons(pdfPath, pageNumber = 1) {
  const doc = openDocument(readFileSync(pdfPath))
  const pagesNum = rootPagesNum(doc)
  const pageNum = pageNumbers(doc, pagesNum)[pageNumber - 1]
  if (pageNum === undefined) throw new Error(`page ${pageNumber} not found in ${pdfPath}`)

  const pageText = doc.getText(pageNum)
  const box = parseBox(pageText) ?? parseBox(doc.getText(pagesNum))
  if (!box) throw new Error(`MediaBox not found in ${pdfPath}`)

  const polys = []
  const env = { doc, out: polys, xobjects: xobjectMap(doc, resourcesOf(doc, pageText)), depth: 0 }
  interpret(contentOf(doc, pageText), env, [1, 0, 0, 1, 0, 0], [0, 0, 0])
  return { mediaBox: box, polys }
}

function openDocument(buf) {
  const s = buf.toString('latin1')
  const starts = new Map()
  const texts = new Map()
  const streams = new Map()

  for (const m of s.matchAll(/(\d+) 0 obj/g)) {
    const start = m.index + m[0].length
    const num = Number(m[1])
    starts.set(num, start)
    texts.set(num, s.slice(start, s.indexOf('endobj', start)))
  }

  function stream(num) {
    if (streams.has(num)) return streams.get(num)
    const text = texts.get(num) ?? ''
    const m = starts.has(num) ? text.match(/stream\r?\n/) : null
    let res = EMPTY_STREAM
    if (m) {
      const dict = text.slice(0, m.index)
      const dataStart = starts.get(num) + m.index + m[0].length
      const raw = buf.subarray(dataStart, s.indexOf('endstream', dataStart))
      let data = raw
      if (/FlateDecode/.test(dict)) {
        try {
          data = inflateSync(raw, { finishFlush: constants.Z_SYNC_FLUSH })
        } catch {
          data = Buffer.alloc(0)
        }
      }
      res = { dict, data: data.toString('latin1') }
    }
    streams.set(num, res)
    return res
  }

  for (const [num, t] of [...texts]) {
    if (!/\/Type\s*\/ObjStm/.test(t)) continue
    const { dict, data } = stream(num)
    const n = Number(dict.match(/\/N\s+(\d+)/)[1])
    const first = Number(dict.match(/\/First\s+(\d+)/)[1])
    const header = data.slice(0, first).trim().split(/\s+/).map(Number)
    for (let k = 0; k < n; k += 1) {
      const start = first + header[2 * k + 1]
      const end = k + 1 < n ? first + header[2 * k + 3] : data.length
      texts.set(header[2 * k], data.slice(start, end))
    }
  }

  return {
    s,
    getText: (num) => texts.get(num) ?? '',
    stream,
  }
}

function rootPagesNum(doc) {
  const roots = [...doc.s.matchAll(/\/Root\s+(\d+) 0 R/g)]
  if (roots.length === 0) throw new Error('PDF has no /Root')
  const catalog = Number(roots[roots.length - 1][1])
  return Number(doc.getText(catalog).match(/\/Pages\s+(\d+) 0 R/)[1])
}

function pageNumbers(doc, num) {
  const t = doc.getText(num)
  if (!/\/Type\s*\/Pages/.test(t)) return [num]
  const kids = t.match(/\/Kids\s*\[([^\]]*)\]/)
  if (!kids) return []
  return [...kids[1].matchAll(/(\d+) 0 R/g)].flatMap((k) => pageNumbers(doc, Number(k[1])))
}

function balanced(text, idx) {
  let depth = 0
  let j = idx
  while (j < text.length) {
    if (text[j] === '<' && text[j + 1] === '<') {
      depth += 1
      j += 2
    } else if (text[j] === '>' && text[j + 1] === '>') {
      depth -= 1
      j += 2
      if (depth === 0) return text.slice(idx, j)
    } else {
      j += 1
    }
  }
  return text.slice(idx)
}

function resourcesOf(doc, dictText) {
  const m = dictText.match(/\/Resources\s+(\d+) 0 R/)
  if (m) return doc.getText(Number(m[1]))
  const i = dictText.indexOf('/Resources')
  if (i >= 0) {
    const j = dictText.indexOf('<<', i)
    if (j >= 0) return balanced(dictText, j)
  }
  return ''
}

function xobjectMap(doc, resText) {
  let body = ''
  const m = resText.match(/\/XObject\s+(\d+) 0 R/)
  if (m) {
    body = doc.getText(Number(m[1]))
  } else {
    const i = resText.indexOf('/XObject')
    const j = i >= 0 ? resText.indexOf('<<', i) : -1
    if (j >= 0 && j - i < 20) body = balanced(resText, j)
  }
  return new Map(
    [...body.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+) 0 R/g)].map((mm) => [mm[1], Number(mm[2])]),
  )
}

function parseBox(text) {
  const m = text.match(/\/MediaBox\s*\[([^\]]+)\]/)
  return m ? m[1].trim().split(/\s+/).map(Number) : null
}

function matrixOf(dict) {
  const m = dict.match(/\/Matrix\s*\[([^\]]+)\]/)
  if (!m) return [1, 0, 0, 1, 0, 0]
  return m[1].trim().split(/\s+/).map(Number)
}

function contentOf(doc, pageText) {
  let refs = []
  const m = pageText.match(/\/Contents\s*\[([^\]]*)\]/)
  if (m) refs = [...m[1].matchAll(/(\d+) 0 R/g)].map((x) => Number(x[1]))
  else {
    const m2 = pageText.match(/\/Contents\s+(\d+) 0 R/)
    if (m2) refs = [Number(m2[1])]
  }
  return refs.map((r) => doc.stream(r).data).join('\n')
}

function tokenize(str) {
  const out = []
  const n = str.length
  let i = 0
  while (i < n) {
    const c = str[i]
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0') {
      i += 1
      continue
    }
    if (c === '%') {
      while (i < n && str[i] !== '\n' && str[i] !== '\r') i += 1
      continue
    }
    if (c === '(') {
      let depth = 1
      let j = i + 1
      while (j < n && depth > 0) {
        const ch = str[j]
        if (ch === '\\') {
          j += 2
          continue
        }
        if (ch === '(') depth += 1
        else if (ch === ')') depth -= 1
        j += 1
      }
      out.push({ t: 'str' })
      i = j
      continue
    }
    if (c === '<' && str[i + 1] === '<') {
      let depth = 0
      let j = i
      while (j < n) {
        if (str[j] === '<' && str[j + 1] === '<') {
          depth += 1
          j += 2
        } else if (str[j] === '>' && str[j + 1] === '>') {
          depth -= 1
          j += 2
          if (depth === 0) break
        } else {
          j += 1
        }
      }
      out.push({ t: 'dict' })
      i = j
      continue
    }
    if (c === '<') {
      const j = str.indexOf('>', i)
      out.push({ t: 'str' })
      i = j + 1
      continue
    }
    if (c === '[') {
      out.push({ t: '[' })
      i += 1
      continue
    }
    if (c === ']') {
      out.push({ t: ']' })
      i += 1
      continue
    }
    if (c === '/') {
      let j = i + 1
      while (j < n && !DELIM.test(str[j])) j += 1
      out.push({ t: 'name', v: str.slice(i + 1, j) })
      i = j
      continue
    }
    let j = i
    while (j < n && !DELIM.test(str[j])) j += 1
    const word = str.slice(i, j)
    if (word === '') {
      i += 1
      continue
    }
    i = j
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) out.push({ t: 'num', v: Number(word) })
    else out.push({ t: 'op', v: word })
  }
  return out
}

function mul(m, k) {
  return [
    m[0] * k[0] + m[1] * k[2],
    m[0] * k[1] + m[1] * k[3],
    m[2] * k[0] + m[3] * k[2],
    m[2] * k[1] + m[3] * k[3],
    m[4] * k[0] + m[5] * k[2] + k[4],
    m[4] * k[1] + m[5] * k[3] + k[5],
  ]
}

function curvePoints(p0, p1, p2, p3) {
  const pts = []
  for (let k = 1; k <= 6; k += 1) {
    const t = k / 6
    const u = 1 - t
    pts.push(
      [0, 1].map(
        (i) =>
          u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i],
      ),
    )
  }
  return pts
}

function toByte(v) {
  return Math.round(Math.min(1, Math.max(0, v)) * 255)
}

function interpret(content, env, ctm0, fill0) {
  let ctm = ctm0
  let fill = fill0
  const gstack = []
  let path = []
  let cur = null
  const tr = (x, y) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]
  const lastPt = () => (cur && cur.length ? cur[cur.length - 1] : tr(0, 0))
  const endPath = () => {
    path = []
    cur = null
  }
  const paint = () => {
    const subs = path.filter((p) => p.length >= 3)
    if (subs.length) env.out.push({ rgb: fill.map(toByte), subs })
    endPath()
  }
  const curveTo = (p1, p2, p3) => {
    const p0 = lastPt()
    if (!cur) {
      cur = [p0]
      path.push(cur)
    }
    cur.push(...curvePoints(p0, p1, p2, p3))
  }
  const drawForm = (name) => {
    const num = env.xobjects.get(String(name).slice(1))
    if (num === undefined || env.depth >= MAX_FORM_DEPTH) return
    const form = env.doc.stream(num)
    if (!/\/Subtype\s*\/Form/.test(form.dict)) return
    let xobjects = xobjectMap(env.doc, resourcesOf(env.doc, form.dict))
    if (xobjects.size === 0) xobjects = env.xobjects
    interpret(
      form.data,
      { ...env, xobjects, depth: env.depth + 1 },
      mul(matrixOf(form.dict), ctm),
      fill,
    )
  }

  const exec = (op, a) => {
    const v = a.filter((x) => typeof x === 'number')
    const tail = (k) => v.slice(-k)
    switch (op) {
      case 'q':
        gstack.push({ ctm, fill })
        break
      case 'Q': {
        const st = gstack.pop()
        if (st) {
          ctm = st.ctm
          fill = st.fill
        }
        break
      }
      case 'cm':
        if (v.length >= 6) ctm = mul(tail(6), ctm)
        break
      case 'rg':
        if (v.length >= 3) fill = tail(3)
        break
      case 'g':
        if (v.length >= 1) fill = [v[v.length - 1], v[v.length - 1], v[v.length - 1]]
        break
      case 'k':
        if (v.length >= 4) {
          const [c, mg, y, kk] = tail(4)
          fill = [(1 - c) * (1 - kk), (1 - mg) * (1 - kk), (1 - y) * (1 - kk)]
        }
        break
      case 'sc':
      case 'scn':
        if (v.length === 3 && a.length === 3) fill = v
        else if (v.length === 1 && a.length === 1) fill = [v[0], v[0], v[0]]
        break
      case 'm':
        if (v.length >= 2) {
          cur = [tr(...tail(2))]
          path.push(cur)
        }
        break
      case 'l':
        if (v.length >= 2) {
          const p = tr(...tail(2))
          if (cur) cur.push(p)
          else {
            cur = [p]
            path.push(cur)
          }
        }
        break
      case 'c':
        if (v.length >= 6) {
          const [x1, y1, x2, y2, x3, y3] = tail(6)
          curveTo(tr(x1, y1), tr(x2, y2), tr(x3, y3))
        }
        break
      case 'v':
        if (v.length >= 4) {
          const [x2, y2, x3, y3] = tail(4)
          curveTo(lastPt(), tr(x2, y2), tr(x3, y3))
        }
        break
      case 'y':
        if (v.length >= 4) {
          const [x1, y1, x3, y3] = tail(4)
          curveTo(tr(x1, y1), tr(x3, y3), tr(x3, y3))
        }
        break
      case 're':
        if (v.length >= 4) {
          const [x, y, w, h] = tail(4)
          path.push([tr(x, y), tr(x + w, y), tr(x + w, y + h), tr(x, y + h)])
          cur = null
        }
        break
      case 'f':
      case 'F':
      case 'f*':
      case 'B':
      case 'B*':
      case 'b':
      case 'b*':
        paint()
        break
      case 'S':
      case 's':
      case 'n':
        endPath()
        break
      case 'Do':
        drawForm(a[0])
        break
      default:
        break
    }
  }

  let args = []
  let arr = null
  for (const t of tokenize(content)) {
    if (t.t === '[') {
      arr = []
      continue
    }
    if (t.t === ']') {
      if (arr) args.push(arr)
      arr = null
      continue
    }
    if (t.t === 'op') {
      exec(t.v, args)
      args = []
      arr = null
      continue
    }
    const val = t.t === 'num' ? t.v : t.t === 'name' ? `/${t.v}` : null
    if (arr) arr.push(val)
    else args.push(val)
  }
}
