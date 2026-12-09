/**
 * pm skill install: --skill pm links skill/ as <skillsDir>/pm
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const install = path.join(root, 'adapters', '_install.mjs');
const skillSrc = path.join(root, 'skill');

test('team rules returns PM guidance in a directory without a project', (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-rules-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const cli = path.join(root, 'bin', 'team.mjs');
  const r = spawnSync(process.execPath, [cli, 'rules', '--json'], { cwd: project, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const rules = JSON.parse(r.stdout);
  assert.deepEqual(rules, JSON.parse(fs.readFileSync(path.join(skillSrc, 'pm-rules.json'), 'utf8')));
  assert.equal(rules.commands.status, 'team status --json');
  assert.equal(rules.role.id, 'router');
  assert.ok(rules.workflow.newGoal.every((step) => Object.hasOwn(rules.commands, step)));
  assert.ok(rules.messages.taskReference);
  assert.ok(rules.routerTitle.format);
  assert.deepEqual(fs.readdirSync(project), []);
});

test('SKILL.md frontmatter is name pm with /pm trigger text', () => {
  const md = fs.readFileSync(path.join(skillSrc, 'SKILL.md'), 'utf8');
  assert.match(md, /^---\r?\nname:\s*pm\r?\n/m);
  assert.match(md, /\/pm/);
  assert.match(md, /\$pm/);
  assert.match(md, /@pm/);
  assert.match(md, /init/);
  assert.match(md, /ask-sponsor/);
  assert.match(md, /lease-acquire/);
  assert.match(md, /engage/);
});

test('Codex UI metadata names the skill and the $pm mention', () => {
  const yaml = fs.readFileSync(path.join(skillSrc, 'agents', 'openai.yaml'), 'utf8');
  assert.match(yaml, /^interface:\r?\n/m);
  assert.match(yaml, /display_name:\s*"PM"/);
  assert.match(yaml, /default_prompt:.*\$pm/);
  const short = yaml.match(/short_description:\s*"([^"]+)"/);
  assert.ok(short, 'short_description');
  assert.ok(short[1].length >= 25 && short[1].length <= 64, short[1]);
});

test('_install.mjs --skill pm links into host skills dir', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-skill-home-'));
  const fakeSkills = path.join(home, '.cursor', 'skills');
  fs.mkdirSync(fakeSkills, { recursive: true });
  const r = spawnSync(process.execPath, [install, '--host', 'cursor', '--skill', 'pm'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const dest = path.join(fakeSkills, 'pm');
  assert.ok(fs.existsSync(dest), `missing ${dest}`);
  const st = fs.lstatSync(dest);
  assert.ok(st.isSymbolicLink() || st.isDirectory());
  assert.ok(fs.existsSync(path.join(dest, 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dest, 'UNIVERSAL.md')));
  const rules = spawnSync(process.execPath, [path.join(dest, 'scripts', 'team.mjs'), 'rules', '--json'], {
    cwd: home,
    encoding: 'utf8',
  });
  assert.equal(rules.status, 0, rules.stderr);
  assert.equal(JSON.parse(rules.stdout).schemaVersion, 1);
  const update = spawnSync(process.execPath, [install, '--host', 'cursor', '--skill', 'pm'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  assert.equal(update.status, 0, update.stderr || update.stdout);
  assert.equal(fs.realpathSync(dest), fs.realpathSync(skillSrc));
});

test('_install.mjs adapts project instructions to its actual installation path', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-adapter-project-'));
  const result = spawnSync(process.execPath, [install, '--host', 'codex', '--repo', project], {
    encoding: 'utf8',
    cwd: project,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const instructions = fs.readFileSync(path.join(project, 'AGENTS.md'), 'utf8');
  const installedRoot = root.split(path.sep).join('/');
  assert.ok(instructions.includes(`${installedRoot}/skill/UNIVERSAL.md`));
});

test('_install.mjs preserves a regular skill directory', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-existing-skill-'));
  const directory = path.join(home, '.codex', 'skills', 'pm');
  fs.mkdirSync(directory, { recursive: true });
  const custom = path.join(directory, 'SKILL.md');
  fs.writeFileSync(custom, '# Existing skill\n');
  const result = spawnSync(process.execPath, [install, '--host', 'codex', '--skill', 'pm'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /regular file or directory/);
  assert.equal(fs.readFileSync(custom, 'utf8'), '# Existing skill\n');
});

test('_install.mjs --skill alone (no host) exits 0 and accepts pm', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-skill-all-'));
  const r = spawnSync(process.execPath, [install, '--skill', 'pm'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.ok(fs.existsSync(path.join(home, '.cursor', 'skills', 'pm')));
  assert.ok(fs.existsSync(path.join(home, '.codex', 'skills', 'pm')));
  assert.ok(fs.existsSync(path.join(home, '.dsh', 'skills', 'pm')));
});

test('_install.mjs aliases pm|schlenk|slk|project-team collapse to one pm entry', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-skill-alias-'));
  const skills = path.join(home, '.codex', 'skills');
  fs.mkdirSync(skills, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  for (const alias of ['schlenk', 'slk', 'project-team', 'pm']) {
    const r = spawnSync(process.execPath, [install, '--host', 'codex', '--skill', alias], {
      encoding: 'utf8',
      env,
    });
    assert.equal(r.status, 0, `${alias}: ${r.stderr || r.stdout}`);
  }
  const names = fs.readdirSync(skills).sort();
  assert.deepEqual(names, ['pm']);
  assert.equal(fs.realpathSync(path.join(skills, 'pm')), fs.realpathSync(skillSrc));
});

test('_install.mjs prunes stale alias junctions but keeps custom skill dirs', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-skill-prune-'));
  const skills = path.join(home, '.codex', 'skills');
  fs.mkdirSync(skills, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(skillSrc, path.join(skills, 'schlenk'), type);
  fs.symlinkSync(skillSrc, path.join(skills, 'slk'), type);
  const custom = path.join(skills, 'project-team');
  fs.mkdirSync(custom, { recursive: true });
  fs.writeFileSync(path.join(custom, 'SKILL.md'), '# custom\n');
  const unrelatedTarget = fs.mkdtempSync(path.join(os.tmpdir(), 'other-skill-'));
  fs.writeFileSync(path.join(unrelatedTarget, 'SKILL.md'), '# other\n');
  fs.symlinkSync(unrelatedTarget, path.join(skills, 'takeover'), type);

  const r = spawnSync(process.execPath, [install, '--host', 'codex', '--skill', 'schlenk'], {
    encoding: 'utf8',
    env,
  });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.deepEqual(fs.readdirSync(skills).sort(), ['pm', 'project-team', 'takeover']);
  assert.equal(fs.readFileSync(path.join(custom, 'SKILL.md'), 'utf8'), '# custom\n');
  assert.equal(fs.realpathSync(path.join(skills, 'takeover')), fs.realpathSync(unrelatedTarget));
});
