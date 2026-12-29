// The CLI has no Canvas. Decode only WebP pages that passed the shared header,
// dimension and allocation checks, then let the app inspect the RGBA pixels.
export async function decodePetClipPage(bytes) {
  const { PhotonImage } = await import('@silvia-odwyer/photon-node');
  const image = PhotonImage.new_from_byteslice(bytes);
  try {
    return { width: image.get_width(), height: image.get_height(), rgba: image.get_raw_pixels() };
  } finally {
    image.free();
  }
}
