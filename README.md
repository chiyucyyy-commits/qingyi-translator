# 轻译

**不到 100 KB 的无广告、无账号、无统计浏览器翻译扩展。**

把外语网页译成中文：保留原文做双语对照，也可以切换为仅译文；支持划词翻译、视口懒加载、SPA 动态追译、术语表与一键还原。默认免费通道开箱即用，也可接入 DeepL 或自己的 OpenAI 兼容模型。

`Manifest V3` · `约 96 KiB` · `无广告 / 无账号 / 无统计` · `MIT`

![轻译：英文网页双语对照效果](docs/images/01-bilingual.webp)

## 安装

### 从 Releases 安装（推荐）

1. 打开 [Releases](https://github.com/chiyucyyy-commits/qingyi-translator/releases/latest)，下载最新的 `qingyi-extension-v1.0.3.zip`。
2. 解压压缩包，得到 `extension` 文件夹。
3. Chrome 打开 `chrome://extensions`；Edge 打开 `edge://extensions`。
4. 打开右上角「开发者模式」。
5. 点「加载已解压的扩展程序」，选择解压后的 `extension` 文件夹。
6. 工具栏出现「译」图标即安装完成，建议把它固定到工具栏。

> 本扩展未上架浏览器商店，需要以开发者模式加载。品牌版 Chrome / Edge 请按上面的界面步骤操作，不能依赖命令行参数加载未打包扩展。

## 功能

- **整页双语 / 仅译文**：外文网页逐段翻译为中文；保留原文对照，或切换到只显示译文；一键还原原页面。
- **默认免费开箱即用**：Google 免费通道无需 Key；可切换 DeepL API 或任意 OpenAI 兼容接口（DeepSeek、OpenAI、Kimi、SiliconFlow、本地 Ollama 等）。
- **划词翻译**：选中文字弹出中文译文气泡，可一键复制；不需要先点图标或按快捷键。
- **视口懒加载**：长页面只先翻译当前视口附近，滚动到未译区域再继续，避免首屏一次性发出大量请求。
- **动态内容追译**：滚动加载、点击展开、局部路由（如 GitHub Turbo）、隐藏步骤切换与整页 `body` 替换后的新内容会自动补译。
- **快捷键**：`Alt+Q` 切换当前页翻译 / 还原。
- **术语表与站点自动翻译**：每行 `原文=译文` 固定译法；可为指定网站开启自动翻译。
- **译文颜色自定义**：默认黑色，可在设置页用颜色选择器或 `#RRGGBB` 自定义，点「默认」恢复；深色按钮与暗色页自动改用浅色，避免看不清。
- **更干净的排版**：按钮、导航、标签、徽章等窄控件使用单行内联译文，不再被挤成竖向逐字换行；正文段落保持块级对照，页面更接近原文排版。

## 效果截图

| 双语对照 | 划词翻译 |
| --- | --- |
| ![双语对照](docs/images/01-bilingual.webp) | ![划词翻译](docs/images/02-selection.webp) |
| 深色页面 | 设置页 |
| ![深色页面](docs/images/03-dark.webp) | ![设置页](docs/images/04-options.webp) |

## 权限透明

扩展没有广告、统计、遥测、账号或远程配置；不发与翻译无关的网络请求；设置和 API Key 只保存在本机 `chrome.storage.local`。

`manifest.json` 权限逐项说明：

| 项 | 内容 | 用途 |
| --- | --- | --- |
| `permissions` | `storage`、`activeTab`、`scripting` | `storage` 保存本机设置与 API Key；`activeTab` / `scripting` 仅在内容脚本尚未注入时，于点击图标或按 `Alt+Q` 后做注入回退 |
| `content_scripts.matches` | `http://*/*`、`https://*/*` | 在普通网页预注入内容脚本，用于无点击划词、整页翻译和动态追译；这是浏览器扩展页提示“读取和更改所有网站数据”的来源 |
| `host_permissions` | Google 主 / 备接口、DeepL Free / Pro、DeepSeek、OpenAI、`localhost`、`127.0.0.1` | 请求当前选择的翻译引擎；本地地址用于本地模型（如 Ollama）与本地测试 |
| `optional_host_permissions` | `https://*/*` | 仅当你在设置页保存自定义 LLM 接口时，才按该接口域名申请权限 |

没有 `tabs`、`webRequest`、`cookies`、`history` 等权限，也没有声明 `<all_urls>`。需要明确说明：划词翻译和自动翻译要求页面加载后内容脚本就在场，因此扩展会访问所有 http/https 页面并出现全站访问提示；如果你不接受全站内容脚本权限，请不要安装。

## 引擎与请求策略

- **Google（默认免费）**：单段单请求，页面侧并发 6；遇到 429 触发全局冷却与指数退避（900ms → 1800ms → 3600ms → 6000ms），失败先重试一次再回落备用接口，页面层对失败单元再补试一次。
- **DeepL / OpenAI 兼容**：按字数与条数分块合并请求（页面侧 1500 字或 12 条；背景层 LLM 1800 字或 12 条、DeepL 12000 字或 20 条）。OpenAI 兼容通道使用 `[{id,text}]` JSON 数组收发，严格校验数量、`id` 唯一与范围、`text` 非空，按 `id` 落位，避免模型漏项或乱序造成错位。

## 免责声明

- **默认 Google 通道使用的是非官方网页接口**，不是 Google 官方付费 API。它仅用于个人学习与轻度浏览，随时可能限流、要求验证或失效。高频使用或需要稳定服务时，请在设置页配置 DeepL API 或自己的 OpenAI 兼容 API Key。
- 翻译文本会发送给你当前选择的翻译引擎（默认 Google；DeepL；或你填写的 LLM 接口）。请勿在敏感页面开启翻译或输入敏感内容；注重隐私时可改用本地模型端点。
- 本项目按 MIT 许可证“按原样”提供，不附带任何明示或暗示的担保；因使用或无法使用本扩展造成的损失由使用者自行承担。

## 已知边界

- 不翻译 `iframe` 内文档、Shadow DOM 内部、PDF 阅读器与 `canvas` 绘制文本。
- 长页面采用视口懒加载：快速拖动滚动条越过大量段落时，被越过的段落会留在待译队列，滚到它们附近才会继续翻译；这不是卡死。
- 点击后才显示的内容依赖动态观察器追译；虚拟滚动列表如果直接销毁并复用节点，可能需要重新触发或滚动等待。
- 机器翻译对短界面词和多义标题可能生硬，可用术语表固定译法。
- Chrome 内置 Translator API 暂未作为默认或可选引擎；默认使用 Google 免费通道。
- 未宣称“零内存泄漏”；验证范围是 DOM 单元、译文节点、属性与待译队列在路由切换和还原后无重复、无残留。

## 开发与验证

扩展全部为原生 HTML / CSS / JavaScript，无构建步骤。修改 `extension/` 后，在浏览器扩展管理页点一次「重新加载」即可生效。

发布前已在 Chromium 与 Edge 中实测整页双语、仅译文、划词翻译、长文视口懒加载、动态 SPA 追译与一键还原。本仓库只保留扩展源代码与公开文档；自动化测试脚本、内部验收材料和全量测试截图不随仓库发布，以保持仓库精简并避免环境相关路径。

## 目录结构

```
.
├─ extension/        可直接加载的 Manifest V3 扩展源码（14 个文件）
│  ├─ manifest.json
│  ├─ icons/         icon16 / 32 / 48 / 128
│  └─ src/           shared.js background.js content.js popup.* options.*
├─ docs/images/      README 使用的 4 张效果图
├─ CHANGELOG.md      版本更新记录
├─ LICENSE           MIT
└─ README.md
```

## 许可证

[MIT](LICENSE) © 池鱼cy