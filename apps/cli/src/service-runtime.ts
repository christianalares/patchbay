export function supportedServiceRuntime(version: string) {
  const parsed = /^24\.(\d+)\.\d+\s*$/.exec(version);
  return parsed?.[1] !== undefined && Number(parsed[1]) >= 15;
}
