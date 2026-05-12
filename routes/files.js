// routes/files.js
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { listMine, getByFileId } = require('../repos/files-repo');
const { presignGet } = require('../services/s3');

const router = express.Router();
router.use(requireAuth());

// router.use((req, res, next) => {
//   req.user = { email: 'piyushnitin.warule@connect.qut.edu.au' };
//   next();
// });

// GET /files?q=&limit=&cursor=
router.get('/', async (req, res) => {
  try {
    const { q, limit = 10, cursor } = req.query;
    const out = await listMine({
      username: req.user.email,           // PK = qut-username (email)
      limit: Number(limit),
      cursor: cursor || undefined,
      q: q || undefined,
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.name, message: e.message });
  }
});

// GET /files/:id/download  -> 302 redirect to S3 pre-signed URL
router.get('/:id/download', async (req, res) => {
  try {
    const item = await getByFileId({ username: req.user.email, fileId: req.params.id });
    if (!item) return res.status(404).json({ error: 'Not found' });

    const { url } = await presignGet({
      bucket: process.env.BUCKET_INPUT,
      key: item.s3Key,                              // e.g. inputs/<fileId>
      responseContentType: item.contentType || 'application/octet-stream',
      expiresIn: 3600,
    });

    res.redirect(url);
  } catch (e) {
    res.status(400).json({ error: e.name, message: e.message });
  }
});

module.exports = router;
