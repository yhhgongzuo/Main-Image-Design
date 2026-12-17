# 阿辉的电商设计维护规则

独立定制版 ahui-main-image-design，V4.3.1。只维护此技能，不运行上游更新器，不修改其他技能或全局模型设置。当前行为以SKILL.md和其阶段引用为准，发布说明中的历史规则不覆盖当前入口。

- 所有问题直接用普通聊天编号列表提出。首轮及选风格时优先邀请直接上传参考图。不要主动提供链接选项。可用视觉依据已明确时直接分析。无可用视觉依据且未明确委托AI决定风格时，仍须按现有文字方向确认流程执行。“按图片做／按现有资料做／没有参考图”不能代替风格委托。
- 风格第二环节使用style-preview展示当前方向快照，等待新的真实用户回复，再style-confirm；拟定不等于选定，不能同轮展开六图文案。风格、审核、六图预览和生成阶段均保留决策校验；引用与结构检查不能冒充自然语言授权验证。旧selected字段没有确认或明确委托证据时不能继续放行。
- 首轮产品信息与五组问题、coverage及角度记录的权威口径在references/intake-and-style.md；不能以“非必填”或照片足够为由跳过相关缺失资料询问。用户明确无资料后继续，不反复逼问。
- 按阶段读全指令；看到截断／省略必须补齐。长结果文件收据、逐项任务读取和恢复方式在references/runtime.md，不把收据当工具参数，不重复领取原任务。
- 国内与Amazon US分支、目标平台和语言独立。参考图仅用于视觉和卖点讲解参考，本品事实与生图附件均取自本品资料。
- 合集保留身份、风格、逐格执行说明；高清只依据当前单格、该格确认文案及与裁片相符的修复说明。禁止再附产品原图。
- 方案看过后单独“确认生成”授权首次小样；看过当前小样和完整数字菜单后，单独回复 1 或 2 才进入高清。新版使旧确认失效，真实用户回复不能伪造。用户明确修改授权本轮按指定范围修订，具体版本／换语言规则见相应阶段文档。
- 仅主图的首次小样一次。整套按 references/listing-and-detail.md 使用共用风格、联合文案确认、依次两个小样和平台像素导出。新 SKU 默认整套；新版详情按真实图位匹配近似比例，由 AI 一次生成整板。六屏国内竖向详情按三列纵读；亚马逊默认六屏横向高级 A+，明确要求才做普通 A+。两种 A+ 都按两列纵读，分别用 3:2、1:1 母版，先审顺排长览再看原板。普通 A+ 同时展示合并模块稿，导出六屏独立稿与五个上传模块。裁切、修订、高清和输出按同一手机编号。主图和详情高清均逐格以已确认裁片调用生图，全部图位只用本格裁片。详情画幅不足时在同次生图中生成自然边缘，导出仅做等比缩放和经确认的背景裁切。首张成功回件按实际格式和尺寸交付，另交平台图及顺排详情长页。用户负责审图。已领取的旧任务继续使用原记录。
- 高清批次必须依据用户对当前菜单的真实数字选择。按 hd-production.md 实查额度并用 hd-quota 放行。选 1 使用 gpt-6.2-sol / low，5 小时剩余 ≥5% 且周剩余 ≥2% 时一次并发提交全部待制作图片，遵守宿主明确的并发上限。任一项低于阈值且均未耗尽时，只在当前窗口逐张生成，不开新窗口、不并发。选 2 在当前聊天逐张制作。额度归零或明确受限停派，保留在途和已完成回件，续做沿用原批次。
- 小样先按 references/composite-revisions.md 判断范围。圈选、改字和点名修改走 references/product-repair.md，生成局部裁片并原位柔边贴回。只有明确整套重做、整体换风格或重做整体内容时，每张受影响的母版整版生成一次，禁止逐格生成再拼接。高清成品和独立图片的点名修复继续走局部编辑。
- 全部本次成品按原编号逐张嵌入主对话交付，说明未回件编号及实际状态，固定提供完整成品目录绝对路径和「打开本次成品目录」入口。交付后只按本轮创建回执归档已结束的高清子任务。内部材料留 work，正式交付留 outputs。
- 功能升级先在非技能扫描目录备份旧版本。package/SKILL及发布／安装包清单同步版本；这是授权新发布基线，清单重建只登记文件，不冒充测试通过。保留旧原始清单和LICENSE。
- 环境适配仅按references/local-adaptation.md允许的接口层修改并登记，不能通过更改核心约束或删除校验来迎合宿主。不要把授权功能升级与环境适配混淆。
- 用户未禁止时，功能修改按需运行现有测试和验证。V3.10.1 当次用户要求不测试；后续更新按当次要求执行。

V3.26.0 更新前完整备份 V3.25.0 于 C:/Users/A/Documents/Codex/2026-12-06/sku-3/outputs/ahui-main-image-design-v3.25.0-backup.zip。按本次用户要求跳过测试和验收，由用户在新窗口验收。

V3.25.0 更新前完整备份 V3.24.0 于 C:/Users/A/Documents/Codex/2026-12-05/new-chat-15/outputs/ahui-main-image-design-v3.24.0-backup.zip。本次由用户在新窗口人工验收。

V3.24.0 更新前完整备份 V3.23.0 于 C:/Users/A/Documents/Codex/2026-12-05/new-chat-14/outputs/ahui-main-image-design-v3.23.0-backup.zip。本次由用户在新窗口试跑。

V3.23.0 更新前完整备份 V3.22.0 于 C:/Users/A/Documents/Codex/2026-12-05/new-chat-13/outputs/ahui-main-image-design-v3.22.0-backup.zip。本次由用户在新窗口试跑。

V3.22.0 更新前完整备份 V3.21.0 于 C:/Users/A/Documents/Codex/2026-12-05/skill-ai-skill-agent-skill-2/outputs/ahui-main-image-design-v3.21.0-backup.zip。本次由用户在新窗口验收。

V3.21.0 更新前完整备份 V3.20.0 于 C:/Users/A/Documents/Codex/2026-12-05/new-chat-9/outputs/ahui-main-image-design-v3.20.0-backup.zip。按本次用户要求不运行测试、验收或生图。

V3.20.0 更新前的完整 V3.19.0 备份保存于 C:/Users/A/Documents/Codex/2026-12-05/new-chat-7/outputs/ahui-main-image-design-v3.19.0-backup.zip。本次用户在新窗口验收。

V3.19.0 更新前的完整 V3.18.0 备份保存于 C:/Users/A/Documents/Codex/2026-12-05/new-chat-2/outputs/ahui-main-image-design-v3.18.0-backup.zip。本次由用户在新窗口验收。

V3.18.0 更新前的完整 V3.17.0 备份保存于 C:/Users/A/Documents/Codex/2026-12-05/sku-sku-a-a-sku-ai/outputs/ahui-main-image-design-v3.17.0-backup.zip。按本次用户要求，不运行验收测试和真实生图。

V3.17.0 更新前完整备份 V3.16.0 于 C:/Users/A/Documents/Codex/2026-11-20/new-chat-18/outputs/ahui-main-image-design-v3.16.0-backup.zip。按本次用户要求不测试，由用户在新窗口人工验收。

V3.16.0 更新前完整备份 V3.15.1 于本次工作区 outputs/ahui-main-image-design-v3.15.1-backup.zip。当次按用户要求不测试，由用户在新窗口人工验收。

V3.15.1 更新前完整备份 V3.15.0 于 C:/Users/A/Documents/Codex/2026-11-20/new-chat-15/outputs/ahui-main-image-design-v3.15.0-backup.zip。

V3.15.0 更新前已完整备份 V3.14.1，含旧清单和 LICENSE。备份位于本轮工作区 outputs/ahui-main-image-design-v3.14.1-backup.zip。

V3.14.1 更新前的完整 V3.14.0 备份于 C:/Users/A/Documents/Codex/2026-11-20/skill-skill-01-02-03-04/work/backup-ahui-main-image-design-v3.14.0。

V3.14.0 更新前的完整 V3.13.0 备份于 C:/Users/A/Documents/Codex/2026-11-20/skill-skill-01-02-03-04/work/backup-ahui-main-image-design-v3.13.0。

V3.13.0 更新前的完整 V3.12.0 备份于 C:/Users/A/Documents/Codex/2026-11-20/new-chat-10/work/backup-ahui-main-image-design-v3.12.0。

V3.12.0 更新前的完整 V3.11.0 备份于 C:/Users/A/Documents/Codex/2026-11-20/sku-sku-sku/work/backup-ahui-v3.11.0。

V3.11.0 更新前的完整 V3.10.1 备份于 C:/Users/A/Documents/Codex/2026-11-20/sku-sku-sku/work/backup-ahui-v3.10.1。

V3.10.1 更新前的完整 V3.10.0 备份于 C:/Users/A/Documents/Codex/2026-11-20/new-chat-5/work/backup-ahui-main-image-design-v3.10.0-before-delivery-format。

V3.10.0 升级前的完整 V3.9.2 备份于 C:/Users/A/Documents/Codex/2026-11-16/new-chat-2/work/backup-ahui-v3.9.2-before-3.10.0。

V3.9.2升级前的完整V3.9.1目录（含原始清单）备份于 C:/Users/A/Documents/Codex/2026-11-14/new-chat-28/work/skill-upgrade-v3.9.2/ahui-main-image-design-v3.9.1。此前V3.9.1升级前的完整V3.9.0目录仍位于 C:/Users/A/Documents/Codex/2026-11-14/skill-ai/work/skill-upgrade-v3.9.1/ahui-main-image-design-v3.9.0。回退时只处理ahui-main-image-design目标目录，先备份当前版本，保留用户任务及输出。
