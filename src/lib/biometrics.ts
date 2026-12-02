import type { BiometricModality } from '../types/medbridge';
import {
  MIN_BIOMETRIC_QUALITY,
  simulateFingerprintCapture,
  type FingerprintCaptureResult,
} from './fingerprint';
import {
  captureVisionTemplateFromCamera,
  simulateVisionFromSubjectSeed,
  type VisionCaptureResult,
} from './visionBiometrics';

export type ConfidenceBand = 'high' | 'medium' | 'low';

export type BiometricCaptureOutcome = FingerprintCaptureResult | VisionCaptureResult;

export const BIOMETRIC_CONFIDENCE_THRESHOLD = 0.85;
export const DEFAULT_FACE_DISTANCE_THRESHOLD = 0.68;

export function mapDistanceToConfidenceBand(
  distance: number,
  threshold = DEFAULT_FACE_DISTANCE_THRESHOLD,
): ConfidenceBand {
  if (distance <= threshold * 0.72) return 'high';
  if (distance <= threshold) return 'medium';
  return 'low';
}

export function getModalityLabel(modality: BiometricModality): string {
  switch (modality) {
    case 'fingerprint_sim':
      return 'Simulated Fingerprint Scanner';
    case 'vision_sim':
      return 'Simulated Vision Channel';
    case 'face_arcface':
      return 'Webcam Face (ArcFace + Anti-Spoof)';
    case 'fingerprint_webauthn':
      return 'Laptop Fingerprint (WebAuthn)';
    case 'face_plus_webauthn':
      return 'Face + Fingerprint (Strong Match)';
  }
}

export function isQualityAcceptable(quality: number): boolean {
  return quality >= MIN_BIOMETRIC_QUALITY;
}

export {
  simulateFingerprintCapture,
  captureVisionTemplateFromCamera,
  simulateVisionFromSubjectSeed,
  MIN_BIOMETRIC_QUALITY,
};
