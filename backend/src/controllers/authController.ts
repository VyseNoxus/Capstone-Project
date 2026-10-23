import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthService } from '../services/authService';

const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) }).strict();
const createUserSchema = z.object({
  email: z.string().email().max(254), password: z.string().min(12).max(256), full_name: z.string().trim().min(1).max(120),
  role: z.enum(['admin', 'grc_user', 'bu_user', 'viewer']), department: z.string().trim().max(120).optional(), title: z.string().trim().max(120).optional(),
}).strict();

export class AuthController {
  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Validation Error', message: 'A valid email address and password are required.' });
        return;
      }
      const result = await AuthService.login(parsed.data.email, parsed.data.password);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  static async me(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Unauthorized', message: 'Not authenticated' });
        return;
      }
      const user = await AuthService.getCurrentUser(req.user.userId);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  }

  static async listUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const users = await AuthService.listUsers();
      res.json({ users });
    } catch (err) {
      next(err);
    }
  }

  static async createUser(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Validation Error', message: 'User details are invalid.' });
        return;
      }
      const user = await AuthService.createUser(parsed.data);
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  }
}
