/* ============================================================================
 * 提示词优化器 · 正式插件 UI 源码
 * ============================================================================
 * 这是一段函数体，由 build.mjs 嵌进 lib/client.js 的模块工厂里执行。
 * 外层负责提供 React（require('react')），引擎源码由 build 内联在它前面，
 * 结果挂到 globalThis.PromptOptimizerEngine 上。
 *
 * 与动态插件版（slot.client.js）的两处必须不同：
 *   1. 没有 styles 这个 builtin —— 自己造 <style> 标签插进 head，并在
 *      ctx.effect 里登记移除；
 *   2. 没有 host.call（那是动态插件专属的 Package-private RPC）—— 引擎
 *      就在同一个模块作用域里，直接同步调用，省掉一次往返。
 *
 * UI 部分与 slot.client.js 保持一致，包括那个坑的修法：slots 走 inject，
 * 不用 ctx.get 加 undefined 检查（apply 只调用一次，那次 return 是永久的）。
 * ========================================================================== */

var CSS = [
  // 包裹层不产生盒子，避免在工具行里多出一个占位元素
  '.dsh-po-wrap{display:contents}',

  // 入口按钮：尺寸和交互对齐输入框工具行里的其它图标按钮
  '.dsh-po-btn{display:inline-flex;align-items:center;justify-content:center;',
  'width:28px;height:28px;padding:0;flex:none;cursor:pointer;',
  'border:none;border-radius:6px;background:transparent;',
  'color:var(--dsw-alias-label-secondary,#8a8f98);line-height:1;',
  'transition:background-color .12s ease,color .12s ease}',
  '.dsh-po-btn:hover{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.14));',
  'color:var(--dsw-alias-label-primary,#1f2329)}',
  '.dsh-po-btn:focus-visible{outline:none;',
  'box-shadow:0 0 0 2px var(--dsw-alias-brand-primary,#4d6bfe)}',
  '.dsh-po-btn svg{display:block}',

  // 遮罩：全屏，点空白处关闭
  '.dsh-po-mask{position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483000;',
  'background:rgba(0,0,0,.32);display:flex;align-items:center;justify-content:center;',
  'padding:16px;box-sizing:border-box}',

  '.dsh-po-card{width:min(460px,100%);max-height:min(80vh,760px);box-sizing:border-box;',
  'display:flex;flex-direction:column;overflow:hidden;',
  'background:var(--dsw-alias-bg-overlay,#222);color:var(--dsw-alias-label-primary,#eee);',
  'border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));border-radius:12px;',
  'box-shadow:0 16px 48px rgba(0,0,0,.42);font-size:13px;font-family:inherit}',
  '.dsh-po-head{display:flex;align-items:center;justify-content:space-between;',
  'padding:11px 13px;flex:0 0 auto;font-weight:600;font-size:13px;',
  'border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22))}',
  '.dsh-po-head small{font-weight:400;font-size:11px;margin-left:8px;',
  'color:var(--dsw-alias-label-secondary,#999)}',
  '.dsh-po-x{border:none;background:transparent;cursor:pointer;padding:2px 7px;',
  'border-radius:6px;font-size:18px;line-height:1;',
  'color:var(--dsw-alias-label-secondary,#999)}',
  '.dsh-po-x:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.15));',
  'color:var(--dsw-alias-label-primary,#eee)}',
  '.dsh-po-body{padding:12px 13px;overflow:auto;flex:1 1 auto}',
  '.dsh-po-in{width:100%;box-sizing:border-box;min-height:92px;max-height:220px;',
  'resize:vertical;padding:9px 10px;border-radius:8px;font-size:13px;line-height:1.55;',
  'font-family:inherit;background:var(--dsw-alias-bg-base,#1a1a1a);',
  'color:var(--dsw-alias-label-primary,#eee);',
  'border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28))}',
  '.dsh-po-in:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#4d6bfe)}',
  '.dsh-po-row{display:flex;align-items:center;gap:9px;margin-top:10px;flex-wrap:wrap}',
  '.dsh-po-go{padding:7px 16px;border-radius:8px;border:none;cursor:pointer;',
  'background:var(--dsw-alias-brand-primary,#4d6bfe);color:#fff;font-size:13px;',
  'font-weight:500;font-family:inherit}',
  '.dsh-po-go:disabled{opacity:.5;cursor:default}',
  '.dsh-po-ghost{padding:7px 12px;border-radius:8px;cursor:pointer;font-size:12px;',
  'background:transparent;font-family:inherit;',
  'color:var(--dsw-alias-label-secondary,#999);',
  'border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28))}',
  '.dsh-po-ghost:hover{color:var(--dsw-alias-label-primary,#eee);',
  'border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.45))}',
  '.dsh-po-hint{font-size:11px;color:var(--dsw-alias-label-secondary,#999)}',
  '.dsh-po-msg{margin-top:9px;font-size:12px;display:none}',
  '.dsh-po-msg.on{display:block}',
  '.dsh-po-msg.err{color:var(--dsw-alias-state-error-primary,#f66)}',
  '.dsh-po-alert{margin-top:9px;padding:8px 10px;border-radius:8px;font-size:12px;',
  'line-height:1.6;word-break:break-word;',
  'background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#f66) 14%,transparent);',
  'color:var(--dsw-alias-state-error-primary,#f66)}',
  '.dsh-po-verdict{margin-top:11px;font-size:12px;',
  'color:var(--dsw-alias-label-secondary,#999)}',
  '.dsh-po-tabs{display:flex;gap:4px;margin-top:9px;flex-wrap:wrap;',
  'border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22))}',
  '.dsh-po-tab{padding:6px 11px;border:none;background:transparent;cursor:pointer;',
  'font-family:inherit;font-size:12px;border-radius:7px 7px 0 0;',
  'border-bottom:2px solid transparent;color:var(--dsw-alias-label-secondary,#999)}',
  '.dsh-po-tab.on{color:var(--dsw-alias-label-primary,#eee);',
  'border-bottom-color:var(--dsw-alias-brand-primary,#4d6bfe)}',
  '.dsh-po-pane{padding-top:9px}',
  '.dsh-po-out{width:100%;box-sizing:border-box;min-height:200px;resize:vertical;',
  'padding:10px;border-radius:8px;font-size:12.5px;line-height:1.6;',
  'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
  'background:var(--dsw-alias-bg-base,#1a1a1a);color:var(--dsw-alias-label-primary,#eee);',
  'border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28))}',
  '.dsh-po-out:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#4d6bfe)}',
  '.dsh-po-note{margin-top:7px;font-size:11px;line-height:1.6;',
  'color:var(--dsw-alias-label-secondary,#999)}',
  '.dsh-po-item{padding:8px 10px;border-radius:8px;margin-bottom:7px;',
  'background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1));',
  'border-left:3px solid var(--dsw-alias-border-l2,rgba(128,128,128,.4))}',
  '.dsh-po-item.high{border-left-color:var(--dsw-alias-state-error-primary,#f66)}',
  '.dsh-po-item.mid{border-left-color:var(--dsw-alias-state-warn-primary,#e9a23b)}',
  '.dsh-po-item.low{border-left-color:var(--dsw-alias-border-l2,rgba(128,128,128,.4))}',
  '.dsh-po-item h5{margin:0 0 4px;font-size:12.5px;font-weight:600}',
  '.dsh-po-item p{margin:0;font-size:12px;line-height:1.6;',
  'color:var(--dsw-alias-label-secondary,#aaa)}',
  '.dsh-po-ev{margin-top:5px;padding:5px 7px;border-radius:6px;font-size:11.5px;',
  'word-break:break-all;background:var(--dsw-alias-bg-base,rgba(0,0,0,.25));',
  'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
  'color:var(--dsw-alias-label-secondary,#999)}',
  '.dsh-po-fix{margin-top:5px;font-size:12px;',
  'color:var(--dsw-alias-state-success-primary,#4caf7d)}',
  '.dsh-po-q{margin-bottom:10px}',
  '.dsh-po-q-t{font-size:12.5px}',
  '.dsh-po-q-o{margin-top:3px;font-size:11.5px;',
  'color:var(--dsw-alias-label-secondary,#999)}',
].join('')

// 图标：三行递减的文字 + 一颗星，描边风格对齐工具行里的其它图标
var ICON_PATHS = [
  'M2.1 3.4h7.4M2.1 6.6h4.8M2.1 9.8h3.2',
  'M11.7 7.3l1.1 2.55 2.55 1.1-2.55 1.1-1.1 2.55-1.1-2.55-2.55-1.1 2.55-1.1z',
]

// 没有 styles builtin，就自己造一个 style 标签；返回移除函数供 ctx.effect 登记
function installStyles() {
  var el = document.createElement('style')
  el.setAttribute('data-dsh-po', '1')
  el.textContent = CSS
  document.head.appendChild(el)
  return function () {
    if (el.parentNode) el.parentNode.removeChild(el)
  }
}

// 引擎由 build 内联在本模块作用域里，挂到 globalThis.PromptOptimizerEngine
function getEngine() {
  var e = typeof globalThis !== 'undefined' ? globalThis.PromptOptimizerEngine : undefined
  if (!e || typeof e.optimize !== 'function') return null
  return e
}

function PromptOptimizer() {
  const openS = React.useState(false)
  const open = openS[0]
  const setOpen = openS[1]

  const textS = React.useState('')
  const text = textS[0]
  const setText = textS[1]

  const resultS = React.useState(null)
  const result = resultS[0]
  const setResult = resultS[1]

  const errorS = React.useState(null)
  const error = errorS[0]
  const setError = errorS[1]

  const tabS = React.useState('result')
  const tab = tabS[0]
  const setTab = tabS[1]

  // 用户对结果的修改。null 表示没改过，直接显示引擎产出的原文。
  const editedS = React.useState(null)
  const edited = editedS[0]
  const setEdited = editedS[1]

  const copiedS = React.useState(false)
  const copied = copiedS[0]
  const setCopied = copiedS[1]

  // 换了一轮结果就丢掉上一轮的修改，否则会把旧文本当成新结果
  React.useEffect(() => {
    setEdited(null)
  }, [result])

  // 结果框里当前该显示的文本：用户改过就用改过的
  function currentText() {
    if (edited != null) return edited
    return result ? result.optimized : ''
  }

  function doCopy() {
    const cur = currentText()
    if (!cur) return
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(cur).then(
        function () {
          setCopied(true)
          setTimeout(function () {
            setCopied(false)
          }, 1500)
        },
        function () {
          setError('复制失败，请手动选中文本复制')
        },
      )
    } else {
      // 不做假成功：拿不到剪贴板就明确说
      setError('这个环境没有剪贴板 API，请手动选中文本复制')
    }
  }

  // 把结果（可能是用户改过的）当作新输入再优化一轮。
  // 引擎会先解构掉我们自己加的骨架，所以这一步是收敛的，不会越滚越大。
  function reoptimize() {
    const cur = currentText()
    if (!cur || !cur.trim()) return
    setText(cur)
    setEdited(null)
    run(cur)
  }

  // 引擎是纯函数、毫秒级，同模块作用域里直接调用，不需要 RPC
  function run(override) {
    const value = String(override != null ? override : text == null ? '' : text)
    if (!value.trim()) {
      setError('先输入一段提示词')
      return
    }
    const eng = getEngine()
    if (!eng) {
      setError('引擎未就绪：PromptOptimizerEngine 没有挂上')
      return
    }
    setError(null)
    let r = null
    try {
      r = eng.optimize(value)
    } catch (e) {
      setResult(null)
      setError('引擎出错：' + String((e && e.message) || e))
      return
    }
    if (!r || r.ok === false) {
      setResult(null)
      setError(String((r && r.error) || '优化失败'))
      return
    }
    setResult(r)
    setTab('result')
  }

  function onKeyDown(e) {
    if (e && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      run()
    }
  }

  const icon = React.createElement(
    'svg',
    {
      width: 18,
      height: 18,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    ICON_PATHS.map((d, i) => React.createElement('path', { key: 'p' + i, d: d })),
  )

  const trigger = React.createElement(
    'button',
    {
      className: 'dsh-po-btn',
      type: 'button',
      title: '提示词优化器：先查缺口，再结构化',
      'aria-label': '提示词优化器',
      onClick: () => setOpen(true),
    },
    icon,
  )

  if (!open) {
    return React.createElement('div', { className: 'dsh-po-wrap' }, trigger)
  }

  const body = []

  body.push(
    React.createElement('textarea', {
      key: 'in',
      className: 'dsh-po-in',
      placeholder: '把你要发出去的提示词粘到这里…\n\n例如：帮我写个爬虫，抓某网站的商品名和价格',
      spellCheck: false,
      value: text,
      onChange: (e) => setText(e.target.value),
      onKeyDown: onKeyDown,
    }),
  )

  body.push(
    React.createElement('div', { className: 'dsh-po-row', key: 'row' }, [
      React.createElement(
        'button',
        {
          className: 'dsh-po-go',
          type: 'button',
          // 不能直接写 onClick: run —— React 会把事件对象当第一个参数传进来，
          // 而 run(override) 会把它当成「要优化的文本」，String(事件) 就是 "[object Object]"。
          // 实测症状：第二次点「优化」，## 任务 变成了 [object Object]。
          onClick: () => run(),
          key: 'go',
        },
        '优化',
      ),
      React.createElement('span', { className: 'dsh-po-hint', key: 'kbd' }, 'Ctrl/⌘ + Enter'),
      result
        ? React.createElement(
            'span',
            { className: 'dsh-po-hint', key: 'cnt', style: { marginLeft: 'auto' } },
            '缺口 ' + result.counts.high + ' 严重 / ' + result.counts.mid + ' 中等',
          )
        : null,
    ]),
  )

  if (error) {
    body.push(React.createElement('div', { className: 'dsh-po-msg on err', key: 'err' }, error))
  }

  if (result) {
    body.push(React.createElement('div', { className: 'dsh-po-verdict', key: 'v' }, result.verdict))

    const tabDefs = [
      { id: 'result', label: '优化后' },
      { id: 'findings', label: '诊断 ' + result.counts.total },
      { id: 'questions', label: '待确认 ' + result.questions.length },
    ]
    body.push(
      React.createElement(
        'div',
        { className: 'dsh-po-tabs', key: 'tabs' },
        tabDefs.map((t) =>
          React.createElement(
            'button',
            {
              key: t.id,
              type: 'button',
              className: 'dsh-po-tab' + (tab === t.id ? ' on' : ''),
              onClick: () => setTab(t.id),
            },
            t.label,
          ),
        ),
      ),
    )

    const pane = []

    if (tab === 'result') {
      // 自检没过必须摆到明面上：那意味着优化过程本身丢了原文里的东西
      if (result.checks && result.checks.ok === false) {
        pane.push(
          React.createElement('div', { className: 'dsh-po-alert', key: 'al' }, [
            React.createElement('strong', { key: 's' }, '自检没过：'),
            React.createElement('span', { key: 'i' }, result.checks.issues.join('；')),
          ]),
        )
      }

      pane.push(
        React.createElement('textarea', {
          key: 'out',
          className: 'dsh-po-out',
          spellCheck: false,
          value: currentText(),
          onChange: (e) => setEdited(e.target.value),
        }),
      )

      pane.push(
        React.createElement('div', { className: 'dsh-po-row', key: 'ops' }, [
          React.createElement(
            'button',
            { className: 'dsh-po-ghost', type: 'button', onClick: doCopy, key: 'cp' },
            copied ? '已复制' : '复制',
          ),
          React.createElement(
            'button',
            {
              className: 'dsh-po-ghost',
              type: 'button',
              onClick: reoptimize,
              key: 'ro',
              title: '把上面这段（含你的修改）当作新输入，再优化一轮',
            },
            '再优化',
          ),
          edited != null
            ? React.createElement('span', { className: 'dsh-po-hint', key: 'ed' }, '已手动修改')
            : null,
        ]),
      )

      pane.push(
        React.createElement(
          'div',
          { className: 'dsh-po-note', key: 'n1' },
          result.missing > 0
            ? '<待确认> 标的是原文没说的信息，需要你自己补 —— 我没有替你编。补完可以直接点「再优化」。'
            : '这段没有信息缺口了。可以直接在上面改，改完点「再优化」。',
        ),
      )

      // 标明哪几节是我们替他补的：不能让用户以为那是他说过的话
      if (result.filledByDefault && result.filledByDefault.length > 0) {
        pane.push(
          React.createElement(
            'div',
            { className: 'dsh-po-note', key: 'nfd' },
            '这几节你没写，我填了通用默认值（可以直接在上面改）：' +
              result.filledByDefault.map((x) => x.label).join('、'),
          ),
        )
      }

      if (result.placeholders && result.placeholders.length > 0) {
        pane.push(
          React.createElement(
            'div',
            { className: 'dsh-po-note', key: 'n2' },
            '已逐字保留 ' + result.placeholders.length + ' 个变量占位符：' +
              result.placeholders.join('、'),
          ),
        )
      }

      // 输入本身是上一轮的结构化结果：这个提示让「再优化」的行为可预期
      if (result.restructured) {
        pane.push(
          React.createElement(
            'div',
            { className: 'dsh-po-note', key: 'n4' },
            '这一轮的输入是上一轮的结果，已剥掉小节标题和占位符再处理（所以多次点击是收敛的）。',
          ),
        )
      }
    }

    if (tab === 'findings') {
      if (!result.findings.length) {
        pane.push(React.createElement('div', { className: 'dsh-po-note', key: 'nf' }, '没有发现硬缺口。'))
      }
      result.findings.forEach((f, i) => {
        const kids = [
          React.createElement('h5', { key: 'h' }, f.title),
          React.createElement('p', { key: 'p' }, f.detail),
        ]
        if (f.evidence) {
          kids.push(React.createElement('div', { className: 'dsh-po-ev', key: 'ev' }, '原文：' + f.evidence))
        }
        kids.push(React.createElement('div', { className: 'dsh-po-fix', key: 'fx' }, '补法：' + f.fix))
        pane.push(React.createElement('div', { className: 'dsh-po-item ' + f.level, key: 'f' + i }, kids))
      })
    }

    if (tab === 'questions') {
      if (!result.questions.length) {
        pane.push(React.createElement('div', { className: 'dsh-po-note', key: 'nq' }, '没有待确认项。'))
      }
      result.questions.forEach((q, i) => {
        pane.push(
          React.createElement('div', { className: 'dsh-po-q', key: 'q' + i }, [
            React.createElement('div', { className: 'dsh-po-q-t', key: 't' }, '· ' + q.q),
            React.createElement('div', { className: 'dsh-po-q-o', key: 'o' }, '　可选：' + q.options.join(' / ')),
          ]),
        )
      })
    }

    body.push(React.createElement('div', { className: 'dsh-po-pane', key: 'pane' }, pane))
  }

  const card = React.createElement('div', { className: 'dsh-po-card' }, [
    React.createElement('div', { className: 'dsh-po-head', key: 'head' }, [
      React.createElement('span', { key: 'ttl' }, [
        '提示词优化器',
        React.createElement('small', { key: 'sub' }, '先诊断，再结构化'),
      ]),
      React.createElement(
        'button',
        {
          className: 'dsh-po-x',
          type: 'button',
          title: '关闭',
          'aria-label': '关闭',
          onClick: () => setOpen(false),
          key: 'x',
        },
        '×',
      ),
    ]),
    React.createElement('div', { className: 'dsh-po-body', key: 'body' }, body),
  ])

  // 点遮罩空白处关闭；点卡片内部不关（用 e.target === e.currentTarget 判定）
  const mask = React.createElement(
    'div',
    {
      className: 'dsh-po-mask',
      onClick: (e) => {
        if (e.target === e.currentTarget) setOpen(false)
      },
    },
    card,
  )

  return React.createElement('div', { className: 'dsh-po-wrap' }, [trigger, mask])
}

function apply(ctx) {
  // 样式属于本插件的 Fiber，stop 时移除
  ctx.effect(() => installStyles())

  ctx.slots.inject('conversation.input.right', () =>
    ctx.slots.register(
      { name: 'conversation.input.right', id: 'prompt-optimizer', order: 50 },
      PromptOptimizer,
    ),
  )
}

return {
  // slots 必须是硬依赖：apply 只调用一次，那一刻服务没就绪就只能永久失效
  inject: ['slots'],
  apply: apply,
}
