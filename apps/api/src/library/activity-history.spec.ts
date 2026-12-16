import { describe, expect, it } from 'vitest';
import { canRemoveActivityHistory, countRunningActivities } from './activity-history.js';

describe('indicador de atividades em andamento', () => {
  it('conta somente o que está em execução', () => {
    expect(countRunningActivities([
      'running',
      'running',
      'queued',
      'waiting',
      'completed',
      'failed',
      'cancelled',
      'cancel_requested',
    ])).toBe(2);
    expect(countRunningActivities([])).toBe(0);
  });

  it('permite apagar só o histórico concluído ou com falha', () => {
    expect(canRemoveActivityHistory('completed')).toBe(true);
    expect(canRemoveActivityHistory('completed_with_warnings')).toBe(true);
    expect(canRemoveActivityHistory('failed')).toBe(true);
    expect(canRemoveActivityHistory('running')).toBe(false);
    expect(canRemoveActivityHistory('queued')).toBe(false);
    expect(canRemoveActivityHistory('waiting')).toBe(false);
    expect(canRemoveActivityHistory('cancel_requested')).toBe(false);
  });
});
