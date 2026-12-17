import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { read, need, hash } from './workflow.mjs';
import { windowTasks, writeHDOnce, hdGate, setHDGate, permitted } from './hd-workflow.mjs';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const marker = (run, job, suffix) => path.join(run, `hd-${job.index}-${job.attempt}-${suffix}.json`);
const optional = file => fs.existsSync(file) ? read(file) : null;

function schedule(run) {
  const { jobs, limit, dispatch } = windowTasks(run, undefined, undefined, null);
  const panels = jobs.map(job => {
    const { index } = job;
    const result = optional(marker(run, job, 'result'));
    const review = optional(marker(run, job, 'review'));
    const failure = optional(marker(run, job, 'failure'));
    const thread = optional(marker(run, job, 'thread'));
    const reservation = optional(marker(run, job, 'dispatch'));
    const dispatch = reservation && { title: reservation.title, display_title: reservation.display_title, reserved_at: reservation.reserved_at };
    const started = optional(marker(run, job, 'started'));
    let state = 'ready';
    if (dispatch) state = 'locate_thread';
    if (thread) state = 'waiting';
    if (optional(marker(run, job, 'deferred'))) state = 'deferred';
    if (started) state = 'running';
    if (failure) state = failure.definitive ? 'failed' : 'unknown';
    if (result) state = ['first_result','detail_scale'].includes(job.delivery_mode) ? 'saved' : review?.verdict || 'needs_review';
    return { index, attempt: job.attempt, state, mode: job.hd_plan.mode, thread, dispatch, started,
      task_path: marker(run, job, 'claim'), image_path: result?.path, reason: failure?.reason,
      saved_at: result && fs.statSync(marker(run, job, 'result')).mtime.toISOString(),
      reviewed_at: review && fs.statSync(marker(run, job, 'review')).mtime.toISOString() };
  });
  need(Number.isInteger(limit) && limit > 0, 'Invalid window limit');
  const active = panels.filter(p => ['locate_thread', 'waiting', 'running', 'unknown'].includes(p.state)).length;
  const window_slots = Math.max(0, Math.min(limit, panels.length) - active);
  const readyMain = panels.filter(p => p.index <= 6 && p.state === 'ready');
  const readyDetail = panels.filter(p => p.index > 6 && p.state === 'ready');
  const next = [];
  let preferDetail = panels.filter(p => p.index <= 6 && p.dispatch).length >
    panels.filter(p => p.index > 6 && p.dispatch).length;
  while (next.length < window_slots && (readyMain.length || readyDetail.length)) {
    const first = preferDetail ? readyDetail : readyMain;
    const second = preferDetail ? readyMain : readyDetail;
    next.push((first.shift() || second.shift()).index);
    preferDetail = !preferDetail;
  }
  return { window_slots, next, panels, dispatch, active };
}

export function quotaLevel(args) {
  const values = ['five-used','week-used'].map(k => String(args[k] ?? '').trim());
  const [five, week] = values.map(v => v && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100 ? 100 - Number(v) : null);
  if (args.event === 'limit' || args.event === 'throttle') return args.event;
  if (five === 0 || week === 0) return 'exhausted';
  if (five == null || week == null) return 'unknown';
  return five < 5 || week < 2 ? 'low' : 'normal';
}

export function checkQuota(run, args) {
  const gate = hdGate(run);
  const level = quotaLevel(args);
  // V4.1.0 single also marked automatic fallback. Only explicit overrides persist.
  const single = gate.manual_single === true || args.single === 'yes';
  const pause = reason => setHDGate(run, {mode:'paused', reason, single, manual_single:single, next:[]});
  if (['limit','throttle','model','stop'].includes(args.event)) return pause(args.event);
  need(!args.event, 'Invalid quota event');
  if (gate.mode === 'paused' && args.resume !== 'yes') return gate;
  const { dispatch, active, panels, next } = schedule(run);
  const ready = panels.filter(p => ['ready','deferred'].includes(p.state));
  if (gate.mode === 'paused' && args.resume === 'yes') fs.rmSync(path.join(run,'hd-paused.json'),{force:true});
  if (!ready.length && !active) return setHDGate(run, {mode:'finish', next:[]});
  if (level === 'exhausted') return pause(level);
  if (level === 'unknown' && dispatch === 'windows' && !single) return pause(level);
  const serial = dispatch === 'sequential' || single || level === 'low';
  if (!serial && ready.some(p => p.state === 'deferred')) return pause('confirm_single');
  const mode = serial ? 'sequential' : 'windows';
  const draining = active && (serial || panels.some(p => p.started?.dispatch === 'sequential' && ['running','unknown'].includes(p.state)));
  const indices = draining ? [] : serial ? [ready[0].index] : next;
  setHDGate(run, {mode:indices.length ? mode : 'wait', reason:level,
    single:serial, manual_single:single, next:indices, expires:Date.now()+120000});
  return hdGate(run);
}

export function windowStatus(run) {
  const { panels, next, dispatch } = schedule(run);
  const gate = hdGate(run);
  const allowed = dispatch === 'windows' ? next.filter(i => permitted(gate, 'windows', i)) : [];
  return { window_slots:allowed.length, next:allowed, panels, mode:gate.mode, reason:gate.reason };
}

export function reserveWindow(run, index, attempt) {
  const { next, panels } = windowStatus(run);
  const panel = panels.find(p => p.index === index && p.attempt === attempt);
  need(panel?.state === 'ready' && next.includes(index), 'Panel already dispatched, unavailable, or window limit reached');
  const [job] = windowTasks(run, index, attempt).jobs;
  const label = job.panel_label || '商品图';
  const displayTitle = `高清子任务 ${String(index).padStart(2, '0')}｜${label}`;
  const title = `${displayTitle} · ${path.basename(run).slice(-8)} · ${attempt}`;
  const taskArgs = `--run "${run}" --index ${index} --attempt ${attempt}`;
  const local = ['scale', 'white_source'].includes(panel.mode);
  const execution = local ? [
    `本格使用 ${panel.mode}。直接执行 node "${cli}" hd-render ${taskArgs}，由脚本生成并登记图片。无需调用生图工具。`,
    '中断后先读取 hd-worker-start 的开工记录和本格结果；结果尚未登记时，在原执行对话用同一任务继续 hd-render。'
  ] : [
    '使用任务声明的工具和 tool_arguments 生成一次。保留完整提示词、参考附件顺序和真实返回文件。若已开工，查询原调用。',
    '优先保存工具实际返回且明确指向本次的本地文件路径。有 output_hint 时按其中的确切路径取回，避免扫描目录。只有 data URL 时，将原响应保存为仅含 image_url 的 JSON；不要把图片数据写入聊天。',
    `用 hd-save ${taskArgs} 加 --image 原图路径 或 --response 响应文件路径，并传 --host-evidence 真实调用依据。若保存中断，恢复同一返回。明确失败用 hd-fail 登记，结果未知继续查原调用。`
  ];
  const prompt = [
    `你负责第 ${index} 张高清图，第 ${attempt} 次任务。只执行这份已领取的任务：${panel.task_path}`,
    `原 run 绝对路径：${run}。CLI 绝对路径：${cli}。所有数据写回此 run。`,
    '只读本编号任务，使用 read-task.mjs 提取完整参数，按工具要求查看必要附件。不加载整套方案、不改文案或提示词、不复审、不自动重试。缺材料或工具时报具体阻碍。',
    '工具限流用 --event throttle，明确用量限制立即执行同一 CLI 的 hd-quota --run "' + run + '" --event limit，报告真实状态。已提交但结果未知时禁止再次生图。',
    `执行前用 node "${cli}" hd-worker-start ${taskArgs}，只在本次开工成功后生成。暂停、低额度保护或已移交时立即停止。已有开工记录只查原调用。`,
    ...execution,
    ...(job.generated_detail ? ['直接保存原件。详情安全裁区和普通 A+ 模块由主窗口按需处理。'] : []),
    ['first_result','detail_scale'].includes(job.delivery_mode)
      ? '保留首个成功回件原件与实际尺寸。整套任务由主对话导出平台用图。最终回复编号、路径和尺寸，或实际失败原因。用户负责审图。'
      : '在本聊天最终回复编号、尝试号和实际保存路径或具体状态。主对话负责旧任务的交付。'
  ].join('\n');
  const reservation = { model:'gpt-6.2-sol', thinking:'low', title, display_title: displayTitle, reserved_at: new Date().toISOString() };
  writeHDOnce(marker(run, panel, 'dispatch'), { ...reservation, prompt });
  return { ...reservation, prompt };
}

export function bindWindow(run, index, attempt, hostId, threadId, origin) {
  need(origin === undefined || origin === 'create_thread', 'Invalid window binding origin');
  const [job] = windowTasks(run, index, attempt).jobs;
  need(optional(marker(run, job, 'dispatch')) && hostId?.trim() && threadId?.trim(), 'Need reservation and actual hostId/threadId');
  const dest = marker(run, job, 'thread');
  const prior = optional(dest);
  if (prior) {
    need(prior.hostId === hostId && prior.threadId === threadId, 'Panel belongs to another thread');
    return prior;
  }
  for (const name of fs.readdirSync(run).filter(n => /^hd-\d+-\d+-thread\.json$/.test(n))) {
    const other = read(path.join(run, name));
    need(other.threadId !== threadId || other.hostId !== hostId, 'Thread already assigned to a panel');
  }
  const thread = { hostId, threadId };
  // Only a binding from this run's creation receipt is eligible for automatic archiving.
  if (origin === 'create_thread') thread.created_for_run = path.basename(run);
  writeHDOnce(dest, thread);
  return thread;
}

const stopBeforeSubmission = gate => gate.mode === 'paused' || gate.reason === 'low';

// Only a proven pre-submission stop can be transferred; retain the original thread receipt.
export function deferWindow(run, index, attempt, evidence) {
  const [job] = windowTasks(run, index, attempt).jobs;
  need(stopBeforeSubmission(hdGate(run)) && evidence?.trim() && optional(marker(run,job,'dispatch')), 'Stopped reservation and evidence required');
  need(!['started','result','failure'].some(key => optional(marker(run,job,key))), 'Recover original submission');
  const record = { evidence, index, attempt };
  writeHDOnce(marker(run,job,'deferred'),record);
  return record;
}

export function startWindow(run, index, attempt) {
  const [job] = windowTasks(run, index, attempt).jobs;
  need(optional(marker(run, job, 'dispatch')), 'Expected a reserved HD panel task');
  need(!optional(marker(run, job, 'result')) && !optional(marker(run, job, 'failure')), 'Recover the existing result or failure');
  need(!optional(marker(run, job, 'deferred')), 'Reserved for sequential recovery');
  if (stopBeforeSubmission(hdGate(run)) && !optional(marker(run, job, 'started'))) {
    deferWindow(run,index,attempt,'Worker stopped before submission');
    throw Error('HD paused; do not submit');
  }
  need(job.tool_arguments.referenced_image_paths.every((p, i) => hash(fs.readFileSync(p)) === job.reference_hashes[i]), 'Claimed reference changed');
  const started = { started_at: new Date().toISOString() };
  writeHDOnce(marker(run, job, 'started'), started);
  return started;
}
