import multer from 'multer';
import path from 'path';
import fs from 'fs';

// Ensure temp upload directory exists
const uploadDir = 'uploads/projects';
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname).toLowerCase());
    }
});

export const CODE_EXTENSIONS = [
    '.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.cpp', '.c', '.cs',
    '.php', '.rb', '.go', '.rs', '.kt', '.swift', '.html', '.css',
    '.sql', '.sh', '.json', '.xml', '.yaml', '.yml', '.md', '.txt'
];

export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
export const PDF_EXTENSIONS = ['.pdf'];
export const ALLOWED_EXTENSIONS = [...CODE_EXTENSIONS, ...IMAGE_EXTENSIONS, ...PDF_EXTENSIONS];

export const getInputTypeForFile = (originalname, mimeType = '') => {
    const ext = path.extname(originalname || '').toLowerCase();
    const lowerMime = (mimeType || '').toLowerCase();
    if (IMAGE_EXTENSIONS.includes(ext) || lowerMime.startsWith('image/')) {
        return 'image';
    }
    if (PDF_EXTENSIONS.includes(ext) || lowerMime === 'application/pdf') {
        return 'pdf';
    }
    return 'text';
};

const fileFilter = (req, file, cb) => {
    const fileExtension = path.extname(file.originalname || '').toLowerCase();

    if (ALLOWED_EXTENSIONS.includes(fileExtension)) {
        cb(null, true);
    } else {
        cb(new Error(`File type ${fileExtension || '(unknown)'} is not supported. Supported: code/txt files, images (png, jpg, jpeg, webp, gif), and PDF.`), false);
    }
};

export const uploadFiles = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: {
        fileSize: 15 * 1024 * 1024, // 15MB per file
        files: 20 // Maximum 20 files
    }
}).array('files', 20);

export const uploadSingleSource = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: {
        fileSize: 15 * 1024 * 1024, // 15MB max
        files: 1
    }
}).single('file');

export const handleUploadError = (error, req, res, next) => {
    if (!error) return next();

    if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ message: 'File size too large. Maximum 15MB per file.' });
        }
        if (error.code === 'LIMIT_FILE_COUNT') {
            return res.status(400).json({ message: 'Too many files. Maximum 20 files allowed.' });
        }
        if (error.code === 'LIMIT_UNEXPECTED_FILE') {
            return res.status(400).json({ message: 'Unexpected field name for file upload.' });
        }
    }

    if (error.message && error.message.includes('File type')) {
        return res.status(400).json({ message: error.message });
    }

    return res.status(500).json({ message: 'File upload error', error: error.message });
};
