# dsh-inline-attachment-paste

DSH 客户端插件：在输入框里粘贴或拖入文件/图片时，于光标处插入一行内联标签
（`附件N： <绝对路径> `），同时由 DSH 内置逻辑把文件加入附件栏。

## 功能

- **粘贴文件/图片**：在光标处写入 `附件1： C:/repo/a.png `，文件进入附件栏；
- **拖拽文件/图片**：同样写入路径标签，附件正常上传；
- **目录**：保持 DSH 内置行为，转为内联 `@path` 引用芯片；
- **编号**：以草稿中已有附件数为基准，清空输入框后重新从 `附件1` 开始；
- **Alt+Backspace / Alt+Delete**：Windows 下这两个组合会触发浏览器原生撤销，插件改为显式按词删除，避免旧文本被恢复。

## 安装

在 **插件 → 添加插件** 中，支持以下三种输入：

| 来源 | 填入内容 |
|---|---|
| 本地目录 | 本仓库的绝对路径，例如 `C:\path\to\dsh-inline-attachment-paste` |
| GitHub | `https://github.com/zha-ji-tui/dsh-inline-attachment-paste` |
| npm（发布后） | `dsh-inline-attachment-paste` |

Git 安装依赖仓库中已提交的 `dist/client.js`，安装过程不会执行构建。

## 兼容性与版本检查

- **安装期**：`package.json` 声明 `engines.dsh`（`>=0.3.0-rc.1 <0.4.0`）及
  `@deepseek-ai/dsh-client-ui-conversation` 的 peer 依赖；版本不符时 DSH 会拒绝安装并给出原因。
- **运行期**：从 `window.__DSH_BOOT__.release.version` 读取运行版本。不在支持范围内时，
  不注册功能组件，改为在 `shell.overlay`（顶部固定横幅）与 `conversation.composer.dock`
  显示「请升级插件」提示。
- **失败隔离**：所有事件处理、监听器注册与模块加载都包在 `try/catch` 中，异常只以
  `[inline-attachment-paste]` 前缀写入控制台，不会导致输入框或页面崩溃。

### 验证升级提示的视觉效果

临时强制一个不兼容版本：

```js
// 浏览器开发者工具控制台
localStorage.setItem('inline-attachment-paste:test-version', '0.2.9')
location.reload()
```

提示条会以固定横幅显示在页面顶部居中位置。测试完清除：

```js
localStorage.removeItem('inline-attachment-paste:test-version')
location.reload()
```

不带窗口捕获限制的截图方式（系统截屏）：

```sh
python -c "from PIL import ImageGrab; ImageGrab.grab().save('notice.png')"
```

## 源码与构建

- 源码：`src/client.ts`（TypeScript，开启 `strict`、`noUncheckedIndexedAccess` 等检查）。
- 产物：`dist/client.js`，普通脚本，调用 `window.__ModuleLoader__.load`；不要手改产物。
- 类型：来自真实的 `@deepseek-ai/dsh-client-ui-conversation@0.3.0-rc.1`（devDependency，仅类型），
  源码使用 `import(...)` 类型查询，保证产物仍是普通脚本。
- 构建：

```sh
pnpm install
node node_modules/typescript/bin/tsc -p .
```

- 测试（读取 `dist/client.js`，先构建再跑）：

```sh
node --test test/client.test.mjs
```

## 目录结构

```
src/client.ts       客户端源码
dist/client.js      构建产物（提交入库）
cordis.patch.yml    插件行声明
locale/             中英文标题与描述
docs/DETAIL.md      插件详情页
test/               node:test 用例
```

## 许可

MIT
