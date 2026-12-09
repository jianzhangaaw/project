/* ============================================================================
 * 构建：把引擎与界面拼成 DSH 的 client 模块
 * ============================================================================
 * lib/engine.js 和 lib/ui.body.js 是源，lib/client.js 是产物，不要手改。
 *
 * 引擎在两端是同一份文件 —— 本地测试跑的就是线上那份，不存在「测过的版本」
 * 和「跑起来的版本」不一致。这也是为什么不让引擎代码在构建里被改写。
 *
 *   node build.mjs
 * ========================================================================== */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

const engine = fs.readFileSync(path.join(ROOT, 'lib', 'engine.js'), 'utf8')
const ui = fs.readFileSync(path.join(ROOT, 'lib', 'ui.body.js'), 'utf8')

function indent(text, n) {
  const pad = ' '.repeat(n)
  return text
    .split('\n')
    .map((line) => (line ? pad + line : line))
    .join('\n')
}

const out = [
  '/* 构建产物 —— 不要直接编辑。',
  ' * 改 lib/engine.js（规则引擎）或 lib/ui.body.js（界面），然后 node build.mjs。',
  ' */',
  'window.__ModuleLoader__.load({',
  "  id: '" + PKG.name + "',",
  '  factory: (require) => {',
  '    var module = { exports: {} }',
  '    var exports = module.exports',
  "    var React = require('react')",
  '',
  '    var plugin = (function () {',
  indent(engine, 6),
  '',
  indent(ui, 6),
  '    })()',
  '',
  '    exports.apply = plugin.apply',
  '    exports.inject = plugin.inject',
  '    return module.exports',
  '  },',
  '})',
  '',
].join('\n')

const target = path.join(ROOT, 'lib', 'client.js')
fs.writeFileSync(target, out)

// 正向断言：产物必须真的带上两个源的关键内容。
// 只看「写文件没报错」等于没验 —— 构建脚本自己也可能拼错。
const built = fs.readFileSync(target, 'utf8')
const must = [
  ['引擎挂载点', 'globalThis.PromptOptimizerEngine'],
  ['引擎优化入口', 'function optimizePrompt'],
  ['引擎导出', 'optimize: optimizePrompt'],
  ['界面注册', 'ctx.slots.register'],
  ['界面硬依赖', "inject: ['slots']"],
  ['模块 id', "id: '" + PKG.name + "'"],
  ['模块工厂', 'window.__ModuleLoader__.load'],
]
const missing = must.filter(([, s]) => built.indexOf(s) === -1)
if (missing.length) {
  console.error('构建校验失败，产物缺少：' + missing.map((m) => m[0]).join('、'))
  process.exit(1)
}
if (built.length < engine.length + ui.length) {
  console.error('构建校验失败：产物比两个源之和还短，拼接有问题')
  process.exit(1)
}

console.log('lib/client.js 已生成：' + built.length + ' 字符')
console.log('  engine.js ' + engine.length + ' + ui.body.js ' + ui.length + ' + 胶水')
