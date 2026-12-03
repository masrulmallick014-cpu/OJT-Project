// Pick a profile photo, crop it to a square and shrink it to 320x320.
// 320x320 is plenty for a profile photo. As a JPEG it's only ~30 KB,
// so it uploads fast and many of them load quickly in the feed.
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export const AVATAR_SIZE = 320;

// source: 'library' or 'camera'. Returns null if the user cancels.
export async function pickProfilePhoto(source = 'library') {
  const options = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 };

  let result;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera permission was denied. You can allow it in your phone settings.');
    result = await ImagePicker.launchCameraAsync({ ...options, cameraType: ImagePicker.CameraType.front });
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) throw new Error('Photo access was denied. You can allow it in your phone settings.');
    result = await ImagePicker.launchImageLibraryAsync(options);
  }
  if (result.canceled || !result.assets?.length) return null;

  const picked = result.assets[0];
  const width = picked.width || AVATAR_SIZE;
  const height = picked.height || AVATAR_SIZE;

  // the web has no crop screen, so cut the middle square ourselves
  const side = Math.min(width, height);
  const context = ImageManipulator.manipulate(picked.uri);
  if (width !== height) {
    context.crop({ originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side });
  }
  context.resize({ width: AVATAR_SIZE, height: AVATAR_SIZE });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.75, format: SaveFormat.JPEG, base64: true });

  if (!saved.base64) throw new Error('Could not read the photo. Please try another one.');
  return {
    uri: saved.uri,
    base64: saved.base64,
    mimeType: 'image/jpeg',
    dataUri: `data:image/jpeg;base64,${saved.base64}`,
  };
}
