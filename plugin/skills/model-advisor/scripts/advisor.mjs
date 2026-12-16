#!/usr/bin/env node
// model-advisor: reads calibration files, resolves the routing table, renders the
// routing rules, serves as the SessionStart hook and maintains a CLAUDE.md block.
// Zero dependencies, Node 18 or later, ESM.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT_PATH);
const SKILL_DIR = path.resolve(SCRIPT_DIR, '..');
const ROUTING_PATH = path.join(SKILL_DIR, 'routing.json');
const POLICY_PATH = path.join(SKILL_DIR, 'policy.md');
const SKILL_MD_PATH = path.join(SKILL_DIR, 'SKILL.md');
const PLUGIN_JSON_PATH = path.resolve(SCRIPT_DIR, '..', '..', '..', '.claude-plugin', 'plugin.json');

const PROJECT_FILE = '.model-advisor.json';
const PERSONAL_FILE = 'model-advisor.json';
const MAX_HINTS = 20;
const MAX_HINT_LENGTH = 300;
const HOOK_LIMIT = 9000;
const PREFER_VALUES = ['cost', 'balanced', 'quality'];
const FABLE_VALUES = ['ask', 'auto'];
const ANNOUNCE_VALUES = ['always', 'changes', 'never'];
// Session starts on which the hook may refresh the CLAUDE.md block. "compact" is left out:
// it fires in the middle of a task, where a changed file would be a surprise.
const REFRESH_SOURCES = ['startup', 'resume', 'clear'];
const MAX_REFRESH_BYTES = 1024 * 1024;
const KNOWN_KEYS = [
  '$schema', 'version', 'prefer', 'maxModel', 'exclude', 'fable', 'announce', 'overrides', 'classificationHints',
  'refreshClaudeMd',
];
const REQUIRED_SECTIONS = [
  'header', 'rules', 'footer', 'announce.always', 'announce.changes', 'announce.never',
  'fable.ask', 'fable.auto', 'fable.unavailable', 'hints.intro',
  'note.stale', 'note.personal', 'note.refreshed', 'note.problems', 'note.generated',
];
const RULES_PLACEHOLDERS = ['TIEBREAK', 'HINTS', 'TABLE', 'CALIBRATION', 'ANNOUNCE', 'FABLE'];

// An error that should be shown to the person as a plain message.
export class AdvisorError extends Error {}
// A wrong command line: usage goes to stderr and the exit code is 2.
export class UsageError extends Error {}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// ---------------------------------------------------------------------------
// Data files

export function loadData() {
  let routing;
  let policyText;
  try {
    routing = JSON.parse(fs.readFileSync(ROUTING_PATH, 'utf8'));
  } catch (err) {
    throw new AdvisorError(`cannot read routing.json (${err.message})`);
  }
  try {
    policyText = fs.readFileSync(POLICY_PATH, 'utf8');
  } catch (err) {
    throw new AdvisorError(`cannot read policy.md (${err.message})`);
  }
  return {
    routing,
    policy: parsePolicy(policyText),
    policyHash: sha256(policyText),
  };
}

export function pluginVersion() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PLUGIN_JSON_PATH, 'utf8'));
    return typeof parsed.version === 'string' ? parsed.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

// Sections start with a line "<!-- section: NAME -->". Text before the first one is ignored.
export function parsePolicy(text) {
  const sections = {};
  let name = null;
  let lines = [];
  const flush = () => {
    if (name !== null) sections[name] = lines.join('\n').replace(/^\n+/, '').replace(/\n+$/, '');
  };
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const match = /^<!--\s*section:\s*([A-Za-z0-9_.-]+)\s*-->\s*$/.exec(line);
    if (match) {
      flush();
      name = match[1];
      lines = [];
    } else {
      lines.push(line);
    }
  }
  flush();
  for (const required of REQUIRED_SECTIONS) {
    if (typeof sections[required] !== 'string') {
      throw new AdvisorError(`policy.md is damaged: missing section "${required}"`);
    }
  }
  for (const placeholder of RULES_PLACEHOLDERS) {
    if (!sections.rules.includes(`{{${placeholder}}}`)) {
      throw new AdvisorError(`policy.md is damaged: the rules section lacks {{${placeholder}}}`);
    }
  }
  return sections;
}

// ---------------------------------------------------------------------------
// Sanitizing one config file

export function cleanHint(text) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .trim();
}

function describe(value) {
  const text = JSON.stringify(value);
  return text === undefined ? String(value) : text;
}

function sanitizeOverrides(raw, routing, errors) {
  const result = {};
  if (!isPlainObject(raw)) {
    errors.push('overrides must be an object like { "<task type>": { "<complexity>": "<model>" } }');
    return result;
  }
  for (const [type, cells] of Object.entries(raw)) {
    if (!Object.hasOwn(routing.types, type)) {
      errors.push(`overrides.${type}: unknown task type`);
      continue;
    }
    if (!isPlainObject(cells)) {
      errors.push(`overrides.${type}: must be an object of complexity levels (${routing.levels.join(', ')})`);
      continue;
    }
    for (const [level, tier] of Object.entries(cells)) {
      if (!routing.levels.includes(level)) {
        errors.push(`overrides.${type}.${level}: unknown complexity (${routing.levels.join(', ')})`);
      } else if (typeof tier !== 'string' || !routing.tiers.includes(tier)) {
        errors.push(`overrides.${type}.${level}: ${describe(tier)} is not a model (${routing.tiers.join(', ')})`);
      } else {
        result[type] = result[type] || {};
        result[type][level] = tier;
      }
    }
  }
  return result;
}

function sanitizeHints(raw, errors, warnings) {
  if (!Array.isArray(raw)) {
    errors.push('classificationHints must be an array of strings');
    return [];
  }
  const hints = [];
  raw.forEach((entry, index) => {
    if (typeof entry !== 'string') {
      errors.push(`classificationHints[${index}]: must be a string`);
      return;
    }
    let hint = cleanHint(entry);
    if (hint === '') return;
    if (hint.length > MAX_HINT_LENGTH) {
      hint = hint.slice(0, MAX_HINT_LENGTH).trimEnd();
      warnings.push(`classificationHints[${index}]: longer than ${MAX_HINT_LENGTH} characters (cut)`);
    }
    hints.push(hint);
  });
  if (hints.length > MAX_HINTS) {
    warnings.push(`classificationHints: more than ${MAX_HINTS} hints (kept the first ${MAX_HINTS})`);
    hints.length = MAX_HINTS;
  }
  return hints;
}

// Never throws. Returns { config, errors, warnings } with plain message strings.
export function sanitizeConfig(raw, routing) {
  const errors = [];
  const warnings = [];
  const config = {};
  if (!isPlainObject(raw)) {
    return { config, errors: ['expected a JSON object'], warnings };
  }
  const tiers = routing.tiers;
  for (const key of Object.keys(raw)) {
    if (!KNOWN_KEYS.includes(key)) warnings.push(`unknown key "${key}" (ignored)`);
  }
  if ('version' in raw) {
    const v = raw.version;
    if (Number.isInteger(v) && v >= 1) config.version = v;
    else warnings.push('version must be an integer of 1 or more (ignored)');
  }
  const enums = [['prefer', PREFER_VALUES], ['fable', FABLE_VALUES], ['announce', ANNOUNCE_VALUES], ['maxModel', tiers]];
  for (const [field, allowed] of enums) {
    if (!(field in raw)) continue;
    if (typeof raw[field] === 'string' && allowed.includes(raw[field])) config[field] = raw[field];
    else errors.push(`${field} must be one of: ${allowed.join(', ')}`);
  }
  if ('refreshClaudeMd' in raw) {
    if (typeof raw.refreshClaudeMd === 'boolean') config.refreshClaudeMd = raw.refreshClaudeMd;
    else errors.push('refreshClaudeMd must be true or false');
  }
  if ('exclude' in raw) {
    if (!Array.isArray(raw.exclude)) {
      errors.push(`exclude must be an array of models (${tiers.join(', ')})`);
    } else {
      const list = [];
      raw.exclude.forEach((entry, index) => {
        if (typeof entry !== 'string' || !tiers.includes(entry)) {
          errors.push(`exclude[${index}]: ${describe(entry)} is not a model (${tiers.join(', ')})`);
        } else if (!list.includes(entry)) {
          list.push(entry);
        }
      });
      config.exclude = list;
    }
  }
  if ('overrides' in raw) config.overrides = sanitizeOverrides(raw.overrides, routing, errors);
  if ('classificationHints' in raw) config.classificationHints = sanitizeHints(raw.classificationHints, errors, warnings);
  return { config, errors, warnings };
}

export function sanitizeConfigText(text, routing) {
  let parsed;
  try {
    parsed = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch (err) {
    return { config: {}, errors: [`not valid JSON (${err.message})`], warnings: [] };
  }
  return sanitizeConfig(parsed, routing);
}

// Reads and sanitizes a file. Returns null when the file does not exist.
export function loadConfigFile(file, routing) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  let result;
  if (!stat.isFile()) {
    result = { config: {}, errors: ['not a regular file'], warnings: [] };
  } else {
    try {
      result = sanitizeConfigText(fs.readFileSync(file, 'utf8'), routing);
    } catch (err) {
      result = { config: {}, errors: [`cannot read file (${err.message})`], warnings: [] };
    }
  }
  return { path: file, ...result };
}

// ---------------------------------------------------------------------------
// Discovery

export function personalConfigPath(env) {
  const configured = env.CLAUDE_CONFIG_DIR;
  if (typeof configured === 'string' && configured !== '') {
    return path.join(configured, PERSONAL_FILE);
  }
  const home = env.HOME || env.USERPROFILE || os.homedir();
  return path.join(home, '.claude', PERSONAL_FILE);
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function exists(file) {
  try {
    fs.statSync(file);
    return true;
  } catch {
    return false;
  }
}

// Walks up from cwd. A project file stops the search, so does a .git entry.
export function findProjectFile(cwd) {
  let dir = path.resolve(cwd);
  for (;;) {
    const candidate = path.join(dir, PROJECT_FILE);
    if (isFile(candidate)) return candidate;
    if (exists(path.join(dir, '.git'))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function findProjectRoot(cwd, projectFile) {
  if (projectFile) return path.dirname(projectFile);
  let dir = path.resolve(cwd);
  for (;;) {
    if (exists(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(cwd);
    dir = parent;
  }
}

// ---------------------------------------------------------------------------
// Merging

function dedupe(list) {
  return [...new Set(list)];
}

// personal and project are sanitized configs (or null when there is no such file).
export function mergeConfigs(personal, project, routing) {
  const P = personal || {};
  const R = project || {};
  const tiers = routing.tiers;
  const settingSources = {};
  const pick = (field, fallback) => {
    if (R[field] !== undefined) { settingSources[field] = 'project'; return R[field]; }
    if (P[field] !== undefined) { settingSources[field] = 'personal'; return P[field]; }
    settingSources[field] = 'default';
    return fallback;
  };
  const prefer = pick('prefer', 'balanced');
  const announce = pick('announce', 'always');

  let fable = 'ask';
  settingSources.fable = 'default';
  for (const wanted of ['ask', 'auto']) {
    const from = R.fable === wanted ? 'project' : P.fable === wanted ? 'personal' : null;
    if (from) { fable = wanted; settingSources.fable = from; break; }
  }

  let maxModel = null;
  settingSources.maxModel = 'default';
  for (const [name, cfg] of [['project', R], ['personal', P]]) {
    if (cfg.maxModel === undefined) continue;
    if (maxModel === null || tiers.indexOf(cfg.maxModel) < tiers.indexOf(maxModel)) {
      maxModel = cfg.maxModel;
      settingSources.maxModel = name;
    }
  }

  // Only the project file can turn the CLAUDE.md refresh on. The personal file can only turn it off.
  let refreshClaudeMd = R.refreshClaudeMd === true;
  settingSources.refreshClaudeMd = R.refreshClaudeMd === undefined ? 'default' : 'project';
  if (P.refreshClaudeMd === false) {
    if (refreshClaudeMd || R.refreshClaudeMd === undefined) settingSources.refreshClaudeMd = 'personal';
    refreshClaudeMd = false;
  }

  const exclude = dedupe([...(R.exclude || []), ...(P.exclude || [])]);

  const overrides = {};
  for (const [name, cfg] of [['personal', P], ['project', R]]) {
    for (const [type, cells] of Object.entries(cfg.overrides || {})) {
      for (const [level, model] of Object.entries(cells)) {
        overrides[type] = overrides[type] || {};
        overrides[type][level] = { model, source: name };
      }
    }
  }

  const hints = dedupe([...(R.classificationHints || []), ...(P.classificationHints || [])]).slice(0, MAX_HINTS);
  return { prefer, announce, fable, maxModel, exclude, overrides, hints, refreshClaudeMd, settingSources };
}

// ---------------------------------------------------------------------------
// Resolving the table

function nearestAllowed(value, allowed, tiers) {
  const index = tiers.indexOf(value);
  const below = allowed.filter((t) => tiers.indexOf(t) < index);
  if (below.length > 0) return below[below.length - 1];
  return allowed.find((t) => tiers.indexOf(t) > index);
}

function resolveCell(routing, merged, allowed, type, level) {
  const tiers = routing.tiers;
  const base = routing.types[type][level];
  const steps = [{ rule: 'default', model: base }];
  let value = base;

  if (merged.prefer === 'quality' && (level === 'medium' || level === 'high')) {
    const index = tiers.indexOf(value);
    if (index < tiers.indexOf('opus')) {
      value = tiers[index + 1];
      steps.push({ rule: 'prefer quality', model: value });
    }
  }
  const override = merged.overrides[type] && merged.overrides[type][level];
  if (override) {
    value = override.model;
    steps.push({ rule: 'override', model: value, source: override.source });
  }
  if (!allowed.includes(value)) {
    const before = value;
    value = nearestAllowed(value, allowed, tiers);
    const reasons = [];
    if (merged.maxModel && tiers.indexOf(before) > tiers.indexOf(merged.maxModel)) reasons.push('maxModel');
    if (merged.exclude.includes(before)) reasons.push('exclude');
    steps.push({ rule: 'limit', model: value, reason: reasons.join(' and '), from: before });
  }
  return { base, model: value, steps };
}

// merged: the result of mergeConfigs. Returns the full resolution without any rendering.
export function resolveTable(routing, merged, policyHash = '') {
  const tiers = routing.tiers;
  const warnings = [];
  let exclude = merged.exclude;
  let maxModel = merged.maxModel;
  let allowed = tiers.filter(
    (t) => !exclude.includes(t) && (!maxModel || tiers.indexOf(t) <= tiers.indexOf(maxModel)),
  );
  if (allowed.length === 0) {
    warnings.push({ file: 'merged', message: 'exclude and maxModel leave no model to use; both are ignored' });
    exclude = [];
    maxModel = null;
    allowed = [...tiers];
  }
  const effective = { ...merged, exclude, maxModel };

  const table = {};
  const cells = {};
  const changes = [];
  for (const type of Object.keys(routing.types)) {
    table[type] = {};
    cells[type] = {};
    for (const level of routing.levels) {
      const cell = resolveCell(routing, effective, allowed, type, level);
      table[type][level] = cell.model;
      cells[type][level] = cell;
      if (cell.model !== cell.base) {
        const last = cell.steps[cell.steps.length - 1];
        const change = { type, level, from: cell.base, to: cell.model, rule: last.rule };
        if (last.source) change.source = last.source;
        changes.push(change);
      }
    }
  }

  const top = allowed[allowed.length - 1];
  const fableMode = allowed.includes('fable') ? merged.fable : 'unavailable';
  const tiebreak = merged.prefer === 'cost' ? 'lower' : 'higher';
  let overrideCount = 0;
  for (const cellsOfType of Object.values(merged.overrides)) overrideCount += Object.keys(cellsOfType).length;

  const hash = sha256(JSON.stringify({
    policy: policyHash, table, tiebreak, announce: merged.announce, fableMode, top, hints: merged.hints,
  })).slice(0, 12);

  return {
    prefer: merged.prefer,
    announce: merged.announce,
    fable: merged.fable,
    maxModel: merged.maxModel,
    exclude: merged.exclude,
    refreshClaudeMd: merged.refreshClaudeMd,
    settingSources: merged.settingSources,
    hints: merged.hints,
    table, cells, changes, top, fableMode, tiebreak, overrideCount, warnings, hash,
  };
}

// ---------------------------------------------------------------------------
// pick

export function pickModel(resolution, type, level) {
  const cell = resolution.cells[type][level];
  return { model: cell.model, type, complexity: level, base: cell.base, steps: cell.steps };
}

export function explainPick(pick) {
  const last = pick.steps[pick.steps.length - 1];
  const label = `${pick.type}, ${pick.complexity}`;
  const base = `default table: ${pick.base}`;
  if (last.rule === 'limit') {
    return `${label}: limited to ${last.model} by ${last.reason} (would be ${last.from})`;
  }
  if (last.rule === 'override') {
    return `${label}: override in ${last.source} config (${base})`;
  }
  if (last.rule === 'prefer quality') {
    return `${label}: prefer quality moved it one tier up (${base})`;
  }
  return `${label}: default table`;
}

// ---------------------------------------------------------------------------
// Rendering

export function renderTable(routing, table) {
  const rows = [];
  const byKey = new Map();
  for (const type of Object.keys(routing.types)) {
    const key = routing.levels.map((level) => table[type][level]).join('|');
    if (!byKey.has(key)) {
      const row = { types: [], cells: routing.levels.map((level) => table[type][level]) };
      byKey.set(key, row);
      rows.push(row);
    }
    byKey.get(key).types.push(type);
  }
  const lines = [
    `| Task types | ${routing.levels.join(' | ')} |`,
    `|---|${routing.levels.map(() => '---').join('|')}|`,
  ];
  for (const row of rows) lines.push(`| ${row.types.join(', ')} | ${row.cells.join(' | ')} |`);
  return lines.join('\n');
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// sources: { project: boolean, personal: boolean }, which config files apply.
function calibrationLine(routing, resolution, hints, sources) {
  const names = [];
  if (sources.project) names.push('project .model-advisor.json');
  if (sources.personal) names.push('personal model-advisor.json');
  if (names.length === 0) return '';
  const details = [];
  if (resolution.prefer !== 'balanced') details.push(`prefer ${resolution.prefer}`);
  if (resolution.top !== routing.tiers[routing.tiers.length - 1]) details.push(`largest model ${resolution.top}`);
  if (resolution.overrideCount > 0) details.push(plural(resolution.overrideCount, 'override'));
  if (hints.length > 0) details.push(plural(hints.length, 'hint'));
  const suffix = details.length > 0 ? ` (${details.join(', ')})` : '';
  return `Calibration: ${names.join(' and ')}${suffix}.`;
}

function collapse(text) {
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

// Fills the rules section. options.hints defaults to the resolution's hints,
// options.sources says which files apply (default: none).
export function renderRules(data, resolution, options = {}) {
  const { routing, policy } = data;
  const hints = options.hints || resolution.hints;
  const sources = options.sources || { project: false, personal: false };

  const fable = policy[`fable.${resolution.fableMode}`].replaceAll('{{TOP}}', resolution.top);
  const hintsBlock = hints.length === 0
    ? null
    : `\n${policy['hints.intro']}\n${hints.map((h) => `- ${h}`).join('\n')}`;
  const calibration = calibrationLine(routing, resolution, hints, sources);

  const lines = [];
  for (const line of policy.rules.split('\n')) {
    if (line.trim() === '{{HINTS}}') {
      if (hintsBlock !== null) lines.push(hintsBlock);
    } else if (line.trim() === '{{CALIBRATION}}') {
      // A blank line first keeps the sentence out of the markdown table above it.
      if (calibration !== '') lines.push(`\n${calibration}`);
    } else {
      lines.push(line);
    }
  }
  const text = lines.join('\n')
    .replaceAll('{{TIEBREAK}}', resolution.tiebreak)
    .replaceAll('{{TABLE}}', renderTable(routing, resolution.table))
    .replaceAll('{{ANNOUNCE}}', policy[`announce.${resolution.announce}`])
    .replaceAll('{{FABLE}}', fable);
  const out = collapse(text);
  const left = /\{\{[A-Za-z]+\}\}/.exec(out);
  if (left) throw new AdvisorError(`policy.md is damaged: unfilled placeholder ${left[0]}`);
  return out;
}

export function renderProblems(data, problems) {
  if (problems.length === 0) return '';
  const lines = problems.slice(0, 3).map((p) => `- ${p.file}: ${p.message}`);
  if (problems.length > 3) lines.push(`- and ${problems.length - 3} more`);
  return `${data.policy['note.problems']}\n${lines.join('\n')}`;
}

// The text the hook puts in context (and that resolve prints).
export function renderHook(data, resolution, options = {}) {
  const { policy } = data;
  const parts = [policy.header];
  if (options.note) parts.push(options.note);
  parts.push(renderRules(data, resolution, options));
  parts.push(policy.footer);
  const problems = renderProblems(data, options.problems || []);
  if (problems) parts.push(problems);
  return parts.join('\n\n');
}

// Same as renderHook, but drops hints from the end until the text fits the limit.
export function renderHookFitting(data, resolution, options = {}, limit = HOOK_LIMIT) {
  const all = resolution.hints;
  for (let count = all.length; count >= 0; count--) {
    const text = renderHook(data, resolution, { ...options, hints: all.slice(0, count) });
    if (text.length <= limit || count === 0) return text;
  }
  return '';
}

export function renderClaudeMd(data, resolution, options = {}) {
  const { policy } = data;
  return [
    `<!-- model-advisor:start hash=${resolution.hash} -->`,
    '## Model selection',
    '',
    policy.header,
    '',
    renderRules(data, resolution, options),
    '',
    policy.footer,
    '',
    policy['note.generated'],
    '<!-- model-advisor:end -->',
  ].join('\n');
}

// The generated region of SKILL.md: default rules, no config.
export function renderSkillRegion(data) {
  const merged = mergeConfigs(null, null, data.routing);
  const resolution = resolveTable(data.routing, merged, data.policyHash);
  return renderRules(data, resolution, { sources: { project: false, personal: false } });
}

// ---------------------------------------------------------------------------
// Putting it together

function toProblems(files) {
  const errors = [];
  const warnings = [];
  for (const [name, file] of files) {
    if (!file) continue;
    for (const message of file.errors) errors.push({ file: name, message });
    for (const message of file.warnings) warnings.push({ file: name, message });
  }
  return { errors, warnings };
}

// Discovers and merges the config for cwd. With projectOnly the personal file is ignored.
export function analyze(data, env, cwd, projectOnly = false) {
  const projectPath = findProjectFile(cwd);
  const projectRoot = findProjectRoot(cwd, projectPath);
  const project = projectPath ? loadConfigFile(projectPath, data.routing) : null;
  const personal = projectOnly ? null : loadConfigFile(personalConfigPath(env), data.routing);
  const merged = mergeConfigs(personal && personal.config, project && project.config, data.routing);
  const resolution = resolveTable(data.routing, merged, data.policyHash);
  const { errors, warnings } = toProblems([['project', project], ['personal', personal]]);
  if (personal && personal.config.refreshClaudeMd === true) {
    warnings.push({
      file: 'personal',
      message: 'refreshClaudeMd: true has no effect in the personal file (only a project file can turn it on)',
    });
  }
  return {
    projectRoot, project, personal, resolution, errors,
    warnings: [...warnings, ...resolution.warnings],
    sources: { project: Boolean(project), personal: Boolean(personal) },
  };
}

// ---------------------------------------------------------------------------
// CLAUDE.md block

const BLOCK_START = /^<!-- model-advisor:start(?: hash=([^ >]*))? -->[^\n]*\n?/m;
const BLOCK_END = /^<!-- model-advisor:end -->[^\n]*\n?/m;

// Returns { start, end, hash, endsWithNewline } or null. end is just after the end marker line.
export function findBlock(text) {
  const start = BLOCK_START.exec(text);
  if (!start) return null;
  const from = start.index + start[0].length;
  const end = BLOCK_END.exec(text.slice(from));
  if (!end) return null;
  const endIndex = from + end.index + end[0].length;
  return {
    start: start.index,
    end: endIndex,
    hash: start[1] || null,
    endsWithNewline: end[0].endsWith('\n'),
  };
}

function claudeMdCandidates(root) {
  return [path.join(root, 'CLAUDE.md'), path.join(root, '.claude', 'CLAUDE.md')];
}

// The first CLAUDE.md that holds a block: { path, text, block } or null.
export function findClaudeMdBlock(root) {
  for (const file of claudeMdCandidates(root)) {
    if (!isFile(file)) continue;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const block = findBlock(text);
    if (block) return { path: file, text, block };
  }
  return null;
}

function claudeMdStatus(found, hash) {
  if (!found) return 'missing';
  return found.block.hash === hash ? 'current' : 'stale';
}

// Returns the new file text for the given block text.
export function applyBlock(existing, block) {
  const found = findBlock(existing);
  if (found) {
    const replaced = existing.slice(0, found.start) + block + (found.endsWithNewline ? '\n' : '') + existing.slice(found.end);
    return replaced.endsWith('\n') ? replaced : `${replaced}\n`;
  }
  const trimmed = existing.replace(/(\r?\n)+$/, '');
  return trimmed.trim() === '' ? `${block}\n` : `${trimmed}\n\n${block}\n`;
}

export function removeBlock(text) {
  const found = findBlock(text);
  if (!found) return null;
  let before = text.slice(0, found.start);
  let after = text.slice(found.end);
  const blankBefore = /(\r?\n)(\r?\n)$/.exec(before);
  if (blankBefore) before = before.slice(0, before.length - blankBefore[2].length);
  else after = after.replace(/^\r?\n/, '');
  return before + after;
}

// Replaces an existing block and changes nothing else. The new block takes the line ending of
// the old start line, and the end of the old end line stays as it was (CRLF, LF or nothing).
// Returns null when there is no block.
export function replaceBlock(existing, block) {
  const found = findBlock(existing);
  if (!found) return null;
  const startLineEnd = existing.indexOf('\n', found.start);
  const eol = startLineEnd > 0 && existing[startLineEnd - 1] === '\r' ? '\r\n' : '\n';
  const body = eol === '\n' ? block : block.replace(/\n/g, '\r\n');
  let tail = '';
  if (found.endsWithNewline) tail = existing.slice(found.end - 2, found.end) === '\r\n' ? '\r\n' : '\n';
  return existing.slice(0, found.start) + body + tail + existing.slice(found.end);
}

// Windows can refuse a rename for a moment while a scanner or another reader holds the file.
function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (attempt >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(err && err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

// Rewrites the block that file already holds. file must be a regular file inside root that is
// not reached through a symbolic link, writable, valid UTF-8 and at most MAX_REFRESH_BYTES.
// The new text goes to a temporary file beside it and is renamed into place, so a reader never
// sees half a file, and two runs at once leave the same text. Never creates the file or a block.
// Returns 'written' or 'unchanged'. Throws when a check or the write fails, and then the file
// is as it was.
export function refreshClaudeMdBlock(root, file, block) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile()) throw new AdvisorError('not a regular file');
  if (stat.size > MAX_REFRESH_BYTES) throw new AdvisorError(`larger than ${MAX_REFRESH_BYTES} bytes`);
  const expected = path.join(fs.realpathSync(root), path.relative(root, file));
  if (fs.realpathSync(file) !== expected) throw new AdvisorError('reached through a symbolic link');
  fs.accessSync(file, fs.constants.W_OK);
  const raw = fs.readFileSync(file);
  const existing = raw.toString('utf8');
  if (!Buffer.from(existing, 'utf8').equals(raw)) throw new AdvisorError('not valid UTF-8');
  const updated = replaceBlock(existing, block);
  if (updated === null) throw new AdvisorError('no Model selection section');
  if (updated === existing) return 'unchanged';
  const mode = stat.mode & 0o777;
  const temp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temp, updated, { flag: 'wx', mode });
    fs.chmodSync(temp, mode);
    renameWithRetry(temp, file);
  } catch (err) {
    try {
      fs.unlinkSync(temp);
    } catch {
      // Nothing to clean up.
    }
    throw err;
  }
  return 'written';
}

// ---------------------------------------------------------------------------
// Command line

const USAGE = `Usage: node advisor.mjs <command> [options]

Commands:
  resolve    [--project-only] [--json]            print the routing rules for this directory
  pick       --task <type> --complexity <level>   print the model for one kind of work
  validate   [file ...]                           check config files
  hook                                            SessionStart hook (reads JSON on stdin)
  claude-md  [--write | --check | --remove]       maintain the Model selection block in CLAUDE.md
  sync       [--check]                            regenerate the rules block in SKILL.md

Common options: --cwd <dir>, --json
Other: --help, --version
`;

const COMMANDS = {
  resolve: { flags: ['json', 'project-only'], values: ['cwd'] },
  pick: { flags: ['json'], values: ['cwd', 'task', 'complexity'] },
  validate: { flags: ['json'], values: ['cwd'], positional: true },
  hook: { flags: ['json'], values: ['cwd'] },
  'claude-md': { flags: ['json', 'write', 'check', 'remove'], values: ['cwd'] },
  sync: { flags: ['json', 'check'], values: ['cwd'] },
};

function parseArgs(command, args) {
  const spec = COMMANDS[command];
  const parsed = { flags: {}, values: {}, positional: [], help: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') { parsed.help = true; continue; }
    if (!arg.startsWith('--')) {
      if (!spec.positional) throw new UsageError(`unexpected argument "${arg}"`);
      parsed.positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    if (spec.flags.includes(name)) {
      if (eq !== -1) throw new UsageError(`option --${name} takes no value`);
      parsed.flags[name] = true;
    } else if (spec.values.includes(name)) {
      let value;
      if (eq !== -1) value = arg.slice(eq + 1);
      else if (i + 1 < args.length) value = args[++i];
      if (value === undefined || value === '') throw new UsageError(`option --${name} needs a value`);
      parsed.values[name] = value;
    } else {
      throw new UsageError(`unknown option "${arg}"`);
    }
  }
  return parsed;
}

function workingDir(parsed, io) {
  return path.resolve(io.cwd, parsed.values.cwd || '.');
}

function cmdResolve(parsed, io, data) {
  const cwd = workingDir(parsed, io);
  const projectOnly = Boolean(parsed.flags['project-only']);
  const result = analyze(data, io.env, cwd, projectOnly);
  const res = result.resolution;
  if (!parsed.flags.json) {
    io.stdout(`${renderHook(data, res, { sources: result.sources, problems: result.errors })}\n`);
    return 0;
  }
  const projectHash = projectOnly ? res.hash : analyze(data, io.env, cwd, true).resolution.hash;
  const found = findClaudeMdBlock(result.projectRoot);
  const output = {
    version: pluginVersion(),
    projectRoot: result.projectRoot,
    sources: {
      personal: result.personal ? result.personal.path : null,
      project: result.project ? result.project.path : null,
    },
    settings: {
      prefer: res.prefer,
      announce: res.announce,
      fable: res.fableMode,
      maxModel: res.maxModel,
      exclude: res.exclude,
      top: res.top,
      tiebreak: res.tiebreak,
      refreshClaudeMd: res.refreshClaudeMd,
    },
    settingSources: res.settingSources,
    table: res.table,
    changes: res.changes,
    hints: res.hints,
    errors: result.errors,
    warnings: result.warnings,
    hash: res.hash,
    claudeMd: { path: found ? found.path : null, status: claudeMdStatus(found, projectHash) },
  };
  io.stdout(`${JSON.stringify(output, null, 2)}\n`);
  return 0;
}

function cmdPick(parsed, io, data) {
  const { routing } = data;
  const type = parsed.values.task;
  const level = parsed.values.complexity;
  if (!type || !level) throw new UsageError('pick needs --task <type> and --complexity <level>');
  if (!Object.hasOwn(routing.types, type)) {
    throw new UsageError(`unknown task type "${type}" (${Object.keys(routing.types).join(', ')})`);
  }
  if (!routing.levels.includes(level)) {
    throw new UsageError(`unknown complexity "${level}" (${routing.levels.join(', ')})`);
  }
  const result = analyze(data, io.env, workingDir(parsed, io));
  const pick = pickModel(result.resolution, type, level);
  if (parsed.flags.json) {
    const steps = pick.steps.map((s) => {
      const step = { rule: s.rule, model: s.model };
      if (s.source) step.source = s.source;
      return step;
    });
    const output = { model: pick.model, type, complexity: level, base: pick.base, steps };
    io.stdout(`${JSON.stringify(output, null, 2)}\n`);
  } else {
    io.stdout(`${pick.model}\n${explainPick(pick)}\n`);
  }
  return 0;
}

function formatValidation(file, result) {
  if (result.errors.length === 0 && result.warnings.length === 0) return `OK ${file}`;
  const lines = [`${file}:`];
  for (const message of result.errors) lines.push(`  error: ${message}`);
  for (const message of result.warnings) lines.push(`  warning: ${message}`);
  return lines.join('\n');
}

function cmdValidate(parsed, io, data) {
  const cwd = workingDir(parsed, io);
  const entries = [];
  if (parsed.positional.length > 0) {
    for (const name of parsed.positional) {
      const file = path.resolve(cwd, name);
      entries.push({ path: file, result: loadConfigFile(file, data.routing) || { errors: ['file not found'], warnings: [] } });
    }
  } else {
    const projectPath = findProjectFile(cwd);
    const found = [loadConfigFile(personalConfigPath(io.env), data.routing)];
    if (projectPath) found.push(loadConfigFile(projectPath, data.routing));
    for (const file of found) if (file) entries.push({ path: file.path, result: file });
  }
  if (entries.length === 0) {
    io.stdout(parsed.flags.json ? '[]\n' : 'No model-advisor config files found.\n');
    return 0;
  }
  const failed = entries.some((e) => e.result.errors.length > 0);
  if (parsed.flags.json) {
    const output = entries.map((e) => ({ path: e.path, errors: e.result.errors, warnings: e.result.warnings }));
    io.stdout(`${JSON.stringify(output, null, 2)}\n`);
  } else {
    io.stdout(`${entries.map((e) => formatValidation(e.path, e.result)).join('\n')}\n`);
  }
  return failed ? 2 : 0;
}

function cmdClaudeMd(parsed, io, data) {
  const modes = ['write', 'check', 'remove'].filter((m) => parsed.flags[m]);
  if (modes.length > 1) throw new UsageError('use only one of --write, --check, --remove');
  const result = analyze(data, io.env, workingDir(parsed, io), true);
  const res = result.resolution;
  const root = result.projectRoot;
  const block = renderClaudeMd(data, res, { sources: result.sources });
  const mode = modes[0];

  if (!mode) {
    io.stdout(`${block}\n`);
    return 0;
  }
  const found = findClaudeMdBlock(root);
  if (mode === 'check') {
    const status = claudeMdStatus(found, res.hash);
    io.stdout(`${status}\n`);
    return status === 'current' ? 0 : 1;
  }
  if (mode === 'remove') {
    if (!found) {
      io.stdout('No Model selection section found.\n');
      return 0;
    }
    fs.writeFileSync(found.path, removeBlock(found.text));
    io.stdout(`Removed the Model selection section from ${found.path}\n`);
    return 0;
  }

  // --write
  const [rootFile, dotFile] = claudeMdCandidates(root);
  const target = found ? found.path : isFile(rootFile) ? rootFile : isFile(dotFile) ? dotFile : rootFile;
  if (!isFile(target)) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${block}\n`);
    io.stdout(`Created ${target}\n`);
    return 0;
  }
  const existing = fs.readFileSync(target, 'utf8');
  const updated = applyBlock(existing, block);
  if (updated === existing) {
    io.stdout(`${target} is already up to date\n`);
    return 0;
  }
  fs.writeFileSync(target, updated);
  io.stdout(found
    ? `Updated the Model selection section in ${target}\n`
    : `Added the Model selection section to ${target}\n`);
  return 0;
}

function cmdSync(parsed, io, data) {
  const text = fs.readFileSync(SKILL_MD_PATH, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(eol);
  const startIndex = lines.findIndex((l) => l.startsWith('<!-- policy:start'));
  const endIndex = lines.findIndex((l) => l.trim() === '<!-- policy:end -->');
  if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) {
    throw new AdvisorError('SKILL.md has no "<!-- policy:start" and "<!-- policy:end -->" markers in that order');
  }
  const region = renderSkillRegion(data);
  const current = lines.slice(startIndex + 1, endIndex).join('\n');
  if (current === region) {
    io.stdout(parsed.flags.check ? 'SKILL.md is up to date\n' : `${SKILL_MD_PATH} is already up to date\n`);
    return 0;
  }
  if (parsed.flags.check) {
    io.stderr('SKILL.md is out of date: the generated rules block does not match policy.md and routing.json. '
      + 'Run: node scripts/advisor.mjs sync\n');
    return 1;
  }
  const updated = [...lines.slice(0, startIndex + 1), ...region.split('\n'), ...lines.slice(endIndex)];
  fs.writeFileSync(SKILL_MD_PATH, updated.join(eol));
  io.stdout(`Updated ${SKILL_MD_PATH}\n`);
  return 0;
}

// The hook may write only when the project file asks for it (and the personal file does not
// forbid it), both files are free of errors, and a session is starting. full is the result of
// analyze with both files, input is the hook's JSON from stdin.
function mayRefresh(full, input) {
  return full.resolution.refreshClaudeMd === true
    && Boolean(full.project) && full.project.errors.length === 0
    && (!full.personal || full.personal.errors.length === 0)
    && REFRESH_SOURCES.includes(input.source);
}

// Rewrites the stale block from the project file alone, as "claude-md --write" builds it.
// Returns true when the block in CLAUDE.md is current afterwards. Never throws.
function tryRefresh(data, own, found, io) {
  try {
    const block = renderClaudeMd(data, own.resolution, { sources: own.sources });
    refreshClaudeMdBlock(own.projectRoot, found.path, block);
    return true;
  } catch (err) {
    io.stderr(`model-advisor hook: CLAUDE.md not refreshed (${err && err.message ? err.message : String(err)})\n`);
    return false;
  }
}

// The hook never throws and never returns non-zero. Failures go to stderr. The only file it
// can change is a CLAUDE.md that already holds a stale block, and only through tryRefresh.
export function runHook(parsed, io) {
  try {
    let input = {};
    try {
      const value = JSON.parse(io.stdin || '');
      if (isPlainObject(value)) input = value;
    } catch {
      // Empty or invalid stdin is fine.
    }
    if (input.agent_id !== undefined && input.agent_id !== null && input.agent_id !== '') return 0;

    let cwd = io.cwd;
    if (parsed.values.cwd) cwd = path.resolve(io.cwd, parsed.values.cwd);
    if (typeof io.env.CLAUDE_PROJECT_DIR === 'string' && io.env.CLAUDE_PROJECT_DIR !== '') cwd = io.env.CLAUDE_PROJECT_DIR;
    if (typeof input.cwd === 'string' && input.cwd !== '') cwd = input.cwd;
    cwd = path.resolve(cwd);

    const data = loadData();
    const full = analyze(data, io.env, cwd);
    const found = findClaudeMdBlock(full.projectRoot);
    let note = '';
    if (found) {
      const own = analyze(data, io.env, cwd, true);
      const blockHash = found.block.hash;
      if (blockHash === full.resolution.hash) return 0;
      if (blockHash === own.resolution.hash) {
        note = data.policy['note.personal'];
      } else if (mayRefresh(full, input) && tryRefresh(data, own, found, io)) {
        const name = path.relative(full.projectRoot, found.path).split(path.sep).join('/');
        note = data.policy['note.refreshed'].replaceAll('{{FILE}}', name);
      } else {
        note = data.policy['note.stale'];
      }
    }
    const text = renderHookFitting(data, full.resolution, { note, sources: full.sources, problems: full.errors });
    const output = { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } };
    io.stdout(`${JSON.stringify(output)}\n`);
  } catch (err) {
    io.stderr(`model-advisor hook: ${err && err.message ? err.message : String(err)}\n`);
  }
  return 0;
}

export function main(argv, io) {
  const env = io && io.env ? io.env : process.env;
  const full = {
    stdin: '',
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    cwd: process.cwd(),
    ...io,
    env,
  };
  const [command, ...rest] = argv;
  try {
    if (command === undefined || command === '--help' || command === '-h' || command === 'help') {
      full.stdout(USAGE);
      return 0;
    }
    if (command === '--version') {
      full.stdout(`${pluginVersion()}\n`);
      return 0;
    }
    if (!Object.hasOwn(COMMANDS, command)) throw new UsageError(`unknown command "${command}"`);

    if (command === 'hook') {
      let parsed;
      try {
        parsed = parseArgs(command, rest);
      } catch (err) {
        full.stderr(`model-advisor hook: ${err.message}\n`);
        return 0;
      }
      return runHook(parsed, full);
    }
    const parsed = parseArgs(command, rest);
    if (parsed.help) {
      full.stdout(USAGE);
      return 0;
    }
    const data = loadData();
    switch (command) {
      case 'resolve': return cmdResolve(parsed, full, data);
      case 'pick': return cmdPick(parsed, full, data);
      case 'validate': return cmdValidate(parsed, full, data);
      case 'claude-md': return cmdClaudeMd(parsed, full, data);
      default: return cmdSync(parsed, full, data);
    }
  } catch (err) {
    if (err instanceof UsageError) {
      full.stderr(`${err.message}\n\n${USAGE}`);
      return 2;
    }
    full.stderr(`model-advisor: ${err && err.message ? err.message : String(err)}\n`);
    return 1;
  }
}

// Reads all of stdin. On a pipe that has no data yet, a read can fail with EAGAIN (seen on Linux
// when the caller writes a moment after starting the hook), so wait and retry until the end of
// the input, for at most two seconds. Returns what was read, or '' when there is nothing.
function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  const buffer = Buffer.alloc(65536);
  const deadline = Date.now() + 2000;
  for (;;) {
    let count;
    try {
      count = fs.readSync(0, buffer, 0, buffer.length, null);
    } catch (err) {
      if (err && err.code === 'EAGAIN' && Date.now() < deadline) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        continue;
      }
      break;
    }
    if (count === 0) break;
    chunks.push(Buffer.from(buffer.subarray(0, count)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function isDirectRun() {
  try {
    return process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(SCRIPT_PATH);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  const argv = process.argv.slice(2);
  const stdin = argv[0] === 'hook' ? readStdin() : '';
  process.exitCode = main(argv, {
    stdin,
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    env: process.env,
    cwd: process.cwd(),
  });
}
