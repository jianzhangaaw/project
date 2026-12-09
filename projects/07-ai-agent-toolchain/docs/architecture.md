# 架构：插件层、MCP 层、编排层

这套工具链分成三层。分开的原因是它们的失败方式完全不同：插件层坏了是「路由 404 / Slot 不渲染」，MCP 层坏了是「session 失效 / 工具列表为空」，编排层坏了是「任务拆了但结果没人核对」。混在一起排查时，最容易把「配置没生效」误判成「代码写错了」。

## 一、插件层（prompt-optimizer）

一个 DSH 插件由四部分组成：

```
package.json          # 声明 dsh.bundle.patch 与 dsh.client.platform
cordis.patch.yml      # 告诉 loader 往宿主的配置树里插哪一行
lib/index.js          # Host 模块：注册路由、工具、服务
lib/client.js         # Client 模块：挂 Slot、渲染 UI（构建产物或手写）
```

数据流：

```
用户操作 UI（Client Slot）
  → 调用本包私有 RPC（不经过公开 Service）
  → Host 模块处理，读配置 / 调工具 / 写文件
  → 返回结构化结果，Client 渲染到 Slot
```

`prompt-optimizer` 把引擎内联在 Client 模块里（纯函数），Host 只负责注册 Slot 与静态路由。这样做的原因是：引擎在本地测试和线上跑的是同一份文件，不存在「测过的版本」和「跑起来的版本」不一致；代价是 Host 侧不能复用引擎，但优化器本来就不需要跨端。

## 二、MCP 层（mcp-client）

Unreal Editor 内置的 `ModelContextProtocol` 插件在本地起一个 streamable HTTP 服务（默认 `http://127.0.0.1:8000/mcp`）。`ueclient.py` 是最小客户端：

```
POST /mcp  initialize        → 服务端返回 Mcp-Session-Id
POST /mcp  tools/list        → 列出 toolsets 与工具
POST /mcp  tools/call        → 调具体工具（如 run_python）
```

关键点：

- **session 必须带**：`initialize` 之后，后续请求要带 `Mcp-Session-Id`，否则服务端按新会话处理，工具列表可能为空或报错。
- **响应可能是 SSE**：`Accept: application/json, text/event-stream`，服务端可能回 `text/event-stream`，客户端要按行解析 `data:`。
- **工具名带 toolset 前缀**：`dsh_control.DshControlTools` 这类名字要原样传，不要自己拼。

## 三、编排层

编排不是一个新的框架，而是把「任务拆给谁、结果谁来核对」写清楚。实际做法：

1. **任务拆解与并行子任务**：同一类检查（文档、数据、截图）拆成独立子任务并行做，避免一个上下文里串行等。
2. **按产物核对结果**：子任务说「已完成」不算数，主进程按「产物是否存在、内容是否对得上」验收——文件真的在吗、接口真的返回了吗、截图里真的显示了吗。
3. **失败先立信号**：出问题时先找一条「在这个问题上确实会变红」的命令，再猜原因；没有这条命令就不改代码。

这套编排没有藏在代码里，写成 `docs/debugging-notes.md` 里的判据，方便复用。

## 目录对应

```
prompt-optimizer/   Host Service + Client Slot + 纯函数引擎 + 四类测试
mcp-client/         MCP streamable HTTP 最小客户端
docs/               架构、排障、提示词模板
```
