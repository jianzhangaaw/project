/* ============================================================================
 * 真实浏览器验证
 * ============================================================================
 * panel.js 是要注入到页面里的脚本，只在 mock DOM 里跑过不算数：
 * 真实解析、真实布局、真实 localStorage、真实事件合成都可能不一样。
 * 这个脚本用无头 Chrome 打开 test/browser-check.html（由探针插件在
 * DSH 自己的 origin 上提供），把页面写回的 data-* 标记读出来做断言。
 *
 * 前置条件：
 *   1. DSH 在跑（默认 http://127.0.0.1:3080，可用 DSH_WEB_BASE 覆盖）
 *   2. 提示词优化器插件在跑（提供 /dsh-po/engine.js 与 /dsh-po/panel.js）
 *   3. 探针插件在跑（提供 /dsh-po-verify/check.html，代码见 test/probe.host.js）
 * 前置条件不满足时退出码是 2（跳过），不是 0 —— 不能让「没跑」看起来像「通过」。
 *
 * 注意：Chrome 的输出走文件描述符重定向，不走管道。
 * 在受限环境下用管道捕获子进程输出会 EPERM，那属于既定的沙箱边界。
 * ========================================================================== */

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const BASE = process.env.DSH_WEB_BASE || 'http://127.0.0.1:3080'
const CHECK_URL = BASE + '/dsh-po-verify/check.html'

const TMP = path.join(ROOT, 'tmp')
fs.mkdirSync(TMP, { recursive: true })

let pass = 0
let fail = 0
const failures = []

function check(name, cond, detail) {
  if (cond) {
    pass++
  } else {
    fail++
    failures.push(name + (detail ? '  → ' + detail : ''))
  }
}

/* ------------------------------------------------------------ 找 Chrome */

function findChrome() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')
      : null,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean)
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c
    } catch (e) {
      /* 继续找下一个 */
    }
  }
  return null
}

/* ------------------------------------------------------- 前置条件检查 */

let probeStatus = null
try {
  const res = await fetch(CHECK_URL, { method: 'GET' })
  probeStatus = res.status
} catch (e) {
  probeStatus = 'unreachable: ' + String((e && e.message) || e)
}

if (probeStatus !== 200) {
  console.log('SKIP: 探针页面不可用（' + CHECK_URL + ' → ' + probeStatus + '）')
  console.log('')
  console.log('要跑这个验证需要：')
  console.log('  1. DSH 正在运行（当前 BASE=' + BASE + '）')
  console.log('  2. 提示词优化器插件已 run')
  console.log('  3. 探针插件已 run —— 把 test/probe.host.js 的内容作为 code.host 定义并启动')
  process.exit(2)
}

const chrome = findChrome()
if (!chrome) {
  console.log('SKIP: 找不到 Chrome 可执行文件')
  process.exit(2)
}

console.log('chrome : ' + chrome)
console.log('target : ' + CHECK_URL)

/* ------------------------------------------------------------ 跑浏览器 */

const domPath = path.join(TMP, 'browser-check.dom.txt')
const errPath = path.join(TMP, 'browser-check.err.txt')
const profile = path.join(TMP, 'chrome-profile')

const outFd = fs.openSync(domPath, 'w')
const errFd = fs.openSync(errPath, 'w')

const args = [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--user-data-dir=' + profile,
  '--window-size=1600,900',
  // 页面里用 setTimeout(400) 等结果渲染；虚拟时间预算要大于它
  '--virtual-time-budget=8000',
  '--dump-dom',
  CHECK_URL,
]

const proc = spawnSync(chrome, args, { stdio: ['ignore', outFd, errFd], timeout: 120000 })
fs.closeSync(outFd)
fs.closeSync(errFd)

const dom = fs.readFileSync(domPath, 'utf8')
const errText = fs.readFileSync(errPath, 'utf8')

check('chrome / 退出码为 0', proc.status === 0, 'status=' + proc.status)
check('chrome / 拿到了 DOM', dom.length > 1000, 'chars=' + dom.length)

function unescape(s) {
  return String(s)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

const attrs = {}
for (const m of dom.matchAll(/data-([a-z0-9-]+)="([^"]*)"/g)) attrs[m[1]] = unescape(m[2])

console.log('')
console.log('--- 页面回写的标记 ---')
const keys = Object.keys(attrs).sort()
for (const k of keys) console.log('  ' + k.padEnd(24) + attrs[k])

/* ------------------------------------------------------------ 断言 */

// 页面脚本跑完才会写 done，它缺失说明中途就断了，后面所有断言都不可信
check('页面 / 跑完并写了 done', attrs.done === 'yes', 'done=' + attrs.done)

check('加载 / 引擎已挂载', attrs.engine === 'yes', String(attrs.engine))
check('加载 / 引擎版本为 rule-v2', attrs['engine-version'] === 'rule-v2', String(attrs['engine-version']))
check('加载 / 幂等标记已设', attrs.flag === 'yes', String(attrs.flag))
check('加载 / 注入了 1 份样式', attrs.styles === '1', String(attrs.styles))
check('加载 / 页面 origin 是 DSH 本体', attrs.origin === BASE, String(attrs.origin))

check('挂载 / 入口按钮存在', attrs.trigger === 'yes', String(attrs.trigger))
check('挂载 / 对话框存在', attrs.panel === 'yes', String(attrs.panel))
check('挂载 / 对话框初始隐藏', attrs['panel-initial-hidden'] === 'yes', String(attrs['panel-initial-hidden']))
check('挂载 / 按钮是 fixed 定位', attrs['trigger-position'] === 'fixed', String(attrs['trigger-position']))
check('挂载 / 按钮贴右边缘', attrs['trigger-right-offset'] === '0px', String(attrs['trigger-right-offset']))
check('挂载 / 按钮是 32px 见方的图标',
  attrs['trigger-w'] === '32' && attrs['trigger-h'] === '32',
  attrs['trigger-w'] + 'x' + attrs['trigger-h'])
check('挂载 / 按钮无底色（只是描边图标）',
  attrs['trigger-bg'] === 'rgba(0, 0, 0, 0)' || attrs['trigger-bg'] === 'transparent',
  String(attrs['trigger-bg']))
check('挂载 / 按钮内联了描边 SVG 图标', attrs['trigger-icon'] === 'yes', String(attrs['trigger-icon']))
check('挂载 / 按钮有可访问名称',
  String(attrs['trigger-label']).includes('提示词优化'), String(attrs['trigger-label']))
check('挂载 / 按钮不再含可见文字', attrs['trigger-text'] === '', JSON.stringify(attrs['trigger-text']))

check('打开 / 对话框显示', attrs['panel-open-hidden'] === 'no', String(attrs['panel-open-hidden']))
check('打开 / 面板跟随按钮定位', attrs['panel-follows-trigger'] === 'yes',
  'panel-left=' + attrs['panel-left'] + ' trigger-left=' + attrs['trigger-left'])

check('输入 / 空输入被拦下', attrs['empty-guard'] === 'yes', String(attrs['empty-guard']))

check('结果 / 输出框存在', attrs.out === 'yes', String(attrs.out))
check('结果 / 输出以「## 任务」开头', attrs['out-starts-task'] === 'yes', String(attrs['out-starts-task']))
check('结果 / 含 <待确认> 占位符', attrs['out-has-placeholder'] === 'yes', String(attrs['out-has-placeholder']))

check('标签 / 共 3 个', attrs.tabs === '3', String(attrs.tabs))
check('诊断 / 有 finding 条目', Number(attrs['findings-after-click']) > 0,
  String(attrs['findings-after-click']))
check('诊断 / 渲染了原文证据', attrs['findings-has-evidence'] === 'yes',
  String(attrs['findings-has-evidence']))
check('诊断 / level 落到 class 上',
  String(attrs['findings-levels']).includes('high'), String(attrs['findings-levels']))
check('待确认 / 渲染了可选项', attrs['questions-has-options'] === 'yes',
  String(attrs['questions-has-options']))
check('复制 / 点击不抛异常', attrs['copy-ok'] === 'yes', String(attrs['copy-ok']))
check('关闭 / 对话框重新隐藏', attrs['closed-hidden'] === 'yes', String(attrs['closed-hidden']))

check('拖动 / 位置写入 localStorage', attrs['drag-saved'] !== 'none' && !!attrs['drag-saved'],
  String(attrs['drag-saved']))
check('拖动 / 保存的是合法坐标', (() => {
  try {
    const p = JSON.parse(attrs['drag-saved'])
    return typeof p.left === 'number' && typeof p.top === 'number'
  } catch (e) {
    return false
  }
})(), String(attrs['drag-saved']))

/* ------------------------------------------------------------ 汇总 */

console.log('')
console.log('='.repeat(60))
console.log('passed: ' + pass + '   failed: ' + fail)
if (failures.length) {
  console.log('')
  console.log('失败项：')
  for (const f of failures) console.log('  ✗ ' + f)
  console.log('')
  console.log('浏览器 stderr 前几行：')
  console.log(errText.split('\n').slice(0, 6).join('\n'))
}
console.log('完整 DOM 留档：' + domPath)
console.log('='.repeat(60))

process.exit(fail === 0 ? 0 : 1)
