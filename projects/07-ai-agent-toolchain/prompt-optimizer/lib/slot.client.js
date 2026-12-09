/* ============================================================================
 * 提示词优化器 · Slot 版 Client 侧
 * ============================================================================
 * 注册到 conversation.input.right —— 输入框工具行里、发送按钮之前的位置。
 * 该槽是 replaceRisk: none 的 list 槽，只追加不替换别人的内容。
 *
 * 与注入脚本版的根本区别：UI 由 DSH 的 React 渲染，位置由布局决定。
 * 它不会再浮在内容上、不会盖住任何东西，也就不需要拖动和位置记忆。
 *
 * 约束（Client Builtin 只有 ctx / React / host / styles / console）：
 * 没有 document、window、navigator、setTimeout。于是：
 *   - 剪贴板改用「聚焦即全选」的 textarea 原生行为，不需要单独的实现；
 *   - 弹层用不了 portal（ReactDOM 不可用），改成全屏遮罩里居中的卡片，
 *     顺带绕开了「相对按钮定位需要 getBoundingClientRect」这件事。
 * 一律用 React.createElement，不用 JSX —— 这里没有编译步骤。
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

return {
  // slots 必须是硬依赖，不能靠 ctx.get('slots') + undefined 检查兜底：
  // apply 只会被调用一次，那一刻若 slots 服务还没挂载（client 侧各服务的
  // 加载顺序不由本插件决定），拿到 undefined 就只能 return，而那次 return
  // 是永久的。症状极具迷惑性 —— 插件状态显示 running、waitingFor 是空的、
  // 什么错都不报，但槽里空空如也。声明 inject 后 Cordis 会等服务就绪再调 apply。
  inject: ['slots'],

  apply(ctx) {
    // 样式属于本 Package 的 Fiber，随 stop / update 一起清掉
    ctx.effect(() => styles.insert(CSS))

    function PromptOptimizer() {
      const openS = React.useState(false)
      const open = openS[0]
      const setOpen = openS[1]

      const textS = React.useState('')
      const text = textS[0]
      const setText = textS[1]

      const busyS = React.useState(false)
      const busy = busyS[0]
      const setBusy = busyS[1]

      const resultS = React.useState(null)
      const result = resultS[0]
      const setResult = resultS[1]

      const errorS = React.useState(null)
      const error = errorS[0]
      const setError = errorS[1]

      const tabS = React.useState('result')
      const tab = tabS[0]
      const setTab = tabS[1]

      function run() {
        const value = String(text == null ? '' : text)
        if (!value.trim()) {
          setError('先输入一段提示词')
          return
        }
        setBusy(true)
        setError(null)
        host
          .call('optimize', { text: value })
          .then((r) => {
            if (r && r.ok === false) {
              setResult(null)
              setError(String(r.error || '优化失败'))
            } else {
              setResult(r)
              setTab('result')
            }
            setBusy(false)
          })
          .catch((e) => {
            setResult(null)
            setError(String((e && e.message) || e))
            setBusy(false)
          })
      }

      function onKeyDown(e) {
        if (e && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          if (!busy) run()
        }
      }

      // 点击即全选：Client 侧拿不到 navigator/document，用 textarea 的原生行为代替。
      // 这不是降级方案 —— 全选本来就该这么做。
      function selectAll(e) {
        if (e && e.target && typeof e.target.select === 'function') e.target.select()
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
            { className: 'dsh-po-go', type: 'button', onClick: run, disabled: busy, key: 'go' },
            busy ? '优化中…' : '优化',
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
              readOnly: true,
              spellCheck: false,
              value: result.optimized,
              onFocus: selectAll,
            }),
          )

          pane.push(
            React.createElement('div', { className: 'dsh-po-note', key: 'n1' },
              result.missing > 0
                ? '<待确认> 标的是原文没说的信息，需要你自己补 —— 我没有替你编。'
                : '这次没有发现信息缺口。',
            ),
          )

          if (result.placeholders && result.placeholders.length > 0) {
            pane.push(
              React.createElement('div', { className: 'dsh-po-note', key: 'n2' },
                '已逐字保留 ' + result.placeholders.length + ' 个变量占位符：' +
                  result.placeholders.join('、'),
              ),
            )
          }

          pane.push(
            React.createElement('div', { className: 'dsh-po-note', key: 'n3' },
              '点一下上面的框会自动全选，再按 Ctrl/⌘ + C 复制。',
            ),
          )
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

    ctx.slots.inject('conversation.input.right', () =>
      ctx.slots.register(
        { name: 'conversation.input.right', id: 'prompt-optimizer', order: 50 },
        PromptOptimizer,
      ),
    )
  },
}
