export const MIN_WAVEFORM_ZOOM = 0.0001;
export const MAX_WAVEFORM_ZOOM = 1000;

/**
 * Keep zoom inside WaveSurfer's usable range. The optional floor is the
 * current "fit whole audio" value, which is unknown until the audio decodes.
 */
export function clampWaveformZoom(value: number, min = MIN_WAVEFORM_ZOOM): number {
  const floor = Number.isFinite(min) && min > 0 ? min : MIN_WAVEFORM_ZOOM;
  if (!Number.isFinite(value)) {
    return floor;
  }
  return Math.min(MAX_WAVEFORM_ZOOM, Math.max(floor, value));
}
