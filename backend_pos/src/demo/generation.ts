let generation: string | null = null;
export function setDemoGeneration(value: string | null) {
  generation = value;
}
export function getDemoGeneration() {
  if (!generation)
    throw new Error("Demo runtime is not initialized; seed and start the dedicated demo first.");
  return generation;
}
