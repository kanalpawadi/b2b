/** Whether a photo can fill a frame by losing at most a tenth of itself (a twentieth at each side). Both are width / height. */
export function fillsFrame(photo: number, frame: number): boolean {
  const kept = Math.min(photo / frame, frame / photo);
  return !(kept < 0.9); // shape not known yet: just fill
}
