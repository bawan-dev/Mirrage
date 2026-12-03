// A resemblance signal for the lab, not a credential or a calibrated biometric threshold.
const LAB_DISTANCE_LIMIT = 0.45;
const DESCRIPTOR_LENGTH = 128;

export function isFaceDescriptor(value: Float32Array): boolean {
  if (value.length !== DESCRIPTOR_LENGTH) return false;
  let magnitude = 0;
  for (const entry of value) {
    if (!Number.isFinite(entry)) return false;
    magnitude += entry * entry;
  }
  return magnitude > 0;
}

export function locallyResembles(
  template: Float32Array,
  probe: Float32Array,
): boolean {
  if (!isFaceDescriptor(template) || !isFaceDescriptor(probe)) return false;
  let distanceSquared = 0;
  for (let index = 0; index < DESCRIPTOR_LENGTH; index++) {
    const diff = template[index]! - probe[index]!;
    distanceSquared += diff * diff;
  }
  return distanceSquared < LAB_DISTANCE_LIMIT ** 2;
}
