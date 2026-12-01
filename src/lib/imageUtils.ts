export interface ImageCompressOptions {
  maxDimension?: number;
  maxChars?: number;
  initialQuality?: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read image file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid or unsupported image format.'));
    img.src = src;
  });
}

export async function compressDataUrl(
  srcDataUrl: string,
  options: ImageCompressOptions = {}
): Promise<string> {
  const maxDimension = options.maxDimension ?? 1280;
  const maxChars = options.maxChars ?? 260000;
  let quality = options.initialQuality ?? 0.78;

  const img = await loadImageElement(srcDataUrl);
  const srcWidth = img.naturalWidth || img.width || 1;
  const srcHeight = img.naturalHeight || img.height || 1;

  let scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  let width = Math.max(1, Math.round(srcWidth * scale));
  let height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas image processing is unavailable in this browser.');

  let output = '';
  for (let attempt = 0; attempt < 6; attempt++) {
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    output = canvas.toDataURL('image/jpeg', quality);
    if (output.length <= maxChars) {
      return output;
    }
    if (quality > 0.45) {
      quality = Math.max(0.4, quality - 0.12);
    } else {
      scale = 0.75;
      width = Math.max(240, Math.round(width * scale));
      height = Math.max(180, Math.round(height * scale));
    }
  }

  if (output.length > maxChars) {
    throw new Error('Image is still too large after compression. Please choose a smaller photo.');
  }
  return output;
}

export async function compressImageFile(
  file: File,
  options: ImageCompressOptions = {}
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`"${file.name}" is not a supported image file.`);
  }
  const raw = await readFileAsDataUrl(file);
  return compressDataUrl(raw, options);
}

export async function createThumbnailDataUrl(srcDataUrl: string): Promise<string> {
  return compressDataUrl(srcDataUrl, {
    maxDimension: 480,
    maxChars: 95000,
    initialQuality: 0.68,
  });
}
