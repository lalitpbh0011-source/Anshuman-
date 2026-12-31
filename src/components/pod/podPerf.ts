export interface ClientLatencyMetric {
  count: number;
  avgMs: number;
  lastMs: number | null;
  maxMs: number;
}

export interface ClientPerfSnapshot {
  chat: {
    succeeded: number;
    failed: number;
    cancelled: number;
    ttft: ClientLatencyMetric;
    total: ClientLatencyMetric;
  };
  stt: {
    succeeded: number;
    failed: number;
    cancelled: number;
    duration: ClientLatencyMetric;
  };
  tts: {
    succeeded: number;
    failed: number;
    cancelled: number;
    firstAudio: ClientLatencyMetric;
    playbackComplete: ClientLatencyMetric;
  };
}

const MAX_SAMPLES = 50;

class ClientMetricSeries {
  private samples: number[] = [];
  private last: number | null = null;

  push(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    const val = Math.round(ms);
    this.last = val;
    this.samples.push(val);
    if (this.samples.length > MAX_SAMPLES) {
      this.samples.shift();
    }
  }

  summary(): ClientLatencyMetric {
    if (this.samples.length === 0) {
      return { count: 0, avgMs: 0, lastMs: this.last, maxMs: 0 };
    }
    let sum = 0;
    let max = 0;
    for (const s of this.samples) {
      sum += s;
      if (s > max) max = s;
    }
    return {
      count: this.samples.length,
      avgMs: Math.round(sum / this.samples.length),
      lastMs: this.last,
      maxMs: max,
    };
  }
}

class ClientPerfMonitor {
  private chatOk = 0;
  private chatFailed = 0;
  private chatCancelled = 0;
  private chatTtft = new ClientMetricSeries();
  private chatTotal = new ClientMetricSeries();

  private sttOk = 0;
  private sttFailed = 0;
  private sttCancelled = 0;
  private sttDuration = new ClientMetricSeries();

  private ttsOk = 0;
  private ttsFailed = 0;
  private ttsCancelled = 0;
  private ttsFirstAudio = new ClientMetricSeries();
  private ttsPlayback = new ClientMetricSeries();

  recordChat(params: {
    outcome: 'ok' | 'aborted' | 'error';
    ttftMs?: number;
    totalMs: number;
  }): void {
    if (params.outcome === 'ok') {
      this.chatOk += 1;
      if (params.ttftMs !== undefined) this.chatTtft.push(params.ttftMs);
      this.chatTotal.push(params.totalMs);
    } else if (params.outcome === 'aborted') {
      this.chatCancelled += 1;
    } else {
      this.chatFailed += 1;
    }
  }

  recordStt(params: { outcome: 'ok' | 'aborted' | 'error'; durationMs: number }): void {
    if (params.outcome === 'ok') {
      this.sttOk += 1;
      this.sttDuration.push(params.durationMs);
    } else if (params.outcome === 'aborted') {
      this.sttCancelled += 1;
    } else {
      this.sttFailed += 1;
    }
  }

  recordTtsFirstAudio(ms: number): void {
    this.ttsFirstAudio.push(ms);
  }

  recordTtsOutcome(params: {
    outcome: 'ok' | 'aborted' | 'error';
    playbackCompleteMs?: number;
  }): void {
    if (params.outcome === 'ok') {
      this.ttsOk += 1;
      if (params.playbackCompleteMs !== undefined) {
        this.ttsPlayback.push(params.playbackCompleteMs);
      }
    } else if (params.outcome === 'aborted') {
      this.ttsCancelled += 1;
    } else {
      this.ttsFailed += 1;
    }
  }

  snapshot(): ClientPerfSnapshot {
    return {
      chat: {
        succeeded: this.chatOk,
        failed: this.chatFailed,
        cancelled: this.chatCancelled,
        ttft: this.chatTtft.summary(),
        total: this.chatTotal.summary(),
      },
      stt: {
        succeeded: this.sttOk,
        failed: this.sttFailed,
        cancelled: this.sttCancelled,
        duration: this.sttDuration.summary(),
      },
      tts: {
        succeeded: this.ttsOk,
        failed: this.ttsFailed,
        cancelled: this.ttsCancelled,
        firstAudio: this.ttsFirstAudio.summary(),
        playbackComplete: this.ttsPlayback.summary(),
      },
    };
  }
}

export const podPerf = new ClientPerfMonitor();

if (typeof window !== 'undefined') {
  (window as unknown as { __STUDY_BUDDY_PERF__?: ClientPerfMonitor }).__STUDY_BUDDY_PERF__ =
    podPerf;
}
