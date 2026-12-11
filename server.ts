import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { TelemetryCollectorService } from './server/collector/scheduler.ts';
import { assertEncryptionKey } from './server/crypto.ts';
import { createHubApp, getEffectiveHubMode } from './server/index.ts';
import { JsonHubRepository } from './server/repository/JsonHubRepository.ts';

async function bootstrap(): Promise<void> {
  const mode = getEffectiveHubMode();
  if (mode === 'live') {
    try {
      assertEncryptionKey();
    } catch (err) {
      console.error(
        `[ERREUR FATALE] Démarrage refusé en mode réel : ${err instanceof Error ? err.message : String(err)}`,
      );
      process.exit(1);
    }
  }

  const dataPath = process.env.HUB_DATA_PATH?.trim() || path.resolve(process.cwd(), 'data/hub-store.json');
  const repo = new JsonHubRepository(dataPath);
  const collector = new TelemetryCollectorService(repo);
  const app = createHubApp({ repo, collector });

  if (mode === 'live') {
    collector.startScheduler();
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Application non compilée.');
      }
    });
  }

  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Hub de contrôle Super-Admin prêt sur le port ${port} (mode: ${mode})`);
  });
}

bootstrap().catch((err) => {
  console.error('Échec du démarrage du serveur Hub :', err);
  process.exit(1);
});
