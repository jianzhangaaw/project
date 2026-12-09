/* ============================================================================
 * 验证探针（Host 侧函数体存档）
 * ============================================================================
 * 这不是产品代码，是一次性验证工具，验证完就 undefine。
 * 存档在这里是为了让 test/browser-check.mjs 的整条链路可复现 ——
 * 否则「当时验证过了」这件事只活在对话里，下次谁也复现不出来。
 *
 * 怎么用：
 *   1. 把这个文件的全部内容作为 code.host 传给 cordis_define（idPrefix 随意，如 pcheck）
 *   2. cordis_run 启动它
 *   3. node test/browser-check.mjs
 *   4. cordis_undefine 掉它
 *
 * 它提供两个路由：
 *   /dsh-po-verify/index      —— 把 webServer.renderIndex 的结果原样吐出，用来确认
 *                                提示词优化器的 tapIndex 注入真的落到了 index.html
 *   /dsh-po-verify/check.html —— test/browser-check.html，让自检页面与面板脚本同源，
 *                                从而覆盖真实 origin 下的 localStorage 与布局
 * ========================================================================== */

var CHECK_HTML = 'C:/Download/dsh-prompt-optimizer/test/browser-check.html'

return {
  apply(ctx) {
    var ws = ctx.get('webServer')
    var fs = ctx.get('fs')
    if (ws === undefined || fs === undefined) {
      console.error('[pcheck] webServer / fs 不可用')
      return
    }

    var disposers = []

    disposers.push(ws.register({
      kind: 'exact',
      path: '/dsh-po-verify/index',
      handler: function (req, res) {
        var sample = '<!doctype html><html><head></head><body><div id="app"></div></body></html>'
        var out
        try {
          out = ws.renderIndex(sample)
        } catch (err) {
          out = 'RENDER FAILED: ' + String((err && err.message) || err)
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(out)
      },
    }))

    disposers.push(ws.register({
      kind: 'exact',
      path: '/dsh-po-verify/check.html',
      handler: async function (req, res) {
        try {
          var target = await fs.resolve(CHECK_HTML)
          var text = await fs.readText(target)
          var bytes = new TextEncoder().encode(text)
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Length': String(bytes.length),
          })
          res.end(bytes)
        } catch (err) {
          var msg = 'check page unavailable: ' + String((err && err.message) || err)
          console.error('[pcheck] ' + msg)
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end(msg)
        }
      },
    }))

    ctx.effect(function () {
      return function () {
        for (var i = 0; i < disposers.length; i++) {
          try {
            disposers[i]()
          } catch (err) {}
        }
      }
    })
  },
}
