const REMOVABLE = new Set(['completed', 'completed_with_warnings', 'failed']);

export function countRunningActivities(statuses: readonly string[]) {
  return statuses.filter((status) => status === 'running').length;
}

export function canRemoveActivityHistory(status: string) {
  return REMOVABLE.has(status);
}
