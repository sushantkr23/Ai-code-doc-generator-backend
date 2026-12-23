import mongoose from "mongoose";

const chatHistorySchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    title: {
        type: String,
        required: true
    },
    language: {
        type: String,
        required: true
    },
    fileName: {
        type: String,
        default: 'code-snippet'
    },
    code: {
        type: String,
        required: false,
        default: ''
    },
    documentation: {
        type: String,
        required: true
    },
    codeLength: {
        type: Number,
        default: 0
    },
    generationType: {
        type: String,
        enum: ['ai', 'fallback', 'code-snippet'],
        default: 'fallback'
    },
    // Multi-format & Cloudinary metadata
    inputType: {
        type: String,
        enum: ['text', 'image', 'pdf'],
        default: 'text'
    },
    contentHash: {
        type: String,
        index: true
    },
    sourceMimeType: String,
    sourceFileUrl: String,
    sourceFilePublicId: String,
    sourceFileResourceType: {
        type: String,
        enum: ['raw', 'image', 'video', 'auto'],
        default: 'raw'
    },
    pdfUrl: String,
    pdfPublicId: String,
    pdfResourceType: {
        type: String,
        default: 'raw'
    },
    historySnapshotUrl: String,
    historySnapshotPublicId: String,
    documentationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Documentation',
        required: false
    },
    reuseCount: {
        type: Number,
        default: 0
    },
    lastReusedAt: Date
}, { timestamps: true });

// Indexes for faster queries & deduplication reuse
chatHistorySchema.index({ userId: 1, createdAt: -1 });
chatHistorySchema.index({ userId: 1, contentHash: 1 });

const ChatHistory = mongoose.model("ChatHistory", chatHistorySchema);
export default ChatHistory;