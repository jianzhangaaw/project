/* ============================================================================
 * 面板脚本检查
 * ============================================================================
 * panel.js 由插件路由原样提供给浏览器，没有编译期诊断。所以：
 *   1. 语法必须先过；
 *   2. 用一个最小 DOM 模拟跑完整交互路径：挂载 → 打开 → 空输入拦截 →
 *      优化 → 三个标签页 → 拖动与位置记忆 → 幂等 → 引擎缺失时明确报错。
 * 这里验的是代码路径，不是真实排版。
 * ========================================================================== */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PANEL = path.join(HERE, '..', 'lib', 'panel.js')
const ENGINE_PATH = path.join(HERE, '..', 'lib', 'engine.js')

const panelSrc = fs.readFileSync(PANEL, 'utf8')
const engineSrc = fs.readFileSync(ENGINE_PATH, 'utf8')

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

/* ---------------------------------------------------------------- 最小 DOM */

class Node {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.childNodes = []
    this.attributes = {}
    this.listeners = {}
    this.className = ''
    this.textContent = ''
    this.value = ''
    this.hidden = false
    this.disabled = false
    this.parentNode = null
    this.style = {}
    this.offsetHeight = 0
    // 贴右边缘：视口 1600 宽、按钮 30 宽，所以 left = 1570
    this._rect = { left: 1570, top: 300, width: 30, height: 30 }
  }
  get firstChild() {
    return this.childNodes[0] || null
  }
  get classList() {
    const self = this
    const list = () => String(self.className).split(/\s+/).filter(Boolean)
    return {
      add(c) {
        const l = list()
        if (!l.includes(c)) l.push(c)
        self.className = l.join(' ')
      },
      remove(c) {
        self.className = list().filter((x) => x !== c).join(' ')
      },
      contains(c) {
        return list().includes(c)
      },
    }
  }
  appendChild(n) {
    n.parentNode = this
    this.childNodes.push(n)
    return n
  }
  removeChild(n) {
    const i = this.childNodes.indexOf(n)
    if (i >= 0) this.childNodes.splice(i, 1)
    return n
  }
  setAttribute(k, v) {
    this.attributes[k] = v
    if (k === 'hidden') this.hidden = true
  }
  getAttribute(k) {
    return this.attributes[k]
  }
  addEventListener(type, fn) {
    ;(this.listeners[type] = this.listeners[type] || []).push(fn)
  }
  removeEventListener(type, fn) {
    const l = this.listeners[type] || []
    const i = l.indexOf(fn)
    if (i >= 0) l.splice(i, 1)
  }
  dispatch(type, ev) {
    const base = { type, target: this, preventDefault() {}, stopPropagation() {} }
    ;(this.listeners[type] || []).slice().forEach((fn) => fn(Object.assign(base, ev || {})))
  }
  getBoundingClientRect() {
    // 真实浏览器里隐藏元素的 bounding rect 整组是 0。
    // mock 必须照做 —— 否则「先隐藏按钮再量它的位置」这类 bug 会被测成绿的，
    // 而这个 bug 在真机上的表现是「面板永远从左上角弹出」。
    if (this.hidden) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }
    const r = this._rect
    return {
      left: r.left,
      top: r.top,
      right: r.left + r.width,
      bottom: r.top + r.height,
      width: r.width,
      height: r.height,
    }
  }
  focus() {
    this.focused = true
  }
  select() {
    this.selected = true
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null
  }
  querySelectorAll(sel) {
    const cls = sel.replace(/^\./, '')
    const found = []
    ;(function walk(n) {
      if (n.className && String(n.className).split(/\s+/).includes(cls)) found.push(n)
      n.childNodes.forEach(walk)
    })(this)
    return found
  }
}

function textOf(node) {
  if (node == null) return ''
  let s = node.textContent || ''
  node.childNodes.forEach((c) => {
    s += textOf(c)
  })
  return s
}

function collect(root, pred) {
  const out = []
  ;(function walk(n) {
    if (pred(n)) out.push(n)
    n.childNodes.forEach(walk)
  })(root)
  return out
}

function makeDom() {
  const timers = []
  const errors = []
  const store = {}
  const doc = {
    head: new Node('head'),
    body: new Node('body'),
    createElement: (t) => new Node(t),
    createTextNode: (t) => {
      const n = new Node('#text')
      n.textContent = String(t)
      return n
    },
    listeners: {},
    addEventListener(type, fn) {
      ;(this.listeners[type] = this.listeners[type] || []).push(fn)
    },
    removeEventListener(type, fn) {
      const l = this.listeners[type] || []
      const i = l.indexOf(fn)
      if (i >= 0) l.splice(i, 1)
    },
    dispatch(type, ev) {
      const base = { type, preventDefault() {} }
      ;(this.listeners[type] || []).slice().forEach((fn) => fn(Object.assign(base, ev || {})))
    },
    execCommand: () => true,
  }
  const win = { PromptOptimizerEngine: null, innerWidth: 1600, innerHeight: 900 }
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v)
    },
    removeItem: (k) => {
      delete store[k]
    },
  }
  const consoleMock = { error: (...a) => errors.push(a.join(' ')), log: () => {} }
  const env = {
    doc,
    win,
    store,
    localStorage,
    nav: {},
    errors,
    consoleMock,
    timers,
    setTimeout: (fn) => {
      timers.push(fn)
      return timers.length
    },
    clearTimeout: () => {},
    flush() {
      while (timers.length) timers.shift()()
    },
  }
  env.load = () =>
    new Function(
      'window',
      'document',
      'navigator',
      'setTimeout',
      'clearTimeout',
      'console',
      'localStorage',
      panelSrc,
    )(win, doc, env.nav, env.setTimeout, env.clearTimeout, consoleMock, localStorage)
  return env
}

/* 装载引擎（浏览器里由 /dsh-po/engine.js 完成） */
new Function(engineSrc)()
const ENGINE = globalThis.PromptOptimizerEngine

/* ---------------------------------------------------------------- 语法 */

let syntaxOk = true
try {
  new Function(
    'window',
    'document',
    'navigator',
    'setTimeout',
    'clearTimeout',
    'console',
    'localStorage',
    panelSrc,
  )
  check('语法 / new Function 接受 panel.js', true)
} catch (e) {
  syntaxOk = false
  check('语法 / new Function 接受 panel.js', false, e.message)
}

for (const [n, re] of [['document.write', /document\.write\s*\(/], ['eval', /(^|[^.\w])eval\s*\(/]]) {
  check('禁用法 / 未使用 ' + n, !re.test(panelSrc))
}

/* ---------------------------------------------------------------- 正常挂载 */

if (syntaxOk) {
  const dom = makeDom()
  dom.win.PromptOptimizerEngine = ENGINE

  try {
    dom.load()
    check('挂载 / 脚本执行不抛异常', true)
  } catch (e) {
    check('挂载 / 脚本执行不抛异常', false, e.message + '\n' + e.stack)
  }

  check('挂载 / 设了幂等标记', dom.win.__dshPromptOptimizer === true)
  check('挂载 / 注入了样式', collect(dom.doc.head, (n) => n.tagName === 'STYLE').length === 1)
  check('挂载 / body 追加了 3 个节点', dom.doc.body.childNodes.length === 3,
    '数量=' + dom.doc.body.childNodes.length)

  const trigger = collect(dom.doc.body, (n) => n.className === 'dsh-po-trigger')[0]
  const panel = collect(dom.doc.body, (n) => n.className === 'dsh-po-panel')[0]
  check('挂载 / 找到右侧入口按钮', !!trigger)
  check('挂载 / 找到对话框', !!panel)
  check('挂载 / 初始对话框隐藏', panel && panel.hidden === true)
  check('挂载 / 初始按钮可见', trigger && trigger.hidden === false)
  // 入口是纯图标：文字在 title / aria-label 里，不再占版面宽度
  check('挂载 / 按钮有可访问名称', trigger && trigger.attributes['aria-label'] === '提示词优化器',
    trigger ? String(trigger.attributes['aria-label']) : '')
  check('挂载 / 按钮内联了 SVG 图标',
    trigger && String(trigger.innerHTML).indexOf('<svg') === 0,
    trigger ? String(trigger.innerHTML).slice(0, 40) : '')
  check('挂载 / 图标是描边风格',
    trigger && String(trigger.innerHTML).indexOf('stroke="currentColor"') !== -1)

  if (trigger && panel) {
    /* ---- 打开 ---- */
    trigger.dispatch('click')
    check('打开 / 对话框显示', panel.hidden === false)
    check('打开 / 按钮隐藏（避免重叠）', trigger.hidden === true)
    check('打开 / 面板按按钮位置定位', panel.style.left !== undefined && panel.style.top !== undefined,
      JSON.stringify({ left: panel.style.left, top: panel.style.top }))
    check('打开 / 面板不再用 translateY 居中', panel.style.transform === 'none',
      String(panel.style.transform))
    // 精确断言：按钮 rect 是 (1570,300,30,30)，面板应落在它左侧 8px 处、顶对齐：
    // 1570 - 460 - 8 = 1102。如果实现变成「先隐藏按钮再量位置」，这里会得到 8px ——
    // 真机上就是无论按钮在哪都从左上角弹出。
    check('打开 / 面板从按钮左侧弹出', panel.style.left === '1102px', String(panel.style.left))
    check('打开 / 面板与按钮顶部对齐', panel.style.top === '300px', String(panel.style.top))
    check('打开 / 面板让开了 right 定位', panel.style.right === 'auto', String(panel.style.right))

    const input = collect(panel, (n) => n.className === 'dsh-po-in')[0]
    const go = collect(panel, (n) => n.className === 'dsh-po-go')[0]
    const msg = collect(panel, (n) => String(n.className).indexOf('dsh-po-msg') === 0)[0]
    check('打开 / 找到输入框', !!input)
    check('打开 / 找到优化按钮', !!go)
    check('打开 / 找到消息区', !!msg)

    /* ---- 空输入必须被拦下，且不得调用引擎 ---- */
    let engineCalls = 0
    const realOptimize = ENGINE.optimize
    ENGINE.optimize = (t) => {
      engineCalls++
      return realOptimize(t)
    }

    input.value = '   '
    go.dispatch('click')
    check('空输入 / 不调用引擎', engineCalls === 0, '调用次数=' + engineCalls)
    check('空输入 / 给出提示', msg.className.includes('on') && textOf(msg).includes('先输入一段提示词'),
      textOf(msg))

    /* ---- 正常优化 ---- */
    input.value = '帮我分析一下这个文件里的报错，然后告诉我怎么修'
    go.dispatch('click')
    check('优化 / 进入 busy 态', go.disabled === true)
    dom.flush()
    check('优化 / 退出 busy 态', go.disabled === false)
    check('优化 / 调用了引擎一次', engineCalls === 1, '次数=' + engineCalls)

    const verdict = collect(panel, (n) => n.className === 'dsh-po-verdict')[0]
    check('优化 / 渲染了结论', !!verdict && textOf(verdict).length > 0)

    const tabs = collect(
      panel,
      (n) => n.tagName === 'BUTTON' && /(^|\s)dsh-po-tab(\s|$)/.test(String(n.className)),
    )
    check('优化 / 渲染了 3 个标签', tabs.length === 3, '数量=' + tabs.length)

    const out = collect(panel, (n) => n.className === 'dsh-po-out')[0]
    check('优化 / 结果页含输出框', !!out)
    check('优化 / 输出框内容非空', !!out && out.value.length > 0)
    check('优化 / 输出框含 5 个小节',
      !!out && out.value.includes('## 任务') && out.value.includes('## 验收标准'))
    check('优化 / 输出框只读', !!out && out.attributes.readonly === 'readonly')

    /* ---- 切到诊断页 ---- */
    tabs[1].dispatch('click')
    const items = collect(panel, (n) => String(n.className).indexOf('dsh-po-item') === 0)
    check('诊断页 / 渲染了问题条目', items.length > 0, '数量=' + items.length)
    check('诊断页 / 条目带 level class', items.some((i) => /high|mid|low/.test(i.className)),
      items.map((i) => i.className).join('|'))
    check('诊断页 / 条目含「原文」证据', textOf(panel).includes('原文：'), textOf(panel).slice(0, 200))

    /* ---- 切到待确认页 ---- */
    tabs[2].dispatch('click')
    check('待确认页 / 渲染了问句', textOf(panel).includes('可选：'))

    /* ---- 复制 ---- */
    tabs[0].dispatch('click')
    const copyBtn = collect(panel, (n) => n.className === 'dsh-po-ghost')[0]
    check('复制 / 结果页有复制按钮', !!copyBtn)
    let copyErr = null
    try {
      copyBtn.dispatch('click')
    } catch (e) {
      copyErr = e
    }
    check('复制 / 点击不抛异常', !copyErr, copyErr && copyErr.message)

    /* ---- 关闭 ---- */
    const x = collect(panel, (n) => n.className === 'dsh-po-x')[0]
    x.dispatch('click')
    check('关闭 / 对话框重新隐藏', panel.hidden === true)
    check('关闭 / 按钮恢复可见', trigger.hidden === false)

    /* ---- Esc ---- */
    trigger.dispatch('click')
    dom.doc.dispatch('keydown', { key: 'Escape' })
    check('Esc / 关闭对话框', panel.hidden === true)

    /* ---- 拖动 ----
       按钮 rect 是 (1570,300,30,30)：在按钮内按下时相对它偏移 (10,10)，
       拖到 (900,500) 后新位置是 (890,490)。 */
    trigger.dispatch('mousedown', { button: 0, clientX: 1580, clientY: 310 })
    dom.doc.dispatch('mousemove', { clientX: 900, clientY: 500 })
    dom.doc.dispatch('mouseup', {})
    check('拖动 / 位置写入 localStorage', typeof dom.store['dsh-po-pos-v1'] === 'string',
      JSON.stringify(dom.store))
    check('拖动 / 位置是合法 JSON',
      (() => {
        try {
          const p = JSON.parse(dom.store['dsh-po-pos-v1'])
          return typeof p.left === 'number' && typeof p.top === 'number'
        } catch (e) {
          return false
        }
      })(),
      dom.store['dsh-po-pos-v1'])
    check('拖动 / 按钮 left 被更新', trigger.style.left === '890px', String(trigger.style.left))
    check('拖动 / 让开了 right 定位', trigger.style.right === 'auto', String(trigger.style.right))

    /* 拖动之后紧接着的 click 不该打开面板 */
    const wasHidden = panel.hidden
    trigger.dispatch('click')
    check('拖动 / 后续 click 被抑制（不误开面板）', panel.hidden === wasHidden,
      'hidden=' + panel.hidden)

    ENGINE.optimize = realOptimize
  }
}

/* ---------------------------------------------------------------- 位置记忆 */

if (syntaxOk) {
  const dom = makeDom()
  dom.win.PromptOptimizerEngine = ENGINE
  dom.store['dsh-po-pos-v1'] = JSON.stringify({ left: 250, top: 120 })
  dom.load()
  const trigger = collect(dom.doc.body, (n) => n.className === 'dsh-po-trigger')[0]
  check('位置记忆 / 恢复已保存的 left', trigger.style.left === '250px', String(trigger.style.left))
  check('位置记忆 / 恢复已保存的 top', trigger.style.top === '120px', String(trigger.style.top))
}

if (syntaxOk) {
  const dom = makeDom()
  dom.win.PromptOptimizerEngine = ENGINE
  // 超出视口的旧坐标必须被钳回来，而不是让按钮跑到看不见的地方
  dom.store['dsh-po-pos-v1'] = JSON.stringify({ left: 99999, top: 99999 })
  dom.load()
  const trigger = collect(dom.doc.body, (n) => n.className === 'dsh-po-trigger')[0]
  const left = parseInt(trigger.style.left, 10)
  const top = parseInt(trigger.style.top, 10)
  check('位置记忆 / 越界坐标被钳回视口内',
    left <= dom.win.innerWidth - 130 && top <= dom.win.innerHeight - 44 && left >= 0 && top >= 0,
    left + ',' + top)
}

if (syntaxOk) {
  const dom = makeDom()
  dom.win.PromptOptimizerEngine = ENGINE
  dom.store['dsh-po-pos-v1'] = '{"left": "not-a-number"}'
  let threw = null
  try {
    dom.load()
  } catch (e) {
    threw = e
  }
  check('位置记忆 / 脏数据不抛异常', !threw, threw && threw.message)
  const trigger = collect(dom.doc.body, (n) => n.className === 'dsh-po-trigger')[0]
  check('位置记忆 / 脏数据回落到默认位置', !trigger.style.left, String(trigger.style.left))
}

/* ------------------------------------------------------- 面板位置跟随按钮 */

if (syntaxOk) {
  const dom = makeDom()
  dom.win.PromptOptimizerEngine = ENGINE
  dom.load()
  const trigger = collect(dom.doc.body, (n) => n.className === 'dsh-po-trigger')[0]
  const panel = collect(dom.doc.body, (n) => n.className === 'dsh-po-panel')[0]
  const closeBtn = collect(panel, (n) => n.className === 'dsh-po-x')[0]

  // 默认贴右边缘：面板从它左边弹出
  trigger._rect = { left: 1570, top: 300, width: 30, height: 30 }
  trigger.dispatch('click')
  check('位置 / 贴右边缘时面板在按钮左侧', panel.style.left === '1102px', String(panel.style.left))

  // 按钮被拖到左半屏：面板必须改从它右边弹出，否则会被挤出视口外
  closeBtn.dispatch('click')
  trigger._rect = { left: 20, top: 400, width: 30, height: 30 }
  trigger.dispatch('click')
  const pl = parseInt(panel.style.left, 10)
  check('位置 / 左半屏时面板改从右侧弹出', pl >= 50, 'left=' + pl)
  check('位置 / 面板不超出视口右缘', pl + 460 <= dom.win.innerWidth, 'left=' + pl)
  check('位置 / 面板不超出视口下缘',
    parseInt(panel.style.top, 10) + 420 <= dom.win.innerHeight, 'top=' + panel.style.top)
}

/* ---------------------------------------------------------------- 幂等 */

if (syntaxOk) {
  const dom = makeDom()
  dom.win.PromptOptimizerEngine = ENGINE
  dom.load()
  dom.load()
  dom.load()
  check('幂等 / 重复注入只挂载一次', dom.doc.body.childNodes.length === 3,
    '数量=' + dom.doc.body.childNodes.length)
  check('幂等 / 样式也只注入一次', collect(dom.doc.head, (n) => n.tagName === 'STYLE').length === 1)
}

/* ---------------------------------------------------------------- 引擎缺失 */

if (syntaxOk) {
  const dom = makeDom()
  dom.win.PromptOptimizerEngine = null
  try {
    dom.load()
    check('引擎缺失 / 不抛异常', true)
  } catch (e) {
    check('引擎缺失 / 不抛异常', false, e.message)
  }
  check('引擎缺失 / 不挂载任何 UI', dom.doc.body.childNodes.length === 0,
    '数量=' + dom.doc.body.childNodes.length)
  check('引擎缺失 / 明确报错而不是静默', dom.errors.some((e) => e.includes('engine 未加载')),
    dom.errors.join(' | '))
}

/* ---------------------------------------------------------------- 汇总 */

console.log('='.repeat(60))
console.log('passed: ' + pass + '   failed: ' + fail)
if (failures.length) {
  console.log('\n失败项：')
  for (const f of failures) console.log('  ✗ ' + f)
}
console.log('='.repeat(60))
process.exit(fail === 0 ? 0 : 1)
