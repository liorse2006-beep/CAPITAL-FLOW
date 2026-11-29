import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../analytics', () => ({ hasAnswered: vi.fn(() => true) }));

async function load() {
  vi.resetModules();
  return import('./promptQueue');
}

describe('one prompt at a time', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keeps the notifications offer closed until the first scan', async () => {
    const { usePromptGate, markFirstScanDone } = await load();
    const { result } = renderHook(() => usePromptGate('push'));
    expect(result.current).toBe(false);
    act(() => markFirstScanDone());
    expect(result.current).toBe(true);
  });

  it('never offers home-screen install on the first visit or in the same session as another prompt', async () => {
    const { usePromptGate, markFirstScanDone, markPromptShown } = await load();
    markFirstScanDone();
    expect(renderHook(() => usePromptGate('install')).result.current).toBe(false);
    localStorage.setItem('cf_visit_count', '1');
    sessionStorage.clear();
    const second = await load();
    expect(renderHook(() => second.usePromptGate('install')).result.current).toBe(true);
    second.markPromptShown();
    const sameSession = await load();
    expect(renderHook(() => sameSession.usePromptGate('install')).result.current).toBe(false);
    expect(markPromptShown).toBeTypeOf('function');
  });
});
