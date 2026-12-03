import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export function deploymentConfig(env) {
  for (const name of ['VERCEL_TOKEN', 'VERCEL_PROJECT_ID', 'VERCEL_PROJECT_NAME', 'GITHUB_REPOSITORY', 'GITHUB_SHA']) {
    if (!env[name]) throw new Error(`Missing deployment setting: ${name}`);
  }
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA)) throw new Error('Expected an exact Git commit SHA');
  if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY)) throw new Error('Invalid GitHub repository');
  if (env.GITHUB_REF !== 'refs/heads/main') throw new Error('Production deployment requires main');
  const [org, repo] = env.GITHUB_REPOSITORY.split('/');
  return {
    token: env.VERCEL_TOKEN,
    teamId: env.VERCEL_TEAM_ID,
    body: {
      name: env.VERCEL_PROJECT_NAME,
      project: env.VERCEL_PROJECT_ID,
      target: 'production',
      gitSource: { type: 'github', org, repo, ref: 'main', sha: env.GITHUB_SHA },
    },
  };
}

export async function deploy(env = process.env, fetchApi = fetch, sleep = delay) {
  const config = deploymentConfig(env);
  async function request(path, body) {
    const url = new URL(path, 'https://api.vercel.com');
    if (config.teamId) url.searchParams.set('teamId', config.teamId);
    const response = await fetchApi(url, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    // Do not print API bodies: they may contain configuration or sensitive diagnostics.
    if (!response.ok) throw new Error(`Vercel API returned HTTP ${response.status}; inspect the Vercel dashboard`);
    return response.json();
  }
  let deployment = await request('/v13/deployments', config.body);
  if (!deployment.id) throw new Error('Vercel did not return a deployment ID');
  const id = deployment.id;
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (['ERROR', 'CANCELED'].includes(deployment.readyState)) throw new Error(`Vercel deployment ${deployment.readyState}; inspect the dashboard`);
    if (deployment.readyState === 'READY' && (deployment.readySubstate === 'PROMOTED' || deployment.aliasAssigned === true)) {
      console.log(`Production deployment ready: ${id}`);
      return id;
    }
    await sleep(10000);
    deployment = await request(`/v13/deployments/${encodeURIComponent(id)}`);
  }
  throw new Error('Timed out waiting for production promotion; inspect Vercel before retrying');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  deploy().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
