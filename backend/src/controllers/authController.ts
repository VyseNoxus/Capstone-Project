import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/authService';

export class AuthController {
  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, password } = req.body;
      if (!email || !password) {
        res.status(400).json({ error: 'Validation Error', message: 'Email and password are required' });
        return;
      }
      const result = await AuthService.login(email, password);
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
      const { email, password, full_name, role, department, title } = req.body;
      if (!email || !password || !full_name || !role) {
        res.status(400).json({ error: 'Validation Error', message: 'Email, password, full_name, and role are required' });
        return;
      }
      const user = await AuthService.createUser({ email, password, full_name, role, department, title });
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  }
}
