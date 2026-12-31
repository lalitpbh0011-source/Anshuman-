import { GoogleGenAI } from '@google/genai';
import type {
  AIProvider,
  AIProviderRequest,
  AIStreamCallbacks,
  AIStreamResult,
  PodMessageInput,
} from './types.ts';
import { AIProviderError } from './types.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const FALLBACK_GEMINI_MODEL = 'gemini-helium';
export const FIRST_TOKEN_TIMEOUT_MS = 18_000;
export const UPSTREAM_TIMEOUT_MS = 45_000;

export function resolveActiveModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  if (configured && /^[a-z0-9._-]{3,64}$/i.test(configured)) {
    return configured;
  }
  return DEFAULT_GEMINI_MODEL;
}

function buildInteractionInput(messages: PodMessageInput[]) {
  if (messages.length === 1 && messages[0].role === 'user') {
    return messages[0].text;
  }

  return messages.map((msg) => ({
    type: msg.role === 'user' ? ('user_input' as const) : ('model_output' as const),
    content: [{ type: 'text' as const, text: msg.text }],
  }));
}

function classifyUpstreamError(err: unknown, aborted: boolean, timedOut: boolean): AIProviderError {
  if (err instanceof AIProviderError) return err;

  if (timedOut) {
    return new AIProviderError(
      'TIMEOUT',
      'The AI model timed out before completing its response. Please retry.',
      504
    );
  }

  if (aborted || (err instanceof Error && err.name === 'AbortError')) {
    return new AIProviderError('ABORTED', 'Generation stopped.', 499);
  }

  const errObj = err as {
    status?: number;
    statusCode?: number;
    message?: string;
    cause?: { status?: number; statusCode?: number; message?: string };
  };
  const rawMessage = `${errObj?.message ?? ''} ${errObj?.cause?.message ?? ''}`.trim();
  const status =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.statusCode === 'number'
        ? errObj.statusCode
        : typeof errObj?.cause?.statusCode === 'number'
          ? errObj.cause.statusCode
          : typeof errObj?.cause?.status === 'number'
            ? errObj.cause.status
            : 500;

  if (status === 400 && /API_KEY_INVALID|invalid api key/i.test(rawMessage)) {
    return new AIProviderError(
      'API_KEY_INVALID',
      'Authentication failed: GEMINI_API_KEY was rejected. Verify it in Settings > Secrets.',
      401
    );
  }

  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(rawMessage)) {
    return new AIProviderError(
      'API_KEY_INVALID',
      'Permission denied for this AI model. Verify GEMINI_API_KEY in Settings > Secrets.',
      403
    );
  }

  if (
    status === 429 ||
    /RESOURCE_EXHAUSTED|too_many_requests|exceeded your current quota|rate limit exceeded|quota|rate.?limit/i.test(
      rawMessage
    )
  ) {
    return new AIProviderError(
      'QUOTA_EXCEEDED',
      'AI provider rate limit or quota reached. Please wait a moment and retry.',
      429
    );
  }

  if (status === 400) {
    return new AIProviderError(
      'INVALID_REQUEST',
      'Request format was rejected by the AI provider. Try rephrasing or starting a new chat.',
      400
    );
  }

  if (status === 504 || /timeout|ETIMEDOUT|ECONNRESET|timed out/i.test(rawMessage)) {
    return new AIProviderError(
      'TIMEOUT',
      'Connection to the AI provider timed out. Please retry.',
      504
    );
  }

  return new AIProviderError(
    'UPSTREAM_ERROR',
    'Upstream AI provider error while generating the reply. Please retry in a moment.',
    502
  );
}

function createDeadlineController(
  externalSignal: AbortSignal,
  totalTimeoutMs: number,
  firstTokenTimeoutMs?: number
): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  markFirstToken: () => void;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  let firstTokenSeen = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal.reason);
  };

  if (externalSignal.aborted) {
    controller.abort(externalSignal.reason);
  } else {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const totalTimer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('Upstream total timeout'));
  }, totalTimeoutMs);

  let firstTokenTimer: ReturnType<typeof setTimeout> | null = null;
  if (firstTokenTimeoutMs && firstTokenTimeoutMs > 0) {
    firstTokenTimer = setTimeout(() => {
      if (!firstTokenSeen) {
        timedOut = true;
        controller.abort(new Error('Upstream first-token timeout'));
      }
    }, firstTokenTimeoutMs);
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    markFirstToken: () => {
      if (firstTokenSeen) return;
      firstTokenSeen = true;
      if (firstTokenTimer) {
        clearTimeout(firstTokenTimer);
        firstTokenTimer = null;
      }
    },
    cleanup: () => {
      clearTimeout(totalTimer);
      if (firstTokenTimer) {
        clearTimeout(firstTokenTimer);
        firstTokenTimer = null;
      }
      externalSignal.removeEventListener('abort', onExternalAbort);
    },
  };
}

function isRetryableBeforeOutput(err: AIProviderError): boolean {
  return (
    err.code === 'TIMEOUT' ||
    err.code === 'QUOTA_EXCEEDED' ||
    err.code === 'UPSTREAM_ERROR' ||
    err.code === 'EMPTY_RESPONSE'
  );
}

function thinkingLevelForModel(model: string, requested?: 'minimal' | 'low'): 'minimal' | 'low' {
  if (model === 'gemini-helium' || model === 'gemini-3.5-flash-lite') {
    return requested ?? 'minimal';
  }
  return 'low';
}

async function waitWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  await new Promise<void>((resolve) => {
    const t = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class GeminiInteractionsProvider implements AIProvider {
  readonly name = 'gemini';
  private cachedKey: string | null = null;
  private cachedClient: GoogleGenAI | null = null;
  private primaryCooldownUntil = 0;

  get defaultModel(): string {
    return resolveActiveModel();
  }

  isConfigured(): boolean {
    const key = process.env.GEMINI_API_KEY;
    return Boolean(key && key.trim().length > 0);
  }

  private getClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new AIProviderError(
        'API_KEY_MISSING',
        'No AI provider key is configured on the server. Set GEMINI_API_KEY in Settings > Secrets.',
        503
      );
    }
    if (this.cachedClient && this.cachedKey === apiKey) {
      return this.cachedClient;
    }
    this.cachedKey = apiKey;
    this.cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: UPSTREAM_TIMEOUT_MS,
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    return this.cachedClient;
  }

  public prewarm(): void {
    if (this.isConfigured()) {
      try {
        this.getClient();
      } catch {
        // Ignored on startup warmup
      }
    }
  }

  private async streamWithModel(
    model: string,
    request: AIProviderRequest,
    callbacks: AIStreamCallbacks,
    firstTokenTimeoutMs: number
  ): Promise<AIStreamResult> {
    const client = this.getClient();
    const linked = createDeadlineController(
      request.signal,
      UPSTREAM_TIMEOUT_MS,
      firstTokenTimeoutMs
    );
    const streamStartedAt = Date.now();
    let ttftMs = -1;
    let outputChars = 0;
    let finishReason = 'stop';

    try {
      const stream = await client.interactions.create(
        {
          model,
          system_instruction: request.systemInstruction,
          input: buildInteractionInput(request.messages),
          generation_config: { thinking_level: thinkingLevelForModel(model, request.thinkingLevel) },
          store: false,
          stream: true,
        },
        { signal: linked.signal }
      );

      for await (const event of stream) {
        if (linked.signal.aborted) break;

        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          if (ttftMs === -1) {
            ttftMs = Date.now() - streamStartedAt;
          }
          linked.markFirstToken();
          outputChars += event.delta.text.length;
          callbacks.onDelta(event.delta.text);
        } else if (event.event_type === 'interaction.completed') {
          finishReason = 'completed';
        } else if (event.event_type === 'error') {
          throw new AIProviderError(
            'UPSTREAM_ERROR',
            'The AI response stream reported an upstream error. Please retry.',
            502
          );
        }
      }

      if (linked.didTimeout()) {
        throw new AIProviderError(
          'TIMEOUT',
          'The AI model timed out before completing its response. Please retry.',
          504
        );
      }

      if (request.signal.aborted) {
        throw new AIProviderError('ABORTED', 'Generation stopped.', 499);
      }

      if (outputChars === 0) {
        throw new AIProviderError(
          'EMPTY_RESPONSE',
          'The AI model returned an empty response. Please retry.',
          502
        );
      }

      return {
        finishReason,
        model,
        outputChars,
        ttftMs: ttftMs >= 0 ? ttftMs : Date.now() - streamStartedAt,
      };
    } catch (err: unknown) {
      const classified = classifyUpstreamError(err, request.signal.aborted, linked.didTimeout());
      (classified as AIProviderError & { hadOutput?: boolean }).hadOutput = outputChars > 0;
      throw classified;
    } finally {
      linked.cleanup();
    }
  }

  async streamChat(
    request: AIProviderRequest,
    callbacks: AIStreamCallbacks
  ): Promise<AIStreamResult> {
    const primary = request.model;
    const secondary = primary === FALLBACK_GEMINI_MODEL ? DEFAULT_GEMINI_MODEL : FALLBACK_GEMINI_MODEL;

    const skipPrimary = primary !== secondary && Date.now() < this.primaryCooldownUntil;
    const attempts = skipPrimary ? [secondary] : [primary, secondary];

    let lastErr: AIProviderError | null = null;
    for (let i = 0; i < attempts.length; i += 1) {
      const candidateModel = attempts[i];
      if (i > 0) {
        await waitWithAbort(300, request.signal);
        if (request.signal.aborted) {
          throw new AIProviderError('ABORTED', 'Generation stopped.', 499);
        }
      }
      try {
        return await this.streamWithModel(
          candidateModel,
          request,
          callbacks,
          FIRST_TOKEN_TIMEOUT_MS
        );
      } catch (err: unknown) {
        const classified =
          err instanceof AIProviderError
            ? (err as AIProviderError & { hadOutput?: boolean })
            : classifyUpstreamError(err, request.signal.aborted, false);
        lastErr = classified;

        const hadOutput = Boolean((classified as AIProviderError & { hadOutput?: boolean }).hadOutput);
        if (request.signal.aborted || hadOutput || !isRetryableBeforeOutput(classified)) {
          throw classified;
        }
        if (candidateModel === primary && (classified.code === 'QUOTA_EXCEEDED' || classified.code === 'TIMEOUT')) {
          this.primaryCooldownUntil = Date.now() + 90_000;
        }
        if (i < attempts.length - 1) {
          console.warn(
            `[pod-chat] failover model=${candidateModel} -> ${attempts[i + 1]} reason=${classified.code}`
          );
        }
      }
    }

    throw lastErr ?? new AIProviderError('UPSTREAM_ERROR', 'Upstream AI provider error.', 502);
  }

  private async generateWithModel(
    model: string,
    request: AIProviderRequest,
    timeoutMs: number
  ): Promise<{ text: string; model: string; ttftMs: number }> {
    const client = this.getClient();
    const linked = createDeadlineController(request.signal, timeoutMs);
    const startedAt = Date.now();

    try {
      const interaction = await client.interactions.create(
        {
          model,
          system_instruction: request.systemInstruction,
          input: buildInteractionInput(request.messages),
          generation_config: { thinking_level: thinkingLevelForModel(model, request.thinkingLevel) },
          store: false,
        },
        { signal: linked.signal }
      );

      const text = interaction.output_text?.trim() ?? '';
      if (!text) {
        throw new AIProviderError(
          'EMPTY_RESPONSE',
          'The AI model returned an empty response. Please retry.',
          502
        );
      }
      return { text, model, ttftMs: Date.now() - startedAt };
    } catch (err: unknown) {
      throw classifyUpstreamError(err, request.signal.aborted, linked.didTimeout());
    } finally {
      linked.cleanup();
    }
  }

  async generateChat(
    request: AIProviderRequest
  ): Promise<{ text: string; model: string; ttftMs: number }> {
    const primary = request.model;
    const secondary = primary === FALLBACK_GEMINI_MODEL ? DEFAULT_GEMINI_MODEL : FALLBACK_GEMINI_MODEL;

    const skipPrimary = primary !== secondary && Date.now() < this.primaryCooldownUntil;
    const attempts = skipPrimary ? [secondary] : [primary, secondary];

    let lastErr: AIProviderError | null = null;
    for (let i = 0; i < attempts.length; i += 1) {
      const candidateModel = attempts[i];
      if (i > 0) {
        await waitWithAbort(300, request.signal);
        if (request.signal.aborted) {
          throw new AIProviderError('ABORTED', 'Generation stopped.', 499);
        }
      }
      try {
        return await this.generateWithModel(candidateModel, request, UPSTREAM_TIMEOUT_MS);
      } catch (err: unknown) {
        const classified =
          err instanceof AIProviderError
            ? err
            : classifyUpstreamError(err, request.signal.aborted, false);
        lastErr = classified;

        if (request.signal.aborted || !isRetryableBeforeOutput(classified)) {
          throw classified;
        }
        if (candidateModel === primary && (classified.code === 'QUOTA_EXCEEDED' || classified.code === 'TIMEOUT')) {
          this.primaryCooldownUntil = Date.now() + 90_000;
        }
        if (i < attempts.length - 1) {
          console.warn(
            `[pod-chat] failover model=${candidateModel} -> ${attempts[i + 1]} reason=${classified.code}`
          );
        }
      }
    }

    throw lastErr ?? new AIProviderError('UPSTREAM_ERROR', 'Upstream AI provider error.', 502);
  }
}

export const defaultAIProvider: AIProvider = new GeminiInteractionsProvider();
