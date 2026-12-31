// Literata (SIL Open Font License) is embedded in PDFs so Latin, Greek and Cyrillic text survive.
// The files are fetched only when a PDF is made.
import regular from '@expo-google-fonts/literata/400Regular/Literata_400Regular.ttf?url';
import italic from '@expo-google-fonts/literata/400Regular_Italic/Literata_400Regular_Italic.ttf?url';
import bold from '@expo-google-fonts/literata/700Bold/Literata_700Bold.ttf?url';
import bolditalic from '@expo-google-fonts/literata/700Bold_Italic/Literata_700Bold_Italic.ttf?url';
import type { FontStyle } from './layout';

/** Each style as base64 TrueType data. */
export type FontSet = Record<FontStyle, string>;

async function base64(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The PDF font could not be loaded.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function loadFonts(): Promise<FontSet> {
  const [a, b, c, d] = await Promise.all([regular, italic, bold, bolditalic].map(base64));
  return { normal: a!, italic: b!, bold: c!, bolditalic: d! };
}
