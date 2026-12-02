import { MIN_BIOMETRIC_QUALITY, sha256Hex } from './fingerprint';

export interface VisionCaptureResult {
  success: boolean;
  modality: 'vision_sim';
  quality: number;
  protectedTemplateRef: string;
  errorReason?: 'permission_denied' | 'no_device' | 'poor_quality' | 'timeout' | 'unsupported';
  message: string;
}

/**
 * Requests a transient camera stream via getUserMedia, extracts a lightweight
 * brightness/variance quality metric and quantized feature digest in-memory,
 * and immediately stops all media tracks so no image or video frame is stored.
 */
export async function captureVisionTemplateFromCamera(options: {
  fallbackSeed?: string;
  timeoutMs?: number;
}): Promise<VisionCaptureResult> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      success: false,
      modality: 'vision_sim',
      quality: 0,
      protectedTemplateRef: '',
      errorReason: 'unsupported',
      message: 'Camera API (getUserMedia) is unavailable in this browser context.',
    };
  }

  let stream: MediaStream | null = null;
  const timeoutMs = options.timeoutMs ?? 8000;

  try {
    const streamPromise = navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
      audio: false,
    });

    stream = await Promise.race([
      streamPromise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('CAMERA_TIMEOUT')), timeoutMs),
      ),
    ]);

    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();

    // Sample a single tiny 16x16 grid purely in-memory to compute luminance quality & quantized vector
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        success: false,
        modality: 'vision_sim',
        quality: 0,
        protectedTemplateRef: '',
        errorReason: 'poor_quality',
        message: 'Could not initialize transient canvas context for vision template.',
      };
    }

    ctx.drawImage(video, 0, 0, 16, 16);
    const data = ctx.getImageData(0, 0, 16, 16).data;
    const buckets: number[] = [];
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const luma = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      buckets.push(Math.floor(luma / 16));
      sum += luma;
    }

    const avgLuma = sum / buckets.length;
    // Penalize pitch-dark or blown-out frames
    const quality =
      avgLuma < 20 || avgLuma > 245 ? 0.4 : Number((0.78 + Math.min(0.2, avgLuma / 1200)).toFixed(2));

    if (quality < MIN_BIOMETRIC_QUALITY) {
      return {
        success: false,
        modality: 'vision_sim',
        quality,
        protectedTemplateRef: '',
        errorReason: 'poor_quality',
        message: 'Camera frame lighting is too dark or overexposed. Adjust lighting or escalate to DNA fallback.',
      };
    }

    const seedMaterial = options.fallbackSeed
      ? `vision-seed:${options.fallbackSeed.trim().toLowerCase()}`
      : `vision-grid:${buckets.join(',')}`;
    const digest = await sha256Hex(seedMaterial);

    return {
      success: true,
      modality: 'vision_sim',
      quality,
      protectedTemplateRef: `VIS-SIM-${digest.slice(0, 32)}`,
      message: 'Vision simulation template hashed in-memory; camera stream released immediately.',
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message : '';

    if (msg === 'CAMERA_TIMEOUT') {
      return {
        success: false,
        modality: 'vision_sim',
        quality: 0,
        protectedTemplateRef: '',
        errorReason: 'timeout',
        message: 'Camera initialization timed out. You can retry or escalate to DNA fallback.',
      };
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        success: false,
        modality: 'vision_sim',
        quality: 0,
        protectedTemplateRef: '',
        errorReason: 'permission_denied',
        message: 'Camera permission was denied. Grant permission, use fingerprint simulation, or escalate to DNA fallback.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        success: false,
        modality: 'vision_sim',
        quality: 0,
        protectedTemplateRef: '',
        errorReason: 'no_device',
        message: 'No camera device detected. Use fingerprint simulation or escalate to DNA fallback.',
      };
    }

    return {
      success: false,
      modality: 'vision_sim',
      quality: 0,
      protectedTemplateRef: '',
      errorReason: 'poor_quality',
      message: 'Camera capture failed gracefully. Emergency case remains open.',
    };
  } finally {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }
  }
}

export async function simulateVisionFromSubjectSeed(subjectSeed: string): Promise<VisionCaptureResult> {
  const digest = await sha256Hex(`vision-seed:${subjectSeed.trim().toLowerCase()}`);
  return {
    success: true,
    modality: 'vision_sim',
    quality: 0.88,
    protectedTemplateRef: `VIS-SIM-${digest.slice(0, 32)}`,
    message: 'Simulated vision protected template generated from synthetic subject token.',
  };
}
