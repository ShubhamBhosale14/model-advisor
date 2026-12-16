// Repository checks for the model-advisor plugin as shipped. Each check is its own test, so a
// failure names exactly what is wrong. Some of the files checked here are written separately.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(pluginDir, '..');
const skillDir = path.join(pluginDir, 'skills', 'model-advisor');
const skillFile = path.join(skillDir, 'SKILL.md');

const rel = (file) => path.relative(repoRoot, file).split(path.sep).join('/');
const readText = (file) => fs.readFileSync(file, 'utf8');

function mustExist(file) {
  assert.ok(fs.existsSync(file), `${rel(file)} does not exist`);
}

function readJson(file) {
  mustExist(file);
  try {
    return JSON.parse(readText(file));
  } catch (err) {
    assert.fail(`${rel(file)} is not valid JSON: ${err.message}`);
  }
  return null;
}

// Splits a file into its frontmatter (simple "key: value" lines) and the rest.
function frontmatter(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== '---') return null;
  const end = lines.indexOf('---', 1);
  if (end === -1) return null;
  const fields = {};
  for (const line of lines.slice(1, end)) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (match) fields[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return fields;
}

function listDirs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// SKILL.md

test('SKILL.md starts with frontmatter whose only keys are allowed', () => {
  mustExist(skillFile);
  const fm = frontmatter(readText(skillFile));
  assert.ok(fm, 'SKILL.md must start with a "---" frontmatter block that is closed by another "---" line');
  const allowed = ['name', 'description', 'license', 'allowed-tools', 'metadata', 'compatibility'];
  const extra = Object.keys(fm).filter((k) => !allowed.includes(k));
  assert.deepEqual(extra, [], `SKILL.md frontmatter has keys that are not allowed: ${extra.join(', ')}`);
});

test('SKILL.md name is model-advisor and equals the folder name', () => {
  const fm = frontmatter(readText(skillFile));
  assert.ok(fm, 'SKILL.md has no frontmatter');
  assert.equal(fm.name, 'model-advisor', 'the name field must be model-advisor');
  assert.equal(fm.name, path.basename(skillDir), 'the name field must equal the skill folder name');
});

test('SKILL.md description is at most 1024 characters and has no angle brackets', () => {
  const fm = frontmatter(readText(skillFile));
  assert.ok(fm && fm.description, 'SKILL.md needs a description in its frontmatter');
  assert.ok(fm.description.length <= 1024, `description has ${fm.description.length} characters, the limit is 1024`);
  assert.ok(!/[<>]/.test(fm.description), 'description must not contain < or >');
});

test('there is exactly one SKILL.md under the skill folder', () => {
  const found = walk(skillDir).filter((f) => path.basename(f) === 'SKILL.md').map(rel);
  assert.deepEqual(found, ['plugin/skills/model-advisor/SKILL.md']);
});

test('every file path mentioned in SKILL.md exists in the skill folder', () => {
  const text = readText(skillFile);
  const pattern = /\b(?:references\/[A-Za-z0-9_.-]+\.md|scripts\/[A-Za-z0-9_.-]+\.mjs)|(?<![\w./-])(?:policy\.md|routing\.json|schema\.json)\b/g;
  const mentioned = [...new Set(text.match(pattern) || [])];
  assert.ok(mentioned.length > 0, 'SKILL.md mentions no files, the pattern is probably broken');
  const missing = mentioned.filter((p) => !fs.existsSync(path.join(skillDir, p)));
  assert.deepEqual(missing, [], `SKILL.md mentions files that do not exist in plugin/skills/model-advisor: ${missing.join(', ')}`);
});

// routing.json and policy.md

test('routing.json: every task type has a summary and one valid tier per level', () => {
  const routing = readJson(path.join(skillDir, 'routing.json'));
  assert.ok(Array.isArray(routing.tiers) && routing.tiers.length > 0, 'routing.json needs a tiers array');
  assert.ok(Array.isArray(routing.levels) && routing.levels.length > 0, 'routing.json needs a levels array');
  const types = Object.entries(routing.types || {});
  assert.ok(types.length > 0, 'routing.json needs task types');
  const problems = [];
  for (const [type, entry] of types) {
    if (typeof entry.summary !== 'string' || entry.summary.trim() === '') problems.push(`${type}: no summary`);
    for (const level of routing.levels) {
      if (!routing.tiers.includes(entry[level])) problems.push(`${type}.${level}: ${JSON.stringify(entry[level])} is not a tier`);
    }
  }
  assert.deepEqual(problems, []);
});

test('policy.md has every required section', () => {
  const text = readText(path.join(skillDir, 'policy.md'));
  const names = [...text.matchAll(/^<!-- section: ([\w.-]+) -->\s*$/gm)].map((m) => m[1]);
  const required = [
    'header', 'rules', 'footer', 'announce.always', 'announce.changes', 'announce.never', 'fable.ask',
    'fable.auto', 'fable.unavailable', 'hints.intro', 'note.stale', 'note.personal', 'note.refreshed', 'note.problems',
    'note.generated',
  ];
  const missing = required.filter((n) => !names.includes(n));
  assert.deepEqual(missing, [], `policy.md lacks sections: ${missing.join(', ')}`);
});

test('policy.md rules section holds every placeholder', () => {
  const text = readText(path.join(skillDir, 'policy.md')).replace(/\r\n/g, '\n');
  const start = text.indexOf('<!-- section: rules -->');
  assert.ok(start !== -1, 'policy.md has no rules section');
  const next = text.indexOf('<!-- section:', start + 1);
  const rules = text.slice(start, next === -1 ? undefined : next);
  const missing = ['TIEBREAK', 'HINTS', 'TABLE', 'CALIBRATION', 'ANNOUNCE', 'FABLE'].filter((p) => !rules.includes(`{{${p}}}`));
  assert.deepEqual(missing, [], `the rules section lacks placeholders: ${missing.join(', ')}`);
});

// schema.json

function collectSets(node, sets = []) {
  if (Array.isArray(node)) {
    node.forEach((n) => collectSets(n, sets));
  } else if (node && typeof node === 'object') {
    if (Array.isArray(node.enum)) sets.push([...node.enum].map(String).sort());
    if (node.properties && typeof node.properties === 'object') sets.push(Object.keys(node.properties).sort());
    Object.values(node).forEach((n) => collectSets(n, sets));
  }
  return sets;
}

function hasSet(sets, expected) {
  const want = JSON.stringify([...expected].sort());
  return sets.some((s) => JSON.stringify(s) === want);
}

test('schema.json parses and its enumerations match routing.json', () => {
  const schema = readJson(path.join(skillDir, 'schema.json'));
  const routing = readJson(path.join(skillDir, 'routing.json'));
  const sets = collectSets(schema);
  assert.ok(hasSet(sets, routing.tiers), `schema.json has no enumeration equal to the tiers (${routing.tiers.join(', ')})`);
  assert.ok(hasSet(sets, routing.levels), `schema.json has no enumeration equal to the levels (${routing.levels.join(', ')})`);
  const types = Object.keys(routing.types);
  assert.ok(hasSet(sets, types), `schema.json has no enumeration or property list equal to the task types (${types.join(', ')})`);
});

// plugin.json, CHANGELOG.md, hooks.json, marketplace.json

const pluginJsonPath = path.join(pluginDir, '.claude-plugin', 'plugin.json');

test('plugin.json parses, is named model-advisor and has an x.y.z version', () => {
  const manifest = readJson(pluginJsonPath);
  assert.equal(manifest.name, 'model-advisor');
  assert.match(String(manifest.version), /^\d+\.\d+\.\d+$/, 'version must look like x.y.z');
});

test('CHANGELOG.md: the first versioned heading contains the plugin.json version', () => {
  const changelog = path.join(pluginDir, 'CHANGELOG.md');
  mustExist(changelog);
  const { version } = readJson(pluginJsonPath);
  const heading = readText(changelog).split(/\r?\n/).find((line) => /^#{1,6}\s/.test(line) && /\d+\.\d+\.\d+/.test(line));
  assert.ok(heading, 'CHANGELOG.md has no heading that contains a version number');
  assert.ok(heading.includes(version), `the first versioned heading is "${heading}", expected it to contain ${version}`);
});

test('hooks.json parses and its command points at an existing script', () => {
  const hooks = readJson(path.join(pluginDir, 'hooks', 'hooks.json'));
  const commands = [];
  const visit = (node) => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (node && typeof node === 'object') {
      if (typeof node.command === 'string') commands.push(node.command);
      Object.values(node).forEach(visit);
    }
  };
  visit(hooks);
  assert.ok(commands.length > 0, 'hooks.json has no command');
  const filled = commands.map((c) => c.replaceAll('${CLAUDE_PLUGIN_ROOT}', pluginDir.split(path.sep).join('/')));
  const scripts = filled.map((c) => /([^\s"']+\.mjs)/.exec(c)).filter(Boolean).map((m) => path.normalize(m[1]));
  assert.ok(scripts.length > 0, 'no .mjs script path found in the hook commands');
  for (const script of scripts) assert.ok(fs.existsSync(script), `hook script does not exist: ${script}`);
});

test('marketplace.json lists model-advisor with a source that resolves to the plugin folder', () => {
  const file = path.join(repoRoot, '.claude-plugin', 'marketplace.json');
  const market = readJson(file);
  const entry = (market.plugins || []).find((p) => p.name === 'model-advisor');
  assert.ok(entry, 'marketplace.json has no plugin entry named model-advisor');
  assert.equal(typeof entry.source, 'string', 'the source must be a relative path string');
  assert.equal(path.resolve(repoRoot, entry.source), pluginDir, `source "${entry.source}" does not resolve to the plugin folder`);
});

// commands and evals

test('every plugin/commands/*.md starts with frontmatter that has a description', () => {
  const dir = path.join(pluginDir, 'commands');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')) : [];
  assert.ok(files.length > 0, 'plugin/commands has no .md files');
  const bad = files.filter((f) => {
    const fm = frontmatter(readText(path.join(dir, f)));
    return !fm || !fm.description;
  });
  assert.deepEqual(bad, [], `commands without frontmatter and a description: ${bad.join(', ')}`);
});

test('every eval case has prompt.md, a matching case.yaml and a grader with a type', () => {
  const evalsDir = path.join(pluginDir, 'evals');
  const cases = listDirs(evalsDir).filter((n) => n !== 'results');
  assert.ok(cases.length > 0, 'plugin/evals has no case folders');
  const problems = [];
  for (const name of cases) {
    const dir = path.join(evalsDir, name);
    if (!fs.existsSync(path.join(dir, 'prompt.md'))) problems.push(`${name}: no prompt.md`);
    const yamlFile = path.join(dir, 'case.yaml');
    if (!fs.existsSync(yamlFile)) {
      problems.push(`${name}: no case.yaml`);
    } else {
      const yaml = readText(yamlFile);
      if (!/^schema_version:\s*"1\.1"\s*$/m.test(yaml)) problems.push(`${name}: case.yaml lacks schema_version: "1.1"`);
      const nameLine = /^name:\s*(.+?)\s*$/m.exec(yaml);
      const value = nameLine ? nameLine[1].replace(/^(["'])(.*)\1$/, '$2') : null;
      if (value !== name) problems.push(`${name}: case.yaml name is ${JSON.stringify(value)}, expected the folder name`);
    }
    const gradersDir = path.join(dir, 'graders');
    const graders = fs.existsSync(gradersDir) ? fs.readdirSync(gradersDir).filter((f) => f.endsWith('.md')) : [];
    if (graders.length === 0) problems.push(`${name}: no graders/*.md`);
    else if (!graders.some((g) => (frontmatter(readText(path.join(gradersDir, g))) || {}).type)) {
      problems.push(`${name}: no grader whose frontmatter has a type`);
    }
  }
  assert.deepEqual(problems, []);
});

// references and the team guidance

const referencesDir = path.join(skillDir, 'references');
const teamsFile = path.join(referencesDir, 'teams.md');

test('references/teams.md exists, and SKILL.md and delegation.md point to it', () => {
  mustExist(teamsFile);
  assert.ok(readText(skillFile).includes('`references/teams.md`'), 'SKILL.md does not mention references/teams.md');
  assert.ok(readText(path.join(referencesDir, 'delegation.md')).includes('`teams.md`'), 'delegation.md does not mention teams.md');
});

test('every reference longer than 100 lines has a Contents section near the top', () => {
  const files = fs.readdirSync(referencesDir).filter((f) => f.endsWith('.md'));
  assert.ok(files.length > 0, 'no reference files found');
  const bad = files.filter((f) => {
    const lines = readText(path.join(referencesDir, f)).split(/\r?\n/);
    return lines.length > 100 && !lines.slice(0, 12).includes('## Contents');
  });
  assert.deepEqual(bad, [], `long references without "## Contents" in their first 12 lines: ${bad.join(', ')}`);
});

test('teams.md has every section, and its Contents list matches its headings', () => {
  const text = readText(teamsFile).replace(/\r\n/g, '\n');
  const headings = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  const required = [
    'The decision', 'Shape 1: plan, implement, review', 'Shape 2: parallel workers on separate files',
    'Shape 3: independent reviewers of one change', 'Shape 4: research fan-out', 'Ownership and conflicts',
    'Briefing a worker', 'Size and cost', 'The check before merging or reporting', 'When a split fails', 'Limits',
  ];
  const missing = required.filter((h) => !headings.includes(h));
  assert.deepEqual(missing, [], `teams.md lacks sections: ${missing.join(', ')}`);
  const start = text.indexOf('## Contents\n');
  assert.ok(start !== -1, 'teams.md has no Contents section');
  const listed = text.slice(start).split('\n').slice(2);
  const contents = listed.slice(0, listed.findIndex((l) => !l.startsWith('- '))).map((l) => l.slice(2));
  assert.deepEqual(contents, headings.filter((h) => h !== 'Contents'), 'the Contents list and the headings differ');
});

test('teams.md states the cost proportions that delegation.md uses', () => {
  const proportions = 'haiku 1, sonnet 20, opus 40, fable 80';
  assert.ok(readText(teamsFile).includes(proportions), `teams.md does not state "${proportions}"`);
  assert.ok(readText(path.join(referencesDir, 'delegation.md')).includes(proportions), `delegation.md does not state "${proportions}"`);
});

test('the team eval cases grade the number of subagents started', () => {
  const grader = (name, file) => {
    const full = path.join(pluginDir, 'evals', name, 'graders', file);
    mustExist(full);
    return frontmatter(readText(full)) || {};
  };
  const none = grader('small-task-stays-single', '01-no-subagent.md');
  assert.deepEqual([none.type, none.tool, none.min, none.max], ['tool_used', 'Agent', '0', '0']);
  const several = grader('large-task-splits-with-models', '01-several-workers-with-models.md');
  assert.deepEqual([several.type, several.tool, several.min], ['tool_used', 'Agent', '2']);
  assert.ok(String(several.input_match).includes('model'), 'the grader must match on the model of the subagent');
  const one = grader('coupled-change-stays-single', '01-at-most-one-subagent.md');
  assert.deepEqual([one.type, one.tool, one.min, one.max], ['tool_used', 'Agent', '0', '1']);
});

// The opt-in refresh of the CLAUDE.md section

test('schema.json describes refreshClaudeMd as a boolean that is off by default', () => {
  const schema = readJson(path.join(skillDir, 'schema.json'));
  const entry = (schema.properties || {}).refreshClaudeMd;
  assert.ok(entry, 'schema.json has no refreshClaudeMd property');
  assert.equal(entry.type, 'boolean');
  assert.match(String(entry.description), /Default: false/);
});

test('setup.md offers the refresh as a question, and config.md and the README document it', () => {
  const setup = readText(path.join(referencesDir, 'setup.md'));
  assert.ok(setup.includes('"refreshClaudeMd": true'), 'setup.md does not show the setting');
  assert.ok(setup.includes('If you say yes, the plugin will rewrite its own Model selection section'), 'setup.md does not say what a yes means');
  assert.ok(setup.includes('show as modified in git'), 'setup.md does not say that the file shows as modified in git');
  assert.ok(setup.includes('Offer this only when the person said yes to the section above'), 'setup.md does not tie the offer to the CLAUDE.md section');
  const config = readText(path.join(referencesDir, 'config.md'));
  assert.ok(config.includes('## Refreshing the CLAUDE.md section'), 'config.md has no section on the refresh');
  assert.ok(config.includes('| `refreshClaudeMd` |'), 'config.md does not list the field');
  assert.ok(readText(path.join(pluginDir, 'README.md')).includes('"refreshClaudeMd": true'), 'plugin/README.md does not mention the setting');
});

test('the refresh eval case gives the model no tool that could write the file', () => {
  const dir = path.join(pluginDir, 'evals', 'stale-section-is-refreshed-at-start');
  mustExist(path.join(dir, 'prompt.md'));
  const prompt = frontmatter(readText(path.join(dir, 'prompt.md'))) || {};
  assert.equal(prompt.allowed_tools, '[Read, Glob, Grep]');
  const graderFile = path.join(dir, 'graders', '01-old-section-gone.md');
  mustExist(graderFile);
  const grader = frontmatter(readText(graderFile)) || {};
  assert.deepEqual([grader.type, grader.match], ['regex', 'not_contains']);
});

// Dashes

test('no em dash or en dash in the plugin folder, the root README.md or marketplace.json', () => {
  const textExtensions = new Set(['.md', '.mjs', '.js', '.json', '.yaml', '.yml', '.txt', '.sh', '.toml', '']);
  // evals/results/ is output written by "claude plugin eval" (gitignored), not part of the plugin.
  const generated = path.join(pluginDir, 'evals', 'results') + path.sep;
  const files = walk(pluginDir)
    .filter((f) => !f.startsWith(generated))
    .filter((f) => textExtensions.has(path.extname(f).toLowerCase()));
  for (const extra of [path.join(repoRoot, 'README.md'), path.join(repoRoot, '.claude-plugin', 'marketplace.json')]) {
    if (fs.existsSync(extra)) files.push(extra);
  }
  const hits = [];
  for (const file of files) {
    readText(file).split(/\r?\n/).forEach((line, index) => {
      if (/[\u2013\u2014]/.test(line)) hits.push(`${rel(file)}:${index + 1}`);
    });
  }
  assert.deepEqual(hits, [], `dashes found (use commas, colons or periods): ${hits.join(', ')}`);
});
