/**
 * Client-Side Multimodal Image Compression for ApnaNil AI (up to 15 images)
 * Resizes max edge to 1280px and compresses via HTML5 Canvas (~120-200 KB/image)
 * so sending 10-15 images stays well under Vercel's 4.5 MB API payload cap.
 */

export const MAX_CHAT_IMAGES = 15;

export async function compressChatImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Unable to read image file.'));
    reader.onerror = () => reject(new Error('Image read error.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image format.'));
    el.src = dataUrl;
  });

  const maxEdge = 1280;
  let width = img.width || 800;
  let height = img.height || 600;
  if (width > maxEdge || height > maxEdge) {
    if (width >= height) {
      height = Math.round((height * maxEdge) / width);
      width = maxEdge;
    } else {
      width = Math.round((width * maxEdge) / height);
      height = maxEdge;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  // Target <= 200 KB per image cleanly
  for (const fmt of ['image/webp', 'image/jpeg']) {
    for (const quality of [0.75, 0.62, 0.48]) {
      const encoded = canvas.toDataURL(fmt, quality);
      if (encoded.startsWith(`data:${fmt}`) && encoded.length < 240000) {
        return encoded;
      }
    }
  }

  return canvas.toDataURL('image/jpeg', 0.55);
}
