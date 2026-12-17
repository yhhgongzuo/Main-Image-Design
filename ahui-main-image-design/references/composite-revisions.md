# 用户主动修改合集

用户明确要求修改即授权当轮。只说不满意时先问要改哪里，风格问题可邀请补参考图。换语言先确认完整文案，换产品重新策划。沿用当前任务和干净版本，不覆盖原始方案。审稿时不进入高清。

**按用户明确的范围分流。** 只改一个或多个元素、圈选、点名编号、改文字或价格、修产品、修姿势、只改第几格的风格，全部走局部修复。即使所有格都要改同一句话，也只修受影响文字。给了新参考图不等于要求整套重做。范围有歧义时先问，不默认重画整版。

**整体重做**仅限用户要求重新生成整套、整体换风格或重做整体内容。填 scope=whole，不填 regions。按受影响的母版各一次，一次生成完整主图合集或完整详情母版，禁止单格生图再拼接。两者都重做时，主图请求加 sync_suite=true，共用本次 user_request，先保存整张主图，再做整张详情。整体换风格两边都设置 style_change=true 和相同的完整 design_guidance。分析新参考图，保留未点名的商品、文案和图位角色，冲突的旧布景及姿势按要求更新，旧稿不作为视觉底图。

主图整版请求示例（仅换主图风格）：

```json
{"scope":"whole","style_change":true,"design_guidance":"完整新风格及逐格变化","user_request":{"role":"user","message":"真实修改要求","message_id":"真实消息引用"}}
```

**局部修改**先读[内置局部编辑](product-repair.md)。只填非空 regions，不传 scope=whole、sync_suite 或 style_change。局部风格说明写入 region.change 或本轮 design_guidance。邻近问题合为一个选区，远处分区取景，统一合成。不能把整张母版交给生图工具修改。

```json
{"user_request":{"role":"user","message":"用户真实修改要求","message_id":"真实消息引用"},"regions":[{"panel":2,"polygon":[[712,80],[890,80],[890,145],[712,145]],"change":"实际局部修改要求","source_ids":[]}]}
```

panel 为主图编号或详情阅读编号。polygon、context_box 均用当前干净母版绝对像素，限制在该格或该屏。取景可包含完整动作和上下文，贴回仅限允许修改的范围。region.change 写具体变化，visible_text 逐行记录本区新文字，source_ids 只选必要本品依据。只向用户展示贴回后的完整小样。

用户要求背景或风格细节修改时，另填可选design_guidance字符串：宿主分析参考后写具体形态、材质、疏密、光影、层次、适用格和角色例外，只解释本次用户要求，不扩大改动。user_request.message保持真实原话，不把宿主描述伪装成用户消息。无需附风格图；分析结果通过该字段正式进入修改提示词与领取记录，不能在claim后临时拼接另一份未登记提示词。

design_guidance描述当前仍适用的完整修改要求；后续改动覆盖旧要求时更新该字段并保留仍需继承的部分，无新设计调整时沿用仍适用的要求。只有用户认可的当前小样裁片进入高清；适用本格的最新小样及修改说明优先于旧逐图描述，白底和其他角色边界继续有效。

主图修改文字时在request中增加`panels`六条完整文案记录，字段为index/title/subtitle/extra_copy/copy_zh，以及`fact_review`说明新文案与产品事实的对应关系；未改文字沿用当前文案。完整尺码表、单位、脚注逐行放在extra_copy，不能省略或从小样猜测。普通文字修改只向用户说明改变的文案，不重新展示六图表。切换语言是例外，必须执行以下完整文案确认。

修改角度或展示细节时，同步增加panel_sources六条记录（index/source_ids/angle_evidence，其中angle_evidence含source_ids/limits）。记录还继承lighting_materials、scene_physics、presentation、composition四项执行说明；本次改变摄影、动作或构图时更新受影响格，未变格由程序保留。来源限已选产品原图白名单，没有证据先说明缺口。有变化的镜头还须更新 angle、pose、distance、focus。首次高清只看最终裁片和准确文字。

修复动作、佩戴或产品结构时，在这六条 panel_sources 记录中给受影响格补一段简短的 `repair_note`，描述新版画面中高清应保留的具体关系。例如「人物一手自然持手机，另一手弯指托住下颌，手腕顺着前臂接入袖口，肘部支撑在桌面」。只在本轮有对应 region 的格更新该字段。接续修改时保留仍成立的修复要点，必要时用空字符串清除已被新画面替代的要求。已保存并获高清确认的当前版本才生效，该说明仅传入本格高清提示词，不作上图文案。

```powershell
node "<skill>/scripts/cli.mjs" composite-revise --run "<run>" --request "<run>/request.json" --capability "<run>/native-capability.json"
```

**主图局部**收据给出 revision 和 regions。按[局部编辑](product-repair.md)使用 --revision R 逐区 patch-start、调用、patch-save，最后 patch-compose、patch-finish 原位合成。**主图整体**收据返回单个 task_path，完整读取后原样调用一次。用 `composite-save --run RUN --revision R --image FILE --host-evidence EVIDENCE` 保存。可用 --response JSON 代替 --image。

**详情修订**用 `detail-revise --run RUN --request REQUEST --capability CAP`。修改文字、镜头或修复说明时，在 changed_panels 提供含 index 的变更记录及必要的 repair_note。换文案须与本区 visible_text 一致。
- 局部按当前母版的阅读编号及原坐标准备 regions，用 --detail-revision R 逐区 patch-start、patch-save，最后 patch-compose、patch-finish。程序沿用原切线并刷新长览。
- 整体读 task_path 一次生图，再用 `detail-save --run RUN --revision R --image FILE --layout LAYOUT --host-evidence EVIDENCE` 保存。按[整套流程](listing-and-detail.md)重新核对切线，提供 content_checked 及必要的新 boxes。
- 明确失败用 detail-fail。所有受影响的母版保存完再展示 hd-preview 和新菜单。中断恢复原任务，禁止把局部失败改成整版重绘或把整版失败拆成单格生图。

明确失败时`composite-fail --run <run> --revision N --failure <file>`，failure含真实reason/host_evidence/definitive。结果未知用false继续等；明确无结果用true，不自动重试。可重新展示之前成功的小样并说明本次修改未完成，等用户决定，不偷偷回退后开始高清。

高清已开始后使用指定单图修改流程；不要重新裁切或重跑整套。

## 初稿后补风格参考图

首次合集无论采用AI推荐还是参考图，hd-preview都返回上传参考图调整、局部修改或满意后回复 1 或 2 的引导；修改后完整展示数字菜单并重新等待选择。取消主动推荐另外两个AI方向或多风格候选的文案。用户补图并明确要求整体换风格时，沿用产品、平台、卖点和完整文案，不重做补资料；分析全部新参考，并以完整新风格覆盖旧风格，不能只追加“更高级”。不改变文案时无须重发六图表或索要额外确认，真实修改请求授权本轮；换语言仍执行下节确认。用户主动明确要求试B/C时仍可沿用下述候选处理能力。

仅整体换风格时使用同一composite-revise命令，request增加：

```json
{
  "user_request": {"role":"user","message":"真实换风格或补图要求","message_id":"真实消息引用"},
  "scope": "whole",
  "style_change": true,
  "design_guidance": "完整新风格：参考意图、具体背景形态与层次、配色、字体层级、组件密度、摄影光影及各格如何适配；白底角色例外。替代冲突的旧风格。",
  "style_images": ["新参考图绝对路径；无图则空数组"],
  "base_revision": 0
}
```

base_revision用当前要修改版本的真实revision；0代表最初合集，不是永远填0。style_images归档并记录来源，只供宿主逐张分析，仍不加入生图附件。style_change允许按新风格更换背景、配色、字体和布局，保留产品身份、各格内容任务和准确文案。宿主确认design_guidance覆盖全部选定参考特征；高清只按新版确认裁片，不恢复旧视觉规范。局部风格修改仍用普通design_guidance，不把小改动标成整套换风格。

仅用户主动明确要求尝试原A/B/C其他方向时，使用实际方向名称处理，不把此路径作为初稿反馈推荐给用户。只要求一个就做一个；明确说两个都出，才分别从同一版本各生成一次完整合集。每个request加variant_id（该方向A/B/C）及variant_ids（本次明确要求的一或两个方向）。两个request保持同一真实user_request、variant_ids及base_revision，各自写完整对应design_guidance，分别领取、生成、保存一次；按顺序完成，未取得前一真实结果时不领下一项。禁止把B的输出当C的输入，禁止同一候选重复提交，未知结果继续等原调用。没有variant_ids的普通修改仍每条消息仅一次。

分别展示并标注候选名称及revision，原版保留。用户可以选原版，也可以选任一成功候选；有多个版本且用户只说“继续”但未表明选择时，先澄清选哪版。用户明确选择后执行：

```powershell
node "<skill>/scripts/cli.mjs" composite-select --run "<run>" --request "<selection.json>"
```

selection.json为`{"revision":所选版本整数,"user_request":{"role":"user","message":"实际选择原话","message_id":"真实消息引用"}}`。再hd-preview绑定所选图、文案、风格。展示所选版本和完整菜单后，等待新的独立数字回复 1 或 2。选择候选的消息不能同时批准高清。修改或切换候选均使旧高清确认失效。不要重新初始化run或改写原始inputs/style-analysis来绕过旧确认。

## 切换语言时先确认全部文案

在修改request中增加locale（如zh-CN），panels提供六条完整新版文案，fact_review说明事实未改变。保持旧inputs和blueprint不动。执行copy-preview，读取收据的preview_path，完整展示新版文案后等待用户单独回复“确认生成”。在同一request加入copy_confirmation（真实role/message/message_id及返回digest），再composite-revise。请求或图片状态改变需重列确认。只提供翻译请求或旧确认不能生成。高清已交付后的整套翻译见高清文档的一次确认批次流程，不把其panels拆成六次新的确认请求。

新版小样仍按固定短文案展示，用户看过新版与菜单并单独回复 1 或 2 后再开始高清；高清继承新版locale和准确文案，不能回退英文。
