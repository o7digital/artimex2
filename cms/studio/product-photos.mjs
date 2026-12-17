import sharp from 'sharp';
import { InputError, stableId } from './commerce.mjs';

export const productPhotoFolder = stableId('catalog-product-photos');
export const productPhotoLimit = 8 * 1024 * 1024;
const supportedFormats = new Set(['jpeg', 'png', 'webp']);

export async function normalizeProductPhoto(file) {
  if (!file.size) throw new InputError('Selecciona una foto JPG, PNG o WebP.');
  if (file.size > productPhotoLimit) throw new InputError('La foto no puede superar 8 MB.', 413);
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 52000000 });
    const metadata = await image.metadata();
    if (!supportedFormats.has(metadata.format) || (metadata.pages ?? 1) !== 1) throw new Error('Unsupported photo');
    return await image.autoOrient().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toBuffer();
  } catch {
    throw new InputError('Selecciona una foto JPG, PNG o WebP válida.');
  }
}

const missingPhoto = () => new InputError('Foto no encontrada.', 404);

export function createProductPhotos({ api, fetchAsset, assetReader, catalogReader, origin }) {
  return {
    enabled: Boolean(assetReader),

    publicUrl(id) {
      return new URL(`/catalog/photos/${id}`, origin).href;
    },

    async upload(file, token) {
      if (!assetReader) throw new InputError('El almacenamiento de fotos no está configurado.', 503);
      const image = await normalizeProductPhoto(file);
      const form = new FormData();
      form.set('folder', productPhotoFolder);
      form.set('file', new Blob([image], { type: 'image/webp' }), 'product-photo.webp');
      const { data } = await api('/files?fields=id', token, 'POST', form);
      return data.id;
    },

    async serve(req, res, id, staffToken) {
      const reader = staffToken || assetReader;
      if (!reader || (!staffToken && !catalogReader)) throw missingPhoto();
      if (!staffToken) {
        const params = new URLSearchParams({
          'filter[image_file][_eq]': id,
          'filter[status][_eq]': 'published',
          fields: 'id',
          limit: '1',
        });
        const { data } = await api(`/items/commerce_products?${params}`, catalogReader);
        if (!data.length) throw missingPhoto();
      }
      let file;
      try { ({ data: file } = await api(`/files/${id}?fields=folder,type,filesize`, reader)); } catch (error) {
        if ([403, 404].includes(error.status)) throw missingPhoto();
        throw error;
      }
      if (!file || file.folder !== productPhotoFolder || file.type !== 'image/webp' || !(Number(file.filesize) > 0 && Number(file.filesize) <= productPhotoLimit)) {
        throw missingPhoto();
      }
      const headers = {
        'Content-Type': 'image/webp',
        'Cache-Control': staffToken ? 'private, no-store' : 'public, max-age=120',
      };
      if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end(); }
      const response = await fetchAsset(id, reader);
      if (!response.ok) throw missingPhoto();
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length !== Number(file.filesize)) throw missingPhoto();
      res.writeHead(200, { ...headers, 'Content-Length': bytes.length });
      res.end(bytes);
    },
  };
}
