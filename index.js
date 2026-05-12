// index.js
require('dotenv').config();                           // .env fallback (keeps AWS_REGION, SSM_PREFIX)
const { loadFromSSM } = require('./services/config-ssm');

(async () => {
  // 1) Load config from SSM first so env is ready for repos/routes
  try {
    await loadFromSSM();                              // sets BUCKET_*, TABLE_* (and region if you want)
  } catch (err) {
    console.warn('[SSM] load failed:', err.message);
  }

  // 2) Now require app & routes (repos read from process.env)
  const express       = require('express');
  const authRoutes    = require('./routes/auth');
  const filesRoutes   = require('./routes/files');
  const jobsRoutes    = require('./routes/jobs');
  const presignRoutes = require('./routes/presign');

  const app = express();
  app.use(express.json());

  app.get('/health', (req, res) => {
    res.json({ ok: true, service: 'video-api', time: new Date().toISOString() });
  });

  app.use('/auth',  authRoutes);
  app.use('/files', filesRoutes);
  app.use('/jobs',  jobsRoutes);
  app.use(presignRoutes);                             // defines /v1/

  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`API running on http://0.0.0.0:${PORT}`);
    console.log('[CFG]', {
      AWS_REGION   : process.env.AWS_REGION,
      BUCKET_INPUT : process.env.BUCKET_INPUT,
      BUCKET_OUTPUT: process.env.BUCKET_OUTPUT,
      TABLE_FILES  : process.env.TABLE_FILES,
      TABLE_JOBS   : process.env.TABLE_JOBS,
    });
  });
})();
