/** On-device card OCR (ARCHITECTURE §6.1, B8.9 choice): expo-camera takes a small
 * still, ML Kit Text Recognition v2 (unbundled Google Play services model through
 * `expo-text-extractor`, ~0 MB in the APK) reads it, and the file is deleted at
 * once. No image or text leaves the phone; nothing is logged. Web: not supported. */
import { Platform } from 'react-native';
import { File } from 'expo-file-system';

type Extractor = { isSupported: boolean; extractTextFromImage: (uri: string) => Promise<string[]> };
let ext: Extractor | null = null;
try {
  // native module; absent on web / in tests
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ext = Platform.OS === 'android' || Platform.OS === 'ios' ? (require('expo-text-extractor') as Extractor) : null;
} catch { ext = null; }

export const ocrSupported = !!ext?.isSupported;

export type CameraLike = { takePictureAsync: (o: Record<string, unknown>) => Promise<{ uri: string } | undefined> };

/** One frame → OCR lines. The still is deleted whatever happens. */
export async function readFrame(cam: CameraLike): Promise<string[]> {
  if (!ext) return [];
  const pic = await cam.takePictureAsync({ quality: 0.5, skipProcessing: true, shutterSound: false, exif: false, base64: false });
  if (!pic?.uri) return [];
  try {
    const blocks = await ext.extractTextFromImage(pic.uri.replace(/^file:\/\//, ''));
    return blocks.flatMap((b) => b.split('\n'));
  } finally {
    try { new File(pic.uri).delete(); } catch { /* already gone */ }
  }
}
