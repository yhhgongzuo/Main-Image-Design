// The production sheet and the customer-facing reading order have different geometry.
const requireValue = (condition, message) => { if (!condition) throw Error(message); };
const text = value => typeof value === 'string' && value.trim();
const sum = list => list.reduce((total, value) => total + value, 0);

const sheetRatios = new Map([['2:3', 2/3], ['3:4', 3/4], ['1:1', 1], ['3:2', 3/2]]);

function detailSheet(layout, slots, aspects, verticalColumns, aplusCanvasRatio) {
  const items = slots.map((_, i) => i + 1);
  const firstIsWideHeader = aspects[0] > 1.4 && aspects.length > 1 && aspects.slice(1).every(a => a >= 0.9 && a <= 1.2);
  let groups;
  if (aplusCanvasRatio) {
    groups = [[1, 4], [2, 5], [3, 6]];
  } else if (verticalColumns) {
    groups = [[1, 3, 5], [2, 4, 6]];
  } else if (layout.groups != null) {
    groups = layout.groups;
    requireValue(Array.isArray(groups) && groups.length && groups.every(row => Array.isArray(row) && row.length) &&
      JSON.stringify(groups.flat()) === JSON.stringify(items), '母版按行分组须依次覆盖全部图位');
  } else {
    groups = firstIsWideHeader ? [[1]] : [];
    const columns = items.length <= 3 && aspects.every(a => a >= 2.5) ? 1 :
      items.length >= 5 && aspects.every(a => a < 0.9) ? 3 : 2;
    for (let i = firstIsWideHeader ? 1 : 0; i < items.length; i += columns) groups.push(items.slice(i, i + columns));
  }
  const offered = layout.canvas_ratios || ['2:3', '1:1', '3:2'];
  requireValue(Array.isArray(offered) && offered.length && offered.every(r => sheetRatios.has(r)), '填写生图工具可用的母版比例');
  const columns = aplusCanvasRatio ? [[1, 2, 3], [4, 5, 6]] : verticalColumns ? [[1, 2], [3, 4], [5, 6]] : undefined;
  const rowWidths = groups.map(row => sum(row.map(i => aspects[i-1])));
  const columnHeights = columns?.map(column => sum(column.map(i => 1/aspects[i-1])));
  const idealRatio = columns ? columns.length / Math.max(...columnHeights) : 1 / sum(rowWidths.map(w => 1/w));
  const fit = ratio => Math.min(ratio/idealRatio, idealRatio/ratio);
  if (aplusCanvasRatio) requireValue(offered.includes(aplusCanvasRatio), 'A+ 六屏小样需要生图工具支持母版宽高比 ' + aplusCanvasRatio);
  const canvasRatio = aplusCanvasRatio || [...offered].sort((a,b) => fit(sheetRatios.get(b)) - fit(sheetRatios.get(a)))[0];
  const ratio = sheetRatios.get(canvasRatio);
  let top = 0;
  // Store crop regions in phone reading order, independent of the physical rows.
  const regions = columns ? columns.flatMap((column, c) => {
    let edge = 0;
    const width = 1 / columns.length;
    return column.map(i => {
      const height = 1 / aspects[i-1] / columnHeights[c];
      const bounds = [c * width, edge, (c+1) * width, Math.min(1, edge + height)];
      edge += height;
      return {items:[i], aspect:width*ratio/height, bounds};
    });
  }) : groups.flatMap((row, r) => {
    const height = idealRatio / rowWidths[r];
    let left = 0;
    const result = row.map(i => {
      const width = aspects[i-1] / rowWidths[r];
      const bounds = [left, top, left+width, top+height].map(v => Math.min(1, v));
      left += width;
      return {items:[i], aspect:width*ratio/height, bounds};
    });
    top += height;
    return result;
  });
  return {mode:layout.mode, sheet:true, groups, ...(columns ? {columns} : {}),
    ...(aplusCanvasRatio ? {aplus_columns:true} : {}), reason:layout.reason, join:layout.join || '',
    canvas_ratio:canvasRatio, ratio, ideal_ratio:idealRatio, expected_padding:1-fit(ratio), regions};
}

export function planDetailLayout(plan, profile, listing, contract, domesticContinuous = false) {
  const slots = profile.detail, layout = plan.layout;
  requireValue(layout && ['continuous','modules'].includes(layout.mode) && text(layout.reason), '详情方案需要平台排版模式及依据');
  const groups = layout.groups;
  const sheet = ['3.20', '3.21', '3.26'].includes(contract);
  if (!sheet) requireValue(Array.isArray(groups) && groups.length && groups.every(row => Array.isArray(row) && row.length) &&
    JSON.stringify(groups.flat()) === JSON.stringify(slots.map((_, i) => i + 1)), 'groups 必须按买家阅读顺序完整覆盖图位一次');
  const continuous = layout.mode === 'continuous';
  requireValue(!profile.aplus_canvas_ratio || continuous, 'A+ 六屏使用连续排版，上传模块另行登记');
  requireValue(!continuous || ((profile.aplus_canvas_ratio || !slots.some(s => s.module)) &&
    (sheet || groups.length <= 2) && slots.every(s => s.width === slots[0].width)), '连续页仅适用于同宽详情位');
  if (continuous) requireValue(text(layout.join), '写明栏尾接栏首、上下阅读的背景和动作衔接');
  const mainText = new Set(listing.panels.flatMap(p => [p.buyer_question,p.objective,p.title,p.subtitle]).filter(Boolean).map(s => s.trim()));
  const additions = new Set();
  for (const p of (plan.sections || plan.panels)) {
    requireValue(text(p.listing_overlap) && text(p.visual_evidence) && text(p.transition), '说明与主图的关系、新增画面证据及上下段衔接');
    const ids = p.compared_listing;
    requireValue(Array.isArray(ids) && ids.length && ids.every(id => listing.panels.some(m => m.index === id)), '请列出已对照的主图编号');
    const answer = p.new_answer.trim();
    requireValue(!mainText.has(answer) && !additions.has(answer), '详情重复已有答案，请合并或更换证据');
    additions.add(answer);
  }
  const aspects = slots.map(s => s.width / s.height);
  if (sheet) return detailSheet(layout, slots, aspects, domesticContinuous && slots.length === 6, profile.aplus_canvas_ratio);
  const regions = [];
  let ratio;
  if (continuous) {
    const heights = groups.map(group => sum(group.map(i => 1 / aspects[i-1])));
    const height = Math.max(...heights);
    ratio = groups.length / height;
    groups.forEach((items,i) => regions.push({items, aspect:1/heights[i], bounds:[i/groups.length,0,(i+1)/groups.length,heights[i]/height]}));
  } else {
    const widths = groups.map(group => sum(group.map(i => aspects[i-1])));
    const height = sum(widths.map(w => 1/w));
    ratio = 1/height;
    let top = 0;
    groups.forEach((group,r) => {
      const bottom = top + 1/widths[r]/height;
      let left = 0;
      for (const i of group) {
        const right = left + aspects[i-1]/widths[r];
        regions.push({items:[i],aspect:aspects[i-1],bounds:[left,top,right,bottom]});
        left = right;
      }
      top = bottom;
    });
  }
  return {mode:layout.mode, groups, reason:layout.reason, join:layout.join || '', ratio, regions};
}

export function productionPrompt(layout) {
  const geometry = layout.regions.map(({items,bounds}) => ({内容段:items,区域:bounds}));
  if (layout.aplus_columns) return [
    '一次用 AI 完成一张 Amazon A+ 六屏母版，画布宽高比 '+layout.canvas_ratio+'。等宽两列，等高三行。只需沿中央竖切一刀，并在三分之一和三分之二处横切两刀。每格是独立可读的横图。',
    '左列从上到下 01、02、03；右列从上到下 04、05、06。页面按 01→06 纵向阅读。每列先按一张长画面构图，连续台面、光影或底纹自然穿过上下逻辑切线。03 底部和 04 顶部使用事先约定的换列过渡。',
    '切线只穿过背景。商品关键结构、人物脸部、动作接触点和全部文字在单屏内完整。格间无白缝、分框或编号，两侧留同质背景供高清扩宽。手机宽度下保持标题和标注可读。',
    '按页面编号的区域（左、上、右、下） '+JSON.stringify(geometry)+'。整体衔接 '+layout.join,
  ].join('\n');
  if (layout.columns) return [
    '一次用 AI 完成一张详情母版，画布宽高比 '+layout.canvas_ratio+'。设计三条彼此独立的竖长画面，每列内从上往下连读，再换到右边一列。',
    '母版物理位置：左列上1下2，中列上3下4，右列上5下6。上排1、3、5，下排2、4、6。手机详情页依次阅读1→2→3→4→5→6。数字只是定位，不印在图上。',
    '每列先按一张长画面构图，上下共享台面、连续背景或动作走向。列中只有隐形裁切位置，画面、光影和背景可延续；切点不穿过标题、标注、手部接触点或商品关键部位。避免六张独立海报、横分隔线、重复的台座收口与重新起底。列间也无可见框线或白缝。每列两侧留少量可延续的背景，主体、手部接触点、标注和装饰框离开栏线。',
    '每个逻辑屏按本身确认的文案与画面任务排版。沿相邻屏的说明衔接环境和景别，特别处理第二屏接第三屏、第四屏接第五屏。',
    '按手机编号的逻辑区域（左、上、右、下） '+JSON.stringify(geometry)+'。整体衔接 '+layout.join,
  ].join('\n');
  if (layout.sheet) return [
    '一次用 AI 完成整张详情小样母版，画布宽高比 '+layout.canvas_ratio+'。按从左到右、从上到下阅读，逐行图位 '+JSON.stringify(layout.groups)+'。',
    '每格是已经排版完成的整张画面。用同一背景或接近的光影承接下一格。主体、文字、手部动作和标注留在各格安全范围内，切线只穿过背景；边缘保留自然可延展的背景。',
    '使用全幅，格与格紧邻，无外框、白缝、外部补边和编号。各格可近似平台比例，实际上传像素在高清阶段处理。',
    '归一化切线范围（左、上、右、下） '+JSON.stringify(geometry)+'。'+(layout.join ? '阅读衔接 '+layout.join : ''),
  ].join('\n');
  const rule = layout.mode === 'continuous'
    ? '按栏阅读：每栏从顶到底连续排版，左栏读完接右栏。双栏时全板只有中央一条纵切线。栏内各段共用场景和背景，可跨逻辑段落，无横隔线、方格海报或上下补边。接点：'+layout.join
    : '按模块目标比例独立构图，模块边界清晰，按排定图位和阅读顺序排列。';
  return rule+'\n有效制作画布宽/高='+layout.ratio+'，各内容区域归一化坐标 '+JSON.stringify(geometry)+'。标题、商品、过渡背景要实际占用对应画幅。';
}

export function readingGeometry(layout, slots, meta, measured, separate=false) {
  requireValue(measured?.content_checked === true && Array.isArray(measured.boxes) && measured.boxes.length === layout.regions.length,
    '请查看回件真实内容、栏内连续性与图位边缘，再提交实测 boxes 和 content_checked:true');
  const boxes = measured.boxes;
  for (const [i,box] of boxes.entries()) {
    requireValue(Array.isArray(box) && box.length===4 && box.every(Number.isInteger), '裁区需为四个整数像素坐标');
    const [l,t,r,b] = box;
    requireValue(l>=0 && t>=0 && r<=meta.width && b<=meta.height && r>l && b>t &&
      boxes.slice(0,i).every(([x,y,X,Y])=>r<=x || X<=l || b<=y || Y<=t), '裁区为空、重叠或越界');
    requireValue(Math.abs((r-l)/(b-t)/layout.regions[i].aspect-1)<=0.02,
      '实际内容比例偏离已确认图位，不能补边送审。保留回件，改用分栏或分模块生成。');
  }
  if (!separate) {
    const left=Math.min(...boxes.map(b=>b[0])), top=Math.min(...boxes.map(b=>b[1]));
    const w=Math.max(...boxes.map(b=>b[2]))-left, h=Math.max(...boxes.map(b=>b[3]))-top;
    requireValue(Math.abs(w/h/layout.ratio-1)<=0.025,'有效内容合板的比例与已确认排布不符');
    boxes.forEach(([l,t,r,b],i)=>{
      const actual=[(l-left)/w,(t-top)/h,(r-left)/w,(b-top)/h];
      requireValue(actual.every((value,j)=>Math.abs(value-layout.regions[i].bounds[j])<=0.025),
        '实测区域的位置或阅读顺序与已确认排版不符');
    });
  }
  const width = Math.max(...boxes.map(b=>b[2]-b[0]));
  const targets = [];
  let bottom = 0;
  for (const s of slots) {
    const top = bottom;
    bottom += width*s.height/s.width;
    targets.push([0,Math.round(top),width,Math.round(bottom)]);
  }
  const destinations = layout.regions.map(({items})=>[0,targets[items[0]-1][1],width,targets[items.at(-1)-1][3]]);
  // Cuts may move relative to upload boundaries, and are specified on the assembled proof.
  let segments = targets;
  if (measured.hd_cuts != null) {
    const cuts = measured.hd_cuts;
    requireValue(layout.mode==='continuous' && Array.isArray(cuts) && cuts.length===slots.length-1 &&
      cuts.every((v,i)=>Number.isInteger(v) && v>(cuts[i-1]||0) && v<Math.round(bottom)), '高清切点需为单列小样上依次递增的 Y 像素');
    const edges = [0,...cuts,Math.round(bottom)];
    segments = slots.map((_,i)=>[0,edges[i],width,edges[i+1]]);
  }
  return {width,height:Math.round(bottom),destinations,segments,upload_boxes:targets};
}
