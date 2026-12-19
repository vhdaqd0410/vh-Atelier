# vh-Atelier · Codex 交接说明（客户版 pro）

> 给 Codex 或其他 AI 编码代理的工作约定。动手前先读完。

## 1. 这是什么

这是发给客户的「完整版」：去掉内部管理向面板（进度/管理/待办等），加入授权系统（激活/卡密/试用），模型与引擎可打包分发。功能集比自用版窄，但要求开箱可用、不能泄露内部信息。

- 宿主：Adobe Premiere Pro（CEP 扩展，Chromium + Node integration）
- 前端：`index.html` + `js/*.js` + `css/atelier.css`，原生 JS，无框架、无构建步骤
- 宿主脚本：`jsx/host.jsx`（ExtendScript，通过 `CSInterface.evalScript` 调用）
- 本地能力：`py/*.py`（Python 3.10，面板用 child_process 调起）+ 本地 Node 服务
- 外部引擎：audio.cpp（`F:\OH-WorkSpace\audio-v*` 发行包，面板通过 HTTP/CLI 调）
- 仓库：`https://github.com/vhdaqd0410/vh-Atelier.git`，本工作副本在分支 `pro`

## 2. 代码地图（改之前先定位）

| 位置 | 作用 |
|---|---|
| `index.html` | 所有面板的 DOM 与脚本引入顺序（顺序错了整块失效） |
| `js/main.js` | 分组/面板注册、懒加载、切页（`groups`、`lazyInit`、`IFRAME_PANELS`） |
| `jsx/host.jsx` | PR 宿主侧函数（`vc* / me* / ck* / tl*` 前缀），统一返回 `OK:{json}` 或 `ERR:消息` |
| `js/export.js` | 交付：多版本导出、AME 队列、目录自动填充 |
| `js/script.js` | 剧本阅读器：分集、复制菜单、人名条、翻译、进度浮层 |
| `js/ai-name.js` | AI 提取角色/称号/时间字幕（读 `collect/ai_config.json`） |
| `js/subtitle.js` / `js/check.js` | 字幕识别与校对 |
| `js/clone.js` + `js/wave-mini.js` + `js/audio-preset.js` | 语音克隆、参考音波形、音频预设挑选 |
| `js/sfx.js` / `js/musiclib.js` / `js/bgm.js` | 音效库、音乐库、扒歌 |
| `js/audiocpp.js` / `js/audiocpp-create.js` | 音频工坊：拆声音三轨、生成音效/音乐、创造声音 |
| `js/media.js` / `js/progress.js` / `js/enhance.js` | 素材、进度、超分 |
| `py/*.py` | 本机执行层：docx 解析、ffmpeg 封装、模型调用 |
| `scripts/` | 测试与维护脚本（见第 5 节） |
| `collect/` | **用户数据目录：绝不删除、覆盖、提交**（配置、字典、历史、索引、模型缓存） |

## 3. 开发流程（按顺序）

1. 改源码，只动本工作副本里的文件。
2. 语法检查：
   - `node --check js/xxx.js`
   - `python -c "import ast;ast.parse(open('py/xxx.py',encoding='utf-8').read())"`
3. 跑测试：`python scripts/run-tests.py`，要求全绿。
4. 同步到 PR 安装目录：`python ..\sync-to-pr.py`
   - 必须在**非沙箱**环境执行，否则 APPDATA 被重定向到影子目录，脚本报成功但实际没同步
   - 同步排除 `bin/models/engine/ncm/runtime/collect`，不会覆盖用户数据
5. 写 changelog 并升版本：`python ..\bump-version.py <版本号> "<一句话说明>"`
   - 条目字段是 `items: [{kind, text}]`，`kind` 只能是 `feat | fix | note | impro | chore`
6. 提交并推送：`git add -A && git commit -m "feat(范围): 说明" && git push origin pro`
7. 核验远端：`https://raw.githubusercontent.com/vhdaqd0410/vh-Atelier/pro/version.json` 应等于新版本号（CDN 有缓存，加 `?t=时间戳`）

## 4. 硬性规则（踩过坑，别再犯）

- **不要整段替换代码**：用唯一锚点做小片段替换；改完 grep 关键函数名确认还在（曾把 `insertToTimeline`、`recognizeRefText` 整段删掉）。
- **不要删 `collect/`**，测试也不要写真实用户目录。
- **`bin/ models/ engine/ ncm/ runtime/` 不入 git**，在线更新也不覆盖；改这些属于“必须重新打包”。
- **删面板要同步清理**：`index.html` 的 DOM 与脚本、`main.js` 的 `groups`/`lazyInit`/`IFRAME_PANELS`、CSS、对应测试。残留引用会造成整块空白。
- **DOM id 唯一、`var` 不重复声明**（重复声明静默覆盖，曾导致按钮永久 disabled）。
- **CSS 用写死色值**（`#537d96` / `#0f1115` / `#e8ecf4` / `#8a8a8a`），不要假设有 `--accent`、`--fg`。
- **控制台中文**：Python 输出统一 UTF-8（`sys.stdout.reconfigure(encoding="utf-8")`）；不要写 `chcp 65001`；发给用户的 `.bat` 必须 GBK + CRLF。
- **不要 `push --force`**，不要动其他分支的历史。
- **版本号别手改**：`version.json` 与 `CSXS/manifest.xml` 由 `bump-version.py` 统一写。
- Codex 无法在 PR 里验证交互：必须写测试，并在提交说明里写清“需要实机验证的点”。

## 5. 测试

- 总入口：`python scripts/run-tests.py`
- 门禁：`check-ui.py`（div 配平、id/CSS 类存在）、`test-fn-integrity.py`（面板调用了未定义函数）
- 回归：`node scripts/test-regression.js`（当前 410 项）
- 无头 Chrome 用例需 `--allow-file-access-from-files`；`--virtual-time-budget` 遇到页面定时器会挂死，已暂停 4 个用例（见 `run-tests.py` 注释）
- 新增功能建议两层测试：源码静态断言 + Chrome `--dump-dom` 读页面内探针

## 6. 常见坑速查

- **版本比较**：目录 `audio-v0.9.8` 与 `0.9.7` 必须逐段比较数字，只比前两段会选到旧版。
- **模型下载**：HuggingFace 直连不可达，走 ModelScope 镜像 `https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/<路径>`；判断“已下载”要校验文件大小，0 字节残留会被误判。
- **changelog**：字段是 `items` 不是 `changes`；漏了更新弹窗就是空白。
- **AME 预设**：`%USERPROFILE%\Documents\Adobe\Adobe Media Encoder\<版本>\Presets`；`Sequence.exportAsMediaDirect` 提交后要等文件落地。
- **PR 做不到**：字幕条目文本无法读写（官方 API 没有），不要尝试“程序化改字幕”。
- **拖拽进时间轴**：`dataTransfer.setData('com.adobe.cep.dnd.file.0', 路径)`，容器内子元素递归标 `draggable`。
- **Web Audio**：参数用 `setTargetAtTime` 平滑，避免爆音；离线渲染用 `OfflineAudioContext`。
- **中文路径**：进程调用传参数数组，不要拼命令行字符串；系统对话框返回路径用 UTF-8 临时文件中转。
- **Python 导入遮蔽**：工作目录里与本机库同名的 `.py` 会遮蔽 import（例如 `h2.py` 遮蔽 HTTP/2 库）。

## 7. 提交规范

- `feat(范围): 说明` / `fix(范围): 说明` / `chore(范围): 说明`
- 一次提交一件事；改行为要同步 changelog
- 推送后确认 `git log -1` 与远端 `version.json` 版本一致

## 8. 交付边界

- 代码改完不等于可用：同步脚本只更新安装目录的代码，大体积运行时（模型/引擎）另走部署包
- 涉及授权、凭据、客户分发的改动，先读第 9 节再动

## 9. 本分支特有

- 分支：`pro`，客户版；bundle id：`com.vh.atelier.pro`；安装目录：`%APPDATA%\Adobe\CEP\extensions\com.vh.atelier.pro`
- 授权：`js/license-client.js` + `js/license-ui.js`，服务器 `47.122.108.231:17894`
- **打包前必须扫敏感串**：管理口令、token、用户路径、私人音色、`collect/` 里的配置；历史事故是把管理口令写进了随包 md
- 打包用系统 tar：`tar -a -c -f 目标.zip -C 父目录 目录名`（Python zipfile 打的大包会 CRC 错）
- 不含：进度、管理、待办、网盘、本地去字幕/超分、音乐聚合等内部面板；不要把这些移植进来
- 自用版在 `F:\OH-WorkSpace\plugins\vh-Atelier\com.vh.atelier`（分支 `main`）；两版共用一套 changelog 习惯，但版本号各走各的
