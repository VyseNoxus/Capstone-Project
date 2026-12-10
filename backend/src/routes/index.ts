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

const apiRouter = Router();

apiRouter.use('/auth', authRoutes);
apiRouter.use('/documents', documentRoutes);
apiRouter.use('/governance', governanceRoutes);
apiRouter.use('/risk', riskRoutes);
apiRouter.use('/compliance', complianceRoutes);
apiRouter.use('/executive', executiveRoutes);
apiRouter.use('/settings', settingsRoutes);
apiRouter.use('/', controlRoutes);
apiRouter.use('/', sharedRoutes);

export default apiRouter;
