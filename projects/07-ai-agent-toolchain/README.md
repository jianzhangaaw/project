# DeepSeek Harness 智能体工具链

为本地 AI Agent 运行环境（DeepSeek Harness）开发的插件与工具接入：Host 服务注册、客户端 UI 槽位、MCP 客户端连接（Unreal 编辑器），以及配套的任务编排方法与排障记录。

![三层结构示意](docs/architecture.jpg)

这个项目关注的不是「让模型多说几句话」，而是 Agent 运行时里最容易被忽略的三层：工具怎么接进来、界面怎么挂上去、出问题时怎么从日志和产物里定位。

## 包含什么

| 目录 | 内容 | 解决的问题 |
| --- | --- | --- |
| `prompt-optimizer/` | 提示词优化器插件：输入框工具条的图标按钮 + 全屏对话框 | 先诊断提示词缺什么，再把原文信息归位成结构化输出；规则可核对，不靠模型重写 |
| `mcp-client/` | Unreal 编辑器 MCP 客户端（streamable HTTP） | 用 Python 直连编辑器里的 MCP 服务，列工具、调工具、执行 Python |
| `docs/` | 架构、排障记录、提示词模板 | 把「怎么定位 prompt 与流程问题」沉淀成可复用的方法 |

## 三个可验证的点

1. **插件热加载**：修改 `cordis.patch.yml` 后，`/plugins/<包名>/...` 路由在 200 和 404 之间切换，不需要重启宿主。判断依据是运行时路由，不是日志。
2. **Slot 注册**：客户端 UI 挂在 `tool.call.toolview` 等 Slot 上，宿主启动时按配置挂载；`prompt-optimizer` 的界面随页面 boot 一起加载，刷新不会掉。
3. **MCP 工具调用**：`python mcp-client/ueclient.py tools` 列出编辑器当前暴露的工具集，`call` / `py` 子命令可以直接驱动编辑器执行。

## 技术栈

- DSH（Cordis 插件运行时、agent preset、Slot 机制）
- Node.js ESM（插件的 Host / Client 模块）
- MCP streamable HTTP（Unreal Editor 内置的 ModelContextProtocol 插件）
- Python 3（MCP 客户端）
- Node 内置 test runner（engine / ui / slot / panel 测试）

## 与简历描述的对应

- **Host 服务注册、客户端 UI 槽位** → `prompt-optimizer/`：Host 侧注册路由与工具，Client 侧挂 Slot
- **MCP 客户端连接（Unreal 编辑器）** → `mcp-client/ueclient.py`
- **工具调用与输出格式约束** → `prompt-optimizer/` 的工具定义，以及 `docs/prompt-templates.md`
- **运行日志与产物定位问题** → `docs/debugging-notes.md`
- **多 Agent 任务编排** → `docs/architecture.md` 的编排层：任务拆解、并行子任务、按产物核对结果

## 运行

```bash
# 提示词优化器：引擎与界面测试（不依赖宿主）
cd prompt-optimizer
npm test

# MCP 客户端：需要 Unreal Editor 里启用 ModelContextProtocol 并启动 MCP 服务
cd mcp-client
python ueclient.py tools
python ueclient.py call <tool_name> '{"arg": "value"}'
python ueclient.py py path/to/script.py
```

插件通过 `cordis.patch.yml` 挂到宿主，`package.json` 里的 `dsh.bundle.patch` 指向它；安装方式和宿主版本要求见 `prompt-optimizer/README.md`。

## 说明

- 代码是整理后的版本，去掉了本机环境相关的路径与配置。
- `prompt-optimizer/lib/client.js` 是构建产物，源文件是 `lib/engine.js` 和 `lib/ui.body.js`，用 `node build.mjs` 生成。
- `prompt-optimizer` 的测试不依赖宿主：引擎 173 项、界面 49 项，直接 `npm test` 即可。
