import Documentation from '../models/documentation.model.js';
import Project from '../models/project.model.js';
import ChatHistory from '../models/chat-history.model.js';
import geminiService from './gemini.service.js';
import pdfGeneratorService from './pdf-generator.service.js';
import cloudinaryService from './cloudinary.service.js';
import { getInputTypeForFile } from '../middlewares/upload.middleware.js';
import fs from 'fs';

class DocumentationService {
    async createAndStorePDF(content, title, userId) {
        const { buffer, fileName, size } = await pdfGeneratorService.generatePDFBuffer(content, title);

        // Upload PDF to Cloudinary first
        const cloudResult = await cloudinaryService.uploadPDFBuffer(buffer, title, userId);
        if (cloudResult) {
            return {
                fileName,
                size,
                pdfUrl: cloudResult.url,
                pdfPublicId: cloudResult.publicId,
                pdfResourceType: cloudResult.resourceType || 'raw',
                filePath: null
            };
        }

        // Local fallback only if Cloudinary is not configured or upload failed
        const localResult = await pdfGeneratorService.generatePDF(content, title);
        return {
            fileName: localResult.fileName,
            size: localResult.size,
            pdfUrl: null,
            pdfPublicId: null,
            pdfResourceType: 'raw',
            filePath: localResult.filePath
        };
    }

    async generateDocumentation(projectId, userId, format = 'pdf') {
        try {
            const project = await Project.findOne({ _id: projectId, userId });
            if (!project) {
                throw new Error('Project not found');
            }

            await Project.findByIdAndUpdate(projectId, { status: 'processing' });

            let combinedDocumentation = `# ${project.name} Documentation\n\n`;
            combinedDocumentation += `**Generated on:** ${new Date().toLocaleDateString()}\n\n`;

            if (project.description) {
                combinedDocumentation += `## Project Description\n${project.description}\n\n`;
            }

            combinedDocumentation += `## Detected Languages\n${project.detectedLanguages.join(', ')}\n\n`;

            for (const file of project.files) {
                try {
                    console.log(`Generating documentation for ${file.originalName}...`);
                    let fileDoc = '';

                    if (file.inputType === 'image' || file.inputType === 'pdf') {
                        let buffer = null;
                        if (file.cloudinaryPublicId || file.cloudinaryUrl) {
                            buffer = await cloudinaryService.fetchAssetBuffer(
                                file.cloudinaryPublicId,
                                file.cloudinaryResourceType || (file.inputType === 'image' ? 'image' : 'raw'),
                                file.cloudinaryUrl
                            );
                        } else if (file.path && fs.existsSync(file.path)) {
                            buffer = fs.readFileSync(file.path);
                        }
                        if (!buffer) {
                            throw new Error('Source file could not be loaded for AI analysis');
                        }
                        const result = await geminiService.generateDocumentationFromFile(
                            buffer,
                            file.mimeType || (file.inputType === 'pdf' ? 'application/pdf' : 'image/png'),
                            file.originalName,
                            file.language
                        );
                        fileDoc = result.documentation;
                    } else {
                        const codeText = file.content || (
                            (file.cloudinaryPublicId || file.cloudinaryUrl)
                                ? (await cloudinaryService.fetchAssetBuffer(
                                    file.cloudinaryPublicId,
                                    file.cloudinaryResourceType || 'raw',
                                    file.cloudinaryUrl
                                )).toString('utf8')
                                : ''
                        );
                        fileDoc = await geminiService.generateDetailedDocumentation(
                            codeText,
                            file.language,
                            file.originalName
                        );
                    }

                    combinedDocumentation += `\n\n# ${file.originalName}\n\n`;
                    combinedDocumentation += `**Type:** ${(file.inputType || 'text').toUpperCase()}\n`;
                    combinedDocumentation += `**Language:** ${file.language.toUpperCase()}\n`;
                    combinedDocumentation += `**File Size:** ${(file.size / 1024).toFixed(2)} KB\n`;
                    if (file.content) {
                        combinedDocumentation += `**Lines of Code:** ${file.content.split('\n').length}\n`;
                    }
                    if (file.cloudinaryUrl) {
                        combinedDocumentation += `**Stored Source:** ${file.cloudinaryUrl}\n`;
                    }
                    combinedDocumentation += `\n${fileDoc}\n\n---\n\n`;
                } catch (error) {
                    console.error(`Error generating docs for ${file.originalName}:`, error);
                    combinedDocumentation += `\n\n# ${file.originalName}\n\n`;
                    combinedDocumentation += `**Language:** ${file.language}\n`;
                    combinedDocumentation += `**Error:** Documentation generation failed for this file.\n`;
                    combinedDocumentation += `**Reason:** ${error.message}\n\n---\n\n`;
                }
            }

            const pdfMeta = await this.createAndStorePDF(combinedDocumentation, project.name, userId);

            const documentation = new Documentation({
                projectId,
                userId,
                title: `${project.name} Documentation`,
                content: combinedDocumentation,
                format: 'pdf',
                inputType: 'project',
                filePath: pdfMeta.filePath,
                pdfUrl: pdfMeta.pdfUrl,
                pdfPublicId: pdfMeta.pdfPublicId,
                pdfResourceType: pdfMeta.pdfResourceType,
                generationType: 'ai'
            });

            await documentation.save();
            await Project.findByIdAndUpdate(projectId, { status: 'completed' });

            return documentation;
        } catch (error) {
            await Project.findByIdAndUpdate(projectId, { status: 'failed' });
            throw new Error(`Documentation generation failed: ${error.message}`);
        }
    }

    async generatePDF(content, projectName) {
        const result = await pdfGeneratorService.generatePDF(content, projectName);
        return result.filePath;
    }

    async getUserDocumentations(userId, page = 1, limit = 10) {
        try {
            const skip = (page - 1) * limit;
            const docs = await Documentation.find({ userId })
                .populate('projectId', 'name description')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .select('-content');

            const total = await Documentation.countDocuments({ userId });

            return {
                documentations: docs,
                pagination: {
                    current: page,
                    total,
                    totalPages: Math.ceil(total / limit),
                    hasNext: skip + limit < total,
                    hasPrev: page > 1
                }
            };
        } catch (error) {
            throw new Error(`Failed to fetch documentations: ${error.message}`);
        }
    }

    async getDocumentationById(docId, userId) {
        try {
            const doc = await Documentation.findOne({ _id: docId, userId })
                .populate('projectId', 'name description');

            if (!doc) {
                throw new Error('Documentation not found');
            }

            doc.downloadCount += 1;
            await doc.save();

            return doc;
        } catch (error) {
            throw new Error(`Failed to fetch documentation: ${error.message}`);
        }
    }

    async deleteDocumentation(docId, userId) {
        try {
            const doc = await Documentation.findOneAndDelete({ _id: docId, userId });
            if (!doc) {
                throw new Error('Documentation not found');
            }

            if (doc.filePath && fs.existsSync(doc.filePath)) {
                fs.unlinkSync(doc.filePath);
            }

            // Delete Cloudinary assets only if not referenced by another ChatHistory entry
            if (doc.pdfPublicId) {
                const chatRef = await ChatHistory.exists({ pdfPublicId: doc.pdfPublicId });
                if (!chatRef) {
                    await cloudinaryService.deleteAsset(doc.pdfPublicId, doc.pdfResourceType || 'raw');
                }
            }
            if (doc.sourceFilePublicId) {
                const chatRef = await ChatHistory.exists({ sourceFilePublicId: doc.sourceFilePublicId });
                if (!chatRef) {
                    await cloudinaryService.deleteAsset(doc.sourceFilePublicId, doc.sourceFileResourceType || 'raw');
                }
            }
            if (doc.historySnapshotPublicId) {
                const chatRef = await ChatHistory.exists({ historySnapshotPublicId: doc.historySnapshotPublicId });
                if (!chatRef) {
                    await cloudinaryService.deleteAsset(doc.historySnapshotPublicId, 'raw');
                }
            }

            return doc;
        } catch (error) {
            throw new Error(`Failed to delete documentation: ${error.message}`);
        }
    }

    async generateFromCodeSnippet(code, language, fileName, userId, options = {}) {
        try {
            const safeFileName = fileName || 'code-snippet';
            const docStyle = options.docStyle || 'detailed';
            const normalizedHash = cloudinaryService.computeContentHash(
                `text:${docStyle}:${(language || 'other').toLowerCase()}:${code.trim()}`
            );

            // Check Cloudinary-backed history cache to avoid re-generating identical code
            if (!options.forceRegenerate && userId) {
                const existingDoc = await Documentation.findOne({
                    userId,
                    contentHash: normalizedHash
                }).sort({ createdAt: -1 });

                if (existingDoc) {
                    console.log('♻️ Reusing existing documentation from history:', existingDoc._id);
                    return {
                        doc: existingDoc,
                        reusedFromHistory: true
                    };
                }
            }

            console.log(`Generating fresh documentation from code snippet: ${safeFileName} (style=${docStyle})`);
            const genResult = await geminiService.generateDocumentationWithMeta(code, language, safeFileName, docStyle);

            const pdfMeta = await this.createAndStorePDF(genResult.content, safeFileName, userId);

            // Upload source code snippet as a text file to Cloudinary for reuse
            let sourceUpload = null;
            if (cloudinaryService.isConfigured()) {
                const extMap = {
                    javascript: '.js', typescript: '.ts', python: '.py', java: '.java',
                    cpp: '.cpp', c: '.c', csharp: '.cs', php: '.php', ruby: '.rb',
                    go: '.go', rust: '.rs', kotlin: '.kt', swift: '.swift',
                    html: '.html', css: '.css', sql: '.sql'
                };
                const ext = safeFileName.includes('.') ? '' : (extMap[(language || '').toLowerCase()] || '.txt');
                sourceUpload = await cloudinaryService.uploadSourceBuffer(
                    Buffer.from(code, 'utf8'),
                    `${safeFileName}${ext}`,
                    'text/plain',
                    userId
                );
            }

            const doc = new Documentation({
                userId,
                title: `${safeFileName} Documentation`,
                content: genResult.content,
                sourceCode: code,
                sourceLanguage: language,
                format: 'pdf',
                inputType: 'text',
                contentHash: normalizedHash,
                filePath: pdfMeta.filePath,
                pdfUrl: pdfMeta.pdfUrl,
                pdfPublicId: pdfMeta.pdfPublicId,
                pdfResourceType: pdfMeta.pdfResourceType,
                sourceFileName: safeFileName,
                sourceMimeType: 'text/plain',
                sourceFileUrl: sourceUpload?.url || null,
                sourceFilePublicId: sourceUpload?.publicId || null,
                sourceFileResourceType: sourceUpload?.resourceType || 'raw',
                generationType: genResult.generationType
            });

            await doc.save();
            console.log('Documentation saved with ID:', doc._id, 'Cloudinary PDF:', !!doc.pdfUrl);

            return {
                doc,
                reusedFromHistory: false
            };
        } catch (error) {
            console.error('Code snippet documentation error:', error);
            throw new Error(`Code snippet documentation failed: ${error.message}`);
        }
    }

    async generateFromUploadedFile(file, languageHint, userId, options = {}) {
        const tempPath = file.path;
        try {
            const buffer = fs.readFileSync(tempPath);
            const originalName = file.originalname;
            const mimeType = file.mimetype;
            const inputType = getInputTypeForFile(originalName, mimeType);
            const docStyle = options.docStyle || 'detailed';
            const contentHash = cloudinaryService.computeContentHash(
                Buffer.concat([Buffer.from(`${docStyle}:`, 'utf8'), buffer])
            );

            // Deduplication: return cached doc if same file was already analyzed for this user
            if (!options.forceRegenerate && userId) {
                const existingDoc = await Documentation.findOne({
                    userId,
                    contentHash
                }).sort({ createdAt: -1 });

                if (existingDoc) {
                    console.log('♻️ Reusing existing file documentation from history:', existingDoc._id);
                    return {
                        doc: existingDoc,
                        extractedCode: existingDoc.sourceCode || '',
                        language: existingDoc.sourceLanguage || inputType,
                        inputType: existingDoc.inputType || inputType,
                        reusedFromHistory: true
                    };
                }
            }

            // Analyze file (text, image, or pdf) using Gemini AI
            const aiResult = await geminiService.generateDocumentationFromFile(
                buffer,
                mimeType,
                originalName,
                languageHint,
                docStyle
            );

            // For guest users (no userId), return result without persisting
            if (!userId) {
                return {
                    doc: {
                        title: `${originalName} Documentation`,
                        content: aiResult.documentation,
                        sourceCode: aiResult.extractedCode,
                        sourceLanguage: aiResult.language,
                        inputType: aiResult.inputType,
                        format: 'markdown',
                        generationType: aiResult.generationType
                    },
                    extractedCode: aiResult.extractedCode,
                    language: aiResult.language,
                    inputType: aiResult.inputType,
                    reusedFromHistory: false
                };
            }

            // Upload source file & generated PDF to Cloudinary in parallel
            const [sourceUpload, pdfMeta] = await Promise.all([
                cloudinaryService.uploadSourceBuffer(buffer, originalName, mimeType, userId),
                this.createAndStorePDF(aiResult.documentation, originalName, userId)
            ]);

            const doc = new Documentation({
                userId,
                title: `${originalName} Documentation`,
                content: aiResult.documentation,
                sourceCode: aiResult.extractedCode || '',
                sourceLanguage: aiResult.language,
                format: 'pdf',
                inputType: aiResult.inputType,
                contentHash,
                sourceFileName: originalName,
                sourceMimeType: mimeType,
                sourceFileUrl: sourceUpload?.url || null,
                sourceFilePublicId: sourceUpload?.publicId || null,
                sourceFileResourceType: sourceUpload?.resourceType || 'raw',
                pdfUrl: pdfMeta.pdfUrl,
                pdfPublicId: pdfMeta.pdfPublicId,
                pdfResourceType: pdfMeta.pdfResourceType,
                filePath: pdfMeta.filePath,
                generationType: aiResult.generationType
            });

            await doc.save();

            return {
                doc,
                extractedCode: aiResult.extractedCode,
                language: aiResult.language,
                inputType: aiResult.inputType,
                reusedFromHistory: false
            };
        } finally {
            cloudinaryService.cleanupLocalFile(tempPath);
        }
    }

    async downloadDocumentation(docId, userId) {
        try {
            const doc = await this.getDocumentationById(docId, userId);
            const safeTitle = `${pdfGeneratorService.cleanFileName(doc.title)}.pdf`;

            // 1. Prefer Cloudinary PDF (using signed download URL so free-tier PDF restrictions never 401)
            if (doc.pdfPublicId || doc.pdfUrl) {
                try {
                    const buffer = await cloudinaryService.fetchAssetBuffer(
                        doc.pdfPublicId,
                        doc.pdfResourceType || 'raw',
                        doc.pdfUrl
                    );
                    return {
                        buffer,
                        fileName: safeTitle,
                        contentType: 'application/pdf',
                        pdfUrl: doc.pdfUrl
                    };
                } catch (cloudErr) {
                    console.warn('⚠️ Cloudinary PDF fetch failed, falling back to regeneration:', cloudErr.message);
                }
            }

            // 2. Fallback to local file if it exists
            if (doc.filePath && fs.existsSync(doc.filePath)) {
                return {
                    filePath: doc.filePath,
                    fileName: safeTitle,
                    contentType: 'application/pdf'
                };
            }

            // 3. Regenerate PDF, upload to Cloudinary, persist URL
            const pdfMeta = await this.createAndStorePDF(doc.content, doc.title, userId);
            doc.pdfUrl = pdfMeta.pdfUrl;
            doc.pdfPublicId = pdfMeta.pdfPublicId;
            doc.pdfResourceType = pdfMeta.pdfResourceType;
            doc.filePath = pdfMeta.filePath;
            doc.format = 'pdf';
            await doc.save();

            if (doc.pdfPublicId || doc.pdfUrl) {
                const buffer = await cloudinaryService.fetchAssetBuffer(
                    doc.pdfPublicId,
                    doc.pdfResourceType || 'raw',
                    doc.pdfUrl
                );
                return {
                    buffer,
                    fileName: safeTitle,
                    contentType: 'application/pdf',
                    pdfUrl: doc.pdfUrl
                };
            }

            return {
                filePath: doc.filePath,
                fileName: safeTitle,
                contentType: 'application/pdf'
            };
        } catch (error) {
            throw new Error(`Failed to download documentation: ${error.message}`);
        }
    }

    async downloadSourceFile(docId, userId) {
        const doc = await Documentation.findOne({ _id: docId, userId });
        if (!doc) {
            throw new Error('Documentation not found');
        }
        if (!doc.sourceFilePublicId && !doc.sourceFileUrl) {
            throw new Error('No uploaded source file available for this documentation');
        }
        const buffer = await cloudinaryService.fetchAssetBuffer(
            doc.sourceFilePublicId,
            doc.sourceFileResourceType || 'raw',
            doc.sourceFileUrl
        );
        return {
            buffer,
            fileName: doc.sourceFileName || `${pdfGeneratorService.cleanFileName(doc.title)}.txt`,
            contentType: doc.sourceMimeType || 'application/octet-stream'
        };
    }
}

export default new DocumentationService();
