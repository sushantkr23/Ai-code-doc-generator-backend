import Documentation from '../models/documentation.model.js';
import UML from '../models/uml.model.js';
import Project from '../models/project.model.js';
import ChatHistory from '../models/chat-history.model.js';
import { escapeRegex } from '../middlewares/security.middleware.js';

export const getUserHistory = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
        const type = req.query.type; // 'projects', 'docs', 'umls', 'chats', or 'all'

        const skip = (page - 1) * limit;
        let history = [];
        let total = 0;

        if (!type || type === 'all') {
            const fetchLimit = skip + limit;
            const [
                projects, docs, umls, chats,
                projectCount, docCount, umlCount, chatCount
            ] = await Promise.all([
                Project.find({ userId: req.user._id })
                    .select('name description status detectedLanguages files.originalName files.cloudinaryUrl files.inputType createdAt updatedAt')
                    .sort({ createdAt: -1 })
                    .limit(fetchLimit),
                Documentation.find({ userId: req.user._id })
                    .populate('projectId', 'name')
                    .select('title format downloadCount sourceCode sourceLanguage inputType pdfUrl sourceFileUrl generationType createdAt')
                    .sort({ createdAt: -1 })
                    .limit(fetchLimit),
                UML.find({ userId: req.user._id })
                    .populate('projectId', 'name')
                    .select('title diagramType imageUrl cloudinaryUrl createdAt')
                    .sort({ createdAt: -1 })
                    .limit(fetchLimit),
                ChatHistory.find({ userId: req.user._id })
                    .select('title language fileName inputType pdfUrl sourceFileUrl historySnapshotUrl reuseCount documentationId createdAt codeLength generationType')
                    .sort({ createdAt: -1 })
                    .limit(fetchLimit),
                Project.countDocuments({ userId: req.user._id }),
                Documentation.countDocuments({ userId: req.user._id }),
                UML.countDocuments({ userId: req.user._id }),
                ChatHistory.countDocuments({ userId: req.user._id })
            ]);

            total = projectCount + docCount + umlCount + chatCount;

            history = [
                ...projects.map(p => ({ ...p.toObject(), type: 'project' })),
                ...docs.map(d => ({ ...d.toObject(), type: 'documentation' })),
                ...umls.map(u => ({ ...u.toObject(), type: 'uml' })),
                ...chats.map(c => ({ ...c.toObject(), type: 'chat', name: c.title }))
            ]
                .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
                .slice(skip, skip + limit);
        } else {
            switch (type) {
                case 'projects': {
                    const [projects, count] = await Promise.all([
                        Project.find({ userId: req.user._id })
                            .select('name description status detectedLanguages createdAt updatedAt')
                            .sort({ createdAt: -1 })
                            .skip(skip)
                            .limit(limit),
                        Project.countDocuments({ userId: req.user._id })
                    ]);
                    history = projects.map(p => ({ ...p.toObject(), type: 'project' }));
                    total = count;
                    break;
                }

                case 'docs': {
                    const [docs, count] = await Promise.all([
                        Documentation.find({ userId: req.user._id })
                            .populate('projectId', 'name')
                            .select('title format downloadCount sourceCode sourceLanguage inputType pdfUrl sourceFileUrl generationType createdAt')
                            .sort({ createdAt: -1 })
                            .skip(skip)
                            .limit(limit),
                        Documentation.countDocuments({ userId: req.user._id })
                    ]);
                    history = docs.map(d => ({ ...d.toObject(), type: 'documentation' }));
                    total = count;
                    break;
                }

                case 'umls': {
                    const [umls, count] = await Promise.all([
                        UML.find({ userId: req.user._id })
                            .populate('projectId', 'name')
                            .select('title diagramType imageUrl cloudinaryUrl createdAt')
                            .sort({ createdAt: -1 })
                            .skip(skip)
                            .limit(limit),
                        UML.countDocuments({ userId: req.user._id })
                    ]);
                    history = umls.map(u => ({ ...u.toObject(), type: 'uml' }));
                    total = count;
                    break;
                }

                case 'chats': {
                    const [chats, count] = await Promise.all([
                        ChatHistory.find({ userId: req.user._id })
                            .select('title language fileName inputType pdfUrl sourceFileUrl historySnapshotUrl reuseCount documentationId createdAt codeLength generationType')
                            .sort({ createdAt: -1 })
                            .skip(skip)
                            .limit(limit),
                        ChatHistory.countDocuments({ userId: req.user._id })
                    ]);
                    history = chats.map(c => ({ ...c.toObject(), type: 'chat', name: c.title }));
                    total = count;
                    break;
                }

                default:
                    return res.status(400).json({ message: 'Invalid type parameter' });
            }
        }

        res.status(200).json({
            history,
            pagination: {
                current: page,
                total,
                totalPages: Math.ceil(total / limit),
                hasNext: skip + limit < total,
                hasPrev: page > 1
            }
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getUserStats = async (req, res) => {
    try {
        const [projectCount, docCount, umlCount, chatCount, cloudDocCount, cloudChatCount] = await Promise.all([
            Project.countDocuments({ userId: req.user._id }),
            Documentation.countDocuments({ userId: req.user._id }),
            UML.countDocuments({ userId: req.user._id }),
            ChatHistory.countDocuments({ userId: req.user._id }),
            Documentation.countDocuments({ userId: req.user._id, pdfUrl: { $ne: null } }),
            ChatHistory.countDocuments({ userId: req.user._id, historySnapshotUrl: { $ne: null } })
        ]);

        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const [recentProjects, recentDocs, recentUmls, recentChats] = await Promise.all([
            Project.countDocuments({ userId: req.user._id, createdAt: { $gte: thirtyDaysAgo } }),
            Documentation.countDocuments({ userId: req.user._id, createdAt: { $gte: thirtyDaysAgo } }),
            UML.countDocuments({ userId: req.user._id, createdAt: { $gte: thirtyDaysAgo } }),
            ChatHistory.countDocuments({ userId: req.user._id, createdAt: { $gte: thirtyDaysAgo } })
        ]);

        const projects = await Project.find({ userId: req.user._id }).select('detectedLanguages');
        const languageCount = {};
        projects.forEach(project => {
            project.detectedLanguages.forEach(lang => {
                languageCount[lang] = (languageCount[lang] || 0) + 1;
            });
        });

        const topLanguages = Object.entries(languageCount)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 5)
            .map(([lang, count]) => ({ language: lang, count }));

        res.status(200).json({
            totalStats: {
                projects: projectCount,
                documentations: docCount,
                umlDiagrams: umlCount,
                chats: chatCount,
                cloudinarySaved: cloudDocCount + cloudChatCount,
                total: projectCount + docCount + umlCount + chatCount
            },
            recentActivity: {
                projects: recentProjects,
                projectsCreated: recentProjects,
                documentations: recentDocs,
                documentationGenerated: recentDocs,
                umlDiagrams: recentUmls,
                chats: recentChats,
                total: recentProjects + recentDocs + recentUmls + recentChats
            },
            topLanguages
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const searchHistory = async (req, res) => {
    try {
        const { type } = req.query;
        const rawQuery = String(req.query.query || '').trim().slice(0, 100);
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
        const skip = (page - 1) * limit;

        if (!rawQuery) {
            return res.status(400).json({ message: 'Search query is required' });
        }

        const searchRegex = new RegExp(escapeRegex(rawQuery), 'i');
        const query = rawQuery;
        let results = [];

        if (!type || type === 'projects') {
            const projects = await Project.find({
                userId: req.user._id,
                $or: [{ name: searchRegex }, { description: searchRegex }]
            }).select('name description status createdAt').sort({ createdAt: -1 }).limit(limit);
            results.push(...projects.map(p => ({ ...p.toObject(), type: 'project' })));
        }

        if (!type || type === 'docs') {
            const docs = await Documentation.find({
                userId: req.user._id,
                title: searchRegex
            }).populate('projectId', 'name')
              .select('title format downloadCount inputType pdfUrl sourceFileUrl createdAt')
              .sort({ createdAt: -1 }).limit(limit);
            results.push(...docs.map(d => ({ ...d.toObject(), type: 'documentation' })));
        }

        if (!type || type === 'umls') {
            const umls = await UML.find({
                userId: req.user._id,
                title: searchRegex
            }).populate('projectId', 'name')
              .select('title diagramType imageUrl cloudinaryUrl createdAt')
              .sort({ createdAt: -1 }).limit(limit);
            results.push(...umls.map(u => ({ ...u.toObject(), type: 'uml' })));
        }

        if (!type || type === 'chats') {
            const chats = await ChatHistory.find({
                userId: req.user._id,
                $or: [{ title: searchRegex }, { fileName: searchRegex }, { language: searchRegex }]
            }).select('title language fileName inputType pdfUrl sourceFileUrl reuseCount createdAt')
              .sort({ createdAt: -1 }).limit(limit);
            results.push(...chats.map(c => ({ ...c.toObject(), type: 'chat', name: c.title })));
        }

        results.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        res.status(200).json({
            results: results.slice(skip, skip + limit),
            query,
            pagination: {
                current: page,
                total: results.length,
                hasNext: skip + limit < results.length,
                hasPrev: page > 1
            }
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getHistoryItemDetail = async (req, res) => {
    try {
        const { id, type } = req.params;

        let item = null;

        switch (type) {
            case 'chat':
                item = await ChatHistory.findOne({ _id: id, userId: req.user._id });
                if (item) {
                    const response = {
                        ...item.toObject(),
                        type: 'chat',
                        codeSnippet: item.code ? {
                            code: item.code,
                            language: item.language
                        } : null,
                        content: item.documentation
                    };
                    return res.status(200).json(response);
                }
                break;

            case 'documentation':
                item = await Documentation.findOne({ _id: id, userId: req.user._id })
                    .populate('projectId', 'name files');
                if (item) {
                    const response = {
                        ...item.toObject(),
                        type: 'documentation'
                    };

                    if (item.sourceCode && item.sourceLanguage) {
                        response.codeSnippet = {
                            code: item.sourceCode,
                            language: item.sourceLanguage
                        };
                    } else if (item.projectId && item.projectId.files) {
                        response.codeFiles = item.projectId.files.map(file => ({
                            filename: file.originalName || file.filename,
                            language: file.language,
                            path: file.path,
                            cloudinaryUrl: file.cloudinaryUrl,
                            inputType: file.inputType,
                            content: file.content
                        }));
                    }

                    return res.status(200).json(response);
                }
                break;

            case 'project':
                item = await Project.findOne({ _id: id, userId: req.user._id });
                if (item) {
                    return res.status(200).json({
                        ...item.toObject(),
                        type: 'project',
                        codeFiles: item.files.map(file => ({
                            filename: file.originalName || file.filename,
                            language: file.language,
                            path: file.path,
                            cloudinaryUrl: file.cloudinaryUrl,
                            inputType: file.inputType,
                            content: file.content
                        }))
                    });
                }
                break;

            case 'uml':
                item = await UML.findOne({ _id: id, userId: req.user._id })
                    .populate('projectId', 'name');
                break;

            default:
                return res.status(400).json({ message: 'Invalid type' });
        }

        if (!item) {
            return res.status(404).json({ message: 'Item not found' });
        }

        res.status(200).json({ ...item.toObject(), type });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
