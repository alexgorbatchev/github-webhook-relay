export interface IConfig {
  natsUrl: string;
  natsUser: string;
  natsPassword: string;
  stream: string;
  indexCapacity: number;
  dashboardUser: string;
  dashboardPassword: string;
}

function required(environment: Record<string, string | undefined>, name: string): string {
  const value = environment[name];
  if (!value?.trim()) throw new Error(`Set ${name}`);
  return value;
}

export function createConfig(environment: Record<string, string | undefined>): IConfig {
  const capacity = Number(environment.EVENT_INDEX_CAPACITY ?? 5000);
  if (!Number.isInteger(capacity) || capacity < 1) throw new Error("EVENT_INDEX_CAPACITY must be a positive integer");
  const dashboardUser = environment.DASHBOARD_USER ?? "relay";
  if (!/^[!-~]+$/.test(dashboardUser) || dashboardUser.includes(":"))
    throw new Error("DASHBOARD_USER must be printable ASCII without spaces or colons");
  const dashboardPassword = required(environment, "DASHBOARD_PASSWORD");
  if (dashboardPassword.length < 16) throw new Error("DASHBOARD_PASSWORD must be at least 16 characters");
  return {
    dashboardUser,
    dashboardPassword,
    natsUrl: required(environment, "NATS_URL").trim(),
    natsUser: environment.NATS_USER?.trim() || "subscriber",
    natsPassword: required(environment, "NATS_PASSWORD"),
    stream: environment.GITHUB_STREAM?.trim() || "GITHUB",
    indexCapacity: capacity,
  };
}
