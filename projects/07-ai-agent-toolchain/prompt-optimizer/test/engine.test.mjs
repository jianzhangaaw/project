/* ============================================================================
 * 规则引擎回归测试
 * ============================================================================
 * 用 new Function 加载 lib/engine.js 的原文，跑的就是浏览器会加载的那份代码。
 * 断言按「独立预期」写：先写死我认为应该报什么，再跑，对不上就查是谁错。
 * ========================================================================== */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '..', 'lib', 'engine.js')

const source = fs.readFileSync(SRC, 'utf8')

// 装载：执行文件本身，再从挂载点取引擎。
// 这就是浏览器 /dsh-po/engine.js 会加载的同一份文件。
new Function(source)()
const engine = globalThis.PromptOptimizerEngine
if (!engine || typeof engine.optimize !== 'function') {
  throw new Error('engine did not mount globalThis.PromptOptimizerEngine.optimize')
}
// 兼容两种调用：直接给字符串，或给 { text }
const optimize = (input) =>
  engine.optimize(input && typeof input === 'object' && 'text' in input ? input.text : input)

/* --------------------------------------------------------------------------
 * 工具
 * ------------------------------------------------------------------------ */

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

function idsOf(res) {
  return res.findings.map((f) => f.id)
}

function show(title, res) {
  console.log('\n=== ' + title + ' ===')
  console.log('verdict: ' + res.verdict)
  console.log('counts : ' + JSON.stringify(res.counts))
  console.log('found  : ' + idsOf(res).join(', '))
  console.log('--- optimized ---')
  console.log(res.optimized)
}

/* --------------------------------------------------------------------------
 * 样本：每个都写清「我认为应该报什么」
 * ------------------------------------------------------------------------ */

const samples = [
  {
    title: 'A 极短：帮我写个爬虫',
    text: '帮我写个爬虫',
    // 有产物(爬虫)、有动作(写)。缺格式/约束/验收/环境。过短。
    expect: ['too-short', 'no-format', 'no-constraint', 'no-acceptance', 'no-env'],
    forbid: ['external-ref', 'no-artifact', 'question-no-context'],
  },
  {
    title: 'B 模糊标准：优化一下这个函数（带代码）',
    text: '优化一下这个函数\n\n```js\nfunction sum(a){return a.reduce((x,y)=>x+y,0)}\n```',
    // 有代码块 → 不算 external-ref；「优化一下」无维度 → unverifiable
    expect: ['unverifiable'],
    forbid: ['external-ref', 'no-artifact'],
  },
  {
    title: 'C 有具体维度：优化这个函数的性能（不该判成模糊）',
    text: '优化这个函数的性能，现在一次查询要 3 秒，目标压到 200ms 以内。\n\n```js\nfunction q(id){return db.query(id)}\n```',
    // 「优化」不带「一下」，且有维度「性能」→ 绝不该报 unverifiable
    expect: [],
    forbid: ['unverifiable', 'external-ref', 'no-artifact'],
  },
  {
    title: 'D 指代外部材料但没给',
    text: '帮我分析一下这个文件里的报错，然后告诉我怎么修',
    // 提到「这个文件」但无路径/无粘贴/无链接 → external-ref
    expect: ['external-ref'],
    forbid: [],
  },
  {
    title: 'E 多任务无排序',
    text: '帮我分析一下日志，然后找出报错，顺便总结一下原因，另外再给个修复方案',
    expect: ['multi-task'],
    forbid: ['external-ref'],
  },
  {
    title: 'F 提问没上下文',
    text: '为什么我的服务起不来',
    expect: ['question-no-context'],
    forbid: ['multi-task'],
  },
  {
    title: 'G 已经写得不错（不该报一堆问题）',
    text:
      '用 Python 3.11 写一个脚本，读取 data/orders.csv，按日期统计每天的订单数，' +
      '输出 Markdown 表格。不要用 pandas，只允许标准库。编码按 UTF-8。' +
      '最终要能直接跑通，我会用同一份 csv 复现结果。',
    // 要素齐全 → high 必须为 0，且不该报格式/约束/验收缺失
    expect: [],
    forbid: ['unverifiable', 'no-format', 'no-constraint', 'no-acceptance', 'no-env', 'too-short', 'external-ref'],
    maxHigh: 0,
  },
  {
    title: 'H 只有一句提问式需求',
    text: '怎么把这段代码改成异步的',
    // 「这段代码」无代码块无路径 → external-ref
    expect: ['external-ref'],
    forbid: [],
  },
  {
    title: 'I 空输入',
    text: '   ',
    expectEmpty: true,
  },
]

/* --------------------------------------------------------------------------
 * 跑
 * ------------------------------------------------------------------------ */

for (const s of samples) {
  const res = await optimize({ text: s.text })
  show(s.title, res.ok === false ? { verdict: res.error, counts: {}, findings: [], optimized: '' } : res)

  if (s.expectEmpty) {
    check(s.title + ' / 空输入应拒绝', res.ok === false, '实际 ok=' + res.ok)
    continue
  }

  check(s.title + ' / ok', res.ok === true, JSON.stringify(res).slice(0, 200))

  const got = new Set(idsOf(res))

  for (const id of s.expect) {
    check(s.title + ' / 应报 ' + id, got.has(id), '实际: ' + [...got].join(','))
  }
  for (const id of s.forbid) {
    check(s.title + ' / 不应报 ' + id, !got.has(id), '实际报了')
  }
  if (s.maxHigh !== undefined) {
    check(s.title + ' / high 数 ≤ ' + s.maxHigh, res.counts.high <= s.maxHigh, 'high=' + res.counts.high)
  }

  // 结构性正向断言：优化结果必须含全部小节标题，且占位符数量与小节空缺一致。
  // 提问式输入的标题按设计变成「## 问题」，两种都要接受。
  check(s.title + ' / 输出含任务标题', /## (任务|问题)/.test(res.optimized), '缺失')
  const labels = ['## 输入材料', '## 要求与边界', '## 输出格式', '## 验收标准']
  for (const L of labels) {
    check(s.title + ' / 输出含 ' + L, res.optimized.includes(L), '缺失')
  }
  const phCount = (res.optimized.match(/<待确认/g) || []).length
  check(s.title + ' / 占位符数与 missing 一致', phCount === res.missing, 'ph=' + phCount + ' missing=' + res.missing)

  // 原文内容不得丢失：代码块必须原样出现在结果里
  const blocks = s.text.match(/```[\s\S]*?```/g) || []
  for (let i = 0; i < blocks.length; i++) {
    check(s.title + ' / 代码块' + i + ' 原样保留', res.optimized.includes(blocks[i]), '代码块丢失')
  }
}

/* --------------------------------------------------------------------------
 * 补充：路径完整性 —— 目录前缀不得丢失
 * 早先的正则只有「裸文件名」分支，data/orders.csv 被抽成 orders.csv，
 * 用户会照着错的路径去找文件。这条断言就是为它立的。
 * ------------------------------------------------------------------------ */

{
  const res = await optimize({ text: '读取 data/orders.csv 和 ./logs/app.log，统计一下每天的记录数' })
  check('路径 / 带目录的路径完整保留', res.optimized.includes('data/orders.csv'), '被截断')
  check('路径 / ./ 相对路径完整保留', res.optimized.includes('./logs/app.log'), '被截断')
  check('路径 / 不得只剩裸文件名', !/-\s*orders\.csv\s*$/m.test(res.optimized), '目录前缀丢了')
}

/* --------------------------------------------------------------------------
 * 补充：子句粒度 —— 同一句不得整句复制进多个小节
 * ------------------------------------------------------------------------ */

{
  const res = await optimize({
    text: '用 Python 3.11 写一个脚本，读取 data/orders.csv，按日期统计每天的订单数，输出 Markdown 表格。不要用 pandas。',
  })
  const fmt = res.optimized.split('## 输出格式')[1].split('## 验收标准')[0]
  check('子句 / 输出格式收到相关片段', fmt.includes('输出 Markdown 表格'), '没收到')
  check('子句 / 输出格式不含整句任务', !fmt.includes('用 Python 3.11 写一个脚本'), '整句被复制过来了')
  check('子句 / 不应把 csv 扩展名当格式', !fmt.includes('读取 data/orders.csv'), '把文件当格式了')
}

/* --------------------------------------------------------------------------
 * 补充：确定性 —— 同一输入跑两次结果必须逐字节相同
 * ------------------------------------------------------------------------ */

{
  const a = await optimize({ text: '帮我写个爬虫，然后抓价格' })
  const b = await optimize({ text: '帮我写个爬虫，然后抓价格' })
  check('确定性 / 两次结果一致', JSON.stringify(a) === JSON.stringify(b))
}

/* --------------------------------------------------------------------------
 * 补充：v2 改进 —— 学自参照项目（prompt-optimizer）的四条
 * ------------------------------------------------------------------------ */

{
  // 1. 零丢失。只提取命中特定模式的句子，会把角色设定这类内容静默丢掉，
  //    而输出因为更短更整齐，反而看着像变好了 —— 所以这条要钉死。
  const r = await optimize(
    '你是一个资深律师，请审阅这份合同，注意标注风险条款。合同正文：{{contract_text}}',
  )
  check('零丢失 / 角色句保留', r.optimized.includes('资深律师'), '角色设定被丢掉了')
  check('零丢失 / 变量占位符保留', r.optimized.includes('{{contract_text}}'), '占位符被丢掉了')
  check('零丢失 / 变量归入输入材料', r.optimized.includes('运行时填入'), '没归位')
  check('零丢失 / 检出占位符',
    Array.isArray(r.placeholders) && r.placeholders.length === 1, JSON.stringify(r.placeholders))
  check('零丢失 / 「审阅」被认成任务动作', r.optimized.includes('## 任务\n你是一个资深律师'),
    r.optimized.slice(0, 60))

  // 2. 开放型任务不该被要求验收标准
  const open = await optimize('帮我起个名字，要有点科技感')
  check('开放型 / 不报缺验收标准', !open.findings.some((f) => f.id === 'no-acceptance'),
    open.findings.map((f) => f.id).join(','))
  check('开放型 / 格式与边界降为 low',
    open.findings
      .filter((f) => f.id === 'no-format' || f.id === 'no-constraint')
      .every((f) => f.level === 'low'),
    open.findings.map((f) => f.id + '/' + f.level).join(','))
  check('开放型 / 认出「起个名字」是任务动作', !open.verdict.includes('没识别到'), open.verdict)

  // 3. 动词表一句都没命中时兜底，不能留空
  const fb = await optimize('秋天的落叶')
  check('兜底 / 任务小节不留空', !fb.optimized.includes('## 任务\n<待确认'), fb.optimized.slice(0, 60))
  check('兜底 / 任务即原文', fb.optimized.includes('秋天的落叶'))
  check('兜底 / verdict 如实说明', fb.verdict.includes('没识别到'), fb.verdict)

  // 4. 输出自检
  const codeText = '看一下这段代码\n\n```js\nconst a = 1\n```\n还有 {{var_x}} 要保留'
  const cr = await optimize(codeText)
  check('自检 / 正常输出的代码块与占位符都在',
    cr.optimized.includes('```js') && cr.optimized.includes('{{var_x}}'), cr.optimized.slice(0, 90))
  check('自检 / 正常输出报 ok', cr.checks.ok === true, JSON.stringify(cr.checks))

  // 检查器本身也要验：喂它一份确实丢了东西的输出，它必须报出来。
  // 一个对坏输出也报 ok 的检查器，比没有检查器更危险。
  const vi = engine._internals.verifyOutput(
    engine._internals.inspect(codeText),
    '## 任务\n看一下这段代码\n',
  )
  check('自检 / 真丢东西时确实报错', vi.length > 0, JSON.stringify(vi))
  check('自检 / 报出代码块丢失', vi.some((s) => s.includes('代码块')), JSON.stringify(vi))
  check('自检 / 报出占位符丢失', vi.some((s) => s.includes('占位符')), JSON.stringify(vi))

  // 反向：完整保留的输出不得误报
  const viOk = engine._internals.verifyOutput(engine._internals.inspect(codeText), cr.optimized)
  check('自检 / 完整输出不误报', viOk.length === 0, JSON.stringify(viOk))
}

/* --------------------------------------------------------------------------
 * 补充：迭代收敛 —— 「再优化」不能越滚越大
 * 把结果重新喂回引擎是真实用法。骨架（小节标题、列表前缀、<待确认>）
 * 如果不先剥掉，每跑一轮就多滚一层，实测第 3 轮胀到 997 字符且内容嵌套。
 * ------------------------------------------------------------------------ */

{
  const seeds = [
    '帮我写个爬虫',
    '你是一个资深律师，请审阅这份合同，注意标注风险条款。合同正文：{{contract_text}}',
    '用 Python 3.11 写一个脚本，读取 data/orders.csv，输出 Markdown 表格。不要用 pandas。',
  ]

  for (const seed of seeds) {
    const r1 = await optimize(seed)
    const r2 = await optimize(r1.optimized)
    const r3 = await optimize(r2.optimized)

    const tag = '迭代 / ' + seed.slice(0, 10) + '…'
    check(tag + ' 第 2 轮长度不膨胀', r2.optimized.length <= r1.optimized.length * 1.2,
      r1.optimized.length + ' → ' + r2.optimized.length)
    check(tag + ' 第 3 轮与第 2 轮完全一致', r3.optimized === r2.optimized,
      r2.optimized.length + ' vs ' + r3.optimized.length)
    check(tag + ' 第 2 轮标记 restructured', r2.restructured === true, String(r2.restructured))
    check(tag + ' 首次输入不标记 restructured', r1.restructured === false, String(r1.restructured))
    check(tag + ' 小节数不累积',
      (r2.optimized.match(/^## /gm) || []).length === (r1.optimized.match(/^## /gm) || []).length,
      (r1.optimized.match(/^## /gm) || []).length + ' → ' + (r2.optimized.match(/^## /gm) || []).length)
    check(tag + ' 不出现嵌套标题', !/^-\s*## /m.test(r3.optimized), '出现了「- ## xxx」')
    check(tag + ' 不出现多层列表前缀', !/^-\s*-\s/m.test(r3.optimized), '出现了「- - 」')
  }

  // 用户在结果里把占位符换成了真话，再优化时那些内容必须保留
  const base = await optimize('帮我写个爬虫')
  const filled = base.optimized
    .replace(
      '用主流稳定版本；不引入额外依赖；不改动其它文件',
      '用 Node.js 20，只允许标准库，不许引第三方包',
    )
    .replace(
      '完整、可直接使用的产出，并在关键处给出简短说明',
      // 刻意避开「可运行」这类词：它会被「验收标准」小节捕获，
      // 于是格式那节空着、验收那节有值，断言就测偏了（实测踩到）
      '用 Markdown 代码块给出完整文件',
    )
  // 前置断言：替换真的生效了，否则后面几条必然假通过
  check('迭代 / 前置：用户改动落进了文本',
    filled.includes('只允许标准库') && filled.includes('用 Markdown 代码块给出完整文件'),
    '替换没生效')

  const again = await optimize(filled)
  check('迭代 / 用户改过的约束被保留', again.optimized.includes('只允许标准库'), '约束丢了')
  check('迭代 / 用户改过的格式被保留',
    again.optimized.includes('用 Markdown 代码块给出完整文件'), '格式丢了')
  check('迭代 / 改过的小节不再算「我们补的」',
    !again.filledByDefault.some((x) => x.key === 'constraint') &&
      !again.filledByDefault.some((x) => x.key === 'format'),
    JSON.stringify(again.filledByDefault.map((x) => x.key)))
  check('迭代 / 没改的小节仍算「我们补的」',
    again.filledByDefault.some((x) => x.key === 'acceptance'),
    JSON.stringify(again.filledByDefault.map((x) => x.key)))
}

/* --------------------------------------------------------------------------
 * 补充：通用默认值补全 —— 结果要能直接拿去用
 * ------------------------------------------------------------------------ */

{
  const r = await optimize('帮我写个爬虫')
  check('补全 / 三节有默认值', r.filledByDefault.length === 3,
    JSON.stringify(r.filledByDefault.map((x) => x.label)))
  check('补全 / 剩下的缺口只有输入材料', r.missing === 1, 'missing=' + r.missing)
  check('补全 / 这三节的占位符不再出现',
    !r.optimized.includes('<待确认：语言与版本') &&
      !r.optimized.includes('<待确认：完整可运行文件') &&
      !r.optimized.includes('<待确认：能跑通不报错'),
    '占位符还在')
  check('补全 / 输入材料仍然留给用户填（不擅自编内容）',
    r.optimized.includes('<待确认：粘贴代码'), '输入材料被擅自填了')
  check('补全 / 默认值确实写进了结果',
    r.optimized.includes('用主流稳定版本'), '默认值没写进去')

  // 用户自己写了约束时不该再补默认值 —— 那等于否定他说的话
  const withConstraint = await optimize('写个脚本，不要用 pandas，只允许标准库')
  check('补全 / 用户写了约束就不补默认值',
    !withConstraint.filledByDefault.some((x) => x.key === 'constraint'),
    JSON.stringify(withConstraint.filledByDefault.map((x) => x.key)))
  check('补全 / 用户写的约束原文保留',
    withConstraint.optimized.includes('不要用 pandas'), '约束丢了')
}

/* --------------------------------------------------------------------------
 * 补充：边界输入 —— 空/缺省一律按失败算，且任何输入都不得抛异常
 * ------------------------------------------------------------------------ */

// 转换后为空 → 必须明确失败（缺省按失败算，不放行到下一步）
for (const bad of [null, undefined, '', '   ', [], ' \n\t ']) {
  let threw = false
  let r = null
  try {
    r = await optimize(bad)
  } catch (e) {
    threw = true
  }
  check('健壮性 / 空值 ' + JSON.stringify(bad) + ' 不抛异常', !threw)
  check('健壮性 / 空值 ' + JSON.stringify(bad) + ' 返回 ok:false', r && r.ok === false, JSON.stringify(r))
  check(
    '健壮性 / 空值 ' + JSON.stringify(bad) + ' 带错误码',
    r && typeof r.code === 'string' && r.code.length > 0,
    JSON.stringify(r),
  )
}

// 非字符串但非空 → String() 兜底后可处理，只要求不抛异常且结构完整
for (const odd of [123, {}, true, ['帮我写个爬虫']]) {
  let threw = false
  let r = null
  try {
    r = await optimize(odd)
  } catch (e) {
    threw = true
  }
  check('健壮性 / 异型输入 ' + JSON.stringify(odd) + ' 不抛异常', !threw)
  check(
    '健壮性 / 异型输入 ' + JSON.stringify(odd) + ' 结构完整',
    r && (r.ok === false || (typeof r.optimized === 'string' && Array.isArray(r.findings))),
    JSON.stringify(r && Object.keys(r)),
  )
}

// 超大输入不得卡死或抛异常
{
  const big = '帮我写个爬虫，然后抓价格。'.repeat(400)
  let threw = false
  let r = null
  const t0 = Date.now()
  try {
    r = await optimize(big)
  } catch (e) {
    threw = true
  }
  const ms = Date.now() - t0
  check('健壮性 / 15000 字输入不抛异常', !threw)
  check('健壮性 / 15000 字输入仍返回结果', r && r.ok === true)
  check('健壮性 / 15000 字输入在 1 秒内完成', ms < 1000, ms + 'ms')
}

/* --------------------------------------------------------------------------
 * 汇总
 * ------------------------------------------------------------------------ */

console.log('\n' + '='.repeat(60))
console.log('passed: ' + pass + '   failed: ' + fail)
if (failures.length) {
  console.log('\n失败项：')
  for (const f of failures) console.log('  ✗ ' + f)
}
console.log('='.repeat(60))
process.exit(fail === 0 ? 0 : 1)
