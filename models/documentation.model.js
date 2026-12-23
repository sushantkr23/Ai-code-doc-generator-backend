import mongoose from "mongoose";

const documentationSchema = new mongoose.Schema({
    projectId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Project',
        required: false
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    title: {
        type: String,
        required: true
    },
    content: {
        type: String,
        required: true
    },
    sourceCode: {
        type: String,
        required: false
    },
    sourceLanguage: {
        type: String,
        required: false
    },
    format: {
        type: String,
        enum: ['markdown', 'pdf', 'html'],
        default: 'markdown'
    },
    generatedBy: {
        type: String,
        default: 'gemini-ai'
    },
    downloadCount: {
        type: Number,
        default: 0
    },
    filePath: String,
    // Cloudinary storage & caching metadata
    contentHash: {
        type: String,
        index: true
    },
    inputType: {
        type: String,
        enum: ['text', 'image', 'pdf', 'project'],
        default: 'text'
    },
    sourceFileName: String,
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
    generationType: {
        type: String,
        enum: ['ai', 'fallback', 'code-snippet'],
        default: 'ai'
    }
}, { timestamps: true });

documentationSchema.index({ userId: 1, contentHash: 1 });

const Documentation = mongoose.model("Documentation", documentationSchema);
export default Documentation;