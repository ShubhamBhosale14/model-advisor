// Unit tests for the pure functions in advisor.mjs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  loadData, sanitizeConfig, sanitizeConfigText, cleanHint, mergeConfigs, resolveTable, pickModel, explainPick,
  renderTable, renderRules, renderHook, renderHookFitting, renderClaudeMd, renderSkillRegion, parsePolicy,
  findProjectFile, findProjectRoot, personalConfigPath, findBlock, applyBlock, removeBlock,
  replaceBlock, refreshClaudeMdBlock,
} from '../skills/model-advisor/scripts/advisor.mjs';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'model-advisor');
const data = loadData();
const routing = data.routing;
const NONE = { project: false, personal: false };

const S = (raw) => sanitizeConfig(raw, routing);
const cfg = (raw) => S(raw).config;
// Resolve from raw personal and project config objects.
function resolve(personal = null, project = null) {
  const merged = mergeConfigs(personal && cfg(personal), project && cfg(project), routing);
  return resolveTable(routing, merged, data.policyHash);
}
const rules = (res, options = {}) => renderRules(data, res, { sources: NONE, ...options });

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advisor-unit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

describe('sanitizing', () => {
  test('an empty object is valid', () => {
    assert.deepEqual(S({}), { config: {}, errors: [], warnings: [] });
  });

  test('a fully valid file passes through', () => {
    const raw = {
      $schema: 'x', version: 1, prefer: 'cost', maxModel: 'opus', exclude: ['fable'], fable: 'auto',
      announce: 'never', overrides: { coding: { low: 'sonnet' } }, classificationHints: ['a'],
    };
    const result = S(raw);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.config.prefer, 'cost');
    assert.deepEqual(result.config.overrides, { coding: { low: 'sonnet' } });
  });

  test('invalid JSON gives one error and an empty config', () => {
    const result = sanitizeConfigText('{ nope', routing);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /^not valid JSON \(.+\)$/);
    assert.deepEqual(result.config, {});
  });

  test('a byte order mark is tolerated', () => {
    assert.deepEqual(sanitizeConfigText('﻿{"prefer":"cost"}', routing).config, { prefer: 'cost' });
  });

  for (const value of [[], 'text', 5, null]) {
    test(`top level ${JSON.stringify(value)} is not an object`, () => {
      const result = S(value);
      assert.deepEqual(result.errors, ['expected a JSON object']);
      assert.deepEqual(result.config, {});
    });
  }

  test('unknown top-level key is a warning', () => {
    const result = S({ colour: 'red', prefer: 'cost' });
    assert.deepEqual(result.warnings, ['unknown key "colour" (ignored)']);
    assert.equal(result.config.prefer, 'cost');
    assert.equal('colour' in result.config, false);
  });

  test('refreshClaudeMd: a boolean passes, anything else is an error and is dropped', () => {
    assert.deepEqual(S({ refreshClaudeMd: true }), { config: { refreshClaudeMd: true }, errors: [], warnings: [] });
    assert.deepEqual(S({ refreshClaudeMd: false }).config, { refreshClaudeMd: false });
    for (const value of ['true', 'yes', 1, 0, null, [], {}]) {
      const result = S({ refreshClaudeMd: value, prefer: 'cost' });
      assert.deepEqual(result.errors, ['refreshClaudeMd must be true or false'], JSON.stringify(value));
      assert.deepEqual(result.config, { prefer: 'cost' });
    }
  });

  test('invalid enum values are errors and are dropped', () => {
    const result = S({ prefer: 'cheap', fable: 'yes', announce: 'sometimes', maxModel: 'gpt' });
    assert.deepEqual(result.errors, [
      'prefer must be one of: cost, balanced, quality',
      'fable must be one of: ask, auto',
      'announce must be one of: always, changes, never',
      'maxModel must be one of: haiku, sonnet, opus, fable',
    ]);
    assert.deepEqual(result.config, {});
  });

  test('exclude: bad entry is dropped, duplicates removed', () => {
    const result = S({ exclude: ['haiku', 'gpt', 'haiku', 'opus'] });
    assert.deepEqual(result.errors, ['exclude[1]: "gpt" is not a model (haiku, sonnet, opus, fable)']);
    assert.deepEqual(result.config.exclude, ['haiku', 'opus']);
  });

  test('exclude that is not an array is an error', () => {
    const result = S({ exclude: 'haiku' });
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /^exclude must be an array/);
    assert.equal('exclude' in result.config, false);
  });

  test('overrides: each kind of mistake is reported and the rest still applies', () => {
    const result = S({
      overrides: {
        coding: { extreme: 'opus', low: 'big', medium: 'opus' },
        poetry: { low: 'haiku' },
        chat: { high: 'fable' },
      },
    });
    assert.deepEqual(result.errors, [
      'overrides.coding.extreme: unknown complexity (low, medium, high)',
      'overrides.coding.low: "big" is not a model (haiku, sonnet, opus, fable)',
      'overrides.poetry: unknown task type',
    ]);
    assert.deepEqual(result.config.overrides, { coding: { medium: 'opus' }, chat: { high: 'fable' } });
  });

  test('overrides that is not an object is an error', () => {
    const result = S({ overrides: ['coding'] });
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /^overrides must be an object/);
  });

  test('a task type whose value is not an object is an error', () => {
    const result = S({ overrides: { coding: 'opus' } });
    assert.match(result.errors[0], /^overrides\.coding: must be an object/);
  });

  test('version must be an integer of 1 or more, else a warning', () => {
    assert.equal(S({ version: 2 }).config.version, 2);
    for (const v of [0, 1.5, '1', -1]) {
      const result = S({ version: v });
      assert.equal(result.warnings.length, 1, `version ${JSON.stringify(v)}`);
      assert.deepEqual(result.errors, []);
      assert.equal('version' in result.config, false);
    }
  });

  test('$schema is accepted without a warning', () => {
    assert.deepEqual(S({ $schema: './schema.json' }).warnings, []);
  });

  describe('classificationHints', () => {
    test('whitespace runs collapse to one space, ends are trimmed', () => {
      assert.equal(cleanHint('  a \n\n b\t\tc  '), 'a b c');
    });

    test('other control characters are removed', () => {
      assert.equal(cleanHint('a\u0007b\u001bc\u007fd'), 'abcd');
    });

    test('hints that become empty are dropped without complaint', () => {
      const result = S({ classificationHints: ['  ', '\n\t', '\u0007', 'keep'] });
      assert.deepEqual(result.config.classificationHints, ['keep']);
      assert.deepEqual(result.errors, []);
      assert.deepEqual(result.warnings, []);
    });

    test('a non-string entry is an error and is dropped', () => {
      const result = S({ classificationHints: ['a', 5, 'b'] });
      assert.deepEqual(result.config.classificationHints, ['a', 'b']);
      assert.equal(result.errors.length, 1);
      assert.match(result.errors[0], /^classificationHints\[1\]/);
    });

    test('classificationHints that is not an array is an error', () => {
      const result = S({ classificationHints: 'one hint' });
      assert.equal(result.errors.length, 1);
      assert.match(result.errors[0], /^classificationHints must be an array/);
    });

    test('a hint over 300 characters is cut with a warning', () => {
      const result = S({ classificationHints: ['x'.repeat(301), 'y'.repeat(300)] });
      assert.equal(result.config.classificationHints[0].length, 300);
      assert.equal(result.config.classificationHints[1].length, 300);
      assert.equal(result.warnings.length, 1);
      assert.match(result.warnings[0], /classificationHints\[0\].*300/);
    });

    test('more than 20 hints keeps the first 20 with a warning', () => {
      const hints = Array.from({ length: 25 }, (_, i) => `hint ${i}`);
      const result = S({ classificationHints: hints });
      assert.equal(result.config.classificationHints.length, 20);
      assert.equal(result.config.classificationHints[19], 'hint 19');
      assert.equal(result.warnings.length, 1);
      assert.match(result.warnings[0], /20/);
    });
  });
});

describe('merging', () => {
  const merge = (p, r) => mergeConfigs(p && cfg(p), r && cfg(r), routing);

  test('no files gives the defaults', () => {
    const m = merge(null, null);
    assert.equal(m.prefer, 'balanced');
    assert.equal(m.announce, 'always');
    assert.equal(m.fable, 'ask');
    assert.equal(m.maxModel, null);
    assert.deepEqual(m.exclude, []);
    assert.deepEqual(m.hints, []);
    assert.equal(m.refreshClaudeMd, false);
    assert.deepEqual(m.settingSources, {
      prefer: 'default', announce: 'default', fable: 'default', maxModel: 'default', refreshClaudeMd: 'default',
    });
  });

  test('prefer and announce: project beats personal beats default', () => {
    let m = merge({ prefer: 'cost', announce: 'never' }, { prefer: 'quality', announce: 'changes' });
    assert.equal(m.prefer, 'quality');
    assert.equal(m.announce, 'changes');
    assert.equal(m.settingSources.prefer, 'project');
    m = merge({ prefer: 'cost', announce: 'never' }, {});
    assert.equal(m.prefer, 'cost');
    assert.equal(m.announce, 'never');
    assert.equal(m.settingSources.prefer, 'personal');
  });

  test('fable: ask wins, auto only when nobody says ask', () => {
    assert.equal(merge({ fable: 'auto' }, { fable: 'ask' }).fable, 'ask');
    assert.equal(merge({ fable: 'ask' }, { fable: 'auto' }).fable, 'ask');
    assert.equal(merge({ fable: 'auto' }, {}).fable, 'auto');
    assert.equal(merge(null, { fable: 'auto' }).fable, 'auto');
    assert.equal(merge({}, {}).fable, 'ask');
    assert.equal(merge({ fable: 'auto' }, { fable: 'auto' }).fable, 'auto');
  });

  test('maxModel: the smaller tier wins, unset when neither sets it', () => {
    assert.equal(merge({ maxModel: 'opus' }, { maxModel: 'sonnet' }).maxModel, 'sonnet');
    assert.equal(merge({ maxModel: 'haiku' }, { maxModel: 'opus' }).maxModel, 'haiku');
    assert.equal(merge({ maxModel: 'opus' }, {}).maxModel, 'opus');
    assert.equal(merge({}, {}).maxModel, null);
    assert.equal(merge({ maxModel: 'haiku' }, { maxModel: 'opus' }).settingSources.maxModel, 'personal');
  });

  test('refreshClaudeMd: only the project file turns it on, a personal false turns it off', () => {
    const both = (p, r) => {
      const m = merge(p, r);
      return [m.refreshClaudeMd, m.settingSources.refreshClaudeMd];
    };
    assert.deepEqual(both(null, { refreshClaudeMd: true }), [true, 'project']);
    assert.deepEqual(both({}, { refreshClaudeMd: true }), [true, 'project']);
    assert.deepEqual(both({ refreshClaudeMd: true }, { refreshClaudeMd: true }), [true, 'project']);
    assert.deepEqual(both({ refreshClaudeMd: true }, null), [false, 'default']);
    assert.deepEqual(both({ refreshClaudeMd: true }, {}), [false, 'default']);
    assert.deepEqual(both({ refreshClaudeMd: true }, { refreshClaudeMd: false }), [false, 'project']);
    assert.deepEqual(both({ refreshClaudeMd: false }, { refreshClaudeMd: true }), [false, 'personal']);
    assert.deepEqual(both({ refreshClaudeMd: false }, {}), [false, 'personal']);
    assert.deepEqual(both({ refreshClaudeMd: false }, { refreshClaudeMd: false }), [false, 'project']);
  });

  test('exclude is the union', () => {
    assert.deepEqual(merge({ exclude: ['fable', 'haiku'] }, { exclude: ['haiku', 'opus'] }).exclude.sort(), ['fable', 'haiku', 'opus']);
  });

  test('overrides: per cell, project wins', () => {
    const m = merge(
      { overrides: { coding: { low: 'sonnet', high: 'sonnet' }, chat: { low: 'sonnet' } } },
      { overrides: { coding: { low: 'opus' } } },
    );
    assert.deepEqual(m.overrides.coding.low, { model: 'opus', source: 'project' });
    assert.deepEqual(m.overrides.coding.high, { model: 'sonnet', source: 'personal' });
    assert.deepEqual(m.overrides.chat.low, { model: 'sonnet', source: 'personal' });
  });

  test('hints: project first, then personal, duplicates removed, at most 20', () => {
    const m = merge({ classificationHints: ['p1', 'shared', 'p2'] }, { classificationHints: ['r1', 'shared'] });
    assert.deepEqual(m.hints, ['r1', 'shared', 'p1', 'p2']);
    const many = Array.from({ length: 20 }, (_, i) => `r${i}`);
    const capped = merge({ classificationHints: ['p'] }, { classificationHints: many });
    assert.equal(capped.hints.length, 20);
    assert.equal(capped.hints[0], 'r0');
    assert.equal(capped.hints.includes('p'), false);
  });
});

describe('resolving', () => {
  test('defaults equal routing.json', () => {
    const res = resolve();
    for (const [type, def] of Object.entries(routing.types)) {
      for (const level of routing.levels) assert.equal(res.table[type][level], def[level], `${type} ${level}`);
    }
    assert.deepEqual(res.changes, []);
    assert.equal(res.top, 'fable');
    assert.equal(res.fableMode, 'ask');
    assert.equal(res.tiebreak, 'higher');
  });

  test('prefer quality moves medium and high one tier up, never above opus, low untouched', () => {
    const res = resolve(null, { prefer: 'quality' });
    assert.equal(res.table.coding.low, 'haiku');
    assert.equal(res.table.coding.medium, 'opus');
    assert.equal(res.table.coding.high, 'opus');
    assert.equal(res.table.summarization.medium, 'sonnet');
    assert.equal(res.table.summarization.high, 'opus');
    assert.equal(res.table.agentic.low, 'sonnet');
    assert.equal(res.table.agentic.medium, 'opus');
    assert.equal(res.table.chat.medium, 'opus');
  });

  test('prefer cost and balanced leave the table alone, cost changes the tiebreak', () => {
    const cost = resolve(null, { prefer: 'cost' });
    assert.deepEqual(cost.table, resolve().table);
    assert.equal(cost.tiebreak, 'lower');
    assert.equal(resolve(null, { prefer: 'balanced' }).tiebreak, 'higher');
    assert.equal(resolve(null, { prefer: 'quality' }).tiebreak, 'higher');
  });

  test('an override beats the quality shift and may name fable', () => {
    const res = resolve(null, { prefer: 'quality', overrides: { coding: { medium: 'haiku', high: 'fable' } } });
    assert.equal(res.table.coding.medium, 'haiku');
    assert.equal(res.table.coding.high, 'fable');
    const change = res.changes.find((c) => c.type === 'coding' && c.level === 'medium');
    assert.deepEqual(change, { type: 'coding', level: 'medium', from: 'sonnet', to: 'haiku', rule: 'override', source: 'project' });
  });

  test('maxModel limits to the nearest allowed tier below', () => {
    const res = resolve(null, { maxModel: 'sonnet' });
    assert.equal(res.table.coding.high, 'sonnet');
    assert.equal(res.table.coding.medium, 'sonnet');
    assert.equal(res.top, 'sonnet');
    assert.equal(res.fableMode, 'unavailable');
    const change = res.changes.find((c) => c.type === 'coding' && c.level === 'high');
    assert.equal(change.rule, 'limit');
  });

  test('exclude takes the nearest allowed tier below, else the nearest above', () => {
    const mid = resolve(null, { exclude: ['sonnet'] });
    assert.equal(mid.table.coding.medium, 'haiku');
    assert.equal(mid.table.agentic.low, 'haiku');
    const low = resolve(null, { exclude: ['haiku'] });
    assert.equal(low.table.coding.low, 'sonnet');
    assert.equal(low.table.summarization.medium, 'sonnet');
    const both = resolve(null, { exclude: ['haiku', 'sonnet'] });
    assert.equal(both.table.coding.low, 'opus');
    assert.equal(both.table.coding.medium, 'opus');
  });

  test('an override naming a model above maxModel is limited', () => {
    const res = resolve(null, { maxModel: 'opus', overrides: { chat: { low: 'fable' } } });
    assert.equal(res.table.chat.low, 'opus');
  });

  test('exclude fable makes fable unavailable and top is opus', () => {
    const res = resolve(null, { exclude: ['fable'] });
    assert.equal(res.top, 'opus');
    assert.equal(res.fableMode, 'unavailable');
  });

  test('fableMode follows the merged fable value when fable is allowed', () => {
    assert.equal(resolve(null, { fable: 'auto' }).fableMode, 'auto');
  });

  test('an empty allowed set warns and ignores both exclude and maxModel', () => {
    const res = resolve(null, { exclude: ['haiku', 'sonnet', 'opus', 'fable'], maxModel: 'sonnet' });
    assert.equal(res.warnings.length, 1);
    assert.equal(res.warnings[0].message, 'exclude and maxModel leave no model to use; both are ignored');
    assert.deepEqual(res.table, resolve().table);
    assert.equal(res.top, 'fable');
  });

  test('exclude and maxModel that contradict each other also warn', () => {
    const res = resolve(null, { exclude: ['haiku'], maxModel: 'haiku' });
    assert.equal(res.warnings.length, 1);
  });

  test('hash is stable for equal input and changes with table, hints and settings', () => {
    const base = resolve();
    assert.equal(base.hash, resolve().hash);
    assert.match(base.hash, /^[0-9a-f]{12}$/);
    const hashes = new Set([
      base.hash,
      resolve(null, { prefer: 'quality' }).hash,
      resolve(null, { prefer: 'cost' }).hash,
      resolve(null, { overrides: { coding: { low: 'sonnet' } } }).hash,
      resolve(null, { classificationHints: ['x'] }).hash,
      resolve(null, { classificationHints: ['y'] }).hash,
      resolve(null, { announce: 'never' }).hash,
      resolve(null, { fable: 'auto' }).hash,
      resolve(null, { maxModel: 'opus' }).hash,
    ]);
    assert.equal(hashes.size, 9);
  });

  test('settings that do not change anything keep the hash', () => {
    assert.equal(resolve(null, { prefer: 'balanced', version: 1 }).hash, resolve().hash);
  });

  test('refreshClaudeMd is carried through and changes neither the hash nor the block', () => {
    const on = resolve(null, { refreshClaudeMd: true });
    assert.equal(on.refreshClaudeMd, true);
    assert.equal(resolve().refreshClaudeMd, false);
    assert.equal(on.hash, resolve().hash);
    assert.equal(renderClaudeMd(data, on), renderClaudeMd(data, resolve()));
    assert.equal(renderHook(data, on, {}), renderHook(data, resolve(), {}));
  });

  test('the policy text is part of the hash', () => {
    const merged = mergeConfigs(null, null, routing);
    assert.notEqual(resolveTable(routing, merged, 'a').hash, resolveTable(routing, merged, 'b').hash);
  });
});

describe('pick', () => {
  test('default table', () => {
    const p = pickModel(resolve(), 'coding', 'medium');
    assert.equal(p.model, 'sonnet');
    assert.equal(explainPick(p), 'coding, medium: default table');
    assert.deepEqual(p.steps, [{ rule: 'default', model: 'sonnet' }]);
  });

  test('override', () => {
    const p = pickModel(resolve(null, { overrides: { coding: { medium: 'opus' } } }), 'coding', 'medium');
    assert.equal(p.model, 'opus');
    assert.equal(explainPick(p), 'coding, medium: override in project config (default table: sonnet)');
    assert.equal(p.steps[1].source, 'project');
  });

  test('override from the personal file', () => {
    const p = pickModel(resolve({ overrides: { coding: { medium: 'opus' } } }), 'coding', 'medium');
    assert.match(explainPick(p), /override in personal config/);
  });

  test('quality shift', () => {
    const quality = resolve(null, { prefer: 'quality' });
    const p = pickModel(quality, 'analysis', 'medium');
    assert.equal(p.model, 'opus');
    assert.equal(explainPick(p), 'analysis, medium: prefer quality moved it one tier up (default table: sonnet)');
    const q = pickModel(quality, 'summarization', 'high');
    assert.equal(explainPick(q), 'summarization, high: prefer quality moved it one tier up (default table: sonnet)');
    assert.equal(explainPick(pickModel(quality, 'analysis', 'high')), 'analysis, high: default table');
    assert.equal(explainPick(pickModel(quality, 'analysis', 'low')), 'analysis, low: default table');
  });

  test('limit', () => {
    const p = pickModel(resolve(null, { maxModel: 'sonnet' }), 'coding', 'high');
    assert.equal(p.model, 'sonnet');
    assert.equal(explainPick(p), 'coding, high: limited to sonnet by maxModel (would be opus)');
  });

  test('limit by exclude', () => {
    const p = pickModel(resolve(null, { exclude: ['opus'] }), 'coding', 'high');
    assert.equal(explainPick(p), 'coding, high: limited to sonnet by exclude (would be opus)');
  });
});

describe('rendering', () => {
  const DEFAULT_TABLE = [
    '| Task types | low | medium | high |',
    '|---|---|---|---|',
    '| coding, analysis, creative, vision | haiku | sonnet | opus |',
    '| summarization, extraction, classification, translation | haiku | haiku | sonnet |',
    '| chat | haiku | sonnet | sonnet |',
    '| agentic | sonnet | sonnet | opus |',
  ].join('\n');

  test('the default table text is exact', () => {
    assert.equal(renderTable(routing, resolve().table), DEFAULT_TABLE);
    assert.ok(rules(resolve()).includes(DEFAULT_TABLE));
  });

  test('an override splits a group and keeps routing order', () => {
    const table = renderTable(routing, resolve(null, { overrides: { analysis: { high: 'sonnet' } } }).table);
    assert.equal(table.split('\n')[2], '| coding, creative, vision | haiku | sonnet | opus |');
    assert.equal(table.split('\n')[3], '| analysis, chat | haiku | sonnet | sonnet |');
    assert.equal(table.split('\n')[4], '| summarization, extraction, classification, translation | haiku | haiku | sonnet |');
  });

  test('a split type that matches another type joins that row, placed by first member', () => {
    const lines = renderTable(routing, resolve(null, { overrides: { coding: { low: 'sonnet' } } }).table).split('\n');
    assert.equal(lines[2], '| coding, agentic | sonnet | sonnet | opus |');
    assert.equal(lines[3], '| analysis, creative, vision | haiku | sonnet | opus |');
    assert.equal(lines.length, 6);
  });

  test('the three announce variants', () => {
    for (const a of ['always', 'changes', 'never']) {
      const text = rules(resolve(null, { announce: a }));
      assert.ok(text.includes(data.policy[`announce.${a}`]), a);
    }
  });

  test('the three fable variants, unavailable names the top tier', () => {
    assert.ok(rules(resolve()).includes(data.policy['fable.ask']));
    assert.ok(rules(resolve(null, { fable: 'auto' })).includes(data.policy['fable.auto']));
    const text = rules(resolve(null, { maxModel: 'sonnet' }));
    assert.ok(text.includes(data.policy['fable.unavailable'].replace('{{TOP}}', 'sonnet')));
    assert.equal(text.includes('{{TOP}}'), false);
  });

  test('tiebreak wording follows prefer', () => {
    assert.match(rules(resolve()), /take the higher one/);
    assert.match(rules(resolve(null, { prefer: 'cost' })), /take the lower one/);
  });

  test('no hints: the hints line vanishes without stray blank lines', () => {
    const text = rules(resolve());
    assert.equal(text.includes('{{'), false);
    assert.equal(/\n\n\n/.test(text), false);
    assert.equal(text.includes(data.policy['hints.intro']), false);
    assert.match(text, /take the higher one\.\n\n\*\*2\./);
  });

  test('hints: intro then one line per hint, blank line around the block', () => {
    const text = rules(resolve(null, { classificationHints: ['Billing code is high', 'Docs are low'] }));
    assert.match(text, /take the higher one\.\n\n.+\n- Billing code is high\n- Docs are low\n\n\*\*2\./);
    assert.ok(text.includes(data.policy['hints.intro']));
    assert.equal(text.includes('{{'), false);
    assert.equal(/\n\n\n/.test(text), false);
  });

  describe('calibration line', () => {
    const line = (res, sources) => rules(res, { sources }).split('\n').find((l) => l.startsWith('Calibration:'));

    test('absent when no file applies', () => {
      assert.equal(line(resolve(), NONE), undefined);
      assert.equal(rules(resolve()).includes('Calibration'), false);
    });

    test('sources only', () => {
      assert.equal(line(resolve(), { project: true, personal: false }), 'Calibration: project .model-advisor.json.');
      assert.equal(line(resolve(), { project: false, personal: true }), 'Calibration: personal model-advisor.json.');
      assert.equal(line(resolve(), { project: true, personal: true }),
        'Calibration: project .model-advisor.json and personal model-advisor.json.');
    });

    test('details, in order', () => {
      const res = resolve(null, {
        prefer: 'cost', maxModel: 'opus', overrides: { coding: { low: 'sonnet', high: 'sonnet' } }, classificationHints: ['a', 'b'],
      });
      assert.equal(line(res, { project: true, personal: false }),
        'Calibration: project .model-advisor.json (prefer cost, largest model opus, 2 overrides, 2 hints).');
    });

    test('singular forms', () => {
      const res = resolve(null, { overrides: { coding: { low: 'sonnet' } }, classificationHints: ['a'] });
      assert.equal(line(res, { project: true, personal: false }),
        'Calibration: project .model-advisor.json (1 override, 1 hint).');
    });

    test('maxModel at the largest tier is not mentioned', () => {
      const res = resolve(null, { maxModel: 'fable' });
      assert.equal(line(res, { project: true, personal: false }), 'Calibration: project .model-advisor.json.');
    });

    test('it sits after a blank line so the table is not extended', () => {
      const text = rules(resolve(), { sources: { project: true, personal: false } });
      assert.match(text, /\| agentic \| sonnet \| sonnet \| opus \|\n\nCalibration: /);
    });
  });

  test('problems block: up to three lines then a count', () => {
    const problems = (n) => Array.from({ length: n }, (_, i) => ({ file: 'project', message: `m${i}` }));
    const three = renderHook(data, resolve(), { problems: problems(3) });
    assert.ok(three.endsWith(`${data.policy['note.problems']}\n- project: m0\n- project: m1\n- project: m2`));
    const five = renderHook(data, resolve(), { problems: problems(5) });
    assert.ok(five.endsWith('- project: m2\n- and 2 more'));
    assert.equal(five.includes('m3'), false);
    assert.equal(renderHook(data, resolve(), {}).includes(data.policy['note.problems']), false);
  });

  test('hook text layout: header, optional note, rules, footer', () => {
    const plain = renderHook(data, resolve(), {});
    assert.equal(plain, [data.policy.header, rules(resolve()), data.policy.footer].join('\n\n'));
    const noted = renderHook(data, resolve(), { note: 'NOTE' });
    assert.equal(noted, [data.policy.header, 'NOTE', rules(resolve()), data.policy.footer].join('\n\n'));
    assert.ok(plain.startsWith('[model-advisor]'));
  });

  test('hook text drops hints from the end to fit the limit', () => {
    const hints = Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(300, 'z'));
    const res = resolve(null, { classificationHints: hints });
    const text = renderHookFitting(data, res, { sources: { project: true, personal: false } });
    assert.ok(text.length <= 9000, `length ${text.length}`);
    assert.ok(text.includes('- 0zzz'));
    assert.equal(text.includes('- 19zz'), false);
    assert.equal(text.includes('{{'), false);
  });

  test('the default hook text stays within 350 characters of its 1.0.0 size', () => {
    // 3524 is the length of the default hook text in 1.0.0. Every session pays for this text.
    const text = renderHook(data, resolve(), {});
    assert.ok(text.length <= 3524 + 350, `length ${text.length}, the budget is ${3524 + 350}`);
  });

  test('the rules hold one team line that says when to use a team and when not to', () => {
    const lines = rules(resolve()).split('\n').filter((l) => l.startsWith('- Team or one agent:'));
    assert.equal(lines.length, 1);
    const line = lines[0];
    assert.ok(line.length <= 330, `the team line has ${line.length} characters, the limit is 330`);
    assert.match(line, /only when the person asks/);
    assert.match(line, /three or more independent pieces/);
    assert.match(line, /none sharing a file/);
    assert.match(line, /Otherwise one agent/);
    assert.ok(rules(resolve()).indexOf('- Team or one agent:') > rules(resolve()).indexOf('**4. Act on it.**'));
  });

  test('the refreshed note names the file, asks for one mention and stays short', () => {
    const note = data.policy['note.refreshed'];
    assert.ok(note.includes('{{FILE}}'), 'the note must name the file through {{FILE}}');
    assert.match(note, /once/);
    assert.match(note, /committed/);
    assert.match(note, /refreshClaudeMd/);
    assert.match(note, /Do nothing else about it\.$/);
    const filled = note.replaceAll('{{FILE}}', '.claude/CLAUDE.md');
    assert.equal(filled.includes('{{'), false);
    assert.equal(filled.includes('\n'), false);
    assert.ok(filled.length <= 420, `the note has ${filled.length} characters, the limit is 420`);
  });

  test('claude-md block layout', () => {
    const res = resolve();
    const block = renderClaudeMd(data, res);
    const lines = block.split('\n');
    assert.equal(lines[0], `<!-- model-advisor:start hash=${res.hash} -->`);
    assert.equal(lines[1], '## Model selection');
    assert.equal(lines[2], '');
    assert.equal(lines[3], data.policy.header);
    assert.equal(lines[lines.length - 1], '<!-- model-advisor:end -->');
    assert.equal(lines[lines.length - 2], data.policy['note.generated']);
  });

  test('the skill region equals the committed SKILL.md region', () => {
    const skill = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8').split('\n');
    const start = skill.findIndex((l) => l.startsWith('<!-- policy:start'));
    const end = skill.findIndex((l) => l === '<!-- policy:end -->');
    assert.equal(renderSkillRegion(data), skill.slice(start + 1, end).join('\n'));
  });

  test('a damaged policy is reported, not rendered', () => {
    assert.throws(() => parsePolicy('<!-- section: header -->\nx'), /missing section/);
    const text = fs.readFileSync(path.join(skillDir, 'policy.md'), 'utf8').replace('{{TABLE}}', 'table');
    assert.throws(() => parsePolicy(text), /\{\{TABLE\}\}/);
  });

  test('text before the first section line is ignored', () => {
    const policy = parsePolicy(fs.readFileSync(path.join(skillDir, 'policy.md'), 'utf8'));
    assert.equal(policy.header.startsWith('[model-advisor]'), true);
    assert.equal(policy['announce.never'], 'Route silently: do not print an advisor line.');
  });
});

describe('discovery', () => {
  const touch = (file, text = '{}') => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };

  test('the nearest project file wins', (t) => {
    const root = tempDir(t);
    touch(path.join(root, '.model-advisor.json'));
    touch(path.join(root, 'a', '.model-advisor.json'));
    fs.mkdirSync(path.join(root, 'a', 'b', 'c'), { recursive: true });
    assert.equal(findProjectFile(path.join(root, 'a', 'b', 'c')), path.join(root, 'a', '.model-advisor.json'));
    assert.equal(findProjectFile(root), path.join(root, '.model-advisor.json'));
  });

  test('the search stops at a .git directory', (t) => {
    const root = tempDir(t);
    touch(path.join(root, '.model-advisor.json'));
    fs.mkdirSync(path.join(root, 'repo', '.git'), { recursive: true });
    fs.mkdirSync(path.join(root, 'repo', 'src'), { recursive: true });
    assert.equal(findProjectFile(path.join(root, 'repo', 'src')), null);
  });

  test('the search stops at a .git file', (t) => {
    const root = tempDir(t);
    touch(path.join(root, '.model-advisor.json'));
    touch(path.join(root, 'wt', '.git'), 'gitdir: elsewhere');
    assert.equal(findProjectFile(path.join(root, 'wt')), null);
  });

  test('a project file next to .git is found', (t) => {
    const root = tempDir(t);
    fs.mkdirSync(path.join(root, '.git'));
    touch(path.join(root, '.model-advisor.json'));
    assert.equal(findProjectFile(root), path.join(root, '.model-advisor.json'));
  });

  test('no project file anywhere gives null', (t) => {
    const root = tempDir(t);
    fs.mkdirSync(path.join(root, 'x'));
    // The temp folder is outside any repository, so the walk reaches the filesystem root.
    const found = findProjectFile(path.join(root, 'x'));
    assert.ok(found === null || path.dirname(found) !== path.join(root, 'x'));
  });

  test('project root: the project file folder, else the nearest .git, else cwd', (t) => {
    const root = tempDir(t);
    touch(path.join(root, 'p', '.model-advisor.json'));
    fs.mkdirSync(path.join(root, 'p', 'src'), { recursive: true });
    const file = path.join(root, 'p', '.model-advisor.json');
    assert.equal(findProjectRoot(path.join(root, 'p', 'src'), file), path.join(root, 'p'));

    fs.mkdirSync(path.join(root, 'g', '.git'), { recursive: true });
    fs.mkdirSync(path.join(root, 'g', 'deep', 'er'), { recursive: true });
    assert.equal(findProjectRoot(path.join(root, 'g', 'deep', 'er'), null), path.join(root, 'g'));
    assert.equal(findProjectRoot(path.join(root, 'g'), null), path.join(root, 'g'));

    fs.mkdirSync(path.join(root, 'plain'), { recursive: true });
    const result = findProjectRoot(path.join(root, 'plain'), null);
    assert.ok(result === path.join(root, 'plain') || fs.existsSync(path.join(result, '.git')));
  });

  test('personal config path: CLAUDE_CONFIG_DIR wins, else the home folder', () => {
    assert.equal(personalConfigPath({ CLAUDE_CONFIG_DIR: path.join('x', 'cfg'), HOME: 'h' }), path.join('x', 'cfg', 'model-advisor.json'));
    assert.equal(personalConfigPath({ CLAUDE_CONFIG_DIR: '', HOME: 'h' }), path.join('h', '.claude', 'model-advisor.json'));
    assert.equal(personalConfigPath({ USERPROFILE: 'u' }), path.join('u', '.claude', 'model-advisor.json'));
  });
});

describe('CLAUDE.md block helpers', () => {
  const block = '<!-- model-advisor:start hash=abc123 -->\nbody\n<!-- model-advisor:end -->';

  test('findBlock reads the hash and the range', () => {
    const text = `before\n\n${block}\n\nafter\n`;
    const found = findBlock(text);
    assert.equal(found.hash, 'abc123');
    assert.equal(text.slice(found.start, found.end), `${block}\n`);
    assert.equal(findBlock('nothing here'), null);
    assert.equal(findBlock('<!-- model-advisor:start hash=a -->\nno end'), null);
  });

  test('applyBlock appends with one blank line and ends with one newline', () => {
    assert.equal(applyBlock('# Title\n', block), `# Title\n\n${block}\n`);
    assert.equal(applyBlock('# Title\n\n\n', block), `# Title\n\n${block}\n`);
    assert.equal(applyBlock('', block), `${block}\n`);
  });

  test('applyBlock replaces in place and keeps the rest', () => {
    const next = block.replace('abc123', 'def456').replace('body', 'new body');
    const result = applyBlock(`top\n\n${block}\n\nbottom\n`, next);
    assert.equal(result, `top\n\n${next}\n\nbottom\n`);
  });

  test('removeBlock removes the block and one adjacent blank line', () => {
    assert.equal(removeBlock(`top\n\n${block}\n\nbottom\n`), 'top\n\nbottom\n');
    assert.equal(removeBlock(`top\n\n${block}\n`), 'top\n');
    assert.equal(removeBlock(`${block}\n\nbottom\n`), 'bottom\n');
    assert.equal(removeBlock('no block'), null);
  });

  test('replaceBlock swaps the block and nothing else', () => {
    const next = block.replace('abc123', 'def456').replace('body', 'new\nbody');
    assert.equal(replaceBlock(`top\n\n${block}\n\nbottom\n`, next), `top\n\n${next}\n\nbottom\n`);
    assert.equal(replaceBlock(`top\n${block}\ntail without newline`, next), `top\n${next}\ntail without newline`);
    assert.equal(replaceBlock(`top\n\n${block}`, next), `top\n\n${next}`, 'no newline is added at the end of the file');
    assert.equal(replaceBlock(`${block}\n\n\n`, next), `${next}\n\n\n`, 'blank lines at the end stay');
    assert.equal(replaceBlock(`x\n${block}\n`, block), `x\n${block}\n`);
    assert.equal(replaceBlock('no block here\n', next), null);
  });

  test('replaceBlock keeps CRLF line endings', () => {
    const crlf = (s) => s.replace(/\n/g, '\r\n');
    const next = block.replace('abc123', 'def456').replace('body', 'new\nbody');
    const result = replaceBlock(crlf(`top\n\n${block}\n\nbottom\n`), next);
    assert.equal(result, crlf(`top\n\n${next}\n\nbottom\n`));
    assert.equal(/[^\r]\n/.test(result), false, 'a bare LF was written into a CRLF file');
    assert.equal(replaceBlock(crlf(`top\n${block}`), next), crlf(`top\n${next}`));
  });

  test('refreshClaudeMdBlock rewrites the file and leaves no temporary file', (t) => {
    const dir = tempDir(t);
    const file = path.join(dir, 'CLAUDE.md');
    const next = block.replace('abc123', 'def456');
    fs.writeFileSync(file, `top\n\n${block}\n\nbottom\n`);
    assert.equal(refreshClaudeMdBlock(dir, file, next), 'written');
    assert.equal(fs.readFileSync(file, 'utf8'), `top\n\n${next}\n\nbottom\n`);
    assert.equal(refreshClaudeMdBlock(dir, file, next), 'unchanged');
    assert.equal(fs.readFileSync(file, 'utf8'), `top\n\n${next}\n\nbottom\n`);
    assert.deepEqual(fs.readdirSync(dir), ['CLAUDE.md']);
  });

  test('refreshClaudeMdBlock keeps the file mode', { skip: process.platform === 'win32' }, (t) => {
    const dir = tempDir(t);
    const file = path.join(dir, 'CLAUDE.md');
    fs.writeFileSync(file, `${block}\n`);
    fs.chmodSync(file, 0o640);
    assert.equal(refreshClaudeMdBlock(dir, file, block.replace('abc123', 'def456')), 'written');
    assert.equal(fs.statSync(file).mode & 0o777, 0o640);
  });

  test('refreshClaudeMdBlock refuses a file with no block, a folder, a large file and bytes that are not UTF-8', (t) => {
    const dir = tempDir(t);
    const file = path.join(dir, 'CLAUDE.md');
    const next = block.replace('abc123', 'def456');

    fs.writeFileSync(file, '# No block\n');
    assert.throws(() => refreshClaudeMdBlock(dir, file, next), /no Model selection section/);
    assert.equal(fs.readFileSync(file, 'utf8'), '# No block\n');

    assert.throws(() => refreshClaudeMdBlock(dir, path.join(dir, 'missing.md'), next));
    fs.mkdirSync(path.join(dir, 'folder.md'));
    assert.throws(() => refreshClaudeMdBlock(dir, path.join(dir, 'folder.md'), next), /not a regular file/);

    const big = `${block}\n${'x'.repeat(1024 * 1024)}`;
    fs.writeFileSync(file, big);
    assert.throws(() => refreshClaudeMdBlock(dir, file, next), /larger than 1048576 bytes/);
    assert.equal(fs.readFileSync(file, 'utf8'), big);

    const bytes = Buffer.concat([Buffer.from(`${block}\n`), Buffer.from([0xff, 0xfe, 0x0a])]);
    fs.writeFileSync(file, bytes);
    assert.throws(() => refreshClaudeMdBlock(dir, file, next), /not valid UTF-8/);
    assert.ok(fs.readFileSync(file).equals(bytes));

    assert.deepEqual(fs.readdirSync(dir).sort(), ['CLAUDE.md', 'folder.md']);
  });

  test('refreshClaudeMdBlock refuses a symbolic link and a file reached through one', (t) => {
    const dir = tempDir(t);
    const real = path.join(dir, 'real');
    const root = path.join(dir, 'root');
    fs.mkdirSync(real);
    fs.mkdirSync(root);
    const target = path.join(real, 'CLAUDE.md');
    fs.writeFileSync(target, `${block}\n`);
    try {
      fs.symlinkSync(target, path.join(root, 'CLAUDE.md'));
      fs.symlinkSync(real, path.join(root, '.claude'), 'dir');
    } catch (err) {
      t.skip(`cannot create symbolic links here (${err.code})`);
      return;
    }
    const next = block.replace('abc123', 'def456');
    assert.throws(() => refreshClaudeMdBlock(root, path.join(root, 'CLAUDE.md'), next), /not a regular file/);
    assert.throws(() => refreshClaudeMdBlock(root, path.join(root, '.claude', 'CLAUDE.md'), next), /symbolic link/);
    assert.equal(fs.readFileSync(target, 'utf8'), `${block}\n`);
  });
});
