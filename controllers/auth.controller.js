import genToken from "../config/token.js";
import User from "../models/user.model.js";
import bcrypt from "bcryptjs";
import passport from "passport";
import { sanitizeUser } from "../middlewares/security.middleware.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const getCookieOptions = () => ({
    httpOnly: true,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    secure: process.env.NODE_ENV === "production"
});

export const signUp = async (req, res) => {
    try {
        const rawName = String(req.body.name || "").trim();
        const rawEmail = String(req.body.email || "").trim().toLowerCase();
        const password = String(req.body.password || "");

        if (!rawName || !rawEmail || !password) {
            return res.status(400).json({ message: "Name, email and password are required" });
        }

        if (rawName.length < 2 || rawName.length > 80) {
            return res.status(400).json({ message: "Name must be between 2 and 80 characters" });
        }

        if (!EMAIL_REGEX.test(rawEmail)) {
            return res.status(400).json({ message: "Please provide a valid email address" });
        }

        if (password.length < 6 || password.length > 128) {
            return res.status(400).json({ message: "Password must be between 6 and 128 characters" });
        }

        const existEmail = await User.findOne({ email: rawEmail });
        if (existEmail) {
            return res.status(400).json({ message: "User already exists with this email" });
        }

        const hashedPassword = await bcrypt.hash(password, 12);
        const user = await User.create({
            name: rawName,
            password: hashedPassword,
            email: rawEmail
        });

        const token = await genToken(user._id);
        res.cookie("token", token, getCookieOptions());

        return res.status(201).json(sanitizeUser(user));
    } catch (error) {
        console.error("Sign up error:", error.message);
        return res.status(500).json({ message: "Unable to create account right now" });
    }
};

export const Login = async (req, res) => {
    try {
        const rawEmail = String(req.body.email || "").trim().toLowerCase();
        const password = String(req.body.password || "");

        if (!rawEmail || !password) {
            return res.status(400).json({ message: "Email and password are required" });
        }

        const user = await User.findOne({ email: rawEmail });
        if (!user) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

        if (!user.password) {
            return res.status(400).json({ message: "Please sign in with Google" });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

        const token = await genToken(user._id);
        res.cookie("token", token, getCookieOptions());

        return res.status(200).json(sanitizeUser(user));
    } catch (error) {
        console.error("Login error:", error.message);
        return res.status(500).json({ message: "Unable to sign in right now" });
    }
};

export const logOut = async (req, res) => {
    try {
        res.clearCookie("token", {
            httpOnly: true,
            sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
            secure: process.env.NODE_ENV === "production"
        });
        return res.status(200).json({ message: "Logged out successfully" });
    } catch (error) {
        console.error("Logout error:", error.message);
        return res.status(500).json({ message: "Unable to log out right now" });
    }
};

export const googleAuth = (req, res, next) => {
    passport.authenticate("google", {
        scope: ["profile", "email"],
        prompt: "select_account",
        session: false
    })(req, res, next);
};

export const googleCallback = async (req, res, next) => {
    const clientUrl = (process.env.CLIENT_URL || "http://localhost:4200").replace(/\/+$/, "");

    passport.authenticate("google", { session: false }, async (err, user, info) => {
        try {
            if (err) {
                console.error("❌ Google OAuth callback error:", err.message || err);
                return res.redirect(`${clientUrl}/login?error=oauth_error`);
            }
            if (!user) {
                console.error("❌ Google OAuth callback returned no user:", info);
                return res.redirect(`${clientUrl}/login?error=oauth_failed`);
            }

            const token = await genToken(user._id);
            res.cookie("token", token, getCookieOptions());
            return res.redirect(`${clientUrl}/dashboard`);
        } catch (error) {
            console.error("❌ Google OAuth token/redirect error:", error.message || error);
            return res.redirect(`${clientUrl}/login?error=server_error`);
        }
    })(req, res, next);
};

export const getCurrentUser = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select("-password");
        res.status(200).json(sanitizeUser(user));
    } catch (error) {
        console.error("Fetch user error:", error.message);
        res.status(500).json({ message: "Error fetching user profile" });
    }
};

export const updateProfile = async (req, res) => {
    try {
        const updates = {};
        if (typeof req.body.name === "string") {
            const trimmed = req.body.name.trim();
            if (trimmed.length < 2 || trimmed.length > 80) {
                return res.status(400).json({ message: "Name must be between 2 and 80 characters" });
            }
            updates.name = trimmed;
        }
        if (typeof req.body.assistantName === "string") {
            updates.assistantName = req.body.assistantName.trim().slice(0, 60);
        }

        const user = await User.findByIdAndUpdate(
            req.user._id,
            updates,
            { new: true }
        ).select("-password");

        res.status(200).json(sanitizeUser(user));
    } catch (error) {
        console.error("Profile update error:", error.message);
        res.status(500).json({ message: "Profile update failed" });
    }
};
