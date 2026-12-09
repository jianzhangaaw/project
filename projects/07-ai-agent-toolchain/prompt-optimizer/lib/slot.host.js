/* ============================================================================
 * 提示词优化器 · Slot 版 Host 侧
 * ============================================================================
 * Slot 版的 UI 在 client 端，引擎仍留在磁盘上：每次调用读一次 engine.js
 * 并用 new Function 执行，所以改引擎文件后刷新页面即生效，不需要重新 define
 * （只有 client 的 UI 代码必须重新 define）。
 *
 * 为什么不把引擎内联进 define 参数：engine.js 有 26KB，手工复制进工具调用
 * 是引入静默错误的典型场景，而且复制品和磁盘文件会各自漂移。
 * 实测 Host 受限环境允许 new Function，于是「磁盘上的文件是唯一真源」这条能保住。
 * ========================================================================== */

var ENGINE_FILE = 'C:/Download/dsh-prompt-optimizer/lib/engine.js'

return {
  apply(ctx) {
    var fs = ctx.get('fs')
    if (fs === undefined) {
      console.error('[prompt-optimizer] fs 不可用，优化能力未挂载')
      return
    }

    harness.handle('optimize', async function (args) {
      var text = args && typeof args.text === 'string' ? args.text : ''
      if (!text.trim()) {
        return { ok: false, code: 'EMPTY', error: '先输入一段提示词' }
      }

      var target = await fs.resolve(ENGINE_FILE)
      var src = await fs.readText(target)
      // 每次重新执行：文件改了就生效，代价是 V8 编译 26KB（实测量级为毫秒）
      new Function(src)()

      var eng = typeof globalThis !== 'undefined' ? globalThis.PromptOptimizerEngine : undefined
      if (!eng || typeof eng.optimize !== 'function') {
        return { ok: false, code: 'NO_ENGINE', error: 'engine.js 执行后没有挂上 PromptOptimizerEngine' }
      }
      return eng.optimize(text)
    })
  },
}
