export interface CameraOpenResult {
  stream?: MediaStream;
  errorReason?: 'permission_denied' | 'no_device' | 'camera_busy' | 'insecure_context' | 'unsupported';
  message?: string;
}

const MAX_FRAME_BASE64_BYTES = 300 * 1024;

export async function openCameraStream(): Promise<CameraOpenResult> {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      errorReason: 'insecure_context',
      message: 'Webcam capture requires HTTPS in production or http://localhost in development.',
    };
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      errorReason: 'unsupported',
      message: 'Camera API (navigator.mediaDevices.getUserMedia) is unavailable in this browser.',
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    return { stream };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        errorReason: 'permission_denied',
        message: 'Camera permission denied. Allow webcam access in your browser or use fingerprint/DNA fallback.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        errorReason: 'no_device',
        message: 'No webcam device detected on this computer.',
      };
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        errorReason: 'camera_busy',
        message: 'Webcam is busy in another application. Close other camera apps and retry.',
      };
    }
    return {
      errorReason: 'unsupported',
      message: 'Unable to open webcam stream. Emergency care continues uninterrupted.',
    };
  }
}

export async function attachStreamToVideo(
  videoEl: HTMLVideoElement,
  stream: MediaStream,
): Promise<void> {
  videoEl.srcObject = stream;
  videoEl.playsInline = true;
  videoEl.muted = true;

  if (videoEl.readyState < 1) {
    await new Promise<void>((resolve) => {
      const onLoaded = () => {
        videoEl.removeEventListener('loadedmetadata', onLoaded);
        resolve();
      };
      videoEl.addEventListener('loadedmetadata', onLoaded, { once: true });
    });
  }

  await videoEl.play();
}

export function stopCameraStream(stream: MediaStream | null | undefined, videoEl?: HTMLVideoElement | null): void {
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
  }
  if (videoEl) {
    videoEl.srcObject = null;
  }
}

export function captureJpegFrameFromVideo(videoEl: HTMLVideoElement): string {
  const width = videoEl.videoWidth || 640;
  const height = videoEl.videoHeight || 480;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas 2D context for frame capture.');
  }

  ctx.drawImage(videoEl, 0, 0, width, height);

  for (const quality of [0.85, 0.72, 0.6, 0.48]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const rawBase64 = dataUrl.split(',')[1] ?? '';
    const approxBytes = Math.floor((rawBase64.length * 3) / 4);
    if (approxBytes > 0 && approxBytes <= MAX_FRAME_BASE64_BYTES) {
      return rawBase64;
    }
  }

  throw new Error('Captured JPEG frame exceeded 300 KB size limit.');
}

export async function captureThreeFaceFrames(
  videoEl: HTMLVideoElement,
  intervalMs = 400,
): Promise<string[]> {
  const frames: string[] = [];
  for (let i = 0; i < 3; i++) {
    frames.push(captureJpegFrameFromVideo(videoEl));
    if (i < 2) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
  return frames;
}
