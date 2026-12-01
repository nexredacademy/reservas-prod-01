export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 1400,
  quality = 0.84,
  preferWebp = false
): Promise<string> {
  const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Formato no compatible. Usa imágenes PNG, JPG o WEBP.');
  }

  if (file.size > 12 * 1024 * 1024) {
    throw new Error('La imagen supera el límite permitido de 12 MB.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo no contiene una imagen válida.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen en el navegador.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        let dataUrl = canvas.toDataURL(outputType, quality);
        if (preferWebp && outputType === 'image/png') { const w = canvas.toDataURL('image/webp', quality); if (w.startsWith('data:image/webp')) dataUrl = w; }

        if (dataUrl.length > 3_000_000) {
          const fallbackJpeg = canvas.toDataURL('image/jpeg', 0.72);
          resolve(fallbackJpeg);
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function formatCurrency(cents: number, currency = 'BOB'): string {
  return new Intl.NumberFormat('es-BO', { style: 'currency', currency }).format(cents / 100);
}

export const DAY_LABELS: { key: string; short: string; full: string }[] = [
  { key: '1', short: 'Lun', full: 'Lunes' },
  { key: '2', short: 'Mar', full: 'Martes' },
  { key: '3', short: 'Mié', full: 'Miércoles' },
  { key: '4', short: 'Jue', full: 'Jueves' },
  { key: '5', short: 'Vie', full: 'Viernes' },
  { key: '6', short: 'Sáb', full: 'Sábado' },
  { key: '0', short: 'Dom', full: 'Domingo' },
];
