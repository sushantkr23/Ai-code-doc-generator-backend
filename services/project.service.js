import Project from '../models/project.model.js';
import fs from 'fs';
import geminiService from './gemini.service.js';
import cloudinaryService from './cloudinary.service.js';
import { getInputTypeForFile } from '../middlewares/upload.middleware.js';

class ProjectService {
    async createProject(userId, projectData, files) {
        try {
            const project = new Project({
                userId,
                name: projectData.name,
                description: projectData.description,
                files: [],
                detectedLanguages: [],
                status: 'uploaded'
            });

            const processedFiles = [];
            const languages = new Set();

            for (const file of files) {
                const inputType = getInputTypeForFile(file.originalname, file.mimetype);
                const buffer = fs.readFileSync(file.path);
                const contentHash = cloudinaryService.computeContentHash(buffer);

                let content = '';
                let language = inputType;
                if (inputType === 'text') {
                    content = buffer.toString('utf8');
                    language = geminiService.detectLanguage(file.originalname, content);
                }

                languages.add(language);

                // Upload original file to Cloudinary
                const cloudUpload = await cloudinaryService.uploadSourceBuffer(
                    buffer,
                    file.originalname,
                    file.mimetype,
                    userId
                );

                // Clean up local temp file if uploaded to Cloudinary successfully
                if (cloudUpload) {
                    cloudinaryService.cleanupLocalFile(file.path);
                }

                processedFiles.push({
                    filename: file.filename,
                    originalName: file.originalname,
                    path: cloudUpload ? null : file.path,
                    size: file.size,
                    language,
                    mimeType: file.mimetype,
                    inputType,
                    content,
                    cloudinaryUrl: cloudUpload?.url || null,
                    cloudinaryPublicId: cloudUpload?.publicId || null,
                    cloudinaryResourceType: cloudUpload?.resourceType || 'raw',
                    contentHash
                });
            }

            project.files = processedFiles;
            project.detectedLanguages = Array.from(languages);
            project.status = 'completed';

            await project.save();
            return project;
        } catch (error) {
            throw new Error(`Project creation failed: ${error.message}`);
        }
    }

    async getUserProjects(userId, page = 1, limit = 10) {
        try {
            const skip = (page - 1) * limit;

            const projects = await Project.find({ userId })
                .select('-files.content')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit);

            const total = await Project.countDocuments({ userId });

            return {
                projects,
                pagination: {
                    current: page,
                    total,
                    totalPages: Math.ceil(total / limit),
                    hasNext: skip + limit < total,
                    hasPrev: page > 1
                }
            };
        } catch (error) {
            throw new Error(`Failed to fetch projects: ${error.message}`);
        }
    }

    async getProjectById(projectId, userId) {
        try {
            const project = await Project.findOne({ _id: projectId, userId });
            if (!project) {
                throw new Error('Project not found');
            }
            return project;
        } catch (error) {
            throw new Error(`Failed to fetch project: ${error.message}`);
        }
    }

    async deleteProject(projectId, userId) {
        try {
            const project = await Project.findOneAndDelete({ _id: projectId, userId });
            if (!project) {
                throw new Error('Project not found');
            }

            for (const file of project.files) {
                if (file.cloudinaryPublicId) {
                    await cloudinaryService.deleteAsset(
                        file.cloudinaryPublicId,
                        file.cloudinaryResourceType || 'raw'
                    );
                }
                if (file.path && fs.existsSync(file.path)) {
                    fs.unlinkSync(file.path);
                }
            }

            return project;
        } catch (error) {
            throw new Error(`Failed to delete project: ${error.message}`);
        }
    }
}

export default new ProjectService();
