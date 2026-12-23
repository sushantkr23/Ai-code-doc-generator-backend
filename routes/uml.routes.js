import express from 'express';
import { 
    generateUMLDiagram, 
    getUserUMLDiagrams, 
    getUMLById, 
    deleteUML, 
    regenerateUML, 
    getUMLByProject 
} from '../controllers/uml.controller.js';
import { authenticateToken } from '../middlewares/auth.middleware.js';
import { createRateLimiter } from '../middlewares/security.middleware.js';

const umlRouter = express.Router();

const umlGenLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 20,
    keyPrefix: 'ai-uml',
    message: 'UML generation rate limit reached. Please wait a moment.'
});

// All routes require authentication
umlRouter.use(authenticateToken);

// UML routes
umlRouter.post('/generate/:projectId', umlGenLimiter, generateUMLDiagram);
umlRouter.get('/', getUserUMLDiagrams);
umlRouter.get('/:umlId', getUMLById);
umlRouter.delete('/:umlId', deleteUML);
umlRouter.post('/:umlId/regenerate', regenerateUML);
umlRouter.get('/project/:projectId', getUMLByProject);

export default umlRouter;