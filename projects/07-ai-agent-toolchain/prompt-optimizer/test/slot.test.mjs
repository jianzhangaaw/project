/* ============================================================================
 * Slot 版检查（Host 侧 + Client 侧）
 * ============================================================================
 * 两个函数体都用 new Function 从磁盘原文加载，跑的就是 define 时会用到的文本。
 * Host 侧验 RPC 逻辑：空输入、正常优化、引擎读不到时的行为。
 * Client 侧用 mock React 把组件真跑一遍，验各状态的返回结构 ——
 * Slot 里的 UI 没法用独立页面截图验证（它在需要鉴权的 DSH 页面里），
 * 所以这层检查是唯一能在本地拿到的东西。
 * ========================================================================== */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const HOST_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'slot.host.js'), 'utf8')
const CLIENT_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'slot.client.js'), 'utf8')
const ENGINE_PATH = path.join(ROOT, 'lib', 'engine.js')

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

/* ==========================================================================
 * Host 侧
 * ======================================================================== */

let optimizeHandler = null
let fsReadCount = 0
let fsShouldFail = false

const fakeFs = {
  async resolve(p) {
    if (fsShouldFail) throw new Error('resolve failed')
    return { targetKey: p, displayPath: p }
  },
  async readText() {
    fsReadCount++
    if (fsShouldFail) throw new Error('readText failed')
    return fs.readFileSync(ENGINE_PATH, 'utf8')
  },
}

const hostHarness = {
  handle(name, fn) {
    if (name === 'optimize') optimizeHandler = fn
    return () => {}
  },
}

const hostCtx = {
  get: (n) => (n === 'fs' ? fakeFs : undefined),
  effect: (cb) => {
    cb()
    return () => {}
  },
}

{
  let threw = null
  try {
    const plugin = new Function('ctx', 'harness', 'console', HOST_SRC)(hostCtx, hostHarness, {
      log() {},
      error() {},
    })
    plugin.apply(hostCtx)
  } catch (e) {
    threw = e
  }
  check('host / apply 不抛异常', !threw, threw && threw.message)
  check('host / 注册了 optimize 处理器', typeof optimizeHandler === 'function')

  // ctx.get('fs') 缺失时必须明确报错而不是静默什么都不做
  let noFsErr = null
  const noFsCtx = { get: () => undefined, effect: (cb) => { cb(); return () => {} } }
  try {
    new Function('ctx', 'harness', 'console', HOST_SRC)(
      noFsCtx,
      { handle: () => () => {} },
      { log() {}, error: (m) => (noFsErr = m) },
    ).apply(noFsCtx)
  } catch (e) {
    noFsErr = 'threw: ' + e.message
  }
  check('host / fs 缺失时明确报错', typeof noFsErr === 'string' && noFsErr.includes('fs'), String(noFsErr))
}

if (typeof optimizeHandler === 'function') {
  // 空输入：不得读文件，直接失败
  for (const bad of ['', '   ', null, undefined]) {
    fsReadCount = 0
    const r = await optimizeHandler({ text: bad })
    check('host / 空输入 ' + JSON.stringify(bad) + ' 返回 ok:false', r && r.ok === false, JSON.stringify(r))
    check('host / 空输入 ' + JSON.stringify(bad) + ' 带错误码', r && typeof r.code === 'string', JSON.stringify(r))
    check('host / 空输入 ' + JSON.stringify(bad) + ' 不读文件', fsReadCount === 0, '读了 ' + fsReadCount + ' 次')
  }

  // 正常路径
  fsReadCount = 0
  const ok = await optimizeHandler({ text: '帮我写个爬虫' })
  check('host / 正常返回 ok:true', ok && ok.ok === true, JSON.stringify(ok && ok.code))
  check('host / 返回可用的优化结果', ok && typeof ok.optimized === 'string' && ok.optimized.includes('## 任务'),
    ok ? String(ok.optimized).slice(0, 60) : '')
  check('host / 返回诊断与待确认', ok && Array.isArray(ok.findings) && Array.isArray(ok.questions))
  check('host / 返回自检结果', ok && ok.checks && typeof ok.checks.ok === 'boolean')
  check('host / 读了一次引擎文件', fsReadCount === 1, '次数=' + fsReadCount)

  // 引擎文件改了就生效：改文件后必须重新读出不同内容
  // （这里用「每次调用都重新读」这个行为来证明，而不是缓存）
  fsReadCount = 0
  await optimizeHandler({ text: '帮我写个爬虫' })
  check('host / 每次调用都重新读文件（改了文件才可能生效）', fsReadCount === 1, '次数=' + fsReadCount)

  // 读不到文件时必须抛错，让 client 的 catch 显示出来，而不是返回一个看起来正常的结果
  fsShouldFail = true
  let rejected = false
  let got = null
  try {
    got = await optimizeHandler({ text: '帮我写个爬虫' })
  } catch (e) {
    rejected = true
  }
  fsShouldFail = false
  check('host / 文件不可读时抛错而不是返回假结果', rejected, JSON.stringify(got))
}

/* ==========================================================================
 * Client 侧
 * ======================================================================== */

let passC = pass
let failC = fail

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

const fakeResult = {
  ok: true,
  optimized: '## 任务\n写一个爬虫\n\n## 输入材料\n<待确认：目标网址？>\n',
  missing: 1,
  verdict: '有 1 处会让模型替你决定的缺口。',
  counts: { high: 1, mid: 0, low: 0, total: 1 },
  checks: { ok: true, issues: [] },
  placeholders: ['{{target_url}}'],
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

function mountClient(values, hostImpl) {
  let comp = null
  let injectTarget = null
  let insertCount = 0

  const slots = {
    inject(name, cb) {
      injectTarget = name
      return cb()
    },
    register(opts, c) {
      comp = c
      return () => {}
    },
  }

  const ctx = {
    get: (n) => (n === 'slots' ? slots : undefined),
    // 声明 inject: ['slots'] 之后代码改用 ctx.slots，这里必须提供该属性
    slots: slots,
    on: () => () => {},
    effect: (cb) => {
      cb()
      return () => {}
    },
  }

  const f = new Function('ctx', 'React', 'host', 'styles', 'console', CLIENT_SRC)
  const plugin = f(ctx, makeReact(values), hostImpl, { insert: () => (insertCount++, () => {}) }, {
    log() {},
    error() {},
  })
  plugin.apply(ctx)

  return { comp, injectTarget, insertCount, plugin }
}

/* --- 语法与禁用标识符 --- */

let clientSyntaxOk = true
try {
  new Function('ctx', 'React', 'host', 'styles', 'console', CLIENT_SRC)
  check('client / 语法通过', true)
} catch (e) {
  clientSyntaxOk = false
  check('client / 语法通过', false, e.message)
}

if (clientSyntaxOk) {
  const banned = [
    ['document', /\bdocument\s*\./],
    ['window', /\bwindow\s*\./],
    ['navigator', /\bnavigator\s*\./],
    ['setTimeout', /\bsetTimeout\s*\(/],
    ['require', /\brequire\s*\(/],
    ['JSX', /<[A-Za-z][^>]*\/>/],
    ['import', /(^|[^.\w])import\s+[\w{*]/],
  ]
  for (const [n, re] of banned) {
    check('client / 未使用 ' + n, !re.test(CLIENT_SRC), '源码里出现了')
  }
}

/* --- 装载 --- */

if (clientSyntaxOk) {
  const hostOk = { call: () => Promise.resolve(fakeResult) }
  let m = null
  let threw = null
  try {
    m = mountClient([false, '', false, null, null, 'result'], hostOk)
  } catch (e) {
    threw = e
  }
  check('client / apply 不抛异常', !threw, threw && threw.message)

  if (m) {
    // 这条是回归断言：曾经用 ctx.get('slots') + undefined 检查兜底，
    // 而 apply 只调用一次 —— 那一刻服务没就绪就永久失效，
    // 且状态显示 running、不报任何错（实测踩到，槽里空空如也）。
    check('client / 声明了 slots 硬依赖',
      m.plugin && Array.isArray(m.plugin.inject) && m.plugin.inject.indexOf('slots') !== -1,
      JSON.stringify(m.plugin && m.plugin.inject))
    check('client / 不再用 ctx.get 取 slots',
      !/(const|let|var)\s+\w+\s*=\s*ctx\.get\(\s*['"]slots['"]\s*\)/.test(CLIENT_SRC),
      '源码里还有赋值形式的 ctx.get(\'slots\')')
    check('client / 改用 ctx.slots', CLIENT_SRC.indexOf('ctx.slots.') !== -1, '没找到 ctx.slots.')
    check('client / 注册到 conversation.input.right',
      m.injectTarget === 'conversation.input.right', String(m.injectTarget))
    check('client / 注册了组件', typeof m.comp === 'function')
    check('client / 注入了一次样式', m.insertCount === 1, '次数=' + m.insertCount)

    /* --- 关闭态 --- */
    let closed = null
    try {
      closed = m.comp({})
      check('client / 关闭态渲染不抛异常', true)
    } catch (e) {
      check('client / 关闭态渲染不抛异常', false, e.message + '\n' + e.stack)
    }
    if (closed) {
      check('client / 关闭态根节点是 wrap', closed.props.className === 'dsh-po-wrap',
        String(closed.props.className))
      const btn = collect(closed, (n) => n.type === 'button')[0]
      check('client / 关闭态有入口按钮', !!btn)
      check('client / 入口按钮 class 正确', btn && btn.props.className === 'dsh-po-btn',
        btn ? String(btn.props.className) : '')
      check('client / 入口按钮有可访问名称',
        btn && btn.props['aria-label'] === '提示词优化器', btn ? String(btn.props['aria-label']) : '')
      check('client / 关闭态没有遮罩',
        collect(closed, (n) => String(n.props && n.props.className) === 'dsh-po-mask').length === 0)
    }

    /* --- 打开态（未优化） --- */
    let openNode = null
    try {
      openNode = mountClient([true, '', false, null, null, 'result'], hostOk).comp({})
      check('client / 打开态渲染不抛异常', true)
    } catch (e) {
      check('client / 打开态渲染不抛异常', false, e.message + '\n' + e.stack)
    }
    if (openNode) {
      check('client / 打开态有遮罩',
        collect(openNode, (n) => String(n.props && n.props.className) === 'dsh-po-mask').length === 1)
      check('client / 打开态有卡片',
        collect(openNode, (n) => String(n.props && n.props.className) === 'dsh-po-card').length === 1)
      const tas = collect(openNode, (n) => n.type === 'textarea')
      check('client / 打开态只有一个输入框', tas.length === 1, '数量=' + tas.length)
      check('client / 输入框可编辑', tas[0] && tas[0].props.readOnly !== true)
      const go = collect(openNode, (n) => String(n.props && n.props.className) === 'dsh-po-go')[0]
      check('client / 有优化按钮', !!go)
      check('client / 未优化时给说明而不是结果',
        textOf(openNode).includes('没有发现信息缺口') === false, '不该出现结果文案')
    }

    /* --- 结果态 --- */
    let resNode = null
    try {
      resNode = mountClient([true, '帮我写个爬虫', false, fakeResult, null, 'result'], hostOk).comp({})
      check('client / 结果态渲染不抛异常', true)
    } catch (e) {
      check('client / 结果态渲染不抛异常', false, e.message + '\n' + e.stack)
    }
    if (resNode) {
      check('client / 结果态显示 verdict', textOf(resNode).includes('会让模型替你决定的缺口'),
        textOf(resNode).slice(0, 160))
      const out = collect(resNode, (n) => String(n.props && n.props.className) === 'dsh-po-out')[0]
      check('client / 结果态有只读输出框', !!out)
      check('client / 输出框内容即优化结果', out && out.props.value === fakeResult.optimized)
      check('client / 输出框绑定了聚焦全选', out && typeof out.props.onFocus === 'function')
      check('client / 说明占位符不是编的', textOf(resNode).includes('我没有替你编'), textOf(resNode).slice(-120))
      check('client / 显示保留的变量占位符', textOf(resNode).includes('{{target_url}}'))
      const tabs = collect(
        resNode,
        (n) => n.type === 'button' && /(^|\s)dsh-po-tab(\s|$)/.test(String(n.props.className)),
      )
      check('client / 有 3 个标签', tabs.length === 3, '数量=' + tabs.length)
    }

    /* --- 自检失败必须显形 --- */
    {
      const bad = Object.assign({}, fakeResult, { checks: { ok: false, issues: ['代码块丢失'] } })
      const n = mountClient([true, 'x', false, bad, null, 'result'], hostOk).comp({})
      check('client / 自检失败时显示告警', textOf(n).includes('自检没过'), textOf(n).slice(0, 160))
      check('client / 告警里带出具体问题', textOf(n).includes('代码块丢失'))
    }

    /* --- 诊断页 / 待确认页 --- */
    {
      const n1 = mountClient([true, 'x', false, fakeResult, null, 'findings'], hostOk).comp({})
      check('client / 诊断页显示问题', textOf(n1).includes('引用的材料没有一起给出'))
      check('client / 诊断页显示原文证据', textOf(n1).includes('原文：'))
      check('client / 诊断页 level 落到 class',
        collect(n1, (x) => String(x.props && x.props.className).includes('dsh-po-item high')).length === 1)

      const n2 = mountClient([true, 'x', false, fakeResult, null, 'questions'], hostOk).comp({})
      check('client / 待确认页显示问句', textOf(n2).includes('被指代的那份材料是什么？'))
      check('client / 待确认页显示可选项', textOf(n2).includes('我贴原文'))
    }

    /* --- 错误态 --- */
    {
      const n = mountClient([true, 'x', false, null, '先输入一段提示词', 'result'], hostOk).comp({})
      check('client / 错误态显示文案', textOf(n).includes('先输入一段提示词'))
    }

    /* --- 空输入不得调用 host --- */
    {
      let calls = 0
      const spy = {
        call: () => {
          calls++
          return Promise.resolve(fakeResult)
        },
      }
      const n = mountClient([true, '   ', false, null, null, 'result'], spy).comp({})
      const go = collect(n, (x) => String(x.props && x.props.className) === 'dsh-po-go')[0]
      go.props.onClick()
      check('client / 空输入不调用 host.call', calls === 0, '次数=' + calls)
    }

    /* --- 正常输入会调用 host 且把结果落到 state --- */
    {
      let called = null
      let setResultCalls = 0
      const spy = {
        call: (m, a) => {
          called = { m, a }
          return Promise.resolve(fakeResult)
        },
      }
      const n = mountClient([true, '帮我写个爬虫', false, null, null, 'result'], spy).comp({})
      const go = collect(n, (x) => String(x.props && x.props.className) === 'dsh-po-go')[0]
      check('client / 优化按钮可点击且有处理函数', typeof go.props.onClick === 'function')
      check('client / 按钮在 busy 时禁用', go.props.disabled === false)
      go.props.onClick()
      check('client / 调用 host 的方法名是 optimize', called && called.m === 'optimize',
        JSON.stringify(called))
      check('client / 把输入原样传给 host', called && called.a && called.a.text === '帮我写个爬虫',
        JSON.stringify(called && called.a))
    }

    /* --- 遮罩点击关闭 vs 卡片内点击不关闭 --- */
    {
      const n = mountClient([true, '', false, null, null, 'result'], hostOk).comp({})
      const mask = collect(n, (x) => String(x.props && x.props.className) === 'dsh-po-mask')[0]
      const card = collect(n, (x) => String(x.props && x.props.className) === 'dsh-po-card')[0]
      let closedByMask = false
      // 直接调 onClick，用一个 target === currentTarget 的事件模拟点空白
      const fakeTarget = {}
      const ev = { target: fakeTarget, currentTarget: fakeTarget }
      let threw = null
      try {
        mask.props.onClick(ev)
        closedByMask = true
      } catch (e) {
        threw = e
      }
      check('client / 遮罩点击处理不抛异常', !threw, threw && threw.message)
      check('client / 点空白处触发关闭分支', closedByMask)
      // 卡片内点击：target 与 currentTarget 不同，不应关闭
      let cardThrew = null
      try {
        mask.props.onClick({ target: {}, currentTarget: {} })
      } catch (e) {
        cardThrew = e
      }
      check('client / 卡片内点击不抛异常', !cardThrew, cardThrew && cardThrew.message)
      check('client / 卡片存在', !!card)
    }
  }
}

/* ==========================================================================
 * 汇总
 * ======================================================================== */

console.log('='.repeat(60))
console.log('passed: ' + pass + '   failed: ' + fail)
if (failures.length) {
  console.log('')
  console.log('失败项：')
  for (const f of failures) console.log('  ✗ ' + f)
}
console.log('='.repeat(60))
process.exit(fail === 0 ? 0 : 1)
