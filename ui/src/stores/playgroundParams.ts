import { persistentStore } from "./persistent";
import type { Endpoint } from "../lib/chatApi";

/**
 * Chat parameters shared by the chat interface and the playground's collapsible
 * right parameter drawer. Keys are unchanged from the original inline stores.
 */
export const chatSystemPromptStore = persistentStore<string>("playground-system-prompt", "");

export interface ChatParameterEnabled {
	temperature: boolean;
	topP: boolean;
	minP: boolean;
	topK: boolean;
	maxTokens: boolean;
}

export const chatParameterEnabledStore = persistentStore<ChatParameterEnabled>("playground-parameters-enabled", {
	temperature: false,
	topP: false,
	minP: false,
	topK: false,
	maxTokens: false,
});

export const chatTemperatureStore = persistentStore<number>("playground-temperature", 0.7);
export const chatEndpointStore = persistentStore<Endpoint>("playground-endpoint", "v1/chat/completions");
export const chatMaxTokensStore = persistentStore<number>("playground-max-tokens", 4096);
export const chatTopPStore = persistentStore<number>("playground-top-p", 1);
export const chatTopKStore = persistentStore<number>("playground-top-k", 40);
export const chatMinPStore = persistentStore<number>("playground-min-p", 0);