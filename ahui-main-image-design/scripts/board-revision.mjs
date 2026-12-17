import fs from 'node:fs';
import path from 'node:path';
import { need, hash, imageIO } from './workflow.mjs';
import { patchPlan } from './local-edit.mjs';

export function boardScope(request, sample) {
  if (request.scope === 'whole') {
    need(!request.regions?.length, '整版重做与局部选区冲突，请按用户指定范围选择一种方式');
    return [];
  }
  if (request.style_change === true && !request.scope && !request.regions?.length) return [];
  need(!request.sync_suite, '主图与详情整套联动仅适用于整版重做');
  const regions = request.regions;
  need(Array.isArray(regions) && regions.length, '整版重做请填 scope=whole，点名修改请给出整板坐标 regions');
  const { width, height } = sample;
  for (const {panel, polygon, change} of regions) {
    const x = (panel-1)%2 * width/2, y = Math.floor((panel-1)/2)*height/3;
    const box = sample.boxes ? sample.boxes[panel-1] : panel<=6 && [x,y,x+width/2,y+height/3];
    need(Number.isInteger(panel) && panel>0 && box && typeof change==='string' && change.trim() &&
      Array.isArray(polygon) && polygon.length>=3 && polygon.every(p => Array.isArray(p) && p.length===2 &&
      p.every(Number.isInteger) && p[0]>=box[0] && p[0]<box[2] && p[1]>=box[1] && p[1]<box[3]),
      '指定整板内对应编号的修改区域和修改内容');
  }
  return regions;
}

export function samplePatch(run, sample, regions, capability, original, request) {
  const local_edit = patchPlan(run, {base:sample.image_path, boxes:sample.boxes, regions, capability,
    original, request:request.user_request, guidance:request.design_guidance});
  return {tool:capability.tool, capability, local_edit, base_sha256:sample.sha256, status:'awaiting_region_edits'};
}

export function boardTask(sample, capability, images, prompt, request) {
  need(!request.regions?.length, '局部修改只能提交裁片');
  need(images.length && images.length <= (capability.max_reference_images ?? Infinity), '请精简本版商品依据，禁止拆格生成');
  const instruction = '重新设计整张母版，保留本品身份、图位角色和准确文案。';
  return {tool:capability.tool, capability, task_role:'composite', status:'awaiting_native_result',
    max_calls:1, output_count:1, automatic_split:false, retries:0, regions:[], base_sha256:sample.sha256,
    reference_hashes:images.map(p=>hash(fs.readFileSync(p))),
    tool_arguments:{prompt:[prompt,instruction,'本轮要求（不上图）'+request.user_request.message,
      '仅执行属于本母版的改动，未点名的文字、角色和产品事实按已确认记录。只返回一张完整合集，不单出任何一格。'].join('\n'),
      referenced_image_paths:images, transparent_background:false}};
}

export function boardResult(run, claim, image, name) {
  const paths = claim.tool_arguments.referenced_image_paths;
  const [incoming,...refs] = imageIO({action:'inspect', files:[image,...paths]});
  need(refs.every((v,i)=>v.sha256===claim.reference_hashes[i] && v.pixel_sha256!==incoming.pixel_sha256),
    '整版回件重复或附件已变');
  if (!claim.regions.length) return image;
  // Only previously claimed V4.2.0 whole-board edits carry nonempty regions here.
  const destination = path.join(run, name+'-'+incoming.sha256+'.png');
  const merged = imageIO({action:'board_regions', base:paths[0], source:image, regions:claim.regions, destination});
  need(merged.pixel_sha256!==refs[0].pixel_sha256,'指定区域没有变化，保留原稿');
  return destination;
}
