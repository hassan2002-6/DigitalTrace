
const jwt = require('jsonwebtoken');

function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            message: 'Access denied. No token provided'
        });
    }

    const token = authHeader.split(' ')[1];
    const jwtSecret = process.env.JWT_SECRET;

    if (typeof jwtSecret !== 'string' || !jwtSecret.trim()) {
        console.error('Auth configuration error: JWT_SECRET is missing or empty');
        return res.status(500).json({
            message: 'Authentication service error'
        });
    }

    try {
        const decoded = jwt.verify(token, jwtSecret, {
            algorithms: ['HS256']
        });

        req.user = decoded;

        next();
    } catch (error) {
        res.status(401).json({
            message: 'Invalid or expired token'
        });
    }
}

module.exports = authMiddleware;
