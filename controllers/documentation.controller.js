import documentationService from '../services/documentation.service.js';
import chatHistoryService from '../services/chat-history.service.js';
import pdfGeneratorService from '../services/pdf-generator.service.js';
import cloudinaryService from '../services/cloudinary.service.js';
import geminiService from '../services/gemini.service.js';
import { sanitizeFileNameForHeader } from '../middlewares/security.middleware.js';
import fs from 'fs';

export const getCloudinaryStatus = async (req, res) => {
    res.status(200).json(cloudinaryService.getStatus());
};

export const generateDocumentation = async (req, res) => {
    try {
        const { projectId } = req.params;
        const { format = 'pdf' } = req.body;

        const documentation = await documentationService.generateDocumentation(
            projectId,
            req.user._id,
            format
        );

        res.status(201).json({
            message: 'Documentation generated successfully',
            documentation
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getUserDocumentations = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;

        const result = await documentationService.getUserDocumentations(req.user._id, page, limit);
        res.status(200).json(result);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getDocumentationById = async (req, res) => {
    try {
        const { docId } = req.params;
        const documentation = await documentationService.getDocumentationById(docId, req.user._id);
        res.status(200).json(documentation);
    } catch (error) {
        res.status(404).json({ message: error.message });
    }
};

export const downloadDocumentation = async (req, res) => {
    try {
        const { docId } = req.params;
        console.log('Download request for docId:', docId);

        const result = await documentationService.downloadDocumentation(docId, req.user._id);
        const safeFileName = sanitizeFileNameForHeader(result.fileName || 'documentation.pdf');

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
        res.setHeader('Cache-Control', 'no-cache');

        if (result.buffer) {
            res.setHeader('Content-Length', result.buffer.length);
            return res.status(200).send(result.buffer);
        }

        if (result.filePath && fs.existsSync(result.filePath)) {
            const fileStats = fs.statSync(result.filePath);
            res.setHeader('Content-Length', fileStats.size);
            const fileStream = fs.createReadStream(result.filePath);
            fileStream.on('error', (streamError) => {
                console.error('File stream error:', streamError);
                if (!res.headersSent) {
                    res.status(500).json({ message: 'Error reading PDF file' });
                }
            });
            return fileStream.pipe(res);
        }

        return res.status(404).json({ message: 'PDF file could not be loaded' });
    } catch (error) {
        console.error('Download error:', error);
        if (!res.headersSent) {
            res.status(500).json({ message: error.message || 'Download failed' });
        }
    }
};

export const downloadSourceFile = async (req, res) => {
    try {
        const { docId } = req.params;
        const result = await documentationService.downloadSourceFile(docId, req.user._id);
        const safeName = sanitizeFileNameForHeader(result.fileName, 'source-file');
        res.setHeader('Content-Type', result.contentType);
        res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
        res.setHeader('Content-Length', result.buffer.length);
        return res.status(200).send(result.buffer);
    } catch (error) {
        res.status(404).json({ message: error.message || 'Source file not found' });
    }
};

export const deleteDocumentation = async (req, res) => {
    try {
        const { docId } = req.params;
        await documentationService.deleteDocumentation(docId, req.user._id);
        res.status(200).json({ message: 'Documentation deleted successfully' });
    } catch (error) {
        res.status(404).json({ message: error.message });
    }
};

export const regenerateDocumentation = async (req, res) => {
    try {
        const { docId } = req.params;
        const { format = 'pdf' } = req.body;

        const existingDoc = await documentationService.getDocumentationById(docId, req.user._id);

        if (existingDoc.projectId && existingDoc.projectId._id) {
            const projectId = existingDoc.projectId._id;
            await documentationService.deleteDocumentation(docId, req.user._id);
            const newDocumentation = await documentationService.generateDocumentation(
                projectId,
                req.user._id,
                format
            );
            return res.status(200).json({
                message: 'Documentation regenerated successfully',
                documentation: newDocumentation
            });
        }

        if (existingDoc.sourceFilePublicId || existingDoc.sourceFileUrl) {
            const sourceBuffer = await cloudinaryService.fetchAssetBuffer(
                existingDoc.sourceFilePublicId,
                existingDoc.sourceFileResourceType || (existingDoc.inputType === 'image' ? 'image' : 'raw'),
                existingDoc.sourceFileUrl
            );
            const originalName = existingDoc.sourceFileName || existingDoc.title.replace(/ Documentation$/, '');
            const mimeType = existingDoc.sourceMimeType || (existingDoc.inputType === 'pdf' ? 'application/pdf' : 'image/png');
            const aiResult = await geminiService.generateDocumentationFromFile(
                sourceBuffer,
                mimeType,
                originalName,
                existingDoc.sourceLanguage || 'auto',
                req.body.docStyle || 'detailed'
            );
            const pdfMeta = await documentationService.createAndStorePDF(aiResult.documentation, originalName, req.user._id);
            existingDoc.content = aiResult.documentation;
            existingDoc.sourceCode = aiResult.extractedCode || existingDoc.sourceCode || '';
            existingDoc.sourceLanguage = aiResult.language || existingDoc.sourceLanguage;
            existingDoc.generationType = aiResult.generationType;
            existingDoc.pdfUrl = pdfMeta.pdfUrl;
            existingDoc.pdfPublicId = pdfMeta.pdfPublicId;
            existingDoc.pdfResourceType = pdfMeta.pdfResourceType;
            existingDoc.filePath = pdfMeta.filePath;
            await existingDoc.save();
            return res.status(200).json({
                message: 'Documentation regenerated successfully from source file',
                documentation: existingDoc
            });
        }

        if (existingDoc.sourceCode) {
            const { doc: newDocumentation } = await documentationService.generateFromCodeSnippet(
                existingDoc.sourceCode,
                existingDoc.sourceLanguage || 'other',
                existingDoc.sourceFileName || existingDoc.title.replace(/ Documentation$/, ''),
                req.user._id,
                { forceRegenerate: true, docStyle: req.body.docStyle || 'detailed' }
            );
            return res.status(200).json({
                message: 'Documentation regenerated successfully',
                documentation: newDocumentation
            });
        }

        return res.status(400).json({ message: 'Cannot regenerate documentation without source code or project' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const generateFromCode = async (req, res) => {
    try {
        const { code, language, fileName, forceRegenerate = false, docStyle = 'detailed' } = req.body;
        const allowedStyles = ['detailed', 'concise', 'beginner', 'api'];
        const safeStyle = allowedStyles.includes(docStyle) ? docStyle : 'detailed';

        if (!code || !language) {
            return res.status(400).json({ message: 'Code and language are required' });
        }

        if (code.length < 10) {
            return res.status(400).json({ message: 'Please provide at least 10 characters of code' });
        }

        if (code.length > 200000) {
            return res.status(400).json({ message: 'Code snippet is too large (max 200,000 characters)' });
        }

        const safeFileName = fileName || 'code-snippet';

        if (req.user && req.user._id) {
            const { doc: documentation, reusedFromHistory } = await documentationService.generateFromCodeSnippet(
                code,
                language,
                safeFileName,
                req.user._id,
                { forceRegenerate: Boolean(forceRegenerate), docStyle: safeStyle }
            );

            let chatItem = null;
            try {
                if (reusedFromHistory && documentation.contentHash) {
                    chatItem = await chatHistoryService.findReusableChat(req.user._id, documentation.contentHash);
                    if (chatItem) {
                        chatItem = await chatHistoryService.markReused(chatItem._id);
                    }
                }
                if (!chatItem) {
                    chatItem = await chatHistoryService.saveChat(req.user._id, {
                        code,
                        language,
                        fileName: safeFileName,
                        documentation: documentation.content,
                        generationType: documentation.generationType || 'ai',
                        inputType: 'text',
                        contentHash: documentation.contentHash,
                        sourceMimeType: documentation.sourceMimeType || 'text/plain',
                        sourceFileUrl: documentation.sourceFileUrl,
                        sourceFilePublicId: documentation.sourceFilePublicId,
                        sourceFileResourceType: documentation.sourceFileResourceType || 'raw',
                        pdfUrl: documentation.pdfUrl,
                        pdfPublicId: documentation.pdfPublicId,
                        pdfResourceType: documentation.pdfResourceType || 'raw',
                        documentationId: documentation._id
                    });
                }
            } catch (historyError) {
                console.warn('Failed to save/update chat history:', historyError.message);
            }

            return res.status(200).json({
                message: reusedFromHistory
                    ? 'Loaded from saved Cloudinary history (no regeneration needed)'
                    : 'Documentation generated and saved successfully',
                reusedFromHistory,
                documentation: {
                    id: documentation._id,
                    _id: documentation._id,
                    title: documentation.title,
                    content: documentation.content,
                    format: documentation.format,
                    inputType: documentation.inputType || 'text',
                    pdfUrl: documentation.pdfUrl || null,
                    sourceFileUrl: documentation.sourceFileUrl || null,
                    historySnapshotUrl: chatItem?.historySnapshotUrl || null,
                    chatHistoryId: chatItem?._id || null,
                    reuseCount: chatItem?.reuseCount || 0,
                    generationType: documentation.generationType || 'ai'
                }
            });
        }

        // Guest user - generate without saving
        const genResult = await geminiService.generateDocumentationWithMeta(code, language, safeFileName, safeStyle);

        res.status(200).json({
            message: 'Documentation generated successfully (login to save history to Cloudinary)',
            reusedFromHistory: false,
            documentation: {
                title: `${safeFileName} Documentation`,
                content: genResult.content,
                format: 'markdown',
                inputType: 'text',
                generationType: genResult.generationType
            }
        });
    } catch (error) {
        console.error('Code documentation error:', error);
        res.status(500).json({
            message: error.message || 'Failed to generate documentation'
        });
    }
};

export const generateFromFile = async (req, res) => {
    try {
        const file = req.file;
        if (!file) {
            return res.status(400).json({ message: 'Please upload a valid txt, code, image, or PDF file' });
        }

        const languageHint = req.body.language || 'auto';
        const allowedStyles = ['detailed', 'concise', 'beginner', 'api'];
        const docStyle = allowedStyles.includes(req.body.docStyle) ? req.body.docStyle : 'detailed';
        const forceRegenerate = req.body.forceRegenerate === 'true' || req.body.forceRegenerate === true;
        const userId = req.user?._id || null;

        const { doc: documentation, extractedCode, language, inputType, reusedFromHistory } =
            await documentationService.generateFromUploadedFile(file, languageHint, userId, { forceRegenerate, docStyle });

        let chatItem = null;
        if (userId && documentation._id) {
            try {
                if (reusedFromHistory && documentation.contentHash) {
                    chatItem = await chatHistoryService.findReusableChat(userId, documentation.contentHash);
                    if (chatItem) {
                        chatItem = await chatHistoryService.markReused(chatItem._id);
                    }
                }
                if (!chatItem) {
                    chatItem = await chatHistoryService.saveChat(userId, {
                        code: extractedCode || documentation.sourceCode || '',
                        language: language || documentation.sourceLanguage || inputType,
                        fileName: file.originalname,
                        documentation: documentation.content,
                        generationType: documentation.generationType || 'ai',
                        inputType: inputType || documentation.inputType || 'text',
                        contentHash: documentation.contentHash,
                        sourceMimeType: file.mimetype,
                        sourceFileUrl: documentation.sourceFileUrl,
                        sourceFilePublicId: documentation.sourceFilePublicId,
                        sourceFileResourceType: documentation.sourceFileResourceType || 'raw',
                        pdfUrl: documentation.pdfUrl,
                        pdfPublicId: documentation.pdfPublicId,
                        pdfResourceType: documentation.pdfResourceType || 'raw',
                        documentationId: documentation._id
                    });
                }
            } catch (historyError) {
                console.warn('Failed to save file chat history:', historyError.message);
            }
        }

        res.status(200).json({
            message: reusedFromHistory
                ? 'Loaded from saved Cloudinary history (no regeneration needed)'
                : userId
                    ? `${inputType.toUpperCase()} analyzed and saved to Cloudinary`
                    : `${inputType.toUpperCase()} analyzed successfully (login to save history to Cloudinary)`,
            reusedFromHistory,
            documentation: {
                id: documentation._id || null,
                _id: documentation._id || null,
                title: documentation.title,
                content: documentation.content,
                extractedCode: extractedCode || documentation.sourceCode || '',
                language: language || documentation.sourceLanguage || inputType,
                fileName: file.originalname,
                inputType: inputType || documentation.inputType || 'text',
                format: documentation.format || 'pdf',
                pdfUrl: documentation.pdfUrl || null,
                sourceFileUrl: documentation.sourceFileUrl || null,
                historySnapshotUrl: chatItem?.historySnapshotUrl || null,
                chatHistoryId: chatItem?._id || null,
                reuseCount: chatItem?.reuseCount || 0,
                generationType: documentation.generationType || 'ai'
            }
        });
    } catch (error) {
        console.error('File documentation error:', error);
        res.status(500).json({
            message: error.message || 'Failed to analyze uploaded file'
        });
    }
};

export const generatePDFFromCode = async (req, res) => {
    try {
        const { code, language, fileName, documentation, docId, pdfUrl } = req.body;

        // 1. If a saved docId is supplied, serve its Cloudinary PDF directly (no regeneration!)
        if (docId && req.user?._id) {
            try {
                const existing = await documentationService.downloadDocumentation(docId, req.user._id);
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Content-Disposition', `attachment; filename="${existing.fileName}"`);
                if (existing.buffer) {
                    res.setHeader('Content-Length', existing.buffer.length);
                    return res.status(200).send(existing.buffer);
                }
                if (existing.filePath && fs.existsSync(existing.filePath)) {
                    const stats = fs.statSync(existing.filePath);
                    res.setHeader('Content-Length', stats.size);
                    return fs.createReadStream(existing.filePath).pipe(res);
                }
            } catch (reuseErr) {
                console.warn('Could not reuse existing PDF by docId, regenerating:', reuseErr.message);
            }
        }

        // 2. If a trusted URL from THIS app's configured Cloudinary account is supplied, proxy it
        const configuredCloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim().replace(/^['"]|['"]$/g, '');
        const trustedPrefix = configuredCloudName ? `https://res.cloudinary.com/${configuredCloudName}/` : null;
        if (pdfUrl && typeof pdfUrl === 'string' && trustedPrefix && pdfUrl.startsWith(trustedPrefix)) {
            try {
                const buffer = await cloudinaryService.fetchBufferFromUrl(pdfUrl);
                const safeName = sanitizeFileNameForHeader(`${pdfGeneratorService.cleanFileName(fileName || 'code-documentation')}.pdf`);
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
                res.setHeader('Content-Length', buffer.length);
                return res.status(200).send(buffer);
            } catch (cloudErr) {
                console.warn('Failed to fetch Cloudinary PDF URL, regenerating:', cloudErr.message);
            }
        }

        // 3. Otherwise generate PDF buffer directly (no orphan disk files)
        let docContent = documentation;
        if (!docContent && code && language) {
            docContent = await geminiService.generateDetailedDocumentation(
                code,
                language,
                fileName || 'code-snippet'
            );
        }

        if (!docContent || docContent.trim().length === 0) {
            return res.status(400).json({ message: 'Documentation content is required for PDF generation' });
        }

        const docFileName = fileName || 'code-documentation';
        const { buffer, fileName: pdfFileName } = await pdfGeneratorService.generatePDFBuffer(
            docContent,
            docFileName
        );

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${pdfFileName}"`);
        res.setHeader('Content-Length', buffer.length);
        res.setHeader('Cache-Control', 'no-cache');
        return res.status(200).send(buffer);
    } catch (error) {
        console.error('PDF generation error:', error);
        if (!res.headersSent) {
            res.status(500).json({
                message: error.message || 'Failed to generate PDF'
            });
        }
    }
};
