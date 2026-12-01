import express from 'express';
import fs from 'fs';
import http from 'node:http';
import path from 'path';
import { excelRouter } from './server/excel_routes.ts';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/public-config', (_req, res) => {
    const googleMapsApiKey = (
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      ''
    ).trim();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ googleMapsApiKey });
  });

  app.use('/api/excel', excelRouter);

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distDir, 'index.html'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use((req, res, next) => {
      if (req.path === '/sw.js' || req.path === '/registerSW.js') {
        res.setHeader('Cache-Control', 'no-store');
      }
      next();
    });
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const htmlPath = path.join(distDir, 'index.html');
      let html = fs.readFileSync(htmlPath, 'utf8');
      const googleMapsApiKey = (
        process.env.VITE_GOOGLE_MAPS_API_KEY ||
        process.env.GOOGLE_MAPS_API_KEY ||
        ''
      ).trim();
      const serialized = JSON.stringify({ googleMapsApiKey }).replace(/</g, '\\u003c');
      const injection = `<script>window.__SSM_PUBLIC_CONFIG__=${serialized};</script>`;
      html = html.replace('</head>', `${injection}</head>`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SSM CRM server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SSM CRM server:', err);
  process.exit(1);
});
