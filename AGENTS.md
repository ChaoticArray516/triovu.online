# AGENTS.md — Triovu 编码代理唯一入口

> 本文件是文档入口，不代表工程已初始化。项目根目录：`D:/ETA_2k/projsys/websv_ai/sysbld/graph_react0/projs/t4stl_viewer`。
> 本目录为 `workspace/`。所有源码、配置和生成资产只能在本目录内施工；流程文档位于 `../prompts/`。
> 统一使用 **AGENTS.md**；不要创建 `CLAUDE.md` 来替代或复制本入口。

## 1. 当前门禁

- 当前批次：**Batch 3a**，只允许 `/`、`/stl-measurement/`、共享静态资产、sitemap、robots 和真实 404。
- 必须先阅读 `../prompts/chat/chat_task_00.md`，在 Plan Mode 输出文件级计划，并获得用户明确批准。
- Plan 未批准前：不得初始化工程、安装依赖、创建业务源码或运行会写入工程文件的脚手架。
- 每批顺序固定：施工单 → 五项审核/F 注记 → 九段执行包 → 用户批准 Plan → 编码 → 独立只读复核 → 用户裁定 `[X]`。
- 不自动进入 3b，不部署，不改 DNS，不提交 GSC，不开广告，不执行 git commit/push。

## 2. 必读文档与权威顺序

按顺序阅读；冲突时严格按下列权威顺序裁决，不凭记忆选择：

1. `../prompts/dev_piplines/phase2/rendering_spec_v1.md`
2. `../prompts/dev_piplines/phase2/seo_tech_spec.md`
3. `../prompts/dev_piplines/phase3/3a_audit_v1.md`（**F20～F36 全部强制**）
4. `../prompts/dev_piplines/phase3/3a_func_extend.md`
5. `../prompts/dev_piplines/phase3/3a_copy_final.md`
6. `../prompts/chat/chat_task_00.md`
7. `../prompts/dev_piplines/phase1/p2_handoff.md`
8. `../prompts/dev_piplines/phase0/p0_handoff.md`
9. `../prompts/dev_piplines/MASTER_SOP.md`（最新外部验证和总进度）

规范冲突不得静默改案；需要改路由、逐字文案、Schema、加载触发或预算时，暂停并交由用户裁决。

## 3. 不可变产品边界

- 品牌/canonical origin：Triovu / `https://triovu.online`；英文 `en-US`。
- Astro SSG + TypeScript + Tailwind + vanilla Three.js r187；禁止 React、Next.js、R3F、Vue、Svelte 和 SSR 正文。
- Three.js：`WebGPURenderer` + 官方自动 WebGL2 fallback；测试工厂可传 `forceWebGL: true`，生产默认自动。使用 `Timer`、`three/tsl`、`ClippingGroup`；禁止另建传统 `WebGLRenderer` 或用 `Clock`。
- 免费、无注册、无水印、无按次导出收费、无上传 API、无账号、无云存储、无服务端转换。
- 全部解析在浏览器本地；主线程负责 UI/相机/渲染，File 读取、STL 解析、统计、开放边界与 BVH 在 Worker。
- 3a 不请求 OCCT/LAZ/Draco/Meshopt，不预载 FBX，不请求第三方字体。
- 不做 repair/converter、面编辑、切片、Path Tracing、AI 降噪、多语言空壳或额外格式页。

## 4. 路由与内容红线

- 单一路由源可保存 7 页规划全集，但非 3a 页面必须 `live=false`。
- 3a 产物仅首页、测量页、404 与共享资产；其余五页在 dist HTML、导航、格式矩阵链接、内链、sitemap、hreflang 中零出现。
- 正文内链只有：首页 `measure distance and volume` → `/stl-measurement/`；测量页 `back to the STL viewer` → `/`。
- Title、Description、H1、首屏引导、H2、正文、FAQ、内链和免责声明逐字消费定稿，不做“更好的写法”改写。
- `3a_copy_final.md` 是内容权威；Plan 将其机械转换为 `src/content/` 结构化数据。可见 FAQ 与 FAQPage 必须消费同一数组，条数首页 4、测量页 5，顺序和问答逐字一致。
- 首页声明 #website/#app；内页引用同一实体。禁止 `aggregateRating`、`review`、`ratingValue`、`HowTo`、`SearchAction` 和虚构资产/用户/评分。
- OG 图未交付前不得声称已验证；dateModified、可见 Last updated、sitemap lastmod 同源，禁止构建时间伪造新鲜度。

## 5. 加载、交互与隐私红线

- 静态 HTML 先出；画布进入视口后，唯一轻量入口从 `src/scripts/` 动态 import 查看器并自动加载一个同域 STL 示例。画布视口外不加载；进入后只初始化一次。
- 用户文件优先于示例；递增 taskId、AbortController、Worker 取消/terminate 重建共同防止旧任务回写。
- 页面隐藏只停止无意义渲染，返回可恢复；组件卸载/路由离开才完整 dispose。
- 默认可旋转/缩放/平移、Fit、6 向+等轴测、Solid/Wireframe/X-ray、浅/深背景、全屏和 PNG。
- 测量含两点距离、ΔX/ΔY/ΔZ、多条管理、AABB、面积、封闭体积；开放网格标 `Approx. (open mesh)`。
- STL 默认 `Assumed source unit: mm`，源单位和显示单位都可独立选择 mm/cm/inch；长度/面积/体积按一/二/三次量纲换算，顶点不变。
- 剖切用 ClippingGroup；导出含测量线和标签；剪贴板拒绝时显示可选中文本。
- 用户文件字节/文件名不得进入 POST/PUT、URL query、analytics、广告、错误日志或第三方请求。
- 销毁释放 fetch、Worker、observer、DOM/controls、geometry、材质数组、texture、render target、Object URL、renderer 和 Timer。

## 6. 实施 Skill 与纪律

Plan 批准后、对应工作开始时按需调用：

- HTML/CSS/客户端 JS 前：`modern-web-guidance`（强制）+ `source-driven-development`。
- 多文件增量实施：`incremental-implementation`。
- Three.js r187：`threejs-scene-setup`；异常渲染用 `threejs-debug-profiler`。
- 工具壳/响应式：`frontend-ui-engineering`；移动补 `mobile-native`，无障碍复核用 `accessibility-engineering`。
- 性能/隐私：`performance-optimization`、`security-and-hardening`。
- 独立复核：`code-review-and-quality`、`threejs-qa-release`、`browser-testing-with-devtools`、`webapp-testing`。

不为凑 Skill 扩大范围。不擅自增加运行时依赖、测试框架、报告文件或额外页面；新增依赖必须有官方版本证据并列入 Plan。

## 7. 完成与验证

内部资源上限和 CWV 目标见双规范 R-15/S-12，均不是既有实测。至少完成：

1. 项目标准 `check` / `build`；如 Plan 批准，运行 `verify` / `budget`。
2. dist 路由隔离、禁 JS 正文、递归 HTML/JSON-LD/FAQ/canonical/sitemap/404 审计。
3. WebGPU 默认、强制 WebGL2、自动 fallback 三路径同场景；console/rejection/黑画布检查。
4. importing/sample-loading 抢占、连续 5 次取消/加载、异常文件、资源释放。
5. 用户文件全流程 Network 隐私审计，广告未配置时第三方广告请求为 0。
6. 390×844、768×1024、1440×900；键盘、focus、触控、44px、reduced-motion、无横滚。
7. 实际 gzip/传输和移动实验室三次中位数；真机与真实用户 CWV 未测必须明确写未验证。

开发者汇报不等于复核通过。独立复核查看真实命令输出、构建产物和浏览器行为；只有用户可标 MASTER_SOP `[X]` 并放行下一批。
