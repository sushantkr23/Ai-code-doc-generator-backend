import ChatHistory from '../models/chat-history.model.js';
import Documentation from '../models/documentation.model.js';
import cloudinaryService from './cloudinary.service.js';

class ChatHistoryService {
    async saveChat(userId, data) {
        try {
            console.log('💾 Saving chat history for user:', userId);
            const codeText = typeof data.code === 'string' ? data.code : '';
            const title = data.title || this.generateTitle(codeText, data.language, data.fileName);

            const contentHash = data.contentHash || cloudinaryService.computeContentHash(
                `${data.inputType || 'text'}:${data.language || ''}:${codeText.trim() || data.fileName || ''}`
            );

            const chatHistory = new ChatHistory({
                userId,
                title,
                language: data.language || 'other',
                fileName: data.fileName || 'code-snippet',
                code: codeText,
                documentation: data.documentation,
                codeLength: codeText.length,
                generationType: data.generationType || 'ai',
                inputType: data.inputType || 'text',
                contentHash,
                sourceMimeType: data.sourceMimeType,
                sourceFileUrl: data.sourceFileUrl,
                sourceFilePublicId: data.sourceFilePublicId,
                sourceFileResourceType: data.sourceFileResourceType || 'raw',
                pdfUrl: data.pdfUrl,
                pdfPublicId: data.pdfPublicId,
                pdfResourceType: data.pdfResourceType || 'raw',
                historySnapshotUrl: data.historySnapshotUrl,
                historySnapshotPublicId: data.historySnapshotPublicId,
                documentationId: data.documentationId || undefined,
                reuseCount: data.reuseCount || 0
            });

            await chatHistory.save();

            // Upload history snapshot JSON to Cloudinary if not already uploaded
            if (!chatHistory.historySnapshotUrl && cloudinaryService.isConfigured()) {
                const snapshot = {
                    id: chatHistory._id.toString(),
                    userId: userId.toString(),
                    title: chatHistory.title,
                    language: chatHistory.language,
                    fileName: chatHistory.fileName,
                    inputType: chatHistory.inputType,
                    contentHash: chatHistory.contentHash,
                    generationType: chatHistory.generationType,
                    code: chatHistory.code,
                    documentation: chatHistory.documentation,
                    sourceFileUrl: chatHistory.sourceFileUrl || null,
                    pdfUrl: chatHistory.pdfUrl || null,
                    createdAt: chatHistory.createdAt
                };
                const uploadRes = await cloudinaryService.uploadHistorySnapshot(
                    snapshot,
                    userId.toString(),
                    chatHistory._id.toString()
                );
                if (uploadRes) {
                    chatHistory.historySnapshotUrl = uploadRes.url;
                    chatHistory.historySnapshotPublicId = uploadRes.publicId;
                    await chatHistory.save();
                }
            }

            console.log('✅ Chat history saved successfully:', chatHistory._id);
            return chatHistory;
        } catch (error) {
            console.error('❌ Failed to save chat history:', error);
            throw new Error(`Failed to save chat history: ${error.message}`);
        }
    }

    async findReusableChat(userId, contentHash) {
        if (!userId || !contentHash) return null;
        return ChatHistory.findOne({ userId, contentHash }).sort({ createdAt: -1 });
    }

    async markReused(chatId) {
        if (!chatId) return null;
        return ChatHistory.findByIdAndUpdate(
            chatId,
            { $inc: { reuseCount: 1 }, $set: { lastReusedAt: new Date() } },
            { new: true }
        );
    }

    async getUserHistory(userId, page = 1, limit = 20) {
        try {
            const skip = (page - 1) * limit;

            const history = await ChatHistory.find({ userId })
                .select('title language fileName createdAt updatedAt codeLength generationType inputType sourceFileUrl pdfUrl historySnapshotUrl reuseCount lastReusedAt documentationId contentHash')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit);

            const total = await ChatHistory.countDocuments({ userId });

            return {
                history,
                pagination: {
                    current: page,
                    total,
                    totalPages: Math.ceil(total / limit),
                    hasNext: skip + limit < total,
                    hasPrev: page > 1
                }
            };
        } catch (error) {
            throw new Error(`Failed to fetch history: ${error.message}`);
        }
    }

    async getChatById(chatId, userId) {
        try {
            const chat = await ChatHistory.findOne({ _id: chatId, userId });
            if (!chat) {
                throw new Error('Chat not found');
            }

            // Fallback: restore code/documentation from Cloudinary snapshot if ever missing
            if ((!chat.documentation || !chat.code) && chat.historySnapshotUrl) {
                try {
                    const snapshot = await cloudinaryService.fetchJsonFromUrl(chat.historySnapshotUrl);
                    if (snapshot) {
                        if (!chat.documentation && snapshot.documentation) {
                            chat.documentation = snapshot.documentation;
                        }
                        if (!chat.code && snapshot.code) {
                            chat.code = snapshot.code;
                        }
                    }
                } catch (snapshotErr) {
                    console.warn('⚠️ Failed to hydrate chat from Cloudinary snapshot:', snapshotErr.message);
                }
            }

            return chat;
        } catch (error) {
            throw new Error(`Failed to fetch chat: ${error.message}`);
        }
    }

    async cleanupCloudinaryForChat(chat) {
        if (!chat) return;

        // Always remove the chat's own history snapshot
        if (chat.historySnapshotPublicId) {
            await cloudinaryService.deleteAsset(chat.historySnapshotPublicId, 'raw');
        }

        // Only delete source/pdf assets if no Documentation record still references them
        if (chat.pdfPublicId) {
            const stillReferenced = await Documentation.exists({ pdfPublicId: chat.pdfPublicId });
            if (!stillReferenced) {
                await cloudinaryService.deleteAsset(chat.pdfPublicId, chat.pdfResourceType || 'raw');
            }
        }
        if (chat.sourceFilePublicId) {
            const stillReferenced = await Documentation.exists({ sourceFilePublicId: chat.sourceFilePublicId });
            if (!stillReferenced) {
                await cloudinaryService.deleteAsset(chat.sourceFilePublicId, chat.sourceFileResourceType || 'raw');
            }
        }
    }

    async deleteChat(chatId, userId) {
        try {
            const chat = await ChatHistory.findOneAndDelete({ _id: chatId, userId });
            if (!chat) {
                throw new Error('Chat not found');
            }
            await this.cleanupCloudinaryForChat(chat);
            return chat;
        } catch (error) {
            throw new Error(`Failed to delete chat: ${error.message}`);
        }
    }

    async clearUserHistory(userId) {
        try {
            const chats = await ChatHistory.find({ userId });
            for (const chat of chats) {
                await this.cleanupCloudinaryForChat(chat);
            }
            const result = await ChatHistory.deleteMany({ userId });
            return result;
        } catch (error) {
            throw new Error(`Failed to clear history: ${error.message}`);
        }
    }

    generateTitle(code, language, fileName = '') {
        if (fileName && fileName !== 'code-snippet') {
            return `${fileName} - ${(language || 'CODE').toUpperCase()}`;
        }

        if (code) {
            const classMatch = code.match(/class\s+(\w+)/i);
            if (classMatch) {
                return `${classMatch[1]} - ${(language || 'CODE').toUpperCase()}`;
            }

            const functionMatch = code.match(/(?:function\s+(\w+)|def\s+(\w+)|public\s+\w+\s+(\w+)\s*\()/i);
            if (functionMatch) {
                const funcName = functionMatch[1] || functionMatch[2] || functionMatch[3];
                return `${funcName}() - ${(language || 'CODE').toUpperCase()}`;
            }

            if (code.includes('main')) {
                return `Main Program - ${(language || 'CODE').toUpperCase()}`;
            }
        }

        const timestamp = new Date().toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
        return `${(language || 'CODE').toUpperCase()} Code - ${timestamp}`;
    }
}

export default new ChatHistoryService();
