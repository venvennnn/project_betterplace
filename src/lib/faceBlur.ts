export interface FaceBlurResult {
  ok: boolean;
  blob?: Blob;
  facesBlurred?: number;
  reason?: string;
}

interface DetectedFace {
  boundingBox: { x: number; y: number; width: number; height: number };
}

interface FaceDetectorCtor {
  new (options?: { fastMode?: boolean; maxDetectedFaces?: number }): {
    detect: (source: CanvasImageSource) => Promise<DetectedFace[]>;
  };
}

export function blurFacesInBrowser(file: File): Promise<FaceBlurResult> {
  return preparePhoto(file, true);
}

export function resizePhotoForAnalysis(file: File): Promise<FaceBlurResult> {
  return preparePhoto(file, false);
}

async function preparePhoto(file: File, blurFaces: boolean): Promise<FaceBlurResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { ok: false, reason: "Face blurring requires a browser environment." };
  }

  const Detector = (window as unknown as { FaceDetector?: FaceDetectorCtor })
    .FaceDetector;
  if (blurFaces && !Detector) {
    return {
      ok: false,
      reason:
        "Automatic face blurring is not supported in this browser. Photo stays on your device.",
    };
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = objectUrl!;
    });

    const canvas = document.createElement("canvas");
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const scale = Math.min(1, 1600 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { ok: false, reason: "Canvas rendering unavailable." };
    }

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const faces = blurFaces && Detector
      ? await new Detector({ fastMode: true, maxDetectedFaces: 20 }).detect(canvas)
      : [];

    for (const face of faces) {
      const { x, y, width, height } = face.boundingBox;
      const padX = width * 0.15;
      const padY = height * 0.15;
      const rx = Math.max(0, x - padX);
      const ry = Math.max(0, y - padY);
      const rw = Math.min(canvas.width - rx, width + padX * 2);
      const rh = Math.min(canvas.height - ry, height + padY * 2);

      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.filter = "blur(24px)";
      ctx.drawImage(canvas, 0, 0);
      ctx.restore();
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85)
    );
    if (!blob) {
      return { ok: false, reason: "Failed to encode blurred image." };
    }

    return { ok: true, blob, facesBlurred: faces.length };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error && err.message === "Could not decode image"
        ? "Could not open this photo. Try a JPEG, PNG or WebP image."
        : "Could not prepare the photo.",
    };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
