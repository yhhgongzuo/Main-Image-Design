import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { read, write, need, hash, imageIO, requireApproval, createHandoff } from './workflow.mjs';
import { exportProfile, dimensions, slotKind, basicModuleGroups } from './platform-export.mjs';
import { validateVisibleCopy, isChinese } from './copy-language.mjs';
import { userMessage } from './interaction.mjs';
import { isDomestic } from './market-profile.mjs';
import { planDetailLayout, productionPrompt, readingGeometry } from './detail-layout.mjs';
import { productAttachments } from './hd-panel.mjs';
import { composedPath, checkCopyRegions } from './local-edit.mjs';
import { boardScope, boardTask, boardResult, samplePatch } from './board-revision.mjs';
import { currentComposite } from './composite-revisions.mjs';
import { shotRule, shotText } from './creative-direction.mjs';

const file = (run, name) => path.join(run, name);
const load = (run, name) => read(file(run, name));
const exists = (run, name) => fs.existsSync(file(run, name));
const text = value => typeof value === 'string' && value.trim();
const revisionName = (n, kind) => 'detail-preview-' + n + '-' + kind + '.json';
const list = value => Array.isArray(value) && value.every(text) && new Set(value).size === value.length;
const ratioString = ratio => {
  // Preserve common exact ratios used by provider fields.
  for (let h=1; h<=1000; h++) {
    const w=Math.round(ratio*h);
    if (w>0 && Math.abs(w/h-ratio)<1e-8) return w+':'+h;
  }
  return Math.round(ratio*100000)+':100000';
};
const round = value => Number(value.toFixed(7));

function validateDetailPanel(panel, position, market, product, profile, layout, editorMarketingCopy) {
  need(panel?.index === position && ['buyer_question', 'new_answer', 'composition'].every(k => text(panel[k])) &&
    list(panel.topics) && panel.topics.length >= 1, '每个详情图位要有编号、买家疑问、新增答案、构图和主题');
  need(typeof panel.title === 'string' && typeof panel.subtitle === 'string' && list(panel.extra_copy) &&
    typeof panel.copy_zh === 'string' && (isChinese(market.locale) || text(panel.copy_zh)), '请填写完整上图文字和外语释义');
  validateVisibleCopy(panel, market.locale);
  const modernAplus = market.detail_contract === '3.26' && ['basic', 'premium'].includes(profile.aplus_type);
  const domestic = ['3.21', '3.26'].includes(market.detail_contract) && isDomestic(market) && !market.international;
  if (['3.21', '3.26'].includes(market.detail_contract))
    need(text(panel.scene_physics), '逐屏说明人物与用途、实际接触关系或静物支撑依据');
  if (domestic || (modernAplus && !editorMarketingCopy))
    need([panel.title, panel.subtitle, ...panel.extra_copy].some(text), '详情每屏填写经过确认的上图文案');
  need(list(panel.fact_ids) && panel.fact_ids.every(id => product.facts.some(f => f.id === id && f.source !== 'generic')),
    '详情产品事实须引用本次已确认的商品资料');
  need(list(panel.source_ids) && panel.source_ids.every(id => product.sources.some(s => s.id === id && s.membership === 'main_product')),
    '详情图附件需要来自对应商品');
  need(Array.isArray(panel.editor_copy) && panel.editor_copy.every(field => text(field?.label) && text(field?.value)) &&
    new Set(panel.editor_copy.map(field => field.label)).size === panel.editor_copy.length, 'editor_copy 需要按后台字段提供已确认文字，可为空数组');
  if (modernAplus && !editorMarketingCopy)
    need(panel.editor_copy.every(field => field.label === 'Alt text'), '默认文案直接上图。用户明确要求后台营销文字时才设置 editor_marketing_copy');
  let slot = profile.detail[position - 1];
  if (profile.upload_detail) {
    const groupIndex = basicModuleGroups(layout.basic_merge_after).findIndex(group => group[0] === position);
    if (groupIndex === -1) need(panel.editor_copy.length === 0, '合并模块的后台字段只登记在两屏中的前一屏');
    slot = profile.upload_detail[groupIndex];
  }
  if (slot?.module && profile.aplus_type === 'basic') {
    const limits = slot.label === 'Standard Header Image With Text' ? { Headline: 150, Subheadline: 150, Body: 6000, 'Alt text': 100 } :
      slot.label === 'Standard Single Image & Text' ? { Headline: 160, Body: 1000, 'Alt text': 100 } : null;
    const altOptional = modernAplus && slot.label === 'Standard Header Image With Text';
    if (limits) need(panel.editor_copy.every(({label, value}) => Object.hasOwn(limits, label) && Array.from(value).length <= limits[label]) &&
      (altOptional || panel.editor_copy.some(field => field.label === 'Alt text')),
      'Basic A+ 字段不匹配、超出字符限制或缺少该模块所需的 Alt text');
  }
  if (!isChinese(market.locale)) for (const field of panel.editor_copy)
    validateVisibleCopy({ title: field.value, subtitle: '', extra_copy: [] }, market.locale);
  return panel;
}

export function detailDesign(run, market, product, listing) {
  if (market.deliverable !== 'suite') return undefined;
  const profile = exportProfile(run, market), plan = load(run, 'detail-blueprint.json');
  const domesticPlan = ['3.21', '3.26'].includes(market.detail_contract) && isDomestic(market) && !market.international;
  const domesticContinuous = domesticPlan && plan.layout?.mode === 'continuous';
  if (market.detail_contract === '3.26' && domesticPlan && !profile.custom_detail && profile.detail.length === 6 && profile.detail.every(s => s.width < s.height && s.width === profile.detail[0].width))
    need(domesticContinuous, '国内同宽六屏竖图使用连续排版');
  const mergeAfter = plan.layout?.basic_merge_after;
  if (profile.upload_detail)
    need(Number.isInteger(mergeAfter) && mergeAfter >= 1 && mergeAfter <= 5, '普通 A+ 在 layout.basic_merge_after 指定要合并的相邻两屏的前一屏（1–5）');
  if (domesticPlan || profile.aplus_canvas_ratio)
    need(!plan.sections, '六屏详情按 panels 逐屏填写文案、画面和过渡，同主题可跨屏');
  // Keep the registered section behavior for other detail formats and existing runs.
  if (market.detail_contract && plan.sections) {
    need(plan.layout?.mode==='continuous' && !plan.panels && Array.isArray(plan.sections) && plan.sections.length,
      '连续故事用 sections，独立图位用 panels，二者选择其一');
    const order=plan.sections.flatMap(section=>section.slots || []);
    need(JSON.stringify(order)===JSON.stringify(profile.detail.map((_,i)=>i+1)), '故事段落须依次覆盖全部上传位');
    plan.panels=plan.sections.flatMap((section,i)=>{
      need(Array.isArray(section.slots) && section.slots.length && section.slots.every(Number.isInteger),'每个故事段要有承载它的上传位');
      return section.slots.map((index,j)=>({...section,index,story_index:i+1,continuation:j>0,
        ...(j>0 ? {title:'',subtitle:'',extra_copy:[],copy_zh:'延续同段画面，无新增文字',editor_copy:[]} : {})}));
    });
  }
  need(plan.copy_locale === market.locale && plan.panels?.length === profile.detail.length && list(plan.topics) && (market.detail_contract ? plan.topics.length > 0 : plan.topics.length === 6),
    '详情文案必须匹配当前语言、平台图位及本次主题');
  const editorMarketingCopy = plan.editor_marketing_copy === true;
  const panels = plan.panels.map((p, i) => validateDetailPanel(p, i + 1, market, product, profile, plan.layout, editorMarketingCopy));
  const used = new Set(panels.flatMap(p => p.topics));
  need(used.size === plan.topics.length && plan.topics.every(topic => used.has(topic)), '所有已列主题都要落实到已选图位');
  const layout = market.detail_contract ? planDetailLayout(plan, profile, listing, market.detail_contract, domesticContinuous) : undefined;
  return { profile, topics: plan.topics, panels, ...(editorMarketingCopy ? {editor_marketing_copy:true} : {}),
    ...(layout ? { layout: profile.upload_detail ? {...layout, basic_merge_after:mergeAfter} : layout } : {}) };
}

export function detailMarkdown(detail, locale) {
  const clean = value => String(value || '—').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
  const { profile, panels } = detail;
  const basicGroups = profile.upload_detail ? basicModuleGroups(detail.layout.basic_merge_after) : [];
  return [
    '### 上架尺寸',
    '适用位置 ' + profile.upload_entry + (profile.store_site ? ' · ' + profile.store_site : ''),
    '',
    '| 主图编号 | 上传位置 | 成品规格 | 规格状态 |',
    '|---|---|---|---|',
    ...profile.listing.map((slot, i) => '| ' + (i + 1) + ' | ' + clean(slot.label) + ' | ' + dimensions(slot) + ' | ' + slotKind(slot) + ' |'),
    '',
    '### 详情方案',
    '内容顺序 ' + detail.topics.join(' → '),
    ...(detail.layout ? ['排版依据 '+detail.layout.reason, detail.layout.columns
      ? '母版按列从上到下 ' + detail.layout.columns.map(column => column.map(n => String(n).padStart(2, '0')).join('→')).join('，') + '。长览按 01→06。'
      : '制作分组 '+JSON.stringify(detail.layout.groups), ...(detail.layout.sheet ? ['AI 小样母版 '+detail.layout.canvas_ratio+'，预计画幅适配量约 '+(100*detail.layout.expected_padding).toFixed(1)+'%'] : []), detail.layout.join || '', ...panels.filter(p=>!p.continuation).map(p => '详情 '+(p.slots?.join('–') || p.index)+' 对照主图 '+p.compared_listing.join('、')+'：'+p.listing_overlap+'。新增画面证据：'+p.visual_evidence+'。过渡：'+p.transition)] : []),
    '',
    ...basicGroups.map((screens, i) => '普通 A+ 模块 ' + (i + 1) + ' · 设计屏 ' + screens.join('＋') + ' · ' + dimensions(profile.upload_detail[i])),
    ...(basicGroups.length ? ['合并的两屏各以中部安全区作为一个横向信息带，按上下顺序装入同一个模块。', ''] : []),
    '| 详情图位 | 买家疑问与新增答案 | 全部上图文案 | 后台字段（如有） | ' + (isChinese(locale) ? '' : '中文释义 | ') + '画面 |',
    '|---|---|---|---|' + (isChinese(locale) ? '' : '---|') + '---|',
    ...panels.map((panel, i) => {
      const slot = profile.detail[i];
      const label = (slot.module ? '模块 ' + slot.module + ' · ' : '') + slot.label + ' · ' + dimensions(slot) + ' · ' + slotKind(slot);
      return '| ' + [i + 1 + ' · ' + label, panel.buyer_question + ' / ' + panel.new_answer,
        [panel.title, panel.subtitle, ...panel.extra_copy].filter(Boolean).join(' / '),
        panel.editor_copy.map(field => field.label + ' — ' + field.value).join(' / '),
        ...(isChinese(locale) ? [] : [panel.copy_zh]), [shotText(panel), panel.composition, panel.scene_physics].filter(Boolean).join(' / ')].map(clean).join(' | ') + ' |';
    }),
    '',
  ].join('\n');
}

function boardLayout(slots) {
  const ratios = slots.map(s => s.width / s.height);
  const rows = [];
  if (ratios[0] > 1.4 && ratios[1] < 1.2) rows.push([0]);
  const columns = ratios.every(ratio => ratio > 1.4) ? 3 : 2;
  for (let i = rows.length; i < slots.length; i += columns) {
    rows.push(Array.from({ length: Math.min(columns, slots.length - i) }, (_, n) => i + n));
  }
  const rowWidths = rows.map(row => row.reduce((sum, i) => sum + ratios[i], 0));
  const rowHeights = rowWidths.map(w => 1 / w);
  const boardHeight = rowHeights.reduce((sum, h) => sum + h, 0);
  let y = 0;
  const panels = rows.flatMap((row, r) => {
    let x = 0;
    const top = y;
    y += rowHeights[r] / boardHeight;
    return row.map(i => {
      const left = x;
      x += ratios[i] / rowWidths[r];
      return { index: i + 1, bounds: [left, top, x, y].map(round) };
    });
  });
  return { ratio: 1 / boardHeight, rows: rows.map(row => row.map(i => i + 1)), panels };
}

export function claimDetail(run, capability) {
  need(exists(run, 'generation-result.json'), '先保存本次主图合集');
  const approval = requireApproval(run), detail = approval.detail;
  need(detail && !exists(run, 'detail-preview-0-claim.json'), '先确认详情方案，或续接已有小样领取记录');
  const claim = detailTask(run,capability,approval,detail);
  write(file(run,revisionName(0,'claim')),claim);
  return claim;
}

function detailTask(run,capability,approval,detail,edit) {
  const market = load(run, 'inputs.json'), product = load(run, 'product-understanding.json'), style = load(run, 'style-analysis.json');
  const main = edit?.main || currentComposite(run);
  const listing = load(run,'six-image-blueprint.json').panels;
  const used = listing.map((p,i)=>shotText({...p,...main.panel_sources[i]})+' '+main.panel_sources[i].scene_physics);
  const original = createHandoff(run, { ...capability, max_reference_images: undefined });
  const selected = load(run, 'reference-selection.json').selected;
  const ids = [...new Set(detail.panels.flatMap(p => p.source_ids))];
  const references = ids.length ? productAttachments(run, market, product, ids, selected, original) :
    original.tool_arguments.referenced_image_paths.slice(0, 1);
  need(references.length <= (capability.max_reference_images ?? Infinity), '当前生图工具附件上限不足，请按真实上限重整对应的商品证据，保留主图回件');
  const layout = detail.layout || boardLayout(detail.profile.detail);
  const panelInstructions = detail.panels.map((panel, i) => {
    const { width, height, label } = detail.profile.detail[i];
    return JSON.stringify({ number: i + 1, upload_slot: label, aspect: width + ':' + height, ...(panel.story_index ? {story:panel.story_index,continuation:panel.continuation,flow:panel.continuation ? (layout.sheet ? '延续同段场景，用完整的下一格取景，无新海报标题' : '延续同段场景，无新海报标题') : '此处开始本段叙事'} : {}),
      shot:shotText(panel), composition: panel.composition, ...(panel.scene_physics ? {scene_physics:panel.scene_physics} : {}), ...(detail.layout ? {buyer_question:panel.buyer_question,new_answer:panel.new_answer,listing_overlap:panel.listing_overlap,visual_evidence:panel.visual_evidence,transition:panel.transition} : {}), image_copy: [panel.title, panel.subtitle, ...panel.extra_copy].filter(Boolean),
      product_evidence: panel.source_ids, facts: product.facts.filter(f => panel.fact_ids.includes(f.id)).map(f => f.statement) });
  });
  const prompt = [
    (layout.sheet ? '一次制作一张完整详情小样母版。站点和出图语言为 ' : detail.layout?.mode==='continuous' ? '制作一张连续手机详情页的长栏生产原稿。站点和出图语言为 ' : '制作一张按平台模块排版的商品详情合集。站点和出图语言为 ') + market.platform + ' · ' + market.locale + '。',
    ...(detail.layout ? [productionPrompt(layout)] : ['严格按从左到右、从上到下的分格排列，每个区域是独立完成的可上传插图。不得让产品、文字、光影或装饰跨格。边界规整并可识别。',
    '建议合板宽高比约 ' + layout.ratio.toFixed(2) + ':1。分行及归一化有效矩形 ' + JSON.stringify(layout) + '。确保各块自身比例正确，允许外部中性空白辅助适配工具画布。']),
    (!layout.sheet && detail.layout?.mode==='continuous' ? '每段只渲染 image_copy。编号和 aspect 是未来的上传位标记，栏内连续阅读，段与段之间不画横框。' : '每格只渲染 image_copy 的确切文字。')+'模块名、编号、参数名和后台文案都不画进插图。无字位置保留真实商品标识。',
    '本品参考顺序 ' + (ids.join('、') || '首个产品参考') + '。锁定商品身份 ' + JSON.stringify(product.identity_lock) + '。只按事实与图像证据展示可见结构。',
    shotRule, '主图已用镜头（只供避重，不上图）'+JSON.stringify(used)+'。详情换动作与取景并补充新证据，延续光影、字体与配色。',
    '整套风格 ' + (edit?.style || [style.creative_summary, ...style.transferable, ...(detail.layout ? [] : style.set_rules)].join('。')),
    edit?.request.design_guidance && edit.request.design_guidance!==edit.style ? edit.request.design_guidance : '',
    ...(['3.21', '3.26'].includes(market.detail_contract) && isDomestic(market) && !market.international ? [
      '国内详情逐屏执行已确认文案和场景。清楚区分主信息、说明、短标注和对照，用真实应用、细节窗口或信息条安排下半区。主题延续屏也需要独立的画面任务和已确认文字。按手机阅读大小保证字号，禁止临场补字。'
    ] : []),
    ...(layout.basic_merge_after ? [
      '普通 A+ 的 '+layout.basic_merge_after+' 和 '+(layout.basic_merge_after + 1)+' 最终还会共用一个上传模块。两屏仍保留完整 970:600 的独立设计；各屏全部文字、产品关键结构、动作与标注集中在本屏纵向中部 46% 的通栏安全区，上下为可去掉的衔接背景。两屏使用相近背景与对齐点，实际上传时把两个安全区从上到下合成同一张 970×600。'
    ] : []),
    ...panelInstructions,
    ...(edit?.style ? ['以本轮完整风格覆盖冲突的旧构图与装饰，保留各屏事实、文案和安全区。'] : []),
  ].join('\n');
  const task = edit ? boardTask(edit.sample,capability,references,prompt,edit.request) :
    {tool:capability.tool, capability, tool_arguments:{prompt,referenced_image_paths:references,transparent_background:false},
      reference_hashes:references.map(p=>hash(fs.readFileSync(p)))};
  return { approval_digest:approval.digest, layout, ...(detail.layout ? {canvas_ratio:ratioString(layout.ratio), detail_geometry:true} : {geometry_in_prompt:true}),
    task_role:'composite', ...task };
}

export function detailCurrent(run, approval) {
  if (load(run, 'inputs.json').deliverable !== 'suite') return undefined;
  approval ??= requireApproval(run);
  need(approval.detail, '缺少整套已确认的详情方案');
  const revisions = fs.readdirSync(run).filter(name => /^detail-preview-\d+-claim\.json$/.test(name))
    .map(name => Number(name.split('-')[2])).sort((a, b) => a - b);
  need(revisions.length, '两张小样齐备后再进入高清');
  let sample, panels = approval.detail.panels;
  const message_ids = [];
  for (const revision of revisions) {
    const claim = load(run, revisionName(revision, 'claim'));
    need(claim.approval_digest === approval.digest && (!revision || sample?.sha256 === claim.base_sha256), '详情小样版本不匹配');
    if (revision) message_ids.push(claim.user_request.message_id);
    if (!exists(run, revisionName(revision, 'result'))) {
      need(revision && exists(run, revisionName(revision, 'failure')), '详情小样未完成，请续接原调用');
      continue;
    }
    sample = load(run, revisionName(revision, 'result'));
    if (revision) panels = claim.panels;
  }
  need(sample && hash(fs.readFileSync(sample.image_path)) === sample.sha256, '详情小样变化或缺失');
  return { sample, panels, message_ids, latest_revision: revisions.at(-1), profile: approval.detail.profile,
    ...(approval.detail.layout ? {layout:approval.detail.layout} : {}),
    ...(approval.detail.editor_marketing_copy ? {editor_marketing_copy:true} : {}) };
}

export function saveDetail(run, image, layout, evidence, revision = 0) {
  need(!exists(run, 'hd-crops.json') && text(evidence), '须在高清前保存本次真实小样回件');
  const approval = requireApproval(run), claim = load(run, revisionName(revision, 'claim'));
  need(claim.approval_digest === approval.digest && !exists(run, revisionName(revision, 'failure')), '详情任务版本失效');
  const whole = revision && claim.regions?.length===0;
  if (claim.regions) image = boardResult(run,claim,image,'detail-r'+revision);
  else if (revision) need(path.resolve(image) === composedPath(claim.local_edit), '使用 patch-finish 保存完整回贴结果');
  const meta = imageIO({ action: 'inspect', files: [image] })[0];
  if (!revision) {
    need(!claim.reference_hashes.includes(meta.sha256) && claim.tool_arguments.referenced_image_paths.every((p, i) =>
      hash(fs.readFileSync(p)) === claim.reference_hashes[i]), '详情小样及参考必须对应本次真实调用');
  }
  const sheet = approval.detail.layout?.sheet === true;
  if (approval.detail.layout && !sheet && !revision) {
    return saveReadingProof(run, approval, claim, image, layout, evidence, meta);
  }
  let boxes = revision && !whole ? claim.boxes : layout?.boxes;
  if (sheet && (!revision || whole)) {
    need(layout?.content_checked === true, '先目视确认母版逐格完整、顺序正确且切线避开主体和文字');
    boxes ??= claim.layout.regions.map(({ bounds }) => bounds.map((v, i) => Math.round(v * (i % 2 ? meta.height : meta.width))));
  }
  if (!boxes) {
    const { width, height } = meta;
    need(Math.abs(width / height / claim.layout.ratio - 1) < 0.02, '回件比例与规划不同，按实际画面读取各格边界并提供 boxes');
    boxes = claim.layout.panels.map(({ bounds }) => bounds.map((value, i) => Math.round(value * (i % 2 ? height : width))));
  }
  need(Array.isArray(boxes) && boxes.length === approval.detail.panels.length, '每个图位需要一个有效裁片');
  for (const [i, box] of boxes.entries()) {
    need(Array.isArray(box) && box.length === 4 && box.every(Number.isInteger), '裁片使用四个像素坐标');
    const [l, t, r, b] = box;
    need(l >= 0 && t >= 0 && r <= meta.width && b <= meta.height && l < r && t < b, '裁片越界或为空');
    need(boxes.slice(0, i).every(([x, y, X, Y]) => r <= x || X <= l || b <= y || Y <= t), '裁片区域不得相互覆盖');
  }
  const columns = approval.detail.layout?.columns;
  if (columns && (!revision || whole)) {
    let previousRight = 0;
    for (const column of columns) {
      const [top, ...below] = column.map(index => boxes[index - 1]);
      need(top[0] >= previousRight && below.every((box, i) => box[0] === top[0] && box[2] === top[2] &&
        box[1] === boxes[column[i] - 1][3]), '按页面编号提供同列等宽且上下相接的矩形');
      previousRight = top[2];
    }
  }
  if (approval.detail.layout?.aplus_columns && (!revision || whole)) {
    const [left, top, middle] = boxes[0];
    const right = boxes[3][2], bottom = boxes[2][3];
    need(boxes.slice(0, 3).every((box, i) => box[2] === middle && boxes[i + 3][0] === middle &&
      box[1] === boxes[i + 3][1] && box[3] === boxes[i + 3][3]), 'A+ 母版须共用一条竖切线和两条横切线');
    need(Math.abs((right - left) / (bottom - top) / claim.layout.ratio - 1) <= 0.025,
      'A+ 母版有效内容画幅须符合计划的 ' + claim.layout.canvas_ratio);
  }
  const sourceBoxes = boxes;
  let boardSize;
  if (!revision && !sheet) {
    const longest = Math.min(4200, Math.max(meta.width, meta.height, 1800));
    const { ratio, panels } = claim.layout;
    boardSize = ratio >= 1 ? [longest, Math.round(longest / ratio)] : [Math.round(longest * ratio), longest];
    boxes = panels.map(({bounds}) => bounds.map((value, i) => Math.round(value * boardSize[i % 2])));
  }
  const market = load(run, 'inputs.json');
  const folder = path.join(market.workspace, 'outputs', market.skill, market.run_id);
  fs.mkdirSync(folder, { recursive: true });
  const dest = path.join(folder, 'detail-preview' + (revision ? '-r' + revision : '') + '.png');
  const resultPath = file(run, revisionName(revision, 'result'));
  if (fs.existsSync(resultPath)) {
    const prior = read(resultPath);
    need(prior.original_sha256 === meta.sha256 && hash(fs.readFileSync(prior.image_path)) === prior.sha256 &&
      JSON.stringify(prior.boxes) === JSON.stringify(boxes) && JSON.stringify(prior.source_boxes) === JSON.stringify(sourceBoxes), '详情小样已登记其他回件');
    return prior;
  }
  const pending = dest + '.' + randomUUID() + '.tmp';
  try {
    const prepared = revision || sheet ? imageIO({ action: 'save_png', source: image, destination: pending }) :
      imageIO({ action: 'detail_board', source: image, destination: pending, size: boardSize, source_boxes: sourceBoxes, target_boxes: boxes });
    try { fs.linkSync(pending, dest); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const saved = imageIO({ action: 'inspect', files: [dest] })[0];
    need(saved.pixel_sha256 === prepared.pixel_sha256, '同名详情小样已存在且画面不同');
    const readingPath = sheet && approval.detail.layout.mode === 'continuous' ?
      path.join(folder, 'detail-reading-preview' + (revision ? '-r'+revision : '') + '.png') : null;
    if (readingPath) {
      const stagedReading = readingPath+'.'+randomUUID()+'.tmp';
      try {
        // For a column sheet, keep the internal seam through resizing by stacking whole columns.
        const readingBoxes = columns ? columns.map(column => {
          const upper = column[0], lower = column.at(-1);
          const [left, top, right] = boxes[upper-1];
          return [left, top, right, boxes[lower-1][3]];
        }) : boxes;
        const proof = imageIO({action:'sheet_reading_preview',source:dest,boxes:readingBoxes,destination:stagedReading});
        try {fs.linkSync(stagedReading,readingPath);} catch (err) {
          if (err.code !== 'EEXIST' || hash(fs.readFileSync(readingPath)) !== proof.sha256) throw err;
        }
      } finally {fs.rmSync(stagedReading,{force:true});}
    }
    const mergeAfter = approval.detail.layout?.basic_merge_after;
    const modulePreviewPath = mergeAfter ? path.join(folder, 'basic-merged-module-preview' + (revision ? '-r'+revision : '') + '.png') : null;
    if (modulePreviewPath) {
      const slot = {...approval.detail.profile.upload_detail[0], format:'PNG', max_bytes:null};
      const staged = modulePreviewPath + '.' + randomUUID() + '.tmp';
      try {
        const proof = imageIO({action:'basic_module', sources:[dest, dest],
          boxes:boxes.slice(mergeAfter - 1, mergeAfter + 1), slot, destination:staged, proof:true});
        publishFile(staged, modulePreviewPath, proof.sha256);
      } finally {fs.rmSync(staged, {force:true});}
    }
    const result = { ...saved, revision, ...(claim.suite_request ? {suite_request:claim.suite_request} : {}), ...(claim.style_override ? {style_override:claim.style_override} : {}), image_path: dest, boxes, source_boxes: sourceBoxes, original_sha256: meta.sha256,
      host_evidence: evidence, ...(readingPath ? {reading_image_path:readingPath} : {}),
      ...(modulePreviewPath ? {module_preview_path:modulePreviewPath} : {}) };
    try { write(resultPath, result); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const recorded = read(resultPath);
    need(recorded.original_sha256 === meta.sha256 && JSON.stringify(recorded.boxes) === JSON.stringify(boxes), '详情小样已登记其他回件');
    return recorded;
  } finally { fs.rmSync(pending, { force: true }); }
}

function partClaimName(kind, index) {
  need(['region','panel'].includes(kind) && Number.isInteger(index) && index>=1, '无效详情分段');
  return 'detail-'+kind+'-'+index+'-claim.json';
}
export function claimDetailPart(run, kind, index) {
  const name = partClaimName(kind,index);
  const approved = requireApproval(run), parent = load(run, revisionName(0,'claim'));
  const detail = approved.detail;
  need(!exists(run,revisionName(0,'result')) && detail?.layout && parent.approval_digest===approved.digest, '只可续接当前尚未保存的详情小样');
  const group = kind==='region' ? detail.layout.regions[index-1] : null;
  const items = kind==='panel' && detail.panels[index-1] ? [index] : group?.items;
  need(!detail.layout.sheet, '新版详情须以完整 AI 母版审稿，旧版分段入口仅供恢复旧任务');
  need(items,'没有对应的分栏或图位');
  const slot = detail.profile.detail[index-1];
  const aspect = group?.aspect || slot.width/slot.height;
  const instructions = parent.tool_arguments.prompt.split('\n').filter(line => {
    if (line.startsWith('{"number":')) return items.includes(JSON.parse(line).number);
    return /^(每格只渲染|每段只渲染|同款产品参考|整套风格)/.test(line);
  });
  const task = {...parent, canvas_ratio:ratioString(aspect), detail_geometry:true,
    tool_arguments:{...parent.tool_arguments, prompt:[
      '仅生成一张独立成品区域，平台 '+detail.profile.market+'，宽高比 '+ratioString(aspect)+'。内容编号 '+items.join('、')+'，按纵向阅读顺序连续构图，不绘制编号、外框或额外留边。',
      '本段位于完整阅读序列中的 '+items.join('、')+'，衔接规划 '+(detail.layout.join || detail.layout.reason),
      ...instructions].join('\n')}};
  try { fs.writeFileSync(file(run,name),JSON.stringify(task),{flag:'wx'}); }
  catch(e) { if(e.code!=='EEXIST') throw e; const prior=load(run,name); need(prior.approval_digest===approved.digest,'分段任务版本已变化'); return prior; }
  return task;
}

export function saveDetailParts(run, spec, evidence) {
  const approved=requireApproval(run), claim=load(run,revisionName(0,'claim'));
  need(!exists(run,'hd-crops.json') && approved.detail?.layout && claim.approval_digest===approved.digest && text(evidence),'需要当前整套方案及真实分段回件');
  need(!approved.detail.layout.sheet, '新版详情保存整张 AI 母版');
  need(['region','panel'].includes(spec.kind) && Array.isArray(spec.parts),'请提供按阅读顺序排列的实际分段文件');
  const count=spec.kind==='panel' ? approved.detail.panels.length : approved.detail.layout.regions.length;
  need(spec.parts.length===count,'详情分段回件不全');
  const paths=spec.parts.map((part,i)=>{
    const partClaim=load(run,partClaimName(spec.kind,i+1));
    need(partClaim.approval_digest===approved.digest && partClaim.tool_arguments.referenced_image_paths.every((p,j)=>hash(fs.readFileSync(p))===partClaim.reference_hashes[j]),'分段来源或商品附件已变');
    need(typeof part.path==='string' && path.isAbsolute(part.path),'分段回件需要绝对路径');
    return part.path;
  });
  const metas=imageIO({action:'inspect',files:paths});
  need(metas.every(m=>!claim.reference_hashes.includes(m.sha256)) && new Set(metas.map(m=>m.sha256)).size===count,'分段回件重复或为原始附件');
  return saveReadingProof(run,approved,claim,null,spec,evidence,null,{paths,metas});
}

function saveReadingProof(run,approval,claim,image,measured,evidence,meta,parts=null) {
  const detail=approval.detail, slots=detail.profile.detail;
  let layout=detail.layout, paths, sourceBoxes, geometry, originalHash;
  if(parts) {
    paths=parts.paths;
    if(measured.kind==='panel') layout={...layout,regions:slots.map((slot,i)=>({items:[i+1],aspect:slot.width/slot.height}))};
    let width=0;
    const shifted=[];
    sourceBoxes=parts.metas.map((m,i)=>{
      const b=measured.parts[i].box || [0,0,m.width,m.height];
      need(Array.isArray(b) && b.length===4 && b[0]>=0 && b[1]>=0 && b[2]<=m.width && b[3]<=m.height,'分段内容区域越界');
      shifted.push([width+b[0],b[1],width+b[2],b[3]]); width+=m.width;
      return b;
    });
    geometry=readingGeometry(layout,slots,{width,height:Math.max(...parts.metas.map(m=>m.height))},{...measured,boxes:shifted},true);
    originalHash=hash(JSON.stringify(parts.metas.map(m=>m.sha256)));
  } else {
    geometry=readingGeometry(layout,slots,meta,measured);
    paths=layout.regions.map(()=>image);
    sourceBoxes=measured.boxes;
    originalHash=meta.sha256;
  }
  const market=load(run,'inputs.json'), folder=path.join(market.workspace,'outputs',market.skill,market.run_id);
  fs.mkdirSync(folder,{recursive:true});
  const dest=path.join(folder,'detail-preview.png'), temp=dest+'.'+randomUUID()+'.tmp';
  const record=revisionName(0,'result');
  const inputDigest=hash(JSON.stringify([approval.digest,originalHash,sourceBoxes,geometry]));
  if(exists(run,record)) {
    const prior=load(run,record);
    need(prior.input_digest===inputDigest && hash(fs.readFileSync(prior.image_path))===prior.sha256,'已保存另一版详情审稿图');
    return prior;
  }
  try {
    const rendered=imageIO({action:'reading_proof',sources:paths,source_boxes:sourceBoxes,target_boxes:geometry.destinations,
      size:[geometry.width,geometry.height],destination:temp});
    try {fs.linkSync(temp,dest);} catch(e){if(e.code!=='EEXIST' || hash(fs.readFileSync(dest))!==rendered.sha256) throw e;}
    const result={...rendered,revision:0,image_path:dest,boxes:geometry.segments,upload_boxes:geometry.upload_boxes,
      source_boxes:sourceBoxes,original_sha256:originalHash,host_evidence:evidence,input_digest:inputDigest};
    const tmpRecord=file(run,record)+'.'+randomUUID()+'.tmp';
    try {
      write(tmpRecord,result);
      try {fs.linkSync(tmpRecord,file(run,record));} catch(e){if(e.code!=='EEXIST')throw e;}
      const saved=load(run,record); need(saved.input_digest===inputDigest,'并发保存了另一版详情'); return saved;
    } finally {fs.rmSync(tmpRecord,{force:true});}
  } finally {fs.rmSync(temp,{force:true});}
}

export function detailNative(run, response, revision = 0) {
  const match = typeof response?.image_url === 'string' && response.image_url.match(/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=\r\n]+)$/);
  need(match, '请使用原生图片路径或实际 data URL');
  const native = file(run, revision ? 'detail-preview-r'+revision+'-native.bin' : 'detail-preview-native.bin'), bytes = Buffer.from(match[1], 'base64');
  try { fs.writeFileSync(native, bytes, { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST' || !fs.readFileSync(native).equals(bytes)) throw error;
  }
  return native;
}

export function reviseDetail(run, request, capability) {
  need(!exists(run, 'hd-crops.json') && userMessage(request.user_request), '需要本轮用户点名修改且高清尚未开始');
  const approval = requireApproval(run), current = detailCurrent(run, approval);
  need(!current.message_ids.includes(request.user_request.message_id) && request.user_request.message_id !== approval.user_response.message_id,
    '需要新的真实小样修改请求');
  const market = load(run, 'inputs.json'), product = load(run, 'product-understanding.json');
  const panels = current.panels.map((panel, i) => {
    const patch = request.changed_panels?.find(p => p.index === i + 1);
    return patch ? validateDetailPanel({ ...panel, ...patch }, i + 1, market, product, current.profile, current.layout, current.editor_marketing_copy) : panel;
  });
  const regions = boardScope(request,current.sample);
  if (regions.length) {
    need((request.changed_panels || []).every(p=>regions.some(r=>r.panel===p.index)), '变更的详情屏必须有对应选区');
    for (const panel of panels) checkCopyRegions(current.panels[panel.index-1],panel,regions.filter(r=>r.panel===panel.index));
  }
  const revision = current.latest_revision + 1;
  const changeStyle = !regions.length && request.style_change === true;
  if (changeStyle) need(text(request.design_guidance),'详情换风格需完整新风格说明');
  const main = currentComposite(run);
  const suiteRequest = main.result.suite_request;
  const paired = suiteRequest && suiteRequest !== current.sample.suite_request;
  if (paired) need(!regions.length && (!request.design_guidance || !main.style_override || request.design_guidance===main.style_override),
    '整套修订须提交完整详情母版并使用已选主图的新风格说明');
  const previousStyle = current.sample.style_override || '';
  const style = (paired && main.style_override) || (changeStyle ? request.design_guidance : previousStyle);
  let task;
  if (regions.length) {
    const original = createHandoff(run, { ...capability, max_reference_images: undefined });
    task = {approval_digest:approval.digest, ...samplePatch(run,current.sample,regions,capability,original,request)};
  } else {
    task = detailTask(run,capability,approval,{...current,panels},{sample:current.sample,request,style,main});
  }
  const claim = { ...task, revision, suite_request:suiteRequest || current.sample.suite_request, boxes:current.sample.boxes, panels, user_request:request.user_request, style_override:style };
  write(file(run, revisionName(revision, 'claim')), claim);
  return claim;
}

export function failDetail(run, revision, failure) {
  need(Number.isInteger(revision) && revision > 0 && exists(run, revisionName(revision, 'claim')) &&
    !exists(run, revisionName(revision, 'result')) && failure.definitive === true && text(failure.reason),
  '仅关闭有明确失败证据的未完成详情修订');
  write(file(run, revisionName(revision, 'failure')), failure);
  return failure;
}

export function detailExportBox(image, slot, crop = [0, 0, image.width, image.height]) {
  need(Array.isArray(crop) && crop.length === 4 && crop.every(Number.isInteger), '详情裁区应为四个整数坐标');
  const [left, top, right, bottom] = crop;
  const width = right - left, height = bottom - top;
  need(left >= 0 && top >= 0 && right <= image.width && bottom <= image.height && width > 0 && height > 0, '详情裁区超出原图');
  const cross = Math.abs(width * slot.height - height * slot.width);
  need(cross <= Math.max(slot.width, slot.height), '详情原图画幅不匹配，需确认完整内容所在的安全裁区');
  return crop;
}

function publishFile(staged, destination, expectedHash) {
  try { fs.linkSync(staged, destination); }
  catch (error) {
    if (error.code !== 'EEXIST' || hash(fs.readFileSync(destination)) !== expectedHash) throw error;
  }
}

function publishOriginal(entry, folder, group, label) {
  const directory = path.join(folder, 'AI 高清原图', group);
  const suffix = entry.attempt > 1 ? '-r' + entry.attempt : '';
  const destination = path.join(directory, label.replace(' ', '') + suffix + path.extname(entry.result.path));
  const staged = destination + '.' + randomUUID() + '.tmp';
  fs.mkdirSync(directory, { recursive: true });
  try {
    fs.copyFileSync(entry.result.path, staged, fs.constants.COPYFILE_EXCL);
    need(hash(fs.readFileSync(staged)) === entry.result.sha256, '高清原件复制后校验不一致');
    publishFile(staged, destination, entry.result.sha256);
    return destination;
  } finally { fs.rmSync(staged, { force: true }); }
}

function assembleDetailUploads(entries, folder, slots, generated = false) {
  const segments = entries.filter(entry => entry.index > 6);
  if (!segments.length) return null;
  if (segments.length !== slots.length || segments.some(entry => generated ? !entry.image_path : !entry.result))
    return {reason:'待全部详情屏导出后拼接完整长图'};
  const version = segments.some(entry => entry.attempt > 1)
    ? '-'+hash(JSON.stringify(segments.map(entry => entry.result.sha256))).slice(0,12) : '';
  const page = path.join(folder, '完整详情长页'+version+'.png');
  const staged = page+'.'+randomUUID()+'.tmp';
  const width = slots[0].width, height = slots.reduce((total,slot)=>total+slot.height,0);
  try {
    const sources = segments.map(entry => generated ? entry.image_path : entry.result.path);
    const rendered = imageIO({ action: 'join_detail', sources, size: [width,height], destination: staged });
    publishFile(staged, page, rendered.sha256);
  } finally {fs.rmSync(staged,{force:true});}
  let top=0;
  const boxes=slots.map(slot=>{const y=top;top+=slot.height;return [0,y,width,top];});
  return {page,boxes,version};
}

function publishBasicModules(published, folder, suite) {
  const directory = path.join(folder, '平台上传图', '普通 A+ 模块');
  fs.mkdirSync(directory, { recursive:true });
  return basicModuleGroups(suite.layout.basic_merge_after).map((screens, i) => {
    const slot = suite.profile.upload_detail[i];
    const current = {module:slot.module, screens, target:dimensions(slot), specification:slotKind(slot)};
    const parts = screens.map(n => published.find(entry => entry.index === n + 6));
    if (parts.some(entry => !entry?.image_path)) return {...current, reason:'所需设计屏尚未导出'};
    const merged = screens.length === 2;
    if (merged && parts.some(entry => !entry.basic_band)) return {...current, reason:'合并屏缺少已确认的安全裁区'};
    const suffix = parts.some(entry => entry.attempt > 1) ?
      '-'+hash(JSON.stringify(parts.map(entry => entry.result.sha256))).slice(0, 12) : '';
    const destination = path.join(directory, '模块'+String(slot.module).padStart(2, '0')+'_970x600'+suffix+'.jpg');
    const staged = destination + '.' + randomUUID() + '.tmp';
    try {
      if (merged) {
        const rendered = imageIO({action:'basic_module', sources:parts.map(entry => entry.result.path),
          boxes:parts.map(entry => entry.basic_band), slot, destination:staged});
        publishFile(staged, destination, rendered.sha256);
      } else {
        publishFile(parts[0].image_path, destination, hash(fs.readFileSync(parts[0].image_path)));
      }
      return {...current, image_path:destination, width:slot.width, height:slot.height, upload_ready:current.specification === '对应上传位'};
    } catch (error) {
      return {...current, reason:error.message};
    } finally {fs.rmSync(staged, {force:true});}
  });
}

export function publishSuite(entries, folder, suite, blueprint, requested, generated = false) {
  const { listing, detail } = suite.profile;
  const continuous = suite.layout?.mode === 'continuous';
  let assembled;
  if (continuous && !generated) {
    try {assembled=assembleDetailUploads(entries,folder,detail);}
    catch(e){assembled={reason:e.message};}
  }
  const published = entries.map(entry => {
    const isDetail = entry.index > 6, number = isDetail ? entry.index - 6 : entry.index;
    const slot = (isDetail ? detail : listing)[number - 1];
    const label = (isDetail ? '详情 ' : '主图 ') + String(number).padStart(2, '0');
    const status = slotKind(slot);
    const group = isDetail ? (suite.profile.aplus_type && suite.profile.aplus_type !== 'none' ? 'A+ 模块' : '详情页') : '主图';
    const current = { ...entry, label, slot: slot.label, module: slot.module, target: dimensions(slot), specification: status };
    if (!entry.result) return current;
    if (isDetail && assembled?.reason) return {...current,status:'awaiting_full_page',reason:assembled.reason};
    if (generated) {
      try { current.original_image_path = publishOriginal(entry, folder, group, label); }
      catch (error) { return { ...current, status: 'original_copy_failed', reason: error.message }; }
    }
    const uploadRoot = generated ? path.join(folder, '平台上传图') : folder;
    const directory = isDetail && suite.profile.upload_detail ? path.join(folder, '普通 A+ 六屏设计图') :
      status === '对应上传位' ? path.join(uploadRoot, group) : path.join(uploadRoot, status, group);
    fs.mkdirSync(directory, { recursive: true });
    const suffix = isDetail && assembled ? assembled.version : entry.attempt > 1 ? '-r' + entry.attempt : '';
    const name = label.replace(' ', '') + '_' + slot.width + 'x' + slot.height + suffix;
    const dest = path.join(directory, name + (slot.format === 'JPEG' ? '.jpg' : '.png'));
    const staged = dest + '.' + randomUUID() + '.tmp';
    const white = !isDetail && blueprint.panels[number - 1]?.product_only === true;
    try {
      const crop = entry.generated_detail ? detailExportBox(entry.result, slot, entry.export_crop)
        : isDetail && assembled ? assembled.boxes[number - 1] : undefined;
      const result = imageIO({
        action: 'export_listing', source: isDetail && assembled ? assembled.page : entry.result.path,
        crop, strict_crop: entry.generated_detail === true, slot, white, destination: staged
      });
      need(result.width === slot.width && result.height === slot.height && result.format === slot.format &&
        (slot.max_bytes == null || result.bytes <= slot.max_bytes), '导出文件没有通过尺寸、格式或字节数校验');
      publishFile(staged, dest, result.sha256);
      return { ...current, image_path: dest, width: result.width, height: result.height, format: result.format, bytes: result.bytes,
        upload_ready: status === '对应上传位', original_size: [entry.result.width, entry.result.height] };
    } catch (error) {
      return { ...current, status: 'export_failed', reason: error.message, original_size: [entry.result.width, entry.result.height] };
    } finally { fs.rmSync(staged, { force: true }); }
  });
  if (generated && continuous && (!requested || published.some(entry => entry.index > 6))) {
    try { assembled = assembleDetailUploads(published, path.join(folder, '平台上传图'), detail, true); }
    catch (error) { assembled = { reason: error.message }; }
  }
  const basicModules = suite.profile.upload_detail && published.some(entry => entry.index > 6) ? publishBasicModules(published, folder, suite) : [];
  const pendingModules = basicModules.filter(module => !module.image_path);
  const guide = path.join(folder, '上架顺序和文案.txt');
  if (!requested) {
    const lines = [
      '上传位置 ' + suite.profile.upload_entry + (suite.profile.store_site ? ' · ' + suite.profile.store_site : ''),
      ...(assembled?.page ? ['完整详情长页 ' + path.relative(folder, assembled.page)] : []),
      ...(assembled?.reason ? ['完整详情长页待处理 ' + assembled.reason] : []),
      '',
      ...published.map(entry => entry.label + ' | ' + entry.slot + ' | ' + entry.target + ' | ' +
        (entry.image_path ? entry.specification + ' | ' + path.relative(folder, entry.image_path) : entry.status + ' | ' + (entry.reason || '等待回件')) +
        (entry.original_image_path ? ' | AI 原件 ' + path.relative(folder, entry.original_image_path) : '')),
      '',
      ...basicModules.map(module => '普通 A+ 模块 ' + module.module + ' | 设计屏 ' + module.screens.join('＋') + ' | ' +
        (module.image_path ? path.relative(folder, module.image_path) : '待处理 ' + module.reason)),
      ...(basicModules.length ? [''] : []),
      ...(suite.profile.upload_detail ? basicModules.map(module => ({panel:suite.panels[module.screens[0] - 1], slot:suite.profile.upload_detail[module.module - 1]})) :
        suite.panels.map((panel, i) => ({panel, slot:detail[i]}))).flatMap(({panel, slot}, i) => {
        if (!panel.editor_copy.length) return [];
        const heading = slot.module ? 'A+ 模块 ' + slot.module + ' · ' + slot.label : '详情 ' + (i + 1) + ' · ' + slot.label;
        return [heading, ...panel.editor_copy.map(field => field.label + '\n' + field.value), ''];
      }),
    ];
    const staged = guide + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(staged, lines.join('\n'), 'utf8');
      fs.renameSync(staged, guide);
    } finally { fs.rmSync(staged, { force: true }); }
  }
  const done = published.filter(entry => entry.image_path);
  const remaining = published.filter(entry => !entry.image_path);
  const complete = !remaining.length && !pendingModules.length && !requested && !(continuous && assembled?.reason);
  const verified = done.filter(entry => entry.upload_ready).length + basicModules.filter(module => module.upload_ready).length;
  return { status: complete ? 'complete' : 'partial', panels: published, output_dir: folder, ...(assembled?.page ? {full_page_path:assembled.page} : {}), ...(!requested ? { upload_guide: guide } : {}),
    ...(assembled?.reason ? { full_page_pending_reason: assembled.reason } : {}),
    ...(basicModules.length ? {upload_modules:basicModules} : {}),
    dimensions_match_target: !remaining.length && !pendingModules.length, upload_verified_slots: verified,
    message: '已导出 ' + done.length + ' 张主图及详情图，' +
      (basicModules.length ? '另有 ' + (basicModules.length - pendingModules.length) + ' 张普通 A+ 模块上传图。' : '') +
      '共 ' + verified + ' 张有对应上传规格。' +
      (pendingModules.length ? '待处理模块 ' + pendingModules.map(module => module.module + '（' + module.reason + '）').join('、') + '。' : '') +
      (assembled?.reason ? '完整详情长页待处理：' + assembled.reason + '。' : '') +
      (remaining.length ? '未完成 ' + remaining.map(entry => entry.label + '（' + (entry.reason || entry.status) + '）').join('、') + '。' : ''),
  };
}
