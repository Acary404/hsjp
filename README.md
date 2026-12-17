<p align="center">
  <img src="./assets/favicon.svg" alt="HSJP 图标" width="76" height="76">
</p>

<h1 align="center">HSJP · 新高考日语知识总结</h1>

<p align="center">
  面向《新高考日语知识总结与练习》的纯静态日语语法检索与原书阅读站 · 零构建依赖 · GitHub Actions 自动部署华为云 OBS
</p>

<p align="center">
  <a href="https://hsjp.acary.top"><img src="https://img.shields.io/badge/在线访问-hsjp.acary.top-fffa00?style=flat-square&labelColor=161616" alt="在线访问"></a>
  <a href="https://github.com/Acary404/hsjp"><img src="https://img.shields.io/badge/GitHub-Acary404%2Fhsjp-161616?style=flat-square&labelColor=5c5c5c" alt="GitHub 仓库"></a>
  <img src="https://img.shields.io/badge/语法索引-13%E7%AB%A0%20%C2%B7%2044%E5%B0%8F%E8%8A%82%20%C2%B7%20367%E6%9D%A1-161616?style=flat-square&labelColor=5c5c5c" alt="语法规模">
  <img src="https://img.shields.io/badge/原教材-234%20%E9%A1%B5-161616?style=flat-square&labelColor=5c5c5c" alt="教材页数">
</p>

---

- **线上访问**：[https://hsjp.acary.top](https://hsjp.acary.top)
- **项目仓库**：[Acary404/hsjp](https://github.com/Acary404/hsjp)

## 项目简介

**HSJP（High School Japanese）** 是一个专为新高考日语学习者与师生整理的公开静态知识库。网站将语法梳理检索与教材原页阅读打通，无需后端服务或构建工具，源码托管于 GitHub，推送 `main` 分支后通过 GitHub Actions 自动增量部署至华为云 OBS（中国-香港）。

## 核心功能

### 1. 站点首页（`index.html`）
- 展示 **语法查询** 与 **电子书** 双主入口看板，实时汇总全站内容规模（`13` 章 / `44` 小节 / `367` 条语法）。
- 底部提供 13 个语法章节的横向滚动索引与条目统计，支持通过日语罗马音参数（如 `?chapter=jyoshi`、`?chapter=bunkei`）直接进入对应章节。

### 2. 日语语法查询（`ryyffl.html`）
- **逐页校对的公开索引**：收录经原书逐页核对修订后的 13 章、44 小节、367 条语法条目，并保留原教材印刷页码。
- **关键词与范围筛选**：
  - 支持中文、日文与空格分隔的多词 **AND** 组合搜索，按 `/` 键可随时聚焦搜索框；
  - 搜索框右侧的三条横杠（`≡`）按钮支持按 **语法名称** 与 **例句** 独立筛选搜索范围（默认全选）；
  - 匹配结果自动高亮关键词，仅命中 1 条时自动展开详情。
- **统一黄色荧光批注与例句折叠**：
  - 统一使用黄色荧光批注突出 `1. / 2. / 3.` 等主要讲解与核心要点，与前导说明、规则标签及例句明确区分；
  - 支持在设置中开启「默认例句折叠」，展开语法时隐藏例句并支持点击对应解释段落按需展开（搜索命中例句时会自动展开）。
- **教材双向定位**：展开详情底部左侧显示书页标签与 **查看教材原页 →** 跳转按钮，右侧配有 **收起 ↑** 按钮。

### 3. 电子书阅读器（`Ebook.html`）
- **逐页高清阅读**：基于 `assets/ebook/pages/001.webp`–`234.webp`（1:1 对应印刷页码 `1–234`）按需加载书页，并与语法页双向联动跳转。
- **手势与翻页控制**：支持触屏左右滑动切页、双指捏合缩放（`60%–300%` / 适宽）、全书进度条拖拽、13 章目录跳转、原生全屏与键盘快捷键。
- **网页批注与橡皮工具**：
  - 展开上方「批注」栏后支持多色画笔与自定义粗细（`1–24px`），并支持多步撤销；
  - 橡皮支持独立粗细调节（`8–64px`），悬停或擦除时在页面上提供 1:1 真实擦除尺寸的圆形范围提示；
  - 画笔模式下支持 **左键画笔 · 右键橡皮**（如与浏览器右键手势冲突，可关闭浏览器右键手势或直接切换橡皮模式），橡皮模式下左右键均为橡皮；
  - 批注采用归一化坐标跨页保留并自动持久化于本地浏览器；展开栏橡皮右侧的 **清空** 按钮提供 **清空当前页** 与带二次确认的 **清空全部**。

### 4. 设置二级页面（`settings.html`）
- **深色模式**：右侧开关直接切换明暗主题并持久化保存。
- **页面预加载**：调节电子书在当前页前后的后台预热页数窗口。
- **默认例句折叠**：控制语法条目的默认例句展开状态。
- **关于**：展示本项目 GitHub 仓库地址与基础说明。

## 项目结构

```text
.
├── index.html              # 站点首页
├── ryyffl.html             # 日语语法分类查询
├── Ebook.html              # 电子书原页阅读与批注
├── settings.html           # 设置与关于二级页面
├── .github/
│   ├── workflows/
│   │   └── deploy-obs.yml  # GitHub Actions 自动部署工作流
│   └── scripts/
│       └── deploy_obs.py   # 华为云 OBS 增量同步脚本
└── assets/
    ├── favicon.svg         # 站点矢量图标
    ├── endfield.css        # 基础视觉系统样式
    ├── site.css / site.js  # 全站公共布局、主题与偏好逻辑
    ├── settings.js         # 设置页交互逻辑
    ├── grammar.js          # 语法检索、批注渲染与折叠逻辑
    ├── grammar-data.js     # 13 章 44 小节 367 条语法数据
    ├── ebook.css / ebook.js# 电子书阅读器、手势与画布批注逻辑
    ├── ebook-data.js       # 电子书章节目录与页码索引
    ├── ebook/pages/        # 001.webp–234.webp 教材扫描页
    ├── fonts/              # Saira 字体文件
    └── licenses/           # 开源与字体许可文件
```

## 本地预览

建议使用本地静态 HTTP 服务器预览（`file://` 协议下浏览器的历史记录和本地存储行为可能受限）：

```bash
python -m http.server 8000
```

启动后访问：
- 首页：`http://localhost:8000/index.html`
- 语法查询：`http://localhost:8000/ryyffl.html`
- 电子书：`http://localhost:8000/Ebook.html?bookPage=1`
- 设置：`http://localhost:8000/settings.html`

## 自动部署（GitHub Actions → 华为云 OBS）

本项目为纯静态站点，通过 `.github/workflows/deploy-obs.yml` 与 `.github/scripts/deploy_obs.py` 实现自动增量发布：
1. 在仓库 `Settings → Secrets and variables → Actions` 中配置最小权限 IAM 访问密钥 `HUAWEICLOUD_OBS_AK` 与 `HUAWEICLOUD_OBS_SK`（仅授权目标桶）；
2. 修改 `index.html`、`ryyffl.html`、`Ebook.html`、`settings.html` 或 `assets/**` 并推送至 `main` 分支后，工作流会自动触发；
3. 部署脚本按文件 MD5 与 OBS `ETag` 增量比对：仅上传新增或修改的文件，跳过未变更资源（如未改动的教材图片），清理桶内过期旧文件，并为 HTML（`no-cache, must-revalidate`）与静态资源（`public, max-age=2592000`）配置分级缓存头；
4. 也可在 GitHub Actions 页面手动触发 `workflow_dispatch`，支持 `dry_run`（仅演练对比）与 `force_upload`（强制全量刷新）。

## 内容与许可说明

- **语法与教材内容**：整理自《新高考日语知识总结与练习》，仅供个人及师生学习与查询使用，非商业用途。
- **界面规范**：基于 [hhikr/endfield-ui-skill](https://github.com/hhikr/endfield-ui-skill) 改造，遵循 [PolyForm Noncommercial License 1.0.0](./assets/licenses/endfield-ui-LICENSE.txt)。
- **字体**：Saira 字体遵循 [SIL Open Font License 1.1](./assets/licenses/Saira-OFL.txt)。
