import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deliverableReadPath, readAociCodeContext, regularFile } from '../../src/aoci-context.mjs';

const manifest = [
  '#AOCI-ROOT-MANIFEST: 1',
  '#Format-Version: cognition-volumes/v1',
  '#Locale: zh-CN',
  '#Project: indexed',
  '#Global-Invariants: -',
  '#Volume: id=meta kind=meta path=aoci.meta.txt format=meta-v1 depends=- state=enabled',
  '#Volume: id=code kind=code path=aoci.code.txt format=object-fras-v2 depends=meta state=enabled',
  '#Volume: id=off kind=code path=off.txt format=object-fras-v2 depends=- state=disabled',
  '#Volume: id=misc kind=code path=misc.txt format=object-fras-v2 depends=- state=enabled',
  '#Volume: id=outside kind=code path=../outside.txt format=object-fras-v2 depends=- state=enabled',
];

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-aoci-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = fs.realpathSync.native(fs.mkdirSync(path.join(temp, 'source'), { recursive: true }));
  function write(rel, text = '') {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  write('aoci.txt', manifest.join('\r\n'));
  return { root, write };
}

test('regularFile accepts a checkout reached through an alias and rejects links and traversal beneath it', (t) => {
  const { root, write } = fixture(t);
  const parent = path.dirname(root);
  const alias = path.join(parent, 'root-alias');
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  write('src/real.js');
  fs.symlinkSync(root, alias, linkType);
  fs.symlinkSync(path.join(root, 'src'), path.join(root, 'linked'), linkType);
  fs.writeFileSync(path.join(parent, 'outside.js'), 'outside');

  assert.equal(regularFile(alias, 'src/real.js'), path.join(root, 'src', 'real.js'));
  assert.equal(regularFile(alias, 'linked/real.js'), null);
  assert.equal(regularFile(alias, '../outside.js'), null);
  assert.equal(regularFile(alias, 'src/../src/real.js'), null);
  assert.equal(regularFile(alias, 'src'), null);
});

test('AOCI contexts use actual FRAS rows and include only declared scope and one-hop dependencies', (t) => {
  const { root, write } = fixture(t);
  for (const rel of ['src/main/desktop-draft.js', 'src/main/dsh-draft.ps1', 'src/main/main.js',
    'src/main/internal/extra.js', 'src/main/preload.js', 'src/main/stale.js', 'src/main/disabled.js']) write(rel);
  write('aoci.code.txt', [
    '#AOCI-CODE-VOLUME: 1',
    '===/<repository>/src/main/===',
    'desktop-draft.js[IU7T]: F:验证 DSH 桌面目标并调用 PowerShell 结果协议，为指定工作区预填接手短指令 | R:misc:src/main/dsh-draft.ps1,code:src/main/main.js,off:src/main/disabled.js,code:../outside.js | A:isDsh,prefillDsh,registeredWorkspace | S:DSH NEXT 必须在 workspace.json 中以路径唯一匹配且标题也唯一。',
    'main.js[EG9L]: F:启动并编排桌宠窗口与状态 | R:code:src/main/preload.js | A:- | S:-',
    'preload.js[EM7T]: F:进程桥接 | R:- | A:- | S:-',
    'bad.js[1234]: F:缺少字段',
    '===/<repository>/src/main/internal/===',
    'extra.js[0123]: F:其它目录 | R:- | A:- | S:-',
  ].join('\r\n'));
  write('misc.txt', [
    '#AOCI-CODE-VOLUME: 1', '===/<repository>/src/main/===',
    'dsh-draft.ps1[IU7S]: F:通过 Windows UI Automation 确认 DSH 工作区 | R:code:src/main/preload.js | A:stdin JSON,stdout JSON | S:只粘贴不按 Enter。',
  ].join('\n'));
  write('off.txt', '#AOCI-CODE-VOLUME: 1\n===/<repository>/src/main/===\ndisabled.js[0000]: F:关闭 | R:- | A:- | S:-');
  const context = readAociCodeContext(root, ['src\\main\\desktop-*.js']);
  assert.equal(context.verification, 'advisory');
  assert.deepEqual(context.files.map((entry) => [entry.path, entry.relation]), [
    ['src/main/desktop-draft.js', 'scope'],
    ['src/main/dsh-draft.ps1', 'dependency'],
    ['src/main/main.js', 'dependency'],
  ]);
  assert.deepEqual(context.files[0].dependencies, ['src/main/dsh-draft.ps1', 'src/main/main.js']);
  assert.match(context.files[0].role, /PowerShell/);
  assert.equal(context.files[0].api, 'isDsh,prefillDsh,registeredWorkspace');
  assert.match(context.files[0].invariants, /workspace.json/);
  assert.deepEqual(context.files[1].dependencies, []);
  assert.deepEqual(readAociCodeContext(root, ['src/**/extra.js']).files.map((file) => file.path), ['src/main/internal/extra.js']);
  assert.equal(readAociCodeContext(root, ['src/*.js']), null);
  assert.equal(readAociCodeContext(root, []), null);
  assert.equal(readAociCodeContext(root, [], 'src/main/future.js'), null);
  assert.equal(deliverableReadPath('更新 src/main/desktop-draft.js'), null);
  assert.equal(deliverableReadPath('src/a.js,src/b.js'), null);
  assert.equal(deliverableReadPath('../outside.txt'), null);
});

test('AOCI fallbacks handle stale entries, unknown format and links in the checkout', (t) => {
  const { root, write } = fixture(t);
  const external = path.join(path.dirname(root), 'external');
  fs.mkdirSync(external);
  fs.writeFileSync(path.join(external, 'escape.js'), 'external');
  fs.symlinkSync(external, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  const index = [
    '#AOCI-CODE-VOLUME: 1',
    '===/<repository>/linked/===',
    'escape.js[ABCD]: F:外部文件 | R:- | A:- | S:-',
    '===/<repository>/src/===',
    'removed.js[ABCD]: F:文件已删除 | R:- | A:- | S:-',
    'real.js[ABCD]: F:工作树文件 | R:code:linked/escape.js | A:- | S:-',
  ].join('\n');
  write('src/real.js');
  assert.equal(readAociCodeContext(root, ['src/**']), null);
  write('aoci.code.txt', index);
  assert.deepEqual(readAociCodeContext(root, ['**']).files.map((file) => file.path), ['src/real.js']);
  assert.equal(readAociCodeContext(root, ['linked/**']), null);
  fs.writeFileSync(path.join(external, 'index.txt'), index);
  write('aoci.txt', manifest.filter((line) => !line.includes('id=code')).concat(
    '#Volume: id=code kind=code path=linked/index.txt format=object-fras-v2 depends=meta state=enabled',
  ).join('\n'));
  assert.equal(readAociCodeContext(root, ['src/**']), null);
  write('aoci.txt', manifest.join('\n').replace('cognition-volumes/v1', 'future-format'));
  assert.equal(readAociCodeContext(root, ['src/**']), null);
  write('aoci.txt', manifest.join('\n'));
  write('aoci.code.txt', Buffer.alloc(1024 * 1024 + 1, 'a'));
  assert.equal(readAociCodeContext(root, ['src/**']), null);
});

test('AOCI context bounds entries and values independently of declared breadth', (t) => {
  const { root, write } = fixture(t);
  const rows = ['#AOCI-CODE-VOLUME: 1', '===/<repository>/==='];
  const deps = Array.from({ length: 10 }, (_, i) => 'code:d' + i + '.js').join(',');
  for (let i = 0; i < 10; i += 1) {
    write('f' + i + '.js');
    write('d' + i + '.js');
    rows.push('f' + i + '.js[ABCD]: F:' + '较长的正文'.repeat(100) + ' | R:' + deps + ' | A:- | S:-');
    rows.push('d' + i + '.js[ABCD]: F:依赖 | R:- | A:- | S:-');
  }
  write('aoci.code.txt', rows.join('\n'));
  const context = readAociCodeContext(root, ['f*.js']);
  assert.equal(context.files.filter((file) => file.relation === 'scope').length, 6);
  assert.equal(context.files.filter((file) => file.relation === 'dependency').length, 4);
  assert.ok(context.files.every((file) => file.role.length <= 240 && file.dependencies.length <= 4));
  assert.ok(Buffer.byteLength(JSON.stringify(context)) <= 12 * 1024);
});
