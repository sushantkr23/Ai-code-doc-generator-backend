import express from 'express';
import {
    generateDocumentation,
    getUserDocumentations,
    getDocumentationById,
    downloadDocumentation,
    downloadSourceFile,
    deleteDocumentation,
    regenerateDocumentation,
    generateFromCode,
    generateFromFile,
    generatePDFFromCode,
    getCloudinaryStatus
} from '../controllers/documentation.controller.js';
import { authenticateToken, optionalAuth } from '../middlewares/auth.middleware.js';
import { uploadSingleSource, handleUploadError } from '../middlewares/upload.middleware.js';
import { createRateLimiter } from '../middlewares/security.middleware.js';

const documentationRouter = express.Router();

const aiGenLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 30,
    keyPrefix: 'ai-doc',
    message: 'Generation rate limit reached. Please wait a moment before generating again.'
});

// Public routes (optional auth saves to user's Cloudinary history when logged in)
documentationRouter.get('/cloudinary-status', getCloudinaryStatus);
documentationRouter.post('/generate-from-code', aiGenLimiter, optionalAuth, generateFromCode);
documentationRouter.post('/generate-from-file', aiGenLimiter, optionalAuth, uploadSingleSource, handleUploadError, generateFromFile);
documentationRouter.post('/generate-pdf', optionalAuth, generatePDFFromCode);

// Protected routes (login required)
documentationRouter.post('/generate/:projectId', authenticateToken, aiGenLimiter, generateDocumentation);
documentationRouter.get('/', authenticateToken, getUserDocumentations);
documentationRouter.get('/:docId', authenticateToken, getDocumentationById);
documentationRouter.get('/:docId/download', authenticateToken, downloadDocumentation);
documentationRouter.get('/:docId/source', authenticateToken, downloadSourceFile);
documentationRouter.delete('/:docId', authenticateToken, deleteDocumentation);
documentationRouter.post('/:docId/regenerate', authenticateToken, regenerateDocumentation);

export default documentationRouter;
