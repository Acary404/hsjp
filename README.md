# 新高考日语知识总结

围绕《新高考日语知识总结与练习》打造的纯静态公开日语语法查询与教材阅读站，无需构建工具即可直接托管于 GitHub Pages。

- **线上访问**：[https://hsjp.acary.top](https://hsjp.acary.top)
- **项目仓库**：[Acary404/Acary404.github.io](https://github.com/Acary404/Acary404.github.io)

---

## 核心功能

### 1. 站点首页（`index.html`）
- 提供 **语法查询** 与 **电子书** 双主入口看板，汇总全站内容规模（`13` 章 / `44` 小节 / `370` 条语法）。
- 底部提供 13 个语法章节的横向滚动索引与分类规模速览，支持一键按章节过滤进入语法查询页。

### 2. 日语语法查询（`日语语法分类.html`）
- **完整公开索引**：收录 13 章、44 小节、370 条公开语法条目，保留原教材印刷页码及 20 条事实性来源说明（`bookPageNote`）。
- **多维检索与高亮**：
  - 支持中文、日文及空格分隔的多关键词 **AND** 组合查询，按 `/` 键可随时聚焦搜索框；
  - 支持三档搜索范围切换：**全部**（名称 + 解释）、**语法名称**、**例句**；
  - 匹配关键词自动高亮，仅命中 1 条结果时自动展开详情。
- **三层重点排版**：正文自动识别并分层渲染——核心解释首句采用荧光笔标线，接续/用法/意义/注意等规则行采用左黄线与高亮标签块，例句采用圈号编号与中日对照排版。
- **URL 同步与原页直达**：筛选条件实时同步至 `?q=&scope=&chapter=`，展开语法详情后可通过 **查看教材原页 →** 直接跳转到 `电子书.html?bookPage=N`。

### 3. 电子书阅读器（`电子书.html`）
- **逐页图片阅读**：基于 `assets/ebook/pages/001.jpg`–`234.jpg`（1:1 对应印刷页码 `1–234`）按需加载单页图片，无需一次下载整本文件。
- **定位与浏览控制**：
  - 支持 `?bookPage=N` 印刷页码直达（兼容旧链接 `?page=` 自动偏移转换）；
  - 提供上一页/下一页、页码输入定位、全书进度条拖拽、13 章目录跳转、缩放（`60%–300%` / 适宽）、原生全屏、键盘翻页（`←`/`→`/`PageUp`/`PageDown`/`Home`/`End`）及外部网盘下载入口。
- **网络感知与窗口预加载**：支持自定义前置/后置预加载页数（默认前 3 页 / 后 5 页，配置保存于 `localStorage`）；在当前页未就绪、页面隐藏、启用 `Save-Data` 或 `2g`/`slow-2g` 网络下自动暂停预加载。

### 4. 界面与响应式适配
- 采用 Endfield UI 视觉语言与本地托管的 `Saira` 可变字体，支持浅色 / 深色模式跟随系统并持久化至 `localStorage`。
- 适配桌面三栏布局（侧边导航 + 主工作区 + 右侧目录/信息栏）与移动端顶栏、固定底部导航及筛选/目录/预加载抽屉交互。

---

## 目录结构

```text
.
├── index.html                      # 站点首页（双入口、统计读数、分类滚动索引）
├── 日语语法分类.html               # 日语语法查询页（保留原文件名以兼容既有链接）
├── 电子书.html                     # 图片版电子书阅读器
├── CNAME                           # GitHub Pages 自定义域名配置（hsjp.acary.top）
├── .nojekyll                       # 禁用 GitHub Pages 默认 Jekyll 处理
├── .gitignore                      # 忽略 *.pdf（源 PDF 不纳入仓库）
├── 电子书部署说明.md               # GitHub Pages 部署、缓存哈希与域名维护说明
├── README.md                       # 项目自述文件
└── assets/
    ├── endfield.css                # Endfield UI 基础样式与主题变量
    ├── site.css                    # 首页、语法查询页、重点排版与响应式样式
    ├── site.js                     # 主题切换、抽屉控制、数字读数与视差动效
    ├── grammar-data.js             # 370 条公开语法数据（window.GRAMMAR_DATA）
    ├── grammar.js                  # 语法检索、高亮、排版与电子书跳页逻辑
    ├── ebook-data.js               # 电子书元数据与 13 章页码映射（window.EBOOK_DATA）
    ├── ebook.css                   # 电子书阅读器与预加载面板样式
    ├── ebook.js                    # 书页图片加载、缩放、全屏与网络感知预加载
    ├── favicon.svg                 # 站点图标
    ├── fonts/
    │   └── Saira.ttf               # 本地托管的 Saira 可变字体
    ├── contours/
    │   ├── contour-a.svg           # 背景等高线纹理 A
    │   └── contour-b.svg           # 背景等高线纹理 B
    ├── licenses/
    │   ├── endfield-ui-LICENSE.txt # Endfield UI 许可文本
    │   └── Saira-OFL.txt           # Saira 字体 OFL 许可文本
    └── ebook/
        └── pages/
            └── 001.jpg ~ 234.jpg   # 234 张教材扫描书页图片
```

---

## 本地预览

请通过本地 HTTP 静态服务器打开，不要直接双击 HTML（`file://` 下部分浏览器的 `history.replaceState` 与功能受限）：

```bash
# Python
python -m http.server 8000

# 或使用 Node.js
npx serve .
```

启动后可访问：
- 首页：`http://localhost:8000/index.html`
- 语法查询：`http://localhost:8000/日语语法分类.html`
- 电子书直达：`http://localhost:8000/电子书.html?bookPage=1`

---

## 部署与缓存维护

- 本站纯静态托管于 GitHub Pages（根目录包含 `.nojekyll` 与 `CNAME`，自定义域名为 `hsjp.acary.top`）。
- 站内引用的 CSS、JS、字体、SVG 及电子书图片均带有 `?v=<12位SHA-256>` 版本参数：
  - 修改 `assets/` 中的静态资源后，需同步更新 HTML/CSS 引用中的 `?v=` 哈希；
  - 替换 `assets/ebook/pages/` 中的图片后，需更新 `assets/ebook-data.js` 中的 `pageImageVersion`（取 `001.jpg` 的 SHA-256 前 12 位）以及 `ebook-data.js` 自身的 `?v=` 哈希。
- 详细维护步骤请参阅 [电子书部署说明.md](./电子书部署说明.md)。

---

## 内容与许可说明

- **语法与教材内容**：整理自《新高考日语知识总结与练习》，仅供个人及师生学习与查询使用，非商业用途。
- **界面规范**：基于 [hhikr/endfield-ui-skill](https://github.com/hhikr/endfield-ui-skill) 改造，遵循 [PolyForm Noncommercial License 1.0.0](./assets/licenses/endfield-ui-LICENSE.txt)。
- **字体**：Saira 字体遵循 [SIL Open Font License 1.1](./assets/licenses/Saira-OFL.txt)。
