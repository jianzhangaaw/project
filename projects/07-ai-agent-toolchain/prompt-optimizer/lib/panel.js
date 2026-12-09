/* ============================================================================
 * 提示词优化器 · 页面面板
 * ============================================================================
 * 由插件路由 /dsh-po/panel.js 原样提供，在 index.html 里以 <script defer> 注入。
 * 因此它是普通页面脚本：DOM、window、navigator 都能用，不受动态插件
 * Client Builtin 的限制。
 *
 * 依赖 /dsh-po/engine.js 先加载并挂好 window.PromptOptimizerEngine。
 * 引擎缺失就直接不挂载并报错——安静地什么都不做是最难查的失败方式。
 * ========================================================================== */

;(function () {
  'use strict'

  // 幂等：DSH 是 SPA，脚本可能被注入多次，重复挂载会出现两个按钮
  if (window.__dshPromptOptimizer) return
  window.__dshPromptOptimizer = true

  var ENGINE = window.PromptOptimizerEngine
  if (!ENGINE || typeof ENGINE.optimize !== 'function') {
    console.error('[prompt-optimizer] engine 未加载（/dsh-po/engine.js），面板未挂载')
    return
  }

  var CSS = [
    // 入口：贴右边缘的小图标，尺寸对齐界面里其它工具图标。
    // 做成纯图标是因为它是个常驻的入口，占宽了会一直压着内容。
    // 垂直位置用 bottom 而不是 top：右下角被余额挂件占着（right:0;bottom:0，约 250px 见方），
    // 用 bottom 定位能自然待在它上方，换屏幕高度也不会压上去。
    '.dsh-po-trigger{position:fixed;right:0;bottom:30%;z-index:2147483000;',
    'width:32px;height:32px;padding:0;box-sizing:border-box;',
    'display:inline-flex;align-items:center;justify-content:center;',
    // 默认无底色、无边框，就是一枚描边图标浮在页面上，和界面里其它工具图标一致。
    // 带底色会在浅色主题下变成一块深色方块，比图标本身抢眼得多。
    'border:none;border-radius:8px 0 0 8px;background:transparent;',
    'color:var(--dsw-alias-label-secondary,#6b7280);line-height:1;',
    // 平时压得很淡：它是个悬浮入口，盖在内容上是必然的，只能靠低存在感减少干扰
    'font-family:inherit;cursor:grab;opacity:.45;',
    'transition:opacity .16s ease,color .16s ease,background-color .16s ease}',
    '.dsh-po-trigger:hover{opacity:1;color:var(--dsw-alias-label-primary,#1f2329);',
    'background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.14))}',
    '.dsh-po-trigger:active{cursor:grabbing}',
    '.dsh-po-trigger[hidden]{display:none}',
    '.dsh-po-trigger svg{display:block}',

    '.dsh-po-panel{position:fixed;right:10px;top:50%;transform:translateY(-50%);',
    // border-box：placePanel 按 460 算位置，没有它实际渲染会宽出 2px 边框，
    // 算出来的左边和渲染出来的左边对不上
    'box-sizing:border-box;width:min(460px,calc(100vw - 24px));max-height:min(80vh,760px);',
    'display:flex;flex-direction:column;z-index:2147483100;',
    'background:var(--dsw-alias-bg-overlay,#222);color:var(--dsw-alias-label-primary,#eee);',
    'border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));border-radius:12px;',
    'box-shadow:0 16px 48px rgba(0,0,0,.42);font-size:13px;overflow:hidden;',
    'font-family:inherit}',
    '.dsh-po-panel[hidden]{display:none}',
    '.dsh-po-head{display:flex;align-items:center;justify-content:space-between;',
    'padding:11px 13px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));',
    'font-weight:600;font-size:13px;flex:0 0 auto}',
    '.dsh-po-head small{font-weight:400;color:var(--dsw-alias-label-secondary,#999);',
    'margin-left:8px;font-size:11px}',
    '.dsh-po-x{border:none;background:transparent;color:var(--dsw-alias-label-secondary,#999);',
    'font-size:18px;line-height:1;cursor:pointer;padding:2px 7px;border-radius:6px}',
    '.dsh-po-x:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.15));',
    'color:var(--dsw-alias-label-primary,#eee)}',
    '.dsh-po-body{padding:12px 13px;overflow:auto;flex:1 1 auto}',
    '.dsh-po-in{width:100%;box-sizing:border-box;min-height:92px;max-height:220px;resize:vertical;',
    'padding:9px 10px;border-radius:8px;font-size:13px;line-height:1.55;font-family:inherit;',
    'background:var(--dsw-alias-bg-base,#1a1a1a);color:var(--dsw-alias-label-primary,#eee);',
    'border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28))}',
    '.dsh-po-in:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#4d6bfe)}',
    '.dsh-po-row{display:flex;align-items:center;gap:9px;margin-top:10px}',
    '.dsh-po-go{padding:7px 16px;border-radius:8px;border:none;cursor:pointer;',
    'background:var(--dsw-alias-brand-primary,#4d6bfe);color:#fff;font-size:13px;',
    'font-weight:500;font-family:inherit}',
    '.dsh-po-go:disabled{opacity:.5;cursor:default}',
    '.dsh-po-ghost{padding:7px 12px;border-radius:8px;cursor:pointer;font-size:12px;',
    'background:transparent;font-family:inherit;',
    'border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));',
    'color:var(--dsw-alias-label-secondary,#999)}',
    '.dsh-po-ghost:hover{color:var(--dsw-alias-label-primary,#eee);',
    'border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.45))}',
    '.dsh-po-hint{color:var(--dsw-alias-label-secondary,#999);font-size:11px}',
    '.dsh-po-msg{margin-top:9px;font-size:12px;display:none}',
    '.dsh-po-msg.on{display:block}',
    '.dsh-po-msg.err{color:var(--dsw-alias-state-error-primary,#f66)}',
    '.dsh-po-alert{margin-top:9px;padding:8px 10px;border-radius:8px;font-size:12px;',
    'line-height:1.6;word-break:break-word;',
    'background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#f66) 14%,transparent);',
    'color:var(--dsw-alias-state-error-primary,#f66)}',
    '.dsh-po-verdict{margin-top:11px;font-size:12px;',
    'color:var(--dsw-alias-label-secondary,#999)}',
    '.dsh-po-tabs{display:flex;gap:4px;margin-top:9px;',
    'border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22))}',
    '.dsh-po-tab{padding:6px 11px;border:none;background:transparent;cursor:pointer;',
    'color:var(--dsw-alias-label-secondary,#999);font-size:12px;font-family:inherit;',
    'border-radius:7px 7px 0 0;border-bottom:2px solid transparent}',
    '.dsh-po-tab.on{color:var(--dsw-alias-label-primary,#eee);',
    'border-bottom-color:var(--dsw-alias-brand-primary,#4d6bfe)}',
    '.dsh-po-pane{padding-top:9px}',
    '.dsh-po-out{width:100%;box-sizing:border-box;min-height:200px;resize:vertical;',
    'padding:10px;border-radius:8px;font-size:12.5px;line-height:1.6;',
    'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
    'background:var(--dsw-alias-bg-base,#1a1a1a);color:var(--dsw-alias-label-primary,#eee);',
    'border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28))}',
    '.dsh-po-out:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#4d6bfe)}',
    '.dsh-po-note{font-size:11px;color:var(--dsw-alias-label-secondary,#999);',
    'margin-top:7px;line-height:1.6}',
    '.dsh-po-item{padding:8px 10px;border-radius:8px;margin-bottom:7px;',
    'background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1));',
    'border-left:3px solid var(--dsw-alias-border-l2,rgba(128,128,128,.4))}',
    '.dsh-po-item.high{border-left-color:var(--dsw-alias-state-error-primary,#f66)}',
    '.dsh-po-item.mid{border-left-color:var(--dsw-alias-state-warn-primary,#e9a23b)}',
    '.dsh-po-item.low{border-left-color:var(--dsw-alias-border-l2,rgba(128,128,128,.4))}',
    '.dsh-po-item h5{margin:0 0 4px;font-size:12.5px;font-weight:600}',
    '.dsh-po-item p{margin:0;font-size:12px;line-height:1.6;',
    'color:var(--dsw-alias-label-secondary,#aaa)}',
    '.dsh-po-ev{margin-top:5px;font-size:11.5px;padding:5px 7px;border-radius:6px;',
    'background:var(--dsw-alias-bg-base,rgba(0,0,0,.25));word-break:break-all;',
    'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
    'color:var(--dsw-alias-label-secondary,#999)}',
    '.dsh-po-fix{margin-top:5px;font-size:12px;',
    'color:var(--dsw-alias-state-success-primary,#4caf7d)}',
    '.dsh-po-q{margin-bottom:10px}',
    '.dsh-po-q-t{font-size:12.5px}',
    '.dsh-po-q-o{margin-top:3px;font-size:11.5px;',
    'color:var(--dsw-alias-label-secondary,#999)}',
    '.dsh-po-flash{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);',
    'z-index:2147483200;padding:7px 14px;border-radius:20px;font-size:12px;',
    'background:var(--dsw-alias-bg-overlay,#222);color:var(--dsw-alias-label-primary,#eee);',
    'border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));',
    'box-shadow:0 6px 20px rgba(0,0,0,.35);opacity:0;pointer-events:none;',
    'transition:opacity .2s ease}',
    '.dsh-po-flash.on{opacity:1}',
  ].join('')

  var styleEl = document.createElement('style')
  styleEl.setAttribute('data-dsh-po', '1')
  styleEl.textContent = CSS
  document.head.appendChild(styleEl)

  /* ---------------------------------------------------------------- 小工具 */

  function el(tag, attrs, kids) {
    var node = document.createElement(tag)
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k]
        if (v == null) return
        if (k === 'class') node.className = v
        else if (k === 'text') node.textContent = v
        else if (k === 'html') node.innerHTML = v
        else if (k === 'value') node.value = v
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v)
        } else node.setAttribute(k, v)
      })
    }
    if (kids) {
      ;[].concat(kids).forEach(function (c) {
        if (c == null || c === false) return
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c)
      })
    }
    return node
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild)
  }

  var flashEl = el('div', { class: 'dsh-po-flash' })
  var flashTimer = null
  function flash(text) {
    flashEl.textContent = text
    flashEl.classList.add('on')
    if (flashTimer) clearTimeout(flashTimer)
    flashTimer = setTimeout(function () {
      flashEl.classList.remove('on')
    }, 1600)
  }

  /* ---------------------------------------------------------------- 状态 */

  var state = { open: false, tab: 'result', result: null }

  /* ------------------------------------------------------------ 按钮位置 */
  /* 默认贴右边缘，可拖动 + 记住位置：界面各处的宽度会随布局变，写死坐标早晚压住东西。
     不去查产品内部的 class 名定位——那种选择器随时会变，变了还不报错。 */

  var POS_KEY = 'dsh-po-pos-v1'

  function loadPos() {
    try {
      var raw = localStorage.getItem(POS_KEY)
      if (!raw) return null
      var p = JSON.parse(raw)
      if (typeof p.left !== 'number' || typeof p.top !== 'number') return null
      if (!isFinite(p.left) || !isFinite(p.top)) return null
      // 窗口变小后旧坐标可能落到视口外，钳回来而不是丢弃
      var maxL = Math.max(0, window.innerWidth - 130)
      var maxT = Math.max(0, window.innerHeight - 44)
      return { left: Math.min(Math.max(0, p.left), maxL), top: Math.min(Math.max(0, p.top), maxT) }
    } catch (e) {
      return null
    }
  }

  function savePos() {
    try {
      var r = trigger.getBoundingClientRect()
      localStorage.setItem(
        POS_KEY,
        JSON.stringify({ left: Math.round(r.left), top: Math.round(r.top) }),
      )
    } catch (e) {
      /* 隐私模式等场景写不进去，不影响本轮使用 */
    }
  }

  function applyPos() {
    var p = loadPos()
    if (!p) return
    // 默认定位是 right:0 + bottom:30%，一旦给了 left/top 就必须把这两个让开，
    // 否则两对属性同时生效时元素会被拉成意料之外的样子
    trigger.style.right = 'auto'
    trigger.style.bottom = 'auto'
    trigger.style.left = p.left + 'px'
    trigger.style.top = p.top + 'px'
  }

  // 拖动结束后紧接着的那次 click 不该被当成「打开」
  var suppressClick = false

  /* ---------------------------------------------------------------- 视图 */

  // 图标：三行递减的文字 + 一颗星，描边风格对齐界面里其它工具图标
  var TRIGGER_ICON = [
    '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor"',
    ' stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
    '<path d="M2.1 3.4h7.4M2.1 6.6h4.8M2.1 9.8h3.2"/>',
    '<path d="M11.7 7.3l1.1 2.55 2.55 1.1-2.55 1.1-1.1 2.55-1.1-2.55-2.55-1.1 2.55-1.1z"/>',
    '</svg>',
  ].join('')

  var trigger = el('button', {
    class: 'dsh-po-trigger',
    type: 'button',
    title: '提示词优化器：先查缺口，再结构化（可拖动）',
    'aria-label': '提示词优化器',
    html: TRIGGER_ICON,
    onclick: function () {
      if (suppressClick) {
        suppressClick = false
        return
      }
      setOpen(true)
    },
  })

  trigger.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return
    var rect = trigger.getBoundingClientRect()
    var startX = e.clientX
    var startY = e.clientY
    var offX = e.clientX - rect.left
    var offY = e.clientY - rect.top
    var moved = false

    function onMove(ev) {
      // 几个像素的抖动不算拖动，否则轻微手抖就打不开面板
      if (!moved && Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 4) return
      moved = true
      trigger.style.right = 'auto'
      trigger.style.bottom = 'auto'
      trigger.style.left = Math.max(0, ev.clientX - offX) + 'px'
      trigger.style.top = Math.max(0, ev.clientY - offY) + 'px'
    }
    function onUp() {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      if (moved) {
        suppressClick = true
        savePos()
      }
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    e.preventDefault()
  })

  var input = el('textarea', {
    class: 'dsh-po-in',
    placeholder: '把你要发出去的提示词粘到这里…\n\n例如：帮我写个爬虫，抓某网站的商品名和价格',
    spellcheck: 'false',
  })

  var goBtn = el('button', { class: 'dsh-po-go', type: 'button', text: '优化' })
  var countHint = el('span', { class: 'dsh-po-hint' })
  var msgEl = el('div', { class: 'dsh-po-msg' })
  var resultsEl = el('div')

  var panel = el('div', { class: 'dsh-po-panel', hidden: 'hidden', role: 'dialog' }, [
    el('div', { class: 'dsh-po-head' }, [
      el('span', {}, ['提示词优化器', el('small', { text: '先诊断，再结构化' })]),
      el('button', {
        class: 'dsh-po-x',
        type: 'button',
        title: '关闭（Esc）',
        text: '×',
        onclick: function () {
          setOpen(false)
        },
      }),
    ]),
    el('div', { class: 'dsh-po-body' }, [
      input,
      el('div', { class: 'dsh-po-row' }, [
        goBtn,
        el('span', { class: 'dsh-po-hint', text: 'Ctrl/⌘ + Enter' }),
        countHint,
      ]),
      msgEl,
      resultsEl,
    ]),
  ])

  document.body.appendChild(trigger)
  document.body.appendChild(panel)
  document.body.appendChild(flashEl)

  /* ---------------------------------------------------------------- 交互 */

  /* 面板贴着按钮出现：按钮贴右边缘时，面板从它左边弹出 */
  function placePanel() {
    var r = trigger.getBoundingClientRect()
    var w = Math.min(460, window.innerWidth - 24)
    var h = panel.offsetHeight || 420
    var left = r.left - w - 8
    if (left < 8) left = r.right + 8
    if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8
    if (left < 8) left = 8
    var top = r.top
    if (top + h > window.innerHeight - 8) top = window.innerHeight - h - 8
    if (top < 8) top = 8
    panel.style.left = left + 'px'
    panel.style.right = 'auto'
    panel.style.top = top + 'px'
    panel.style.transform = 'none'
  }

  function setOpen(next) {
    state.open = next
    // 这里的顺序是承重的：
    //   1. 先让面板可见，否则它自己的 offsetHeight 是 0，高度算不出来；
    //   2. 量完按钮位置再隐藏按钮 —— 隐藏元素的 getBoundingClientRect 整组返回 0，
    //      先隐藏的话面板会被算到 (8,8)，也就是无论按钮拖到哪都贴左上角。
    panel.hidden = !next
    if (next) {
      placePanel()
      trigger.hidden = true
      input.focus()
    } else {
      trigger.hidden = false
    }
  }

  function setMsg(text, isErr) {
    msgEl.textContent = text || ''
    msgEl.className = 'dsh-po-msg' + (text ? ' on' : '') + (isErr ? ' err' : '')
  }

  function setBusy(on) {
    goBtn.disabled = on
    goBtn.textContent = on ? '优化中…' : '优化'
  }

  function run() {
    var value = String(input.value == null ? '' : input.value)
    if (!value.trim()) {
      setMsg('先输入一段提示词', true)
      input.focus()
      return
    }
    setBusy(true)
    setMsg('')
    // 引擎是纯函数、毫秒级，但仍然异步跳出当前栈，让「优化中」有机会渲染出来
    setTimeout(function () {
      var res = null
      try {
        res = ENGINE.optimize(value)
      } catch (e) {
        setBusy(false)
        setMsg('引擎出错：' + String((e && e.message) || e), true)
        return
      }
      setBusy(false)
      if (!res || res.ok === false) {
        state.result = null
        renderResults()
        setMsg(String((res && res.error) || '优化失败'), true)
        return
      }
      state.result = res
      state.tab = 'result'
      countHint.textContent = '缺口 ' + res.counts.high + ' 严重 / ' + res.counts.mid + ' 中等'
      renderResults()
    }, 0)
  }

  goBtn.addEventListener('click', run)

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      run()
    }
  })

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.open) setOpen(false)
  })

  function doCopy() {
    var ta = resultsEl.querySelector('.dsh-po-out')
    if (!ta) return
    ta.focus()
    ta.select()
    var done = false
    try {
      done = document.execCommand('copy')
    } catch (e) {
      done = false
    }
    if (done) {
      flash('已复制')
      return
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value).then(
        function () {
          flash('已复制')
        },
        function () {
          flash('复制失败，请手动 Ctrl+C')
        },
      )
    } else {
      flash('复制失败，请手动 Ctrl+C')
    }
  }

  /* ---------------------------------------------------------------- 结果渲染 */

  function renderResults() {
    clear(resultsEl)
    var res = state.result
    if (!res) return

    resultsEl.appendChild(el('div', { class: 'dsh-po-verdict', text: res.verdict }))

    var tabs = [
      { id: 'result', label: '优化后' },
      { id: 'findings', label: '诊断 ' + res.counts.total },
      { id: 'questions', label: '待确认 ' + res.questions.length },
    ]
    resultsEl.appendChild(el('div', { class: 'dsh-po-tabs' }, tabs.map(function (t) {
      return el('button', {
        class: 'dsh-po-tab' + (state.tab === t.id ? ' on' : ''),
        type: 'button',
        text: t.label,
        onclick: function () {
          state.tab = t.id
          renderResults()
        },
      })
    })))

    var pane = el('div', { class: 'dsh-po-pane' })
    resultsEl.appendChild(pane)

    if (state.tab === 'result') {
      // 自检没过就必须摆到明面上：这意味着优化过程本身丢了原文里的东西，
      // 让用户自己去逐字比对是最不负责任的做法。
      if (res.checks && res.checks.ok === false) {
        pane.appendChild(el('div', { class: 'dsh-po-alert' }, [
          el('strong', { text: '自检没过：' }),
          el('span', { text: res.checks.issues.join('；') }),
        ]))
      }

      pane.appendChild(el('textarea', {
        class: 'dsh-po-out',
        readonly: 'readonly',
        spellcheck: 'false',
        value: res.optimized,
        onfocus: function (e) {
          if (e && e.target && e.target.select) e.target.select()
        },
      }))

      pane.appendChild(el('div', { class: 'dsh-po-row' }, [
        el('button', { class: 'dsh-po-ghost', type: 'button', text: '复制', onclick: doCopy }),
        el('span', {
          class: 'dsh-po-hint',
          text: res.missing > 0
            ? res.missing + ' 处 <待确认> 需要你补'
            : '所有小节都来自你的原文',
        }),
      ]))

      pane.appendChild(el('div', {
        class: 'dsh-po-note',
        text: res.missing > 0
          ? '<待确认> 标的是原文没说的信息，需要你自己补 —— 我没有替你编。'
          : '这次没有发现信息缺口。',
      }))

      if (res.placeholders && res.placeholders.length > 0) {
        pane.appendChild(el('div', {
          class: 'dsh-po-note',
          text: '已逐字保留 ' + res.placeholders.length + ' 个变量占位符：' +
            res.placeholders.join('、'),
        }))
      }
      return
    }

    if (state.tab === 'findings') {
      if (!res.findings.length) {
        pane.appendChild(el('div', { class: 'dsh-po-note', text: '没有发现硬缺口。' }))
        return
      }
      res.findings.forEach(function (f) {
        var kids = [el('h5', { text: f.title }), el('p', { text: f.detail })]
        if (f.evidence) kids.push(el('div', { class: 'dsh-po-ev', text: '原文：' + f.evidence }))
        kids.push(el('div', { class: 'dsh-po-fix', text: '补法：' + f.fix }))
        pane.appendChild(el('div', { class: 'dsh-po-item ' + f.level }, kids))
      })
      return
    }

    if (state.tab === 'questions') {
      if (!res.questions.length) {
        pane.appendChild(el('div', { class: 'dsh-po-note', text: '没有待确认项。' }))
        return
      }
      res.questions.forEach(function (q) {
        pane.appendChild(el('div', { class: 'dsh-po-q' }, [
          el('div', { class: 'dsh-po-q-t', text: '· ' + q.q }),
          el('div', { class: 'dsh-po-q-o', text: '　可选：' + q.options.join(' / ') }),
        ]))
      })
    }
  }

  applyPos()
  setOpen(false)
})()
