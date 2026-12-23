import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import cloudinary, { isCloudinaryConfigured } from '../config/cloudinary.js';

const FOLDER_ROOT = 'ai-cod-doc-gen';

class CloudinaryService {
    isConfigured() {
        return isCloudinaryConfigured();
    }

    getStatus() {
        return {
            configured: this.isConfigured(),
            cloudName: this.isConfigured()
                ? (process.env.CLOUDINARY_CLOUD_NAME || '').trim().replace(/^['"]|['"]$/g, '')
                : null,
            folderRoot: FOLDER_ROOT
        };
    }

    computeContentHash(input) {
        const hash = crypto.createHash('sha256');
        if (Buffer.isBuffer(input)) {
            hash.update(input);
        } else {
            hash.update(String(input || '').trim());
        }
        return hash.digest('hex');
    }

    sanitizePublicIdPart(name) {
        const base = String(name || 'file')
            .replace(/\.[^/.]+$/, '') // remove extension
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .replace(/_+/g, '_')
            .replace(/^_|_$/g, '')
            .toLowerCase();
        return (base || 'file').slice(0, 60);
    }

    getResourceTypeForMime(mimeType, fileName = '') {
        const lowerMime = (mimeType || '').toLowerCase();
        const ext = path.extname(fileName || '').toLowerCase();
        if (
            lowerMime.startsWith('image/') ||
            ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)
        ) {
            return 'image';
        }
        return 'raw';
    }

    uploadBuffer(buffer, options = {}) {
        return new Promise((resolve, reject) => {
            if (!this.isConfigured()) {
                return resolve(null);
            }

            const uploadOptions = {
                folder: options.folder || `${FOLDER_ROOT}/misc`,
                resource_type: options.resourceType || 'raw',
                public_id: options.publicId,
                overwrite: options.overwrite !== undefined ? options.overwrite : true,
                use_filename: options.useFilename || false,
                unique_filename: options.uniqueFilename !== undefined ? options.uniqueFilename : false
            };

            if (options.format && uploadOptions.resource_type === 'image') {
                uploadOptions.format = options.format;
            }

            const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
                if (error) {
                    return reject(error);
                }
                resolve({
                    url: result.secure_url || result.url,
                    publicId: result.public_id,
                    resourceType: result.resource_type || uploadOptions.resource_type,
                    bytes: result.bytes,
                    format: result.format || null
                });
            });

            stream.end(buffer);
        });
    }

    async uploadFile(filePath, options = {}) {
        if (!this.isConfigured()) {
            return null;
        }
        const buffer = fs.readFileSync(filePath);
        return this.uploadBuffer(buffer, options);
    }

    async uploadPDFBuffer(pdfBuffer, fileName, userId) {
        if (!this.isConfigured()) {
            return null;
        }
        try {
            const safeName = this.sanitizePublicIdPart(fileName);
            const publicId = `${safeName}_${Date.now()}.pdf`;
            return await this.uploadBuffer(pdfBuffer, {
                folder: `${FOLDER_ROOT}/docs/${userId || 'guest'}`,
                resourceType: 'raw',
                publicId,
                overwrite: false
            });
        } catch (error) {
            console.error('❌ Cloudinary PDF upload failed:', error.message);
            return null;
        }
    }

    async uploadSourceBuffer(buffer, originalName, mimeType, userId) {
        if (!this.isConfigured()) {
            return null;
        }
        try {
            const resourceType = this.getResourceTypeForMime(mimeType, originalName);
            const safeName = this.sanitizePublicIdPart(originalName);
            const ext = path.extname(originalName || '').toLowerCase();
            const publicId = resourceType === 'raw'
                ? `${safeName}_${Date.now()}${ext || '.txt'}`
                : `${safeName}_${Date.now()}`;

            return await this.uploadBuffer(buffer, {
                folder: `${FOLDER_ROOT}/sources/${userId || 'guest'}`,
                resourceType,
                publicId,
                overwrite: false
            });
        } catch (error) {
            console.error('❌ Cloudinary source upload failed:', error.message);
            return null;
        }
    }

    async uploadHistorySnapshot(snapshotData, userId, identifier) {
        if (!this.isConfigured()) {
            return null;
        }
        try {
            const jsonBuffer = Buffer.from(JSON.stringify(snapshotData, null, 2), 'utf8');
            const safeId = this.sanitizePublicIdPart(identifier || Date.now().toString());
            const publicId = `history_${safeId}_${Date.now()}.json`;

            return await this.uploadBuffer(jsonBuffer, {
                folder: `${FOLDER_ROOT}/history/${userId || 'guest'}`,
                resourceType: 'raw',
                publicId,
                overwrite: true
            });
        } catch (error) {
            console.error('❌ Cloudinary history snapshot upload failed:', error.message);
            return null;
        }
    }

    async uploadUMLImageFromUrl(plantUmlUrl, title, userId) {
        if (!this.isConfigured()) {
            return null;
        }
        try {
            const response = await axios.get(plantUmlUrl, {
                responseType: 'arraybuffer',
                timeout: 15000
            });
            const buffer = Buffer.from(response.data);
            const safeName = this.sanitizePublicIdPart(title || 'uml');
            return await this.uploadBuffer(buffer, {
                folder: `${FOLDER_ROOT}/uml/${userId || 'guest'}`,
                resourceType: 'image',
                publicId: `${safeName}_${Date.now()}`,
                format: 'png'
            });
        } catch (error) {
            console.warn('⚠️ Cloudinary UML image upload skipped:', error.message);
            return null;
        }
    }

    getSignedDownloadUrl(publicId, resourceType = 'raw', expiresInSeconds = 3600) {
        if (!this.isConfigured() || !publicId) {
            return null;
        }
        try {
            return cloudinary.utils.private_download_url(publicId, '', {
                resource_type: resourceType || 'raw',
                type: 'upload',
                expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds
            });
        } catch (error) {
            console.warn(`⚠️ Failed to sign Cloudinary download URL (${publicId}):`, error.message);
            return null;
        }
    }

    async fetchAssetBuffer(publicId, resourceType = 'raw', fallbackUrl = null) {
        // For raw PDFs (or when public URL returns 401/403 on Cloudinary free tier), use signed download URL
        if (publicId && this.isConfigured()) {
            const signedUrl = this.getSignedDownloadUrl(publicId, resourceType);
            if (signedUrl) {
                try {
                    return await this.fetchBufferFromUrl(signedUrl);
                } catch (signedErr) {
                    console.warn(`⚠️ Signed Cloudinary fetch failed (${publicId}):`, signedErr.message);
                }
            }
        }
        if (fallbackUrl) {
            return this.fetchBufferFromUrl(fallbackUrl);
        }
        throw new Error('Asset could not be fetched from Cloudinary');
    }

    async fetchBufferFromUrl(url) {
        const response = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 20000
        });
        return Buffer.from(response.data);
    }

    async fetchJsonFromUrl(url) {
        const response = await axios.get(url, {
            timeout: 15000
        });
        return response.data;
    }

    async deleteAsset(publicId, resourceType = 'raw') {
        if (!this.isConfigured() || !publicId) {
            return null;
        }
        try {
            const result = await cloudinary.uploader.destroy(publicId, {
                resource_type: resourceType || 'raw'
            });
            return result;
        } catch (error) {
            console.warn(`⚠️ Failed to delete Cloudinary asset (${publicId}):`, error.message);
            return null;
        }
    }

    cleanupLocalFile(filePath) {
        if (!filePath) return;
        try {
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        } catch (error) {
            console.warn(`⚠️ Failed to remove temp file (${filePath}):`, error.message);
        }
    }
}

export default new CloudinaryService();
