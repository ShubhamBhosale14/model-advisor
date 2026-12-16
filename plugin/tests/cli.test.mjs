// End-to-end tests of the commands. Every test works in temp directories and redirects the
// personal config folder with CLAUDE_CONFIG_DIR, so the developer's real files are never read.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn as spawnChild } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { main, loadData, renderRules, mergeConfigs, resolveTable } from '../skills/model-advisor/scripts/advisor.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.resolve(here, '..', 'skills', 'model-advisor');
const script = path.join(skillDir, 'scripts', 'advisor.mjs');

// A sandbox: a repository root (with a .git folder, so discovery never leaves it) and a
// separate personal config folder.
function sandbox(t, { git = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'advisor-cli-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'repo');
  const config = path.join(base, 'claude-config');
  fs.mkdirSync(root);
  fs.mkdirSync(config);
  if (git) fs.mkdirSync(path.join(root, '.git'));
  const env = { CLAUDE_CONFIG_DIR: config, HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home') };
  return {
    base, root, config, env,
    project: (obj) => fs.writeFileSync(path.join(root, '.model-advisor.json'), typeof obj === 'string' ? obj : JSON.stringify(obj)),
    personal: (obj) => fs.writeFileSync(path.join(config, 'model-advisor.json'), typeof obj === 'string' ? obj : JSON.stringify(obj)),
    run: (args, extra = {}) => run(args, { env, cwd: root, ...extra }),
  };
}

// Runs main in-process and collects the output.
function run(args, { env, cwd, stdin = '' }) {
  let out = '';
  let err = '';
  const code = main(args, { stdin, stdout: (s) => { out += s; }, stderr: (s) => { err += s; }, env, cwd });
  return { code, out, err };
}

function spawn(args, { env, cwd, input } = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd, input, encoding: 'utf8', env: { ...process.env, ...env },
  });
}

const read = (file) => fs.readFileSync(file, 'utf8');

describe('usage', () => {
  test('no command and --help print usage and exit 0', (t) => {
    const sb = sandbox(t);
    for (const args of [[], ['--help']]) {
      const r = sb.run(args);
      assert.equal(r.code, 0);
      assert.match(r.out, /^Usage:/);
      assert.equal(r.err, '');
    }
  });

  test('an unknown command or option prints usage on stderr and exits 2', (t) => {
    const sb = sandbox(t);
    for (const args of [['frobnicate'], ['resolve', '--bogus'], ['resolve', 'extra'], ['pick', '--task'], ['claude-md', '--write', '--check']]) {
      const r = sb.run(args);
      assert.equal(r.code, 2, args.join(' '));
      assert.match(r.err, /Usage:/);
      assert.equal(r.out, '');
    }
  });

  test('--version prints the plugin version', (t) => {
    const sb = sandbox(t);
    const r = sb.run(['--version']);
    assert.equal(r.code, 0);
    const pluginJson = path.resolve(skillDir, '..', '..', '.claude-plugin', 'plugin.json');
    const expected = fs.existsSync(pluginJson) ? JSON.parse(read(pluginJson)).version : 'unknown';
    assert.equal(r.out, `${expected}\n`);
  });
});

describe('resolve', () => {
  test('prints the default rules with hook wording', (t) => {
    const sb = sandbox(t);
    const r = sb.run(['resolve']);
    assert.equal(r.code, 0);
    assert.ok(r.out.startsWith('[model-advisor] Model routing is on.'));
    assert.ok(r.out.includes('| coding, analysis, creative, vision | haiku | sonnet | opus |'));
    assert.equal(r.out.includes('Calibration:'), false);
    assert.equal(r.out.includes('{{'), false);
  });

  test('applies project and personal files and mentions both in the calibration line', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'quality', classificationHints: ['Billing code is high'] });
    sb.personal({ announce: 'never' });
    const r = sb.run(['resolve']);
    assert.match(r.out, /Calibration: project \.model-advisor\.json and personal model-advisor\.json \(prefer quality, 1 hint\)\./);
    assert.ok(r.out.includes('- Billing code is high'));
    assert.ok(r.out.includes('Route silently'));
  });

  test('--project-only ignores the personal file', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    sb.personal({ announce: 'never', maxModel: 'haiku' });
    const r = sb.run(['resolve', '--project-only']);
    assert.equal(r.out.includes('Route silently'), false);
    assert.match(r.out, /Calibration: project \.model-advisor\.json \(prefer cost\)\./);
  });

  test('--json has the documented shape', (t) => {
    const sb = sandbox(t);
    sb.project({ overrides: { coding: { medium: 'opus' } } });
    const r = sb.run(['resolve', '--json']);
    assert.equal(r.code, 0);
    const json = JSON.parse(r.out);
    assert.equal(json.projectRoot, sb.root);
    assert.equal(json.sources.project, path.join(sb.root, '.model-advisor.json'));
    assert.equal(json.sources.personal, null);
    assert.deepEqual(json.settings, {
      prefer: 'balanced', announce: 'always', fable: 'ask', maxModel: null, exclude: [], top: 'fable', tiebreak: 'higher',
      refreshClaudeMd: false,
    });
    assert.deepEqual(json.settingSources, {
      prefer: 'default', announce: 'default', fable: 'default', maxModel: 'default', refreshClaudeMd: 'default',
    });
    assert.equal(Object.keys(json.table).length, 10);
    assert.deepEqual(json.changes, [
      { type: 'coding', level: 'medium', from: 'sonnet', to: 'opus', rule: 'override', source: 'project' },
    ]);
    assert.deepEqual(json.hints, []);
    assert.deepEqual(json.errors, []);
    assert.match(json.hash, /^[0-9a-f]{12}$/);
    assert.deepEqual(json.claudeMd, { path: null, status: 'missing' });
    assert.equal(typeof json.version, 'string');
  });

  test('--json reports the personal path and the CLAUDE.md status', (t) => {
    const sb = sandbox(t);
    sb.personal({ prefer: 'cost' });
    sb.run(['claude-md', '--write']);
    const json = JSON.parse(sb.run(['resolve', '--json']).out);
    assert.equal(json.sources.personal, path.join(sb.config, 'model-advisor.json'));
    assert.equal(json.claudeMd.status, 'current');
    assert.equal(json.claudeMd.path, path.join(sb.root, 'CLAUDE.md'));
    assert.equal(json.settingSources.prefer, 'personal');
  });

  test('config errors are reported, routing still works, exit is 0', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cheap', maxModel: 'sonnet' });
    const r = sb.run(['resolve']);
    assert.equal(r.code, 0);
    assert.match(r.out, /Problems in the model-advisor config files/);
    assert.match(r.out, /- project: prefer must be one of: cost, balanced, quality/);
    const json = JSON.parse(sb.run(['resolve', '--json']).out);
    assert.equal(json.errors.length, 1);
    assert.equal(json.errors[0].file, 'project');
    assert.equal(json.settings.maxModel, 'sonnet');
  });

  test('--cwd selects the directory', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    fs.mkdirSync(path.join(sb.root, 'sub'));
    const r = run(['resolve', '--cwd', path.join(sb.root, 'sub')], { env: sb.env, cwd: sb.base });
    assert.match(r.out, /prefer cost/);
  });
});

describe('pick', () => {
  test('default', (t) => {
    assert.deepEqual(sandbox(t).run(['pick', '--task', 'coding', '--complexity', 'medium']).out.split('\n'),
      ['sonnet', 'coding, medium: default table', '']);
  });

  test('override', (t) => {
    const sb = sandbox(t);
    sb.project({ overrides: { coding: { medium: 'opus' } } });
    const r = sb.run(['pick', '--task', 'coding', '--complexity', 'medium']);
    assert.equal(r.out, 'opus\ncoding, medium: override in project config (default table: sonnet)\n');
  });

  test('quality shift', (t) => {
    const sb = sandbox(t);
    sb.personal({ prefer: 'quality' });
    const r = sb.run(['pick', '--task', 'analysis', '--complexity', 'medium']);
    assert.equal(r.out, 'opus\nanalysis, medium: prefer quality moved it one tier up (default table: sonnet)\n');
  });

  test('limit', (t) => {
    const sb = sandbox(t);
    sb.project({ maxModel: 'sonnet' });
    const r = sb.run(['pick', '--task', 'coding', '--complexity', 'high']);
    assert.equal(r.out, 'sonnet\ncoding, high: limited to sonnet by maxModel (would be opus)\n');
  });

  test('--json', (t) => {
    const sb = sandbox(t);
    sb.project({ overrides: { coding: { medium: 'opus' } } });
    const json = JSON.parse(sb.run(['pick', '--task', 'coding', '--complexity', 'medium', '--json']).out);
    assert.deepEqual(json, {
      model: 'opus', type: 'coding', complexity: 'medium', base: 'sonnet',
      steps: [{ rule: 'default', model: 'sonnet' }, { rule: 'override', model: 'opus', source: 'project' }],
    });
  });

  test('unknown values and missing options exit 2 and list the valid values', (t) => {
    const sb = sandbox(t);
    let r = sb.run(['pick', '--task', 'poetry', '--complexity', 'low']);
    assert.equal(r.code, 2);
    assert.match(r.err, /unknown task type "poetry" \(coding, analysis,/);
    r = sb.run(['pick', '--task', 'coding', '--complexity', 'extreme']);
    assert.equal(r.code, 2);
    assert.match(r.err, /unknown complexity "extreme" \(low, medium, high\)/);
    assert.equal(sb.run(['pick', '--task', 'coding']).code, 2);
  });
});

describe('validate', () => {
  test('OK for a clean file', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    const file = path.join(sb.root, '.model-advisor.json');
    const r = sb.run(['validate', file]);
    assert.equal(r.code, 0);
    assert.equal(r.out, `OK ${file}\n`);
  });

  test('warnings alone exit 0', (t) => {
    const sb = sandbox(t);
    sb.project({ colour: 1 });
    const file = path.join(sb.root, '.model-advisor.json');
    const r = sb.run(['validate', file]);
    assert.equal(r.code, 0);
    assert.equal(r.out, `${file}:\n  warning: unknown key "colour" (ignored)\n`);
  });

  test('errors exit 2 and list errors before warnings', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cheap', colour: 1 });
    const file = path.join(sb.root, '.model-advisor.json');
    const r = sb.run(['validate', file]);
    assert.equal(r.code, 2);
    assert.equal(r.out, `${file}:\n  error: prefer must be one of: cost, balanced, quality\n  warning: unknown key "colour" (ignored)\n`);
  });

  test('a missing named file exits 2', (t) => {
    const sb = sandbox(t);
    const r = sb.run(['validate', 'nope.json']);
    assert.equal(r.code, 2);
    assert.match(r.out, /nope\.json:\n {2}error: file not found/);
  });

  test('without files it checks the discovered personal and project files', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    sb.personal('{ broken');
    const r = sb.run(['validate']);
    assert.equal(r.code, 2);
    assert.ok(r.out.includes(`OK ${path.join(sb.root, '.model-advisor.json')}`));
    assert.ok(r.out.includes(`${path.join(sb.config, 'model-advisor.json')}:\n  error: not valid JSON`));
  });

  test('nothing found', (t) => {
    const sb = sandbox(t);
    const r = sb.run(['validate']);
    assert.equal(r.code, 0);
    assert.equal(r.out, 'No model-advisor config files found.\n');
  });
});

describe('hook (in process)', () => {
  const hook = (sb, input, extra = {}) => sb.run(['hook'], { stdin: typeof input === 'string' ? input : JSON.stringify(input), ...extra });
  const context = (r) => JSON.parse(r.out).hookSpecificOutput.additionalContext;

  test('prints one line of JSON with the rules', (t) => {
    const sb = sandbox(t);
    const r = hook(sb, { cwd: sb.root, source: 'startup' });
    assert.equal(r.code, 0);
    assert.equal(r.out.endsWith('\n'), true);
    assert.equal(r.out.trimEnd().includes('\n'), false);
    const parsed = JSON.parse(r.out);
    assert.equal(parsed.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.ok(parsed.hookSpecificOutput.additionalContext.startsWith('[model-advisor]'));
    assert.deepEqual(Object.keys(parsed), ['hookSpecificOutput']);
  });

  test('uses cwd from stdin', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    const elsewhere = fs.mkdtempSync(path.join(sb.base, 'other-'));
    fs.mkdirSync(path.join(elsewhere, '.git'));
    const r = hook(sb, { cwd: sb.root }, { cwd: elsewhere });
    assert.match(context(r), /prefer cost/);
    const r2 = hook(sb, {}, { cwd: elsewhere });
    assert.equal(context(r2).includes('prefer cost'), false);
  });

  test('falls back to CLAUDE_PROJECT_DIR, then to the process cwd', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    const elsewhere = fs.mkdtempSync(path.join(sb.base, 'other-'));
    fs.mkdirSync(path.join(elsewhere, '.git'));
    const viaEnv = hook(sb, {}, { cwd: elsewhere, env: { ...sb.env, CLAUDE_PROJECT_DIR: sb.root } });
    assert.match(context(viaEnv), /prefer cost/);
  });

  test('empty or invalid stdin still works', (t) => {
    const sb = sandbox(t);
    for (const input of ['', 'not json', '[1,2]', 'null']) {
      const r = hook(sb, input);
      assert.equal(r.code, 0, JSON.stringify(input));
      assert.ok(context(r).startsWith('[model-advisor]'));
    }
  });

  test('a subagent (agent_id present) gets nothing', (t) => {
    const sb = sandbox(t);
    const r = hook(sb, { cwd: sb.root, agent_id: 'agent-1', agent_type: 'Explore' });
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
  });

  test('a current CLAUDE.md block means nothing is printed', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    sb.run(['claude-md', '--write']);
    const r = hook(sb, { cwd: sb.root });
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
  });

  test('a stale block adds the stale note', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    sb.run(['claude-md', '--write']);
    sb.project({ prefer: 'quality' });
    const text = context(hook(sb, { cwd: sb.root }));
    const data = loadData();
    assert.ok(text.includes(data.policy['note.stale']));
    assert.equal(text.includes(data.policy['note.personal']), false);
    assert.equal(text.indexOf(data.policy.header) < text.indexOf(data.policy['note.stale']), true);
    assert.equal(text.indexOf(data.policy['note.stale']) < text.indexOf('**1. Classify'), true);
  });

  test('personal settings on top of a current block add the personal note', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    sb.run(['claude-md', '--write']);
    sb.personal({ maxModel: 'sonnet' });
    const text = context(hook(sb, { cwd: sb.root }));
    const data = loadData();
    assert.ok(text.includes(data.policy['note.personal']));
    assert.equal(text.includes(data.policy['note.stale']), false);
  });

  test('a personal file that changes nothing leaves the block current', (t) => {
    const sb = sandbox(t);
    sb.run(['claude-md', '--write']);
    sb.personal({ prefer: 'balanced' });
    assert.equal(hook(sb, { cwd: sb.root }).out, '');
  });

  test('a block in .claude/CLAUDE.md is found too', (t) => {
    const sb = sandbox(t);
    fs.mkdirSync(path.join(sb.root, '.claude'));
    fs.writeFileSync(path.join(sb.root, '.claude', 'CLAUDE.md'), '# Notes\n');
    sb.run(['claude-md', '--write']);
    assert.equal(hook(sb, { cwd: sb.root }).out, '');
  });

  test('output stays under 10000 characters with 20 long hints', (t) => {
    const sb = sandbox(t);
    sb.project({ classificationHints: Array.from({ length: 20 }, (_, i) => `${i} ${'long hint text '.repeat(30)}`) });
    sb.personal({ classificationHints: ['personal hint'] });
    const r = hook(sb, { cwd: sb.root });
    assert.equal(r.code, 0);
    assert.ok(r.out.length < 10000, `length ${r.out.length}`);
    assert.ok(context(r).length <= 9000);
    assert.ok(context(r).includes('- 0 long hint'));
  });

  test('a damaged config file still gives output plus the problems block', (t) => {
    const sb = sandbox(t);
    sb.project('{ this is not json');
    const text = context(hook(sb, { cwd: sb.root }));
    assert.ok(text.startsWith('[model-advisor]'));
    assert.match(text, /Problems in the model-advisor config files[^\n]*\n- project: not valid JSON/);
  });

  test('a failure inside the hook prints nothing and still exits 0', (t) => {
    const sb = sandbox(t);
    // A project file that is a directory, and an env value of the wrong type: neither may break the hook.
    fs.mkdirSync(path.join(sb.root, '.model-advisor.json'));
    const r = hook(sb, { cwd: sb.root }, { env: { CLAUDE_CONFIG_DIR: 5 } });
    assert.equal(r.code, 0);
    assert.doesNotThrow(() => (r.out === '' ? null : JSON.parse(r.out)));
  });

  test('a bad option never makes the hook fail', (t) => {
    const sb = sandbox(t);
    const r = sb.run(['hook', '--bogus'], { stdin: '{}' });
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
  });
});

describe('real script', () => {
  test('hook with JSON on stdin', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    const r = spawn(['hook'], { env: sb.env, cwd: sb.base, input: JSON.stringify({ cwd: sb.root, source: 'startup' }) });
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trimEnd().split('\n');
    assert.equal(lines.length, 1);
    const out = JSON.parse(lines[0]);
    assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.ok(out.hookSpecificOutput.additionalContext.startsWith('[model-advisor]'));
    assert.match(out.hookSpecificOutput.additionalContext, /prefer cost/);
  });

  test('hook with empty stdin exits 0', (t) => {
    const sb = sandbox(t);
    const r = spawn(['hook'], { env: sb.env, cwd: sb.root, input: '' });
    assert.equal(r.status, 0);
    assert.ok(JSON.parse(r.stdout).hookSpecificOutput.additionalContext.startsWith('[model-advisor]'));
  });

  test('hook with agent_id prints nothing', (t) => {
    const sb = sandbox(t);
    const r = spawn(['hook'], { env: sb.env, cwd: sb.root, input: '{"agent_id":"a1"}' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  });

  test('exit codes: usage 2, help 0, claude-md --check missing 1', (t) => {
    const sb = sandbox(t);
    assert.equal(spawn(['nope'], { env: sb.env, cwd: sb.root }).status, 2);
    assert.equal(spawn(['--help'], { env: sb.env, cwd: sb.root }).status, 0);
    const check = spawn(['claude-md', '--check'], { env: sb.env, cwd: sb.root });
    assert.equal(check.status, 1);
    assert.equal(check.stdout, 'missing\n');
  });

  test('pick and resolve --json through a real process', (t) => {
    const sb = sandbox(t);
    const pick = spawn(['pick', '--task', 'chat', '--complexity', 'high'], { env: sb.env, cwd: sb.root });
    assert.equal(pick.stdout, 'sonnet\nchat, high: default table\n');
    const json = JSON.parse(spawn(['resolve', '--json'], { env: sb.env, cwd: sb.root }).stdout);
    assert.equal(path.basename(json.projectRoot), 'repo');
    assert.equal(json.settings.prefer, 'balanced');
  });
});

describe('claude-md', () => {
  const block = (sb) => sb.run(['claude-md']).out;

  test('prints the block', (t) => {
    const sb = sandbox(t);
    const r = sb.run(['claude-md']);
    assert.equal(r.code, 0);
    const lines = r.out.split('\n');
    assert.match(lines[0], /^<!-- model-advisor:start hash=[0-9a-f]{12} -->$/);
    assert.equal(lines[1], '## Model selection');
    assert.equal(lines[lines.length - 2], '<!-- model-advisor:end -->');
    assert.equal(lines[lines.length - 1], '');
    assert.ok(r.out.includes('| coding, analysis, creative, vision | haiku | sonnet | opus |'));
    assert.ok(r.out.includes('Calibration lives in `.model-advisor.json`.'));
    assert.equal(r.out.includes('{{'), false);
  });

  test('--write creates CLAUDE.md', (t) => {
    const sb = sandbox(t);
    const r = sb.run(['claude-md', '--write']);
    const file = path.join(sb.root, 'CLAUDE.md');
    assert.equal(r.out, `Created ${file}\n`);
    assert.equal(read(file), block(sb));
  });

  test('--write appends to an existing file and preserves its content', (t) => {
    const sb = sandbox(t);
    const file = path.join(sb.root, 'CLAUDE.md');
    fs.writeFileSync(file, '# Project\n\nSome notes.\n');
    const r = sb.run(['claude-md', '--write']);
    assert.equal(r.out, `Added the Model selection section to ${file}\n`);
    assert.equal(read(file), `# Project\n\nSome notes.\n\n${block(sb)}`);
  });

  test('--write replaces a block in place and keeps text before and after', (t) => {
    const sb = sandbox(t);
    const file = path.join(sb.root, 'CLAUDE.md');
    sb.project({ prefer: 'cost' });
    fs.writeFileSync(file, `# Top\n\nbefore\n\n${block(sb)}\n## After\n\nafter text\n`);
    sb.project({ prefer: 'quality' });
    const r = sb.run(['claude-md', '--write']);
    assert.equal(r.out, `Updated the Model selection section in ${file}\n`);
    assert.equal(read(file), `# Top\n\nbefore\n\n${block(sb)}\n## After\n\nafter text\n`);
  });

  test('a second --write reports up to date and changes nothing', (t) => {
    const sb = sandbox(t);
    const file = path.join(sb.root, 'CLAUDE.md');
    fs.writeFileSync(file, '# Project\n');
    sb.run(['claude-md', '--write']);
    const before = read(file);
    const r = sb.run(['claude-md', '--write']);
    assert.equal(r.out, `${file} is already up to date\n`);
    assert.equal(read(file), before);
  });

  test('--write ends the file with a single newline', (t) => {
    const sb = sandbox(t);
    const file = path.join(sb.root, 'CLAUDE.md');
    fs.writeFileSync(file, '# Project');
    sb.run(['claude-md', '--write']);
    assert.match(read(file), /-->\n$/);
    assert.equal(read(file).endsWith('\n\n'), false);
  });

  test('--check: missing, current, stale', (t) => {
    const sb = sandbox(t);
    let r = sb.run(['claude-md', '--check']);
    assert.deepEqual([r.code, r.out], [1, 'missing\n']);
    sb.run(['claude-md', '--write']);
    r = sb.run(['claude-md', '--check']);
    assert.deepEqual([r.code, r.out], [0, 'current\n']);
    sb.project({ prefer: 'quality' });
    r = sb.run(['claude-md', '--check']);
    assert.deepEqual([r.code, r.out], [1, 'stale\n']);
  });

  test('--remove deletes the block and one blank line, other text stays', (t) => {
    const sb = sandbox(t);
    const file = path.join(sb.root, 'CLAUDE.md');
    fs.writeFileSync(file, '# Project\n\nNotes.\n');
    sb.run(['claude-md', '--write']);
    const r = sb.run(['claude-md', '--remove']);
    assert.equal(r.code, 0);
    assert.match(r.out, /^Removed the Model selection section from /);
    assert.equal(read(file), '# Project\n\nNotes.\n');
  });

  test('--remove with nothing to remove exits 0', (t) => {
    const sb = sandbox(t);
    const r = sb.run(['claude-md', '--remove']);
    assert.equal(r.code, 0);
    assert.equal(r.out, 'No Model selection section found.\n');
    assert.equal(fs.existsSync(path.join(sb.root, 'CLAUDE.md')), false);
  });

  test('uses .claude/CLAUDE.md when only that exists', (t) => {
    const sb = sandbox(t);
    fs.mkdirSync(path.join(sb.root, '.claude'));
    const file = path.join(sb.root, '.claude', 'CLAUDE.md');
    fs.writeFileSync(file, '# Inner\n');
    const r = sb.run(['claude-md', '--write']);
    assert.equal(r.out, `Added the Model selection section to ${file}\n`);
    assert.equal(fs.existsSync(path.join(sb.root, 'CLAUDE.md')), false);
    assert.equal(sb.run(['claude-md', '--check']).out, 'current\n');
  });

  test('CLAUDE.md wins over .claude/CLAUDE.md when both exist', (t) => {
    const sb = sandbox(t);
    fs.mkdirSync(path.join(sb.root, '.claude'));
    fs.writeFileSync(path.join(sb.root, '.claude', 'CLAUDE.md'), '# Inner\n');
    fs.writeFileSync(path.join(sb.root, 'CLAUDE.md'), '# Outer\n');
    sb.run(['claude-md', '--write']);
    assert.ok(read(path.join(sb.root, 'CLAUDE.md')).includes('model-advisor:start'));
    assert.equal(read(path.join(sb.root, '.claude', 'CLAUDE.md')), '# Inner\n');
  });

  test('works from a subfolder and writes at the project root', (t) => {
    const sb = sandbox(t);
    fs.mkdirSync(path.join(sb.root, 'src', 'deep'), { recursive: true });
    const r = run(['claude-md', '--write', '--cwd', path.join(sb.root, 'src', 'deep')], { env: sb.env, cwd: sb.base });
    assert.equal(r.out, `Created ${path.join(sb.root, 'CLAUDE.md')}\n`);
  });

  test('never includes personal settings', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost' });
    const without = block(sb);
    sb.personal({ prefer: 'quality', announce: 'never', maxModel: 'haiku', classificationHints: ['secret personal hint'], overrides: { coding: { low: 'opus' } } });
    const withPersonal = block(sb);
    assert.equal(withPersonal, without);
    assert.equal(withPersonal.includes('secret personal hint'), false);
    assert.equal(withPersonal.includes('personal model-advisor.json'), false);
  });

  test('the block carries project calibration', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'cost', classificationHints: ['Docs are low'] });
    const text = block(sb);
    assert.match(text, /Calibration: project \.model-advisor\.json \(prefer cost, 1 hint\)\./);
    assert.ok(text.includes('- Docs are low'));
  });

  test('the block equals the rules the library renders for the project-only resolution', (t) => {
    const sb = sandbox(t);
    sb.project({ prefer: 'quality' });
    const data = loadData();
    const merged = mergeConfigs(null, { prefer: 'quality' }, data.routing);
    const res = resolveTable(data.routing, merged, data.policyHash);
    const rules = renderRules(data, res, { sources: { project: true, personal: false } });
    assert.ok(block(sb).includes(rules));
  });
});

describe('sync', () => {
  // Works on a copy so the real SKILL.md is never touched.
  function copySkill(t) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'advisor-sync-'));
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const dir = path.join(base, 'plugin', 'skills', 'model-advisor');
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    for (const name of ['SKILL.md', 'policy.md', 'routing.json']) fs.copyFileSync(path.join(skillDir, name), path.join(dir, name));
    fs.copyFileSync(script, path.join(dir, 'scripts', 'advisor.mjs'));
    return { dir, script: path.join(dir, 'scripts', 'advisor.mjs'), skill: path.join(dir, 'SKILL.md') };
  }
  const go = (copy, args) => spawnSync(process.execPath, [copy.script, ...args], { encoding: 'utf8' });

  test('--check passes on the committed SKILL.md', () => {
    const r = spawnSync(process.execPath, [script, 'sync', '--check'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });

  test('an edited region fails --check, sync restores it, markers stay untouched', (t) => {
    const copy = copySkill(t);
    const original = read(copy.skill);
    fs.writeFileSync(copy.skill, original.replace('When torn between two levels, take the higher one.', 'Edited by hand.'));
    const failed = go(copy, ['sync', '--check']);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /out of date/);
    assert.equal(read(copy.skill).includes('Edited by hand.'), true, '--check must not write');

    const synced = go(copy, ['sync']);
    assert.equal(synced.status, 0, synced.stderr);
    assert.equal(read(copy.skill), original);
    assert.equal(go(copy, ['sync', '--check']).status, 0);
    assert.equal(go(copy, ['sync']).stdout.includes('already up to date'), true);
  });

  test('a changed policy section shows up in the region after sync', (t) => {
    const copy = copySkill(t);
    const policy = path.join(copy.dir, 'policy.md');
    fs.writeFileSync(policy, read(policy).replace('Route silently: do not print an advisor line.', 'Stay quiet.'));
    assert.equal(go(copy, ['sync', '--check']).status, 0, 'announce.never is not in the default region');
    fs.writeFileSync(policy, read(policy).replace('just do the work.', 'simply do the work.'));
    assert.equal(go(copy, ['sync', '--check']).status, 1);
    go(copy, ['sync']);
    assert.ok(read(copy.skill).includes('simply do the work.'));
  });

  test('missing markers is an error with exit 1', (t) => {
    const copy = copySkill(t);
    fs.writeFileSync(copy.skill, '# no markers\n');
    const r = go(copy, ['sync']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /policy:start/);
  });
});

describe('hook refresh of the CLAUDE.md block', () => {
  const data = loadData();
  const ON = { prefer: 'quality', refreshClaudeMd: true };
  const OFF = { prefer: 'quality' };
  const hook = (sb, input, extra = {}) => sb.run(['hook'], { stdin: JSON.stringify(input), ...extra });
  const start = (sb) => ({ cwd: sb.root, source: 'startup' });
  const context = (r) => JSON.parse(r.out).hookSpecificOutput.additionalContext;
  const staleNote = data.policy['note.stale'];
  const refreshedNote = (name = 'CLAUDE.md') => data.policy['note.refreshed'].replaceAll('{{FILE}}', name);
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

  // Writes a block for one config with text around it, then switches the project file to
  // another config, so the block is stale. Returns the file, the text around the block and
  // the whole text as it is on disk.
  function staleBlock(sb, next, options = {}) {
    const file = options.file || path.join(sb.root, 'CLAUDE.md');
    const before = options.before === undefined ? '# Project\n\nNotes above.\n\n' : options.before;
    const after = options.after === undefined ? '\n## After\n\nNotes below.\n' : options.after;
    sb.project({ prefer: 'cost' });
    const old = sb.run(['claude-md']).out;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${before}${old}${after}`);
    sb.project(next);
    return { file, before, after, text: read(file) };
  }
  // What the file must hold after a refresh: the same text around the block that claude-md prints now.
  const fresh = (sb, s) => `${s.before}${sb.run(['claude-md']).out}${s.after}`;

  test('off by default: a stale block is reported and the file is not touched', (t) => {
    for (const config of [OFF, { ...OFF, refreshClaudeMd: false }]) {
      const sb = sandbox(t);
      const s = staleBlock(sb, config);
      const r = hook(sb, start(sb));
      assert.equal(r.code, 0);
      assert.equal(r.err, '');
      assert.ok(context(r).includes(staleNote));
      assert.equal(context(r).includes(refreshedNote()), false);
      assert.equal(read(s.file), s.text);
    }
  });

  test('on with a stale block: the block is rewritten, the rest of the file stays, the note says so', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON);
    const r = hook(sb, start(sb));
    assert.equal(r.code, 0);
    assert.equal(r.err, '');
    assert.notEqual(read(s.file), s.text);
    assert.equal(read(s.file), fresh(sb, s));
    assert.equal(sb.run(['claude-md', '--check']).out, 'current\n');
    const text = context(r);
    assert.ok(text.includes(refreshedNote()));
    assert.equal(text.includes(staleNote), false);
    assert.equal(text.includes('{{'), false);
    assert.ok(text.indexOf(data.policy.header) < text.indexOf(refreshedNote()));
    assert.ok(text.indexOf(refreshedNote()) < text.indexOf('**1. Classify'));
    assert.deepEqual(fs.readdirSync(sb.root).sort(), ['.git', '.model-advisor.json', 'CLAUDE.md']);
  });

  test('after a refresh the session text differs from the stale text only in the note', (t) => {
    const a = sandbox(t);
    staleBlock(a, ON);
    const b = sandbox(t);
    staleBlock(b, OFF);
    const refreshed = context(hook(a, start(a)));
    const stale = context(hook(b, start(b)));
    assert.equal(refreshed.replace(refreshedNote(), staleNote), stale);
  });

  test('a second session start is a no-op', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON);
    hook(sb, start(sb));
    const text = read(s.file);
    const stat = fs.statSync(s.file);
    const r = hook(sb, start(sb));
    assert.equal(r.out, '');
    assert.equal(r.err, '');
    assert.equal(read(s.file), text);
    assert.equal(fs.statSync(s.file).mtimeMs, stat.mtimeMs);
    assert.equal(fs.statSync(s.file).ino, stat.ino);
  });

  test('on with a current block: the output is exactly what it is without the setting', (t) => {
    for (const personal of [null, { maxModel: 'sonnet' }]) {
      const a = sandbox(t);
      a.project(ON);
      a.run(['claude-md', '--write']);
      const b = sandbox(t);
      b.project(OFF);
      b.run(['claude-md', '--write']);
      if (personal) {
        a.personal(personal);
        b.personal(personal);
      }
      const file = path.join(a.root, 'CLAUDE.md');
      const text = read(file);
      assert.equal(text, read(path.join(b.root, 'CLAUDE.md')));
      const ra = hook(a, start(a));
      const rb = hook(b, start(b));
      assert.equal(ra.out, rb.out);
      assert.equal(ra.out === '', personal === null);
      assert.equal(ra.err, '');
      assert.equal(read(file), text);
    }
  });

  test('on without a block: nothing is created or changed, and the output is what it is without the setting', (t) => {
    const sb = sandbox(t);
    sb.project(ON);
    const plain = sandbox(t);
    plain.project(OFF);
    const file = path.join(sb.root, 'CLAUDE.md');
    const expected = hook(plain, start(plain)).out;
    assert.equal(hook(sb, start(sb)).out, expected);
    assert.equal(fs.existsSync(file), false);
    assert.equal(fs.existsSync(path.join(sb.root, '.claude')), false);
    for (const text of ['# Project\n\nNo section here.\n', '<!-- model-advisor:start hash=000000000000 -->\nno end marker\n']) {
      fs.writeFileSync(file, text);
      const r = hook(sb, start(sb));
      assert.equal(r.out, expected);
      assert.equal(r.err, '');
      assert.equal(read(file), text);
    }
  });

  test('a subagent never writes', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON);
    const r = hook(sb, { ...start(sb), agent_id: 'agent-1', agent_type: 'Explore' });
    assert.equal(r.out, '');
    assert.equal(read(s.file), s.text);
  });

  test('it writes on startup, resume and clear, and not on compact, an unknown source or none', (t) => {
    const cases = [['startup', true], ['resume', true], ['clear', true], ['compact', false], ['other', false], [undefined, false], [7, false]];
    for (const [source, writes] of cases) {
      const sb = sandbox(t);
      const s = staleBlock(sb, ON);
      const r = hook(sb, { cwd: sb.root, source });
      assert.equal(read(s.file) !== s.text, writes, `source ${source}`);
      assert.ok(context(r).includes(writes ? refreshedNote() : staleNote), `source ${source}`);
    }
  });

  test('a personal true does not turn it on, and resolve warns about it', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, OFF);
    sb.personal({ refreshClaudeMd: true });
    const r = hook(sb, start(sb));
    assert.equal(read(s.file), s.text);
    assert.ok(context(r).includes(staleNote));
    assert.equal(context(r).includes('Problems in the model-advisor config files'), false);
    const json = JSON.parse(sb.run(['resolve', '--json']).out);
    assert.equal(json.settings.refreshClaudeMd, false);
    assert.equal(json.settingSources.refreshClaudeMd, 'default');
    assert.deepEqual(json.errors, []);
    assert.deepEqual(json.warnings, [{
      file: 'personal',
      message: 'refreshClaudeMd: true has no effect in the personal file (only a project file can turn it on)',
    }]);
  });

  test('a personal false turns it off', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON);
    sb.personal({ refreshClaudeMd: false });
    const r = hook(sb, start(sb));
    assert.equal(read(s.file), s.text);
    assert.ok(context(r).includes(staleNote));
    const json = JSON.parse(sb.run(['resolve', '--json']).out);
    assert.equal(json.settings.refreshClaudeMd, false);
    assert.equal(json.settingSources.refreshClaudeMd, 'personal');
    assert.deepEqual(json.warnings, []);
  });

  test('an error in the project file or a damaged personal file means no write', (t) => {
    const a = sandbox(t);
    const sa = staleBlock(a, { ...ON, fable: 'yes' });
    const ra = hook(a, start(a));
    assert.equal(read(sa.file), sa.text);
    assert.ok(context(ra).includes(staleNote));
    assert.match(context(ra), /- project: fable must be one of: ask, auto/);

    const b = sandbox(t);
    const sb = staleBlock(b, ON);
    b.personal('{ broken');
    const rb = hook(b, start(b));
    assert.equal(read(sb.file), sb.text);
    assert.ok(context(rb).includes(staleNote));
  });

  test('a read-only CLAUDE.md is left alone and the stale note is given', { skip: isRoot }, (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON);
    fs.chmodSync(s.file, 0o444);
    try {
      const r = hook(sb, start(sb));
      assert.equal(r.code, 0);
      assert.equal(read(s.file), s.text);
      assert.ok(context(r).includes(staleNote));
      assert.equal(context(r).includes(refreshedNote()), false);
      assert.match(r.err, /^model-advisor hook: CLAUDE\.md not refreshed \(.+\)\n$/);
      assert.deepEqual(fs.readdirSync(sb.root).sort(), ['.git', '.model-advisor.json', 'CLAUDE.md']);
    } finally {
      fs.chmodSync(s.file, 0o644);
    }
  });

  test('a CLAUDE.md that is a symbolic link is left alone', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON, { file: path.join(sb.base, 'elsewhere', 'CLAUDE.md') });
    try {
      fs.symlinkSync(s.file, path.join(sb.root, 'CLAUDE.md'));
    } catch (err) {
      t.skip(`cannot create symbolic links here (${err.code})`);
      return;
    }
    const r = hook(sb, start(sb));
    assert.equal(read(s.file), s.text);
    assert.ok(context(r).includes(staleNote));
    assert.equal(r.err, 'model-advisor hook: CLAUDE.md not refreshed (not a regular file)\n');
  });

  test('CRLF line endings are kept', (t) => {
    const crlf = (x) => x.replace(/\n/g, '\r\n');
    const sb = sandbox(t);
    const s = staleBlock(sb, ON);
    fs.writeFileSync(s.file, crlf(s.text));
    const r = hook(sb, start(sb));
    assert.ok(context(r).includes(refreshedNote()));
    assert.equal(read(s.file), crlf(fresh(sb, s)));
    assert.equal(/[^\r]\n/.test(read(s.file)), false, 'a bare LF was written into a CRLF file');
    assert.equal(sb.run(['claude-md', '--check']).out, 'current\n');
  });

  test('a file that does not end with a newline still does not', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON, { after: '' });
    fs.writeFileSync(s.file, s.text.replace(/\n$/, ''));
    hook(sb, start(sb));
    assert.equal(read(s.file), fresh(sb, s).replace(/\n$/, ''));
    assert.equal(read(s.file).endsWith('<!-- model-advisor:end -->'), true);
  });

  test('a block in .claude/CLAUDE.md is refreshed and the note names that file', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON, { file: path.join(sb.root, '.claude', 'CLAUDE.md') });
    const r = hook(sb, start(sb));
    assert.equal(read(s.file), fresh(sb, s));
    assert.ok(context(r).includes(refreshedNote('.claude/CLAUDE.md')));
    assert.equal(fs.existsSync(path.join(sb.root, 'CLAUDE.md')), false);
  });

  test('validate rejects a value that is not true or false, and resolve reports the setting', (t) => {
    const sb = sandbox(t);
    const file = path.join(sb.root, '.model-advisor.json');
    sb.project({ refreshClaudeMd: 'yes' });
    const r = sb.run(['validate', file]);
    assert.equal(r.code, 2);
    assert.equal(r.out, `${file}:\n  error: refreshClaudeMd must be true or false\n`);
    assert.equal(JSON.parse(sb.run(['resolve', '--json']).out).settings.refreshClaudeMd, false);
    sb.project({ refreshClaudeMd: true });
    assert.deepEqual([sb.run(['validate', file]).code, sb.run(['validate', file]).out], [0, `OK ${file}\n`]);
    const json = JSON.parse(sb.run(['resolve', '--json']).out);
    assert.equal(json.settings.refreshClaudeMd, true);
    assert.equal(json.settingSources.refreshClaudeMd, 'project');
  });

  test('the setting changes neither the block, the rules text nor claude-md --write', (t) => {
    const a = sandbox(t);
    a.project(ON);
    const b = sandbox(t);
    b.project(OFF);
    assert.equal(a.run(['claude-md']).out, b.run(['claude-md']).out);
    assert.equal(a.run(['resolve']).out, b.run(['resolve']).out);
    const s = staleBlock(a, ON);
    const r = a.run(['claude-md', '--write']);
    assert.equal(r.out, `Updated the Model selection section in ${s.file}\n`);
    assert.equal(read(s.file), fresh(a, s));
  });

  test('the real script refreshes through a real process', (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON);
    const r = spawn(['hook'], { env: sb.env, cwd: sb.base, input: JSON.stringify(start(sb)) });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.ok(JSON.parse(r.stdout).hookSpecificOutput.additionalContext.includes(refreshedNote()));
    assert.equal(read(s.file), fresh(sb, s));
    assert.equal(spawn(['claude-md', '--check'], { env: sb.env, cwd: sb.root }).stdout, 'current\n');
  });

  // On Windows a rename can be refused while another process has the file open. Each process
  // then fails closed, which the tests above cover, so this one runs elsewhere only.
  test('input that arrives after the hook has started is still read', async (t) => {
    const sb = sandbox(t);
    staleBlock(sb, ON);
    const output = await new Promise((resolve, reject) => {
      const child = spawnChild(process.execPath, [script, 'hook'], { cwd: sb.root, env: { ...process.env, ...sb.env } });
      let out = '';
      child.stdout.on('data', (chunk) => { out += chunk; });
      child.on('error', reject);
      child.on('close', () => resolve(out));
      // A subagent id in the input means the hook must print nothing. If the late input were lost,
      // the hook would print the rules.
      setTimeout(() => child.stdin.end(JSON.stringify({ ...start(sb), agent_id: 'late-agent' })), 300);
    });
    assert.equal(output, '');
  });

  test('sessions that start at the same time leave one correct file', { skip: process.platform === 'win32' }, async (t) => {
    const sb = sandbox(t);
    const s = staleBlock(sb, ON);
    const input = JSON.stringify(start(sb));
    const runs = await Promise.all(Array.from({ length: 4 }, () => new Promise((resolve, reject) => {
      const child = spawnChild(process.execPath, [script, 'hook'], { cwd: sb.root, env: { ...process.env, ...sb.env } });
      let out = '';
      child.stdout.on('data', (chunk) => { out += chunk; });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, out }));
      child.stdin.end(input);
    })));
    for (const r of runs) {
      assert.equal(r.code, 0);
      assert.ok(r.out === '' || JSON.parse(r.out).hookSpecificOutput.additionalContext.includes(refreshedNote()));
    }
    assert.equal(read(s.file), fresh(sb, s));
    assert.deepEqual(fs.readdirSync(sb.root).sort(), ['.git', '.model-advisor.json', 'CLAUDE.md']);
  });
});
