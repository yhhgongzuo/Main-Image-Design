# 阿辉的电商设计 V4.3.1

把这个 ZIP 发给 Agent，说「帮我安装这个技能」。安装后新开聊天，上传商品图，输入「用阿辉的电商设计」。

## 给执行安装的 Agent

1. 用 UTF-8 解压到可写的临时目录，保留完整层级。以本页为分享包入口，以下命令均在本页所在目录执行。技能目录为 `ahui-main-image-design/`。以此 ID 和 SKILL.md 的 name 查找实际生效的安装实例，旧显示名也要识别。不要把临时解压目录当成已安装实例。
2. 复用现有 Node.js 20+、Python 3.9+ 和 Pillow。缺少运行环境时按本机权限补齐，必要时用环境变量 `AHUI_PYTHON` 指向合适的 Python 可执行文件。安装器可为缺少 Pillow 的技能创建独立环境。Windows、macOS、Linux 都用以下 Node 命令，路径有空格时加引号。
3. **默认 Codex** 运行 `node install.mjs`。优先检查 CODEX_HOME 下的 skills 和用户的 .agents/skills，未设置 CODEX_HOME 时也检查 .codex/skills。若有多份、目录是链接或安装在其他位置，按宿主加载记录确认生效的真实目录，运行 `node install.mjs --target "<该技能完整绝对目录>"`。
4. **其他 Agent** 自行查明技能注册位置，运行 `node install.mjs --host "<实际宿主名>" --target "<该技能完整绝对目录>"`。目标是此技能独占的文件夹，不能指向上级技能集合。仅支持原生导入时，先在宿主查 ID 和版本，按相同的版本规则更新。若要求 SKILL.md 在根目录，临时将 ahui-main-image-design 内全部内容按宿主要求封装导入。
5. 顶层安装器校验原包，首次安装返回 installed，旧版自动备份到技能集合旁的 .ahui-skill-backups 并原位更新，返回 updated。同版 skipped_same 保留已有适配，更高版 skipped_newer 不降级。这两种情况都不重复安装。若提示 needs_attention，核实具体原因和安装状态后处理，禁止强制覆盖无关目录。旧版有本机适配时依据新版本重新核实接口，不将旧脚本混入新版。
6. 核实宿主实际发现该技能，按需重载。可在已安装技能目录运行 `node scripts/install.mjs --check --host "<实际宿主名>"` 检查本地环境。同版环境缺依赖只补依赖。技能行为以当前 SKILL.md 及其阶段文档为准，新商品默认主图和详情整套。文档中的历史版本与备份路径仅供追溯，无需寻找旧文件。

## 由当前 Agent 完成生图工具适配

读取[平台适配](ahui-main-image-design/references/host-compatibility.md)和[本机适配](ahui-main-image-design/references/local-adaptation.md)。Codex 优先用原生 imagegen。其他平台自动核对已有工具和接口字段，选已配置、可明确绑定参考图并支持编辑的高质量工具。按真实参数填写 host-tool-v1 能力记录，优先直接用 scripts/map-call.mjs 映射每个任务。保留提示词全文、原图顺序和校验，按真实路径、附件 ID 或获准的 URL 绑定。核实模型、尺寸、并发、异步查询及保存方式，不虚构参数，不读取或分发密钥。

优先通过宿主工具层适配，保留技能原件。确需修改接口文件时按本机适配文档验证、登记。不得修改提示词、设计流程、用户确认或额度规则。缺少多窗口或额度查询时遵循[高清制作](ahui-main-image-design/references/hd-production.md)，用户明确选 2 后可按规则在当前聊天逐张制作。安装期间不调用真实生图，不更改全局模型设置。简短告知安装状态、使用口令及尚缺的实际能力。
