/** Browser evidence runs on Actions or in the explicitly selected developer integration lane. */
export const integrationExecutor =
  process.env.GITHUB_ACTIONS === 'true'
    ? 'github-actions'
    : process.env.PROTO_UI_INTEGRATION_EXECUTOR === 'developer'
      ? 'developer'
      : undefined;
