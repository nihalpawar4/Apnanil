export interface CuratedAvatarOption {
  id: string;
  label: string;
  url: string;
  subtitle: string;
}

export const CURATED_AVATARS: CuratedAvatarOption[] = [
  {
    id: 'monogram-an',
    label: 'ApnaNil Crest',
    url: 'monogram:AN',
    subtitle: 'Peak & Star Mark',
  },
  {
    id: 'notion-mentor',
    label: 'Aarav',
    url: 'https://api.dicebear.com/9.x/notionists/svg?seed=AaravIITM&backgroundColor=ececfd',
    subtitle: 'Notionist Mentor',
  },
  {
    id: 'notion-strategist',
    label: 'Riya',
    url: 'https://api.dicebear.com/9.x/notionists/svg?seed=RiyaGate27&backgroundColor=fcecf4',
    subtitle: 'AIR 10 Strategist',
  },
  {
    id: 'micah-systems',
    label: 'Kabir',
    url: 'https://api.dicebear.com/9.x/micah/svg?seed=KabirOS&backgroundColor=ebf4ff',
    subtitle: 'Systems Architect',
  },
  {
    id: 'lorelei-logic',
    label: 'Meera',
    url: 'https://api.dicebear.com/9.x/lorelei/svg?seed=MeeraTOC&backgroundColor=fcecf4',
    subtitle: 'TOC & Compilers',
  },
  {
    id: 'micah-algo',
    label: 'Dev',
    url: 'https://api.dicebear.com/9.x/micah/svg?seed=DevAlgo&backgroundColor=ececfd',
    subtitle: 'Algorithms Coach',
  },
  {
    id: 'shapes-prism',
    label: 'Prism',
    url: 'https://api.dicebear.com/9.x/shapes/svg?seed=ApnaNilPrism&backgroundColor=ebf4ff',
    subtitle: 'Geometric Focus',
  },
  {
    id: 'monogram-iitm',
    label: 'IITM 27',
    url: 'monogram:IITM',
    subtitle: 'Pitch-Black Badge',
  },
];

/**
 * Center-crops any uploaded image file to 256x256 and compresses to WebP/JPEG (< 60 KB)
 * so it saves cleanly to Firestore profile without Storage CORS issues.
 */
export async function compressAvatarImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Failed to read image'));
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file'));
    el.src = dataUrl;
  });

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const minSide = Math.min(img.width, img.height);
  const sx = (img.width - minSide) / 2;
  const sy = (img.height - minSide) / 2;
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

  const formats = ['image/webp', 'image/jpeg'];
  for (const fmt of formats) {
    for (const quality of [0.82, 0.68, 0.52, 0.38]) {
      const encoded = canvas.toDataURL(fmt, quality);
      if (encoded.startsWith(`data:${fmt}`) && encoded.length < 60000) {
        return encoded;
      }
    }
  }

  return canvas.toDataURL('image/jpeg', 0.45);
}
