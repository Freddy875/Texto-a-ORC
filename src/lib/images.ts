export function generateSafeId(prefix = 'id'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  const time = Date.now().toString(36);
  const randBytes = new Uint8Array(6);
  crypto.getRandomValues(randBytes);
  const rand = Array.from(randBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${cleanPrefix}_${time}_${rand}`;
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer el archivo.'));
      }
    };
    reader.onerror = () => reject(new Error('Error leyendo la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

export function compressReceiptToDataUrl(file: File, maxDimension = 960): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo procesar el comprobante.'));
        return;
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      let quality = 0.78;
      let dataUrl = canvas.toDataURL('image/jpeg', quality);
      while (dataUrl.length > 350000 && quality > 0.35) {
        quality -= 0.1;
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }

      if (dataUrl.length > 395000) {
        const shrinkCanvas = document.createElement('canvas');
        shrinkCanvas.width = Math.max(1, Math.round(targetW * 0.68));
        shrinkCanvas.height = Math.max(1, Math.round(targetH * 0.68));
        const sCtx = shrinkCanvas.getContext('2d');
        if (!sCtx) {
          reject(new Error('No se pudo reducir el comprobante.'));
          return;
        }
        sCtx.fillStyle = '#ffffff';
        sCtx.fillRect(0, 0, shrinkCanvas.width, shrinkCanvas.height);
        sCtx.drawImage(canvas, 0, 0, shrinkCanvas.width, shrinkCanvas.height);
        dataUrl = shrinkCanvas.toDataURL('image/jpeg', 0.65);
      }

      resolve(dataUrl);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('El archivo seleccionado no es una imagen válida.'));
    };

    img.src = objectUrl;
  });
}

export function downloadTextFile(fileName: string, content: string): void {
  const safeBase = fileName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeBase || 'texto_extraido'}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
