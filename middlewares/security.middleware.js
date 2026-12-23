// Zero-dependency security headers, rate limiting, and input hygiene helpers

const rateLimitStore = new Map();

// Periodically prune expired buckets so memory never grows unbounded
setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateLimitStore.entries()) {
        if (now > entry.resetTime) {
            rateLimitStore.delete(key);
        }
    }
}, 5 * 60 * 1000).unref();

export const securityHeaders = (req, res, next) => {
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (process.env.NODE_ENV === 'production') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
};

export const createRateLimiter = ({
    windowMs = 15 * 60 * 1000,
    max = 100,
    message = 'Too many requests, please try again later.',
    keyPrefix = 'global'
} = {}) => {
    return (req, res, next) => {
        const ip = req.ip || req.socket?.remoteAddress || 'unknown';
        const userPart = req.user?._id ? `:u:${req.user._id}` : '';
        const key = `${keyPrefix}:${ip}${userPart}`;
        const now = Date.now();

        let entry = rateLimitStore.get(key);
        if (!entry || now > entry.resetTime) {
            entry = { count: 1, resetTime: now + windowMs };
            rateLimitStore.set(key, entry);
        } else {
            entry.count += 1;
        }

        const remaining = Math.max(0, max - entry.count);
        res.setHeader('X-RateLimit-Limit', String(max));
        res.setHeader('X-RateLimit-Remaining', String(remaining));
        res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetTime / 1000)));

        if (entry.count > max) {
            return res.status(429).json({
                message,
                retryAfterSeconds: Math.ceil((entry.resetTime - now) / 1000)
            });
        }

        next();
    };
};

export const escapeRegex = (value) => {
    return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

export const sanitizeFileNameForHeader = (name, fallback = 'download.pdf') => {
    const cleaned = String(name || fallback)
        .replace(/[\r\n"]/g, '')
        .replace(/[^\w.\- ()]/g, '_')
        .trim();
    return cleaned || fallback;
};

export const sanitizeUser = (userDoc) => {
    if (!userDoc) return null;
    const obj = typeof userDoc.toObject === 'function' ? userDoc.toObject() : { ...userDoc };
    delete obj.password;
    delete obj.__v;
    return obj;
};
