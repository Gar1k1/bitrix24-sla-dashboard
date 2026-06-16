import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production-please';

/**
 * Middleware для проверки JWT токена в запросах
 * Использование: app.get('/api/protected', requireAuth, handler)
 */
export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const token = authHeader.slice(7);

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/**
 * Middleware: требует, чтобы у пользователя была роль admin.
 * Применяется после requireAuth.
 */
export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
}

/**
 * Создаёт JWT токен с данными пользователя
 */
export function createToken(userData, expiresIn = '12h') {
  return jwt.sign(userData, JWT_SECRET, { expiresIn });
}
