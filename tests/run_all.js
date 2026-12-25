#!/usr/bin/env node
/* ============================================================
 * v1.1.44 统一测试入口：一次跑完 tests/*_selfcheck.js + tools/test_table_cells.js
 *
 * 运行：
 *   node tests/run_all.js               # 正向 11 项 → 再跑反向（REVERSE=1）
 *   node tests/run_all.js --no-reverse  # 只跑正向，并明确报告反向通道已禁用
 *   node tests/run_all.js -v            # 额外打印子进程完整输出（默认只打印摘要）
 *
 * 反向协议有两种，runner 必须分别识别，不能把有效反向误判成「未跑反向 / 意外通过」：
 *
 *   A. 断言取反协议（8 个）：choose_dir / code_toolbar / file_menu_write / file_trash /
 *      layer_stack / print_css / workspace_root / tools/test_table_cells。REVERSE=1 时断言全部取反，
 *      实现正确就必然出现断言失败 → 退出码非零。
 *
 *   B. 自检反转协议（1 个）：tests/file_menu_rename_selfcheck.js。断言同样取反，
 *      预期断言全部失败；但**自检成功时脚本以退出码 0 结束**，并打印
 *      「反向验证通过：检查器确实会失败」。退出码 0 在这里是**通过信号**，
 *      判定必须同时看标记与失败计数，绝不能只看退出码。
 *
 * 判定规则：
 *   正向：exit 0 → 通过；exit≠0 → 失败（点名断言）；error/signal/timeout/无退出码 → 进程异常。
 *   反向 A：exit≠0 且有断言失败证据（失败计数 > 0）→ 有效；
 *          exit=0 → 反向无效（取反后仍全绿，等于没检查）；
 *          exit≠0 但无失败证据 → 反向异常（多半是崩溃，不是断言失败）。
 *   反向 B：exit=0 +「反向验证通过」标记 + 失败计数 > 0 → 有效；其余 → 反向自检失败。
 *   任一失败 / 异常 / 信号终止 → 整体非零退出。
 *
 * 未声明 REVERSE=1 通道的脚本（code_lang_picker / insert_kinds / table_editor）
 * 不执行反向，并在汇总里明确写「未跑反向」。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TESTS_DIR = __dirname;
const TOOLS_SCRIPT = 'tools/test_table_cells.js';
const PER_RUN_TIMEOUT_MS = Number(process.env.RUN_ALL_TIMEOUT_MS) || 180000;

// 已知脚本（顺序固定，便于汇总稳定）。新增 selfcheck 会自动追加到末尾。
const REQUIRED_SCRIPTS = [
  'tests/choose_dir_selfcheck.js',
  'tests/code_lang_picker_selfcheck.js',
  'tests/code_toolbar_selfcheck.js',
  'tests/file_menu_rename_selfcheck.js',
  'tests/file_menu_write_selfcheck.js',
  'tests/file_trash_selfcheck.js',
  'tests/insert_kinds_selfcheck.js',
  'tests/layer_stack_selfcheck.js',
  'tests/print_css_selfcheck.js',
  'tests/table_editor_selfcheck.js',
  'tests/workspace_root_selfcheck.js',
  TOOLS_SCRIPT,
];

const DISPLAY_NAMES = {
  'tests/choose_dir_selfcheck.js': '「📁 选择目录」：本地服务器弹系统文件夹对话框（v1.1.47）',
  'tests/code_lang_picker_selfcheck.js': '代码块「更改类型」选择面板（v1.1.34）',
  'tests/code_toolbar_selfcheck.js': '代码块工具条（复制 / 徽标 / 折行，v1.1.40）',
  'tests/file_menu_rename_selfcheck.js': '文档列表右键菜单 + 重命名真改磁盘（v1.1.38）',
  'tests/file_menu_write_selfcheck.js': '笔记库写操作（新建 / 移动，v1.1.39）',
  'tests/file_trash_selfcheck.js': '删除文件走 .trash/ 回收站（v1.1.42）',
  'tests/insert_kinds_selfcheck.js': '右键插入「表格」与「注释块」（v1.1.32）',
  'tests/layer_stack_selfcheck.js': '键盘 / Esc 统一层栈（v1.1.43）',
  'tests/print_css_selfcheck.js': '打印样式：@media print 隐藏界面 + 正文适配纸张（v1.1.48）',
  'tests/table_editor_selfcheck.js': '表格可视化编辑（加行列，v1.1.33）',
  'tests/workspace_root_selfcheck.js': '系统绝对路径：工作区根路径录入与拼接（v1.1.47）',
  'tools/test_table_cells.js': '表格单元格就地编辑（v1.1.31）',
};

// 自检反转协议的标记（脚本在反向自检成功时打印）
const SELF_CHECK_MARKER = /反向验证通过/;

// ---------- 参数 ----------
const argv = process.argv.slice(2);
let reverseEnabled = true;
let verbose = false;
for (const arg of argv) {
  if (arg === '--no-reverse') reverseEnabled = false;
  else if (arg === '-v' || arg === '--verbose') verbose = true;
  else if (arg === '-h' || arg === '--help') {
    console.log('用法：node tests/run_all.js [--no-reverse] [-v|--verbose]');
    console.log('  --no-reverse  只跑正向检查，并明确报告反向通道已禁用');
    console.log('  -v, --verbose 打印每个子进程的完整输出（默认只打印摘要与失败断言）');
    console.log('  RUN_ALL_TIMEOUT_MS  单个脚本超时毫秒数（默认 180000）');
    process.exit(0);
  } else {
    console.error('未知参数：' + arg);
    console.error('用法：node tests/run_all.js [--no-reverse] [-v|--verbose]');
    process.exit(2);
  }
}

// ---------- 发现脚本 ----------
function discoverScripts() {
  const dirNames = fs.readdirSync(TESTS_DIR)
    .filter((name) => /_selfcheck\.js$/.test(name))
    .map((name) => 'tests/' + name);
  const byName = new Map();
  for (const s of REQUIRED_SCRIPTS) byName.set(s, s);
  const extras = dirNames.filter((s) => !byName.has(s)).sort();
  const missing = REQUIRED_SCRIPTS.filter((s) => s !== TOOLS_SCRIPT && !dirNames.includes(s));
  if (missing.length) {
    console.error('缺少必需的自检脚本：' + missing.join(', '));
    process.exit(2);
  }
  if (!fs.existsSync(path.join(ROOT, TOOLS_SCRIPT))) {
    console.error('缺少必需脚本：' + TOOLS_SCRIPT);
    process.exit(2);
  }
  return REQUIRED_SCRIPTS.concat(extras);
}

// ---------- 反向通道探测 ----------
// 只读源码，不改任何被测文件。协议 B 通过「脚本自己会打印反向验证通过」识别。
function detectReverse(script) {
  let source;
  try {
    source = fs.readFileSync(path.join(ROOT, script), 'utf8');
  } catch (err) {
    return { supported: false, reason: '源码读取失败：' + err.message };
  }
  if (!/process\.env\.REVERSE/.test(source)) {
    return { supported: false, reason: '脚本未声明 REVERSE=1 通道' };
  }
  return {
    supported: true,
    // 协议 B 的判据：标记必须出现在**实际打印**的语句里（console.log），
    // 只在文件头注释里提到「反向验证通过」的脚本不能算（否则会误判成自检反转协议）。
    protocol: /console\.log\([^\n;]*反向验证通过/.test(source) ? 'self-check' : 'flip',
  };
}

// ---------- 环境清理 ----------
// 外部环境里的 REVERSE / MUTATE_* 会污染正反向判定，子进程一律重新构造环境。
const ambientStripped = Object.keys(process.env)
  .filter((key) => key === 'REVERSE' || /^MUTATE_/.test(key))
  .sort();

function childEnv(mode) {
  const env = Object.assign({}, process.env);
  delete env.REVERSE;
  for (const key of Object.keys(env)) {
    if (/^MUTATE_/.test(key)) delete env[key];
  }
  if (mode === 'reverse') env.REVERSE = '1';
  return env;
}

// ---------- 运行 ----------
function runScript(script, mode) {
  const started = Date.now();
  const res = spawnSync(process.execPath, [path.join(ROOT, script)], {
    cwd: ROOT,
    env: childEnv(mode),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: PER_RUN_TIMEOUT_MS,
  });
  const timedOut = Boolean(res.error && res.error.code === 'ETIMEDOUT');
  return {
    script,
    mode,
    status: res.status,
    signal: res.signal || null,
    error: res.error || null,
    timedOut,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    elapsedMs: Date.now() - started,
  };
}

// ---------- 输出解析 ----------
function maxMatch(text, patterns) {
  let best = 0;
  for (const source of patterns) {
    const re = new RegExp(source.source, 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > best) best = n;
    }
  }
  return best;
}

function parseCounts(text) {
  return {
    checks: maxMatch(text, [
      /共\s*(\d+)\s*项/,
      /通过[（(]?\s*(\d+)\s*项/,
      /(\d+)\s*项检查/,
      /(\d+)\s*项断言/,
    ]),
    failed: maxMatch(text, [
      /失败\s*(\d+)\s*项/,
      /失败\s*(\d+)\s*\/\s*\d+\s*项/,
      /(\d+)\s*项失败/,
    ]),
  };
}

function collectFailureLines(text, limit) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.indexOf('✗') >= 0)
    .map((line) => line.trim())
    .slice(0, limit || 8);
}

function processOutcome(result) {
  if (result.timedOut) {
    return { ok: false, kind: 'process', label: '超时（' + PER_RUN_TIMEOUT_MS + 'ms，进程被终止）' };
  }
  if (result.error) {
    return { ok: false, kind: 'process', label: '进程错误：' + result.error.message };
  }
  if (result.signal) {
    return { ok: false, kind: 'process', label: '被信号终止（' + result.signal + '）' };
  }
  if (result.status === null) {
    return { ok: false, kind: 'process', label: '无退出码（异常终止）' };
  }
  return null;
}

function classifyPositive(result) {
  const bad = processOutcome(result);
  if (bad) return bad;
  const counts = parseCounts(result.stdout + '\n' + result.stderr);
  if (result.status === 0) {
    return {
      ok: true,
      kind: 'positive',
      label: '通过' + (counts.checks ? '（' + counts.checks + ' 项）' : ''),
      counts,
    };
  }
  const assertionLines = collectFailureLines(result.stdout);
  if (assertionLines.length === 0) {
    // 没有断言失败证据的非零退出：多半是崩溃 / 被信号终止（Windows 下 SIGTERM
    // 会结算成 exit 1、没有 signal 标记），不能当成“断言失败”上报。
    return {
      ok: false,
      kind: 'process',
      label: '进程异常（非零退出 ' + result.status + '，无断言失败证据）',
      detail: result.stderr.trim()
        ? result.stderr.trim().split(/\r?\n/).slice(-6)
        : ['stdout/stderr 均无 ✗ 断言失败行，疑似崩溃或被信号终止'],
    };
  }
  return {
    ok: false,
    kind: 'assert',
    label: '失败（exit ' + result.status + (counts.failed ? '，' + counts.failed + ' 项断言失败' : '') + '）',
    assertionLines,
  };
}

function classifyReverse(result, meta) {
  const bad = processOutcome(result);
  if (bad) return bad;
  const counts = parseCounts(result.stdout + '\n' + result.stderr);

  // 协议 B：自检反转 —— 断言全红，但自检以 0 退出并打印通过标记。
  if (meta.protocol === 'self-check') {
    const marker = SELF_CHECK_MARKER.test(result.stdout);
    if (result.status === 0 && marker && counts.failed > 0) {
      return {
        ok: true,
        kind: 'reverse',
        label: '反向有效（自检反转协议：' + counts.failed + ' 项断言按预期失败，exit=0，已打印通过标记）',
        counts,
      };
    }
    if (result.status !== 0) {
      return {
        ok: false,
        kind: 'assert',
        label: '反向自检失败（exit ' + result.status + '，检查器没能自证会失败）',
        assertionLines: collectFailureLines(result.stdout),
        detail: result.stderr.trim() ? result.stderr.trim().split(/\r?\n/).slice(-6) : null,
      };
    }
    return {
      ok: false,
      kind: 'assert',
      label: marker
        ? '反向自检异常（有通过标记但失败计数为 0）'
        : '反向自检异常（exit=0 但没有打印「反向验证通过」标记）',
      assertionLines: collectFailureLines(result.stdout),
    };
  }

  // 协议 A：断言取反 —— 预期非零退出，且必须能看到断言失败证据。
  if (result.status !== 0 && counts.failed > 0) {
    return {
      ok: true,
      kind: 'reverse',
      label: '反向有效（断言取反后 ' + counts.failed + ' 项失败，exit=' + result.status + '）',
      counts,
    };
  }
  if (result.status === 0) {
    return {
      ok: false,
      kind: 'assert',
      label: '反向无效（断言取反后仍然全绿，等于没有检查）',
      assertionLines: collectFailureLines(result.stdout),
    };
  }
  return {
    ok: false,
    kind: 'assert',
    label: '反向异常（exit=' + result.status + ' 但没有任何断言失败证据，疑似崩溃）',
    detail: result.stderr.trim()
      ? result.stderr.trim().split(/\r?\n/).slice(-6)
      : collectFailureLines(result.stdout),
  };
}

// ---------- 报告 ----------
function printRunResult(result, outcome, index, total) {
  const modeLabel = result.mode === 'positive' ? '正向' : '反向';
  const display = DISPLAY_NAMES[result.script] || result.script;
  console.log('\n[' + modeLabel + ' ' + (index + 1) + '/' + total + '] ' + display);
  console.log('  脚本：' + result.script);
  console.log('  结果：' + outcome.label + '（' + result.elapsedMs + 'ms）');
  if (outcome.assertionLines && outcome.assertionLines.length) {
    console.log('  失败断言：');
    for (const line of outcome.assertionLines) console.log('    ' + line);
  }
  if (outcome.detail) {
    console.log('  详情：');
    for (const line of outcome.detail) console.log('    ' + line);
  }
  if (verbose) {
    if (result.stdout.trim()) {
      console.log('  —— stdout ——');
      console.log(result.stdout.replace(/\r?\n$/, ''));
    }
    if (result.stderr.trim()) {
      console.log('  —— stderr ——');
      console.log(result.stderr.replace(/\r?\n$/, ''));
    }
  } else if (!outcome.ok) {
    printTail(result);
  }
}

function printTail(result) {
  const tail = (result.stdout + '\n' + result.stderr)
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .slice(-20);
  if (!tail.length) return;
  console.log('  子进程输出（末 ' + tail.length + ' 行）：');
  for (const line of tail) console.log('    ' + line);
}

function describeExit(result) {
  if (!result) return '未运行';
  if (result.timedOut) return '超时';
  if (result.error) return '错误(' + result.error.code + ')';
  if (result.signal) return 'signal ' + result.signal;
  return String(result.status);
}

function main() {
  const scripts = discoverScripts();

  console.log('=== 统一测试入口（v1.1.44）===');
  console.log('发现 ' + scripts.length + ' 个测试脚本：' + scripts.join(', '));
  const reverseMeta = new Map();
  for (const script of scripts) reverseMeta.set(script, detectReverse(script));
  const supported = scripts.filter((s) => reverseMeta.get(s).supported);
  const unsupported = scripts.filter((s) => !reverseMeta.get(s).supported);
  console.log('反向通道：' + supported.length + ' 项支持 REVERSE=1，' + unsupported.length + ' 项未声明（将标记「未跑反向」）');
  console.log('模式：' + (reverseEnabled ? '先正向，再反向' : '仅正向（--no-reverse 禁用反向通道）'));
  if (ambientStripped.length) {
    console.log('环境清理：已忽略外部变量 ' + ambientStripped.join(', ') + '（避免污染判定）');
  }

  // ---------- 阶段 1：正向 ----------
  console.log('\n' + '─'.repeat(64));
  console.log('阶段 1／2：正向检查');
  console.log('─'.repeat(64));
  const positiveRuns = [];
  const positiveOutcomes = new Map();
  for (let i = 0; i < scripts.length; i++) {
    const result = runScript(scripts[i], 'positive');
    const outcome = classifyPositive(result);
    positiveRuns.push(result);
    positiveOutcomes.set(scripts[i], outcome);
    printRunResult(result, outcome, i, scripts.length);
  }

  // ---------- 阶段 2：反向 ----------
  const reverseRuns = new Map();
  const reverseOutcomes = new Map();
  if (reverseEnabled) {
    console.log('\n' + '─'.repeat(64));
    console.log('阶段 2／2：反向检查（REVERSE=1）');
    console.log('  A 断言取反协议：实现正确 → 断言取反后必有失败 → 预期非零退出');
    console.log('  B 自检反转协议：断言全红但脚本以 exit=0 结束并打印「反向验证通过」（仅 rename）');
    console.log('─'.repeat(64));
    let runIndex = 0;
    for (const script of scripts) {
      const meta = reverseMeta.get(script);
      if (!meta.supported) {
        console.log('\n[反向] ' + (DISPLAY_NAMES[script] || script));
        console.log('  结果：未跑反向（' + meta.reason + '）');
        continue;
      }
      const result = runScript(script, 'reverse');
      const outcome = classifyReverse(result, meta);
      reverseRuns.set(script, result);
      reverseOutcomes.set(script, outcome);
      printRunResult(result, outcome, runIndex, supported.length);
      runIndex++;
    }
  } else {
    console.log('\n' + '─'.repeat(64));
    console.log('阶段 2／2：反向检查');
    console.log('反向通道：已通过 --no-reverse 禁用，本次未执行任何 REVERSE=1 检查。');
    if (unsupported.length) console.log('（其中 ' + unsupported.length + ' 个脚本本身也未声明 REVERSE=1 通道。）');
    console.log('─'.repeat(64));
  }

  // ---------- 汇总 ----------
  console.log('\n' + '='.repeat(64));
  console.log('测试汇总（' + scripts.length + ' 项）');
  console.log('='.repeat(64));
  let failed = false;
  const failedPositives = [];
  const failedReverses = [];

  for (let i = 0; i < scripts.length; i++) {
    const script = scripts[i];
    const pos = positiveOutcomes.get(script);
    console.log((i + 1) + '. ' + (DISPLAY_NAMES[script] || script));
    console.log('   脚本：' + script);
    console.log('   正向：' + pos.label + ' | exit=' + describeExit(positiveRuns[i]));
    if (!pos.ok) {
      failed = true;
      failedPositives.push({ script, outcome: pos });
    }
    if (!reverseEnabled) {
      console.log('   反向：未运行（--no-reverse 已禁用反向通道）' +
        (reverseMeta.get(script).supported ? '；该脚本支持 REVERSE=1，但本次未执行' : ''));
    } else if (!reverseMeta.get(script).supported) {
      console.log('   反向：未跑反向（' + reverseMeta.get(script).reason + '）');
    } else {
      const revRun = reverseRuns.get(script);
      const rev = reverseOutcomes.get(script);
      console.log('   反向：' + rev.label + ' | exit=' + describeExit(revRun));
      if (!rev.ok) {
        failed = true;
        failedReverses.push({ script, outcome: rev });
      }
    }
  }

  const positivePassed = scripts.filter((s) => positiveOutcomes.get(s).ok).length;
  const reverseEffective = reverseEnabled ? supported.filter((s) => reverseOutcomes.get(s).ok).length : 0;
  const reverseProtocols = { flip: 0, 'self-check': 0 };
  if (reverseEnabled) {
    for (const s of supported) {
      if (reverseOutcomes.get(s).ok) {
        const meta = reverseMeta.get(s);
        if (meta.protocol === 'flip') reverseProtocols.flip++;
        else reverseProtocols['self-check']++;
      }
    }
  }

  console.log('\n' + '-'.repeat(64));
  console.log('正向：' + positivePassed + '/' + scripts.length + ' 通过' +
    (failedPositives.length ? '，' + failedPositives.length + ' 项失败' : ''));
  if (reverseEnabled) {
    console.log('反向：' + reverseEffective + '/' + supported.length + ' 项有效（断言取反 ' +
      reverseProtocols.flip + ' 项 + 自检反转 ' + reverseProtocols['self-check'] + ' 项）；' +
      unsupported.length + ' 项未跑反向（未声明 REVERSE=1 通道）');
    for (const s of unsupported) console.log('      未跑反向：' + s + '（' + reverseMeta.get(s).reason + '）');
    if (failedReverses.length) {
      console.log('反向失败：' + failedReverses.map((item) => item.script).join(', '));
    }
  } else {
    console.log('反向：未运行（--no-reverse 已禁用反向通道）' +
      (unsupported.length ? '；另有 ' + unsupported.length + ' 项本身未声明 REVERSE=1 通道' : ''));
    for (const s of unsupported) console.log('      未跑反向：' + s + '（' + reverseMeta.get(s).reason + '）');
  }

  if (failed) {
    if (failedPositives.length) {
      console.log('\n正向失败脚本：');
      for (const item of failedPositives) {
        console.log('  · ' + item.script + ' → ' + item.outcome.label);
        if (item.outcome.assertionLines) {
          for (const line of item.outcome.assertionLines) console.log('      ' + line);
        }
      }
    }
    if (failedReverses.length) {
      console.log('\n反向异常脚本：');
      for (const item of failedReverses) {
        console.log('  · ' + item.script + ' → ' + item.outcome.label);
      }
    }
    console.error('\n测试入口失败：存在正向断言失败、反向行为异常或进程错误。');
    process.exitCode = 1;
  } else {
    console.log('\n测试入口通过' +
      (reverseEnabled ? '（正向全部通过，反向通道全部有效）。' : '（正向全部通过；反向未运行）。'));
    process.exitCode = 0;
  }
}

main();
