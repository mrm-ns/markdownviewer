#!/usr/bin/env node
/* ============================================================
 * v1.1.47 自测：「📁 选择目录」= 本地服务器弹系统原生文件夹对话框（BUG.md BUG-02）
 *
 * 运行：node tests/choose_dir_selfcheck.js      退出码 0 = 通过
 * 反向验证：REVERSE=1 时断言全部取反 → 必然出现失败 → 退出码非零
 *
 * 分三段：
 *   A. serve.py 结构约束（静态）：路由、四道闸门、一次性 token、无 shell、main 守卫；
 *   B. 前端调用链（静态）：唯一入口 requestWorkspaceRootPick、自定义头、超时、
 *      手输兜底仍在、无服务器时置灰而不是藏掉；
 *   C. 真实执行 tests/choose_dir_probe.py（动态）：闸门判定 / token / argv / 输出解析 /
 *      编码解码 / monkeypatch 掉的选取·取消·超时·忙碌·锁释放。
 *
 * 为什么 A 之外还要 C：静态断言全绿但 `_loopback_ok('192.168.1.5')` 返回 True 的 bug
 * 照样能通过 —— 只有真的跑一遍才发现（这是本项目「检查器必须反向验证」的同一条口径）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REVERSE = process.env.REVERSE === '1';
const PYTHON = process.env.PYTHON || 'python';

const serveSrc = fs.readFileSync(path.join(ROOT, 'serve.py'), 'utf8');
const filesSrc = fs.readFileSync(path.join(ROOT, 'src', '24-core-files.js'), 'utf8');
const blockSrc = fs.readFileSync(path.join(ROOT, 'src', '31-core-block.js'), 'utf8');
const uiSrc = fs.readFileSync(path.join(ROOT, 'src', '60-ui-init.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const bundled = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');

let checks = 0;
let failures = 0;
function ok(cond, name, extra) {
  checks++;
  const pass = REVERSE ? !cond : !!cond;
  if (pass) {
    console.log('  ✓ ' + name);
  } else {
    failures++;
    console.log('  ✗ ' + name + (extra == null ? '' : '  ← ' + extra));
  }
}
function eq(actual, expected, name) {
  ok(JSON.stringify(actual) === JSON.stringify(expected), name,
    'expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}

// 按花括号配对切出一个顶层函数（跳过字符串 / 注释 / 正则，与 workspace_root_selfcheck 同源）
function sliceFunction(src, name) {
  const re = new RegExp('^  (?:async )?function ' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('找不到函数 ' + name);
  const start = m.index;
  let i = src.indexOf('\n', start) + 1;
  let depth = 1;
  let state = 'code';
  let prevSignificant = '(';
  let inClass = false;
  while (i < src.length && depth > 0) {
    const ch = src[i];
    const next = src[i + 1];
    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'line'; i += 2; continue; }
      if (ch === '/' && next === '*') { state = 'block'; i += 2; continue; }
      if (ch === '/' && /[(,=:[!&|?{};+\-*%<>~^]/.test(prevSignificant)) {
        state = 'regex';
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { state = ch; prevSignificant = ch; i++; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      if (!/\s/.test(ch)) prevSignificant = ch;
    } else if (state === 'line') {
      if (ch === '\n') state = 'code';
    } else if (state === 'block') {
      if (ch === '*' && next === '/') { state = 'code'; i += 2; continue; }
    } else if (state === 'regex') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '[') inClass = true;
      else if (ch === ']') inClass = false;
      else if (ch === '/' && !inClass) { state = 'code'; prevSignificant = '/'; }
    } else {
      if (ch === '\\') { i += 2; continue; }
      if (ch === state) { state = 'code'; prevSignificant = ch; }
    }
    i++;
  }
  return src.slice(start, i);
}

console.log('=== v1.1.47 「选择目录」（服务端弹系统文件夹对话框）自测' +
  (REVERSE ? '（反向验证）' : '') + ' ===\n');

// ============================================================
// A. serve.py：接口存在、四道闸门、一次性 token、不起 shell
// ============================================================
console.log('A. serve.py 接口与闸门');
{
  ok(serveSrc.indexOf("'/api/choose-dir'") >= 0, 'A1 有 POST /api/choose-dir 路由');
  ok(serveSrc.indexOf("'/api/session-token'") >= 0, 'A2 有 GET /api/session-token（一次性 token 签发）');
  eq((serveSrc.match(/DIR_CHOOSER_HEADER\s*=\s*'X-MD-Chooser'/g) || []).length, 1,
    'A3 自定义请求头常量只定义一处（值 X-MD-Chooser）');

  const guard = sliceFunctionLike(serveSrc, '_local_api_guard');
  ok(guard.indexOf('loopback-only') >= 0, 'A4 闸门①：非回环来源直接拒（本机之外谁都进不来）');
  ok(guard.indexOf('bad-host') >= 0, 'A5 闸门②：Host 不是本机名 / 端口不符就拒（防别的本机服务伪装同源）');
  ok(guard.indexOf('bad-origin') >= 0, 'A6 闸门③：Origin 必须是本页（Origin: null 也拒）');
  ok(guard.indexOf('missing-header') >= 0, 'A7 闸门④：缺自定义头就拒（逼出 CORS 预检）');
  ok(guard.indexOf('_loopback_ok') < guard.indexOf('_host_is_loopback'),
    'A8 闸门顺序：最便宜最不可伪造的判定在前');

  const doPost = sliceFunctionLike(serveSrc, 'do_POST');
  ok(doPost.indexOf('/api/choose-dir') >= 0 && doPost.indexOf('/api/export-pdf') >= 0,
    'A9 do_POST 同时路由 export-pdf 与 choose-dir');
  ok(doPost.indexOf('404') >= 0, 'A10 未知 POST 路由走 404（不静默成功）');

  // 闸门挂在**两个本机接口自己身上**（不是 do_POST 里统一加）：
  // 这样任何以后新增的本机接口都不会因为「忘了在 do_POST 里加一行」而裸奔。
  const tokenHandler = sliceFunctionLike(serveSrc, '_handle_session_token');
  ok(/_local_api_guard\(\)/.test(tokenHandler), 'A10b session-token 处理前先过闸门');
  ok(tokenHandler.indexOf('_local_api_guard') < tokenHandler.indexOf('new_dir_token'),
    'A10c 先验来源、再签发 token（顺序反了等于给任何人发票）');
  const handle = sliceFunctionLike(serveSrc, '_handle_choose_dir');
  ok(/_local_api_guard\(\)/.test(handle), 'A10d choose-dir 处理前先过闸门');
  ok(handle.indexOf('_local_api_guard') < handle.indexOf('consume_dir_token'),
    'A10e 闸门 → token 核销 → 弹框（三层顺序不能乱）');
  ok(handle.indexOf('consume_dir_token') < handle.indexOf('choose_directory'),
    'A11 核销在弹框之前（token 无效时绝不能真的弹窗）');

  ok(!/shell\s*=\s*True/.test(serveSrc), 'A13 绝不用 shell=True（脚本走参数数组，不拼命令行）');
  ok(serveSrc.indexOf('os.system') < 0, 'A14 不用 os.system');
  ok(/if __name__ == '__main__':/.test(serveSrc),
    'A15 有 main 守卫（import serve 不会起服务 —— 自测要能安全 import）');
  ok(serveSrc.indexOf('DIR_CHOOSE_TIMEOUT') >= 0, 'A16 对话框有超时上限（线程不会被无限挂住）');
  ok(/timeout\s*=\s*DIR_CHOOSE_TIMEOUT/.test(serveSrc), 'A17 超时真的传给子进程');
  ok(serveSrc.indexOf("'-STA'") >= 0, 'A18 Windows 分支带 -STA（WinForms 必需）');
  ok(serveSrc.indexOf('zenity') >= 0, 'A19 Linux 分支用 zenity');
  ok(serveSrc.indexOf('osascript') >= 0, 'A20 macOS 分支用 osascript');
}

// ============================================================
// B. 前端：唯一入口 + 自定义头 + 超时 + 兜底仍在
// ============================================================
console.log('\nB. 前端调用链');
{
  ok(htmlSrc.indexOf('id="workspace-root-input"') >= 0, 'B0 手输框仍在（唯一兜底，不能删）');
  ok(htmlSrc.indexOf('id="btn-workspace-root-pick"') >= 0, 'B1 抽屉里有「📁 选择」按钮');

  const theme = sliceFunction(uiSrc, 'bindThemeDrawerEvents');
  ok(theme.indexOf("'btn-workspace-root-pick'") >= 0, 'B2 抽屉按钮绑定在设置抽屉功能域里');
  ok(/runWorkspaceRootPick\(/.test(theme), 'B3 抽屉走 runWorkspaceRootPick（与弹层同一实现）');

  const dialog = sliceFunction(blockSrc, 'showWorkspaceRootDialog');
  ok(dialog.indexOf('btn-rename-pick-dir') >= 0, 'B4 弹层里也有「选择目录」');
  ok(/runWorkspaceRootPick\(/.test(dialog), 'B5 弹层同样走 runWorkspaceRootPick');

  const avail = sliceFunction(filesSrc, 'workspacePickerAvailable');
  ok(/location\.protocol/.test(avail), 'B6 可用性按 protocol 判定');
  ok(!/hostname/.test(avail), 'B7 不靠 hostname 判定（用户可换端口 / 反向代理）');

  const req = sliceFunction(filesSrc, 'requestWorkspaceRootPick');
  ok(req.indexOf("'/api/choose-dir'") >= 0, 'B8 请求打到 /api/choose-dir');
  ok(/method:\s*'POST'/.test(req), 'B9 用 POST');
  ok(/getWorkspacePickHeaders\(\)/.test(req), 'B10 请求头来自唯一出口（含自定义头）');
  ok(/WORKSPACE_PICK_CLIENT_TIMEOUT/.test(req), 'B11 客户端自带超时（服务器不响应也不会永远转圈）');
  ok(/normalizeWorkspaceRoot\(data\.path\)/.test(req),
    'B12 服务端返回的路径仍过 normalizeWorkspaceRoot（不信任外部输入）');
  ok(/AbortError/.test(req), 'B13 客户端超时能识别出来（提示「已放弃等待」而不是「没有服务器」）');

  const consts = /WORKSPACE_PICK_CLIENT_TIMEOUT = (\d+)/.exec(filesSrc);
  const serverTimeout = /DIR_CHOOSE_TIMEOUT[^\n]*'(\d+)'/.exec(serveSrc);
  ok(!!consts && !!serverTimeout && Number(consts[1]) > Number(serverTimeout[1]) * 1000,
    'B14 客户端等得比服务端久（先让服务器自己收摊，前端才不会先报错）');

  const fail = sliceFunction(filesSrc, 'describeWorkspacePickFailure');
  ['file-protocol', 'no-server', 'forbidden', 'no-zenity', 'unsupported-platform',
    'timeout', 'busy', 'bad-token', 'cancelled'].forEach(function (r) {
      ok(fail.indexOf("'" + r + "'") >= 0, 'B15 失败原因覆盖 ' + r + '（措辞只有一个出口）');
    });

  const run = sliceFunction(blockSrc, 'runWorkspaceRootPick');
  ok(run.indexOf("'cancelled'") >= 0, 'B16 取消静默（不弹错、不改值）');
  ok(/onPicked/.test(run), 'B17 成功结果交回调用方（不在这里写 localStorage）');

  const mark = sliceFunction(blockSrc, 'markWorkspacePickButton');
  ok(/disabled/.test(mark), 'B18 不可用时置灰（§6.4：不要把入口藏掉）');
  ok(/title/.test(mark), 'B19 置灰时 title 讲清原因');

  ok(bundled.indexOf('/api/choose-dir') >= 0, 'B20 拼接产物里有该调用（别忘了 --bundle）');
  eq((bundled.match(/^  function requestWorkspaceRootPick\(/gm) || []).length, 1,
    'B21 requestWorkspaceRootPick 只有一个定义');
}

// ============================================================
// C. 真实执行 Python 探针（动态行为）
// ============================================================
console.log('\nC. serve.py 行为（真实执行 tests/choose_dir_probe.py）');
{
  const probe = path.join(ROOT, 'tests', 'choose_dir_probe.py');
  const res = spawnSync(PYTHON, [probe], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  if (res.error || res.status !== 0) {
    const detail = (res.stderr || String(res.error || '')).trim().split('\n').slice(-4).join(' | ');
    ok(false, 'C0 探针能跑起来（python ' + PYTHON + '）', detail.slice(0, 400));
  } else {
    let payload = null;
    try {
      payload = JSON.parse(String(res.stdout).trim().split('\n').pop());
    } catch (e) {
      payload = null;
    }
    ok(!!payload && Array.isArray(payload.checks), 'C0 探针输出可解析的 JSON 结果');
    const list = (payload && payload.checks) || [];
    ok(list.length >= 60, 'C1 探针覆盖足够多的断言（' + list.length + ' 条）');
    list.forEach(function (c) {
      eq(c.actual, c.expected, 'C ' + c.name);
    });
  }
}

function sliceFunctionLike(src, name) {
  const re = new RegExp('^    def ' + name + '\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('找不到方法 ' + name);
  const start = m.index;
  // Python 方法体按缩进划分：下一个「缩进 <= 4 且非空」的行就是边界
  const lines = src.slice(start).split('\n');
  let out = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.trim() === '') { out.push(ln); continue; }
    const indent = ln.length - ln.replace(/^\s+/, '').length;
    if (indent <= 4) break;
    out.push(ln);
  }
  return out.join('\n');
}

console.log('\n' + (failures ? '✗ 失败 ' + failures + ' / ' + checks + ' 项'
  : '✓ 全部通过（' + checks + ' 项）'));
process.exit(failures ? 1 : 0);
