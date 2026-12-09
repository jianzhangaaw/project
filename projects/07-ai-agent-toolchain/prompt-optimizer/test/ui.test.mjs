/* ============================================================================
 * 正式插件 UI 检查（lib/ui.body.js）
 * ============================================================================
 * 执行方式与 build.mjs 生成的 client.js 一致：引擎源码和 UI 源码在同一个
 * IIFE 作用域里，React 由外层提供，document 也在这里可用（正式插件的 client
 * 是普通浏览器模块，不再是动态插件那个受限环境）。
 *
 * mock 掉 document 和 React，把组件在各状态下真跑一遍 ——
 * Slot 里的界面没法在本地截图验证，这层检查是唯一能拿到的东西。
 * ========================================================================== */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const ENGINE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'engine.js'), 'utf8')
const UI_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'ui.body.js'), 'utf8')

let pass = 0
let fail = 0
const failures = []

function check(name, cond, detail) {
  if (cond) pass++
  else {
    fail++
    failures.push(name + (detail ? '  → ' + detail : ''))
  }
}

/* ---------------------------------------------------------------- mock DOM */

function makeDocument() {
  const head = {
    children: [],
    appendChild(n) {
      n.parentNode = this
      this.children.push(n)
      return n
    },
    removeChild(n) {
      const i = this.children.indexOf(n)
      if (i >= 0) this.children.splice(i, 1)
      return n
    },
  }
  return {
    head,
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(),
        attrs: {},
        textContent: '',
        parentNode: null,
        setAttribute(k, v) {
          this.attrs[k] = v
        },
      }
    },
  }
}

/* ---------------------------------------------------------------- mock React */

function makeReact(values) {
  let i = 0
  return {
    useState(init) {
      const v =
        i < values.length && values[i] !== undefined
          ? values[i]
          : typeof init === 'function'
            ? init()
            : init
      i++
      return [v, () => {}]
    },
    useEffect() {},
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
  }
}

function walk(node, fn) {
  if (node == null) return
  if (Array.isArray(node)) {
    for (const c of node) walk(c, fn)
    return
  }
  if (typeof node !== 'object') return
  fn(node)
  if (node.children) walk(node.children, fn)
}

function collect(root, pred) {
  const out = []
  walk(root, (n) => {
    if (pred(n)) out.push(n)
  })
  return out
}

function textOf(node) {
  if (node == null) return ''
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node.children) return node.children.map(textOf).join('')
  return ''
}

/* -------------------------------------------------- 装载（与 client.js 同构） */

function loadPlugin(ReactMock, docMock) {
  const factory = new Function(
    'React',
    'document',
    'console',
    'var plugin = (function () {\n' + ENGINE_SRC + '\n' + UI_SRC + '\n})()\n' +
      'return plugin',
  )
  return factory(ReactMock, docMock, { log() {}, error() {} })
}

const fakeResult = {
  ok: true,
  optimized: '## 任务\n写一个爬虫\n\n## 输入材料\n<待确认：目标网址？>\n',
  missing: 1,
  verdict: '有 1 处会让模型替你决定的缺口。',
  counts: { high: 1, mid: 0, low: 0, total: 1 },
  checks: { ok: true, issues: [] },
  placeholders: ['{{target_url}}'],
  filledByDefault: [
    { key: 'format', label: '输出格式', value: '完整、可直接使用的产出，并在关键处给出简短说明' },
  ],
  findings: [
    {
      id: 'external-ref',
      level: 'high',
      title: '引用的材料没有一起给出',
      detail: '细节内容',
      evidence: '这个文件',
      fix: '贴进来',
    },
  ],
  questions: [{ id: 'material', q: '被指代的那份材料是什么？', options: ['我贴原文', '我给路径'] }],
}

/* mount：每个用例都从干净的一遍装载开始 */
function mount(values) {
  const doc = makeDocument()
  const plugin = loadPlugin(makeReact(values), doc)

  let comp = null
  let injectTarget = null
  const ctx = {
    slots: {
      inject(name, cb) {
        injectTarget = name
        return cb()
      },
      register(opts, c) {
        comp = c
        return () => {}
      },
    },
    effect(cb) {
      cb()
      return () => {}
    },
  }
  plugin.apply(ctx)
  return { doc, plugin, comp, injectTarget }
}

/* ---------------------------------------------------------------- 语法 */

let syntaxOk = true
try {
  new Function('React', 'document', 'console', 'var plugin = (function () {\n' + ENGINE_SRC + '\n' + UI_SRC + '\n})(); return plugin')
  check('语法 / 引擎 + UI 拼在一起能被解析', true)
} catch (e) {
  syntaxOk = false
  check('语法 / 引擎 + UI 拼在一起能被解析', false, e.message)
}

// 正式插件的 client 是普通模块，document 可用；但仍不该出现这些
for (const [n, re] of [
  ['eval', /(^|[^.\w])eval\s*\(/],
  ['host.call（动态插件专属 RPC）', /\bhost\.call\s*\(/],
  ['styles.insert（动态插件 builtin）', /\bstyles\.insert\s*\(/],
]) {
  check('约束 / UI 源码里没有 ' + n, !re.test(UI_SRC), '源码里出现了')
}

/* ---------------------------------------------------------------- 装载与注册 */

if (syntaxOk) {
  let m = null
  let threw = null
  try {
    m = mount([false, '', null, null, 'result'])
  } catch (e) {
    threw = e
  }
  check('装载 / apply 不抛异常', !threw, threw && (threw.message + '\n' + threw.stack))

  if (m) {
    check('装载 / 声明了 slots 硬依赖',
      Array.isArray(m.plugin.inject) && m.plugin.inject.indexOf('slots') !== -1,
      JSON.stringify(m.plugin.inject))
    check('装载 / 注册到 conversation.input.right',
      m.injectTarget === 'conversation.input.right', String(m.injectTarget))
    check('装载 / 注册了组件', typeof m.comp === 'function')
    check('装载 / 插入了 style 标签',
      m.doc.head.children.length === 1 &&
        m.doc.head.children[0].tagName === 'STYLE',
      'head 子节点数=' + m.doc.head.children.length)
    check('装载 / style 带了标记属性',
      m.doc.head.children.length === 1 &&
        m.doc.head.children[0].attrs['data-dsh-po'] === '1')

    /* --- 引擎确实挂上了（UI 直接同步调用它） --- */
    const eng = globalThis.PromptOptimizerEngine
    check('引擎 / 已挂到 globalThis', !!eng && typeof eng.optimize === 'function')
    check('引擎 / 版本为 rule-v2', eng && eng.version === 'rule-v2', eng && eng.version)

    /* --- 关闭态 --- */
    let closed = null
    try {
      closed = m.comp({})
      check('关闭态 / 渲染不抛异常', true)
    } catch (e) {
      check('关闭态 / 渲染不抛异常', false, e.message)
    }
    if (closed) {
      check('关闭态 / 根节点是 wrap', closed.props.className === 'dsh-po-wrap',
        String(closed.props.className))
      const btn = collect(closed, (n) => n.type === 'button')[0]
      check('关闭态 / 有入口按钮', !!btn && btn.props.className === 'dsh-po-btn')
      check('关闭态 / 有可访问名称',
        btn && btn.props['aria-label'] === '提示词优化器', btn && String(btn.props['aria-label']))
      check('关闭态 / 没有遮罩',
        collect(closed, (n) => String(n.props && n.props.className) === 'dsh-po-mask').length === 0)
    }

    /* --- 打开态 --- */
    let openNode = null
    try {
      openNode = mount([true, '', null, null, 'result']).comp({})
      check('打开态 / 渲染不抛异常', true)
    } catch (e) {
      check('打开态 / 渲染不抛异常', false, e.message)
    }
    if (openNode) {
      check('打开态 / 有遮罩',
        collect(openNode, (n) => String(n.props && n.props.className) === 'dsh-po-mask').length === 1)
      check('打开态 / 有卡片',
        collect(openNode, (n) => String(n.props && n.props.className) === 'dsh-po-card').length === 1)
      const tas = collect(openNode, (n) => n.type === 'textarea')
      check('打开态 / 只有一个输入框', tas.length === 1, '数量=' + tas.length)
    }

    /* --- 结果态 --- */
    let resNode = null
    try {
      resNode = mount([true, '帮我写个爬虫', fakeResult, null, 'result']).comp({})
      check('结果态 / 渲染不抛异常', true)
    } catch (e) {
      check('结果态 / 渲染不抛异常', false, e.message)
    }
    if (resNode) {
      check('结果态 / 显示 verdict', textOf(resNode).includes('会让模型替你决定的缺口'),
        textOf(resNode).slice(0, 140))
      const out = collect(resNode, (n) => n.type === 'textarea' && n.props.className === 'dsh-po-out')[0]
      check('结果态 / 有输出框', !!out)
      check('结果态 / 输出框可编辑（不再是只读）', out && out.props.readOnly !== true,
        out ? String(out.props.readOnly) : '')
      check('结果态 / 初始显示引擎产出的原文', out && out.props.value === fakeResult.optimized)
      check('结果态 / 输出框绑定了 onChange', out && typeof out.props.onChange === 'function')
      check('结果态 / 可编辑后不再抢选择（onFocus 已移除）',
        out && out.props.onFocus === undefined)
      check('结果态 / 说明占位符不是编的', textOf(resNode).includes('我没有替你编'))
      check('结果态 / 显示保留的占位符', textOf(resNode).includes('{{target_url}}'))
      check('结果态 / 标明哪几节是补的默认值',
        textOf(resNode).includes('我填了通用默认值') && textOf(resNode).includes('输出格式'),
        '没标明，用户会以为那是他说过的话')

      const btnTexts = collect(resNode, (n) => n.type === 'button').map((b) => textOf(b))
      check('结果态 / 有「复制」按钮', btnTexts.indexOf('复制') !== -1, btnTexts.join('|'))
      check('结果态 / 有「再优化」按钮', btnTexts.indexOf('再优化') !== -1, btnTexts.join('|'))
      check('结果态 / 有 3 个标签',
        collect(resNode, (n) => n.type === 'button' &&
          /(^|\s)dsh-po-tab(\s|$)/.test(String(n.props.className))).length === 3)
      const tabs = collect(
        resNode,
        (n) => n.type === 'button' && /(^|\s)dsh-po-tab(\s|$)/.test(String(n.props.className)),
      )
      check('结果态 / 有 3 个标签', tabs.length === 3, '数量=' + tabs.length)
    }

    /* --- 再优化：把结果（含用户修改）当作新输入 --- */
    {
      const node = mount([true, '原始输入', fakeResult, null, 'result']).comp({})
      const real = globalThis.PromptOptimizerEngine
      let got = null
      globalThis.PromptOptimizerEngine = {
        version: 'spy',
        optimize(t) {
          got = t
          return real.optimize(t)
        },
      }
      const ro = collect(node, (n) => n.type === 'button' && textOf(n) === '再优化')[0]
      check('再优化 / 找得到按钮', !!ro)
      ro.props.onClick()
      check('再优化 / 传进去的是结果文本，不是原始输入',
        got === fakeResult.optimized, String(got).slice(0, 60))
      globalThis.PromptOptimizerEngine = real
    }

    /* --- 自检失败必须显形 --- */
    {
      const bad = Object.assign({}, fakeResult, { checks: { ok: false, issues: ['代码块丢失'] } })
      const n = mount([true, 'x', bad, null, 'result']).comp({})
      check('自检失败 / 显示告警', textOf(n).includes('自检没过'))
      check('自检失败 / 带出具体问题', textOf(n).includes('代码块丢失'))
    }

    /* --- 诊断页 / 待确认页 --- */
    {
      const n1 = mount([true, 'x', fakeResult, null, 'findings']).comp({})
      check('诊断页 / 显示问题', textOf(n1).includes('引用的材料没有一起给出'))
      check('诊断页 / 显示原文证据', textOf(n1).includes('原文：'))
      check('诊断页 / level 落到 class',
        collect(n1, (x) => String(x.props && x.props.className).includes('dsh-po-item high')).length === 1)

      const n2 = mount([true, 'x', fakeResult, null, 'questions']).comp({})
      check('待确认页 / 显示问句', textOf(n2).includes('被指代的那份材料是什么？'))
      check('待确认页 / 显示可选项', textOf(n2).includes('我贴原文'))
    }

    /* --- 错误态 --- */
    {
      const n = mount([true, 'x', null, '先输入一段提示词', 'result']).comp({})
      check('错误态 / 显示文案', textOf(n).includes('先输入一段提示词'))
    }

    /* --- 空输入不跑引擎 / 正常输入真跑引擎 --- */
    {
      // 顺序是承重的：mount 里会执行引擎源码并把它挂到 globalThis，
      // 所以 spy 必须在 mount 之后装，否则会被真引擎覆盖 ——
      // 那样 calls 永远是 0，得到一个「永远通过」的假断言（实测踩到）。
      function engineCall(values) {
        const m = mount(values)
        const real = globalThis.PromptOptimizerEngine
        let n = 0
        let last = null
        globalThis.PromptOptimizerEngine = {
          version: 'spy',
          optimize(t) {
            n++
            last = t
            return real.optimize(t)
          },
        }
        const node = m.comp({})
        const go = collect(node, (x) => String(x.props && x.props.className) === 'dsh-po-go')[0]
        // 必须传一个事件对象：React 真的会这么调。写成 onClick() 就漏掉了
        // 「事件对象被当成 override」这个 bug —— 线上症状是输出变成 [object Object]。
        go.props.onClick({ type: 'click', target: {}, preventDefault() {} })
        globalThis.PromptOptimizerEngine = real
        return { calls: n, last: last }
      }

      const empty = engineCall([true, '   ', null, null, 'result'])
      check('空输入 / 不调用引擎', empty.calls === 0, '被调用了')

      const one = engineCall([true, '帮我写个爬虫', null, null, 'result'])
      check('正常输入 / 调用引擎一次', one.calls === 1, '次数=' + one.calls)
      check('正常输入 / 传给引擎的是输入框原文，不是事件对象',
        one.last === '帮我写个爬虫', JSON.stringify(one.last))
    }

    /* --- 遮罩点击的两个分支 --- */
    {
      const n = mount([true, '', null, null, 'result']).comp({})
      const mask = collect(n, (x) => String(x.props && x.props.className) === 'dsh-po-mask')[0]
      let threw = null
      try {
        const t = {}
        mask.props.onClick({ target: t, currentTarget: t })
        mask.props.onClick({ target: {}, currentTarget: {} })
      } catch (e) {
        threw = e
      }
      check('遮罩 / 两个分支都不抛异常', !threw, threw && threw.message)
    }
  }
}

/* ---------------------------------------------------------------- 汇总 */

console.log('='.repeat(60))
console.log('passed: ' + pass + '   failed: ' + fail)
if (failures.length) {
  console.log('')
  console.log('失败项：')
  for (const f of failures) console.log('  ✗ ' + f)
}
console.log('='.repeat(60))
process.exit(fail === 0 ? 0 : 1)
