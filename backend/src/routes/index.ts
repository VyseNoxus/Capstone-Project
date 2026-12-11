import { Router } from 'express';
import authRoutes from './authRoutes';
import documentRoutes from './documentRoutes';
import governanceRoutes from './governanceRoutes';
import riskRoutes from './riskRoutes';
import complianceRoutes from './complianceRoutes';
import controlRoutes from './controlRoutes';
import sharedRoutes from './sharedRoutes';
import executiveRoutes from './executiveRoutes';
import settingsRoutes from './settingsRoutes';
import emailRoutes from './emailRoutes';
import { authenticateJWT } from '../middleware/auth';
import { requireModule } from '../middleware/moduleAccess';

const apiRouter = Router();

apiRouter.use('/auth', authRoutes);
// Whole modules are closed to roles without access (see middleware/moduleAccess.ts).
apiRouter.use('/documents', authenticateJWT, requireModule('documents'), documentRoutes);
apiRouter.use('/governance', authenticateJWT, requireModule('governance'), governanceRoutes);
apiRouter.use('/risk', authenticateJWT, requireModule('risk'), riskRoutes);
apiRouter.use('/compliance', authenticateJWT, requireModule('compliance'), complianceRoutes);
apiRouter.use('/executive', authenticateJWT, requireModule('executive'), executiveRoutes);
apiRouter.use(['/controls', '/evidence'], authenticateJWT, requireModule('compliance'));
apiRouter.use('/calendar', authenticateJWT, requireModule('overview'));
apiRouter.use('/audit-trail', authenticateJWT, requireModule('audit_trail'));
apiRouter.use('/settings', settingsRoutes);
apiRouter.use('/email', emailRoutes);
apiRouter.use('/', controlRoutes);
apiRouter.use('/', sharedRoutes);

export default apiRouter;
