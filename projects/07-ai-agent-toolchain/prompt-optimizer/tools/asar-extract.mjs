/* 从 Electron 的 app.asar 里列文件、按需提取。
   asar 头是两层 Pickle，不用精确记布局：几个候选偏移都试一遍，
   能 JSON.parse 成功且含 files 字段的那个就是对的。
   用法：
     node asar-extract.mjs list  <asar> [关键词]
     node asar-extract.mjs cat   <asar> <内部路径> [输出文件]
*/
import fs from 'node:fs'

const ASAR = process.argv[3]

if (!ASAR) {
  console.error('usage: node asar-extract.mjs <list|cat> <asar> [arg]')
  process.exit(1)
}

const buf = fs.readFileSync(ASAR)
const headerSize = buf.readUInt32LE(4)

function parseHeader() {
  const headerBuf = buf.slice(8, 8 + headerSize)
  const tries = [
    () => {
      const len = headerBuf.readUInt32LE(4)
      return headerBuf.slice(8, 8 + len).toString('utf8')
    },
    () => {
      const len = headerBuf.readUInt32LE(0)
      return headerBuf.slice(4, 4 + len).toString('utf8')
    },
    () => {
      const s = headerBuf.toString('utf8')
      const i = s.indexOf('{"files"')
      const j = s.lastIndexOf('}')
      return s.slice(i, j + 1)
    },
  ]
  for (const [i, t] of tries.entries()) {
    try {
      const text = t()
      const obj = JSON.parse(text)
      if (obj && obj.files) {
        console.error('[header] 用候选 ' + i + ' 解析成功，headerSize=' + headerSize)
        return obj
      }
    } catch (e) {
      /* 试下一个 */
    }
  }
  throw new Error('无法解析 asar 头')
}

const header = parseHeader()
// 文件数据区起点：8 + headerSize（已按 4 字节对齐）
const dataStart = 8 + headerSize

function walk(node, prefix, out) {
  for (const [name, meta] of Object.entries(node.files || {})) {
    const p = prefix + '/' + name
    if (meta.files) walk(meta, p, out)
    else out.push({ path: p, size: meta.size || 0, offset: meta.offset })
  }
  return out
}

const all = walk(header, '', [])

const mode = process.argv[2]

if (mode === 'list') {
  const kw = process.argv[4]
  const hit = kw ? all.filter((f) => f.path.toLowerCase().includes(kw.toLowerCase())) : all
  console.error('[asar] 共 ' + all.length + ' 个文件，匹配 ' + hit.length)
  hit.sort((a, b) => b.size - a.size)
  for (const f of hit) console.log(String(f.size).padStart(10) + '  ' + f.path)
} else if (mode === 'cat') {
  const target = process.argv[4]
  const outFile = process.argv[5]
  const f = all.find((x) => x.path === target)
  if (!f) {
    console.error('找不到：' + target)
    process.exit(2)
  }
  const off = Number(f.offset)
  const content = buf.slice(dataStart + off, dataStart + off + f.size)
  if (outFile) {
    fs.writeFileSync(outFile, content)
    console.error('[asar] 已写出 ' + outFile + '（' + content.length + ' 字节）')
  } else {
    process.stdout.write(content)
  }
} else {
  console.error('unknown mode: ' + mode)
  process.exit(1)
}
