let databaseDisabled = false;

export function databaseReadsEnabled() {
  return !databaseDisabled;
}

export function noteDatabaseError(error: unknown) {
  if (isDatabaseUnavailable(error)) {
    databaseDisabled = true;
  }
}

export function isDatabaseUnavailable(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.message === 'database_timeout') {
    return true;
  }
  const raw = (error as { code?: unknown }).code;
  const code = typeof raw === 'string' ? raw : '';
  return (
    code === 'P2021' ||
    code === 'P2022' ||
    /does not exist/i.test(error.message)
  );
}
