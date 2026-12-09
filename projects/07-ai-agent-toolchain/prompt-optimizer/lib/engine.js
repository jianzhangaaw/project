/* ============================================================================
 * 提示词优化器 · 规则引擎
 * ============================================================================
 * 纯函数、无 IO、不依赖任何宿主全局，所以同一份文件可以同时用于两处：
 *   - Node 回归测试（test/engine.test.mjs 直接读这个文件执行）
 *   - 浏览器 UI（由插件的 /dsh-po/engine.js 路由原样提供）
 * 两边跑的是同一个文件，不存在「测过的版本」和「跑起来的版本」不一致的可能。
 *
 * 挂载点：globalThis.PromptOptimizerEngine
 *
 * 设计原则（按优先级）：
 *   1. 只报告有证据的缺陷，每条 finding 必须引用原文片段；
 *   2. 优化结果只重排原文已有的句子，绝不新增事实；
 *   3. 原文没说的关键信息写成 <待确认：...> 占位符，不代用户编造。
 * ========================================================================== */

/* ---------------------------------------------------------------------------
 * 词表
 * ------------------------------------------------------------------------- */

// 任务动词：出现即认为原文在指派具体工作。长的排前面由 extractTerms 负责。
// 这张表窄的代价不是漏报一条建议，而是任务整节识别不出来、输出退化成占位符墙，
// 所以宁可覆盖宽一点：误判的代价是「任务陈述不够精确」，漏判的代价是整段报废。
var VERBS = [
  '编写', '写', '实现', '生成', '创建', '新建', '开发', '搭建', '构建', '做出', '做一个', '做个',
  '重构', '优化', '修改', '改成', '改', '分析', '查找', '找出', '找', '总结', '归纳', '汇总',
  '翻译', '解释', '说明', '对比', '比较', '审查', '评审', '检查', '测试', '部署', '设计', '绘制',
  '提取', '抽取', '转换', '转成', '整理', '清洗', '调试', '排查', '定位', '修复', '补全',
  '添加', '加上', '增加', '删掉', '去掉', '删除', '替换', '迁移', '升级', '梳理', '列出',
  '评估', '推荐', '给出', '输出', '跑一下', '运行', '画',
  // v2 扩充（实测：漏掉「审阅」会让整段退化成占位符）
  '审阅', '浏览', '阅读', '读一下', '看一下', '看下', '看看', '过一遍', '通读',
  '求解', '计算', '算一下', '推算', '统计', '计数', '求和',
  '判断', '确认', '核实', '校验', '验证', '检测', '监控', '观测', '追踪', '跟踪',
  '产出', '拟定', '起草', '起草一份', '命名', '取名', '取个名', '取名字', '起个名', '起个名字',
  '起名', '拟标题',
  '提炼', '概括', '分类', '归类', '标注', '标记', '打标签',
  '校对', '纠错', '润色', '改写', '重写', '仿写', '续写', '扩写', '缩写',
  '扩展', '展开', '细化', '简化', '压缩', '精简', '拆分', '分割', '合并', '拼接',
  '排序', '去重', '过滤', '筛选', '检索', '搜索', '抓取', '拉取', '同步', '采集',
  '导入', '导出', '归档', '备份', '恢复',
  '配置', '安装', '编译', '打包', '发布', '上线', '回滚',
  '安排', '组织', '策划', '规划', '排期', '复盘', '回顾',
  '答复', '回应', '回复', '解答', '答疑',
  '模拟', '扮演', '演示', '举证',
  '记账', '对账', '核账',
]

// 目标产物：判断「知不知道要交付什么」
var ARTIFACTS = [
  '代码', '脚本', '函数', '方法', '类', '模块', '组件', '页面', '界面', '接口', 'API',
  '文件', '文档', '报告', '表格', '图表', '流程图', '清单', '列表', '命令', '方案',
  '计划', '流程', '用例', '测试', '配置', '正则', 'SQL', '查询', '提示词', '文案',
  '文章', '摘要', '大纲', '爬虫', '工具', '插件', '中间件', '服务', '数据库', '模型',
  '算法', '示例', 'demo', 'README', 'Dockerfile', 'Excel', 'CSV', 'JSON', 'YAML',
  // 非技术类产物：不补这些，「帮我起个名字」会被报成「没说清要交付什么」
  '名字', '名称', '标题', '题目', '结论', '意见', '建议', '批注', '点评', '答案',
  '解释', '说明', '草稿', '提纲', '译文', '译稿', '脚本稿', '文案稿', '演讲稿', '邮件',
]

// 可验收的维度：用来判断「优化一下」这类词是不是真的没方向
var DIMENSIONS = [
  '性能', '速度', '耗时', '内存', '体积', '包大小', '可读性', '可维护性', '可扩展性',
  '并发', '安全', '兼容', '稳定', '准确', '精度', '覆盖率', '复杂度', '响应时间',
  '吞吐', '资源占用', '代码量', '启动时间', '正确性',
]

/* 每条规则的判据都写成独立正则，便于单独核对命中原因 */
var RE = {
  codeblock: /```/,
  // 路径：必须是完整的，带目录的不能截成裸文件名。
  // 早先的写法只有「裸文件名」分支，data/orders.csv 会被抽成 orders.csv，
  // 目录前缀静默丢失——这类丢失比不抽更危险，用户会照着错的路径去找。
  path: /(?:[A-Za-z]:[\\/][^\s，。；）)"'、]+|(?:\.{1,2}[\\/])[\w\u4e00-\u9fa5.\-\\/]+|(?:[\w\u4e00-\u9fa5.\-]+[\\/])+[\w\u4e00-\u9fa5\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|java|go|rs|rb|php|c|cc|cpp|hx|cs|lua|sh|bash|ps1|psm1|bat|cmd|json|ya?ml|toml|ini|xml|html|htm|css|scss|sql|md|txt|csv|tsv|log|env|conf|cfg|lock)\b|[\w\u4e00-\u9fa5\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|java|go|rs|rb|php|c|cc|cpp|hx|cs|lua|sh|bash|ps1|psm1|bat|cmd|json|ya?ml|toml|ini|xml|html|htm|css|scss|sql|md|txt|csv|tsv|log|env|conf|cfg|lock)\b)/,
  url: /https?:\/\/[^\s)）"']+/,
  // 引用模型看不到的材料
  externalRef: /(这个文件|那个文件|该文件|此文件|本文件|这份文件|这段代码|那段代码|这份代码|这个函数|那个函数|这个方法|这个类|这个模块|这个组件|这个接口|这个脚本|这个项目|上面(?:的|这段|那)|上述|之前(?:的|那个|给)|刚才(?:的|那个)|附件|截图|图里|日志里|如下|下面这段|见附件)/,
  format: /(json|markdown|md\s*格式|表格|列表|清单|代码块|一段话|一句话|字数|字以内|不超过\s*\d+|\d+\s*字|格式|yaml|csv|html|xml|纯文本|摘要|大纲|分点|分条|分段落|逐条|结构化)/i,
  // 量化的目标（「压到 200ms 以内」「降到 1 秒」）本身就是可验收的标准
  acceptance: /(能跑|跑得起来|跑通|能运行|可运行|不报错|无报错|通过测试|通过单测|单元测试|自测|能验证|可验证|正确|准确|一致|对齐|无误|可复现|符合预期|达到预期|兼容|能过|不崩|稳定复现|以内|目标|压到|降到|提升到|控制在)/,
  constraint: /(不要|不准|不许|禁止|不能|不得|必须|只能|仅限|仅用|只用|保持|保持不变|原样|兼容|版本|别用|避免|限制|至少|最多|无需|不需要|不许改|不改动|原生|零依赖)/,
  example: /(例如|比如|举例|像这样|参考|示例|如下所示|e\.g\.|for example)/i,
  vague: /(好看|漂亮|美观|优化一下|优化下|提升一下|弄一下|搞一下|处理一下|调整一下|完善一下|改一下|改改|美化|差不多|尽量|适当|酌情|看着办|随便|好一点|更好|舒服|合理一些|丰富|详细点|详细一点|具体点|稍作|简单处理|顺一下)/,
  question: /(为什么|为何|怎么回事|怎么(?:办|样|才能|才能)|如何|什么原因|是不是|能不能|可不可以|多少|哪里|哪个更好)/,
  env: /(python|py3|node|npm|pnpm|yarn|java|jdk|go(?:lang)?|rust|浏览器|chrome|edge|firefox|windows|linux|macos|ubuntu|centos|mysql|postgres|sqlite|redis|mongo|docker|k8s|kubernetes|vercel|nginx|安卓|android|ios|版本)/i,
  role: /(你是|你作为|作为一个|扮演|你的角色|assume the role|act as|you are an)/i,
  // 并列/追加任务的连接词：一格里塞多个任务的信号
  joiners: /(然后|接着|并且|同时|顺便|另外|还要|也要|再帮|再写|再给|最后再|之后再|完了再)/,
  // 用户自己已经分好组的形式，算加分项
  numbered: /(^|\n)\s*(?:\d+[.、)）]|[（(]\d+[）)]|[一二三四五六七八九十]+[、.])/,
  // 模板变量 / 占位符：运行时才填的东西，优化时必须逐字保留。
  // 只认明确形式，不认单个 {x} —— 那会把 JSON 正文当成变量。
  placeholder: /(\{\{[^{}]{0,80}\}\}|<%[^%]{0,80}%>|\$\{[^{}]{0,80}\}|%[sd]|<[A-Z_]{2,}>|<占位[^>]{0,20}>|\[(?:[A-Z_]{2,}|待填|待补|填写|你的[^\]]{0,12})\])/,
}

// 开放型任务：产出好坏以主观偏好为准，没有客观正误。
// 对它们报「缺验收标准」等于劝用户给创意任务加 KPI。
// 刻意不收「为什么 / 什么是 / 解释一下」——那些有对错，属诊断型，标准该报就报。
var OPEN_TASK_RE = /(头脑风暴|脑暴|想几个|起(?:个|一个)?名|取名|起名|创意|灵感|发散|文案|标语|slogan|口号|笑话|段子|比喻|写首诗|写(?:个|一段)?诗|写(?:个|一段)?故事|润色|美化|换个说法|更有文采)/i

/* ---------------------------------------------------------------------------
 * 基础工具
 * ------------------------------------------------------------------------- */

var PATH_G = new RegExp(RE.path.source, 'g')
var URL_G = new RegExp(RE.url.source, 'g')
var CODE_G = /```[\s\S]*?```/g

// 剥掉代码块、路径、URL 之后的纯文字。
// 判断格式/约束/验收必须在这个版本上做：data/orders.csv 里的 csv 是文件扩展名，
// 不是「输出格式 = csv」，不剥会把二者混为一谈。
function stripNoise(s) {
  return String(s == null ? '' : s)
    .replace(CODE_G, ' ')
    .replace(PATH_G, ' ')
    .replace(URL_G, ' ')
}

// 子句切分。一句话里常混着几类信息（「读取 a.csv，输出 Markdown 表格」都在同一句），
// 按逗号切开，后面才能让「输出格式」只收后半截，而不是把整句复制一遍。
function splitClauses(sentence) {
  var parts = String(sentence).split(/[，,、]+/)
  var out = []
  for (var i = 0; i < parts.length; i++) {
    var s = parts[i].trim()
    if (s) out.push(s)
  }
  return out
}

// 从若干整句里挑出命中 re 的子句；整句命中但子句都不命中时回落到整句。
// 命中判定在剥噪文本上做，返回的始终是原文片段，不做任何改写。
function pickClauses(sentences, re) {
  var out = []
  for (var i = 0; i < sentences.length; i++) {
    var s = sentences[i]
    var clauses = splitClauses(s)
    var picked = []
    for (var j = 0; j < clauses.length; j++) {
      if (re.test(stripNoise(clauses[j]))) picked.push(clauses[j])
    }
    if (picked.length === 0 && re.test(stripNoise(s))) picked.push(s)
    for (var k = 0; k < picked.length; k++) {
      if (out.indexOf(picked[k]) === -1) out.push(picked[k])
    }
  }
  return out
}

// 按长度降序扫描词表，命中后把该片段挖成等长占位，避免「编写」和「写」重复计数。
// 用等长占位是为了让 index 仍能对回原文位置。
function extractTerms(text, list) {
  var found = []
  var work = text
  var sorted = list.slice().sort(function (a, b) { return b.length - a.length })
  for (var i = 0; i < sorted.length; i++) {
    var w = sorted[i]
    var lowW = w.toLowerCase()
    var lowWork = work.toLowerCase()
    var from = 0
    var hit = lowWork.indexOf(lowW, from)
    if (hit === -1) continue
    var count = 0
    while (hit !== -1) {
      count++
      var pad = ''
      for (var k = 0; k < w.length; k++) pad += '\u0000'
      work = work.slice(0, hit) + pad + work.slice(hit + w.length)
      lowWork = work.toLowerCase()
      hit = lowWork.indexOf(lowW, hit + w.length)
    }
    found.push({ term: w, count: count, index: text.toLowerCase().indexOf(lowW) })
  }
  found.sort(function (a, b) { return a.index - b.index })
  return found
}

// 只要能表达完整意思就切一刀的粗分句
function splitSentences(text) {
  var parts = String(text).split(/[。！？!?；;\n\r]+/)
  var out = []
  for (var i = 0; i < parts.length; i++) {
    var s = parts[i].trim()
    if (s) out.push(s)
  }
  return out
}

function truncate(s, n) {
  s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim()
  return s.length > n ? s.slice(0, n) + '…' : s
}

function hasRe(re, text) {
  return re.test(text)
}

// 抽出所有代码块（含围栏），原样保留
function extractCodeBlocks(text) {
  var out = []
  var re = /```[\s\S]*?```/g
  var m
  while ((m = re.exec(text)) !== null) out.push(m[0])
  return out
}

/* ---------------------------------------------------------------------------
 * 预处理：识别并解构本引擎自己产出的结构化提示词
 * ---------------------------------------------------------------------------
 * 「再优化」会把上一轮的结果当输入喂回来。那份结果里带着我们加的骨架：
 * 小节标题、列表前缀、<待确认> 占位符。直接当原文处理的话它们会变成新内容，
 * 每跑一轮多滚一层 —— 实测第 3 轮就胀到 997 字符，任务小节里塞着
 * 「4. ## 输出格式」这种嵌套垃圾。
 *
 * 这里先把骨架剥掉，只留下用户真正写过的东西。这样「再优化」才是收敛的：
 * 没改动就得到与上一轮等价的结果，只有改过的部分被重新处理。
 * ------------------------------------------------------------------------- */

// 注意那个 m 标志：少了它 ^/$ 只匹配整个字符串的首尾，
// 多行文本里的「## 任务」永远匹配不到，整个解构就静默失效（实测踩到）。
var SECTION_LABELS_RE = /^\s*##\s*(任务|问题|角色与背景|输入材料|要求与边界|输出格式|验收标准|补充说明)\s*$/m
var PLACEHOLDER_LINE_RE = /^\s*(?:[-*]|\d+[.)])?\s*<待确认[：:][^>]*>\s*$/
var PLACEHOLDER_INLINE_RE = /<待确认[：:][^>]*>/g
// 渲染时我们自己加的小标签，解构时也要剥掉，否则会变成下一轮的任务句
// （「运行时填入：」含「运行」，会被认成任务动作）
var SKELETON_LABEL_RE = /^\s*(运行时填入|相关文件|参考链接)[：:]\s*$/

// 用户没写时我们替他补的通用默认值。提出来做成常量是因为 destructure 也要认它：
// 这些行是我们补的、不是用户写的，解构时必须丢掉 —— 否则下一轮会把它们
// 当成用户内容，于是每跑一轮多一份（实测第 2 轮就多出一个「补充说明」小节）。
// 用户把默认值改掉之后，那行就不再等于常量，自然会被当作他的内容保留。
var DEFAULT_SUGGESTIONS = {
  constraint: '用主流稳定版本；不引入额外依赖；不改动其它文件',
  format: '完整、可直接使用的产出，并在关键处给出简短说明',
  acceptance: '能直接运行或使用，不报错',
}

function isDefaultSuggestion(line) {
  var s = String(line).trim()
  for (var k in DEFAULT_SUGGESTIONS) {
    if (Object.prototype.hasOwnProperty.call(DEFAULT_SUGGESTIONS, k) &&
        s === DEFAULT_SUGGESTIONS[k]) {
      return true
    }
  }
  return false
}

function isStructured(text) {
  return SECTION_LABELS_RE.test(String(text))
}

// 解构之后，同一份信息常常出现两次：任务小节存的是原句，
// 其他小节存的是从这句里摘出来的分句（「输出 Markdown 表格」「data/orders.csv」）。
// 丢掉「被更长的行包含」的短行，剩下的就回到了用户原本写的内容。
// 不做这一步，那些短行会在下一轮被当成新句子，等于每跑一轮复制一遍。
function dropContainedLines(lines) {
  var kept = []
  for (var i = 0; i < lines.length; i++) {
    var a = String(lines[i]).trim()
    if (!a) continue
    var covered = false
    for (var j = 0; j < lines.length; j++) {
      if (i === j) continue
      var b = String(lines[j]).trim()
      if (!b) continue
      if (j < i && b === a) {
        covered = true // 完全相同的，保留第一次出现
        break
      }
      if (b.length > a.length && b.indexOf(a) !== -1) {
        covered = true
        break
      }
    }
    if (!covered) kept.push(a)
  }
  return kept
}

function destructure(text) {
  var src = String(text == null ? '' : text)
  if (!isStructured(src)) return src

  var lines = src.split('\n')
  var kept = []
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    if (SECTION_LABELS_RE.test(line)) continue // 小节标题是我们加的骨架
    if (PLACEHOLDER_LINE_RE.test(line)) continue // 整行只是缺口标记，不是内容
    if (SKELETON_LABEL_RE.test(line)) continue // 「运行时填入：」这类标签也是我们加的
    if (isDefaultSuggestion(line)) continue // 通用默认值是我们补的，不是用户写的
    kept.push(line)
  }

  var joined = kept.join('\n')
  // 行内占位符（「合同正文：<待确认：...>」这种）也摘掉，但保留前半句
  joined = joined.replace(PLACEHOLDER_INLINE_RE, '')
  // 去掉渲染时加的列表前缀，否则会一轮轮累积成「- - - 」
  joined = joined
    .split('\n')
    .map(function (l) {
      return l.replace(/^\s*[-*]\s+/, '').replace(/^\s*\d+[.)]\s+/, '')
    })
    .join('\n')

  var normalized = joined.replace(/\n{3,}/g, '\n\n').trim()
  return dropContainedLines(normalized.split('\n')).join('\n')
}

/* ---------------------------------------------------------------------------
 * 第一步：体检（只认证据，不做判断）
 * ------------------------------------------------------------------------- */

function inspect(raw) {
  var text = String(raw == null ? '' : raw)
  var codeBlocks = extractCodeBlocks(text)
  var textNoCode = text.replace(CODE_G, ' ')
  // 分句基于「去掉代码块」的文本：代码正文里出现 json / 表格 这类字样
  // 会污染格式判定——那是代码内容，不是用户对输出的要求。
  var sentences = splitSentences(textNoCode)
  // 判断用的文本：代码块、路径、URL 都剥掉，避免把 data/orders.csv 的
  // 扩展名当成「输出格式 = csv」。
  var probeText = stripNoise(text)

  var verbs = extractTerms(probeText, VERBS)
  var artifacts = extractTerms(probeText, ARTIFACTS)

  // 含任务动词的句子 = 任务陈述（直接引用原文，不重写）
  var taskSentences = []
  var i
  for (i = 0; i < sentences.length; i++) {
    var s = sentences[i]
    if (taskSentences.indexOf(s) === -1 && extractTerms(s, VERBS).length > 0) taskSentences.push(s)
  }

  // 模糊词逐个定位，并记录同句是否给了具体维度
  var vague = []
  for (i = 0; i < sentences.length; i++) {
    var sent = sentences[i]
    var m = RE.vague.exec(sent)
    if (!m) continue
    var dimHit = null
    for (var d = 0; d < DIMENSIONS.length; d++) {
      if (sent.indexOf(DIMENSIONS[d]) !== -1) { dimHit = DIMENSIONS[d]; break }
    }
    vague.push({ word: m[0], sentence: truncate(sent, 60), dimension: dimHit })
  }

  return {
    text: text,
    probeText: probeText,
    sentences: sentences,
    codeBlocks: codeBlocks,
    chars: text.length,
    verbs: verbs,
    artifacts: artifacts,
    taskSentences: taskSentences,
    vague: vague,
    paths: (textNoCode.match(PATH_G) || []).slice(0, 5),
    urls: (textNoCode.match(URL_G) || []).slice(0, 5),
    hasCode: codeBlocks.length > 0,
    hasExternalRef: hasRe(RE.externalRef, probeText),
    hasFormat: hasRe(RE.format, probeText),
    hasAcceptance: hasRe(RE.acceptance, probeText),
    hasConstraint: hasRe(RE.constraint, probeText),
    hasExample: hasRe(RE.example, probeText),
    hasEnv: hasRe(RE.env, probeText),
    hasRole: hasRe(RE.role, probeText),
    isQuestion: hasRe(RE.question, probeText),
    // 连接词计数：中文整句常用逗号连接，按句号切句数不出并列任务，
    // 「然后/顺便/另外」这类连接词带出的追加动作才是多任务的真实信号。
    joinerCount: (probeText.match(
      /然后|接着|并且|同时|顺便|另外|还要|也要|再帮|再写|再给|最后再|之后再|完了再/g
    ) || []).length,
    isNumbered: hasRe(RE.numbered, text),
    // 变量占位符：运行时才填，必须逐字保留原样
    placeholders: (text.match(new RegExp(RE.placeholder.source, 'g')) || []).slice(0, 20),
    // 开放型任务（创意/解释/闲聊）：给它们套「验收标准」是荒谬的
    isOpenTask: hasRe(OPEN_TASK_RE, probeText),
  }
}

/* ---------------------------------------------------------------------------
 * 第二步：诊断（每条都要带原文证据）
 * ------------------------------------------------------------------------- */

function diagnose(f) {
  var out = []

  // 1. 引用了模型看不到的材料 —— 最致命，模型会开始猜
  if (f.hasExternalRef && !f.hasCode && f.paths.length === 0 && f.urls.length === 0 && f.chars < 800) {
    var refMatch = RE.externalRef.exec(f.text)
    out.push({
      level: 'high',
      id: 'external-ref',
      title: '引用的材料没有一起给出',
      evidence: refMatch ? refMatch[0] : '（指代词）',
      detail: '原文用了「' + (refMatch ? refMatch[0] : '这个') + '」这类指代，但正文里没有粘贴内容、没有文件路径、也没有链接。模型看不到那个东西，只能猜，猜错的方向通常还很自信。',
      fix: '把材料直接贴进来，或者给出可读取的完整路径。',
    })
  }

  // 2. 标准不可验收
  var realVague = []
  for (var i = 0; i < f.vague.length; i++) {
    if (!f.vague[i].dimension) realVague.push(f.vague[i])
  }
  if (realVague.length > 0) {
    var v = realVague[0]
    out.push({
      level: 'high',
      id: 'unverifiable',
      title: '标准无法判断做没做对',
      evidence: v.word,
      detail: '「' + v.word + '」没有说明朝哪个方向、做到什么程度。同类问题在原文出现 ' + realVague.length + ' 处。没有标准时，模型只能按它自己的口味选一个方向，返工多半出在这里。',
      fix: '把方向写死（速度 / 可读性 / 体积 / 内存 / 正确性），最好带一个可量的门槛。',
    })
  }

  // 3. 不知道要什么产出
  if (f.artifacts.length === 0 && f.verbs.length > 0 && !f.isQuestion) {
    out.push({
      level: 'high',
      id: 'no-artifact',
      title: '没说清楚要交付什么',
      evidence: f.verbs[0].term,
      detail: '原文有动作「' + f.verbs[0].term + '」，但没有说明产出形态。是完整文件、代码片段、还是一段结论？模型只能替你决定。',
      fix: '点明产物：完整可运行文件 / 关键片段 / 方案说明 / 只要结论。',
    })
  }

  // 4. 一格里塞了多个任务
  var distinctVerbs = []
  for (var j = 0; j < f.verbs.length; j++) distinctVerbs.push(f.verbs[j].term)
  if (f.joinerCount >= 1 && distinctVerbs.length >= 3 && !f.isNumbered) {
    out.push({
      level: 'mid',
      id: 'multi-task',
      title: '多个任务没排序',
      evidence: distinctVerbs.slice(0, 4).join(' / '),
      detail: '原文用「然后 / 顺便 / 另外」这类连接词串起了 ' + distinctVerbs.length +
        ' 个不同动作（' + f.joinerCount + ' 处连接词），但没有编号，也没说先后。' +
        '多动作长句里，靠后的要求被漏掉的概率明显更高。',
      fix: '拆成编号列表，并说明先后依赖；顺带说一句哪一步可以晚点做。',
    })
  }

  // 开放型任务（起名、头脑风暴、解释概念）不需要可验收的标准，
  // 对这些报「缺验收标准」等于劝用户给创意任务加 KPI。
  var softBudget = f.isOpenTask

  // 5. 没定输出格式
  // 门槛不能按长度设：极短输入恰恰缺得最多，而且优化结果里本来就有对应占位符，
  // 诊断少报会让「问题清单」和「待填清单」对不上。
  if (!f.hasFormat) {
    out.push({
      level: softBudget ? 'low' : 'mid',
      id: 'no-format',
      title: '没定输出格式',
      evidence: null,
      detail: '没说要以什么形式给回来。同一件事，模型可能给你一整篇说明，也可能只给三行代码。',
      fix: '指定格式：代码块 / 表格 / 分点 / 一段话 / 指定字数。',
    })
  }

  // 6. 没给约束
  if (!f.hasConstraint) {
    out.push({
      level: softBudget ? 'low' : 'mid',
      id: 'no-constraint',
      title: '没给任何边界',
      evidence: null,
      detail: '没说语言、版本、能不能引第三方库、哪些不能动。缺边界时模型会挑自己顺手的方案，可能和你的项目不搭。',
      fix: '补上：语言与版本、允许的依赖、不能改动的东西。',
    })
  }

  // 7. 没有验收标准 —— 开放型任务直接不报
  if (!f.hasAcceptance && f.verbs.length > 0 && !f.isOpenTask) {
    out.push({
      level: 'mid',
      id: 'no-acceptance',
      title: '没说什么算做完',
      evidence: null,
      detail: '没提任何验收条件。模型会以「看起来完成了」为终点，而不是以「能跑通」为终点。',
      fix: '写一句验收：能跑通不报错 / 通过某组用例 / 与现有实现结果一致。',
    })
  }

  // 8. 信息量太少
  if (f.chars < 12 && f.verbs.length > 0) {
    out.push({
      level: 'mid',
      id: 'too-short',
      title: '信息量不足以开工',
      evidence: truncate(f.text, 40),
      detail: '整句只有 ' + f.chars + ' 个字符。除了一句意图，没有背景、没有材料、没有边界。这种情况下模型补的每一个细节都是它自己编的。',
      fix: '至少补三样：背景（现状）、材料（输入）、期望（输出长什么样）。',
    })
  }

  // 9. 提问没给上下文
  if (f.isQuestion && !f.hasCode && f.paths.length === 0 && f.chars < 60) {
    out.push({
      level: 'mid',
      id: 'question-no-context',
      title: '提问没有上下文',
      evidence: truncate(f.text, 40),
      detail: '这是一个问题，但没有现状描述、没有报错信息、没有已尝试过的办法。「为什么 X 不行」这类问题，答案几乎完全取决于上下文。',
      fix: '补上：期望什么、实际什么、报错原文、已经试过什么。',
    })
  }

  // 10. 找不到运行环境
  if (!f.hasEnv && (f.verbs.length > 0 || f.hasCode)) {
    out.push({
      level: 'low',
      id: 'no-env',
      title: '没提运行环境',
      evidence: null,
      detail: '没提语言版本、操作系统或运行方式。同样的需求在不同环境下的正确做法差别很大（依赖管理、路径写法、编码）。',
      fix: '一句话交代环境和版本。',
    })
  }

  // 11. 没设角色 —— 权重最低，角色设定本身是弱优化手段
  if (!f.hasRole && f.chars > 40) {
    out.push({
      level: 'low',
      id: 'no-role',
      title: '没设领域视角（可选）',
      evidence: null,
      detail: '没说明希望以什么身份/深度回答（例如资深 SRE、编译器作者、前端）。这一条影响最小——它只调回答的侧重，不改变事实准确性，加不加都能用。',
      fix: '需要特定视角时才补，比如「按数据库内核实现的角度」。',
    })
  }

  return out
}

/* ---------------------------------------------------------------------------
 * 第三步：结构化（只用原文内容，缺口留占位符）
 * ------------------------------------------------------------------------- */

var PLACEHOLDER_TAG = '<待确认'

function buildSections(f) {
  var sec = []

  // 任务：直接引用原文里的任务句。
  // claimed 在这里就要建好——后面几个小节都靠它判断「这句是不是已经在别处出现过」。
  var claimed = {}
  var t
  var fallbackTask = false

  var taskValue = null
  if (f.taskSentences.length > 0) {
    if (f.taskSentences.length === 1) {
      taskValue = f.taskSentences[0]
    } else if (f.isNumbered) {
      taskValue = f.taskSentences.join('\n')
    } else {
      taskValue = f.taskSentences.map(function (s, i) { return (i + 1) + '. ' + s }).join('\n')
    }
    for (t = 0; t < f.taskSentences.length; t++) claimed[f.taskSentences[t]] = true
  } else if (f.isQuestion) {
    taskValue = f.text.trim()
    for (t = 0; t < f.sentences.length; t++) claimed[f.sentences[t]] = true
  } else if (f.sentences.length > 0) {
    // 兜底：动词表一句都没命中时，原样保留全文。
    // 留空会让整个输出退化成一堆占位符——那比「任务陈述不够精确」糟糕得多。
    taskValue = f.text.trim()
    fallbackTask = true
    for (t = 0; t < f.sentences.length; t++) claimed[f.sentences[t]] = true
  }

  sec.push({
    key: 'task',
    label: f.isQuestion && f.taskSentences.length === 0 ? '问题' : '任务',
    value: taskValue,
    hint: '你想让模型做什么',
    placeholder: '用一句话说清目标动作和对象',
    fallback: fallbackTask,
  })

  // 角色与背景：只收「独立成句」的角色描述。
  // 角色和任务写在同一句里时（「你是一个资深律师，请审阅这份合同」），
  // 那一句已经完整出现在任务小节，再摘一次就是重复，反而显得笨。
  var roleClauses = []
  for (t = 0; t < f.sentences.length; t++) {
    var roleSentence = f.sentences[t]
    if (claimed[roleSentence]) continue
    var roleParts = splitClauses(roleSentence)
    for (var r = 0; r < roleParts.length; r++) {
      if (!RE.role.test(roleParts[r])) continue
      if (roleClauses.indexOf(roleParts[r]) !== -1) continue
      roleClauses.push(roleParts[r])
      claimed[roleParts[r]] = true
    }
  }
  if (roleClauses.length > 0) {
    sec.push({
      key: 'role',
      label: '角色与背景',
      value: roleClauses.map(function (s) { return '- ' + s }).join('\n'),
      hint: '希望以什么身份、什么视角回答',
      placeholder: '',
    })
  }

  // 输入：代码块 + 路径 + 链接
  // 含变量占位符的句子也归这里 —— 它们是运行时才填进去的材料，
  // 留在「补充说明」里等于把输入项降级成附注。
  var phClauses = []
  for (t = 0; t < f.sentences.length; t++) {
    var phSentence = f.sentences[t]
    if (claimed[phSentence]) continue
    var phParts = splitClauses(phSentence)
    for (var pi = 0; pi < phParts.length; pi++) {
      if (!RE.placeholder.test(phParts[pi])) continue
      if (phClauses.indexOf(phParts[pi]) !== -1) continue
      phClauses.push(phParts[pi])
      claimed[phParts[pi]] = true
    }
  }

  var inputParts = []
  if (f.codeBlocks.length > 0) {
    for (var i = 0; i < f.codeBlocks.length; i++) inputParts.push(f.codeBlocks[i])
  }
  if (f.paths.length > 0) inputParts.push('相关文件：\n' + f.paths.map(function (p) { return '- ' + p }).join('\n'))
  if (f.urls.length > 0) inputParts.push('参考链接：\n' + f.urls.map(function (u) { return '- ' + u }).join('\n'))
  if (phClauses.length > 0) {
    inputParts.push('运行时填入：\n' + phClauses.map(function (s) { return '- ' + s }).join('\n'))
  }
  var inputValue = inputParts.length > 0 ? inputParts.join('\n\n') : null
  if (!inputValue && f.hasExternalRef) {
    inputValue = null // 明确留空，交给占位符说明「这里缺东西」
  }
  sec.push({
    key: 'input',
    label: '输入材料',
    value: inputValue,
    hint: '模型需要看到的东西',
    placeholder: f.hasExternalRef
      ? '原文提到了某份材料但没给出——把内容贴在这里，或给出可读取的完整路径'
      : '粘贴代码 / 数据 / 报错原文，或给出文件路径',
  })

  // 要求 / 输出格式 / 验收：取子句粒度的原文片段。
  // 取整句会把同一句复制进多个小节（「用 Python 写脚本，输出 Markdown 表格」
  // 会同时出现在任务、格式、验收里），既啰嗦，也看不出哪半句在回答哪件事。
  var reqClauses = pickClauses(f.sentences, RE.constraint)
  var reqValue = reqClauses.length > 0
    ? reqClauses.map(function (s) { return '- ' + s }).join('\n')
    : null
  sec.push({
    key: 'constraint',
    label: '要求与边界',
    value: reqValue,
    hint: '必须遵守的限制',
    placeholder: '语言与版本、允许的依赖、不能改动的东西、禁止的做法',
    // 通用默认值：用户没写时直接填上，让结果马上能用。界面上会标明是默认值。
    suggestion: DEFAULT_SUGGESTIONS.constraint,
  })

  // 输出格式
  var fmtClauses = pickClauses(f.sentences, RE.format)
  var fmtValue = fmtClauses.length > 0
    ? fmtClauses.map(function (s) { return '- ' + s }).join('\n')
    : null
  sec.push({
    key: 'format',
    label: '输出格式',
    value: fmtValue,
    hint: '东西以什么形式交回来',
    placeholder: '完整可运行文件 / 关键片段+说明 / 表格 / 分点结论（并指定要不要解释）',
    suggestion: DEFAULT_SUGGESTIONS.format,
  })

  // 验收
  var accClauses = pickClauses(f.sentences, RE.acceptance)
  var accValue = accClauses.length > 0
    ? accClauses.map(function (s) { return '- ' + s }).join('\n')
    : null
  sec.push({
    key: 'acceptance',
    label: '验收标准',
    value: accValue,
    hint: '怎么算做完',
    placeholder: '能跑通不报错 / 通过某组用例 / 与现有实现结果一致',
    suggestion: DEFAULT_SUGGESTIONS.acceptance,
  })

  // 零丢失：没被任何小节收走的句子进「补充说明」。
  // 只提取命中特定模式的句子，会把「你是一个资深律师」这类内容静默丢掉 ——
  // 那和编造是同一条底线的两端：既不能加，也不能减。而且这类内容往往正是
  // 角色设定和领域约束，丢了会明显拉低效果，输出却看起来更整齐。
  var buckets = [reqClauses, fmtClauses, accClauses]
  var b, k
  for (b = 0; b < buckets.length; b++) {
    for (k = 0; k < buckets[b].length; k++) claimed[buckets[b][k]] = true
  }

  var leftovers = []
  for (t = 0; t < f.sentences.length; t++) {
    var sentence = f.sentences[t]
    if (claimed[sentence]) continue // 整句已被任务小节引用，不再拆开重复一遍
    var clauses = splitClauses(sentence)
    for (k = 0; k < clauses.length; k++) {
      var clause = clauses[k]
      if (claimed[clause]) continue
      if (leftovers.indexOf(clause) !== -1) continue
      leftovers.push(clause)
    }
  }

  if (leftovers.length > 0) {
    sec.push({
      key: 'extra',
      label: '补充说明',
      value: leftovers.map(function (s) { return '- ' + s }).join('\n'),
      hint: '原文里其余的话，原样保留',
      placeholder: '',
    })
  }

  return sec
}

function renderOptimized(f, sections) {
  var lines = []
  var missing = 0
  var filled = []
  for (var i = 0; i < sections.length; i++) {
    var s = sections[i]
    lines.push('## ' + s.label)
    if (s.value) {
      lines.push(s.value)
    } else if (s.suggestion) {
      // 有通用默认值就直接填上：用户要的是「能直接拿去用」，
      // 而不是自己把每一格填完。填了哪些记在 filled 里，界面上会说明。
      lines.push(s.suggestion)
      filled.push({ key: s.key, label: s.label, value: s.suggestion })
    } else {
      missing++
      lines.push('<' + '待确认：' + s.placeholder + '>')
    }
    lines.push('')
  }
  var text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'

  return { text: text, missing: missing, filled: filled }
}

/* ---------------------------------------------------------------------------
 * 第四步：待确认清单（缺什么就问什么，给可选项）
 * ------------------------------------------------------------------------- */

function buildQuestions(f, findings) {
  var qs = []
  var ids = {}
  for (var i = 0; i < findings.length; i++) ids[findings[i].id] = true

  if (ids['external-ref']) {
    qs.push({ id: 'material', q: '被指代的那份材料是什么？', options: ['我贴原文', '我给文件路径', '我贴报错信息'] })
  }
  if (ids['unverifiable']) {
    qs.push({ id: 'direction', q: '要朝哪个方向改？做到什么程度？', options: ['更快（给出目标耗时）', '更好读（保持行为不变）', '更小/更省内存', '修掉某个具体错误'] })
  }
  if (!f.hasFormat || ids['no-artifact']) {
    qs.push({ id: 'format', q: '要什么形式的产出？', options: ['完整可运行文件', '关键片段 + 说明', '先给方案，确认后再写码', '只要结论'] })
  }
  if (!f.hasAcceptance || ids['no-acceptance']) {
    qs.push({ id: 'accept', q: '怎么算做对了？', options: ['能跑通不报错', '通过指定用例', '与现有实现结果一致', '我自己人工核对'] })
  }
  if (!f.hasEnv) {
    qs.push({ id: 'env', q: '运行环境是什么？', options: ['Python 3.x', 'Node.js', '浏览器', '不确定，按主流默认'] })
  }
  if (!f.hasConstraint || ids['no-constraint']) {
    qs.push({ id: 'bound', q: '有哪些不能碰或不许用的？', options: ['不许引第三方库', '保持现有接口不变', '不能改动其它文件', '没有限制'] })
  }
  if (ids['multi-task']) {
    qs.push({ id: 'order', q: '这几件事的先后与优先级？', options: ['按我列的顺序做', '先做第 1 件，其余等我确认', '都做，互不依赖'] })
  }
  if (ids['question-no-context']) {
    qs.push({ id: 'ctx', q: '补充现状：期望什么、实际什么？', options: ['我贴报错原文', '我描述复现步骤', '我贴相关配置'] })
  }
  return qs
}

/* ---------------------------------------------------------------------------
 * 第五步：输出自检
 * ---------------------------------------------------------------------------
 * 参照项目的做法是让模型「输出前内部核对」占位符 —— 那是模型的自述，验不了。
 * 这里是真正可执行的核对：逐项检查原文里不该丢的东西是否都还在输出里，
 * 结果直接呈现给用户，而不是让它悄悄过去。
 */

function verifyOutput(f, optimized) {
  var issues = []
  var i
  for (i = 0; i < f.codeBlocks.length; i++) {
    if (optimized.indexOf(f.codeBlocks[i]) === -1) issues.push('代码块丢失')
  }
  for (i = 0; i < f.placeholders.length; i++) {
    if (optimized.indexOf(f.placeholders[i]) === -1) issues.push('变量占位符丢失：' + f.placeholders[i])
  }
  for (i = 0; i < f.paths.length; i++) {
    if (optimized.indexOf(f.paths[i]) === -1) issues.push('路径丢失：' + f.paths[i])
  }
  for (i = 0; i < f.urls.length; i++) {
    if (optimized.indexOf(f.urls[i]) === -1) issues.push('链接丢失：' + f.urls[i])
  }
  return issues
}

/* ---------------------------------------------------------------------------
 * 汇总
 * ------------------------------------------------------------------------- */

function optimizePrompt(raw) {
  var original = String(raw == null ? '' : raw)
  // 「再优化」会把上一轮的结果喂回来，先剥掉我们自己加的那层骨架
  var cleaned = destructure(original)
  var restructured = cleaned !== original

  var f = inspect(cleaned)
  if (!f.text.trim()) {
    return { ok: false, code: 'EMPTY', error: '先输入一段提示词' }
  }
  var findings = diagnose(f)
  var sections = buildSections(f)
  var rendered = renderOptimized(f, sections)
  var questions = buildQuestions(f, findings)
  var checkIssues = verifyOutput(f, rendered.text)

  var high = 0
  var mid = 0
  var low = 0
  for (var i = 0; i < findings.length; i++) {
    if (findings[i].level === 'high') high++
    else if (findings[i].level === 'mid') mid++
    else low++
  }

  // 原文要素齐全时，如实说明只做了整理，不假装做了很多
  var fallbackTask = false
  for (var si = 0; si < sections.length; si++) {
    if (sections[si].key === 'task' && sections[si].fallback) fallbackTask = true
  }

  var verdict
  if (fallbackTask) {
    verdict = '没识别到明确的任务动作，任务一节原样保留了你的全文。'
  } else if (high === 0 && mid <= 1) {
    verdict = '这段提示词要素基本齐全，只做了归位整理。'
  } else if (high === 0) {
    verdict = '没有致命缺口，但有 ' + mid + ' 处会让模型猜的地方。'
  } else {
    verdict = '有 ' + high + ' 处会让模型替你决定的缺口。'
  }

  return {
    ok: true,
    raw: f.text,
    chars: f.chars,
    // 输入本身是本引擎产出的结构化文本（「再优化」场景），已先解构再处理
    restructured: restructured,
    optimized: rendered.text,
    missing: rendered.missing,
    // 哪些小节是用通用默认值填上的（用户没写，我们替他补了）。界面要标出来。
    filledByDefault: rendered.filled,
    sections: sections.map(function (s) {
      return { label: s.label, hint: s.hint, filled: !!s.value, value: s.value || null }
    }),
    findings: findings,
    questions: questions,
    counts: { high: high, mid: mid, low: low, total: findings.length },
    verdict: verdict,
    // 自检结果：原文里不该丢的东西是否都还在
    checks: { ok: checkIssues.length === 0, issues: checkIssues },
    placeholders: f.placeholders,
    isOpenTask: f.isOpenTask,
    stats: {
      sentences: f.sentences.length,
      codeBlocks: f.codeBlocks.length,
      verbs: f.verbs.map(function (v) { return v.term }),
      artifacts: f.artifacts.map(function (a) { return a.term }),
    },
  }
}

/* ---------------------------------------------------------------------------
 * 导出
 * ------------------------------------------------------------------------- */

globalThis.PromptOptimizerEngine = {
  version: 'rule-v2',
  optimize: optimizePrompt,
  // 分层暴露：测试要能单独验证某一层，而不是只能看总输出对不对
  _internals: {
    inspect: inspect,
    diagnose: diagnose,
    buildSections: buildSections,
    stripNoise: stripNoise,
    pickClauses: pickClauses,
    verifyOutput: verifyOutput,
    destructure: destructure,
    isStructured: isStructured,
  },
}
