import { v2 as cloudinary } from 'cloudinary';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure .env is loaded before reading Cloudinary variables
dotenv.config({ path: path.join(__dirname, '../.env') });

const cleanEnvValue = (value) => {
    if (!value) return '';
    return value.toString().trim().replace(/^['"]|['"]$/g, '');
};

const cloudName = cleanEnvValue(process.env.CLOUDINARY_CLOUD_NAME);
const apiKey = cleanEnvValue(process.env.CLOUDINARY_API_KEY);
const apiSecret = cleanEnvValue(process.env.CLOUDINARY_API_SECRET);

export const isCloudinaryConfigured = () => {
    return Boolean(cloudName && apiKey && apiSecret);
};

if (isCloudinaryConfigured()) {
    cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
        secure: true
    });
    console.log('✅ Cloudinary configured successfully');
} else {
    console.warn('⚠️ Cloudinary credentials missing in .env - using local fallback storage');
}

export default cloudinary;
