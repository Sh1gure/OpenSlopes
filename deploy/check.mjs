// Optional Caddy integration check, independent of the private relay.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { operationsURL } from '../relay/sources.mjs';
import { operatorPage } from '../web/app/weather.js';

const load = name => readFile(new URL(name, import.meta.url), 'utf8');
const [site, rules] = await Promise.all(['Caddyfile', 'operators.caddy'].map(load));
const configs = [...rules.matchAll(/^\s*import openslopes-operator (\S+) (\S+) (\S+)$/gm)];
assert.deepEqual(Object.fromEntries(configs.map(([, id, host, path]) => [id, 'https://' + host + path])), operationsURL);
const klinovec = '/mountain/bcdeff232b';
const fixture = '<html><body>Klínovec</body></html>';
const requests = [];
let status = 200;
const upstream = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  requests.push({ ...req.headers, method: req.method, url: req.url, body });
  res.writeHead(status, {
    'Content-Type': 'text/html',
    'X-OpenSlopes-Fetched-At': '123',
    'Cache-Control': 'public',
    'Location': 'https://example.org/',
    'Set-Cookie': 'example=true',
    'Refresh': '1',
  });
  res.end(fixture);
});
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
const folder = await mkdtemp(join(tmpdir(), 'openslopes-website-'));
const root = join(folder, 'site');
async function run(content, check) {
  const reserve = createServer();
  const url = await listen(reserve);
  await new Promise(resolve => reserve.close(resolve));
  const config = '{\n\tadmin off\n\tpersist_config off\n}\n\n' + site;
  await writeFile(join(folder, 'Caddyfile'), config);
  await writeFile(join(folder, 'operators.caddy'), content);
  const proc = spawn(process.env.CADDY_BIN || 'caddy', ['run', '--config', 'Caddyfile'], {
    cwd: folder,
    env: { ...process.env, SLOPES_SITE: url, SLOPES_BIND: '127.0.0.1', SLOPES_ROOT: root, XDG_CONFIG_HOME: folder, XDG_DATA_HOME: folder },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let log = '';
  proc.stderr.on('data', buf => log += buf);
  const ended = once(proc, 'exit');
  try {
    await once(proc, 'spawn');
    let response;
    for (let i=0; i<120 && !response && proc.exitCode===null; i++) {
      await wait(50);
      response = await fetch(url).catch(() => null);
    }
    assert.ok(response, log);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'OpenSlopes');
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    await check(url);
  } finally {
    proc.kill();
    await ended.catch(() => {});
  }
}
function checkHeaders(res) {
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  for (const header of ['location','set-cookie','refresh','x-openslopes-fetched-at']) {
    assert.equal(res.headers.get(header), null, header);
  }
}
try {
  await mkdir(root);
  await writeFile(join(root, 'index.html'), 'OpenSlopes');
  const hidden = ['.env', 'relay/public.mjs', 'deploy/operators.caddy', 'docs/static-site.md', 'assets/.env'];
  for (const name of hidden) {
    if (name.includes('/')) await mkdir(join(root, name.split('/')[0]));
    await writeFile(join(root, name), 'hidden');
  }
  await writeFile(join(root, 'tracker.html'), 'tracker');
  const stub = await listen(upstream);
  const local = rules.replace('https://{args[1]}', stub);
  assert.notEqual(local, rules);
  await run(local, async url => {
    for (const method of ['POST', 'HEAD', 'OPTIONS']) {
      const res = await fetch(url + klinovec, {method});
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('allow'), 'GET');
    }
    for (const path of ['/mountain/unknown', klinovec + '/more', '/v1/sync', '/v2/source']) {
      assert.equal((await fetch(url + path)).status, 404);
    }
    for (const path of hidden) assert.equal((await fetch(url + '/' + path)).status, 404);
    assert.equal(await (await fetch(url + '/tracker.html')).text(), 'tracker');
    assert.equal(requests.length, 0);
    for (const [id, target] of Object.entries(operationsURL)) {
      const headers = { Cookie: 'sample=private', Authorization: 'Bearer private', 'X-Example': 'private' };
      const res = await fetch(url + '/mountain/' + id + '?q=private', {headers, redirect: 'manual'});
      assert.equal(res.status, 200);
      checkHeaders(res);
      assert.equal(await res.text(), fixture);
      assert.equal(requests.length, 1);
      const sent = requests.pop();
      assert.equal(sent.host, new URL(target).host);
      assert.equal(sent.url, new URL(target).pathname);
      assert.equal(sent.method, 'GET');
      assert.match(sent['accept-language'], /^en-US/);
      assert.doesNotMatch(JSON.stringify(sent), /forwarded|cookie|authorization|private|x-example/i);
    }
    await new Promise((resolve, reject) => {
      const req = request(url + klinovec, {method:'GET', headers:{'Content-Length':6}}, res => {
        res.resume();
        res.on('end', resolve);
      });
      req.on('error', reject);
      req.end('sample');
    });
    assert.equal(requests.pop()?.body, '');
    for (status of [302, 401, 503]) {
      const res = await fetch(url + klinovec, {redirect:'manual'});
      assert.equal(res.status, 502);
      checkHeaders(res);
      assert.equal(await res.text(), '');
    }
    status = 200;
  });
  await run(local.replace(/^\s*import openslopes-operator (?!bcdeff232b).+$/gm,''), async url => {
    assert.equal((await fetch(url + klinovec)).status, 200);
    assert.equal((await fetch(url + '/mountain/19291bcc85')).status, 404);
  });
  console.log('Caddy static site, five fixed destinations, request and response isolation, upstream errors and Klínovec-only mode passed.');
  if (process.argv.includes('--live')) {
    await run(rules, async url => {
      for (const id of Object.keys(operationsURL)) {
        const res = await fetch(url + '/mountain/' + id, {redirect: 'manual', signal: AbortSignal.timeout(25000)});
        if (res.status !== 200) {
          console.error(id, 'HTTP', res.status);
          process.exitCode = 1;
          continue;
        }
        checkHeaders(res);
        const page = await res.text();
        try {
          const feed = operatorPage(page, id);
          console.log(id, feed.lines.length, 'operator rows');
        } catch (error) {
          console.error(id, error.message, page.length, 'characters');
          process.exitCode = 1;
        }
      }
    });
  }
} finally {
  upstream.close();
  await rm(folder, {recursive:true, force:true});
}
