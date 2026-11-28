import { NextFunction, Request, Response } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    name: string;
    role: string;
  };
}

// Único criterio para ser administrador: correo configurado Y verificado por Google.
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
if (!ADMIN_EMAIL) {
  console.warn('ADMIN_EMAIL no está definido: nadie podrá acceder como administrador.');
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  name = '',
  emailVerified = false
) {
  try {
    const isAdminEmail =
      emailVerified && ADMIN_EMAIL !== '' && email.toLowerCase() === ADMIN_EMAIL;

    // Upsert atómico: sin carreras y sin "el primero en entrar es admin".
    const rows = await db
      .insert(users)
      .values({ uid, email, name, role: isAdminEmail ? 'admin' : 'user' })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          ...(name ? { name } : {}),
          ...(isAdminEmail ? { role: 'admin' } : {}),
        },
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Database user synchronization failed:', error);
    throw new Error('No se pudo verificar el perfil del usuario.', { cause: error });
  }
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado: falta token de sesión.' });
  }

  const token = authHeader.slice('Bearer '.length);
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) {
      return res.status(401).json({ error: 'No autorizado: la cuenta no tiene correo.' });
    }
    req.user = decoded;
    req.dbUser = await getOrCreateUser(
      decoded.uid,
      decoded.email,
      decoded.name || '',
      decoded.email_verified === true
    );
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'No autorizado: sesión inválida o expirada.' });
  }
};

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction) =>
  requireAuth(req, res, () => {
    if (!req.dbUser || req.dbUser.role !== 'admin') {
      return res.status(403).json({
        error: 'Acceso denegado: se requieren permisos de administrador del centro médico.',
      });
    }
    next();
  });
