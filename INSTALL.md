# 安装「阿辉的电商设计」4.0.0

把 ZIP 发给你的 Agent，说 **帮我安装这个技能**。安装完成后，新建聊天，上传同款商品的多角度照片，输入「用阿辉的电商设计」即可开始。

## 给执行安装的 Agent

1. 解压后先读取本页。完整 Skill 在 `ahui-main-image-design/`。沿用该内部 ID 查找已安装实例，包括显示旧名称的实例。安装命令应在分享包顶层运行。
2. **Codex** 使用 `node install.mjs`。安装器优先使用当前 `CODEX_HOME`，否则查找用户的 `.agents/skills` 和 `.codex/skills`。如果 Codex 在其他范围安装了此技能，或找到多个实例，先从宿主确认当前生效的位置，再显式传 `--target "<现有技能目录的绝对路径>"`。
3. **其他 Agent** 先确认真实技能管理入口和已安装版本。有可写的技能目录时，执行 `node install.mjs --host "<实际宿主名称>" --target "<技能目录的绝对路径>"`。安装需 Node.js 20+，运行需 Python 3.9+ 和 Pillow。需补依赖时，优先使用宿主现有环境，安装器可在此 Skill 内创建独立的 Python 环境。Windows、macOS 和 Linux 使用同一条 Node 命令。
4. 安装器会校验分享包，首次安装返回 `installed`，旧版备份并在原位置替换后返回 `updated`，同版直接返回 `skipped_same` 并保留当前适配，更高版本返回 `skipped_newer`。如果宿主只支持界面导入，先在宿主查版本，旧版使用其更新或覆盖入口，首次安装按其规范从 `ahui-main-image-design/` 导入。宿主要求 ZIP 中直接包含 `SKILL.md` 时，把该目录下的完整内容按宿主要求重新装 ZIP。
5. 确认宿主能加载技能，再查当前可用的图像生成和编辑工具。Codex 优先用原生 imagegen。其他宿主读取 [平台适配](ahui-main-image-design/references/host-compatibility.md) 和 [宿主自行适配](ahui-main-image-design/references/local-adaptation.md)，依据真实工具参数衔接参考图、本地路径或附件 ID、任务状态与回件。遇到接口差异，只调整规定的接口层并验证、登记。保留完整提示词、工作流程和确认规则。
6. 简短告诉用户安装或更新状态及使用口令。能否完整出图取决于当前宿主能提供的生图能力。以安装状态、宿主发现和实际工具能力为准，安装期间无需消耗生图额度。

宿主确需修改接口时，原版 `scripts/verify.mjs` 的正则可能把「实际输出目录」模板、文档内锚点或代码中的普通字符串误判为链接或依赖。遇到这些误报，可在独立验证副本中校验文档路径及锚点、所有 JavaScript 文件的语法及实际 import 声明。适配记录填写实际验证命令与结果，保留安装包里的原校验脚本和发布清单。
