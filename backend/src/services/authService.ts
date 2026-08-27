import bcrypt from 'bcryptjs';
import { query } from '../db';
import { User, JWTPayload } from '../types';
import { signToken } from '../middleware/auth';

export class AuthService {
  static async login(email: string, password: string): Promise<{ token: string; user: Omit<User, 'password_hash'> }> {
    const res = await query<User>('SELECT * FROM users WHERE email = $1 AND is_active = true', [email.toLowerCase().trim()]);
    
    if (res.rows.length === 0) {
      const err: any = new Error('Invalid email or password');
      err.statusCode = 401;
      throw err;
    }

    const user = res.rows[0];
    const isPasswordValid = bcrypt.compareSync(password, user.password_hash || '');

    if (!isPasswordValid) {
      const err: any = new Error('Invalid email or password');
      err.statusCode = 401;
      throw err;
    }

    const payload: JWTPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
      fullName: user.full_name
    };

    const token = signToken(payload);

    const { password_hash, ...safeUser } = user;
    return { token, user: safeUser };
  }

  static async getCurrentUser(userId: string): Promise<Omit<User, 'password_hash'>> {
    const res = await query<User>('SELECT * FROM users WHERE id = $1', [userId]);
    if (res.rows.length === 0) {
      const err: any = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    const { password_hash, ...safeUser } = res.rows[0];
    return safeUser;
  }

  static async listUsers(): Promise<Array<Omit<User, 'password_hash'>>> {
    const res = await query<User>('SELECT id, email, full_name, role, department, title, avatar_url, is_active, created_at, updated_at FROM users ORDER BY full_name ASC');
    return res.rows;
  }

  static async createUser(userData: {
    email: string;
    password: string;
    full_name: string;
    role: string;
    department?: string;
    title?: string;
  }): Promise<Omit<User, 'password_hash'>> {
    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync(userData.password, salt);

    const res = await query<User>(
      `INSERT INTO users (email, password_hash, full_name, role, department, title)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, full_name, role, department, title, avatar_url, is_active, created_at, updated_at`,
      [
        userData.email.toLowerCase().trim(),
        passwordHash,
        userData.full_name,
        userData.role,
        userData.department || null,
        userData.title || null
      ]
    );

    return res.rows[0];
  }
}
