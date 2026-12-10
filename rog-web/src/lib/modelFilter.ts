const INFRASTRUCTURE_GATEWAY_IDS = new Set(["image-gateway", "mineru-gateway"]);

export function isInfrastructureGateway(model: { id?: unknown }): boolean {
  return typeof model.id === "string" && INFRASTRUCTURE_GATEWAY_IDS.has(model.id);
}

/** Keep dedicated Studio/Docs gateways out of shared model lists without matching inference model names or aliases. */
export function excludeInfrastructureGateways<T extends { id?: unknown }>(models: T[]): T[] {
  return models.filter((model) => !isInfrastructureGateway(model));
}
