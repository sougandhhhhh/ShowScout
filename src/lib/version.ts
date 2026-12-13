export function getAppVersion(): string {
  if (typeof __SHOWSCOUT_BUILD_ID__ === 'string' && __SHOWSCOUT_BUILD_ID__.length > 0) {
    return __SHOWSCOUT_BUILD_ID__;
  }
  return process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || 'dev';
}
