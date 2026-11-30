/** Reduce la foto del recibo antes de guardarla: máximo 1280 px y JPEG, para que suba rápido con mala señal. */
export async function comprimirImagen(archivo: File, maxLado = 1280, calidad = 0.72): Promise<Blob> {
  const bmp = await createImageBitmap(archivo)
  const escala = Math.min(1, maxLado / Math.max(bmp.width, bmp.height))
  const ancho = Math.round(bmp.width * escala)
  const alto = Math.round(bmp.height * escala)
  const lienzo = document.createElement('canvas')
  lienzo.width = ancho
  lienzo.height = alto
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('No se pudo procesar la foto')
  ctx.drawImage(bmp, 0, 0, ancho, alto)
  bmp.close()
  return await new Promise<Blob>((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo procesar la foto'))), 'image/jpeg', calidad))
}
