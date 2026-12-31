export interface LatencyStats {
  count: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  lastMs: number | null;
  maxMs: number;
}

export interface ServerPerfSnapshot {
  uptimeSeconds: number;
  chat: {
    requests: number;
    succeeded: number;
    failed: number;
    cancelled: number;
    ttft: LatencyStats;
    total: LatencyStats;
  };
  research: {
    runs: number;
    cacheHits: number;
    duration: LatencyStats;
  };
  tts: {
    requests: number;
    streamRequests: number;
    cacheHits: number;
    failed: number;
    cancelled: number;
    firstAudio: LatencyStats;
    total: LatencyStats;
  };
  stt: {
    requests: number;
    failed: number;
    cancelled: number;
    duration: LatencyStats;
  };
}

const MAX_SAMPLES = 80;

class RollingSeries {
  private samples: number[] = [];
  private last: number | null = null;

  record(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    const rounded = Math.round(ms);
    this.last = rounded;
    this.samples.push(rounded);
    if (this.samples.length > MAX_SAMPLES) {
      this.samples.shift();
    }
  }

  stats(): LatencyStats {
    if (this.samples.length === 0) {
      return { count: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, lastMs: this.last, maxMs: 0 };
    }
    const sorted = [...this.samples].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const p50Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.5));
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return {
      count: sorted.length,
      avgMs: Math.round(sum / sorted.length),
      p50Ms: sorted[p50Idx],
      p95Ms: sorted[p95Idx],
      lastMs: this.last,
      maxMs: sorted[sorted.length - 1],
    };
  }
}

class ServerMetricsStore {
  private startedAt = Date.now();

  private chatRequests = 0;
  private chatSucceeded = 0;
  private chatFailed = 0;
  private chatCancelled = 0;
  private chatTtft = new RollingSeries();
  private chatTotal = new RollingSeries();

  private researchRuns = 0;
  private researchCacheHits = 0;
  private researchDuration = new RollingSeries();

  private ttsRequests = 0;
  private ttsStreamRequests = 0;
  private ttsCacheHits = 0;
  private ttsFailed = 0;
  private ttsCancelled = 0;
  private ttsFirstAudio = new RollingSeries();
  private ttsTotal = new RollingSeries();

  private sttRequests = 0;
  private sttFailed = 0;
  private sttCancelled = 0;
  private sttDuration = new RollingSeries();

  recordChat(params: {
    outcome: 'ok' | 'aborted' | 'error';
    totalMs: number;
    ttftMs?: number;
  }): void {
    this.chatRequests += 1;
    if (params.outcome === 'ok') {
      this.chatSucceeded += 1;
      this.chatTotal.record(params.totalMs);
      if (params.ttftMs !== undefined && params.ttftMs >= 0) {
        this.chatTtft.record(params.ttftMs);
      }
    } else if (params.outcome === 'aborted') {
      this.chatCancelled += 1;
    } else {
      this.chatFailed += 1;
    }
  }

  recordResearch(durationMs: number, cached: boolean): void {
    this.researchRuns += 1;
    if (cached) this.researchCacheHits += 1;
    this.researchDuration.record(durationMs);
  }

  recordTts(params: {
    streaming: boolean;
    outcome: 'ok' | 'aborted' | 'error';
    cached?: boolean;
    firstAudioMs?: number;
    totalMs: number;
  }): void {
    this.ttsRequests += 1;
    if (params.streaming) this.ttsStreamRequests += 1;
    if (params.outcome === 'ok') {
      if (params.cached) this.ttsCacheHits += 1;
      this.ttsTotal.record(params.totalMs);
      if (params.firstAudioMs !== undefined && params.firstAudioMs >= 0) {
        this.ttsFirstAudio.record(params.firstAudioMs);
      }
    } else if (params.outcome === 'aborted') {
      this.ttsCancelled += 1;
    } else {
      this.ttsFailed += 1;
    }
  }

  recordStt(params: { outcome: 'ok' | 'aborted' | 'error'; durationMs: number }): void {
    this.sttRequests += 1;
    if (params.outcome === 'ok') {
      this.sttDuration.record(params.durationMs);
    } else if (params.outcome === 'aborted') {
      this.sttCancelled += 1;
    } else {
      this.sttFailed += 1;
    }
  }

  snapshot(): ServerPerfSnapshot {
    return {
      uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
      chat: {
        requests: this.chatRequests,
        succeeded: this.chatSucceeded,
        failed: this.chatFailed,
        cancelled: this.chatCancelled,
        ttft: this.chatTtft.stats(),
        total: this.chatTotal.stats(),
      },
      research: {
        runs: this.researchRuns,
        cacheHits: this.researchCacheHits,
        duration: this.researchDuration.stats(),
      },
      tts: {
        requests: this.ttsRequests,
        streamRequests: this.ttsStreamRequests,
        cacheHits: this.ttsCacheHits,
        failed: this.ttsFailed,
        cancelled: this.ttsCancelled,
        firstAudio: this.ttsFirstAudio.stats(),
        total: this.ttsTotal.stats(),
      },
      stt: {
        requests: this.sttRequests,
        failed: this.sttFailed,
        cancelled: this.sttCancelled,
        duration: this.sttDuration.stats(),
      },
    };
  }
}

export const serverMetrics = new ServerMetricsStore();
