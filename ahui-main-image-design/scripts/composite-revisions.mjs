import fs from 'node:fs';
import path from 'node:path';
import { read, write, need, hash, imageIO, createHandoff, requireApproval } from './workflow.mjs';
import { normalizeLocale, validateVisibleCopy, requireCopyConfirmation } from './copy-language.mjs';
import { userMessage } from './interaction.mjs';
import { PANEL_EXECUTION_FIELDS } from './creative-direction.mjs';

import { composedPath, checkCopyRegions } from './local-edit.mjs';
import { boardScope, boardTask, boardResult, samplePatch } from './board-revision.mjs';
import { shotRule, shotText } from './creative-direction.mjs';
import { noCopyPanels, whitePanels } from './market-profile.mjs';

const file = (run, name) => path.join(run, name);
const exists = (run, name) => fs.existsSync(file(run, name));
const key = (revision, suffix) => `composite-${revision}-${suffix}.json`;

export function copyRecord(p, index, locale, noCopy = [1]) {
  need(p.index === index && typeof p.title === 'string' && typeof p.subtitle === 'string' && Array.isArray(p.extra_copy) && p.extra_copy.every(s => typeof s === 'string' && s.trim()) && typeof p.copy_zh === 'string' && p.copy_zh.trim(), 'Invalid final copy record');
  validateVisibleCopy(p, locale);
  if (noCopy.includes(index)) need(!p.title && !p.subtitle && p.extra_copy.length === 0, 'White main image has no marketing copy');
  return { index, title: p.title, subtitle: p.subtitle, extra_copy: p.extra_copy, copy_zh: p.copy_zh };
}

export function copyRecords(panels, locale = 'en-US', noCopy = [1]) {
  need(Array.isArray(panels) && panels.length === 6, 'Provide all six final copy records');
  return panels.map((p, i) => copyRecord(p, i + 1, locale, noCopy));
}

export function currentComposite(run, requestedRevision = null) {
  requireApproval(run);
  let result = read(file(run, 'generation-result.json'));
  const blueprint = read(file(run, 'six-image-blueprint.json'));
  const inputs = read(file(run, 'inputs.json'));
  const noCopy = noCopyPanels(inputs, blueprint);
  let locale = inputs.locale;
  let panels = copyRecords(blueprint.panels, locale, noCopy);
  let design_guidance = '';
  let style_override = '';
  let panel_sources = blueprint.panels.map(p => ({ index: p.index, source_ids: p.source_ids, angle_evidence: p.angle_evidence,
    ...Object.fromEntries(PANEL_EXECUTION_FIELDS.map(key => [key, p[key]])) }));
  const history = [];
  const states = new Map([[0, { result, panels, locale, panel_sources, design_guidance, style_override, revision: 0, variant_id: read(file(run, 'interaction.json')).style.selected_id || null }]]);
  let activeRevision = 0;
  const revisions = fs.readdirSync(run).filter(n => /^composite-\d+-claim\.json$/.test(n)).map(n => Number(n.split('-')[1])).sort((a,b) => a-b);
  for (const revision of revisions) {
    const claim = read(file(run, key(revision, 'claim')));
    const base = states.get(claim.base_revision ?? activeRevision);
    need(base, 'Composite base revision is unavailable');
    ({ result, panels, locale, panel_sources, design_guidance, style_override } = base);
    need(claim.base_sha256 === result.sha256, 'Composite revision belongs to another sample');
    history.push(claim);
    if (exists(run, key(revision, 'result'))) {
      result = read(file(run, key(revision, 'result')));
      need(result.revision === revision, 'Composite revision mismatch');
      locale = claim.locale || locale;
      panels = copyRecords(claim.panels, locale, noCopy);
      panel_sources = claim.panel_sources.map((p, i) => ({ ...base.panel_sources[i], ...p }));
      if (claim.design_guidance) design_guidance = claim.design_guidance;
      style_override = claim.style_override || style_override;
      states.set(revision, { result, panels, locale, panel_sources, design_guidance, style_override, revision, variant_id: claim.variant_id || null });
      activeRevision = revision;
      history.push(result);
    } else {
      const failure = exists(run, key(revision, 'failure')) ? read(file(run, key(revision, 'failure'))) : null;
      need(failure?.definitive === true, 'Composite edit pending; resume original call, do not start HD');
      history.push(failure);
    }
  }
  const selection = exists(run, 'composite-selection.json') ? read(file(run, 'composite-selection.json')) : null;
  const latestRevision = revisions.at(-1) || 0;
  const selectedRevision = requestedRevision ?? (selection?.after_revision === latestRevision ? selection.revision : activeRevision);
  const state = states.get(selectedRevision);
  need(state, 'Selected composite revision is unavailable');
  ({ result, panels, locale, panel_sources, design_guidance, style_override } = state);
  need(imageIO({ action: 'inspect', files: [result.image_path] })[0].sha256 === result.sha256, 'Composite changed');
  return { ...state, latest_revision: latestRevision, history, candidates: [...states.values()].map(s => ({ revision: s.revision, variant_id: s.variant_id, image_path: s.result.image_path })), digest: hash(JSON.stringify({ state, history, selection })) };
}

export function selectComposite(run, request) {
  need(!exists(run, 'hd-crops.json'), 'HD production already started');
  need(userMessage(request?.user_request) && Number.isInteger(request.revision), 'Actual user choice and revision required');
  const chosen = currentComposite(run, request.revision);
  const selection = { revision: chosen.revision, after_revision: chosen.latest_revision, user_request: request.user_request };
  fs.writeFileSync(file(run, 'composite-selection.json'), JSON.stringify(selection, null, 2) + '\n');
  return { revision: chosen.revision, image_path: chosen.result.image_path, note: 'Run hd-preview for this selected candidate before HD approval.' };
}

export function claimCompositeRevision(run, request, capability) {
  need(!exists(run, 'hd-crops.json'), 'HD production already started; request a single-image edit instead');
  need(userMessage(request?.user_request), 'Actual user modification request required');
  if (request.design_guidance != null) need(typeof request.design_guidance === 'string' && request.design_guidance.trim(), 'Design guidance must describe only the requested edit');
  if (request.base_revision != null) need(Number.isInteger(request.base_revision) && request.base_revision >= 0, 'Invalid base revision');
  const current = currentComposite(run, request.base_revision ?? null), original = createHandoff(run, { ...capability, max_reference_images: undefined });
  const sameRequest = current.history.filter(item => item.user_request?.message_id === request.user_request.message_id);
  if (request.variant_ids != null) {
    need(request.style_change === true && Array.isArray(request.variant_ids) && request.variant_ids.length >= 1 && request.variant_ids.length <= 2 && new Set(request.variant_ids).size === request.variant_ids.length && request.variant_ids.every(id => ['A','B','C'].includes(id)) && request.variant_ids.includes(request.variant_id), 'Provide one or two explicitly requested style option IDs');
    need(request.base_revision != null, 'Style candidates must specify a shared base revision');
    need(sameRequest.every(item => item.variant_id !== request.variant_id && item.base_revision === request.base_revision && JSON.stringify(item.variant_ids) === JSON.stringify(request.variant_ids)), 'Style candidate already submitted or request scope changed');
  } else need(sameRequest.length === 0, 'User modification already submitted');
  need(request.user_request.message_id !== read(file(run, 'design-approval.json')).user_response.message_id, 'Need a new user modification after the sample');
  if (request.panels) need(typeof request.fact_review === 'string' && request.fact_review.trim(), 'Copy changes need product-fact review');
  const locale = normalizeLocale(request.locale || current.locale);
  if (locale !== current.locale) {
    need(request.panels, 'Language change requires all six rewritten copy records');
    requireCopyConfirmation(run, request);
  }
  const inputs = read(file(run, 'inputs.json')), blueprint = read(file(run, 'six-image-blueprint.json'));
  const panels = copyRecords(request.panels || current.panels, locale, noCopyPanels(inputs, blueprint));
  const regions = boardScope(request, current.result);
  const changeStyle = !regions.length && request.style_change === true;
  if (changeStyle) need(typeof request.design_guidance === 'string' && request.design_guidance.trim(), 'Style change requires complete replacement style guidance');
  const styleOverride = changeStyle ? request.design_guidance : current.style_override;
  const panel_sources = request.panel_sources
    ? request.panel_sources.map((p, i) => ({ ...current.panel_sources[i], ...p }))
    : current.panel_sources;
  const selected = read(file(run, 'reference-selection.json')).selected;
  need(Array.isArray(panel_sources) && panel_sources.length === 6, 'Provide six panel reference records');
  panel_sources.forEach((p, i) => {
    need(p.index === i + 1 && Array.isArray(p.source_ids) && p.source_ids.length && Array.isArray(p.angle_evidence?.source_ids) && p.angle_evidence.source_ids.length && typeof p.angle_evidence.limits === 'string' && p.angle_evidence.limits.trim(), 'Invalid panel reference record');
    need([...p.source_ids, ...p.angle_evidence.source_ids].every(id => selected.some(s => s.id === id)), 'Revised angle needs selected original product evidence; replan unsupported views');
    for (const key of PANEL_EXECUTION_FIELDS) need(typeof p[key] === 'string' && p[key].trim(), `Revised panel ${p.index} needs ${key}`);
    if (p.repair_note !== current.panel_sources[i].repair_note) {
      need(typeof p.repair_note === 'string' && (!regions.length || regions.some(region => region.panel === p.index)),
        'Update the HD repair note only for a panel edited in this revision.');
    }
  });
  const designGuidance = regions.length ? current.design_guidance : request.design_guidance || current.design_guidance;
  const styleSources = (request.style_images || []).map((source, i) => {
    need(request.style_change === true && typeof source === 'string' && path.isAbsolute(source), 'Late style references require a style change and absolute paths');
    const meta = imageIO({ action: 'inspect', files: [source] })[0];
    need(inputs.products.every(p => p.sha256 !== meta.sha256 && p.pixel_sha256 !== meta.pixel_sha256), 'Product images are not style references');
    const dir = file(run, 'style-analysis-only'); fs.mkdirSync(dir, { recursive: true });
    const destination = path.join(dir, `revision-${current.latest_revision + 1}-${i + 1}-${meta.sha256}${path.extname(source)}`);
    if (!fs.existsSync(destination)) fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
    return { path: destination, original_path: source, ...meta };
  });
  const changedPanels = panels.filter((p,i) => JSON.stringify(p) !== JSON.stringify(current.panels[i]));
  if (regions.length) {
    for (const panel of changedPanels) {
      const areas = regions.filter(r=>r.panel===panel.index);
      need(areas.length, 'Provide a local region for each changed copy panel.');
      checkCopyRegions(current.panels[panel.index-1], panel, areas);
    }
  }
  let task;
  if (regions.length) {
    task = samplePatch(run,current.result,regions,capability,original,request);
  } else {
    const ids = [...new Set(panel_sources.flatMap(p=>[...p.angle_evidence.source_ids,...p.source_ids]))];
    const photos = ids.map(id=>{
      const pos=selected.findIndex(s=>s.id===id);
      need(pos>=0,'小样只能引用已确认的本品图');
      return original.tool_arguments.referenced_image_paths[pos];
    });
    const style = read(file(run,'style-analysis.json'));
    const product = read(file(run,'product-understanding.json'));
    const prompt = [
      '一次生成一张2:3竖向主图合集，2列3行六个等分正方形，从左到右从上到下，紧密无外框留缝，不跨格。'+inputs.platform+' '+locale,
      '本品图顺序 '+ids.join('、')+'。商品约束 '+JSON.stringify(product.identity_lock),
      '白底纯商品格 '+JSON.stringify(whitePanels(inputs,blueprint))+'，完整保留商品，无营销字和装饰。只渲染各格指定文案，实物印字按证据保留。',
      '整套风格 '+(styleOverride || [style.creative_summary,...style.transferable,...style.set_rules].join('。')),
      designGuidance!==styleOverride ? designGuidance : '', shotRule,
      inputs.deliverable==='suite' ? '按原上传位安全区保留主体和文字，格内目标尺寸顺序 '+JSON.stringify(read(file(run,'design-approval.json')).detail.profile.listing.map(s=>[s.width,s.height])) : '',
      ...panels.map((copy,i)=>{
        const p=blueprint.panels[i], source=panel_sources[i];
        return JSON.stringify({编号:i+1,任务:p.purpose,镜头:shotText({...p,...source}),本品图:source.source_ids,
          边界:source.angle_evidence.limits,画面:[source.presentation,source.composition,source.scene_physics,source.repair_note],
          摄影:styleOverride ? undefined : source.lighting_materials,排版:styleOverride ? undefined : p.typography,
          上图文字:[copy.title,copy.subtitle,...copy.extra_copy].filter(Boolean)});
      }),
      styleOverride ? '新风格覆盖冲突的旧背景、构图和排版，按新风格统筹画面。' : ''
    ].filter(Boolean).join('\n');
    task = { ...boardTask(current.result,capability,photos,prompt,request), canvas_ratio:'2:3' };
  }
  const claim = {revision:current.latest_revision + 1, base_revision:current.revision,
    user_request:request.user_request, panels, locale, panel_sources,
    design_guidance:designGuidance, style_override:styleOverride, style_sources:styleSources, style_change:changeStyle,
    variant_id:request.variant_id || null, variant_ids:request.variant_ids || null, fact_review:request.fact_review || null,
    ...task, sync_suite: inputs.deliverable === 'suite' && request.sync_suite === true };
  write(file(run, key(claim.revision, 'claim')), claim);
  return claim;
}

export function saveCompositeRevision(run, revision, imagePath, evidence) {
  need(Number.isInteger(revision) && revision >= 1 && typeof evidence === 'string' && evidence.trim(), 'Actual revision and tool evidence required');
  const claim = read(file(run, key(revision, 'claim')));
  need(!fs.readdirSync(run).some(n => /^composite-\d+-claim\.json$/.test(n) && Number(n.split('-')[1]) > revision), 'A newer composite edit exists');
  const info = imageIO({ action: 'inspect', files: [imagePath] })[0];
  need(!exists(run,'hd-crops.json') && !exists(run,key(revision,'failure')), '修订已关闭');
  if (claim.regions) {
    need(info.width*3===info.height*2 && info.width%2===0, '须交回完整2:3六宫格，禁止拆格补图');
    imagePath = boardResult(run,claim,imagePath,'main-r'+revision);
  }
  if (claim.local_edit) need(path.resolve(imagePath) === composedPath(claim.local_edit), 'Assemble the local edits with patch-finish.');
  if (!claim.regions) need(!imageIO({ action: 'inspect', files: claim.local_edit ? [claim.local_edit.base] : claim.tool_arguments.referenced_image_paths }).some(p => p.pixel_sha256 === info.pixel_sha256), 'Reference is not generated output');
  if (exists(run, key(revision, 'result'))) {
    const old = read(file(run, key(revision, 'result')));
    need(old.original_sha256 === info.sha256, 'Different revision result already saved');
    return old;
  }
  const base = read(file(run, 'generation-result.json'));
  const destination = path.join(path.dirname(base.image_path), `composite-preview-r${revision}.png`);
  if (!fs.existsSync(destination)) imageIO({ action: 'save_png', source: imagePath, destination });
  const saved = imageIO({ action: 'inspect', files: [destination] })[0];
  need(saved.pixel_sha256 === imageIO({action:'inspect',files:[imagePath]})[0].pixel_sha256, 'Saved revision differs from tool result');
  const result = { revision, ...(claim.sync_suite ? {suite_request:claim.user_request.message_id} : {}), image_path: destination, ...saved, original_sha256: info.sha256, tool: claim.tool, host: claim.capability?.host || 'codex', model: claim.capability?.selection?.model || null, host_evidence: evidence, status: 'generated_awaiting_user_review' };
  write(file(run, key(revision, 'result')), result);
  return result;
}

export function failCompositeRevision(run, revision, failure) {
  read(file(run, key(revision, 'claim')));
  need(!exists(run, key(revision, 'result')), 'Output already exists');
  need(typeof failure.reason === 'string' && failure.reason.trim() && typeof failure.host_evidence === 'string' && failure.host_evidence.trim() && typeof failure.definitive === 'boolean', 'Actual failure evidence required');
  fs.writeFileSync(file(run, key(revision, 'failure')), JSON.stringify(failure, null, 2));
  return failure;
}
