import express from "express"
import { signUp, Login, logOut, googleAuth, googleCallback, getCurrentUser, updateProfile } from "../controllers/auth.controller.js";
import { authenticateToken } from "../middlewares/auth.middleware.js";
import { createRateLimiter } from "../middlewares/security.middleware.js";

const authRouter = express.Router()

const authLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 25,
    keyPrefix: 'auth',
    message: 'Too many authentication attempts. Please wait a few minutes and try again.'
});

// Local authentication
authRouter.post("/signup", authLimiter, signUp)
authRouter.post("/signin", authLimiter, Login)
authRouter.get("/logout", logOut)

// Google OAuth
authRouter.get("/google", googleAuth)
authRouter.get("/google/callback", googleCallback)

// Protected routes
authRouter.get("/me", authenticateToken, getCurrentUser)
authRouter.put("/profile", authenticateToken, updateProfile)

export default authRouter