/**
 * Apple's artwork (albums, songs, podcasts) is square: ".../600x600bb.jpg". Covers are shaped like
 * posters, so square art is shown whole on a blurred copy of itself instead of being cut to fit.
 */
export function isSquareArt(src: string | null): boolean {
  const match = src?.match(/\/(\d+)x(\d+)[a-z]*\.(?:jpe?g|png|webp)$/i);
  return match ? match[1] === match[2] : false;
}
