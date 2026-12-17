#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { verifyBundle } from './ahui-main-image-design/scripts/bundle-integrity.mjs';

const id = 'ahui-main-image-design';
const source = fileURLToPath(new URL('./ahui-main-image-design', import.meta.url));

function readVersion(target) {
  const entry = fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8');
  const metadata = entry.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  if (!/^name:\s*["']?ahui-main-image-design["']?\s*$/m.test(metadata ?? '')) {
    throw new Error('目标目录属于其他技能，请核实实际安装位置。');
  }
  const versions = [metadata.match(/^  version:[ \t]*["']?([^"'\s]+)["']?[ \t]*\r?$/m)?.[1]];
  for (const name of ['package.json', 'release-manifest.json', 'bundle-manifest.json']) {
    const file = path.join(target, name);
    if (!fs.existsSync(file)) continue;
    const recorded = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (recorded.name !== id) throw new Error(`目标的 ${name} 属于其他技能。`);
    versions.push(recorded.version);
  }
  const unique = [...new Set(versions.filter(version => version != null))];
  if (unique.length !== 1 || typeof unique[0] !== 'string' ||
      !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(unique[0])) {
    throw new Error('现有技能的版本缺失或不一致，请核实后再更新。');
  }
  return unique[0];
}

function compare(installed, incoming) {
  const numbers = version => version.split('-', 1)[0].split('.').map(BigInt);
  const current = numbers(installed);
  const next = numbers(incoming);
  for (const [index, value] of current.entries()) {
    if (value !== next[index]) return value < next[index] ? -1 : 1;
  }
  return installed.includes('-') ? -1 : 0;
}

function codexTarget() {
  const home = os.homedir();
  const codex = path.join(home, '.codex', 'skills', id);
  const agents = path.join(home, '.agents', 'skills', id);
  const preferred = process.env.CODEX_HOME ? path.resolve(process.env.CODEX_HOME, 'skills', id) : agents;
  const candidates = process.env.CODEX_HOME ? [preferred, agents] : [agents, codex];
  const existing = [...new Set(candidates)].filter(dir => fs.existsSync(path.join(dir, 'SKILL.md')));
  if (existing.length > 1) {
    throw new Error(`发现多份安装。请传入 Codex 当前加载的目录 --target：${existing.join('、')}`);
  }
  return existing[0] ?? preferred;
}

function contains(parent, child) {
  const relative = path.relative(parent, child);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

try {
  const { values } = parseArgs({ options: {
    host: { type: 'string', default: 'codex' },
    target: { type: 'string' },
  } });
  const { host } = values;
  let target = values.target ?? (host === 'codex' ? codexTarget() : undefined);
  if (!target || !path.isAbsolute(target)) {
    throw new Error('请由当前宿主确认实际技能目录，使用 --target 传入绝对路径。');
  }
  target = path.resolve(target);
  if (target === path.parse(target).root || contains(source, target) || contains(target, source)) {
    throw new Error('请选择技能安装目录，避免使用根目录或解包目录。');
  }
  const { manifest } = verifyBundle(source);
  const version = manifest.version;
  if (readVersion(source) !== version || version.includes('-')) throw new Error('分享包版本无效。');
  const existing = fs.lstatSync(target, { throwIfNoEntry: false });
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) {
    throw new Error('目标必须是实际技能目录。');
  }
  const installed = existing && fs.readdirSync(target).length ? readVersion(target) : null;
  const order = installed ? compare(installed, version) : -1;
  if (order >= 0) {
    console.log(JSON.stringify({ status: order === 0 ? 'skipped_same' : 'skipped_newer',
      target, version: installed }, null, 2));
  } else {
    const probe = spawnSync(process.execPath, [path.join(source, 'scripts', 'install.mjs'),
      '--host', host, '--check'], { encoding: 'utf8', windowsHide: true });
    if (probe.status !== 0) throw new Error(probe.stderr || '请检查 Node.js 20+。');
    if (!JSON.parse(probe.stdout).python) throw new Error('请先准备 Python 3.9+ 或指定 AHUI_PYTHON，再运行安装。');
    const args = [path.join(source, 'scripts', 'install.mjs'),
      '--host', host, '--target', target, '--install-deps'];
    if (existing) args.push('--replace');
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr.trim() || '技能安装未完成。');
    if (readVersion(target) !== version || verifyBundle(target).manifest.version !== version) {
      throw new Error('安装后的版本与分享包不一致。');
    }
    console.log(JSON.stringify({ ...JSON.parse(result.stdout),
      status: installed ? 'updated' : 'installed' }, null, 2));
  }
} catch (error) {
  console.error(JSON.stringify({ status: 'needs_attention', message: error.message }));
  process.exitCode = 1;
}
