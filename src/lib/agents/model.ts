import 'server-only';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV1 } from 'ai';
import { getServerEnv } from '@/lib/env.server';

export function getAgentModel(): LanguageModelV1 {
  const env = getServerEnv();
  if (env.LLM_PROVIDER === 'anthropic') {
    return createAnthropic({
      apiKey: env.LLM_API_KEY,
      baseURL: env.LLM_BASE_URL,
    })(env.LLM_MODEL);
  }

  return createOpenAICompatible({
    name: 'atoms-llm',
    apiKey: env.LLM_API_KEY,
    baseURL: env.LLM_BASE_URL,
  })(env.LLM_MODEL);
}
