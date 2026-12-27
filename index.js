import express from "express"
import dotenv from "dotenv"
import cors from "cors"
import connectDb from "./config/db.js"
import cookieParser from "cookie-parser"
import session from "express-session"
import passport from "passport"
import "./config/passport.js"
import { isCloudinaryConfigured } from "./config/cloudinary.js"
import { securityHeaders, createRateLimiter } from "./middlewares/security.middleware.js"
import crypto from "crypto"
import fs from "fs"
import path from "path"
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

// Import routes
import authRouter from "./routes/auth.routes.js"
import projectRouter from "./routes/project.routes.js"
import documentationRouter from "./routes/documentation.routes.js"
import umlRouter from "./routes/uml.routes.js"
import historyRouter from "./routes/history.routes.js"
import chatHistoryRouter from "./routes/chat-history.routes.js"

const app = express()
const port = process.env.PORT || 5000

// Trust reverse proxy headers (HTTPS cookies on Railway/Render/Nginx)
app.set('trust proxy', 1);

// Create temp upload directories
const uploadDirs = ['uploads/projects', 'uploads/docs'];
uploadDirs.forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
});

// Security headers
app.use(securityHeaders);

// Middleware
const allowedOrigins = [
    process.env.CLIENT_URL || "http://localhost:4200",
    "http://localhost:3000",
    "http://localhost:4200"
];
app.use(cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['Content-Disposition']
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// General API rate limit (protects against abuse/scraping)
app.use('/api', createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 300,
    keyPrefix: 'api',
    message: 'Too many requests from this IP. Please try again in a few minutes.'
}));

// Session configuration (no weak hardcoded secret fallback)
const sessionSecret = process.env.SESSION_SECRET || process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.JWT_SECRET) {
    console.warn('⚠️ JWT_SECRET is not set in .env — authentication will fail until configured.');
}
app.use(session({
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
}));

// Passport middleware
app.use(passport.initialize());
app.use(passport.session());

// Note: Public static /uploads exposure removed for security.
// Files are served from Cloudinary via authenticated signed backend endpoints.

// Routes
app.use("/api/auth", authRouter);
app.use("/api/projects", projectRouter);
app.use("/api/documentation", documentationRouter);
app.use("/api/uml", umlRouter);
app.use("/api/history", historyRouter);
app.use("/api/chat-history", chatHistoryRouter);

// Health check
app.get('/api/health', (req, res) => {
    res.status(200).json({
        status: 'OK',
        message: 'AI Code Documentation Generator API is running',
        cloudinaryConfigured: isCloudinaryConfigured(),
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        timestamp: new Date().toISOString()
    });
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({
        message: 'Something went wrong!',
        error: process.env.NODE_ENV === 'development' ? err.message : 'Internal server error'
    });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({ message: 'Route not found' });
});

app.listen(port, () => {
    connectDb();
    console.log(`🚀 AI Code Documentation Generator Server running on port ${port}`);
    console.log(`📚 API Health: http://localhost:${port}/api/health`);
    console.log(`🔗 Client URL: ${process.env.CLIENT_URL}`);
    console.log(`☁️  Cloudinary: ${isCloudinaryConfigured() ? 'Configured' : 'Not Configured'}`);
    console.log(`🤖 Gemini AI: ${process.env.GEMINI_API_KEY ? 'Configured' : 'Not Configured'}`);
    console.log(`🔐 Google OAuth: ${process.env.GOOGLE_CLIENT_ID ? 'Configured' : 'Not Configured'}`);
});
