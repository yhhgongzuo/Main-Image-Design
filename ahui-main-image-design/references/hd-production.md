# 六格生图高清与交付

首次、修改后及选定候选后，先展示当前图片与 hd-preview 返回的完整数字菜单，结束本轮。用户随后单独回复半角数字 1 或 2（仅忽略首尾空白）才批准该版高清。1 在额度达标时请求一次并发提交全部待制作图片，每图开一个可见制作聊天。低额度时自动转当前聊天逐张生成。2 在当前聊天逐张完成。未答则等待；回复“继续”“可以”或其他非选项时，提醒 **请回复 1（多窗口并行）或 2（当前窗口逐张）。** 不提取句中数字，不沿用历史偏好。用户要求修改就先改并展示新版，多候选先选定版本，再等待新的数字回复。

```json
{"role":"user","message":"2","message_id":"实际后续消息引用","intent":"approve_hd","overall_approved":true,"pending_changes":false,"version":1,"digest":"实际当前预览摘要"}
```

以上 JSON 仅为结构示例，message 必须保留用户真实原话。脚本从数字得出方式并绑定本版小样。收到有效数字后才裁切和领取任务。已开始的旧批次续接原记录，未领取的旧小样先重新展示数字菜单。

```text
node "<skill>/scripts/cli.mjs" hd-approve --run RUN --response RESPONSE
node "<skill>/scripts/cli.mjs" hd-split --run RUN
node "<skill>/scripts/cli.mjs" hd-batch --run RUN --capability CAP
```

主图按左上、右上、左中、右中、左下、右下严格裁出方格。详情按当前确认的母版坐标裁片。首次高清包括白底、营销图和所有详情，唯一图片附件均为本格裁片。主窗口和执行窗口原样使用本项参数，不增加商品原图、另一个角度、全套小样、风格图或历史画面描述。无需写 --plan，旧计划也不能覆盖附件。只增强已有边缘、材质、文字，保持轮廓、连接、部件、模特姿势、遮挡与图文位置。模糊标记不猜字。旧批次续接原领取记录。

已确认小样含动作、佩戴或产品结构修复时，该格的 repair_note 随当前裁片传入高清提示词，以画面中已修好的关系为准。用户验收高清图时重点查看曾修过的位置。

## 额度与续做

hd-batch 只编制一次任务。主窗口在首次开窗前、每次补位前、每张逐张提交前和断点续做前，实查当前宿主的 get_usage_limits。已准备好任务不等于已发起生图。用户只确认小样、未选高清方式时不提交。旧版尚未领取的预览重新展示当前菜单。已领取且版本匹配的批次不重领。

在宿主工具编排中读取实际回执，按下例得到参数。只将数值参数传给本地 CLI，不把账户回执、账户标识、百分比写入任务文件或聊天。不调用购买、重置或切换账户操作。其他宿主没有此工具或查询失败时传空参数，不能拿历史数值补缺。

```js
const reply = await tools.mcp__codex_app__get_usage_limits({});
const data = reply.structuredContent ?? JSON.parse(reply.content[0].text);
const bucket = data.rateLimitsByLimitId?.codex ?? data.rateLimits;
const args = [];
if (data.ordinaryUsageAllowed === false || bucket?.spendControlReached || bucket?.rateLimitReachedType) {
  args.push('--event', 'limit');
} else {
  for (const [mins, name] of [[300,'--five-used'],[10080,'--week-used']]) {
    const used = [bucket?.primary,bucket?.secondary].find(w => w?.windowDurationMins === mins)?.usedPercent;
    if (Number.isFinite(used)) args.push(name, String(used));
  }
}
```

执行 `node "<skill>/scripts/cli.mjs" hd-quota --run RUN` 加上实际 args（传**已用**百分比）。按返回的 reason 说明原因，只用 mode 和 next；放行仅限当次指定编号，120 秒后未预留须复查。不要并行运行多个主调度器。账户共享，不能承诺剩余张数。并发数取本批待制作张数。宿主明确给出并发上限时尊重该上限，未公布时省略 max_concurrency 参数。

- **windows** 选 1 且5 小时剩余 ≥5% 且周剩余 ≥2% 时，按[多窗口调度](hd-windows.md)一次并发提交 next 中的全部编号。先发完本轮全部请求，再等待回件。仅在已知宿主上限约束下按空位补发。
- **sequential** 选 2、用户明确改为逐张或触发低额度保护时使用。两项剩余额度都大于零，且其中任一项低于阈值（5 小时 <5% 或周 <2%）时，reason 为 low。只在当前窗口生成，不开新窗口、不并发。每次提交一张，保存回件后重新检查。选 1 且未手动改为逐张时，两项恢复达标后按新决定执行。执行 hd-sequential-next，主窗口沿用原模型和思考设置。已明确选 2 且额度不可查时提示一次后逐张进行。
- **wait** 只收在途并保存。触发保护或用户明确改为逐张时，等原窗口全部结清再接手，重查额度。若有未知回件，先交付已有部分并追踪原调用。
- **paused** 按 reason 分别汇报：exhausted 为 5 小时或周剩余归零，limit 为平台明确限制，throttle 为工具限流，unknown 为并行额度查询失败或缺失，model 为模型不可用，stop 为用户叫停。旧版 limit 也可能来自历史预留阈值，续做先复查。高风险条件优先。立即停止派发，不为探测额度试生图。任何窗口遇到明确用量限制立即运行 hd-quota --run RUN --event limit；工具明确限流用 --event throttle，模型问题用 --event model，用户叫停用 --event stop。已明确失败用 hd-fail 登记，用量明确耗尽另含 quota_exhausted:true，工具限流用 rate_limited:true。超时不算失败。
- **finish** 没有在途和未派任务，运行 hd-finish。检查是否仍有失败、裁区或模块待处理。

暂停时立即保存各回件，收齐仍可追踪的在途任务，有可用图片即运行 hd-finish 部分交付；结合 hd-window-status 分列已完成、未派、在途、未知和明确失败，附可用恢复时间及目录。禁止将不完整详情拼成长页。已保存原件仅缺裁区时由主窗口按下文补登记，不重新生成。保留未结清会话。若主窗口也因限额无法回复，下次先恢复原回件和交付。

用户明确要求继续后，核对同一 run 的小样和原领取记录，重新查额度，hd-quota 加 --resume yes。换账号也按本次查询重新决定，不保存账号身份。若用户明确改当前窗口逐张，加 --single yes。V4.1.0 旧批次的 single 无法区分主动选择和自动降级，原选 1 后明确要求逐张的续做须补传 --single yes。额度未知、模型不可用或提示 confirm_single 时，提供逐张或等待的选择，不能擅自换贵模型。仅处理未提交编号；已开工且无回件只查原调用，已明确失败的编号单列，不自动重生。

## 调用、保存与恢复

**1｜windows**　按[多窗口高清调度](hd-windows.md)仅为已放行编号开可见聊天，主图与详情交错派发。

**2｜sequential**　选 2、触发保护或用户明确改为逐张后，由当前聊天逐张处理。批次只领取一次，按下列步骤直到交付。

1. 仅当本轮 hd-quota 返回 sequential 时，运行 `node "<skill>/scripts/cli.mjs" hd-sequential-next --run RUN`。它登记本张开工，一次返回一个编号。
2. 收到 `submit_once` 时完整读取 task_path，用该工具和原样 tool_arguments 生图一次。保存首次回件后重新实查并运行 hd-quota，根据 mode 决定下一步。`render_local` 仅用于恢复已登记的旧任务，仍调用 hd-render 执行其原记录。
3. 收到 `wait_window` 时等原窗口。收到 `recover_original`，查询原调用或恢复保存，结果未知时等待。明确失败时用 hd-fail 如实登记。不得重提同一编号。程序跳过已保存或明确失败的编号。
4. 收到 `ready_to_finish`，运行 hd-finish，在本聊天逐张交付所有可用成品。此分支不需要桌面建聊、等待子聊天或归档操作。

主图优先用工具支持的最大原生方图档。详情提示词要求目标图位比例和最高可用原生档。工具没有尺寸参数时在提示词描述画幅。

```text
node "<skill>/scripts/cli.mjs" hd-save --run RUN --index N --attempt A --image FILE --host-evidence "真实工具回件"
node "<skill>/scripts/cli.mjs" hd-finish --run RUN
```

也可改用 `--response` 读取本机保存的原始 data URL JSON。明确失败用 `hd-fail` 登记 `reason`、`host_evidence`、`definitive`。保存失败恢复原回件。脚本只核验文件可读取、实际尺寸、内容摘要和任务归属。首个成功回件即交付，用户人工审图。流程不生成对比图、不要求视觉检查、不拼接或重新生图。新任务的状态保存后即为 `saved`。旧批次只从原任务记录恢复。

## 详情画幅与导出

优先在小样阶段匹配画幅和安全区。详情高清只在原画面之外有缺口时延续背景。原主体、文字、接触点等比例保留，禁止移动、拉伸或重排。连续屏按当前裁片边缘保留衔接，不重新注入旧的构图、动作或全局结构。

A+ 两种六屏稿的高清构图延续小样的上下背景、光线与透视。3:2 高级母版裁片到 1464×600、1:1 普通母版裁片到 970×600，优先同次生成左右背景余量，保住上下接续的位置。回件比例适合时直接保存原件。画幅有偏差时，只有确认所裁位置属于预留背景，且保留全部设计内容及应衔接的边缘，才把原图实际坐标 `[左,上,右,下]` 存成单个 JSON 数组，用 `hd-save --export-crop FILE` 和同一原件一起登记。允许后补同一次回件的裁区。无安全裁区时照常保存原件，导出报告会列出该屏的实际阻碍，后续仅按用户明确请求修订。程序按有效画幅等比缩放和编码。任何需要新画面的区域都由生图完成。

普通 A+ 合并两屏有 `basic_band_target`。在高清回件上确认文字、产品关键结构、动作和标注均位于约 970:300 的横向安全裁区。用同一个 `--export-crop` 接收 JSON 对象 `{"basic_band":[左,上,右,下]}`；整屏也需要裁区时再加 `"panel":[左,上,右,下]`。普通详情只裁整屏时仍使用坐标数组。裁区对应当前原图实际坐标；缺安全裁区时先保存原件，后续可用同一次回件补登记。局部修图后双方重新核对修订图是否保住合并所需内容，并在修订回件登记新裁区。

## 正式交付

主图和详情各自按编号展示。整套默认嵌入 `hd-finish` 返回的实际 `panels[].image_path`，附 `original_image_path` 或原图目录入口，注明两种实际分辨率。仅有 AI 原件时交付 `original_image_path` 并说明平台图待处理原因。连续详情附 `full_page_path`，长图待处理原因用 `full_page_pending_reason`。普通 A+ 另外给 `upload_modules` 及上架顺序。两个安全信息带由程序上下合成同一个模块，原先的六屏独立设计图同时交付。按实际状态说明缺少的模块或裁区。

每次正式汇报在图片和状态后固定列出两项。先用「**成品图本地目录**」和独立代码行展示 `output_dir` 的完整绝对路径，再给 可点击入口，格式为 `[打开本次成品目录](实际输出目录)`，交付时替换为真实路径并渲染链接。二者指向同一个目录。宿主有已经证实可由用户点击后直接打开 Windows 文件资源管理器的受支持入口时，使用该入口。否则使用 Codex 支持的绝对路径链接，必要时括注「在 Codex 文件面板打开」。用户也可复制完整路径到文件资源管理器。路径含空格时用 Markdown 尖括号包住链接目标。由用户点击入口，交付时无需自动打开系统窗口。

用户指出单图问题后，进入 [内置产品修复](product-repair.md)。单张修复按原编号领取一次，保存后运行 `hd-finish --run RUN --only N`，直接展示该张。
