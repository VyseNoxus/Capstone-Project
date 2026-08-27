import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';
import apiRouter from './routes';
import { errorHandler } from './middleware/errorHandler';
import { uploadsDir } from './middleware/upload';
import { checkDbHealth } from './db';

const app = express();

app.use(helmet({
  crossOriginResourcePolicy: false, // Allow frontend to load uploaded files / images
}));

app.use(cors({
  origin: true,
  credentials: true
}));

app.use(morgan('dev'));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Serve static uploads
app.use('/uploads', express.static(uploadsDir));

// Health check endpoint
app.get('/health', async (req, res) => {
  const dbHealthy = await checkDbHealth();
  if (dbHealthy) {
    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      database: 'connected',
      version: '1.0.0'
    });
  } else {
    res.status(503).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      database: 'disconnected'
    });
  }
});

// API Routes
app.use('/api', apiRouter);

// Error Handling
app.use(errorHandler);

export default app;
