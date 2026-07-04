// @vitest-environment happy-dom
/**
 * Recorder orchestrator contract: createRecorder installs every patch on
 * start, accumulates their callbacks in memory, and assembles the full
 * ReportBundle on stop. The patch modules themselves are mocked — each has
 * its own test file; this one pins the wiring between them.
 */

import type { SystemInfo } from '@bugzar/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    startRecording: vi.fn(),
    stopRecording: vi.fn(),
    installConsolePatch: vi.fn(),
    uninstallConsolePatch: vi.fn(),
    installNetworkPatch: vi.fn(),
    uninstallNetworkPatch: vi.fn(),
    installStorageSnapshot: vi.fn(),
    uninstallStorageSnapshot: vi.fn(),
    installVitalsPatch: vi.fn(),
    flushVitals: vi.fn(),
    installResourceTimingPatch: vi.fn(),
    flushResourceTiming: vi.fn(),
    installStateSampler: vi.fn(),
    flushStateSampler: vi.fn(),
    collectSystemInfo: vi.fn(),
  },
}));

vi.mock('../rrweb-recorder', () => ({
  startRecording: mocks.startRecording,
  stopRecording: mocks.stopRecording,
}));
vi.mock('../console-patch', () => ({
  installConsolePatch: mocks.installConsolePatch,
  uninstallConsolePatch: mocks.uninstallConsolePatch,
}));
vi.mock('../network-patch', () => ({
  installNetworkPatch: mocks.installNetworkPatch,
  uninstallNetworkPatch: mocks.uninstallNetworkPatch,
}));
vi.mock('../storage-snapshot', () => ({
  installStorageSnapshot: mocks.installStorageSnapshot,
  uninstallStorageSnapshot: mocks.uninstallStorageSnapshot,
}));
vi.mock('../vitals-patch', () => ({
  installVitalsPatch: mocks.installVitalsPatch,
  flushVitals: mocks.flushVitals,
}));
vi.mock('../resource-timing-patch', () => ({
  installResourceTimingPatch: mocks.installResourceTimingPatch,
  flushResourceTiming: mocks.flushResourceTiming,
}));
vi.mock('../state-sampler', () => ({
  installStateSampler: mocks.installStateSampler,
  flushStateSampler: mocks.flushStateSampler,
}));
vi.mock('../system-info', () => ({ collectSystemInfo: mocks.collectSystemInfo }));

import { createRecorder } from '../recorder';

const SYSTEM = { browser: { userAgent: 'test-ua' } } as unknown as SystemInfo;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.collectSystemInfo.mockReturnValue(SYSTEM);
  mocks.flushVitals.mockReturnValue({ lcp: 1200 });
  mocks.flushResourceTiming.mockReturnValue([]);
});

describe('createRecorder', () => {
  it('installs every patch on start and reports active', () => {
    const rec = createRecorder();
    expect(rec.isActive()).toBe(false);

    rec.start();
    expect(rec.isActive()).toBe(true);
    expect(mocks.startRecording).toHaveBeenCalledTimes(1);
    expect(mocks.installConsolePatch).toHaveBeenCalledTimes(1);
    expect(mocks.installNetworkPatch).toHaveBeenCalledTimes(1);
    expect(mocks.installStorageSnapshot).toHaveBeenCalledTimes(1);
    expect(mocks.installVitalsPatch).toHaveBeenCalledTimes(1);
    expect(mocks.installResourceTimingPatch).toHaveBeenCalledTimes(1);
    expect(mocks.collectSystemInfo).toHaveBeenCalledTimes(1);
    // No captureState option → the state sampler never installs.
    expect(mocks.installStateSampler).not.toHaveBeenCalled();
  });

  it('ignores a second start while already recording', () => {
    const rec = createRecorder();
    rec.start();
    rec.start();
    expect(mocks.startRecording).toHaveBeenCalledTimes(1);
    expect(mocks.installConsolePatch).toHaveBeenCalledTimes(1);
  });

  it('passes maskAllInputs and inlineAssets through to the rrweb recorder', () => {
    createRecorder({ maskAllInputs: true, inlineAssets: true }).start();
    expect(mocks.startRecording).toHaveBeenCalledWith(
      expect.objectContaining({ maskAllInputs: true, inlineImages: true }),
    );
  });

  it('accumulates patch callbacks and assembles the bundle on stop', () => {
    const rec = createRecorder();
    rec.start();

    const rrwebOpts = mocks.startRecording.mock.calls[0][0];
    rrwebOpts.onBatch([{ type: 4 }, { type: 2 }]);
    rrwebOpts.onBatch([{ type: 3 }]);
    mocks.installConsolePatch.mock.calls[0][0].onEntry({ level: 'error', args: ['boom'] });
    mocks.installNetworkPatch.mock.calls[0][0].onEntry({ url: '/api', status: 500 });
    mocks.installStorageSnapshot.mock.calls[0][0].onSnapshot({ t: 0 });

    const bundle = rec.stop();
    expect(rec.isActive()).toBe(false);
    expect(bundle.events).toHaveLength(3);
    expect(bundle.console).toEqual([{ level: 'error', args: ['boom'] }]);
    expect(bundle.network).toEqual([{ url: '/api', status: 500 }]);
    expect(bundle.storage).toEqual([{ t: 0 }]);
    expect(bundle.vitals).toEqual({ lcp: 1200 });
    expect(bundle.resources).toEqual([]);
    expect(bundle.system).toBe(SYSTEM);
    expect(bundle.meta.startedAt).toBeLessThanOrEqual(bundle.meta.endedAt);
    expect(bundle.meta.durationMs).toBe(bundle.meta.endedAt - bundle.meta.startedAt);
  });

  it('uninstalls every patch and takes a final storage snapshot on stop', () => {
    const rec = createRecorder();
    rec.start();
    const sessionStart = mocks.installConsolePatch.mock.calls[0][0].sessionStart;

    const bundle = rec.stop();
    expect(mocks.stopRecording).toHaveBeenCalledTimes(1);
    expect(mocks.uninstallConsolePatch).toHaveBeenCalledTimes(1);
    expect(mocks.uninstallNetworkPatch).toHaveBeenCalledTimes(1);
    expect(mocks.uninstallStorageSnapshot).toHaveBeenCalledWith(sessionStart, expect.any(Function));

    // The final-snapshot callback lands in the already-returned bundle arrays.
    mocks.uninstallStorageSnapshot.mock.calls[0][1]({ t: 99, final: true });
    expect(bundle.storage).toContainEqual({ t: 99, final: true });
  });

  it('treats stop() without start as total: empty bundle, nothing uninstalled', () => {
    const rec = createRecorder();
    const bundle = rec.stop();

    expect(mocks.stopRecording).not.toHaveBeenCalled();
    expect(mocks.uninstallConsolePatch).not.toHaveBeenCalled();
    expect(bundle.events).toEqual([]);
    expect(bundle.vitals).toEqual({});
    expect(bundle.resources).toEqual([]);
    expect(bundle.system).toBe(SYSTEM); // falls back to a fresh collectSystemInfo
    expect(bundle.meta.durationMs).toBe(0);
  });

  it('installs the state sampler only when captureState is provided', () => {
    const captureState = () => ({ cart: 1 });
    const rec = createRecorder({ captureState });
    rec.start();
    expect(mocks.installStateSampler).toHaveBeenCalledWith(
      expect.objectContaining({ captureState, throttleMs: 2000 }),
    );

    mocks.installStateSampler.mock.calls[0][0].onSnapshot({ t: 1, state: { cart: 1 } });
    const bundle = rec.stop();
    expect(mocks.flushStateSampler).toHaveBeenCalledTimes(1);
    expect(bundle.state).toEqual([{ t: 1, state: { cart: 1 } }]);
  });

  it('starts a fresh accumulation on restart', () => {
    const rec = createRecorder();
    rec.start();
    mocks.startRecording.mock.calls[0][0].onBatch([{ type: 4 }]);
    rec.stop();

    rec.start();
    const second = rec.stop();
    expect(second.events).toEqual([]);
    expect(second.console).toEqual([]);
  });
});
