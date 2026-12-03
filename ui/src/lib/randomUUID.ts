/**
 * crypto.randomUUID() only exists in secure contexts (HTTPS or localhost).
 * llama-swap is routinely opened over plain HTTP on a LAN address, where the
 * method is undefined and component initialisation would throw.
 *
 * Fall back to a version 4 UUID built from getRandomValues, which browsers do
 * expose on insecure origins, and keep a unique counter as the last resort.
 */
let fallbackCounter = 0;

export function randomUUID(): string {
  const api = globalThis.crypto;
  if (typeof api?.randomUUID === "function") return api.randomUUID();

  if (typeof api?.getRandomValues === "function") {
    const bytes = api.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  fallbackCounter += 1;
  return `id-${Date.now().toString(36)}-${fallbackCounter}-${Math.random().toString(36).slice(2, 10)}`;
}
