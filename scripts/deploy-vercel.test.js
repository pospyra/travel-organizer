import test from 'node:test';
import assert from 'node:assert/strict';
import { deploy, deploymentConfig } from './deploy-vercel.mjs';

const env = {
  VERCEL_TOKEN: 'test-token', VERCEL_PROJECT_ID: 'prj_test', VERCEL_PROJECT_NAME: 'test-project',
  GITHUB_REPOSITORY: 'example/private-test', GITHUB_SHA: 'a'.repeat(40), GITHUB_REF: 'refs/heads/main',
};
test('deployment is pinned to main SHA and rejects missing credentials before network use', async () => {
  assert.equal(deploymentConfig(env).body.gitSource.sha, env.GITHUB_SHA);
  assert.throws(() => deploymentConfig({ ...env, GITHUB_REF: 'refs/heads/other' }), /requires main/);
  assert.throws(() => deploymentConfig({ ...env, GITHUB_SHA: 'main' }), /exact Git commit/);
  let called = false;
  await assert.rejects(deploy({ ...env, VERCEL_TOKEN: '' }, () => { called = true; }), /Missing deployment setting/);
  assert.equal(called, false);
});
test('deployment waits for actual production promotion and propagates errors', async () => {
  const responses = [
    { id: 'dpl_test', readyState: 'BUILDING' },
    { id: 'dpl_test', readyState: 'READY', readySubstate: 'STAGED', aliasAssigned: false },
    { id: 'dpl_test', readyState: 'READY', readySubstate: 'PROMOTED' },
  ];
  const requests = [];
  const mockFetch = async (url, options) => {
    requests.push({ url: String(url), options });
    return { ok: true, json: async () => responses.shift() };
  };
  await deploy(env, mockFetch, async () => {});
  assert.equal(requests.length, 3);
  assert.equal(requests[0].options.redirect, 'error');
  assert.equal(JSON.parse(requests[0].options.body).target, 'production');
  await assert.rejects(deploy(env, async () => ({ ok: true, json: async () => ({ id: 'dpl_test', readyState: 'ERROR' }) })), /ERROR/);
});
