const jwt = require('jsonwebtoken');

module.exports = function auth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.indexOf('Bearer ') === 0 ? header.slice(7) : '';

    if (!token) {
        res.status(401).json({ ok: false, error: 'missing_token' });
        return;
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        req.user = { id: payload.uid, openid: payload.oid };
        next();
    } catch (error) {
        res.status(401).json({ ok: false, error: 'invalid_token' });
    }
};
