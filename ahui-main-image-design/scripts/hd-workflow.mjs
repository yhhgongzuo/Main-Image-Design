import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { read, write, need, hash, imageIO, createHandoff } from './workflow.mjs';
import { currentComposite, copyRecord } from './composite-revisions.mjs';
import { normalizeLocale, requireCopyConfirmation } from './copy-language.mjs';
import { userMessage } from './interaction.mjs';
import { patchPlan, composedPath, checkCopyRegions } from './local-edit.mjs';
import { validateCapability } from './host-adapter.mjs';
import { panelPlan } from './hd-panel.mjs';
import { detailCurrent, publishSuite, detailExportBox } from './detail-workflow.mjs';

import { isDomestic, noCopyPanels, whitePanels } from './market-profile.mjs';

const file = (run, name) => path.join(run, name);
const load = (run, name) => read(file(run, name));
const exists = (run, name) => fs.existsSync(file(run, name));
const text = value => typeof value === 'string' && value.trim().length > 0;
const atom = (run, name, value) => {
  const dest = file(run, name), tmp = `${dest}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  fs.renameSync(tmp, dest);
};
// Readers in another chat must see either the entire receipt or no receipt.
export function writeHDOnce(dest, value) {
  const tmp = dest + '.' + randomUUID() + '.tmp';
  try {
    write(tmp, value);
    fs.linkSync(tmp, dest);
  } finally { fs.rmSync(tmp, {force:true}); }
}
const key = (index, attempt, suffix) => `hd-${index}-${attempt}-${suffix}.json`;
const panelIndex = index => need(Number.isInteger(index) && index >= 1 && index <= 20, 'Panel index must be 1..20');
const attemptNumber = attempt => need(Number.isInteger(attempt) && attempt >= 1, 'Invalid submission number');
const latestAttempt = (run, index) => Math.max(0, ...fs.readdirSync(run).filter(n => new RegExp(`^hd-${index}-\\d+-claim\\.json$`).test(n)).map(n => Number(n.split('-')[2])));
const sourceNames = ['inputs.json','product-understanding.json','style-analysis.json','six-image-blueprint.json','interaction.json','composite-plan.json'];

const hdOptions = [
  '**1｜多窗口批量并行制作（推荐）**\n5 小时剩余 ≥5% 且周剩余 ≥2% 时，一次并发提交全部待制作图片，每图一个制作聊天，使用 GPT-6.2 Sol 轻度思考。任一项低于阈值且均未耗尽时，只在当前窗口逐张生成，不开新窗口、不并发。平台明确限制并发时按其上限派发，额度归零、平台拒绝或无法查询时暂停。',
  '**2｜当前窗口逐张制作**\n沿用当前模型，逐张生成并保存。有余量就逐张提交，额度归零或平台拒绝时暂停。两种方式都保留进度，可续做。',
];
const hdInvitation = [
  '**小样满意了？请回复数字 1 或 2，选择高清制作方式。**',
  ...hdOptions,
  '两种方式都是每张生成一次，共 6 次。实际额度以账户记录为准。',
].join('\n\n');
function dispatchFromReply(response) {
  const choice = response?.message?.trim();
  need(choice === '1' || choice === '2', '请回复 1（多窗口并行）或 2（当前窗口逐张）。');
  return choice === '1' ? 'windows' : 'sequential';
}
function hasHDClaims(run) {
  return exists(run, 'hd-batch-claim.json') || fs.readdirSync(run).some(n => /^hd-\d+-\d+-claim\.json$/.test(n));
}
export const SAMPLE_MESSAGE = '已按你的要求调整小样。**想再改局部，直接说编号和位置。**\n\n' + hdInvitation;
function sampleMessage(composite) {
  if (composite.history.length) return SAMPLE_MESSAGE;
  return '这是六宫格小样。请先看 **整体风格、排版和内容**。想调整风格可以发参考图，想改局部可以说编号和位置。\n\n' + hdInvitation;
}
export const DELIVERY_MESSAGE = '六张独立高清图已生成。**哪张需要调整，直接告诉我编号和想改的地方**，也可以发回指定版本。';

function source(run) {
  const current = currentComposite(run);
  const detail = detailCurrent(run);
  if (current.result.suite_request) need(detail?.sample.suite_request === current.result.suite_request,
    '本次整套修订尚缺配套详情，请先保存新版详情，再展示高清选项');
  return { ...current, detail, digest: hash(JSON.stringify({ composite: current.digest, sources: sourceNames.map(name => load(run, name)), ...(detail ? { detail } : {}) })) };
}
function approved(run) {
  const state = load(run, 'hd-approval.json');
  need(state.run_id === load(run, 'inputs.json').run_id && state.status === 'approved' && userMessage(state.response), 'HD approval required for this run');
  need(state.source_digest === source(run).digest, 'HD source changed; approval invalidated');
  need(state.digest === hash(JSON.stringify({ source: state.source_digest, panels: state.panels })), 'HD plan changed; approval invalidated');
  need(state.response.digest === state.digest && state.response.version === state.version, 'HD approval version mismatch');
  // Already claimed legacy work must remain resumable without submitting it again.
  if (state.choice_prompt === 1 || !hasHDClaims(run))
    need(state.choice_prompt === 1 && dispatchFromReply(state.response) === state.dispatch, 'Show the current HD choice prompt and wait for 1 or 2');
  return state;
}
export function previewHD(run) {
  need(!hasHDClaims(run), 'HD production already started');
  const src = source(run), panels = src.panels;
  const old = exists(run, 'hd-approval.json') ? load(run, 'hd-approval.json') : null;
  const digest = hash(JSON.stringify({ source: src.digest, panels }));
  const state = old?.digest === digest && old.quota_policy === 1 ? old : { run_id: load(run, 'inputs.json').run_id, choice_prompt: 1, quota_policy: 1, version: (old?.version || 0) + 1,
    digest, source_digest: src.digest, composite_sha256: src.result.sha256, status: 'awaiting_approval', panels };
  atom(run, 'hd-approval.json', state);
  // Keep approved copy internal. The host displays only image_path and preview.
  const preview = src.detail ? [
    src.detail?.layout?.columns
      ? '请先看主图小样和详情长览，再看详情母版。长览按 01–06 阅读，留意上下屏是否接得自然。想改局部，直接说主图或详情的编号和位置。'
      : '请查看主图小样和详情母版的整体风格、排版和内容。想改局部，直接说主图或详情的编号和位置。',
    ...(src.detail.sample.module_preview_path ? ['请一起看普通 A+ 合并模块小样，确认两段内容和手机字号。'] : []),
    '**小样满意后，单独回复 1 或 2。**',
    ...hdOptions,
    '本套共有 ' + (6 + src.detail.panels.length) + ' 张高清制作图。',
  ].join('\n\n') : sampleMessage(src);
  return { version: state.version, digest: state.digest, status: state.status, image_path: src.result.image_path, revision: src.revision,
    ...(src.detail ? { detail_image_path: src.detail.sample.image_path, detail_revision: src.detail.sample.revision,
      ...(src.detail.sample.reading_image_path ? {detail_reading_image_path:src.detail.sample.reading_image_path} : {}),
      ...(src.detail.sample.module_preview_path ? {detail_module_preview_path:src.detail.sample.module_preview_path} : {}) } : {}), candidates: src.candidates, preview };
}
export function approveHD(run, response) {
  const state = load(run, 'hd-approval.json');
  need(!hasHDClaims(run), 'HD production already started');
  need(state.choice_prompt === 1 && state.quota_policy === 1, 'Display hd-preview with both choices before approval');
  need(userMessage(response) && response.intent === 'approve_hd' && response.overall_approved === true && response.pending_changes === false, 'Explicit approval of overall direction required');
  const dispatch = dispatchFromReply(response);
  if (exists(run, 'composite-selection.json'))
    need(response.message_id !== load(run, 'composite-selection.json').user_request?.message_id, 'Use a new reply after showing the selected sample and both HD choices');
  need(response.message_id !== load(run, 'design-approval.json').user_response.message_id, 'Need a new user response after the composite');
  const src = source(run);
  need(!src.history.some(item => item.user_request?.message_id === response.message_id) &&
    !src.detail?.message_ids.includes(response.message_id), 'Need a new user response after the revised composite');
  need(response.version === state.version && response.digest === state.digest && state.source_digest === src.digest, 'HD approval does not match displayed version');
  need(state.digest === hash(JSON.stringify({ source: state.source_digest, panels: state.panels })), 'HD plan changed');
  const next = { ...state, status: 'approved', dispatch, response };
  atom(run, 'hd-approval.json', next); return next;
}
export function splitHD(run) {
  const state = approved(run), src = source(run);
  if (exists(run, 'hd-crops.json')) {
    const crops = load(run, 'hd-crops.json');
    need(crops.approval_digest === state.digest && crops.composite_sha256 === src.result.sha256, 'Existing crops belong to a different sample');
    return crops;
  }
  const dir = file(run, 'hd-crops'); fs.mkdirSync(dir, { recursive: true });
  const destinations = Array.from({ length: 6 }, (_, i) => path.join(dir, `${i + 1}.png`));
  for (const dest of destinations) if (fs.existsSync(dest)) fs.unlinkSync(dest);
  // Geometry only; no AI visual review or automatic composite repair.
  const info = imageIO({ action: 'split', source: src.result.image_path, destinations });
  const panels = info.map((meta, i) => ({ index: i + 1, path: destinations[i], ...meta }));
  if (src.detail) {
    const { boxes, image_path } = src.detail.sample;
    const detailPaths = boxes.map((_, i) => path.join(dir, (i + 7) + '.png'));
    for (const dest of detailPaths) if (fs.existsSync(dest)) fs.unlinkSync(dest);
    const continuous = src.detail.layout?.mode === 'continuous' && !src.detail.layout.sheet;
    const fullHeight = src.detail.sample.height;
    const padded = continuous ? boxes.map(([l,t,r,b])=>[l,Math.max(0,t-12),r,Math.min(fullHeight,b+12)]) : boxes;
    const images = imageIO({ action: 'crop_boxes', source: image_path, boxes:padded, destinations: detailPaths });
    const targetHeight = src.detail.profile.detail.reduce((total,slot)=>total+slot.height,0);
    images.forEach((meta,i)=>{
      const [l,t,r,b]=boxes[i], slot=src.detail.profile.detail[i];
      const size=[slot.width,continuous ? Math.round(b/fullHeight*targetHeight)-Math.round(t/fullHeight*targetHeight) : slot.height];
      const core=[l-padded[i][0],t-padded[i][1],r-padded[i][0],b-padded[i][1]];
      panels.push({index:i+7,path:detailPaths[i],...meta,...(src.detail.layout ? {size,core} : {})});
    });
  }
  const crops = { approval_digest: state.digest, composite_sha256: src.result.sha256, panels };
  write(file(run, 'hd-crops.json'), crops); return crops;
}
function prepareDetailHD(run, state, crop, capability, request) {
  validateCapability(capability);
  const index = crop.index, number = index - 6, previous = latestAttempt(run, index);
  const detail = detailCurrent(run), panel = detail.panels[number - 1], target = detail.profile.detail[number - 1];
  const market = load(run, 'inputs.json');
  need(hash(fs.readFileSync(crop.path)) === crop.sha256, '详情裁片变化');
  const label = '详情 ' + String(number).padStart(2, '0') + ' · ' + target.label;
  const copy = { index, title: panel.title, subtitle: panel.subtitle, extra_copy: panel.extra_copy, copy_zh: panel.copy_zh, repair_note: panel.repair_note };
  const mergeAfter = detail.layout?.basic_merge_after;
  const basicBandTarget = mergeAfter && [mergeAfter, mergeAfter + 1].includes(number) ?
    {width:target.width, height:target.height / 2} : undefined;
  const shared = { index, attempt: previous + 1, panel_label: label, locale: market.locale, target,
    ...(basicBandTarget ? {basic_band_target:basicBandTarget} : {}),
    approval_digest: state.digest, capability, tool: capability.tool };
  if (request) {
    need(previous > 0 && userMessage(request.user_request) && exists(run, key(index, previous, 'result')),
      '请先取得对应成品，再按用户请求局部修订');
    need(request.user_request.message_id !== state.response.message_id && request.user_request.message_id !== load(run, 'design-approval.json').user_response.message_id,
      '需要新的真实修改回复');
    for (let n = 1; n <= previous; n++) need(load(run, key(index, n, 'claim')).user_request?.message_id !== request.user_request.message_id, '同一修改已领取');
    const basis = load(run, key(index, previous, 'result'));
    const priorClaim = load(run, key(index, previous, 'claim'));
    const prior = priorClaim.copy;
    const exportCropName = key(index, previous, 'export-crop');
    const priorExport = exists(run, exportCropName) ? load(run, exportCropName) : null;
    need(!priorExport || priorExport.sha256 === basis.sha256, '详情导出裁区与修图底图不一致');
    need(hash(fs.readFileSync(basis.path)) === basis.sha256 && (request.locale == null || request.locale === market.locale) && !request.panels,
      '底图已变更或改语言需重新规划整套');
    Object.assign(copy, prior);
    if (request.copy) {
      need(text(request.fact_review), '文字修改须复核商品事实');
      Object.assign(copy, copyRecord(request.copy, index, market.locale, []));
      checkCopyRegions(prior, copy, request.regions);
    }
    const original = createHandoff(run, { ...capability, max_reference_images: undefined });
    const local_edit = patchPlan(run, {base:basis.path, regions:request.regions, capability, index, original, request:request.user_request});
    return { ...shared, copy, local_edit, user_request: request.user_request, hd_plan: { mode: 'local_patch' },
      basis_sha256: basis.sha256, delivery_mode: 'composed_patch', status: 'awaiting_region_edits',
      ...(priorClaim.generated_detail ? {generated_detail: true, export_crop: priorExport?.box} : {}) };
  }
  need(!previous, '既有详情任务请续接原调用');
  need(path.resolve(crop.path) === path.resolve(run,'hd-crops',index+'.png'), '详情裁片编号不匹配');
  const references = [crop.path];
  const [left, top, right, bottom] = crop.core || [0, 0, crop.width, crop.height];
  const coreWidth = right - left, coreHeight = bottom - top;
  const targetRatio = target.width / target.height;
  const sourceRatio = coreWidth / coreHeight;
  const extraWidth = Math.max(0, Math.round(target.width - target.height * sourceRatio));
  const extraHeight = Math.max(0, Math.round(target.height - target.width / sourceRatio));
  const extension = extraWidth > 1
    ? '按平台像素等效，左右合计约需补 ' + extraWidth + ' 像素，优先两侧均分。'
    : extraHeight > 1
      ? '按平台像素等效，上下合计约需补 ' + extraHeight + ' 像素。保留已有过渡，按内容在上下背景分配。'
      : '现有内容比例已接近目标，保留其构图比例和边缘走向。';
  const prompt = [
    '只对附件1这一屏已确认裁片做高清增强，输出最高可用原生清晰度。附件1是唯一画面依据。保持商品外轮廓、部件数量与连接、比例、透视、印花、标识、人物身份姿势、接触点、遮挡、图文位置及标注指向。仅增强已有边缘、可辨字形和材质。禁止换品、重构、补画被遮挡结构、猜测刻字或改变动作。保真优先于锐度。',
    copy.repair_note ? '仅保留裁片中可见的修复结果，冲突时以图为准。'+copy.repair_note : '',
    crop.width !== coreWidth || crop.height !== coreHeight
      ? '附件 1 的确认区坐标为 ' + JSON.stringify([left, top, right, bottom]) + '，外围像素仅供判断过渡。'
      : '',
    '目标成品画幅（宽:高） ' + target.width + ':' + target.height + '。' + extension,
    '整个原画面等比保留，不重新排版或挪动主体。仅在画幅不足的外围延续原有背景、透视和光影，工具多余画幅只留背景。保留上下边缘过渡，不新增分割线、商品、手或文字。',
    basicBandTarget ? '保持已确认的中部安全区位置和内容，不为适配重新排版。' : '',
    '图内准确文案 ' + JSON.stringify([copy.title, copy.subtitle, ...copy.extra_copy].filter(Boolean)) + '。按原文字层级逐字绘制。',
  ].filter(Boolean).join('\n');
  return { ...shared, copy, task_role: 'hd', geometry_in_prompt: true, generated_detail: true, hd_plan: { mode: 'upscale' },
    basis_sha256: crop.sha256, design_basis: crop.path, source_ids: [], reference_hashes: [crop.sha256],
    status: 'awaiting_native_result', delivery_mode: 'first_result',
    tool_arguments: { prompt, referenced_image_paths: references, transparent_background: false } };
}

function prepareHD(run, index, capability, request = null, spec = request?.hd_plan, suite = null) {
  panelIndex(index);
  if (index > 6) {
    const state = approved(run), crops = load(run, 'hd-crops.json');
    need(crops.approval_digest === state.digest && crops.panels[index - 1]?.index === index, 'Unknown or stale detail image');
    return prepareDetailHD(run, state, crops.panels[index - 1], capability, request);
  }
  const market = load(run, 'inputs.json'), blueprint = load(run, 'six-image-blueprint.json');
  const domestic = isDomestic(market);
  const state = approved(run), crops = load(run, 'hd-crops.json');
  need(crops.approval_digest === state.digest, 'Crops belong to another approval');
  const previous = latestAttempt(run, index), attempt = previous + 1;
  let copy = state.panels[index - 1];
  const composite = currentComposite(run);
  let locale = composite.locale;
  let previousResult = null, appliedChanges = [];
  if (previous) {
    need(userMessage(request?.user_request), 'No automatic retry; a new user modification request is required');
    need(exists(run, key(index, previous, 'result')) || (exists(run, key(index, previous, 'failure')) && load(run, key(index, previous, 'failure')).definitive === true), 'Previous result unknown; wait for the original call');
    if (request.basis_attempt != null) {
      need(!request.revert_to_original && Number.isInteger(request.basis_attempt) &&
        request.basis_attempt >= 1 && request.basis_attempt <= previous &&
        exists(run, key(index, request.basis_attempt, 'result')), 'Choose an existing result or the original crop as the basis');
    }
    if (!request.revert_to_original) {
      const first = request.basis_attempt ?? previous;
      const last = request.basis_attempt ?? 1;
      for (let n = first; n >= last; n--) {
        if (!exists(run, key(index, n, 'result'))) continue;
        const successful = load(run, key(index, n, 'claim'));
        if (request.basis_attempt == null && !successful.local_edit && successful.delivery_mode !== 'first_result' &&
          successful.hd_plan && !matched(run, index, n)) continue;
        previousResult = load(run, key(index, n, 'result'));
        need(imageIO({ action: 'inspect', files: [previousResult.path] })[0].sha256 === previousResult.sha256, 'Previous design changed');
        copy = successful.copy;
        locale = successful.locale || locale;
        appliedChanges = successful.applied_changes || (successful.user_request ? [successful.user_request.message] : []);
        break;
      }
    }
    const requestedLocale = normalizeLocale(request.locale || locale);
    let replacement = request.copy;
    if (request.panels || requestedLocale !== locale) {
      need(request.copy || request.panels, 'Language change requires rewritten copy');
      const confirmed = requireCopyConfirmation(run, request, index);
      replacement = confirmed.panels.find(p => p.index === index);
    }
    locale = requestedLocale;
    need(request.user_request.message_id !== state.response.message_id && request.user_request.message_id !== load(run, 'design-approval.json').user_response.message_id, 'Need a new user modification after generation');
    for (let n = 1; n <= previous; n++) need(load(run, key(index, n, 'claim')).user_request?.message_id !== request.user_request.message_id, 'User modification already submitted');
    if (replacement) {
      need(text(request.fact_review), 'Copy changes need product-fact review');
      const revised = copyRecord(replacement, index, locale, noCopyPanels(market, blueprint));
      checkCopyRegions(copy,revised,request.regions);
      copy = revised;
    }
    appliedChanges = [...appliedChanges, request.user_request.message];
  } else need(request == null, 'Initial six tasks use the approved sample and copy');
  // Initial HD uses the exact approved crop. Only a requested repair may attach product photos.
  const crop = crops.panels[index - 1];
  need(crop.index === index && path.resolve(crop.path) === path.resolve(run, 'hd-crops', `${index}.png`), 'Invalid crop path');
  need(imageIO({ action: 'inspect', files: [crop.path] })[0].sha256 === crop.sha256, 'Crop changed');
  const p = composite.panel_sources[index - 1];
  const designBasis = previousResult ? previousResult.path : crop.path;
  const basisHash = previousResult ? previousResult.sha256 : crop.sha256;
  const white = whitePanels(market, blueprint).includes(index);
  if (request) {
    need(!spec?.basis_sha256 || spec.basis_sha256 === basisHash, 'Requested repair basis changed.');
    const original = createHandoff(run, { ...capability, max_reference_images: undefined });
    const local_edit = patchPlan(run, {base:designBasis, regions:request.regions, capability, index, original, request:request.user_request});
    return {index, attempt, copy, locale, hd_plan:{mode:'local_patch'}, local_edit, applied_changes:appliedChanges,
      design_basis:designBasis, basis_sha256:basisHash, copy_batch_digest:request.panels ? request.copy_confirmation.digest : null,
      user_request:request.user_request, approval_digest:state.digest, capability, tool:capability.tool,
      delivery_mode:'composed_patch', status:'awaiting_region_edits'};
  }
  validateCapability(capability);
  const plan = panelPlan(spec, request);
  need(!spec?.basis_sha256 || spec.basis_sha256 === basisHash, 'Panel plan must identify the current design basis');
  const references = [designBasis];
  const template = fs.readFileSync(new URL(domestic ? '../references/hd-prompt-domestic.txt' : '../references/hd-prompt.txt', import.meta.url), 'utf8');
  const variables = {
    PLATFORM: market.platform, PANEL: String(index), LANGUAGE: locale,
    COPY: JSON.stringify({ title: copy.title, subtitle: copy.subtitle, extra_copy: copy.extra_copy }),
    MAIN: white ? 'Plain white product photograph; keep the complete approved item arrangement and its real markings.' : 'Preserve the visual treatment visible in this crop.',
  };
  const repairNote = p.repair_note?.trim();
  const target = suite?.listing[index - 1] || load(run, 'design-approval.json').detail?.profile.listing[index - 1];
  const reframe = target && target.width !== target.height;
  const basisTemplate = reframe ? template.replace('standalone square 1:1 image', 'standalone image')
    .replace('highest native square resolution', 'highest native resolution')
    .replace('Return one complete image in the same framing and orientation.',
      'Return one complete image with width-to-height ratio ' + target.width + ':' + target.height +
      '. Keep all approved subject and type. Adapt edges with the existing background to preserve the composition.') : template;
  const prompt = basisTemplate.replace(/\{\{([A-Z_]+)\}\}/g, (_, name) => { need(Object.hasOwn(variables, name), 'Unknown prompt variable'); return variables[name]; });
  const repairedPrompt = repairNote ? `${prompt}\nPreserve this panel's approved repair as shown in attachment 1. Use this note only where visible, with the crop taking precedence: ${repairNote}\n` : prompt;
  return { index, attempt, ...(reframe ? { geometry_in_prompt: true } : {}), panel_label: (blueprint.panels[index - 1]?.purpose || (white ? '白底商品图' : '商品图')).replace(/[\r\n]+/g, ' ').slice(0, 36), copy, locale, canvas_ratio: '1:1', task_role: 'hd', hd_plan: plan, source_ids: [], basis_sha256: basisHash, reference_hashes: references.map(f => hash(fs.readFileSync(f))), design_basis: designBasis, applied_changes: appliedChanges,
    copy_batch_digest: request?.panels ? request.copy_confirmation.digest : null,
    user_request: request?.user_request || null, approval_digest: state.digest, status: 'awaiting_native_result', delivery_mode: 'first_result', tool: capability.tool, capability,
    tool_arguments: { prompt: repairedPrompt, referenced_image_paths: references, transparent_background: false } };
}
export function claimHD(run, index, capability, request = null) {
  const claim = prepareHD(run, index, capability, request);
  writeHDOnce(file(run, key(index, claim.attempt, 'claim')), claim); return claim;
}
// The native host evaluates this exact self-contained function from the batch handoff.
// Save errors retain the original result; they never cause generation retries.
export async function dispatchNativeBatch(jobs, generate, persist, concurrency = 1) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('Invalid concurrency');
  const settled = new Array(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const position = next++, job = jobs[position];
      try {
        const local = ['scale', 'white_source'].includes(job.hd_plan?.mode);
        const result = local ? null : await generate(job.tool_arguments, job);
        await persist(job, result);
        settled[position] = { status: 'fulfilled', value: { index: job.index, attempt: job.attempt } };
      } catch (reason) { settled[position] = { status: 'rejected', reason }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  return settled;
}
export function claimHDBatch(run, capability, plans = null, requestedDispatch) {
  const state = approved(run);
  const dispatch = dispatchFromReply(state.response);
  need(state.dispatch === dispatch && (requestedDispatch == null || requestedDispatch === dispatch), 'Batch mode must match the user’s numeric choice');
  if (capability.max_concurrency != null)
    need(Number.isInteger(capability.max_concurrency) && capability.max_concurrency > 0, 'Invalid window concurrency');
  need(!fs.readdirSync(run).some(n => /^hd-\d+-\d+-claim\.json$/.test(n)), 'Batch already started; resume existing tasks, never resubmit the batch');
  if (plans !== null) need(Array.isArray(plans) && plans.length === 6 && plans.every((p,i) => p?.index === i+1), 'Supply six ordered HD plans');
  const suite = load(run, 'design-approval.json').detail?.profile;
  const jobs = Array.from({ length: 6 + (suite?.detail.length || 0) }, (_, i) => prepareHD(run, i + 1, capability, null, plans?.[i], suite));
  need(jobs.every(job => job.tool_arguments.referenced_image_paths.length === 1 &&
    job.tool_arguments.referenced_image_paths[0] === job.design_basis && job.reference_hashes[0] === job.basis_sha256),
    '首次高清只能发送当前确认裁片');
  // Prepare all prompts once. Actual submission requires a fresh quota decision.
  const max_concurrency = dispatch === 'sequential' ? 1 : Math.min(jobs.length, capability.max_concurrency ?? jobs.length);
  const batch = { jobs, dispatch, max_concurrency };
  writeHDOnce(file(run, 'hd-batch-claim.json'), batch);
  for (const job of jobs) writeHDOnce(file(run, key(job.index, 1, 'claim')), job);
  return batch;
}
export function windowTasks(run, index, attempt, dispatch = 'windows') {
  if (index !== undefined) panelIndex(index);
  const batch = load(run, 'hd-batch-claim.json');
  dispatch ??= batch.dispatch;
  need(batch.dispatch === dispatch, 'Batch belongs to a different execution mode');
  const state = approved(run);
  if (state.choice_prompt === 1) need(state.dispatch === dispatch, 'HD mode differs from approval');
  const digest = state.digest;
  need(index === undefined || batch.jobs[index - 1], 'Unknown panel in this batch');
  const initial = index === undefined ? batch.jobs : [batch.jobs[index - 1]];
  const jobs = initial.map(first => {
    let current = latestAttempt(run, first.index) || 1;
    if (current > 1 && load(run, key(first.index, current, 'claim')).local_edit) current = first.attempt;
    need(attempt === undefined || current === attempt, 'Stale HD attempt');
    const dest = file(run, key(first.index, current, 'claim'));
    const job = fs.existsSync(dest) ? read(dest) : first;
    need(job.index === first.index && job.attempt === current && job.approval_digest === digest, 'Stale HD claim');
    // Restore only the first claim from the immutable batch after an interrupted batch write.
    if (!fs.existsSync(dest)) writeHDOnce(dest, job);
    return job;
  });
  return { jobs, dispatch, limit: batch.max_concurrency };
}
// Store only the decision and permitted job numbers. Account readings stay transient.
export function hdGate(run) {
  if (exists(run, 'hd-paused.json')) return load(run, 'hd-paused.json');
  return exists(run, 'hd-gate.json') ? load(run, 'hd-gate.json') : { mode:'check', next:[] };
}
export function setHDGate(run, gate) {
  if (gate.mode === 'paused') atom(run, 'hd-paused.json', gate);
  atom(run, 'hd-gate.json', gate);
  return gate;
}
export function permitted(gate, mode, index) {
  return gate.mode === mode && gate.next.includes(index) && Date.now() < gate.expires;
}
// A serial runner gets one fresh submission at a time. A started task is recovery-only.
export function nextSequentialHD(run) {
  const { jobs } = windowTasks(run, undefined, undefined, null);
  const gate = hdGate(run);
  for (const { index, attempt } of jobs) {
    const has = suffix => exists(run, key(index, attempt, suffix));
    if (has('result') || (has('failure') && load(run, key(index, attempt, 'failure')).definitive)) continue;
    if ((has('dispatch') || has('thread')) && !has('deferred')) return {status:'wait_window', index, attempt};
  }
  for (const { index, attempt, reference_hashes, tool_arguments, delivery_mode } of jobs) {
    const marker = suffix => key(index, attempt, suffix);
    if (exists(run, marker('result'))) continue;
    if (exists(run, marker('failure')) && load(run, marker('failure')).definitive) continue;
    const task_path = file(run, marker('claim'));
    if (delivery_mode==='detail_scale' && exists(run,marker('started')) && !exists(run,marker('failure'))) return {status:'render_local',index,attempt,task_path};
    if (exists(run, marker('started')) || exists(run, marker('failure')))
      return { status: 'recover_original', index, attempt, task_path };
    need(permitted(gate, 'sequential', index), 'Check hd-quota before each sequential image');
    need(tool_arguments.referenced_image_paths.every((p, i) => hash(fs.readFileSync(p)) === reference_hashes[i]), 'Claimed reference changed');
    try { writeHDOnce(file(run, marker('started')), { started_at: new Date().toISOString(), dispatch: 'sequential' }); }
    catch (err) {
      if (err.code !== 'EEXIST') throw err;
      return { status: 'recover_original', index, attempt, task_path };
    }
    return { status: delivery_mode==='detail_scale' ? 'render_local' : 'submit_once', index, attempt, task_path };
  }
  return { status: 'ready_to_finish' };
}
function recordOutput(run, index, attempt, imagePath, evidence, exportCrop) {
  panelIndex(index); attemptNumber(attempt);
  const claim = load(run, key(index, attempt, 'claim'));
  need(claim.approval_digest === approved(run).digest && attempt === latestAttempt(run, index), 'Stale HD claim');
  const mode = claim.hd_plan?.mode || 'edit', local = ['scale','white_source'].includes(mode);
  need(local ? imagePath === null : text(imagePath) && text(evidence), 'Use hd-render for local work and hd-save for actual tool output');
  if (claim.local_edit) need(imagePath && path.resolve(imagePath) === composedPath(claim.local_edit), 'Assemble the local edits with patch-finish.');
  const refs = claim.local_edit ? [claim.local_edit.base] : claim.tool_arguments.referenced_image_paths;
  const sources = imageIO({action: 'inspect', files: refs});
  if (claim.reference_hashes) need(sources.every((v,i) => v.sha256 === claim.reference_hashes[i]), 'Claimed reference changed');
  const incoming = local ? sources[mode === 'scale' ? 0 : 1] : imageIO({action: 'inspect', files: [imagePath]})[0];
  if (!local && (claim.delivery_mode !== 'first_result' || claim.generated_detail))
    need(!sources.some(v => v.pixel_sha256 === incoming.pixel_sha256), 'Reference is not generated output');
  const name = key(index, attempt, 'result');
  need(exportCrop == null || Array.isArray(exportCrop) || (claim.basic_band_target &&
    typeof exportCrop === 'object' && Object.keys(exportCrop).length &&
    Object.entries(exportCrop).every(([key, value]) => ['panel','basic_band'].includes(key) && Array.isArray(value))),
    '使用裁区坐标数组，或给普通 A+ 合并屏提供 panel / basic_band 裁区对象');
  const crop = (Array.isArray(exportCrop) ? exportCrop : exportCrop?.panel) || claim.export_crop;
  const band = exportCrop?.basic_band;
  need(!band || claim.basic_band_target, '共用模块裁区只适用于已确认的普通 A+ 合并屏');
  need(!crop || claim.generated_detail, 'Export crop only applies to generated detail images');
  const box = crop ? detailExportBox(incoming, claim.target, crop) : null;
  const bandBox = band ? detailExportBox(incoming, claim.basic_band_target, band) : null;
  const registerCrop = result => {
    for (const [kind, bounds] of [['export-crop', box], ['basic-band', bandBox]]) {
      if (!bounds) continue;
      const cropPath = file(run, key(index, attempt, kind));
      try { writeHDOnce(cropPath, { sha256: result.sha256, box:bounds }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const recorded = read(cropPath);
      need(recorded.sha256 === result.sha256 && JSON.stringify(recorded.box) === JSON.stringify(bounds), 'A different export crop is already registered');
    }
    return result;
  };
  if (exists(run, name)) {
    const old = load(run, name);
    need(old.original_sha256 === incoming.sha256 && hash(fs.readFileSync(old.path)) === old.sha256, 'Different or damaged result already saved');
    return registerCrop(old);
  }
  const direct = Boolean(claim.local_edit) || claim.delivery_mode === 'first_result';
  const extension = direct ? (incoming.format === 'JPEG' ? 'jpg' : incoming.format.toLowerCase()) : 'png';
  need(/^[a-z0-9]+$/.test(extension), 'Invalid image format');
  const dest = file(run, `hd-${index}-${attempt}.${extension}`), temp = dest + '.' + randomUUID() + '.tmp';
  try {
    if (direct) fs.copyFileSync(imagePath, temp, fs.constants.COPYFILE_EXCL);
    const saved = direct ? imageIO({ action: 'inspect', files: [temp] })[0]
      : claim.delivery_mode === 'detail_scale' ? imageIO({action:'detail_scale',source:refs[0],size:claim.hd_plan.size,core:claim.hd_plan.core,fit:claim.hd_plan.fit,destination:temp})
      : mode === 'edit' ? imageIO({action:'save_png', source:imagePath, destination:temp}) :
      imageIO({action:'hd_render', mode, basis:refs[0], original:refs[1], candidate:imagePath, polygons:claim.hd_plan.polygons, box:claim.hd_plan.box, destination:temp});
    if (direct) need(saved.sha256 === incoming.sha256, 'Saved output differs from tool bytes');
    else if (mode === 'edit') need(saved.pixel_sha256 === incoming.pixel_sha256, 'Saved output differs from tool result');
    try { fs.linkSync(temp, dest); }
    catch (err) { if (err.code !== 'EEXIST' || hash(fs.readFileSync(dest)) !== saved.sha256) throw err; }
    const result = {index, attempt, path:dest, ...saved, original_sha256:incoming.sha256, method:mode,
      tool:local ? 'Pillow' : claim.tool, host:local ? 'local' : claim.capability?.host || 'codex',
      model:local ? null : claim.capability?.selection?.model || null, host_evidence:evidence, status:'generated'};
    try { writeHDOnce(file(run, name), result); }
    catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const recorded = load(run, name);
      need(recorded.original_sha256 === incoming.sha256 && recorded.sha256 === saved.sha256, 'Different result already saved');
      return registerCrop(recorded);
    }
    return registerCrop(result);
  } finally { fs.rmSync(temp, {force:true}); }
}
export function saveHD(run, index, attempt, imagePath, evidence, exportCrop) {
  need(text(imagePath) && text(evidence), 'Provide actual tool output and evidence');
  return recordOutput(run,index,attempt,imagePath,evidence,exportCrop);
}
export function renderLocalHD(run, index, attempt) {
  return recordOutput(run,index,attempt,null,'Deterministic render from the claimed source files');
}
function matched(run, index, attempt) {
  if (!exists(run,key(index,attempt,'review'))) return false;
  const review = load(run,key(index,attempt,'review')), result = load(run,key(index,attempt,'result'));
  return review.verdict === 'match' && review.sha256 === result.sha256 && review.basis_sha256 === load(run,key(index,attempt,'claim')).basis_sha256;
}
export function reviewHD(run, index, attempt, review) {
  panelIndex(index); attemptNumber(attempt);
  need(attempt === latestAttempt(run,index), 'Review the latest attempt');
  const job = load(run,key(index,attempt,'claim')), result = load(run,key(index,attempt,'result'));
  need(job.delivery_mode !== 'first_result', 'Visual review is only for already claimed legacy tasks');
  need(job.hd_plan && review.sha256 === result.sha256 && review.basis_sha256 === job.basis_sha256 && hash(fs.readFileSync(result.path)) === result.sha256, 'Review must identify the saved result and its basis');
  need(['match','mismatch','unchecked'].includes(review.verdict) && ['layout','product','copy'].every(k => text(review[k])), 'Record layout, product and copy observations');
  atom(run,key(index,attempt,'review'),{...review,index,attempt});
  return {index,attempt,verdict:review.verdict};
}
export function saveHDResponse(run, index, attempt, response, evidence, exportCrop) {
  panelIndex(index); attemptNumber(attempt);
  const match = typeof response?.image_url === 'string' && response.image_url.match(/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=\r\n]+)$/);
  need(match, 'Use actual local output or native image data URL');
  const dest = file(run, `hd-${index}-${attempt}-native.bin`), bytes = Buffer.from(match[1], 'base64');
  if (fs.existsSync(dest)) need(hash(fs.readFileSync(dest)) === hash(bytes), 'Different native result already recorded');
  else fs.writeFileSync(dest, bytes, { flag: 'wx' });
  return saveHD(run, index, attempt, dest, evidence, exportCrop);
}
export function failHD(run, index, attempt, failure) {
  panelIndex(index); attemptNumber(attempt); approved(run); load(run, key(index, attempt, 'claim'));
  need(!exists(run, key(index, attempt, 'result')), 'Output exists; save or deliver it');
  need(text(failure.reason) && text(failure.host_evidence) && typeof failure.definitive === 'boolean', 'Record actual tool failure and whether result is definitely unavailable');
  const limit = failure.quota_exhausted === true || /usage limit|quota exceeded|insufficient_quota|额度(不足|耗尽|已用完)/i.test(failure.reason);
  const throttle = failure.rate_limited === true || /rate[ _-]?limit|too many requests|限流|请求过于频繁/i.test(failure.reason);
  if (limit || throttle) {
    const gate = hdGate(run);
    setHDGate(run, { mode:'paused', reason:limit ? 'limit' : 'throttle', single:gate.single, manual_single:gate.manual_single, next:[] });
  }
  atom(run, key(index, attempt, 'failure'), failure); return failure;
}
export function finishHD(run, only) {
  approved(run);
  const suite = detailCurrent(run);
  const count = 6 + (suite?.panels.length || 0);
  if (only !== undefined) need(typeof only === 'string' && /^\d+(,\d+)*$/.test(only) &&
    only.split(',').every(i => Number(i) >= 1 && Number(i) <= count), 'Use comma-separated panel numbers for this job');
  const requested = only ? new Set(only.split(',').map(Number)) : null;
  const m = load(run, 'inputs.json'), entries = [];
  for (let index = 1; index <= count; index++) {
    if (requested && !requested.has(index) && !(index>6 && suite?.layout?.mode==='continuous' && [...requested].some(n=>n>6))) continue;
    const attempt = latestAttempt(run, index);
    if (exists(run, key(index, attempt, 'result'))) {
      const result = load(run, key(index, attempt, 'result'));
      need(imageIO({ action: 'inspect', files: [result.path] })[0].sha256 === result.sha256, 'Final output changed');
      const claim = load(run,key(index,attempt,'claim'));
      if (!claim.local_edit && !['first_result','detail_scale'].includes(claim.delivery_mode) && claim.hd_plan && !matched(run,index,attempt)) {
        const review = exists(run,key(index,attempt,'review')) ? load(run,key(index,attempt,'review')) : null;
        entries.push({index, attempt, status:review?.verdict === 'mismatch' ? 'mismatch' : 'unchecked', review, candidate_path:result.path});
      } else {
        const exportCrop = exists(run, key(index, attempt, 'export-crop')) ? load(run, key(index, attempt, 'export-crop')) : null;
        need(!exportCrop || exportCrop.sha256 === result.sha256, 'Export crop does not match the saved detail image');
        const basicBand = exists(run, key(index, attempt, 'basic-band')) ? load(run, key(index, attempt, 'basic-band')) : null;
        need(!basicBand || basicBand.sha256 === result.sha256, '普通 A+ 模块裁区与本次高清原图不匹配');
        entries.push({ index, attempt, status: 'generated', result,
          ...(claim.generated_detail ? { generated_detail: true, export_crop: exportCrop?.box } : {}),
          ...(basicBand ? {basic_band:basicBand.box} : {}) });
      }
    } else {
      const failure = exists(run, key(index, attempt, 'failure')) ? load(run, key(index, attempt, 'failure')) : null;
      entries.push({ index, attempt, status: failure?.definitive ? 'failed' : 'pending', reason: failure?.reason });
    }
  }
  const folder = path.join(m.workspace, 'outputs', 'ahui-main-image-design', m.run_id, 'final');
  fs.mkdirSync(folder, { recursive: true });
  if (suite) {
    const firstDetailClaim = exists(run, key(7, 1, 'claim')) ? load(run, key(7, 1, 'claim')) : null;
    const report = publishSuite(entries, folder, suite, load(run, 'six-image-blueprint.json'), requested, firstDetailClaim?.generated_detail === true);
    atom(run, requested ? 'hd-delivery-selected.json' : 'hd-delivery.json', report);
    return report;
  }
  const published = entries.map(entry => {
    if (!entry.result) return entry;
    const index = String(entry.index).padStart(2, '0');
    const revision = entry.result.method === 'local_patch' ? '-r' + entry.attempt : '';
    const dest = path.join(folder, index + revision + path.extname(entry.result.path));
    const staged = dest + '.' + randomUUID() + '.tmp';
    try {
      fs.copyFileSync(entry.result.path, staged, fs.constants.COPYFILE_EXCL);
      fs.renameSync(staged, dest);
    } finally { fs.rmSync(staged, { force: true }); }
    return { ...entry, image_path: dest, width: entry.result.width, height: entry.result.height };
  });
  const complete = entries.length === 6 && entries.every(e => e.status === 'generated');
  const dimensionWarnings = published.filter(entry => entry.result && entry.width !== entry.height)
    .map(entry => ({ index: entry.index, width: entry.width, height: entry.height, reason: '非1:1正方形' }));
  const dimensionMessage = dimensionWarnings.length ? '\n\n实际画幅：' +
    dimensionWarnings.map(entry => `第 ${entry.index} 张为 ${entry.width} × ${entry.height}`).join('、') + '。' : '';
  const saved = entries.filter(e => e.result), remaining = entries.filter(e => !e.result);
  const summary = remaining.length
    ? `已交付 ${saved.length} 张。待处理编号 ${remaining.map(e => e.index).join('、')}。`
    : requested ? `已交付第 ${saved.map(e => e.index).join('、')} 张。` : DELIVERY_MESSAGE;
  const report = { status: complete ? 'complete' : 'partial', panels: published, output_dir: folder,
    dimensions_match_target: dimensionWarnings.length === 0, dimension_warnings: dimensionWarnings,
    message: summary + dimensionMessage };
  atom(run, requested && !complete ? 'hd-delivery-selected.json' : 'hd-delivery.json', report); return report;
}
