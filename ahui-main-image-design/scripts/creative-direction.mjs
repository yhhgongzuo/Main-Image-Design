import crypto from 'node:crypto';

export const CREATIVE_CHECKS = ['angles', 'typography', 'composition', 'content', 'rhythm', 'style', 'scenes', 'benefit_expression', 'photography', 'scene_physics', 'reference_adaptation'];
export const CREATIVE_FIELDS = ['angle', 'distance', 'focus', 'presentation', 'composition', 'typography', 'title_position', 'decoration', 'text_product_relation', 'visual_focus', 'rhythm', 'difference', 'lighting_materials', 'scene_physics', 'visual_hierarchy'];
export const PANEL_EXECUTION_FIELDS = ['lighting_materials', 'scene_physics', 'presentation', 'composition'];
export const productIdentityText = product => `${product.identity_summary}；完整产品身份约束：${JSON.stringify(product.identity_lock)}`;
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const normalized = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\s，。；、,.!?！?]/g, '');

// Codex makes semantic design decisions. These checks only catch observable repetition
// and bind its semantic review to the actual plan, facts and style.
export function creativeDigest(b, p, lock, detail) {
  const { creative_review, ...plan } = b;
  return digest({ plan, product: p, style: lock, detail });
}

export function auditCreative(b, p, lock, detail) {
  const findings = [];
  const group = (fields, minimum, code, blocking) => {
    const groups = new Map();
    for (const panel of b.panels) {
      if (code === 'repeated_text_layout' && !panel.title && !panel.subtitle) continue;
      const signature = fields.map(k => normalized(panel[k])).join('|');
      if (fields.some(k => !normalized(panel[k]))) continue;
      if (!groups.has(signature)) groups.set(signature, []);
      groups.get(signature).push(panel.index);
    }
    for (const panels of groups.values()) if (panels.length >= minimum)
      findings.push({ code: `${code}:${panels.join('-')}`, panels, fields, blocking });
  };
  if (Array.isArray(detail)) {
    const shots = [...b.panels.map(p => ['主图'+p.index,p]), ...detail.map((p,i) => ['详情'+(p.index || p.slots?.join('-') || i+1),p])];
    for (const [i,[label,panel]] of shots.entries()) {
      const fields = ['angle','distance','focus','pose','composition'];
      const missing = fields.filter(k => typeof panel[k] !== 'string' || !normalized(panel[k]));
      if (missing.length) {
        findings.push({code:'missing_shot:'+label, panels:[label], fields:missing, blocking:true});
        continue;
      }
      for (const [other,prior] of shots.slice(0,i)) {
        const same = fields.filter(k => normalized(panel[k]) === normalized(prior[k]));
        const pose = same.includes('pose') && !/^(静物|无人|无人物|不适用|none|still)$/i.test(panel.pose.trim());
        const silhouette = same.includes('angle') && same.includes('distance') && (pose || same.includes('focus'));
        if (!silhouette && !pose && same.length < 4) continue;
        const blocking = (silhouette && (pose || same.includes('composition'))) || same.length === fields.length;
        findings.push({code:'similar_shot:'+other+'-'+label, panels:[other,label], fields:same, blocking});
      }
    }
  }
  group(['title_position', 'decoration', 'text_product_relation'], 4, 'repeated_text_layout', false);
  group(['angle', 'distance', 'focus', 'composition', 'typography'], 2, 'duplicate_direction', true);
  group(['angle', 'distance', 'focus'], 3, 'repeated_view', false);
  group(['composition', 'visual_focus'], 4, 'repeated_composition', false);
  group(['rhythm'], 6, 'flat_rhythm', false);
  for (let i = 1; i < b.panels.length; i++) {
    const a = b.panels[i - 1], c = b.panels[i];
    if (a.distance === '局部' && c.distance === '局部' && normalized(a.focus) === normalized(c.focus))
      findings.push({ code: `adjacent_detail:${a.index}-${c.index}`, panels: [a.index, c.index], blocking: false });
  }
  for (let i = 1; i + 2 < b.panels.length; i++) {
    const sequence = b.panels.slice(i, i + 3);
    if (sequence.every(x => /局部|特写|close.?up|detail/i.test(x.distance)))
      findings.push({ code: `consecutive_details:${sequence.map(x => x.index).join('-')}`, panels: sequence.map(x => x.index), blocking: false });
  }
  return { digest: creativeDigest(b, p, lock, detail), findings,
    status: findings.some(f => f.blocking) ? 'needs_revision' : 'needs_codex_review',
    note: '由 Codex 审查语义近似、证据和商业表达；只修改问题面板后重跑 audit，不自动套用版式。' };
}

export function validateCreative(b, p, lock, need, detail) {
  for (const panel of b.panels) {
    for (const field of CREATIVE_FIELDS) need(typeof panel[field] === 'string' && panel[field].trim(), `panel.${field} required`);
    const e = panel.angle_evidence;
    need(e && ['observed', 'supported_inference', 'visible_only'].includes(e.mode), 'Angle evidence mode required');
    need(Array.isArray(e.source_ids) && e.source_ids.length > 0 && e.source_ids.every(id => panel.source_ids.includes(id)), 'Angle evidence must reference panel product sources');
    for (const field of ['basis', 'limits']) need(typeof e[field] === 'string' && e[field].trim(), `angle_evidence.${field} required`);
  }
  const audit = auditCreative(b, p, lock, detail);
  need(!audit.findings.some(f => f.blocking), `Creative repetition requires replanning: ${audit.findings.filter(f => f.blocking).map(f => f.code).join(', ')}`);
  const review = b.creative_review;
  need(review?.digest === audit.digest, 'Creative review missing or stale; run audit and review current plan');
  for (const key of CREATIVE_CHECKS) need(review.checks?.[key]?.status === 'pass' && typeof review.checks[key].notes === 'string' && review.checks[key].notes.trim(), `Creative review ${key} must pass with evidence`);
  for (const f of audit.findings) need(review.accepted_repetitions?.some(x => x.code === f.code && typeof x.reason === 'string' && x.reason.trim()), `Resolve creative finding or explain evidence constraint: ${f.code}`);
}

// Keep approved semantic decisions; omit diagnostic fields and numeric layout controls.
export const shotRule = '同一模特可延续，原照标志姿势整套默认只用一次。每次再出现须改变动作、景别、焦点、构图或有依据的视角中的至少两项。换字、换背景、镜像和简单放大不算新镜头。原图仅作商品依据，角度少时在可见面内改变动作和表达，禁止编造背面或部件。白底格遵守平台角色。';
export const shotText = p => [p.angle,p.distance,p.focus,p.pose].filter(Boolean).join('，');
export function panelDirection(panel) {
  return [...new Set([panel.creative_direction, shotText(panel), panel.difference, panel.presentation, panel.composition, `${panel.typography}（${panel.title_position}，${panel.decoration}，${panel.text_product_relation}）`, panel.rhythm, `光线与材质：${panel.lighting_materials}`, `场景物理关系：${panel.scene_physics}`, `视觉主次：${panel.visual_hierarchy}`])].join('；');
}

// Shared execution standard for approved photographic designs.
export const PHOTOGRAPHIC_STANDARD = "默认呈现经过适度修图的真实商业摄影，保留丰富电商排版。品牌色用于商品与信息设计，环境、皮肤及道具保留各自自然颜色，不给全景统一染色。按产品原图区分表面光泽、反射及符合拍摄距离的纹理尺度；不把塑料改成玻璃，不夸大绒毛、毛孔或微纹理，不凭空添加磨损。柔光仍保留曲面转折、接触阴影与材质差异，避免统一高光、蜡质表面、过度磨皮及全景散景。人物仅按已确认方案出现：先明确自然行为和视线，再保留适合景别的肤色变化、发丝层次及衣物受力；不强行添加毛孔、皱纹或污渍。真实空间内的商品、人物及环境遵循一致的光源、透视、遮挡和可信尺度，背景适度虚化但保留空间线索；若为独立放大的商品特写叠加场景，明确其为平面海报组合，避免伪装成同一空间中的巨物。已确认无人场景不得新增人物。用户明确选择插画、卡通或其他风格时按其要求，白底商品图遵守其专属角色。";
